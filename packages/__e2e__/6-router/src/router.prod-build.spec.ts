import { expect, test } from '@playwright/test';
import type { App } from './app';

const PROD_PORT = process.env.PROD_PORT || '9007';
const BASE_URL = `http://localhost:${PROD_PORT}`;

test.describe('router.prod-build', () => {
  test('a failed navigation rejects without logging to the production console by default', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto(BASE_URL);
    await expect(page.locator('#root-vp')).toHaveText('Home page');

    const failure = await page.evaluate(async () => {
      const app: App = window['app'];
      return app.router.load('missing').catch((error: Error) => error.message);
    });

    expect(failure).toContain('AUR3401');
    expect(errors.filter(line => line.includes('AUR3271'))).toEqual([]);
  });

  test('production build loads without issues', async ({ page }) => {
    // Navigate to the production build served by static server
    await page.goto(BASE_URL);

    // Verify the app loads by checking for the home page content
    await expect(page.locator('au-viewport')).toHaveText('Home page', { timeout: 10000 });

    // Verify basic navigation works in production build
    await page.click('text=Register');
    await expect(page.locator('au-viewport')).toContainText('Auth page');

    // Navigate back to home
    await page.click('text=Home');
    await expect(page.locator('au-viewport')).toHaveText('Home page');
  });

  test('production build handles routing correctly', async ({ page }) => {
    await page.goto(BASE_URL);

    // Test navigation to different routes
    await page.click('#page-one-link');
    await expect(page.locator('#root-vp')).toContainText('One page');

    await page.click('#page-two-link');
    await expect(page.locator('#root-vp')).toContainText('Two page');

    // Test direct URL navigation
    await page.goto(`${BASE_URL}/auth`);
    await expect(page.locator('au-viewport')).toContainText('Auth page');
  });

  test('production build loads assets correctly', async ({ page }) => {
    // Check that no console errors occurred during load
    const errors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') {
        errors.push(msg.text());
      }
    });

    // Navigate and verify the page loads successfully
    const response = await page.goto(BASE_URL);
    expect(response?.status()).toBe(200);

    // Wait for the app to initialize
    await expect(page.locator('au-viewport')).toHaveText('Home page', { timeout: 10000 });

    // Verify no critical console errors (some warnings may be acceptable)
    const criticalErrors = errors.filter(e =>
      !e.includes('DevTools') && // Ignore DevTools warnings
      !e.includes('Extension')   // Ignore extension warnings
    );
    expect(criticalErrors.length).toBe(0);
  });
});
