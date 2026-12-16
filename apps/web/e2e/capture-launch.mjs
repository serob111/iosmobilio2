// Production-build screenshots, public pages; API responses below are test fixtures.
import { chromium, expect } from '@playwright/test';
import path from 'node:path';
const browser = await chromium.launch();
const output = path.resolve('../../docs/design/implemented');
const origin = 'http://localhost:3200';
try {
  for (const locale of ['en', 'ru']) {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('http://localhost:3211/me', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    let submissions = 0;
    await page.route('http://localhost:3211/waitlist', route => {
      const body = route.request().postDataJSON();
      expect(body).toMatchObject({ email: 'launch@example.com', locale, interests: ['android'] });
      submissions++;
      return route.fulfill({ status: 202, contentType: 'application/json', body: '{"accepted":true}' });
    });
    const prefix = locale === 'ru' ? '/ru' : '';
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(origin + prefix + '/pricing');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const notify = page.getByRole('link', { name: locale === 'en' ? 'Notify me' : 'Сообщить о запуске', exact: true });
      await expect(notify).toHaveCount(2);
      await expect(notify.first()).toHaveAttribute('href', prefix + '/roadmap#notify');
      await expect(page.getByText('Test on iPhone', { exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 1440 || (width === 390 && locale === 'en')) await page.screenshot({ path: path.join(output, `launch-pricing-${width}-${locale}.png`), fullPage: true });
      await page.goto(origin + prefix + '/');
      await expect(page.locator('#roadmap article')).toHaveCount(10);
      expect(await page.locator('#roadmap').evaluate(el => Boolean(el.compareDocumentPosition(document.querySelector('#faq')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
      await page.locator('#roadmap').scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 1440 || (width === 390 && locale === 'en')) await page.locator('#roadmap').screenshot({ path: path.join(output, `coming-soon-${width}-${locale}.png`) });
      await page.goto(origin + prefix + '/roadmap#notify');
      await expect(page.locator('#notify')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.getByLabel('Email', { exact: true }).fill('launch@example.com');
    await page.getByLabel(locale === 'en' ? 'Android apps' : 'Приложения для Android', { exact: true }).check();
    await page.getByRole('button', { name: locale === 'en' ? 'Notify me' : 'Сообщить о запуске', exact: true }).click();
    await expect(page.locator('#notify [role="status"]')).toBeVisible();
    expect(submissions).toBe(1);
    expect(errors).toEqual([]);
    await context.close();
  }
  console.log('Public launch pages: 1440/390/320 en/ru, six screenshots, roadmap links and mocked waitlist submissions passed.');
} finally { await browser.close(); }
