import { expect, test, type Page } from '@playwright/test';

const card = (page: Page, id: string) => page.locator(`[data-instance="${id}"]`);
const outcome = (page: Page) => page.locator('.outcome');

async function openApp(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.getByText('5 of 5 instances up')).toBeVisible({ timeout: 40_000 });
}

async function choose(page: Page, service: string, method: string): Promise<void> {
  await page.locator('[name=service]').selectOption(service);
  await page.locator('[name=method]').selectOption(method);
}

test('order workflow passes through all three services', async ({ page }) => {
  await openApp(page);
  await page.getByRole('tab', { name: 'Order workflow' }).click();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.locator('.receipt')).toContainText('307.19 EUR');
  await expect(outcome(page)).toContainText('Success');
  await expect(page.locator('.timeline li[data-stage="wire-request"]')).toHaveCount(3);
});

test('broker rejects an invalid parameter', async ({ page }) => {
  await openApp(page);
  await choose(page, 'pricing', 'quote');
  await page.locator('[name=quantity]').fill('-3');
  await page.getByRole('button', { name: 'Call through broker' }).click();
  await expect(outcome(page)).toContainText('INVALID_PARAMS');
  await expect(outcome(page)).toContainText('"quantity" must be at least 1');
});

test('service fault reaches the client', async ({ page }) => {
  await openApp(page);
  await choose(page, 'currency', 'convert');
  await page.locator('[name=to]').fill('XXX');
  await page.getByRole('button', { name: 'Call through broker' }).click();
  await expect(outcome(page)).toContainText('Unsupported currency "XXX"');
});

test('burst survives a stopped instance, which can be started again', async ({ page }) => {
  await openApp(page);
  await card(page, 'pricing-1').getByRole('button', { name: 'Stop' }).click();
  await page.getByRole('tab', { name: 'Burst' }).click();
  await page.getByRole('button', { name: 'Send 20 calls at once' }).click();
  await expect(page.getByText('20 of 20 succeeded')).toBeVisible({ timeout: 15_000 });
  await expect(card(page, 'pricing-1')).toContainText('Down', { timeout: 10_000 });

  await card(page, 'pricing-1').getByRole('button', { name: 'Start' }).click();
  await expect(card(page, 'pricing-1').locator('.state')).toHaveText('Up', { timeout: 10_000 });
});

test('slow instance opens its circuit', async ({ page }) => {
  await openApp(page);
  await card(page, 'currency-1').getByRole('button', { name: 'Slow down' }).click();
  await page.getByRole('tab', { name: 'Burst' }).click();
  await page.getByRole('button', { name: 'Send 20 calls at once' }).click();
  await expect(card(page, 'currency-1')).toContainText('Circuit open', { timeout: 10_000 });
  await expect(page.getByText('20 of 20 succeeded')).toBeVisible();
});

test('layout does not scroll sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openApp(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
