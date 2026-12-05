import { expect, test } from '@playwright/test';

test.describe('locale selection', () => {
  test('ignores Accept-Language until the user explicitly switches to Russian', async ({ page, context }) => {
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'ru-RU,ru;q=0.9' });
    await page.goto('/');

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: /Any website/ })).toBeVisible();

    await page.getByRole('button', { name: 'Switch to Russian' }).click();
    await expect(page).toHaveURL(/\/ru\/?$/);
    await expect(page.getByRole('heading', { name: /Любой сайт/ })).toBeVisible();

    const localeCookie = (await context.cookies()).find((cookie) => cookie.name === 'NEXT_LOCALE');
    expect(localeCookie?.value).toBe('ru');
  });

  test('serves /ru directly', async ({ page }) => {
    await page.goto('/ru');
    await expect(page.getByRole('heading', { name: /Любой сайт/ })).toBeVisible();
  });
});
