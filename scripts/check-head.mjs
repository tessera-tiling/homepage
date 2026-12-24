#!/usr/bin/env node
// Built-output gate over dist/**/index.html, in two parts.
// Head: one self canonical per page; `<html lang>` matches the page locale. A fallback page (untranslated docs page,
// canonical to its English page per DocsLayout) carries no alternates. Layout routes /<locale>/
// carry one rel="alternate" per locale plus x-default, all targets built. Other pages with alternates (translated docs)
// must point only at built routes. Only <head> is read.
// Shared links: every page names the card of its language, dark under docs/ and light elsewhere, with type, size and a
// description; the PNG is in the build, 1200x630 and under 600 KB.
// Language menu: every page lists all locales, `lang` equals `hreflang`, each link targets a built route.
// Exit: 0 ok, 1 failure. `--self-test` checks the checker on broken fixtures.
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { locales as expectedLocales } from '../src/lib/wiki-links.mjs';
import { loadPages } from './lib/built-pages.mjs';

const here = dirname(import.meta.filename);
const attrs = (s) => Object.fromEntries([...s.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const tagAttrs = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map((m) => attrs(m[1]));
const pathOf = (href) => new URL(href, 'https://check.invalid').pathname;

export function checkHeadPage(page, locales, routes) {
  const errors = [];
  const end = page.html.indexOf('</head>');
  if (end < 0) return [`${page.route}: no </head>`];
  const head = page.html.slice(0, end);
  const want = page.locale ?? 'en';
  const lang = tagAttrs(page.html, 'html')[0]?.lang;
  if (lang !== want) errors.push(`${page.route}: <html lang="${lang}">, expected "${want}"`);

  const selfPath = page.route === '/' ? '/en/' : page.route;
  const canonicals = tagAttrs(head, 'link').filter((a) => a.rel === 'canonical');
  const canonPath = canonicals.length === 1 ? pathOf(canonicals[0].href) : null;
  if (canonicals.length !== 1) errors.push(`${page.route}: ${canonicals.length} canonical links, expected 1`);
  else if (canonPath !== selfPath && canonPath !== `/en/${page.rest}`) errors.push(`${page.route}: canonical ${canonPath}, expected ${selfPath} or /en/${page.rest}`);
  const fallback = canonPath !== null && canonPath !== selfPath;

  const links = tagAttrs(head, 'link').filter((a) => a.rel === 'alternate' && a.hreflang);
  const alts = links.filter((a) => a.hreflang !== 'x-default');
  const xdef = links.filter((a) => a.hreflang === 'x-default');
  for (const a of alts) {
    if (!locales.includes(a.hreflang)) errors.push(`${page.route}: unexpected alternate ${a.hreflang}`);
    else if (!routes.has(pathOf(a.href))) errors.push(`${page.route}: alternate ${a.hreflang} targets missing route ${pathOf(a.href)}`);
  }
  if (fallback) {
    if (links.length) errors.push(`${page.route}: fallback page carries ${links.length} alternate links`);
    return errors;
  }
  if (!page.translated) {
    for (const x of xdef) if (!routes.has(pathOf(x.href))) errors.push(`${page.route}: x-default targets missing route ${pathOf(x.href)}`);
    return errors;
  }
  for (const l of locales) {
    const a = alts.find((x) => x.hreflang === l);
    if (!a) { errors.push(`${page.route}: no alternate for ${l}`); continue; }
    if (pathOf(a.href) !== `/${l}/${page.rest}`) errors.push(`${page.route}: alternate ${l} -> ${pathOf(a.href)}, expected /${l}/${page.rest}`);
  }
  if (xdef.length !== 1) errors.push(`${page.route}: ${xdef.length} x-default links, expected 1`);
  else if (pathOf(xdef[0].href) !== `/en/${page.rest}`) errors.push(`${page.route}: x-default -> ${pathOf(xdef[0].href)}, expected /en/${page.rest}`);
  return errors;
}

export function checkCardPage(page, dist) {
  const head = page.html.slice(0, page.html.indexOf('</head>'));
  const metas = Object.fromEntries(tagAttrs(head, 'meta').map((a) => [a.property ?? a.name, a.content]));
  const image = metas['og:image'];
  if (!image) return [`${page.route}: no og:image`];
  const errors = [];
  const want = `/og/${/^docs(\/|$)/.test(page.rest ?? '') ? 'docs' : 'home'}-${page.locale ?? 'en'}.png`;
  const path = pathOf(image);
  if (path !== want) errors.push(`${page.route}: card ${path}, expected ${want}`);
  for (const [name, value] of [['og:image:type', 'image/png'], ['og:image:width', '1200'], ['og:image:height', '630'], ['twitter:image', image]]) {
    if (metas[name] !== value) errors.push(`${page.route}: ${name} is ${metas[name]}, expected ${value}`);
  }
  if (!metas['og:image:alt'] || metas['twitter:image:alt'] !== metas['og:image:alt']) errors.push(`${page.route}: the card has no description`);
  const file = join(dist, path);
  if (!existsSync(file)) return [...errors, `${page.route}: ${path} is not in the build`];
  const png = readFileSync(file);
  if (png.length >= 600_000) errors.push(`${path}: ${png.length} bytes, expected less than 600000`);
  if (png.toString('latin1', 1, 4) !== 'PNG' || png.readUInt32BE(16) !== 1200 || png.readUInt32BE(20) !== 630) errors.push(`${path}: not a PNG of 1200x630`);
  return errors;
}

export function checkMenuPage(page, locales, routes) {
  const start = page.html.indexOf('data-language-menu');
  if (start < 0) return [`${page.route}: no language menu`];
  const menu = page.html.slice(start, page.html.indexOf('</details>', start));
  const links = tagAttrs(menu, 'a');
  const errors = [];
  const got = links.map((a) => a.hreflang).sort();
  if (got.join() !== [...locales].sort().join()) errors.push(`${page.route}: language menu lists [${got.join(',')}], expected all ${locales.length} locales`);
  for (const a of links) {
    if (a.lang !== a.hreflang) errors.push(`${page.route}: menu ${a.hreflang} has lang="${a.lang}"`);
    if (!routes.has(pathOf(a.href))) errors.push(`${page.route}: menu ${a.hreflang} -> missing route ${pathOf(a.href)}`);
  }
  return errors;
}

// `expected`: the locale list from src/lib/wiki-links.mjs; the build must produce exactly these locales.
export function checkHead(dist, expected) {
  const { locales, pages } = loadPages(dist);
  if (!pages.length) return Object.assign(['no index.html under dist: run astro build first'], { pages: 0 });
  const errors = [];
  if (locales.join() !== [...expected].sort().join()) errors.push(`built locales ${locales.join(',')} differ from ${[...expected].sort().join(',')}`);
  const routes = new Set(pages.map((p) => p.route));
  for (const p of pages) errors.push(...checkHeadPage(p, expected, routes), ...checkMenuPage(p, expected, routes), ...checkCardPage(p, dist));
  return Object.assign(errors, { pages: pages.length });
}

function selfTest() {
  const locales = ['en', 'pt-BR'];
  const alt = (l, p) => `<link rel="alternate" hreflang="${l}" href="https://x.example/${l}/${p}">`;
  const canon = (p) => `<link rel="canonical" href="https://x.example${p}">`;
  const xdef = (p) => `<link rel="alternate" hreflang="x-default" href="https://x.example/en/${p}">`;
  const menu = () => `<details data-language-menu><ul>${locales.map((l) => `<li><a href="/${l}/" lang="${l}" hreflang="${l}">${l}</a></li>`).join('')}</ul></details>`;
  const png = (width = 1200, size = 24) => {
    const bytes = Buffer.alloc(size);
    bytes.write('\x89PNG', 'latin1'); bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(630, 20);
    return bytes;
  };
  const card = (lang, kind = 'home') => {
    const url = `https://x.example/og/${kind}-${lang}.png`;
    return Object.entries({ 'og:image': url, 'og:image:type': 'image/png', 'og:image:width': 1200, 'og:image:height': 630, 'og:image:alt': 'Card', 'twitter:image': url, 'twitter:image:alt': 'Card' })
      .map(([name, value]) => `<meta property="${name}" content="${value}">`).join('');
  };
  const page = (lang, head, kind) => `<!doctype html><html lang="${lang}"><head>${head}${card(lang, kind)}</head><body>${menu()}</body></html>`;
  const translated = (l, p) => page(l, canon(`/${l}/${p}`) + alt('en', p) + alt('pt-BR', p) + xdef(p));
  const good = () => ({
    'index.html': page('en', canon('/en/')),
    'en/index.html': translated('en', ''),
    'pt-BR/index.html': translated('pt-BR', ''),
    'pt-BR/docs/index.html': page('pt-BR', canon('/en/docs/'), 'docs'),
    'en/docs/index.html': page('en', canon('/en/docs/') + alt('en', 'docs/') + alt('pt-BR', 'docs/'), 'docs'),
    ...Object.fromEntries(['home', 'docs'].flatMap((kind) => locales.map((l) => [`og/${kind}-${l}.png`, png()]))),
  });
  const build = (files) => {
    const dir = mkdtempSync(join(tmpdir(), 'check-head-'));
    for (const [rel, html] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), html);
    }
    return dir;
  };
  const run = (files) => {
    const dir = build(files);
    try { return checkHead(dir, locales); } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const clean = run(good());
  if (clean.length) { console.error(`self-test FAILED: good build rejected: ${clean.join('; ')}`); return 1; }
  const cases = {
    'missing canonical': (f) => { f['en/index.html'] = f['en/index.html'].replace(canon('/en/'), ''); },
    'wrong html lang': (f) => { f['pt-BR/index.html'] = f['pt-BR/index.html'].replace('lang="pt-BR"', 'lang="en"'); },
    'alternates on fallback page': (f) => { f['pt-BR/docs/index.html'] = page('pt-BR', canon('/en/docs/') + alt('en', 'docs/'), 'docs'); },
    'missing locale alternate': (f) => { f['en/index.html'] = f['en/index.html'].replace(alt('pt-BR', ''), ''); },
    'alternate to missing route': (f) => { f['en/index.html'] = f['en/index.html'].replace(alt('pt-BR', ''), alt('pt-BR', 'nope/')); },
    'docs alternate to missing route': (f) => { f['en/docs/index.html'] = f['en/docs/index.html'].replace('/pt-BR/docs/', '/pt-BR/nope/'); },
    'missing x-default': (f) => { f['en/index.html'] = f['en/index.html'].replace(xdef(''), ''); },
    'fallback canonical to other path': (f) => { f['pt-BR/docs/index.html'] = page('pt-BR', canon('/pt-BR/other/'), 'docs'); },
    'built locale set differs': (f) => { f['de/index.html'] = page('de', canon('/de/')); },
    'card in another language': (f) => { f['en/index.html'] = f['en/index.html'].replaceAll('home-en', 'home-pt-BR'); },
    'light card on a docs page': (f) => { f['en/docs/index.html'] = f['en/docs/index.html'].replaceAll('docs-en.png', 'home-en.png'); },
    'card without description': (f) => { f['en/index.html'] = f['en/index.html'].replaceAll('content="Card"', 'content=""'); },
    'missing card file': (f) => { delete f['og/docs-en.png']; },
    'card of another size': (f) => { f['og/home-en.png'] = png(1000); },
    'card of 600 KB': (f) => { f['og/home-en.png'] = png(1200, 600_000); },
    'menu missing a locale': (f) => { f['en/index.html'] = f['en/index.html'].replace(/<li><a href="\/pt-BR\/" [^]*?<\/li>/, ''); },
    'menu lang differs from hreflang': (f) => { f['en/index.html'] = f['en/index.html'].replace('lang="pt-BR"', 'lang="en"'); },
    'menu link to missing route': (f) => { f['en/index.html'] = f['en/index.html'].replace('href="/pt-BR/"', 'href="/pt-BR/nope/"'); },
  };
  for (const [name, breakIt] of Object.entries(cases)) {
    const files = good();
    breakIt(files);
    if (run(files).length === 0) { console.error(`self-test FAILED: "${name}" accepted`); return 1; }
  }
  console.log(`self-test ok: good build passes, ${Object.keys(cases).length} broken builds rejected`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  if (process.argv.includes('--self-test')) process.exit(selfTest());
  const dist = join(here, '..', 'dist');
  const errors = checkHead(dist, expectedLocales);
  for (const e of errors) console.error(`FAIL ${e}`);
  if (errors.length) process.exit(1);
  console.log(`${errors.pages} pages: canonical, html lang, alternates and language menu consistent`);
}
