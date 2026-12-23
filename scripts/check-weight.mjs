#!/usr/bin/env node
// Page-weight gate: each budgeted page's gzip size (node:zlib, default level) must stay
// at or below its baseline + 10%. A missing budgeted page fails.
// Baseline measured 2026-12-06 on commit cc59b16 with `astro build` (293 pages).
// Exit: 0 ok, 1 failure. `--self-test` builds fixtures in a temp dir and requires pass and fail cases.
import { gzipSync } from 'node:zlib';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MARGIN = 0.1;

// dist-relative page -> gzip bytes measured at baseline.
export const BASELINE = {
  'index.html': 22614,
  'en/index.html': 22700,
  'pt-BR/index.html': 23185,
  // Re-measured 2026-12-23: the agreement of crates/tessera-pro/EULA.txt and the list of licenses above it.
  'license/index.html': 9895, // Approved activation and privacy terms, plus the self-hosted editorial @font-face CSS (redesign-site).
  // Re-measured 2026-12-18 on branch site-themes: the light/dark theme toggle in the header of every page.
  'en/docs/user-guide/index.html': 13488,
  'pt-BR/docs/user-guide/index.html': 13780,
};

export function budgetOf(baseline) {
  return Math.floor(baseline * (1 + MARGIN));
}

// Returns problem strings; empty array means every budgeted page is within budget.
export function check(dist, table = BASELINE) {
  const problems = [];
  for (const [page, baseline] of Object.entries(table)) {
    let bytes;
    try {
      bytes = readFileSync(join(dist, page));
    } catch {
      problems.push(`${page}: missing in ${dist}`);
      continue;
    }
    const size = gzipSync(bytes).length;
    const budget = budgetOf(baseline);
    if (size > budget) problems.push(`${page}: ${size} B gzip > budget ${budget} B (baseline ${baseline} B)`);
    else console.log(`ok    ${page}: ${size} B <= ${budget} B`);
  }
  return problems;
}

function selfTest() {
  const root = mkdtempSync(join(tmpdir(), 'check-weight-'));
  try {
    const write = (name, body) => {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), body);
    };
    // Incompressible bytes: gzip size is about the input size.
    const big = Buffer.alloc(4000);
    for (let i = 0; i < big.length; i++) big[i] = (i * 2654435761) >>> 24;
    const table = { 'small.html': 100, 'over.html': 1000, 'gone.html': 100 };

    write('small.html', '<p>tiny</p>');
    write('over.html', big);
    // gone.html intentionally absent.

    const silent = console.log;
    console.log = () => { };
    let problems;
    try {
      problems = check(root, table);
    } finally {
      console.log = silent;
    }
    const failed = (name) => problems.some((p) => p.startsWith(`${name}:`));
    if (failed('small.html')) return fail('within-budget page was rejected', problems);
    if (!failed('over.html')) return fail('over-budget page was accepted', problems);
    if (!failed('gone.html')) return fail('missing page was accepted', problems);

    if (budgetOf(1000) !== 1100) return fail('budget is not baseline + 10%', []);
    console.log('self-test ok: pass, over-budget and missing cases behave as required');
    return 0;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function fail(reason, problems) {
  console.error(`self-test FAILED: ${reason}`);
  for (const p of problems) console.error(`  ${p}`);
  return 1;
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest();
  const dist = resolve(argv[0] ?? join(here, '..', 'dist'));
  const problems = check(dist);
  if (problems.length) {
    for (const p of problems) console.error(`FAIL  ${p}`);
    console.error(`check-weight: ${problems.length} problem(s)`);
    return 1;
  }
  console.log(`check-weight: ${Object.keys(BASELINE).length} page(s) within budget`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
