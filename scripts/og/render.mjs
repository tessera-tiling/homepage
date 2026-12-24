#!/usr/bin/env node
// Draws the cards for shared links into public/og: home-<language>.png (light) and docs-<language>.png (dark).
//   NOTO_SERIF_KR=<font file> node scripts/og/render.mjs [languages=all] [out=public/og]
// Run it by hand after `npm run build` and commit the pictures: Japanese, Chinese and Russian use fonts of this computer.
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { locales } from '../../src/lib/wiki-links.mjs';
import { card } from './card.mjs';

const LANGS = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2].split(',') : locales;
const out = resolve(process.argv[3] ?? join(import.meta.dirname, '../../public/og'));
mkdirSync(out, { recursive: true });

const luminance = (rgb) => [...rgb].map((v) => v / 255).map((v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
// The worst pixel behind each text, measured with the text hidden.
async function contrast(tab) {
  const texts = await tab.evaluate(() => ['h1', '.name'].map((s) => {
    const el = document.querySelector(s), range = document.createRange();
    range.selectNodeContents(el);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { s, rgb: getComputedStyle(el).color.match(/\d+/g).map(Number), clip: { x, y, width, height } };
  }));
  await tab.addStyleTag({ content: 'h1,.name{opacity:0}' });
  return Promise.all(texts.map(async ({ s, rgb, clip }) => {
    const raw = await sharp(await tab.screenshot({ clip })).removeAlpha().raw().toBuffer();
    const text = luminance(rgb);
    let worst = 21;
    for (let i = 0; i < raw.length; i += 3) {
      const ground = luminance(raw.subarray(i, i + 3));
      worst = Math.min(worst, (Math.max(text, ground) + .05) / (Math.min(text, ground) + .05));
    }
    return [s, worst];
  }));
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const fail = (text) => { console.error(text); process.exitCode = 1; };
try {
  const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [name, room] of [['home', 'light'], ['docs', 'dark']]) {
    for (const lang of LANGS) {
      await tab.setContent(card(lang, room));
      await tab.waitForSelector('html[data-set]', { state: 'attached' });
      // Services crop the card, so logo, title and name stay in the middle 1080 x 567.
      const bad = await tab.evaluate(() => ['.logo.window', 'h1', '.name'].flatMap((s) => {
        const range = document.createRange(), el = document.querySelector(s);
        range.selectNodeContents(el);
        const r = s === '.logo.window' ? el.getBoundingClientRect() : range.getBoundingClientRect();
        return r.left < 60 || r.right > 1140 || r.top < 31 || r.bottom > 599 ? [`${s} ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`] : [];
      }));
      if (bad.length) fail(`${name}-${lang}: outside the safe area: ${bad.join('; ')}`);
      await sharp(await tab.screenshot()).png({ compressionLevel: 9 }).toFile(join(out, `${name}-${lang}.png`));
      for (const [s, ratio] of await contrast(tab)) if (ratio < 4.5) fail(`${name}-${lang}: ${s} has contrast ${ratio.toFixed(2)}`);
    }
  }
} finally { await browser.close(); }
