#!/usr/bin/env node
// Narrow-viewport navigation check against dist/ (run after astro build).
// Asserts at 390px: toggle exists and flips aria-expanded; Escape closes the panel and returns focus to the toggle;
// axe reports no serious or critical violation with the panel open; with JavaScript disabled the nav links stay
// reachable as a stacked list. Browser: system Chrome via PLAYWRIGHT_CHROME or the default macOS path; no download.
// Exit: 0 ok, 1 failure, 2 UNRUN (no browser binary; reason printed).
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capture, checkVisitor } from './check-visitor.mjs';
import { chromium } from 'playwright-core';
import { AxeBuilder } from '@axe-core/playwright';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const CHROME = process.env.PLAYWRIGHT_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webp': 'image/webp' };

function serve() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      let p = normalize(decodeURIComponent(url.pathname));
      let file = join(dist, p);
      if (p.endsWith('/')) file = join(dist, p, 'index.html');
      if (!existsSync(file)) { res.writeHead(404); res.end('nf'); return; }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const fail = [];
const expect = (cond, msg) => { if (!cond) fail.push(msg); };

async function main() {
  if (!existsSync(CHROME)) { console.error(`UNRUN: no Chrome at ${CHROME} (set PLAYWRIGHT_CHROME)`); return 2; }
  if (!existsSync(join(dist, 'en', 'index.html'))) { console.error('FAIL: dist/en/index.html missing: run astro build first'); return 1; }
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: CHROME, headless: true });
  } catch (error) {
    server.close();
    console.error('UNRUN: ' + error.message.split('\n')[0]);
    return 2;
  }
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(`${base}/en/`, { waitUntil: 'load' });
    const toggle = page.locator('.nav-toggle');
    expect(await toggle.isVisible(), 'toggle not visible at 390px');
    expect((await toggle.getAttribute('aria-expanded')) === 'false', 'toggle not aria-expanded=false initially');
    await toggle.click();
    expect((await toggle.getAttribute('aria-expanded')) === 'true', 'toggle click did not set aria-expanded=true');
    expect(await page.locator('#site-nav').getAttribute('data-open') !== null, 'nav panel not opened');
    // Audit the settled page, as audit-a11y.mjs does: hero words fade in after load, so on a slow runner
    // axe would sample mid-fade contrast. Infinite animations are not awaited.
    await page.evaluate(() => Promise.all(document.getAnimations()
      .filter((a) => a.effect && a.effect.getComputedTiming().endTime !== Infinity)
      .map((a) => a.finished.catch(() => {}))));
    const axe = await new AxeBuilder({ page }).analyze();
    const bad = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.length === 0, `axe serious/critical on open panel: ${bad.map((v) => v.id).join(', ')}`);
    await page.keyboard.press('Escape');
    expect((await toggle.getAttribute('aria-expanded')) === 'false', 'Escape did not close the panel');
    expect(await page.evaluate(() => document.activeElement?.classList.contains('nav-toggle')), 'Escape did not return focus to toggle');
    await ctx.close();

    const noJs = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const plain = await noJs.newPage();
    await plain.goto(`${base}/en/`, { waitUntil: 'load' });
    const links = plain.locator('#site-nav a');
    const count = await links.count();
    expect(count > 0, 'no-JS: no nav links');
    const boxes = [];
    for (let i = 0; i < count; i++) boxes.push(await links.nth(i).boundingBox());
    const stacked = boxes.every((b, i) => i === 0 || !b || !boxes[i - 1] || b.y >= boxes[i - 1].y);
    expect(boxes.every(Boolean), 'no-JS: nav links not rendered');
    expect(stacked, 'no-JS: nav links not stacked in order');
    const sample = await plain.locator('.sample').boundingBox();
    expect(sample && sample.y + sample.height <= 844, 'no-JS example below fold');
    expect(await plain.locator('[data-packages]').getAttribute('href') === '#install', 'no-JS chooser');
    await noJs.close();
    await checkVisitor(browser, base, expect);
    const index = process.argv.indexOf('--capture');
    if (index >= 0) await capture(browser, base, process.argv[index + 1]);
  } finally {
    await browser.close();
    server.close();
  }
  if (fail.length) { for (const f of fail) console.error(`FAIL ${f}`); return 1; }
  console.log('mobile nav ok at 390px: toggle, Escape focus return, axe clean on open panel, no-JS list and ten visitor locales');
  return 0;
}

process.exitCode = await main();
