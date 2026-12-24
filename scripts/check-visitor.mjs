import { boxes } from '../src/components/landing/story-layouts.ts';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { locales } from '../src/lib/wiki-links.mjs';

async function open(page, base, path) {
  await page.goto(base + path, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
}

async function checkBounds(page, label, expect) {
  const problems = await page.evaluate(() => {
    const issues = [];
    if (document.documentElement.scrollWidth > innerWidth) issues.push('document overflow');
    if (document.querySelectorAll('h1').length !== 1) issues.push('expected a single h1');
    for (const el of document.querySelectorAll('.site-header :is(a,button,summary), .cta a, .sample, [data-pro] button')) {
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.right > innerWidth + 1) issues.push(el.textContent.trim() + ' outside viewport');
    }
    return issues;
  });
  for (const problem of problems) expect(false, label + ' ' + problem);
}

async function checkLanding(page, label, expect, scripts = true) {
  const problems = await page.evaluate(async scripts => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    await document.fonts.ready;
    const issues = [];
    const visible = el => el?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
    const windows = [...document.querySelectorAll('.sample .win')].filter(visible);
    if (windows.length !== 5) issues.push('expected five visible windows in the example');
    if (windows.length === 5) {
      const [main, ...stack] = windows.map(win => win.getBoundingClientRect());
      if (stack.some((box, i) => box.left < main.right || box.height >= main.height ||
        (i && box.top < stack[i - 1].bottom))) issues.push('example is not Main on left');
    }
    if (windows.some(win => !visible(win.querySelector('.body > *')))) issues.push('empty example window');
    if (document.getAnimations().some(a => a.playState === 'running' && a.effect.target.closest('.hero, #story'))) {
      issues.push('motion in the still view');
    }
    if (innerWidth === 390 || innerWidth === 1440) {
      const header = document.querySelector('.site-header').getBoundingClientRect().bottom;
      for (const selector of ['.hero-mark', '.hero h1', '.sample', '.hero [data-packages]', '.hero a[href="#pro"]']) {
        const el = document.querySelector(selector);
        const box = el?.getBoundingClientRect();
        if (!visible(el) || box.top < header || box.bottom > innerHeight || box.left < 0 || box.right > innerWidth + 1) {
          issues.push(selector + ' outside the first screen');
        }
      }
    }
    if (innerWidth === 1440) {
      const sample = document.querySelector('.sample').getBoundingClientRect();
      for (const el of document.querySelectorAll('.hero .w, .hero .lede')) {
        const box = el.getBoundingClientRect();
        if (box.right > sample.left && box.bottom > sample.top + 4 && box.top < sample.bottom) issues.push('example covers "' + el.textContent + '"');
      }
      const link = document.querySelector('.cta .systems');
      if (!visible(link)) issues.push('missing systems link');
      else {
        const range = document.createRange();
        range.selectNodeContents(link);
        if (range.getBoundingClientRect().height > parseFloat(getComputedStyle(link).lineHeight) + 1) {
          issues.push('systems link wraps');
        }
      }
    }
    for (const id of ['agents', 'sessions', 'profiles', 'layouts', 'presets', 'sync']) {
      const block = document.querySelector('[data-pro="' + id + '"]');
      if (scripts) {
        const tab = document.getElementById('tab-' + id);
        tab?.click();
        if (tab?.getAttribute('aria-selected') !== 'true' || document.querySelectorAll('[data-pro]:not([hidden])').length !== 1)
          issues.push('wrong Pro selection ' + id);
      }
      for (const selector of ['h4', 'p', '[data-scene] .win']) {
        if (!visible(block?.querySelector(selector))) issues.push('missing Pro ' + id + ' ' + selector);
      }
    }
    if (scripts) document.getElementById('tab-agents')?.click();
    const story = document.querySelector('#story');
    const features = document.querySelector('#features');
    if (!story || !features || !(story.compareDocumentPosition(features) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      issues.push('story must precede features');
    }
    const chapters = document.querySelectorAll('#story [data-ch]');
    if (chapters.length !== 8) issues.push('expected eight story chapters');
    for (const chapter of chapters) {
      if ([...chapter.querySelectorAll('.still .win')].some(visible) === scripts)
        issues.push('wrong still picture visibility for ' + chapter.dataset.ch);
    }
    const play = document.querySelector('.hero button');
    if (scripts) {
      const box = play?.getBoundingClientRect();
      if (!visible(play) || !play.textContent.trim() || box.height < (innerWidth === 390 ? 44 : 24) ||
          box.left < 0 || box.right > innerWidth || box.bottom > innerHeight) issues.push('missing or clipped play button');
      if (!visible(story.querySelector('.stage'))) issues.push('hidden stage');
    } else if (visible(play) || visible(story.querySelector('.stage'))) issues.push('script control without scripts');
    const wrap = document.querySelector('.compare .tablewrap');
    if (innerWidth === 390) {
      if (!visible(document.querySelector('#compare-scroll'))) issues.push('missing table scroll hint');
      wrap.scrollLeft = wrap.scrollWidth;
      if (!wrap.scrollLeft || wrap.getBoundingClientRect().right > innerWidth + 1 ||
          wrap.querySelector('table').getBoundingClientRect().right > wrap.getBoundingClientRect().right + 1)
        issues.push('cannot scroll to the last comparison column');
      wrap.scrollLeft = 0;
    }
    return issues;
  }, scripts);
  for (const problem of problems) expect(false, label + ' ' + problem);
}

async function checkPaint(page, label, expect) {
  // Static coverage already checks the catalog text. Check its actual paint here,
  // including ancestors hidden by CSS and items clipped by the sticky header.
  const hidden = await page.evaluate(() => {
    const failures = [];
    for (const el of document.querySelectorAll('[data-feature] :is(h3,h4,p)')) {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const rect = el.getBoundingClientRect();
      const visible = el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      const top = document.querySelector('.site-header').getBoundingClientRect().bottom;
      const painted = y => el.contains(document.elementFromPoint(rect.left + rect.width / 2, y));
      if (!visible || !rect.width || !rect.height || rect.left < 0 || rect.right > innerWidth + 1 ||
          rect.top < top || rect.bottom > innerHeight || !painted(rect.top + 1) || !painted(rect.bottom - 1) ||
          el.closest('[hidden],[inert],[aria-hidden=true]')) {
        failures.push(el.closest('article').dataset.feature + (el.matches('p') ? '.body' : '.title'));
      }
    }
    return failures;
  });
  for (const key of hidden) expect(false, label + ' hidden or clipped ' + key);
}

async function checkAgentExamples(page, expect, reduced) {
  const mode = reduced ? 'reduced' : 'normal';
  for (const [id, from, to] of [['compare', 'row', 'column'], ['rows', 'column', 'row']]) {
    const example = page.locator('[data-prompt="' + id + '"]');
    const label = mode + ' motion ' + id;
    await example.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const result = example.locator('[data-result]');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    if (reduced) expect(await result.evaluate(el => !el.getAnimations({ subtree: true }).length), label + ' autoplay');
    const matches = async layout => result.evaluate((el, expected) => {
      const screen = el.querySelector('.screen').getBoundingClientRect();
      const windows = [...el.querySelectorAll('.win')];
      return windows.length === expected.length && windows.every((win, i) => {
        const rect = win.getBoundingClientRect();
        return Object.entries(expected[i]).every(([key, percent]) => {
          const origin = key === 'left' ? screen.left : key === 'top' ? screen.top : 0;
          const scale = key === 'left' || key === 'width' ? screen.width : screen.height;
          return scale > 0 && Math.abs(rect[key] - origin - parseFloat(percent) * scale / 100) < 1;
        });
      });
    }, boxes(layout, 3, 'plain', 3));
    await result.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));
    expect(await matches(to), label + ' initial result');
    await example.locator('[data-replay]').press('Enter');
    const moving = await result.evaluate(el => {
      const animations = el.getAnimations({ subtree: true });
      animations.forEach(a => { a.pause(); a.currentTime = 0; });
      return animations.length;
    });
    expect(moving === 3 && await matches(from), label + ' missing start');
    await result.evaluate(el => el.getAnimations({ subtree: true }).forEach(a => {
      a.currentTime = a.effect.getComputedTiming().endTime - 1;
    }));
    expect(await matches(to), label + ' incorrect last frame');
    await result.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => {
      a.play();
      return a.finished;
    })));
    expect(await matches(to), label + ' wrong final arrangement');
  }
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
    value: { writeText: async text => { window.copiedPrompt = text; } } }));
  const prompts = page.locator('[data-prompt]');
  expect(await prompts.count() === 6, 'agent prompt count');
  for (const prompt of await prompts.all()) {
    const button = prompt.locator('button[data-copy]');
    await button.press('Enter');
    const copied = await prompt.evaluate(el => window.copiedPrompt === el.querySelector('q').textContent &&
      el.querySelector('[role=status]').textContent === el.querySelector('[data-copy]').dataset.copied);
    expect(copied, mode + ' copy or announcement failed');
  }
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('denied'); }; });
  await prompts.first().locator('[data-copy]').press('Space');
  expect(await prompts.first().evaluate(el => getSelection().toString() === el.querySelector('q').textContent &&
    el.querySelector('[role=status]').textContent === el.querySelector('[data-copy]').dataset.manual), 'manual copy fallback');
}

async function checkMotion(browser, base, expect, reducedMotion, viewport) {
  const reduced = reducedMotion === 'reduce';
  const context = await browser.newContext({ reducedMotion, viewport });
  const page = await context.newPage();
  await page.goto(base + '/en/', { waitUntil: 'domcontentloaded' });
  const button = page.locator('.hero').getByRole('button', { name: 'Play animation', exact: true });
  expect(await button.isVisible() === reduced, 'wrong play button visibility');
  if (reduced) {
    expect(await page.evaluate(() => !document.getAnimations().length && !document.querySelector('.hero-mark img')),
      'unexpected animation before pressing play');
    await button.press('Enter');
    expect(await page.evaluate(() => document.getAnimations().length > 0), 'no animation after pressing play');
    expect(await button.evaluate(el => el.matches(':focus-visible')), 'play lost keyboard focus');
  }
  const intro = await page.evaluate(() => {
    const moving = selector => [...document.querySelectorAll(selector)].flatMap(el =>
      el.getAnimations().filter(a => a.playState === 'running' &&
        a.effect.getKeyframes().some(frame => frame.transform && frame.transform !== 'none')));
    return {
      shards: moving('.hero-mark polygon').length,
      words: new Set(moving('.hero h1 .w').map(a => a.effect.getTiming().delay)).size,
    };
  });
  expect(intro.shards > 1, 'no falling icon shards on load');
  expect(reduced ? intro.words === 0 : intro.words > 1, 'headline words do not move in sequence');
  await page.waitForFunction(() => {
    const img = document.querySelector('.hero-mark img');
    return img?.naturalWidth && img.getAttribute('src') === img.parentElement.dataset.glow &&
      img.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }, null, { timeout: 6000 });
  await page.waitForFunction(() => {
    const windows = [...document.querySelectorAll('.sample .win')];
    return windows.length === 5 && windows.every(el =>
      el.getAnimations().some(a => a.playState === 'running' && a.effect.getTiming().iterations === 1));
  }, null, { timeout: 3000 });
  await page.evaluate(() => Promise.all(document.querySelector('.sample').getAnimations({ subtree: true }).map(a => a.finished)));

  if (reduced) await page.waitForFunction(() => !document.getAnimations().length && !document.querySelector('.hero-mark img'));

  const states = [];
  const counts = { problem: 1, tiling: 1, layouts: 8, shortcuts: 3, rules: 1, multi: 1, platforms: 5, pro: 1 };
  for (const [name, count] of Object.entries(counts)) {
    const chapter = page.locator('[data-ch=' + name + ']');
    for (let i = 0; i < count; i++) {
      const label = [viewport.width, reducedMotion, name, i].join(' ');
      const state = await chapter.evaluate(async (el, fraction) => {
        const story = el.closest('#story');
        const stage = story.querySelector('.stage');
        const rect = el.getBoundingClientRect();
        scrollBy({ top: rect.top + fraction * rect.height - innerHeight * .55, behavior: 'instant' });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const animations = story.getAnimations({ subtree: true });
        await Promise.allSettled(animations.map(a => a.finished));
        const visible = node => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
          node.offsetWidth > 0 && node.offsetHeight > 0;
        const rigs = stage.querySelector('.rigs');
        const stageStyle = getComputedStyle(rigs);
        const marked = selector => [...el.querySelectorAll(selector)].findIndex(item => item.classList.contains('on'));
        const screens = [...stage.querySelectorAll('.screen')];
        return {
          sticky: visible(stage) && getComputedStyle(stage).position === 'sticky' && visible(el.querySelector('.inner')),
          instant: !animations.length && stageStyle.opacity === '1' && stageStyle.transform === 'none',
          monitors: screens.map(visible),
          desktop: screens.map(screen => screen.dataset.platform),
          layout: marked('.cycle li'), platform: marked('.plats li'),
          keys: [...el.querySelectorAll('.keys kbd.on')].map(key => key.textContent),
          windows: [...stage.querySelectorAll('.win')].map(win => {
            const box = win.getBoundingClientRect();
            const screen = win.closest('.screen').getBoundingClientRect();
            // Compare screen-relative positions even during the normal stage entrance.
            return [Math.round((box.left - screen.left) * 1000 / screen.width),
              Math.round((box.top - screen.top) * 1000 / screen.height),
              Math.round(box.width * 1000 / screen.width), Math.round(box.height * 1000 / screen.height),
              win.classList.contains('focus'), getComputedStyle(win).opacity];
          }),
        };
      }, (i + .5) / count);
      const { instant, ...scene } = state;
      expect(scene.sticky && scene.monitors[0], label + ' hidden or unstuck stage');
      if (reduced) expect(instant, label + ' animated or scaled stage');
      expect(scene.monitors[1] === (name === 'multi'), label + ' second monitor');
      if (name === 'layouts') expect(scene.layout === i, label + ' layout');
      if (name === 'platforms') expect(scene.platform === i &&
        scene.desktop.every(p => p === ['gnome','kde','xfce','macos','windows'][i]), label + ' desktop');
      if (name === 'shortcuts') {
        expect(scene.keys.length === 3 && scene.keys[2] === 'AKS'[i], label + ' lit shortcut');
        expect(scene.windows.findIndex(w => w[4]) === (i ? 1 : 0), label + ' focus');
        expect(i === 2 ? scene.windows[0][2] > 900 : scene.windows[0][3] > 900, label + ' shortcut layout');
      }
      const previous = states.at(-1);
      // The first layout repeats the preceding chapter's arrangement and marks it in the list.
      if (previous && !(name === 'layouts' && i === 0)) {
        expect(JSON.stringify([scene.windows, scene.desktop, scene.monitors]) !==
          JSON.stringify([previous.windows, previous.desktop, previous.monitors]), label + ' unchanged stage');
      }
      states.push(scene);
    }
  }
  await checkAgentExamples(page, expect, reduced);
  for (const setting of ['reduce', 'no-preference', 'reduce']) {
    await page.emulateMedia({ reducedMotion: setting });
    await button.waitFor({ state: setting === 'reduce' ? 'visible' : 'hidden' });
    expect(await page.locator('#story .stage').isVisible(), 'stage lost after motion preference change');
    const target = setting === 'reduce' ? 'multi' : 'tiling';
    await page.locator('[data-ch=' + target + ']').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForFunction(multi => document.querySelector('#story').classList.contains('multi') === multi,
      target === 'multi');
  }
  await context.close();
  return states;
}

export async function checkVisitor(browser, base, expect) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const normal = await checkMotion(browser, base, expect, 'no-preference', viewport);
    const reduced = await checkMotion(browser, base, expect, 'reduce', viewport);
    normal.forEach((state, i) => expect(JSON.stringify(state) === JSON.stringify(reduced[i]),
      viewport.width + ' different story state at step ' + i));
  }
  const plain = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  const staticPage = await plain.newPage();
  await open(staticPage, base, '/en/');
  await checkLanding(staticPage, 'no script', expect, false);
  await plain.close();
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ colorScheme, reducedMotion: 'reduce' });
    const page = await context.newPage();
    for (const locale of locales) {
      await open(page, base, '/' + locale + '/');
      for (const width of [320, 390, 720, 1440]) {
        const label = locale + ' ' + colorScheme + ' ' + width;
        await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
        await checkBounds(page, label, expect);
        if (width === 390 || width === 1440) await checkLanding(page, label, expect);
        await checkPaint(page, label, expect);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await open(page, base, '/' + locale + '/docs/Home/');
      await checkBounds(page, locale + ' docs', expect);
      const drawer = page.locator('[data-menu-button]');
      await drawer.press('Enter');
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement.closest('[data-sidebar]')), locale + ' focus left drawer');
      await page.keyboard.press('Escape');
      expect(await drawer.evaluate(el => el === document.activeElement), locale + ' drawer focus return');
      await page.locator('[data-language-menu] summary').press('Enter');
      await checkBounds(page, locale + ' languages', expect);
      await page.keyboard.press('Escape');
    }
    await context.close();
  }
}

const routes = ['/en/', '/de/', '/pt-BR/', '/en/download/', '/en/support/', '/buy/', '/license/',
  '/en/docs/Home/', '/en/docs/user-guide/', '/en/docs/tessera-pro/', '/en/pro/', '/en/docs/install/'];

export async function capture(browser, base, output) {
  mkdirSync(output, { recursive: true });
  for (const colorScheme of ['light', 'dark']) {
    for (const [name, width, height] of [['desktop',1440,900], ['phone',390,844]]) {
      const context = await browser.newContext({ colorScheme, viewport: { width, height }, reducedMotion: 'reduce' });
      // Freeze redirects at their local fallback. Never visit checkout or package hosts.
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== base) return route.abort();
        if (['/buy/', '/en/download/', '/en/support/'].includes(url.pathname)) {
          return route.fetch({ maxRedirects: 0 }).then(async response => route.fulfill({
            response, body: (await response.text()).replace(/<meta[^>]*http-equiv=["']?refresh[^>]*>/gi, ''),
          }));
        }
        return route.continue();
      });
      const page = await context.newPage();
      for (const route of routes) {
        await open(page, base, route);
        const key = route.slice(1,-1).replaceAll('/','_') + '-' + name + '-' + colorScheme;
        const path = state => join(output, key + '-' + state + '.png');
        await page.screenshot({ path: path('first') });
        await page.screenshot({ path: path('full'), fullPage: true });
        if (name === 'phone' && ['/en/', '/de/'].includes(route)) {
          const px = await page.evaluate(() => document.documentElement.scrollHeight);
          console.log(key, px, (px / height).toFixed(2), 'screens');
        }
        if (route === '/en/' && name === 'phone') {
          await page.locator('.nav-toggle').click();
          await page.screenshot({ path: path('menu') });
          await page.keyboard.press('Escape');
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          await page.reload();
          await page.locator('[data-ch=multi]').evaluate(el => el.scrollIntoView({block:'center', behavior:'instant'}));
          await page.waitForTimeout(1400);
          await page.screenshot({ path: path('story') });
          await page.emulateMedia({ reducedMotion: 'reduce' });
        }
      }
      await context.close();
    }
  }
}
