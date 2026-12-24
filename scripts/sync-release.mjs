#!/usr/bin/env node
/**
 * Syncs src/data/release.json and src/data/channels.json from the latest
 * published GitHub release of tessera-tiling/tessera-tiling.
 *
 * Usage:
 *   node scripts/sync-release.mjs
 *   node scripts/sync-release.mjs --dry-run
 *   node scripts/sync-release.mjs --fixture path/to/release.json
 *   node scripts/sync-release.mjs --selftest
 */

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE_PATH = resolve(ROOT, 'src/data/release.json');
const CHANNELS_PATH = resolve(ROOT, 'src/data/channels.json');
const DEFAULT_REPO = 'tessera-tiling/tessera-tiling';

/** Expand a channel artifact template into concrete candidate asset filenames. */
export function expandArtifactCandidates(pattern, version) {
  if (!pattern || !version) return [];
  const arches = ['x86_64', 'aarch64', 'amd64', 'arm64'];
  // deb and rpm file names carry the pre-release part dot-separated (0.1.0-alpha.1 -> 0.1.0.alpha.1).
  return [...new Set([version, packageVersion(version)])].flatMap((v) => {
    const withVersion = pattern.replaceAll('{version}', v);
    if (!withVersion.includes('{arch}')) return [withVersion];
    return arches.map((arch) => withVersion.replaceAll('{arch}', arch));
  });
}

/** Version as it appears in deb and rpm file names. */
export function packageVersion(version) {
  return version.replaceAll('-', '.');
}

/** Check whether any published release asset matches a channel's artifact pattern. */
export function matchesChannelArtifact(channel, version, assetNames) {
  const candidates = expandArtifactCandidates(channel.artifact, version);
  if (candidates.some((name) => assetNames.has(name))) return true;
  if (!channel.artifact || !channel.artifact.endsWith('.rpm')) return false;
  const escapedVersion = packageVersion(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const arch = channel.arch && channel.arch !== 'any'
    ? channel.arch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    : '[^.]+';
  const rpmPattern = new RegExp(`^tessera-${escapedVersion}-1\\.[^.]+\\.${arch}\\.rpm$`);
  return [...assetNames].some((name) => rpmPattern.test(name));
}

/** Compute updated release.json and channels.json payloads from a GitHub release object. */
export function computeReleaseSync(release, currentRelease, currentChannels, repo = DEFAULT_REPO) {
  // The repository exists but publishes no release (all deleted): clear the data so no link points at a gone asset.
  if (release?.none) {
    const empty = { version: '', date: '', url: '', notes_url: '' };
    const channels = currentChannels.map((c) => (c.kind === 'artifact' ? { ...c, released: false, evidence: '' } : c));
    const changed =
      JSON.stringify(empty) !== JSON.stringify(currentRelease) || JSON.stringify(channels) !== JSON.stringify(currentChannels);
    return { changed, release: empty, channels };
  }
  if (!release || release.draft || !release.tag_name) {
    return { changed: false, release: currentRelease, channels: currentChannels };
  }

  const version = String(release.tag_name).replace(/^v/, '');
  const date = String(release.published_at || release.created_at || '').slice(0, 10);
  const url = `https://github.com/${repo}/releases/download/${release.tag_name}`;
  const notes_url = String(release.html_url || '');
  const assetNames = new Set((release.assets || []).map((a) => String(a.name || '')));

  const nextRelease = { version, date, url, notes_url };
  const nextChannels = currentChannels.map((channel) => {
    if (channel.kind !== 'artifact') return channel;
    if (matchesChannelArtifact(channel, version, assetNames)) {
      return { ...channel, released: true, evidence: url };
    }
    // The macOS files can join a release later: until then the last version that has them stays.
    if (channel.system === 'macos' && channel.released) return channel;
    return { ...channel, released: false, evidence: '' };
  });

  const changed =
    JSON.stringify(nextRelease) !== JSON.stringify(currentRelease) ||
    JSON.stringify(nextChannels) !== JSON.stringify(currentChannels);

  return { changed, release: nextRelease, channels: nextChannels };
}

async function fetchLatestRelease(repo) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'tessera-homepage-sync-release',
  };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=10`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub API ${res.status} for ${repo}: ${body.slice(0, 200)}`);
  }
  // /releases/latest skips pre-releases, and every release is one while the project is in alpha.
  const releases = await res.json();
  return releases.find((r) => !r.draft) ?? { none: true };
}

function runSelftest() {
  const baseRelease = { version: '', date: '', url: '', notes_url: '' };
  const baseChannels = JSON.parse(readFileSync(CHANNELS_PATH, 'utf8'));

  // 1. Null / 404 / draft must be a no-op
  assert.equal(computeReleaseSync(null, baseRelease, baseChannels).changed, false);
  assert.equal(
    computeReleaseSync({ tag_name: 'v0.1.0', draft: true, assets: [] }, baseRelease, baseChannels).changed,
    false,
  );

  // 1b. A repository with no published release clears release.json and every artifact channel
  const stale = computeReleaseSync(
    { tag_name: '0.1.0-alpha.1', draft: false, assets: [{ name: 'tessera-0.1.0-alpha.1-macos-universal.dmg' }] },
    baseRelease,
    baseChannels,
  );
  const cleared = computeReleaseSync({ none: true }, stale.release, stale.channels);
  assert.equal(cleared.changed, true);
  assert.deepEqual(cleared.release, baseRelease);
  assert.ok(cleared.channels.every((c) => c.kind !== 'artifact' || (!c.released && c.evidence === '')));
  assert.equal(computeReleaseSync({ none: true }, cleared.release, cleared.channels).changed, false);

  // 2. Partial release marks only matching artifact channels as released (including Fedora distro bumps)
  const sampleRelease = {
    tag_name: 'v0.1.0',
    published_at: '2026-12-01T12:34:56Z',
    html_url: 'https://github.com/tessera-tiling/tessera-tiling/releases/tag/v0.1.0',
    draft: false,
    prerelease: false,
    assets: [
      { name: 'tessera_0.1.0-1_amd64.deb' },
      { name: 'tessera-0.1.0-1.fc44.x86_64.rpm' },
      { name: 'tessera-0.1.0-linux-x86_64.tar.gz' },
      { name: 'tessera-0.1.0-macos-universal.dmg' },
    ],
  };

  const first = computeReleaseSync(sampleRelease, baseRelease, baseChannels);
  assert.equal(first.changed, true);
  assert.deepEqual(first.release, {
    version: '0.1.0',
    date: '2026-12-01',
    url: 'https://github.com/tessera-tiling/tessera-tiling/releases/download/v0.1.0',
    notes_url: 'https://github.com/tessera-tiling/tessera-tiling/releases/tag/v0.1.0',
  });

  const byId = Object.fromEntries(first.channels.map((c) => [c.id, c]));
  assert.equal(byId['deb-amd64'].released, true);
  assert.equal(byId['deb-amd64'].evidence, first.release.url);
  assert.equal(byId['deb-arm64'].released, false);
  assert.equal(byId['rpm-x86_64'].released, true);
  assert.equal(byId['rpm-aarch64'].released, false);
  assert.equal(byId['flatpak-x86_64'].released, false);
  assert.equal(byId['flatpak-aarch64'].released, false);
  assert.equal(byId['appimage-x86_64'].released, false);
  assert.equal(byId['appimage-aarch64'].released, false);
  assert.equal(byId['tarball-x86_64'].released, true);
  assert.equal(byId['tarball-aarch64'].released, false);
  assert.equal(byId['dmg'].released, true);
  assert.equal(byId['msi-x64'].released, false);
  assert.equal(byId['homebrew'].released, false);

  // 2b. A pre-release publishes like any release, and deb/rpm names carry the dotted version
  const alpha = computeReleaseSync(
    {
      tag_name: '0.1.0-alpha.1',
      published_at: '2026-12-11T21:01:47Z',
      html_url: 'https://github.com/tessera-tiling/tessera-tiling/releases/tag/0.1.0-alpha.1',
      draft: false,
      prerelease: true,
      assets: [
        { name: 'tessera_0.1.0.alpha.1-1_amd64.deb' },
        { name: 'tessera-0.1.0.alpha.1-1.fc43.x86_64.rpm' },
        { name: 'tessera-0.1.0-alpha.1-linux-x86_64.tar.gz' },
        { name: 'tessera-0.1.0-alpha.1-macos-universal.dmg' },
      ],
    },
    baseRelease,
    baseChannels,
  );
  assert.equal(alpha.changed, true);
  assert.equal(alpha.release.version, '0.1.0-alpha.1');
  const alphaById = Object.fromEntries(alpha.channels.map((c) => [c.id, c]));
  assert.equal(alphaById['deb-amd64'].released, true);
  assert.equal(alphaById['rpm-x86_64'].released, true);
  assert.equal(alphaById['tarball-x86_64'].released, true);
  assert.equal(alphaById['dmg'].released, true);
  assert.equal(alphaById['deb-arm64'].released, false);

  // 2c. The macOS files follow the others: the download of the version before stays until they are there
  const later = { ...sampleRelease, tag_name: '0.2.0', assets: [{ name: 'tessera-0.2.0-linux-x86_64.tar.gz' }] };
  const early = computeReleaseSync(later, first.release, first.channels);
  const dmg = (sync) => sync.channels.find((c) => c.id === 'dmg');
  assert.equal(early.release.version, '0.2.0');
  assert.deepEqual(dmg(early), byId['dmg']);
  const complete = computeReleaseSync(
    { ...later, assets: [...later.assets, { name: 'tessera-0.2.0-macos-universal.dmg' }] }, early.release, early.channels,
  );
  assert.equal(dmg(complete).evidence, complete.release.url);

  // 3. Re-running with identical data is idempotent
  const second = computeReleaseSync(sampleRelease, first.release, first.channels);
  assert.equal(second.changed, false);

  console.log('sync-release selftest: ok');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--selftest')) {
    runSelftest();
    return;
  }

  const dryRun = args.includes('--dry-run');
  const repoIdx = args.indexOf('--repo');
  const repo = repoIdx !== -1 && args[repoIdx + 1] ? args[repoIdx + 1] : DEFAULT_REPO;
  const fixtureIdx = args.indexOf('--fixture');
  const fixturePath = fixtureIdx !== -1 ? args[fixtureIdx + 1] : null;

  const releasePayload = fixturePath
    ? JSON.parse(readFileSync(resolve(process.cwd(), fixturePath), 'utf8'))
    : await fetchLatestRelease(repo);

  const currentRelease = JSON.parse(readFileSync(RELEASE_PATH, 'utf8'));
  const currentChannels = JSON.parse(readFileSync(CHANNELS_PATH, 'utf8'));
  const result = computeReleaseSync(releasePayload, currentRelease, currentChannels, repo);

  if (!result.changed) {
    console.log('sync-release: up to date (no changes)');
    return;
  }

  if (dryRun) {
    console.log(`sync-release (dry-run): would update to v${result.release.version}`);
    return;
  }

  writeFileSync(RELEASE_PATH, `${JSON.stringify(result.release, null, 2)}\n`);
  writeFileSync(CHANNELS_PATH, `${JSON.stringify(result.channels, null, 2)}\n`);
  console.log(result.release.version ? `sync-release: updated to v${result.release.version} (${result.release.date})` : 'sync-release: no published release; release data cleared');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
