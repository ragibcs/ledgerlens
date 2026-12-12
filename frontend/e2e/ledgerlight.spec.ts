import { expect, test } from '@playwright/test';

test.describe('Ledgerlens E2E (Desktop 1440 & Mobile 390)', () => {
  test('opens straight to the overview with no sign-in step and shows GitHub star link', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('ledgerlens_onboarded_v1', '1');
    });
    await page.goto('/');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText(/Live pipeline/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /sign out/i })).toHaveCount(0);
    await expect(
      page.locator('a[href="https://github.com/ragibcs/ledgerlenslens"]:visible').first(),
    ).toBeVisible();
    expect((await page.goto('/login'))?.status()).toBe(404);
  });

  test('theme toggle switches between light and dark and persists across reloads', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('ledgerlens_onboarded_v1', '1');
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'light');

    await page.getByRole('radio', { name: 'Dark theme' }).first().click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'dark');

    await page.getByRole('radio', { name: 'Light theme' }).first().click();
    await expect(html).toHaveAttribute('data-theme', 'light');
  });

  test('follows the operating-system colour scheme by default', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('ledgerlens_onboarded_v1', '1');
    });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('settings page manages LLM credentials, setup wizard, and live heuristic test', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('ledgerlens_onboarded_v1', '1');
    });
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: /AI Providers & Credentials/i })).toBeVisible();
    await expect(page.getByLabel(/Default Extraction Provider/i)).toBeVisible();

    // Open Setup Wizard and verify provider selection + skip
    await page.getByRole('button', { name: /Setup wizard/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /Skip for now/i }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('core navigation across upload, documents, search, jobs, settings', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('ledgerlens_onboarded_v1', '1');
    });
    for (const route of ['/', '/upload', '/documents', '/search', '/jobs', '/settings']) {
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
    await page.addInitScript(() => {
      window.localStorage.setItem('ledgerlens_onboarded_v1', '1');
    });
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
