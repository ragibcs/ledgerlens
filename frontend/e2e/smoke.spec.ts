import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const ROUTES = ['/', '/upload', '/documents', '/search', '/jobs', '/settings'];
const THEMES = ['light', 'dark'] as const;

test.describe('Accessibility (WCAG 2.2 AA), self-hosted fonts & smoke flows', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('ledgerlens_onboarded_v1', '1');
    });
  });
  test('every route passes axe in light and dark themes, with no external font requests', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const externalFontRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('fonts.googleapis.com') || req.url().includes('fonts.gstatic.com')) {
        externalFontRequests.push(req.url());
      }
    });

    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      for (const route of ROUTES) {
        await page.goto(route);
        await page.waitForSelector('main');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        expect(blocking, `Axe violations on ${route} (${theme})`).toEqual([]);
      }
    }
    expect(externalFontRequests).toEqual([]);
  });

  test('document review route passes axe in both themes (when a document exists)', async ({ page }) => {
    await page.goto('/documents');
    const firstDocLink = page.locator('main a[href^="/documents/"]').first();
    if ((await firstDocLink.count()) === 0) return;
    const href = await firstDocLink.getAttribute('href');
    if (!href) return;
    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(href);
      await page.waitForSelector('main');
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(blocking, `Axe violations on ${href} (${theme})`).toEqual([]);
    }
  });
});
