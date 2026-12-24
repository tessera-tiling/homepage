#!/usr/bin/env node
// SITE-05 gate: the ten site catalogs in src/i18n/*.json have the same keys and the same `{name}` markers
// as en.json (the reference), no empty value, and no value left in English.
// Exit: 0 ok, 1 failure. `--self-test` checks the checker on broken catalogs.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { locales } from '../src/lib/wiki-links.mjs';

const here = dirname(import.meta.filename);

// Proper names and acronyms: a value made only of these (plus digits, markers and punctuation) may equal English.
const NAMES = ['Tessera Pro', 'Tessera', 'GitHub', 'GNOME', 'KDE Plasma', 'macOS', 'Windows', 'Xfce', 'HUD', 'MCP', 'YAML', 'JavaScript'];
// Real cognates: this word is spelled the same in English and in that language. locale -> keys.
const COGNATES = {
  'pt-BR': ['nav.layouts', 'proTab.layouts', 'docs.menu', 'gallery.count'],
  fr: ['proTab.sessions', 'nav.docs', 'nav.install', 'nav.config', 'docs.menu', 'docs.important', 'docs.guides', 'docs.note'],
  de: ['nav.install', 'nav.layouts', 'proTab.layouts', 'theme.system'],
  it: ['nav.home', 'docs.menu'],
};

const markers = (s) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
const onlyNames = (s) => NAMES.reduce((rest, n) => rest.split(n).join(''), s).replace(/[\s\d\p{P}\p{S}]|\{\w+\}/gu, '') === '';

// `catalogs`: locale -> flat key/value object. `dirLocales`: the locale list of src/lib/wiki-links.mjs.
export function check({ catalogs, dirLocales }) {
  const errors = [];
  const locales = Object.keys(catalogs).sort();
  if (locales.join() !== [...dirLocales].sort().join()) errors.push(`locales ${locales.join(',')} differ from the locale list in src/lib/wiki-links.mjs: ${[...dirLocales].sort().join(',')}`);
  const en = catalogs.en;
  if (!en) return [...errors, 'en.json (the reference) is missing'];
  let missing = 0;
  let extra = 0;
  for (const loc of locales) {
    if (loc === 'en') continue;
    const cat = catalogs[loc];
    for (const key of Object.keys(en)) {
      if (!(key in cat)) { missing++; errors.push(`${loc}: missing ${key}`); continue; }
      const value = cat[key];
      if (typeof value !== 'string' || value.trim() === '') errors.push(`${loc}: empty ${key}`);
      else if (markers(value) !== markers(en[key])) errors.push(`${loc}: ${key} has markers [${markers(value)}], en has [${markers(en[key])}]`);
      else if (value === en[key] && !onlyNames(value) && !(COGNATES[loc] ?? []).includes(key)) errors.push(`${loc}: ${key} is still English`);
    }
    for (const key of Object.keys(cat)) if (!(key in en)) { extra++; errors.push(`${loc}: extra ${key}`); }
  }
  for (const [key, value] of Object.entries(en)) if (typeof value !== 'string' || value.trim() === '') errors.push(`en: empty ${key}`);
  return Object.assign(errors, { locales: locales.length, keys: Object.keys(en).length, missing, extra });
}

function selfTest() {
  const base = { 'a.b': 'Hello {name}', 'a.c': 'Tessera' };
  const good = { en: base, 'pt-BR': { 'a.b': 'Olá {name}', 'a.c': 'Tessera' } };
  const dir = ['en', 'pt-BR'];
  if (check({ catalogs: good, dirLocales: dir }).length) { console.error('self-test FAILED: good case rejected'); return 1; }
  const pt = (o) => ({ ...good, 'pt-BR': { ...good['pt-BR'], ...o } });
  const cases = {
    'missing key': { catalogs: { ...good, 'pt-BR': { 'a.b': 'Olá {name}' } }, dirLocales: dir },
    'extra key': { catalogs: pt({ 'a.d': 'x' }), dirLocales: dir },
    'empty value': { catalogs: pt({ 'a.b': ' ' }), dirLocales: dir },
    'marker differs': { catalogs: pt({ 'a.b': 'Olá {nome}' }), dirLocales: dir },
    'still English': { catalogs: pt({ 'a.b': 'Hello {name}' }), dirLocales: dir },
    'locale list differs': { catalogs: good, dirLocales: [...dir, 'ko'] },
  };
  for (const [name, input] of Object.entries(cases)) {
    if (check(input).length === 0) { console.error(`self-test FAILED: "${name}" accepted`); return 1; }
  }
  const tmp = mkdtempSync(join(tmpdir(), 'check-i18n-'));
  try {
    mkdirSync(join(tmp, 'dir'));
    writeFileSync(join(tmp, 'dir', 'x.json'), '{}');
    if (load(join(tmp, 'dir')).x === undefined) { console.error('self-test FAILED: load'); return 1; }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  console.log(`self-test ok: good case passes, ${Object.keys(cases).length} broken cases rejected`);
  return 0;
}

const load = (dir) => Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => [f.slice(0, -5), JSON.parse(readFileSync(join(dir, f), 'utf8'))]));

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  if (process.argv.includes('--self-test')) process.exit(selfTest());
  const catalogs = load(join(here, '..', 'src', 'i18n'));
  const errors = check({ catalogs, dirLocales: locales });
  for (const e of errors) console.error(`FAIL ${e}`);
  if (errors.length) process.exit(1);
  console.log(`${errors.locales} locales, ${errors.keys} keys, ${errors.missing} missing, ${errors.extra} extra`);
}
