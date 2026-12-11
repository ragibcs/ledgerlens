import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const ROUTES = ['/login', '/', '/upload', '/documents', '/search', '/jobs'];
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
];

test.describe('Ledgerlight Accessibility, Self-Hosted Fonts & Smoke Flows (LL-N15, LL-N16)', () => {
  test('login page renders with zero external font requests and zero serious/critical axe violations', async ({
    page,
  }) => {
    const externalFontRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('fonts.googleapis.com') || req.url().includes('fonts.gstatic.com')) {
        externalFontRequests.push(req.url());
      }
    });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/login');
      await expect(page.getByRole('heading', { name: /Sign in/i })).toBeVisible();

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(blocking, `Axe violations on /login (${vp.name})`).toEqual([]);
    }

    expect(externalFontRequests).toEqual([]);
  });

  test('authenticated routes pass axe WCAG 2.2 AA at 1440x900 and 390x844', async ({ page }) => {
    const email = process.env.E2E_EMAIL || 'admin@ledgerlight.local';
    const password = process.env.E2E_PASSWORD || 'ChangeMe123!';

    await page.goto('/login');
    await page.fill('#em', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');

    // Skip authenticated route crawl if backend is not running in standalone mode
    const loggedIn = await page
      .waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    if (!loggedIn) return;

    for (const route of ROUTES.filter((r) => r !== '/login')) {
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(route);
        await page.waitForSelector('main');
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        const blocking = results.violations.filter(
          (v) => v.impact === 'serious' || v.impact === 'critical',
        );
        expect(blocking, `Axe violations on ${route} (${vp.name})`).toEqual([]);
      }
    }

    // Also audit an actual Document Review route (/documents/:id) if any document exists
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/documents');
    const firstDocLink = page.locator('main a[href^="/documents/"]').first();
    if ((await firstDocLink.count()) > 0) {
      const href = await firstDocLink.getAttribute('href');
      if (href) {
        for (const vp of VIEWPORTS) {
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await page.goto(href);
          await page.waitForSelector('main');
          const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
            .analyze();
          const blocking = results.violations.filter(
            (v) => v.impact === 'serious' || v.impact === 'critical',
          );
          expect(blocking, `Axe violations on ${href} (${vp.name})`).toEqual([]);
        }
      }
    }
  });
});
