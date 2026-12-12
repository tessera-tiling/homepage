// Walk over built output: one entry per dist/**/index.html with its route, locale and whether BaseLayout translates it.
// Mirrors BaseLayout.astro: only /<locale>/, /<locale>/download/ and /<locale>/support/ are translated; the root has no locale.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';

const LOCALE = /^[a-z]{2}(?:-[A-Za-z]+)?$/;

export function loadPages(dist) {
  const locales = readdirSync(dist, { withFileTypes: true })
    .filter((e) => e.isDirectory() && LOCALE.test(e.name) && existsSync(join(dist, e.name, 'index.html')))
    .map((e) => e.name)
    .sort();
  const pages = indexFiles(dist).map((file) => {
    const segs = file.slice(dist.length + 1).split(sep).slice(0, -1);
    const locale = locales.includes(segs[0]) ? segs[0] : null;
    const rest = (locale ? segs.slice(1) : segs).map((s) => `${s}/`).join('');
    const route = `/${locale ? `${locale}/` : ''}${rest}`;
    const translated = locale !== null && (rest === '' || rest === 'download/' || rest === 'support/');
    return { file, route, locale, rest, translated, html: readFileSync(file, 'utf8') };
  });
  return { locales, pages };
}

function indexFiles(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) indexFiles(p, out);
    else if (e.name === 'index.html') out.push(p);
  }
  return out.sort();
}
