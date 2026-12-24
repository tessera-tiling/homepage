#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';

const here = dirname(import.meta.filename);
const CHECKS = [
  ['check-tokens.mjs', ['--self-test']],
  ['check-tokens.mjs', []],
  ['render-touch-icon.mjs', ['--self-test']],
  ['render-touch-icon.mjs', ['--check']],
  ['check-i18n.mjs', []],
  ['check-features.mjs', ['dist']],
  ['check-head.mjs', ['--self-test']],
  ['check-head.mjs', []],
  ['check-mobile-nav.mjs', []],
  ['check-links.mjs', ['dist']],
  ['check-wiki.mjs', ['./wiki']],
  ['check-weight.mjs', ['--self-test']],
  ['check-weight.mjs', []],
  ['check-claims.mjs', ['--self-test']],
  ['check-claims.mjs', []],
  ['check-agreement.mjs', ['--self-test']],
  ['check-agreement.mjs', []],
];

const summary = [];
for (const [script, args] of CHECKS) {
  const label = [script, ...args].join(' ');
  console.log(`\n== ${label}`);
  const r = spawnSync(process.execPath, [join(here, script), ...args], { stdio: 'inherit' });
  summary.push([label, r.status === 0 ? 'ok' : 'FAIL']);
}

console.log('\n== summary');
for (const [label, status] of summary) console.log(`${status.padEnd(8)}${label}`);
process.exit(summary.every(([, s]) => s === 'ok') ? 0 : 1);
