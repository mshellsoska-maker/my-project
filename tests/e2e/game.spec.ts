import { expect, test, type Page } from '@playwright/test';

/** Local-only E2E: dev sign-in (disabled in production), character creation, core screens, language switch. */
async function enter(page: Page, name: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.removeItem('parallel.devId'));
  await page.goto('/');
  await page.getByRole('button', { name: /dev/i }).click();
  await expect(page.getByText('Create your character')).toBeVisible();
  await page.locator('input').first().fill(name);
  await page.getByRole('button', { name: /enter the world/i }).click();
  await expect(page.locator('nav')).toBeVisible({ timeout: 20_000 });
  // first entry shows the short guide: walk through it to the end
  await expect(page.getByRole('dialog', { name: 'How to play' })).toBeVisible();
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.getByRole('dialog', { name: 'How to play' })).toHaveCount(0);
  return errors;
}

const nav = (page: Page, label: string) => page.locator('nav').getByText(label, { exact: true }).click();

test('new player enters the world and sees a rendered city', async ({ page }) => {
  const errors = await enter(page, `E2E${Date.now() % 100000}`);
  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(3000);
  // The scene must have drawn a detailed city: a flat or empty frame compresses to a tiny PNG.
  const png = await canvas.screenshot();
  expect(png.length).toBeGreaterThan(40_000);
  await expect(page.getByText('5,000')).toBeVisible();
  expect(errors).toEqual([]);
});

test('core screens open and talk to the server', async ({ page }) => {
  const errors = await enter(page, `Scr${Date.now() % 100000}`);
  await nav(page, 'Character');
  await expect(page.getByText(/^ID [A-Z0-9]{6,10}$/)).toBeVisible();
  await nav(page, 'Work');
  await expect(page.getByText('You have no profession yet. Visit the Job Center.')).toBeVisible();
  await expect(page.getByText('Courier')).toBeVisible();
  await nav(page, 'Market');
  await expect(page.getByRole('button', { name: 'My listings' })).toBeVisible();
  await nav(page, 'More');
  await page.getByText('Bank', { exact: true }).click();
  await expect(page.getByText('Starting grant')).toBeVisible();
  await page.locator('nav').getByText('More', { exact: true }).click();
  await page.getByText('Rankings', { exact: true }).click();
  await expect(page.getByText('Not ranked yet')).toBeVisible();
  await page.locator('nav').getByText('More', { exact: true }).click();
  await page.getByText('Season', { exact: true }).click();
  await expect(page.getByText('Season points')).toBeVisible();
  expect(errors).toEqual([]);
});

test('language switches to Russian and persists on the server', async ({ page }) => {
  await enter(page, `Lang${Date.now() % 100000}`);
  await nav(page, 'More');
  await page.getByText('Settings', { exact: true }).click();
  await page.getByRole('button', { name: 'RU', exact: true }).click();
  await expect(page.locator('nav').getByText('Мир', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('nav').getByText('Мир', { exact: true })).toBeVisible({ timeout: 20_000 });
});

test('store stays closed while monetization is off (default)', async ({ page }) => {
  await enter(page, `Pay${Date.now() % 100000}`);
  await nav(page, 'More');
  await page.getByText('Premium store', { exact: true }).click();
  await expect(page.getByText('Purchases are switched off for now')).toBeVisible();
  // the catalog is shown for information only: prices, no buy buttons
  await expect(page.getByText('VIP · 30 days')).toBeVisible();
  await expect(page.getByRole('button', { name: /Buy for/ })).toHaveCount(0);
  const r = await page.request.post('/api/v1/premium/orders', { data: { productId: 'starter_pack' } });
  expect(r.status()).toBeGreaterThanOrEqual(400);
});
