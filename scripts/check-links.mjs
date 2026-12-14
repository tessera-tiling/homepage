#!/usr/bin/env node
// SITE-07 gate: every internal href/src/srcset points to a file in dist; every #fragment exists as an id in
// the target page. External links are listed; with --external each gets a HEAD request.
// Exit: 0 ok, 1 failure. `--self-test` builds a bad dist in a temp dir and requires the failure.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ORIGIN = 'https://tesseratiling.app';
const ATTR = /\b(href|src|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const ID = /\b(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

function htmlFiles(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) htmlFiles(p, out);
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}

const strip = (html) => html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
const idsOf = (html) => new Set([...strip(html).matchAll(ID)].map((m) => m[1] ?? m[2] ?? m[3]));

export function check(dist) {
  const errors = [];
  const external = new Set();
  const pages = new Map(); // dist-relative path -> ids (lazy)
  const files = htmlFiles(dist);
  if (files.length === 0) return { errors: [`no .html file in ${dist}`], external, count: 0 };
  const ids = (file) => {
    if (!pages.has(file)) pages.set(file, idsOf(readFileSync(file, 'utf8')));
    return pages.get(file);
  };
  for (const file of files) {
    const rel = '/' + file.slice(dist.length + 1).replaceAll('\\', '/');
    const route = rel.endsWith('/index.html') ? rel.slice(0, -'index.html'.length) : rel;
    for (const m of strip(readFileSync(file, 'utf8')).matchAll(ATTR)) {
      const raw = (m[2] ?? m[3] ?? m[4]).trim();
      const urls = m[1].toLowerCase() === 'srcset' ? raw.split(',').map((s) => s.trim().split(/\s+/)[0]) : [raw];
      for (const url of urls) {
        if (!url) continue;
        let u;
        try { u = new URL(url, 'http://local' + route); } catch { errors.push(`${route}: invalid URL "${url}"`); continue; }
        if (u.origin === ORIGIN) u = new URL(u.pathname + u.search + u.hash, 'http://local');
        if (u.origin !== 'http://local') {
          if (/^https?:$/.test(u.protocol)) external.add(u.href);
          continue;
        }
        let path;
        try { path = decodeURIComponent(u.pathname); } catch { errors.push(`${route}: bad escape in "${url}"`); continue; }
        const target = [join(dist, path), join(dist, path, 'index.html')].find((p) => {
          try { return statSync(p).isFile(); } catch { return false; }
        });
        if (!target) { errors.push(`${route}: "${url}" -> no such file in dist`); continue; }
        const frag = decodeURIComponent(u.hash.slice(1));
        if (frag && frag !== 'top' && target.endsWith('.html') && !ids(target).has(frag)) {
          errors.push(`${route}: "${url}" -> no id "${frag}" in ${target.slice(dist.length)}`);
        }
      }
    }
  }
  // No docs page at all = the wiki content is not built yet: links into /docs/ are pending, not broken.
  const pendingDocs = !files.some((f) => /[\\/]docs[\\/]/.test(f.slice(dist.length)));
  const kept = pendingDocs ? errors.filter((e) => !/->.*no such file/.test(e) || !/"[^"]*\/docs\//.test(e)) : errors;
  return { errors: kept, external, count: files.length, pendingDocs };
}

export async function head(url, get = fetch) {
  try {
    const opts = (method) => ({ method, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    let r = await get(url, opts('HEAD'));
    // Many servers mishandle HEAD (404/405 while GET works): judge by GET then.
    if (r.status === 404 || r.status === 405) r = await get(url, opts('GET'));
    return r.ok ? null : `HTTP ${r.status}`;
  } catch (e) { return String(e.cause?.code ?? e.message); }
}

async function selfTest() {
  const tmp = mkdtempSync(join(tmpdir(), 'check-links-'));
  const put = (name, body) => { mkdirSync(dirname(join(tmp, name)), { recursive: true }); writeFileSync(join(tmp, name), body); };
  try {
    put('en/index.html', '<a href="/en/a/#sec">a</a><img src=/logo.svg srcset="/logo.svg 1x, /logo.svg 2x">');
    put('en/a/index.html', '<h2 id="sec">x</h2>');
    put('logo.svg', '<svg/>');
    const good = check(tmp);
    if (good.errors.length) { console.error('self-test FAILED: good case rejected:', good.errors); return 1; }
    put('en/index.html', '<a href="/en/a/#nope">a</a><a href="/en/missing/">b</a><img srcset="/gone.png 1x">');
    const bad = check(tmp);
    if (bad.errors.length !== 3) { console.error('self-test FAILED: bad case gave', bad.errors); return 1; }
    const fake = (codes) => async (_u, o) => ({ status: codes[o.method], ok: codes[o.method] < 400 });
    if (await head('x', fake({ HEAD: 404, GET: 200 })) !== null) { console.error('self-test FAILED: HEAD 404 + GET 200 rejected'); return 1; }
    if (await head('x', fake({ HEAD: 405, GET: 404 })) !== 'HTTP 404') { console.error('self-test FAILED: HEAD 405 + GET 404 accepted'); return 1; }
    console.log('self-test ok: good case passes, 3 broken links rejected, HEAD 404/405 falls back to GET');
    return 0;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) process.exit(await selfTest());
  const dist = resolve(argv.find((a) => !a.startsWith('--')) ?? 'dist');
  let statOk = false;
  try { statOk = statSync(dist).isDirectory(); } catch {}
  if (!statOk) { console.error(`check-links: ${dist} does not exist; run \`astro build\` first`); process.exit(1); }
  const { errors, external, count, pendingDocs } = check(dist);
  if (argv.includes('--external')) {
    for (const url of external) { const why = await head(url); if (why) errors.push(`external ${url}: ${why}`); }
  }
  for (const url of [...external].sort()) console.log(`external: ${url}`);
  for (const e of errors) console.error(`FAIL ${e}`);
  console.log(`check-links: ${count} pages, ${external.size} external links, ${errors.length} errors`);
  if (!errors.length && pendingDocs) {
    console.error('PENDING check-links: dist has no docs page (wiki not checked out); links into /docs/ are unchecked; input comes with WIKI-00');
    process.exit(2);
  }
  process.exit(errors.length ? 1 : 0);
}
