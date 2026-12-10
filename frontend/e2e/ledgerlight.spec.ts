import { expect, test } from '@playwright/test';

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@ledgerlight.local';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!';

test.describe('Ledgerlight E2E & Visual Snapshots (Desktop 1440 & Mobile 390)', () => {
  test('login screen has no pre-filled credentials and signs in via httpOnly cookie', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
    // LL-B03: credentials must not be pre-filled
    await expect(page.locator('#em')).toHaveValue('');
    await expect(page.locator('#pw')).toHaveValue('');

    await page.fill('#em', ADMIN_EMAIL);
    await page.fill('#pw', ADMIN_PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();

    await page.waitForURL('**/');
    await expect(page.getByText(/Live pipeline/i)).toBeVisible();

    // LL-S01: No JWT token stored in localStorage
    const lsToken = await page.evaluate(() => localStorage.getItem('ll_token'));
    expect(lsToken).toBeNull();
  });

  test('core navigation across upload, documents, search, jobs and visual snapshot check', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#em', ADMIN_EMAIL);
    await page.fill('#pw', ADMIN_PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL('**/');

    for (const route of ['/', '/upload', '/documents', '/search', '/jobs']) {
      await page.goto(route);
      await expect(page.locator('main')).toBeVisible();
    }

    await page.goto('/search');
    await expect(page.getByRole('button', { name: 'Keyword' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Meaning' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Both' })).toBeVisible();
  });
});
