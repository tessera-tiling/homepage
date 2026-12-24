#!/usr/bin/env node
// Renders the moving card A: node scripts/og/motion.mjs <out-dir> [rooms=dark,light] [language=en]
// Every piece keeps the start of its own glow in tessera-animated.svg, but all share one period, so the loop has no jump.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { card, levels } from './card.mjs';

const SECONDS = 6, FRAME_MS = 100, LIMIT = 600_000;
const [out, rooms = 'dark,light', lang = 'en'] = process.argv.slice(2);
if (!out) throw new Error('usage: motion.mjs <out-dir> [rooms] [language]');
mkdirSync(resolve(out), { recursive: true });
const count = SECONDS * 1000 / FRAME_MS;

/** The best quality below the limit, or the smallest file when none fits. */
async function fit(frames, options, encode) {
  let buffer;
  for (const option of options) {
    buffer = await encode(sharp(frames, { join: { animated: true } }), option).toBuffer();
    if (buffer.length <= LIMIT) return { buffer, option };
  }
  return { buffer, option: options.at(-1) };
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const room of rooms.split(',')) {
    await tab.setContent(card(lang, room));
    await tab.waitForSelector('html[data-set]', { state: 'attached' });
    const frames = [];
    for (let n = 0; n < count; n += 1) {
      await tab.evaluate((all) => all.forEach((l, i) => document.documentElement.style.setProperty(`--l${i}`, l)), levels(n / count));
      frames.push(await tab.screenshot());
    }
    const delay = frames.map(() => FRAME_MS);
    const webp = await fit(frames, [92, 90, 87, 84, 80, 70, 60], (s, quality) => s.webp({ quality, smartSubsample: true, effort: 5, delay, loop: 0 }));
    const gif = await fit(frames, [0, 2, 3, 4, 5, 6, 8, 12], (s, interFrameMaxError) => s.gif({ dither: 0, interFrameMaxError, effort: 7, delay, loop: 0 }));
    for (const [type, { buffer, option }] of Object.entries({ webp, gif })) {
      writeFileSync(join(resolve(out), `a-${room}-${lang}.${type}`), buffer);
      console.log(`a-${room}-${lang}.${type}: ${Math.round(buffer.length / 1024)} KB, ${count} frames, setting ${option}${buffer.length > LIMIT ? ' (OVER the limit)' : ''}`);
    }
  }
} finally { await browser.close(); }
