#!/usr/bin/env node
// Renders the committed raster brand assets from the app icon SVG:
//   public/og/tessera.png        1200x630 social card: teal field, centred icon, four colour swatches
//   public/apple-touch-icon.png  180x180 touch icon: the icon on a transparent background
//
//   node scripts/render-og.mjs              write both assets
//   node scripts/render-og.mjs --check      fail if a committed asset differs from a fresh render
//   node scripts/render-og.mjs --self-test  prove dimension and drift checks behave
//
// No text is drawn, so output does not depend on installed fonts.

import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..');
const SOURCE = join(ROOT, 'src/assets/app/icons/app.tesseratiling.Tessera.svg');

const OUTPUTS = {
  og: { path: join(ROOT, 'public/og/tessera.png'), render: renderOg },
  touch: { path: join(ROOT, 'public/apple-touch-icon.png'), render: renderTouch },
};

// Measured from the committed OG card. The icon's tile is 80% of the 256-unit viewBox,
// so a 340px raster gives a 272px tile, matching the card.
const OG = { width: 1200, height: 630, background: '#0b747f', iconSize: 340, iconLeft: 430, iconTop: 100 };
const SWATCHES = { y: 520, size: 56, gap: 24, radius: 10, colours: ['#0e93a1', '#e8590c', '#e0457b', '#1f9d55'] };

// density raises the vector rasterisation so every target size is downsampled from a sharp source.
function iconAt(size) {
  return sharp(readFileSync(SOURCE), { density: 288 }).resize(size, size).png().toBuffer();
}

async function renderOg() {
  const rowWidth = SWATCHES.colours.length * SWATCHES.size + (SWATCHES.colours.length - 1) * SWATCHES.gap;
  const rowLeft = (OG.width - rowWidth) / 2;
  const rects = SWATCHES.colours
    .map((fill, i) => {
      const x = rowLeft + i * (SWATCHES.size + SWATCHES.gap);
      return `<rect x="${x}" y="${SWATCHES.y}" width="${SWATCHES.size}" height="${SWATCHES.size}" rx="${SWATCHES.radius}" fill="${fill}"/>`;
    })
    .join('');
  const frame = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${OG.width}" height="${OG.height}">` +
    `<rect width="${OG.width}" height="${OG.height}" fill="${OG.background}"/>${rects}</svg>`,
  );
  const icon = await iconAt(OG.iconSize);
  return sharp(frame)
    .composite([{ input: icon, left: OG.iconLeft, top: OG.iconTop }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function renderTouch() {
  return sharp(readFileSync(SOURCE), { density: 288 })
    .resize(180, 180)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function renderAll() {
  const out = {};
  for (const [key, { render }] of Object.entries(OUTPUTS)) out[key] = await render();
  return out;
}

export async function assertDimensions(buffers) {
  const og = await sharp(buffers.og).metadata();
  const touch = await sharp(buffers.touch).metadata();
  if (og.width !== 1200 || og.height !== 630) throw new Error(`og is ${og.width}x${og.height}, want 1200x630`);
  if (touch.width !== 180 || touch.height !== 180) throw new Error(`touch is ${touch.width}x${touch.height}, want 180x180`);
}

// Committed renders can differ from fresh ones by libvips resampling noise across
// architectures, so compare pixels tolerantly, not byte-for-byte.
const PIXEL_TOLERANCE = 2; // mean absolute per-channel delta

async function meanChannelDelta(a, b) {
  const [pa, pb] = await Promise.all([
    sharp(a).ensureAlpha().raw().toBuffer(),
    sharp(b).ensureAlpha().raw().toBuffer(),
  ]);
  if (pa.length !== pb.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < pa.length; i += 1) sum += Math.abs(pa[i] - pb[i]);
  return sum / pa.length;
}

// Returns the committed asset paths whose pixels differ from the fresh render (or are missing).
export async function staleAssets(buffers, outputs = OUTPUTS) {
  const stale = [];
  for (const [key, { path }] of Object.entries(outputs)) {
    let committed;
    try {
      committed = readFileSync(path);
    } catch {
      stale.push(`${path} (missing)`);
      continue;
    }
    if (committed.equals(buffers[key])) continue;
    let delta;
    try {
      delta = await meanChannelDelta(committed, buffers[key]);
    } catch {
      stale.push(path); // undecodable committed asset counts as stale
      continue;
    }
    if (delta > PIXEL_TOLERANCE) stale.push(path);
  }
  return stale;
}

async function selfTest() {
  const base = mkdtempSync(join(tmpdir(), 'render-og-'));
  const fresh = await renderAll();
  const cases = [];
  try {
    await assertDimensions(fresh);
    cases.push(['dimensions are 1200x630 and 180x180', true]);

    const fixtures = { og: { path: join(base, 'og.png') }, touch: { path: join(base, 'touch.png') } };
    writeFileSync(fixtures.og.path, fresh.og);
    writeFileSync(fixtures.touch.path, fresh.touch);
    cases.push(['matching committed files pass', (await staleAssets(fresh, fixtures)).length === 0]);

    // single-pixel channel noise mimics cross-architecture resampling drift and must pass
    const meta = await sharp(fresh.og).metadata();
    const raw = await sharp(fresh.og).ensureAlpha().raw().toBuffer();
    raw[0] ^= 0xff;
    writeFileSync(fixtures.og.path, await sharp(raw, { raw: { width: meta.width, height: meta.height, channels: 4 } }).png().toBuffer());
    cases.push(['single-pixel render noise passes', (await staleAssets(fresh, fixtures)).length === 0]);

    writeFileSync(fixtures.og.path, await sharp(fresh.og).tint({ r: 255, g: 64, b: 64 }).png().toBuffer());
    const drifted = await staleAssets(fresh, fixtures);
    cases.push(['drifted og png is detected', drifted.length === 1 && drifted[0] === fixtures.og.path]);

    const missing = { touch: { path: join(base, 'absent.png') } };
    cases.push(['missing committed file is detected', (await staleAssets(fresh, missing)).length === 1]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
  let failed = 0;
  for (const [label, ok] of cases) {
    console.log(`${ok ? 'PASS' : 'FAIL'} self-test: ${label}`);
    if (!ok) failed += 1;
  }
  return failed === 0 ? 0 : 1;
}

async function main(argv) {
  if (argv.includes('--self-test')) return selfTest();
  const buffers = await renderAll();
  await assertDimensions(buffers);
  if (argv.includes('--check')) {
    const stale = await staleAssets(buffers);
    if (stale.length) {
      for (const p of stale) console.error(`STALE ${p}: regenerate with node scripts/render-og.mjs`);
      return 1;
    }
    console.log('ok: committed og and touch icon match the render');
    return 0;
  }
  for (const [key, { path }] of Object.entries(OUTPUTS)) writeFileSync(path, buffers[key]);
  console.log(`wrote ${Object.values(OUTPUTS).map((o) => o.path).join(', ')}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
