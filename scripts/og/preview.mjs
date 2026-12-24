#!/usr/bin/env node
// Renders the social card designs: node scripts/og/preview.mjs <out-dir> [designs=a,b,c] [languages=en,de,ru,ja]
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const [out, designs = 'a,b,c', languages = 'en,de,ru,ja'] = process.argv.slice(2);
if (!out) throw new Error('usage: preview.mjs <out-dir> [designs] [languages]');
const LANGS = languages.split(',');
const file = (d, l) => join(resolve(out), `${d}-${l}.png`);
mkdirSync(resolve(out), { recursive: true });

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
try {
  const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const d of designs.split(',')) {
    const { default: card } = await import(`./${d}.mjs`);
    for (const l of LANGS) {
      await tab.setContent(card(l));
      await tab.waitForSelector('html[data-set]', { state: 'attached' });
      // Services crop the card, so logo, title and name stay in the middle 1080 x 567.
      const bad = await tab.evaluate(() => ['.logo.window', 'h1', '.name'].flatMap((s) => {
        const range = document.createRange();
        const el = document.querySelector(s);
        range.selectNodeContents(el);
        const r = s === '.logo.window' ? el.getBoundingClientRect() : range.getBoundingClientRect();
        return r.left < 60 || r.right > 1140 || r.top < 31 || r.bottom > 599 ? [`${s} ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`] : [];
      }));
      if (bad.length) { console.error(`${d}-${l}: outside the safe area: ${bad.join('; ')}`); process.exitCode = 1; }
      await tab.screenshot({ path: file(d, l) });
      for (const [s, ratio] of await contrast(tab)) if (ratio < 4.5) { console.error(`${d}-${l}: ${s} has contrast ${ratio.toFixed(2)}`); process.exitCode = 1; }
    }
  }
} finally { await browser.close(); }

const text = (t, size, x, y, fill = '#1b2430') => `<text x="${x}" y="${y}" font-family="Helvetica" font-size="${size}" fill="${fill}">${t}</text>`;
async function sheet(name, rows, width, height, labels, grounds = '') {
  const base = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#b9c4cd"/>${grounds}${labels}</svg>`);
  const layers = await Promise.all(rows.map(async ({ src, w, left, top }) => ({ input: await sharp(src).resize({ width: w }).png().toBuffer(), left, top })));
  await sharp(base).composite(layers).png().toFile(join(resolve(out), name));
}
const all = designs.split(',');
const H = 720;
await sheet('sheet.png', all.flatMap((d, i) => [
  { src: file(d, LANGS[0]), w: 1200, left: 90, top: 60 + i * H },
  { src: file(d, LANGS[0]), w: 300, left: 1360, top: 60 + i * H + 72 },
  { src: file(d, LANGS[0]), w: 300, left: 1360, top: 60 + i * H + 400 },
]), 1730, all.length * H + 30,
all.map((d, i) => text(d.toUpperCase().replaceAll('-', ' '), 30, 90, 46 + i * H)).join(''),
all.map((_, i) => `<rect x="1320" y="${60 + i * H}" width="380" height="302" fill="#fff"/><rect x="1320" y="${388 + i * H}" width="380" height="302" fill="#17212b"/>`).join(''));
const rest = LANGS.slice(1);
if (rest.length) {
  await sheet('languages.png', all.flatMap((d, i) => rest.flatMap((l, j) => [
    { src: file(d, l), w: 800, left: 80 + j * 830, top: 30 + i * 670 },
    { src: file(d, l), w: 300, left: 80 + j * 830 + 60, top: 480 + i * 670 },
    { src: file(d, l), w: 300, left: 80 + j * 830 + 440, top: 480 + i * 670 },
  ])), 80 + rest.length * 830, all.length * 670 + 20,
  all.map((d, i) => text(d.toUpperCase().replaceAll('-', ' '), 22, 80, 23 + i * 670)).join(''),
  all.flatMap((_, i) => rest.map((_, j) => `<rect x="${80 + j * 830}" y="${460 + i * 670}" width="400" height="198" fill="#fff"/><rect x="${480 + j * 830}" y="${460 + i * 670}" width="400" height="198" fill="#17212b"/>`)).join(''));
}
// Every still in one picture, the designs of a language side by side.
const cells = LANGS.flatMap((l) => all.map((d) => [d, l]));
const COLUMNS = Math.max(all.length, 4);
const at = (i) => ({ left: 30 + (i % COLUMNS) * 630, top: 50 + Math.floor(i / COLUMNS) * 375 });
await sheet('all.png', cells.map(([d, l], i) => ({ src: file(d, l), w: 600, ...at(i) })), 30 + COLUMNS * 630, 30 + Math.ceil(cells.length / COLUMNS) * 375,
  cells.map(([d, l], i) => text(`${l}, ${d.replaceAll('-', ' ')}`, 20, at(i).left, at(i).top - 10)).join(''));
