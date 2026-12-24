import assert from 'node:assert/strict';
import { boxes, LAYOUTS } from '../src/components/landing/story-layouts.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { desktopPackage } from '../src/lib/download.mjs';
import { locales } from '../src/lib/wiki-links.mjs';

const root = resolve(import.meta.dirname, '..');
const read = (...path) => readFileSync(join(...path), 'utf8');
const count = readdirSync(join(root, 'src/assets/app/layouts')).filter(f => f.endsWith('.svg')).length;
const minimum = [1,2,3,4,5,6,7,8,10,11,12,13,14,15,17,18,19,20,21,22,23,24].map(i => 'landing.feature' + i);
const access = ['keyboard','contrast','motion','order','names'].map(id => 'access.' + id);
const normalize = text => text.replace(/\s+/gu, ' ').trim();
const escape = text => normalize(text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll("'",'&#39;').replaceAll('"','&quot;'));
const hidden = /\s(?:hidden|inert|aria-hidden="true")|(?:display:\s*none|opacity:\s*0\b|visibility:\s*hidden)/i;

// Derive the contract from the catalogs, independently of the display order.
function pairs(catalogs) {
  const keys = new Set([...minimum, ...access]);
  for (const messages of Object.values(catalogs)) {
    for (const key of Object.keys(messages)) {
      const match = /^(landing\.feature\d+|access\.\w+)\.(title|body)$/.exec(key);
      if (match) keys.add(match[1]);
    }
  }
  return keys;
}

function check(locale, catalog, html, keys) {
  const errors = [];
  const source = html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, '');
  if (/mod[1-4]/i.test(source)) errors.push(locale + ': internal modifier name on the landing page');
  const articles = [...source.matchAll(/<article\b[^>]*data-feature="([^"]+)"[^>]*>[\s\S]*?<\/article>/g)];
  for (const key of keys) {
    const matches = articles.filter(m => m[1] === key);
    const item = matches[0]?.[0] || '';
    for (const [part, tag] of [['title','h[34]'], ['body','p']]) {
      const id = key + '.' + part;
      const expected = catalog[id]?.replaceAll('{n}', String(count));
      const actual = item.match(new RegExp('<' + tag + '\\b[^>]*>([^<]*)</' + tag + '>'))?.[1];
      if (matches.length !== 1 || hidden.test(item) || !expected || !actual || normalize(actual) !== escape(expected))
        errors.push(locale + ': ' + id + ' missing, hidden, duplicated or different');
    }
  }
  return errors;
}

// A single main pane gets half the screen. The rest share the other half.
for (const name of ['column', 'row']) {
  assert.deepEqual(LAYOUTS[name](1), [[0, 0, 1, 1]]);
  for (const n of [2, 3, 5]) {
    const panes = LAYOUTS[name](n);
    assert.equal(panes.length, n);
    let offset = 0;
    for (const [i, rect] of panes.entries()) {
      const size = i === 0 ? .5 : .5 / (n - 1);
      assert.deepEqual(rect, name === 'column' ? [offset, 0, size, 1] : [0, offset, 1, size], name);
      offset += size;
    }
  }
}

// Independent inventory of the six licensed features, in reading order.
const proItems = ['agents', 'sessions', 'profiles', 'layouts', 'presets', 'sync'];
function checkPro(locale, catalog, html) {
  const errors = [];
  const blocks = [...html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .matchAll(/<article\b[^>]*data-pro="([^"]+)"[^>]*>[\s\S]*?<\/article>/g)];
  const hero = html.match(/<header\b[^>]*class="hero"[^>]*>[\s\S]*?<\/header>/)?.[0];
  if (!hero?.includes('href="#pro"'))
    errors.push(locale + ': missing hero link to Pro');
  if (blocks.map(m => m[1]).join() !== proItems.join()) errors.push(locale + ': incomplete or reordered Pro highlights');
  for (const id of proItems) {
    const block = blocks.find(m => m[1] === id)?.[0] ?? '';
    const title = catalog['highlight.' + id];
    const body = catalog[id === 'agents' ? 'landing.assistant' : id === 'layouts' ? 'landing.feature3.body' : 'pro.' + id];
    if (!title || !block.includes('>' + escape(title) + '</h4>') || !block.includes('>' + escape(body) + '</p>') ||
        !block.includes('data-scene') || !block.includes('class="win ') || hidden.test(block.split('>')[0]))
      errors.push(locale + ': missing Pro highlight, action or illustration for ' + id);
  }
  errors.push(...checkPrompts(locale, catalog, blocks.find(m => m[1] === 'agents')?.[0] ?? ''));
  return errors;
}

function checkPrompts(locale, catalog, html) {
  const errors = [];
  const prompts = [...html.matchAll(/<li\b[^>]*data-prompt="([^"]+)"[^>]*>[\s\S]*?<\/li>/g)];
  if (!catalog['prompt.limits'] || !html.includes('>' + escape(catalog['prompt.limits']) + '</p>'))
    errors.push(locale + ': missing agent permissions, connection and undo information');
  const examples = { compare: ['row', 'column'], rows: ['column', 'row'] };
  const ids = ['compare', 'rows', 'move', 'open', 'why', 'undo'];
  if (prompts.length !== ids.length) errors.push(locale + ': expected six agent prompts');
  for (const id of ids) {
    const item = prompts.find(m => m[1] === id)?.[0] ?? '';
    const prompt = catalog['prompt.' + id];
    const copy = item.match(/<button\b[^>]*data-copy\b[^>]*>([^<]+)<\/button>/);
    if (!prompt || !item.includes('id="prompt-' + id + '"') || !normalize(item).includes('>' + escape(prompt) + '</q>') ||
        !copy || normalize(copy[1]) !== escape(catalog['prompt.copy']) ||
        !copy[0].includes('aria-describedby="prompt-' + id + '"') || !item.includes('role="status"'))
      errors.push(locale + ': missing agent prompt or copy control for ' + id);
    if (!(id in examples)) continue;
    const [from, to] = examples[id];
    const windows = [...item.matchAll(/class="win(?: [^"]*)?" style="([^"]+)"/g)];
    const expected = [from, to].flatMap(layout => boxes(layout, 3, 'plain', 3));
    const answer = catalog['prompt.' + id + 'Result'];
    if (!answer || !item.includes('>' + escape(answer) + '</p>') ||
        !item.includes('data-from="' + from + '"') || !item.includes('data-to="' + to + '"') ||
        !item.includes('data-replay') || windows.length !== expected.length ||
        expected.some((box, i) => Object.entries(box).some(([key, value]) => !windows[i][1].includes(key + ':' + value))))
      errors.push(locale + ': incorrect before or after windows for ' + id);
  }
  return errors;
}

async function selfTest() {
  const mac = { platform: 'MacIntel', userAgent: 'Macintosh', maxTouchPoints: 0 };
  assert.equal(await desktopPackage(mac), 'dmg');
  assert.equal(await desktopPackage({ ...mac, maxTouchPoints: 5 }), undefined);
  for (const platform of ['Linux', 'Android', 'Unknown']) {
    assert.equal(await desktopPackage({ userAgentData: { platform } }), undefined);
  }
  const windows = (architecture, platformVersion = '13.0.0', bitness = '64') => ({
    userAgentData: { platform: 'Windows', getHighEntropyValues: async () => ({ architecture, platformVersion, bitness }) },
  });
  assert.equal(await desktopPackage(windows('x86')), 'msi-x64');
  assert.equal(await desktopPackage(windows('arm')), 'msi-arm64');
  assert.equal(await desktopPackage(windows('arm', '10.0.0')), undefined);
  assert.equal(await desktopPackage(windows('x86', '13.0.0', '32')), undefined);
  assert.equal(await desktopPackage(windows('')), undefined);
  const key = 'landing.feature1';
  const messages = { [key+'.title']: '{n} layouts', [key+'.body']: 'Arrange windows' };
  const good = '<article data-feature="'+key+'"><h4>'+count+' layouts</h4><p>Arrange windows</p></article>';
  const test = html => check('en', messages, html, [key]);
  assert.deepEqual(test(good), []);
  for (const name of ['mod1', 'mod2', 'Mod3', 'MOD4'])
    assert.match(test(good + '<kbd>' + name + '</kbd>')[0], /internal modifier/);
  assert.equal(escape("l'accès"), 'l&#39;accès');
  for (const bad of ['', good.replace('h4','span'), good.replace('<p>','<i>'), good.replace('<p>', '<p hidden>'),
    good.replace(String(count),'{n}'), '<script>'+good+'</script>', good.replace('Arrange windows','Fenster anordnen')]) {
    assert.match(test(bad)[0], /en: landing\.feature1\.(title|body)/);
  }
  const extra = pairs({ en: messages, de: { 'landing.feature87.body': 'Neu' } });
  assert(check('de', messages, good, extra).some(e => e.includes('de: landing.feature87.title')));
  console.log('Feature fixtures passed');
}

if (process.argv.includes('--self-test')) await selfTest();
else {
  const dir = process.argv[2] || 'dist';
  const catalogs = Object.fromEntries(locales.map(l => [l, JSON.parse(read(root, 'src/i18n', l+'.json'))]));
  const keys = pairs(catalogs);
  const errors = [];
  const payment = JSON.parse(read(root,'src/data/product.json')).payment_link;
  for (const locale of locales) {
    const catalog = catalogs[locale];
    const html = read(dir, locale, 'index.html');
    errors.push(...check(locale, catalog, html, keys), ...checkPro(locale, catalog, html));
    for (const key of ['landing.featuresTitle','access.heading']) {
      if (!catalog[key] || !html.includes('>'+escape(catalog[key])+'</h2>')) errors.push(locale+': '+key);
    }
    for (const [page, assistant] of [[html, 'landing.assistant'], [read(dir,locale,'pro/index.html'), 'pro.mcp']]) {
      const before = page.split('href="'+payment+'"');
      for (const key of ['landing.feature3.body','pro.presets','pro.sync','pro.profiles','pro.sessions',assistant,'pro.flatpak','pro.free','landing.pro.key']) {
        if (before.length !== 2 || !before[0].includes('>'+escape(catalog[key])+'<')) errors.push(locale+': '+key+' before purchase');
      }
    }
  }
  if (errors.length) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
  } else console.log(locales.length+' locales, '+keys.size+' static pairs each, six Pro highlights, six prompts, two before/after examples and both offers checked');
}
