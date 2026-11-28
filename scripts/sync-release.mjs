#!/usr/bin/env node
/**
 * Syncs src/data/release.json and src/data/channels.json from the latest
 * published GitHub release of tessera-tiling/tessera-tilling.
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
const DEFAULT_REPO = 'tessera-tiling/tessera-tilling';

/** Expand a channel artifact template into concrete candidate asset filenames. */
export function expandArtifactCandidates(pattern, version) {
  if (!pattern || !version) return [];
  const withVersion = pattern.replaceAll('{version}', version);
  if (!withVersion.includes('{arch}')) return [withVersion];
  const arches = ['x86_64', 'aarch64', 'amd64', 'arm64'];
  return arches.map((arch) => withVersion.replaceAll('{arch}', arch));
}

/** Check whether any published release asset matches a channel's artifact pattern. */
export function matchesChannelArtifact(channel, version, assetNames) {
  const candidates = expandArtifactCandidates(channel.artifact, version);
  if (candidates.some((name) => assetNames.has(name))) return true;
  if (!channel.artifact || !channel.artifact.endsWith('.rpm')) return false;
  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const arch = channel.arch && channel.arch !== 'any'
    ? channel.arch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    : '[^.]+';
  const rpmPattern = new RegExp(`^tessera-${escapedVersion}-1\\.[^.]+\\.${arch}\\.rpm$`);
  return [...assetNames].some((name) => rpmPattern.test(name));
}

/** Compute updated release.json and channels.json payloads from a GitHub release object. */
export function computeReleaseSync(release, currentRelease, currentChannels, repo = DEFAULT_REPO) {
  if (!release || release.draft || release.prerelease || !release.tag_name) {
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

  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub API ${res.status} for ${repo}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

function runSelftest() {
  const baseRelease = { version: '', date: '', url: '', notes_url: '' };
  const baseChannels = JSON.parse(readFileSync(CHANNELS_PATH, 'utf8'));

  // 1. Null / 404 / prerelease / draft must be a no-op
  assert.equal(computeReleaseSync(null, baseRelease, baseChannels).changed, false);
  assert.equal(
    computeReleaseSync({ tag_name: 'v0.1.0-rc.1', prerelease: true, assets: [] }, baseRelease, baseChannels).changed,
    false,
  );
  assert.equal(
    computeReleaseSync({ tag_name: 'v0.1.0', draft: true, assets: [] }, baseRelease, baseChannels).changed,
    false,
  );

  // 2. Partial release marks only matching artifact channels as released (including Fedora distro bumps)
  const sampleRelease = {
    tag_name: 'v0.1.0',
    published_at: '2026-12-01T12:34:56Z',
    html_url: 'https://github.com/tessera-tiling/tessera-tilling/releases/tag/v0.1.0',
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
    url: 'https://github.com/tessera-tiling/tessera-tilling/releases/download/v0.1.0',
    notes_url: 'https://github.com/tessera-tiling/tessera-tilling/releases/tag/v0.1.0',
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
  assert.equal(byId['source'].released, true);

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
  console.log(`sync-release: updated to v${result.release.version} (${result.release.date})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
