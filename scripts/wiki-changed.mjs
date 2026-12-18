#!/usr/bin/env node
// Decide whether the site workflow must build: a scheduled run builds only when wiki master moved
// since the last deploy; every other event always builds.
//
// Usage: node scripts/wiki-changed.mjs            (reads GITHUB_EVENT_NAME, appends changed=... to GITHUB_OUTPUT)
//        node scripts/wiki-changed.mjs --self-test
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const WIKI = 'https://github.com/tessera-tiling/tessera-tiling.wiki.git';
const MARKER = 'https://tesseratiling.app/wiki-sha.txt';
const SHA = /^[0-9a-f]{40}$/;

/** True when the run must build. Unknown SHAs build, so a failed read never skips a needed deploy. */
export function mustBuild(event, wikiSha, deployedSha) {
  if (event !== 'schedule') return true;
  if (!SHA.test(wikiSha ?? '') || !SHA.test(deployedSha ?? '')) return true;
  return wikiSha !== deployedSha;
}

async function deployedSha() {
  try {
    const res = await fetch(MARKER, { cache: 'no-store' });
    return res.ok ? (await res.text()).trim() : null;
  } catch { return null; }
}

function selfTest() {
  const a = 'a'.repeat(40), b = 'b'.repeat(40);
  const cases = [
    [['push', a, a], true], [['workflow_dispatch', a, a], true], [['pull_request', a, a], true],
    [['schedule', a, a], false], [['schedule', a, b], true],
    [['schedule', a, null], true], [['schedule', null, a], true], [['schedule', a, '<html>'], true],
  ];
  const bad = cases.filter(([args, want]) => mustBuild(...args) !== want);
  for (const [args, want] of bad) console.error(`FAIL mustBuild(${args.join(', ')}) != ${want}`);
  if (bad.length) process.exit(1);
  console.log(`wiki-changed: self-test ok (${cases.length} cases)`);
}

if (process.argv.includes('--self-test')) {
  selfTest();
} else {
  const event = process.env.GITHUB_EVENT_NAME ?? '';
  let wiki = null, deployed = null;
  if (event === 'schedule') {
    wiki = execFileSync('git', ['ls-remote', WIKI, 'refs/heads/master'], { encoding: 'utf8' }).split(/\s/)[0];
    deployed = await deployedSha();
  }
  const changed = mustBuild(event, wiki, deployed);
  console.log(`event=${event} wiki=${wiki} deployed=${deployed} changed=${changed}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
}
