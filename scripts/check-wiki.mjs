#!/usr/bin/env node
// SITE-07 gate for the wiki submodule: pages vs sidebarGroups, links, images, assets copies, stale phrases.
// Usage: check-wiki.mjs [wikiDir=./wiki] [--self-test]
// Exit: 0 ok, 1 failure, 2 PENDING (the wiki checkout is missing or empty: the input does not exist yet).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const here = dirname(import.meta.filename);
const repoRoot = resolve(here, '..');
const ASSETS = join('src', 'assets', 'app');
const LOGO = 'app.tesseratiling.Tessera.svg';
// Layout drawings that must exist on both sides (the dir compare alone passes when both lack one).
const REQUIRED_LAYOUTS = ['centered.svg', 'adaptive-columns.svg'];
// Expired wording: [label, test on one line].
const STALE = [
  ['"General page"', (l) => /General page/i.test(l)],
  ['"adwaita feature"', (l) => /adwaita.{1,3}feature/i.test(l)],
  ['"~/.config/tessera" on a line about macOS', (l) => l.includes('~/.config/tessera') && /macos/i.test(l)],
];

const mdPages = (dir) => readdirSync(dir).filter((n) => n.endsWith('.md')).map((n) => n.slice(0, -3));
const read = (p) => readFileSync(p);

export function sidebarPages(docsUiSource) {
  const block = docsUiSource.match(/sidebarGroups[^=]*=\s*\[([\s\S]*?)\n\];/)?.[1];
  if (!block) throw new Error('sidebarGroups not found in docs-ui.ts');
  return [...block.matchAll(/pages:\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
}

function sameFiles(a, b, what, errors) {
  if (!existsSync(a)) { errors.push(`${what}: ${a} is missing`); return; }
  if (!existsSync(b)) { errors.push(`${what}: ${b} is missing`); return; }
  const names = (d) => readdirSync(d).sort();
  const [na, nb] = [names(a), names(b)];
  for (const n of new Set([...na, ...nb])) {
    if (!na.includes(n) || !nb.includes(n)) errors.push(`${what}: ${n} exists on one side only`);
    else if (!read(join(a, n)).equals(read(join(b, n)))) errors.push(`${what}: ${n} differs from src/assets/app`);
  }
}

export function check(wiki, root, pages) {
  const errors = [];
  const files = mdPages(wiki).filter((n) => !n.startsWith('_'));
  const listed = new Set(pages);
  for (const p of pages) if (!files.includes(p)) errors.push(`sidebarGroups lists "${p}" but wiki/${p}.md does not exist`);
  for (const f of files) if (!listed.has(f)) errors.push(`wiki/${f}.md is not listed in sidebarGroups`);
  const known = new Set(files);
  const link = (text, file) => {
    const t = text.trim().split('#')[0].replace(/\.md$/, '');
    if (t && !known.has(t)) errors.push(`${file}: link to unknown page "${t}"`);
  };
  for (const name of mdPages(wiki)) {
    const body = readFileSync(join(wiki, name + '.md'), 'utf8');
    const prose = body.replace(/^(```|~~~)[\s\S]*?^\1/gm, '');
    for (const m of prose.matchAll(/\[\[([^\]]+)\]\]/g)) link(m[1].split('|').pop(), name);
    for (const m of prose.matchAll(/(!?)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const url = m[2];
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(url)) continue;
      if (url.startsWith('images/') || m[1]) {
        const path = decodeURIComponent(url.split(/[?#]/)[0]);
        if (!path.startsWith('images/') || !existsSync(join(wiki, path))) errors.push(`${name}: image "${url}" does not exist under wiki/images/`);
      } else link(url, name);
    }
    body.split('\n').forEach((line, i) => {
      for (const [label, hit] of STALE) if (hit(line)) errors.push(`${name}.md:${i + 1}: expired wording ${label}`);
    });
  }
  const sidebar = join(wiki, '_Sidebar.md');
  if (existsSync(sidebar)) {
    const text = readFileSync(sidebar, 'utf8');
    const order = [...text.matchAll(/\[\[([^\]]+)\]\]|\]\(([^)#\s]+)\)/g)].map((m) => (m[1] ? m[1].split('|').pop() : m[2]).trim().replace(/\.md$/, ''));
    if (order.join() !== pages.join()) errors.push('_Sidebar.md and sidebarGroups do not list the same pages in the same order');
  }
  sameFiles(join(wiki, 'images', 'layouts'), join(root, ASSETS, 'layouts'), 'wiki/images/layouts', errors);
  for (const n of REQUIRED_LAYOUTS) {
    for (const [side, dir] of [['wiki/images/layouts', join(wiki, 'images', 'layouts')], ['src/assets/app/layouts', join(root, ASSETS, 'layouts')]]) {
      if (!existsSync(join(dir, n))) errors.push(`${side}/${n} is missing`);
    }
  }
  const [wl, al] = [join(wiki, 'images', LOGO), join(root, ASSETS, 'icons', LOGO)];
  if (!existsSync(wl) || !existsSync(al)) errors.push(`logo ${LOGO}: missing on one side`);
  else if (!read(wl).equals(read(al))) errors.push(`logo ${LOGO} differs from src/assets/app/icons`);
  errors.push(...screenshotErrors(join(wiki, 'images', 'screenshots')));
  return errors;
}

// Manifest entries <-> PNG files, both ways; png_sha256 must match the file bytes.
export function screenshotErrors(dir) {
  if (!existsSync(dir)) return [];
  const manifest = join(dir, 'SOURCES.json');
  if (!existsSync(manifest)) return ['wiki/images/screenshots has no SOURCES.json'];
  const errors = [];
  const entries = JSON.parse(readFileSync(manifest, 'utf8'));
  const pngs = [];
  const walk = (d, rel) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const r = rel ? `${rel}/${n}` : n;
      if (statSync(p).isDirectory()) walk(p, r);
      else if (n.endsWith('.png')) pngs.push(r);
    }
  };
  walk(dir, '');
  const listed = new Set(entries.map((e) => e.file));
  for (const f of pngs) if (!listed.has(f)) errors.push(`screenshots/${f} is not listed in SOURCES.json`);
  for (const e of entries) {
    const p = join(dir, e.file);
    if (!existsSync(p)) { errors.push(`SOURCES.json lists "${e.file}" but the file is missing`); continue; }
    const digest = createHash('sha256').update(readFileSync(p)).digest('hex');
    if (e.png_sha256 !== digest) errors.push(`screenshots/${e.file}: png_sha256 does not match the file`);
  }
  return errors;
}


function selfTest() {
  const tmp = mkdtempSync(join(tmpdir(), 'check-wiki-'));
  const put = (name, body) => { mkdirSync(dirname(join(tmp, name)), { recursive: true }); writeFileSync(join(tmp, name), body); };
  const pages = ['Home', 'install'];
  const reset = () => {
    rmSync(tmp, { recursive: true, force: true });
    put('wiki/Home.md', 'See [[Install|install]] and ![x](images/a.svg).\n```\n[[not|checked]]\n```\n');
    put('wiki/install.md', 'Back to [Home](Home).\n');
    put('wiki/images/layouts/l.svg', '<svg/>');
    put('wiki/images/a.svg', '<svg/>');
    for (const n of REQUIRED_LAYOUTS) { put(`wiki/images/layouts/${n}`, '<svg/>'); put(join(ASSETS, 'layouts', n), '<svg/>'); }
    put(`wiki/images/${LOGO}`, '<svg>logo</svg>');
    put(join(ASSETS, 'layouts', 'l.svg'), '<svg/>');
    put(join(ASSETS, 'icons', LOGO), '<svg>logo</svg>');
    put('wiki/images/screenshots/p/a.png', 'png');
    put('wiki/images/screenshots/SOURCES.json', JSON.stringify([{ file: 'p/a.png', png_sha256: createHash('sha256').update('png').digest('hex') }]));
  };
  const run = () => check(join(tmp, 'wiki'), tmp, pages);
  try {
    reset();
    const good = run();
    if (good.length) { console.error('self-test FAILED: good case rejected:', good); return 1; }
    const breaks = {
      'missing page': () => rmSync(join(tmp, 'wiki/install.md')),
      'unlisted page': () => put('wiki/extra.md', 'x'),
      'broken link': () => put('wiki/install.md', '[[Gone|gone]]'),
      'missing image': () => put('wiki/Home.md', '![x](images/none.png)'),
      'stale phrase': () => put('wiki/install.md', 'Open the General page.'),
      'diverging logo': () => put(`wiki/images/${LOGO}`, '<svg>old</svg>'),
      'unlisted screenshot': () => put('wiki/images/screenshots/p/b.png', 'png'),
      'dangling manifest entry': () => rmSync(join(tmp, 'wiki/images/screenshots/p/a.png')),
      'screenshot hash mismatch': () => put('wiki/images/screenshots/p/a.png', 'changed'),
      'missing centered layout': () => { rmSync(join(tmp, 'wiki/images/layouts/centered.svg')); rmSync(join(tmp, ASSETS, 'layouts/centered.svg')); },
      'missing adaptive-columns layout': () => { rmSync(join(tmp, 'wiki/images/layouts/adaptive-columns.svg')); rmSync(join(tmp, ASSETS, 'layouts/adaptive-columns.svg')); },
      'diverging layout': () => put('wiki/images/layouts/l.svg', '<svg old/>'),
    };
    for (const [name, apply] of Object.entries(breaks)) {
      reset();
      apply();
      if (run().length === 0) { console.error(`self-test FAILED: "${name}" accepted`); return 1; }
    }
    console.log(`self-test ok: good case passes, ${Object.keys(breaks).length} broken cases rejected`);
    return 0;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) process.exit(selfTest());
  const wiki = resolve(argv.find((a) => !a.startsWith('--')) ?? join(here, '..', 'wiki'));
  if (!existsSync(wiki) || !readdirSync(wiki).some((n) => n.endsWith('.md'))) {
    console.error(`PENDING check-wiki: ${wiki} has no pages (submodule not checked out); input comes with WIKI-00`);
    process.exit(2);
  }
  const pages = sidebarPages(readFileSync(join(here, '..', 'src', 'lib', 'docs-ui.ts'), 'utf8'));
  const errors = check(wiki, repoRoot, pages);
  for (const e of errors) console.error(`FAIL ${e}`);
  console.log(`check-wiki: ${mdPages(wiki).length} pages, ${errors.length} errors`);
  process.exit(errors.length ? 1 : 0);
}
