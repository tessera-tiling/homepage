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

export async function checkVisitor(browser, base, expect) {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ colorScheme, reducedMotion: 'reduce' });
    const page = await context.newPage();
    for (const locale of locales) {
      await open(page, base, '/' + locale + '/');
      for (const width of [320, 390, 720, 1440]) {
        const label = locale + ' ' + colorScheme + ' ' + width;
        await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
        await checkBounds(page, label, expect);
        await checkPaint(page, label, expect);
        if (width === 390) {
          const sample = await page.locator('.sample').boundingBox();
          expect(sample && sample.y + sample.height <= 844, label + ' example below first screen');
        }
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
