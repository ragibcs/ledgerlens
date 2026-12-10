import { expect, test } from '@playwright/test';

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@ledgerlight.local';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!';

test.describe('Ledgerlight E2E (Desktop 1440 & Mobile 390)', () => {
  test('login screen renders Ledgerlight design and signs in', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
    await page.fill('#em', ADMIN_EMAIL);
    await page.fill('#pw', ADMIN_PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();

    await page.waitForURL('**/');
    await expect(page.getByText(/Live pipeline/i)).toBeVisible();
  });

  test('upload -> documents -> search -> jobs navigation works cleanly', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#em', ADMIN_EMAIL);
    await page.fill('#pw', ADMIN_PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL('**/');

    await page.goto('/upload');
    await expect(page.getByText(/Feed the ledger/i)).toBeVisible();
    await expect(page.getByText(/This batch/i)).toBeVisible();

    await page.goto('/documents');
    await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Needs review/i })).toBeVisible();

    await page.goto('/search');
    await expect(page.getByRole('button', { name: 'Keyword' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Meaning' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Both' })).toBeVisible();

    await page.goto('/jobs');
    await expect(page.getByRole('heading', { name: /Processing history/i })).toBeVisible();
  });
});
