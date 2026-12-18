#!/usr/bin/env node
// Accessibility audit: axe-core (via @axe-core/playwright) over every route in
// scripts/audit-routes.mjs, in light and dark, against a local preview of dist/. Fails on any
// serious or critical violation, printing route and rule id. The preview server
// is stopped in finally. Browser: system Chrome via PLAYWRIGHT_CHROME or the
// default macOS path, launched headless; no download and no display use.
// Exit: 0 ok, 1 failure, 2 UNRUN (no browser binary).
// --self-test: fixture pages in a temp dir, no network.
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { AxeBuilder } from '@axe-core/playwright';
import { ROUTES, A11Y_SEVERITY, serve, requireDist, routesPresent } from './audit-routes.mjs';

const CHROME = process.env.PLAYWRIGHT_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function auditRoutes(dist, routes, out = console.log) {
  const server = await serve(dist);
  const base = `http://127.0.0.1:${server.address().port}`;
  const problems = [];
  let browser;
  try {
    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    // Every route in both themes: contrast must hold in light and in dark.
    for (const colorScheme of ['light', 'dark']) {
      const ctx = await browser.newContext({ colorScheme });
      const page = await ctx.newPage();
      for (const route of routes) {
        const res = await page.goto(base + route, { waitUntil: 'load' });
        if (!res || res.status() !== 200) { problems.push(`${route} [${colorScheme}]: HTTP ${res ? res.status() : 'no response'}`); continue; }
        // Audit the settled page: mid-fade text (hero words animate in after load) has transient
        // contrast, and when axe samples it depends on runner speed. Infinite animations are not awaited.
        await page.evaluate(() => Promise.all(document.getAnimations()
          .filter((a) => a.effect && a.effect.getComputedTiming().endTime !== Infinity)
          .map((a) => a.finished.catch(() => {}))));
        const axe = await new AxeBuilder({ page }).analyze();
        for (const v of axe.violations) {
          if (!A11Y_SEVERITY.includes(v.impact)) continue;
          problems.push(`${route} [${colorScheme}]: ${v.impact} ${v.id} (${v.nodes.length} node(s))`);
          // Node detail (selector, colours, ratio for contrast) so a CI-only failure is diagnosable from the log.
          for (const n of v.nodes) {
            const d = n.any.find((c) => c.data && c.data.contrastRatio !== undefined)?.data;
            out(`  node ${n.target.join(' ')}${d ? `: fg ${d.fgColor} bg ${d.bgColor} ratio ${d.contrastRatio} (need ${d.expectedContrastRatio})` : ''}`);
          }
        }
      }
      await ctx.close();
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((r) => server.close(r));
  }
  for (const p of problems) out(`FAIL ${p}`);
  return problems;
}

async function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), 'audit-a11y-'));
  const good = '<!doctype html><html lang="en"><head><title>Good page</title></head><body><h1>Heading</h1><a href="#heading">Skip</a></body></html>';
  // Serious violation: image without alt text.
  const bad = '<!doctype html><html lang="en"><head><title>Bad page</title></head><body><h1>Heading</h1><img src="x.png"></body></html>';
  for (const [name, html] of [['good/index.html', good], ['bad/index.html', bad]]) {
    mkdirSync(join(dir, name.split('/')[0]));
    writeFileSync(join(dir, name), html);
  }
  const log = [];
  const out = (s) => log.push(s);
  const goodProblems = await auditRoutes(dir, ['/good/'], out);
  const badProblems = await auditRoutes(dir, ['/bad/'], out);
  rmSync(dir, { recursive: true, force: true });
  const fail = [];
  if (goodProblems.length !== 0) fail.push(`clean page was rejected: ${goodProblems.join('; ')}`);
  if (badProblems.length === 0) fail.push('page with a serious violation was not rejected');
  else if (!badProblems[0].includes('image-alt')) fail.push(`expected image-alt violation, got: ${badProblems[0]}`);
  if (fail.length) { for (const f of fail) console.error(`FAIL self-test: ${f}`); return 1; }
  console.log('self-test ok: clean page passes, serious violation rejected');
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
  console.log(problems.length ? `audit-a11y: ${problems.length} problem(s)` : `audit-a11y: ok (${ROUTES.length} routes)`);
  return problems.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then((c) => process.exit(c)).catch((e) => { console.error(String(e)); process.exit(1); });
}
