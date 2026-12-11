// Targeted production-build visual verification. API/site responses are fixtures;
// this does not start or access PostgreSQL, Redis, S3, or another worktree's API.
// Run from apps/web with next start already listening on isolated port 3200.
import { chromium, expect } from '@playwright/test';
import { ProjectConfigSchema } from '@mobilio/config';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const origin = 'http://localhost:3200';
const api = 'http://localhost:3211';
const output = path.resolve('../../docs/design/implemented');
await mkdir(output, { recursive: true });
const icon = await sharp({ create: { width: 128, height: 128, channels: 3, background: '#4B2BE0' } }).png().toBuffer();
const initial = ProjectConfigSchema.parse({
  id: 'design-project', name: 'Lumen', slug: 'lumen', bundleId: 'am.mobilio.app.lumen',
  source: { type: 'url', url: 'https://lumen.example' },
  theme: { primary: '#4B2BE0', background: '#FFFFFF', statusBar: 'dark' },
  tabs: [{ title: 'Home', icon: 'home', path: '/' }, { title: 'Catalog', icon: 'grid', path: '/shop' }, { title: 'Bag', icon: 'cart', path: '/cart' }, { title: 'Profile', icon: 'person', path: '/account' }],
  allowedDomains: ['lumen.example'], trial: true,
  nativeScreens: { onboarding: { enabled: true, slides: [{ title: 'Light for every room', text: 'Find your next favourite light.' }] } },
});
const browser = await chromium.launch();
const failures = [];
try {
  for (const locale of ['en', 'ru']) {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    let config = structuredClone(initial);
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') failures.push(message.text()); });
    await page.route(api + '/**', async (route) => {
      const url = new URL(route.request().url());
      const pathname = url.pathname;
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
      if (pathname.endsWith('/icon')) return route.fulfill({ contentType: 'image/png', body: icon });
      if (pathname === '/me') return json({ user: { id: 'u', name: 'Anna', email: 'anna@example.test' }, organizations: [{ id: 'design-org', name: 'Lumen', slug: 'lumen', role: 'owner' }] });
      if (pathname.includes('/preview-link')) return json({ url: origin + '/preview/design-preview' });
      if (pathname === '/preview/design-preview') return json({ name: config.name, theme: config.theme, statusBar: 'dark', tabs: config.tabs, iconUrl: api + '/drafts/me/icon', proxyBase: 'http://design.preview.localhost:3211' });
      if (pathname.endsWith('/builds')) return json([{ id: 'design-build', status: 'done', createdAt: '2026-12-10T10:00:00Z', startedAt: '2026-12-10T10:00:00Z', finishedAt: '2026-12-10T10:00:04Z', runId: null, error: null, stepTimings: [{ step: 'checksum', durationMs: 50 }, { step: 'ensureBundleId', durationMs: 100 }, { step: 'ensureAdHocProfile', durationMs: 100 }, { step: 'icons', durationMs: 300 }, { step: 'sign', durationMs: 900 }, { step: 'uploadIpa', durationMs: 200 }] }]);
      if (pathname === '/drafts/me' || pathname === '/orgs/design-org/projects/design-project') {
        if (route.request().method() === 'PUT') {
          const result = ProjectConfigSchema.safeParse(route.request().postDataJSON());
          if (!result.success) return json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid config', issues: result.error.issues.map(({ path, code }) => ({ path, code })) } }, 400);
          config = result.data; return json(config);
        }
        return json({ id: config.id, name: config.name, sourceUrl: config.source.url, config, configVersion: 1, expiresAt: '2027-01-01T00:00:00Z' });
      }
      throw new Error('Unexpected fixture request: ' + pathname);
    });
    await page.route('http://design.preview.localhost:3211/**', route => route.fulfill({ contentType: 'text/html', body: '<html><meta charset="utf-8"><body style="margin:0;padding:24px;font:16px system-ui;color:#17112e"><h1 style="font-size:26px">Lumen</h1><p>Light for every room.</p><h2 style="padding:40px 20px;background:#4b2be0;color:white;border-radius:24px">Lamps that glow softer.</h2><p>Explore our collection</p><p>Lighting · Home · Gifts</p></body></html>' }));
    const sections = locale === 'en' ? ['General', 'Appearance', 'Features', 'Test on iPhone', 'App Store'] : ['Основное', 'Оформление', 'Функции', 'Тест на iPhone', 'App Store'];
    const names = ['general', 'appearance', 'features', 'test-iphone', 'app-store'];
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(origin + (locale === 'ru' ? '/ru' : '') + '/projects/design-org/design-project');
      await expect(page.getByRole('heading', { name: sections[0], exact: true })).toBeVisible();
      await expect(page.frameLocator("iframe").getByText("Light for every room.")).toBeVisible();
      for (let i = 0; i < sections.length; i++) {
        await page.getByRole('button', { name: sections[i], exact: true }).click();
        await page.evaluate(() => document.fonts.ready);
        if (await page.evaluate(() => document.documentElement.scrollWidth) > width) {
          console.log('Overflow', locale, width, sections[i], await page.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > innerWidth).slice(-15).map((el) => ({ tag: el.tagName, class: el.className, text: el.textContent?.slice(0, 80) }))));
          await page.screenshot({ path: path.join(output, 'editor-overflow-debug.png'), fullPage: true });
        }
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        if (i === 3) await expect(page.getByTestId('builds-block')).toContainText(locale === 'en' ? 'Install' : 'Установ');
        if ((locale === 'en' && width !== 320) || (locale === 'ru' && width === 1440 && i === 2)) {
          // Paint the mobile preview before capturing content below the viewport.
          if (width < 768) await page.locator('iframe').scrollIntoViewIfNeeded();
          else await page.evaluate(() => window.scrollTo(0, 0));
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          await page.screenshot({ path: path.join(output, `editor-${names[i]}-${width}-${locale}.png`), fullPage: true });
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: sections[2], exact: true }).click();
    await page.getByLabel(locale === 'en' ? 'Sign in with Google and Apple' : 'Вход через Google и Apple').check();
    await page.getByLabel('Google', { exact: true }).check();
    await expect(page.getByRole('article').getByRole('alert')).toContainText('4.8');
    await page.getByLabel(locale === 'en' ? 'Quick actions' : 'Быстрые действия', { exact: true }).check();
    await page.getByRole('button', { name: locale === 'en' ? '+ Add action (up to 4)' : '+ Добавить пункт (до 4)', exact: true }).click();
    await page.getByLabel(locale === 'en' ? 'Title' : 'Название', { exact: true }).fill('Catalog');
    await page.getByLabel(locale === 'en' ? 'Address' : 'Адрес', { exact: true }).fill('https://lumen.example/shop');
    await page.screenshot({ path: path.join(output, `editor-features-expanded-1440-${locale}.png`), fullPage: true });
    await page.getByRole('button', { name: locale === 'en' ? 'Save' : 'Сохранить', exact: true }).click();
    await expect(page.getByRole('status')).toBeVisible();
    expect(config.features.quickActions.items).toHaveLength(1);
    // /try uses the same editor with a draft adapter.
    await page.goto(origin + (locale === 'ru' ? '/ru' : '') + '/try');
    await expect(page.getByRole('heading', { name: sections[0], exact: true })).toBeVisible();
    await page.getByRole('button', { name: sections[3], exact: true }).click();
    await expect(page.getByTestId('builds-block')).toHaveCount(0);
    await context.close();
  }
  expect(failures).toEqual([]);
  console.log('Editor: all 5 sections at 1440/390/320 en/ru, expanded settings, save and draft route passed; 13 screenshots saved. API/site mocked.');
} finally { await browser.close(); }
