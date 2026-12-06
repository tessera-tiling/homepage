#!/usr/bin/env node
// Performance audit: Lighthouse against a local preview of dist/, one run per
// route in scripts/audit-routes.mjs, fixed mobile settings, no network for the
// pages themselves. Fails when a route's performance score is below the
// threshold in audit-routes.mjs (90). The preview server is stopped in finally.
// Exit: 0 ok, 1 failure, 2 UNRUN (no browser binary).
// --self-test: fixture pages in a temp dir; scoring stubbed, no network.
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import lighthouse from 'lighthouse';
import perfConfig from 'lighthouse/core/config/perf-config.js';
import { ROUTES, PERF_MIN_SCORE, serve, requireDist, routesPresent } from './audit-routes.mjs';

const CHROME = process.env.PLAYWRIGHT_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SETTINGS = { onlyCategories: ['performance'], formFactor: 'mobile', screenEmulation: { mobile: true, width: 360, height: 640, deviceScaleFactor: 2, disabled: false }, throttlingMethod: 'simulate' };

// Reserve a free localhost port for Chrome's debugging protocol.
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// Score every route. `runner` defaults to real Lighthouse and is stubbed in the
// self-test so the test needs neither the network nor a long run.
async function auditRoutes(dist, routes, minScore = PERF_MIN_SCORE, out = console.log, runner = null) {
  const server = await serve(dist);
  const base = `http://127.0.0.1:${server.address().port}`;
  const problems = [];
  let browser;
  // Lighthouse connects over the debugging protocol, so Chrome gets a port
  // reserved just for this run instead of relying on the launch object's API.
  const port = await freePort();
  try {
    browser = await chromium.launch({ executablePath: CHROME, headless: true, args: [`--remote-debugging-port=${port}`] });
    for (const route of routes) {
      const url = base + route;
      const res = await fetch(url, { method: 'HEAD' }).catch(() => null);
      if (!res || res.status !== 200) { problems.push(`${route}: HTTP ${res ? res.status : 'no response'}`); continue; }
      const lhr = runner ? await runner(url) : (await lighthouse(url, { port, output: 'json', logLevel: 'error', onlyCategories: ['performance'] }, { ...perfConfig, settings: { ...perfConfig.settings, ...SETTINGS } })).lhr;
      const score = Math.round((lhr.categories?.performance?.score ?? 0) * 100);
      if (score < minScore) problems.push(`${route}: performance ${score} < ${minScore}`);
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((r) => server.close(r));
  }
  for (const p of problems) out(`FAIL ${p}`);
  return problems;
}

async function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), 'audit-perf-'));
  for (const [name, html] of [
    ['fast/index.html', '<!doctype html><html lang="en"><head><title>Fast</title></head><body><h1>Fast page</h1></body></html>'],
    ['slow/index.html', '<!doctype html><html lang="en"><head><title>Slow</title></head><body><h1>Slow page</h1></body></html>'],
  ]) {
    mkdirSync(join(dir, name.split('/')[0]));
    writeFileSync(join(dir, name), html);
  }
  const log = [];
  const out = (s) => log.push(s);
  const stub = (url) => Promise.resolve({ categories: { performance: { score: url.includes('/slow/') ? 0.55 : 0.98 } } });
  const fastProblems = await auditRoutes(dir, ['/fast/'], PERF_MIN_SCORE, out, stub);
  const slowProblems = await auditRoutes(dir, ['/slow/'], PERF_MIN_SCORE, out, stub);
  const missingProblems = await auditRoutes(dir, ['/missing/'], PERF_MIN_SCORE, out, stub);
  rmSync(dir, { recursive: true, force: true });
  const fail = [];
  if (fastProblems.length !== 0) fail.push(`fast page was rejected: ${fastProblems.join('; ')}`);
  if (slowProblems.length === 0) fail.push('slow page was not rejected');
  if (missingProblems.length === 0) fail.push('missing page was not reported');
  if (fail.length) { for (const f of fail) console.error(`FAIL self-test: ${f}`); return 1; }
  console.log('self-test ok: fast page passes, slow and missing pages rejected');
  return 0;
}

async function main() {
  if (process.argv.includes('--self-test')) return selfTest();
  if (!existsSync(CHROME)) { console.error(`UNRUN: no Chrome at ${CHROME} (set PLAYWRIGHT_CHROME)`); return 2; }
  const dist = requireDist();
  if (!dist) return 1;
  const missing = routesPresent(dist);
  if (missing.length) { for (const m of missing) console.error(`FAIL missing route: ${m}`); return 1; }
  const problems = await auditRoutes(dist, ROUTES);
  console.log(problems.length ? `audit-perf: ${problems.length} problem(s)` : `audit-perf: ok (${ROUTES.length} routes)`);
  return problems.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then((c) => process.exit(c)).catch((e) => { console.error(String(e)); process.exit(1); });
}
