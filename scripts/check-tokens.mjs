#!/usr/bin/env node
// Token policy gate: literal colour/font/easing values may only live in
// src/styles/tokens.css, and every declared text/surface pair must meet its
// WCAG ratio in both light and dark themes. Dependency-free.
//
//   node scripts/check-tokens.mjs              check homepage/src
//   node scripts/check-tokens.mjs <root>       check <root>/src (fixture roots)
//   node scripts/check-tokens.mjs --self-test  prove the checker fails on bad input

import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(here, '..');
const TOKENS = join('src', 'styles', 'tokens.css');
const SCANNED = new Set(['.css', '.astro', '.ts', '.mjs']);

// Each pair: foreground token, background token, minimum WCAG contrast ratio.
export const PAIRS = [
  { fg: 'color-text', bg: 'color-bg', min: 4.5 },
  { fg: 'color-text', bg: 'color-surface', min: 4.5 },
  { fg: 'color-text', bg: 'color-surface-2', min: 4.5 },
  { fg: 'color-text-muted', bg: 'color-bg', min: 4.5 },
  { fg: 'color-brand', bg: 'color-bg', min: 4.5 },
  { fg: 'color-on-brand', bg: 'color-brand', min: 4.5 },
  { fg: 'color-tile-1', bg: 'color-surface', min: 3 },
  { fg: 'color-tile-2', bg: 'color-surface', min: 3 },
  { fg: 'color-tile-3', bg: 'color-surface', min: 3 },
  { fg: 'color-tile-4', bg: 'color-surface', min: 3 },
  { fg: 'color-border-control', bg: 'color-bg', min: 3 },
  { fg: 'color-state-ok', bg: 'color-state-ok-bg', min: 4.5 },
  { fg: 'color-state-mid', bg: 'color-state-mid-bg', min: 4.5 },
  { fg: 'color-state-bad', bg: 'color-state-bad-bg', min: 4.5 },
];

const LITERAL = [
  { re: /#[0-9a-fA-F]{3,8}\b(?![\w-])/, what: 'literal #hex colour' },
  { re: /\brgba?\(/, what: 'literal rgb( colour' },
  { re: /\bhsla?\(/, what: 'literal hsl( colour' },
  { re: /font-family\s*:(?!\s*var\()/, what: 'literal font-family' },
  { re: /cubic-bezier\(/, what: 'literal cubic-bezier easing' },
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (SCANNED.has(name.slice(name.lastIndexOf('.')))) out.push(p);
  }
  return out;
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

// Returns [{file, line, what, text}] for literal values outside tokens.css.
export function scanLiterals(root) {
  const src = join(root, 'src');
  const tokens = join(root, TOKENS);
  const findings = [];
  for (const file of walk(src)) {
    if (resolve(file) === resolve(tokens)) continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((text, i) => {
      for (const { re, what } of LITERAL) {
        if (re.test(text)) findings.push({ file: relative(root, file), line: i + 1, what, text: text.trim() });
      }
    });
  }
  return findings;
}

// Parses `--name: value;` declarations; light-dark(<light>, <dark>) yields one value per theme.
const LIGHT_DARK = /light-dark\(\s*((?:[^,()]|\([^()]*\))+?)\s*,\s*((?:[^,()]|\([^()]*\))+?)\s*\)/g;
function parseTokens(text) {
  const decl = (pick) => {
    const map = new Map();
    for (const m of stripComments(text).matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) map.set(m[1], m[2].trim().replace(LIGHT_DARK, pick));
    return map;
  };
  return { light: decl('$1'), dark: decl('$2') };
}

function resolveColour(name, map, depth = 0) {
  if (depth > 10) throw new Error(`cyclic token --${name}`);
  const value = map.get(name);
  if (value === undefined) throw new Error(`missing token --${name}`);
  const ref = value.match(/^var\(--([a-z0-9-]+)\)$/);
  if (ref) return resolveColour(ref[1], map, depth + 1);
  const hex = value.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  const rgb = value.match(/^rgb\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:\/\s*([\d.]+)%?\s*)?\)$/);
  if (rgb) {
    if (rgb[4] !== undefined && Number(rgb[4]) !== 100) throw new Error(`non-opaque token --${name}`);
    return [rgb[1], rgb[2], rgb[3]].map(Number);
  }
  throw new Error(`unsupported value for --${name}: ${value}`);
}

function luminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Returns problem strings, one per failing or unresolved pair and theme.
export function checkPairs(text) {
  const problems = [];
  const { light, dark } = parseTokens(text);
  for (const [theme, map] of [['light', light], ['dark', dark]]) {
    for (const p of PAIRS) {
      const where = `pair ${p.fg} on ${p.bg} [${theme}]`;
      try {
        const ratio = contrast(resolveColour(p.fg, map), resolveColour(p.bg, map));
        if (ratio < p.min) {
          problems.push(`${where}: ratio ${ratio.toFixed(2)} < ${p.min}`);
        }
      } catch (err) {
        problems.push(`${where}: ${err.message}`);
      }
    }
  }
  return problems;
}

export function check(root) {
  const failures = [];
  const tokensPath = join(root, TOKENS);
  let tokensText;
  try {
    tokensText = readFileSync(tokensPath, 'utf8');
  } catch {
    return { failures: [`${TOKENS}: cannot read token file`], literals: 0, pairs: 0 };
  }
  for (const f of scanLiterals(root)) {
    failures.push(`${f.file}:${f.line}: ${f.what}: ${f.text}`);
  }
  const pairProblems = checkPairs(tokensText);
  for (const p of pairProblems) failures.push(`${TOKENS}: ${p}`);
  return { failures, literals: failures.length - pairProblems.length, pairs: PAIRS.length * 2 };
}

function report(result) {
  for (const f of result.failures) console.error(`FAIL ${f}`);
  if (result.failures.length === 0) {
    console.log(`ok: no literal values outside ${TOKENS}; ${result.pairs} token pairs meet WCAG in light and dark`);
  }
  return result.failures.length === 0 ? 0 : 1;
}

function selfTest() {
  const base = mkdtempSync(join(tmpdir(), 'check-tokens-'));
  const fixture = (name, { css, tokens }) => {
    const root = join(base, name);
    mkdirSync(join(root, 'src', 'styles'), { recursive: true });
    writeFileSync(join(root, TOKENS), tokens ?? readFileSync(join(here, '..', TOKENS), 'utf8'));
    if (css !== undefined) writeFileSync(join(root, 'src', 'page.css'), css);
    return root;
  };
  const cases = [];
  const expectFail = (label, root, must) => {
    const result = check(root);
    const text = result.failures.join('\n');
    const ok = result.failures.length > 0 && must.every((m) => text.includes(m));
    cases.push([label, ok, text.split('\n')[0] ?? '(no failure)']);
  };
  const expectPass = (label, root) => {
    const result = check(root);
    cases.push([label, result.failures.length === 0, result.failures[0] ?? '']);
  };
  try {
    expectPass('clean fixture passes', fixture('clean', { css: '.a { color: var(--color-text); }\n' }));
    expectFail(
      'literal hex in css fails with file and line',
      fixture('hex', { css: '.a {\n  color: #123456;\n}\n' }),
      ['src/page.css:2', '#hex'],
    );
    expectPass('font-family via token passes', fixture('font-token', { css: 'p { font-family: var(--font-sans); }\n' }));
    expectFail(
      'literal font-family fails',
      fixture('font', { css: 'p { font-family: Arial; }\n' }),
      ['font-family'],
    );
    expectFail(
      'cubic-bezier outside tokens fails',
      fixture('ease', { css: 'p { transition: all .2s cubic-bezier(.2,0,0,1); }\n' }),
      ['cubic-bezier'],
    );
    // First --color-text declaration is the light one; a pale grey fails 4.5 on any light background.
    const lowContrast = readFileSync(join(here, '..', TOKENS), 'utf8').replace(/--color-text:[^;]+;/, '--color-text: #9aa5b1;');
    expectFail(
      'failing text pair reports pair, theme and ratio',
      fixture('ratio', { tokens: lowContrast }),
      ['pair color-text on color-bg [light]', 'ratio'],
    );
    const darkLow = readFileSync(join(here, '..', TOKENS), 'utf8').replace(/--color-text:[^;]+;/, '--color-text: light-dark(var(--ink), #2e3e4d);');
    expectFail(
      'failing dark half of light-dark() reports the dark theme',
      fixture('dark-ratio', { tokens: darkLow }),
      ['pair color-text on color-bg [dark]', 'ratio'],
    );
    const missing = readFileSync(join(here, '..', TOKENS), 'utf8').replace(/--color-on-brand:[^;]+;/, '');
    expectFail(
      'missing named token reports pair and token',
      fixture('missing', { tokens: missing }),
      ['pair color-on-brand on color-brand', 'missing token --color-on-brand'],
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
  let failed = 0;
  for (const [label, ok, detail] of cases) {
    console.log(`${ok ? 'PASS' : 'FAIL'} self-test: ${label}${ok ? '' : ` (${detail})`}`);
    if (!ok) failed += 1;
  }
  return failed === 0 ? 0 : 1;
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest();
  const root = argv.find((a) => !a.startsWith('--')) ?? DEFAULT_ROOT;
  return report(check(resolve(root)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
