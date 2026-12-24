#!/usr/bin/env node
// Claims gate for the published comparison and release data.
//  - every released channel has an artifact name and evidence;
//  - every non-Tessera comparison cell that states a value has source_url and accessed;
//  - comparison.researched is at most 90 days old;
//  - authored text (landing.compare.* in every locale) carries no value-judgment word.
//    Verbatim `quote` fields are upstream text and are exempt.
//  --online: each released channel must carry evidence, and each released artifact URL
//    (release.url + artifact) and package page (package_url) must answer 200.
//  --self-test: fixtures must pass and each seeded defect must fail.
// Exit: 0 ok, 1 failure.
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageVersion } from './sync-release.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(here, '..');
export const MAX_AGE_DAYS = 90;
const DAY_MS = 86_400_000;
const UNKNOWN = 'unknown'; // sentinel rendered via m('landing.compare.unknown') in Comparison.astro
// Authored-text judgments. Quotes are upstream text and never scanned.
export const JUDGMENT_WORDS = [
  'best', 'better', 'worse', 'worst', 'superior', 'inferior', 'easiest', 'simplest', 'fastest',
  'perfect', 'leading', 'powerful', 'robust', 'seamless', 'ideal', 'excellent', 'amazing',
  'modern', 'elegant', 'lightweight',
];
const JUDGMENT_RE = new RegExp(`\\b(${JUDGMENT_WORDS.join('|')})\\b`, 'i');

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

// Returns problem strings; empty array means the data passes.
export function check(root, now = Date.now()) {
  const problems = [];
  const data = join(root, 'src', 'data');

  const channels = readJson(join(data, 'channels.json'));
  for (const c of channels) {
    if (c.released !== true) continue;
    if (!c.artifact) problems.push(`channels ${c.id}: released without artifact`);
    if (!c.evidence) problems.push(`channels ${c.id}: released without evidence`);
  }

  const cmp = readJson(join(data, 'comparison.json'));
  const researched = Date.parse(`${cmp.researched}T00:00:00Z`);
  if (Number.isNaN(researched)) problems.push(`comparison: researched "${cmp.researched}" is not a date`);
  else {
    const age = Math.floor((now - researched) / DAY_MS);
    if (age > MAX_AGE_DAYS) problems.push(`comparison: researched ${cmp.researched} is ${age} days old (max ${MAX_AGE_DAYS})`);
    if (age < 0) problems.push(`comparison: researched ${cmp.researched} is in the future`);
  }
  for (const row of cmp.rows) {
    for (const [tool, cell] of Object.entries(row.cells)) {
      if (tool === 'tessera' || cell.value === UNKNOWN) continue;
      if (!cell.source_url) problems.push(`comparison ${row.id}/${tool}: value without source_url`);
      if (!cell.accessed) problems.push(`comparison ${row.id}/${tool}: value without accessed date`);
    }
  }

  const i18nDir = join(root, 'src', 'i18n');
  for (const file of readdirSync(i18nDir).filter((f) => f.endsWith('.json'))) {
    const msgs = readJson(join(i18nDir, file));
    for (const [key, text] of Object.entries(msgs)) {
      if (!key.startsWith('landing.compare.')) continue;
      const hit = String(text).match(JUDGMENT_RE);
      if (hit) problems.push(`${file} ${key}: judgment word "${hit[1]}"`);
    }
  }
  for (const row of cmp.rows) {
    for (const [tool, cell] of Object.entries(row.cells)) {
      const hit = String(cell.value ?? '').match(JUDGMENT_RE);
      if (hit && !String(cell.value).startsWith('landing.compare.')) {
        problems.push(`comparison ${row.id}/${tool}: judgment word "${hit[1]}"`);
      }
    }
  }
  return problems;
}

// --online: every released channel must carry evidence, and both its package page
// (package_url) and its release asset (release.url + artifact) must be reachable.
// Needs release.url and release.version. fetchFn is injectable so the self-test can
// drive reachability without a network.
export function onlineUrls(c, release) {
  const urls = [];
  if (c.package_url) urls.push(c.package_url);
  // The evidence can name the release that has the file: the macOS files can be one version behind.
  if (c.evidence?.includes('/releases/download/')) {
    release = { url: c.evidence, version: c.evidence.split('/').pop().replace(/^v/, '') };
  }
  if (release.url && release.version && c.artifact) {
    const version = /\.(deb|rpm)$/.test(c.artifact) ? packageVersion(release.version) : release.version;
    const artifact = c.artifact.replaceAll('{version}', version);
    urls.push(`${release.url.replace(/\/$/, '')}/${artifact}`);
  }
  return urls;
}

export async function onlineProblems(channels, release, fetchFn = globalThis.fetch) {
  const problems = [];
  for (const c of channels.filter((ch) => ch.released === true)) {
    if (!c.evidence) problems.push(`channels ${c.id}: released without evidence`);
    if (!release.url || !release.version) {
      problems.push(`channels ${c.id}: released but release.url/version empty`);
      continue;
    }
    for (const url of onlineUrls(c, release)) {
      try {
        const r = await fetchFn(url, { method: 'HEAD', redirect: 'follow' });
        if (r.status !== 200) problems.push(`channels ${c.id}: ${url} answered ${r.status}`);
      } catch (e) {
        problems.push(`channels ${c.id}: ${url} unreachable (${e.message})`);
      }
    }
  }
  return problems;
}

export async function checkOnline(root) {
  const release = readJson(join(root, 'src', 'data', 'release.json'));
  const channels = readJson(join(root, 'src', 'data', 'channels.json'));
  return onlineProblems(channels, release);
}

function write(root, rel, body) {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, typeof body === 'string' ? body : JSON.stringify(body, null, 2));
}

function fixture(root, { channels, cmp, en }) {
  write(root, 'src/data/channels.json', channels);
  write(root, 'src/data/comparison.json', cmp);
  write(root, 'src/i18n/en.json', en);
  write(root, 'src/i18n/de.json', { 'landing.compare.x': 'neutral text' });
}

async function selfTest() {
  const now = Date.parse('2026-12-06T00:00:00Z');
  const good = {
    channels: [{ id: 'deb', artifact: 'a.deb', evidence: 'run/1', released: true }, { id: 'rpm', artifact: '', evidence: '', released: false }],
    cmp: {
      researched: '2026-11-14',
      rows: [{
        id: 'systems', cells: {
          tessera: { value: 'landing.compare.systems.tessera', claim: 'A-16' },
          amethyst: { value: 'landing.compare.systems.amethyst', source_url: 'https://example.org/r', accessed: '2026-11-14' },
          rectangle: { value: UNKNOWN },
        }
      }],
    },
    en: { 'landing.compare.systems.tessera': 'Linux, macOS, and Windows 11', 'landing.compare.kind.x': 'Tiling window manager' },
  };
  const defects = {
    'released without evidence': { ...good, channels: [{ id: 'deb', artifact: 'a.deb', evidence: '', released: true }] },
    'stale research': { ...good, cmp: { ...good.cmp, researched: '2026-06-01' } },
    'value without source': { ...good, cmp: { ...good.cmp, rows: [{ id: 'systems', cells: { amethyst: { value: 'landing.compare.systems.amethyst' } } }] } },
    'judgment word in locale': { ...good, en: { 'landing.compare.kind.x': 'The best tiling manager' } },
    'judgment word in cell': { ...good, cmp: { ...good.cmp, rows: [{ id: 'systems', cells: { amethyst: { value: 'the most powerful tool', source_url: 'x', accessed: 'y' } } }] } },
  };
  const root = mkdtempSync(join(tmpdir(), 'check-claims-'));
  const silent = console.error;
  try {
    const dir = join(root, 'good');
    fixture(dir, good);
    const passProblems = check(dir, now);
    if (passProblems.length) return fail('valid fixture rejected', passProblems);
    // A quote containing a judgment word must not fail.
    const quoteRoot = join(root, 'quote');
    fixture(quoteRoot, { ...good, cmp: { ...good.cmp, rows: [{ id: 'systems', cells: { amethyst: { value: UNKNOWN, source_url: 'x', accessed: 'y', quote: 'a powerful and modern tool' } } }] } });
    if (check(quoteRoot, now).length) return fail('verbatim quote was scanned', check(quoteRoot, now));

    for (const [name, data] of Object.entries(defects)) {
      const d = join(root, name.replaceAll(' ', '_'));
      fixture(d, data);
      if (check(d, now).length === 0) return fail(`seeded defect accepted: ${name}`, []);
    }

    // --online logic driven by a stub fetch, so reachability is tested without a network.
    const release = { version: '1.2.3', url: 'https://example.org/r' };
    const stubFetch = (reachable) => async (url) => {
      if (!reachable.has(url)) throw new Error('ENOTFOUND');
      return { status: 200 };
    };
    const reachable = new Set([
      'https://example.org/deb', 'https://example.org/rpm',
      'https://example.org/r/a-1.2.3.deb', 'https://example.org/r/a-1.2.3.rpm', 'https://example.org/r/a.deb',
    ]);
    const onlineGood = [
      { id: 'deb', artifact: 'a-{version}.deb', evidence: 'run/1', package_url: 'https://example.org/deb', released: true },
      { id: 'rpm', artifact: 'a-{version}.rpm', evidence: 'run/2', package_url: 'https://example.org/rpm', released: true },
      { id: 'dev', artifact: '', evidence: '', released: false },
    ];
    const onlineDefects = {
      'online released without evidence': { channels: [{ id: 'deb', artifact: 'a.deb', evidence: '', released: true }], release },
      'unreachable package_url': { channels: [{ id: 'deb', artifact: 'a.deb', evidence: 'run/1', package_url: 'https://gone.example.org/p', released: true }], release },
      'unreachable release asset': { channels: [{ id: 'deb', artifact: 'missing-{version}.deb', evidence: 'run/1', released: true }], release },
      'online released but release empty': { channels: [{ id: 'deb', artifact: 'a.deb', evidence: 'run/1', released: true }], release: { version: '', url: '' } },
    };
    const goodOnline = await onlineProblems(onlineGood, release, stubFetch(reachable));
    if (goodOnline.length) return fail('valid online fixture rejected', goodOnline);
    for (const [name, d] of Object.entries(onlineDefects)) {
      const probs = await onlineProblems(d.channels, d.release, stubFetch(reachable));
      if (probs.length === 0) return fail(`seeded online defect accepted: ${name}`, []);
    }
    const pre = { version: '1.0.0-alpha.1', url: 'https://example.org/r' };
    const debUrl = onlineUrls({ artifact: 'tessera_{version}-1_amd64.deb' }, pre);
    const dmgUrl = onlineUrls({ artifact: 'tessera-{version}-macos-universal.dmg' }, pre);
    if (debUrl[0] !== 'https://example.org/r/tessera_1.0.0.alpha.1-1_amd64.deb') {
      return fail('deb pre-release asset kept a hyphen', debUrl);
    }
    if (dmgUrl[0] !== 'https://example.org/r/tessera-1.0.0-alpha.1-macos-universal.dmg') {
      return fail('non-package pre-release asset was rewritten', dmgUrl);
    }
    const [behind] = onlineUrls({ artifact: 'tessera-{version}-macos-universal.dmg', evidence: 'https://example.org/releases/download/0.9.0' }, pre);
    if (behind !== 'https://example.org/releases/download/0.9.0/tessera-0.9.0-macos-universal.dmg') {
      return fail('the version before was not used', [behind]);
    }
    const [page] = onlineUrls({ artifact: 'a-{version}.tar.gz', evidence: 'https://example.org/packages/a' }, pre);
    if (page !== 'https://example.org/r/a-1.0.0-alpha.1.tar.gz') return fail('a package page was read as a release', [page]);
    console.log(`self-test ok: valid fixture passes, ${Object.keys(defects).length} seeded defects + ${Object.keys(onlineDefects).length} online defects rejected`);
    return 0;
  } finally {
    console.error = silent;
    rmSync(root, { recursive: true, force: true });
  }
}

function fail(reason, problems) {
  console.error(`self-test FAILED: ${reason}`);
  for (const p of problems) console.error(`  ${p}`);
  return 1;
}

async function main(argv) {
  if (argv.includes('--self-test')) return selfTest();
  const root = argv.find((a) => !a.startsWith('--')) ?? DEFAULT_ROOT;
  const problems = [...check(root)];
  if (argv.includes('--online')) problems.push(...(await checkOnline(root)));
  if (problems.length) {
    for (const p of problems) console.error(`FAIL  ${p}`);
    console.error(`check-claims: ${problems.length} problem(s)`);
    return 1;
  }
  console.log(`check-claims: ok${argv.includes('--online') ? ' (online)' : ''}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
