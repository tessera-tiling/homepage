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
    for (const el of document.querySelectorAll('.site-header :is(a,button,summary), .cta a, .sample')) {
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.right > innerWidth + 1) issues.push(el.textContent.trim() + ' outside viewport');
    }
    return issues;
  });
  for (const problem of problems) expect(false, label + ' ' + problem);
}

async function checkLanding(page, label, expect) {
  const problems = await page.evaluate(async () => {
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
      for (const selector of ['.hero-mark', '.hero h1', '.sample', '.hero [data-packages]']) {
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
    const story = document.querySelector('#story');
    const features = document.querySelector('#features');
    if (!story || !features || !(story.compareDocumentPosition(features) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      issues.push('story must precede features');
    }
    const chapters = document.querySelectorAll('#story [data-ch]');
    if (chapters.length !== 8) issues.push('expected eight story chapters');
    for (const chapter of chapters) {
      if (![...chapter.querySelectorAll('.monitor .win')].some(visible)) {
        issues.push('missing still picture for ' + chapter.dataset.ch);
      }
    }
    return issues;
  });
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

async function checkMotion(browser, base, expect) {
  const context = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(base + '/en/', { waitUntil: 'domcontentloaded' });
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
  expect(intro.words > 1, 'headline words do not move in sequence');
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

  const stage = page.locator('#story .stage');
  expect(await stage.evaluate(el => getComputedStyle(el).position === 'sticky'), 'stage does not stick');
  const state = () => stage.evaluate(el => JSON.stringify([...el.querySelectorAll('.win')].map(win => {
    const { x, y, width, height } = win.getBoundingClientRect();
    const screen = win.closest('.screen').getBoundingClientRect();
    return [Math.round(x - screen.x), Math.round(y - screen.y), Math.round(width), Math.round(height),
      win.classList.contains('focus'), getComputedStyle(win).opacity];
  })));
  let previous = await state();
  for (const name of ['problem', 'tiling', 'layouts', 'shortcuts', 'rules', 'multi', 'platforms', 'pro']) {
    const chapter = page.locator('[data-ch=' + name + ']');
    const marked = await chapter.evaluate(async el => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return !!el.querySelector('.cycle li.on, .keys kbd.on, .plats li.on');
    });
    if (['layouts', 'shortcuts', 'platforms'].includes(name)) expect(marked, name + ' has no active entry');
    await page.evaluate(() => Promise.allSettled(document.querySelector('#story')
      .getAnimations({ subtree: true }).map(a => a.finished)));
    const current = await state();
    expect(current !== previous, name + ' did not change the window arrangement or focus');
    expect(await chapter.locator('.inner').evaluate(el => getComputedStyle(el).opacity === '1'), name + ' did not appear');
    if (name === 'multi') expect(await stage.locator('.rig.b').evaluate(el => getComputedStyle(el).opacity === '1'), 'second display missing');
    previous = current;
  }
  await context.close();
}

export async function checkVisitor(browser, base, expect) {
  await checkMotion(browser, base, expect);
  const plain = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  const staticPage = await plain.newPage();
  await open(staticPage, base, '/en/');
  await checkLanding(staticPage, 'no script', expect);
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
