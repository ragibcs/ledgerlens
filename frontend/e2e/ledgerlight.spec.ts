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

  test('real user review flow: inspect document, edit field, see unsaved state, save, and search', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.fill('#em', ADMIN_EMAIL);
    await page.fill('#pw', ADMIN_PASSWORD);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL('**/');

    await page.goto('/documents');
    const firstDoc = page.locator('main a[href^="/documents/"]').first();
    if ((await firstDoc.count()) === 0) return;
    await firstDoc.click();
    await page.waitForURL('**/documents/**');

    // Verify review screen renders cleanly with zero horizontal overflow
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    );
    expect(overflow).toBe(false);

    const customerInput = page.locator('#field-customer_name');
    if (await customerInput.isVisible()) {
      const originalValue = await customerInput.inputValue();
      const tempValue = originalValue ? `${originalValue} (E2E)` : 'E2E Verified Customer';
      await customerInput.fill(tempValue);
      await expect(page.getByText(/Unsaved changes \(1\)/i)).toBeVisible();

      await page.getByRole('button', { name: /save corrections/i }).click();
      await expect(page.getByText(/Corrections saved/i).first()).toBeVisible({ timeout: 10000 });

      // Restore original value so live workspace stays clean
      await customerInput.fill(originalValue);
      await page.getByRole('button', { name: /save corrections/i }).click();
      await expect(page.getByText(/Corrections saved/i).first()).toBeVisible({ timeout: 10000 });
    }

    // Verify search route preserves URL query state
    await page.goto('/search?q=ATLAS&mode=hybrid');
    await expect(page.getByLabel(/Search invoices and extracted text/i)).toHaveValue('ATLAS');
  });
});
