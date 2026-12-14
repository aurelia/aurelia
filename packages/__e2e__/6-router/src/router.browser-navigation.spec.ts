import { expect, test } from '@playwright/test';
import { addCoverage } from '../../playwright-coverage';

/**
 * In these tests the browser navigates, not the router API: Back and Forward, and an address
 * that is opened directly or reloaded.
 * The router has to show what the visited history entry and its address stand for.
 *
 * The application is workspace-app.ts. The dev server answers for it below two deployment
 * prefixes: `/workspace/` uses path addresses and `/hash/` uses hash addresses.
 * Each of its pages shows the path of its route in `#page`.
 */
test.describe('router.browser-navigation', () => {

  addCoverage();

  for (const hash of [false, true]) {
    const app = hash ? '/hash/#/' : '/workspace/';

    test.describe(hash ? 'hash addresses' : 'path addresses', () => {

      test('Back and Forward visit entries with different paths, each as one navigation', async ({ page }) => {
        await page.goto(`${app}items/a?filter=first`);
        await expect(page.locator('#page')).toHaveText('items/a');
        await expect(page.locator('#filter')).toHaveText('first');
        await expect(page.locator('#navigations')).toHaveText('1');

        await page.locator('#load-b').click();
        await expect(page.locator('#page')).toHaveText('items/b');
        await expect(page.locator('#filter')).toHaveText('');
        await expect(page.locator('#navigations')).toHaveText('2');

        // With hash addresses the browser fires both `popstate` and `hashchange` for these visits; the count makes sure
        // the router handles each visit once.
        await page.goBack();
        await expect(page.locator('#page')).toHaveText('items/a');
        await expect(page.locator('#filter')).toHaveText('first');
        await expect(page.locator('#navigations')).toHaveText('3');

        await page.goForward();
        await expect(page.locator('#page')).toHaveText('items/b');
        await expect(page.locator('#filter')).toHaveText('');
        await expect(page.locator('#navigations')).toHaveText('4');

        // One more navigation, so that a visit which was handled a second time cannot go unnoticed.
        await page.locator('#overview').click();
        await expect(page.locator('#page')).toHaveText('workspace');
        await expect(page.locator('#navigations')).toHaveText('5');
      });

      if (hash) {
        test('an address that is edited in the address bar is one navigation', async ({ page }) => {
          await page.goto(`${app}items/a`);
          await expect(page.locator('#page')).toHaveText('items/a');
          await expect(page.locator('#navigations')).toHaveText('1');

          // Only the hash changes, so the document stays. The browser fires `popstate` and `hashchange` for the new
          // entry; the count makes sure the router handles it once.
          await page.goto(`${app}items/b`);
          await expect(page.locator('#page')).toHaveText('items/b');
          await expect(page.locator('#navigations')).toHaveText('2');

          await page.locator('#overview').click();
          await expect(page.locator('#page')).toHaveText('workspace');
          await expect(page.locator('#navigations')).toHaveText('3');
        });
      }

      // Both a path of one segment and a longer one: the router compares a revisited entry with
      // its own last navigation to decide whether anything has to happen, and that comparison
      // sees a path of several segments differently.
      for (const path of ['items', 'items/a']) {
        test(`Back and Forward restore entries that differ only in their query (${path})`, async ({ page, baseURL }) => {
          await page.goto(`${app}${path}?filter=first`);
          await expect(page.locator('#page')).toHaveText(path);
          await expect(page.locator('#filter')).toHaveText('first');

          await page.locator('#filter-next').click();
          await expect(page.locator('#filter')).toHaveText('next');
          await expect(page).toHaveURL(`${baseURL}${app}${path}?filter=next`);

          await page.goBack();
          await expect(page).toHaveURL(`${baseURL}${app}${path}?filter=first`);
          await expect(page.locator('#filter')).toHaveText('first');

          await page.goForward();
          await expect(page).toHaveURL(`${baseURL}${app}${path}?filter=next`);
          await expect(page.locator('#filter')).toHaveText('next');
        });
      }

      test('a reload keeps the state of the entry and shows what was stored with it', async ({ page }) => {
        await page.goto(`${app}items/a`);
        await expect(page.locator('#page')).toHaveText('items/a');
        // The panel is stored with a history entry of its own, in the state `{ panel }`. It is the second entry that
        // the router writes, so its navigation id is 2.
        await page.locator('#panel-notes').click();
        await expect(page.locator('#panel')).toHaveText('notes');
        expect(await page.evaluate(() => history.state)).toEqual({ 'panel': 'notes', 'au-nav-id': 2 });

        await page.reload();
        await expect(page.locator('#page')).toHaveText('items/a');
        // The first navigation is a visit to the entry: the application gets the state that was stored with it, as it
        // does on Back, and shows the panel again.
        await expect(page.locator('#panel')).toHaveText('notes');
        // The browser keeps the state of the entry across the reload. The first navigation of the router then writes
        // the entry again, under its own id: wait for that write, and see that it kept what was stored there.
        await expect.poll(() => page.evaluate(() => (history.state as Record<string, unknown>)['au-nav-id'])).toBe(1);
        expect(await page.evaluate(() => history.state)).toEqual({ 'panel': 'notes', 'au-nav-id': 1 });
      });

      // Path addresses only. In hash mode the router hears this Back as `hashchange`, which it reports without the
      // state of the visited entry, so the panel cannot be restored.
      if (!hash) {
        test('Back restores the state of an entry that was left for another page', async ({ page }) => {
          await page.goto(`${app}items/a`);
          await expect(page.locator('#page')).toHaveText('items/a');
          // The panel is stored with a history entry of its own, in the state `{ panel }`.
          await page.locator('#panel-notes').click();
          await expect(page.locator('#panel')).toHaveText('notes');

          await page.locator('#load-b').click();
          await expect(page.locator('#page')).toHaveText('items/b');
          await expect(page.locator('#panel')).toHaveText('summary');

          // The browser announces this visit with `popstate`, which carries the state of the entry.
          await page.goBack();
          await expect(page.locator('#page')).toHaveText('items/a');
          await expect(page.locator('#panel')).toHaveText('notes');

          // The visit must not cost the entry its state: come back to it once more.
          await page.goForward();
          await expect(page.locator('#page')).toHaveText('items/b');
          await expect(page.locator('#panel')).toHaveText('summary');
          await page.goBack();
          await expect(page.locator('#page')).toHaveText('items/a');
          await expect(page.locator('#panel')).toHaveText('notes');
        });
      }

      // Path addresses only. In hash mode the router listens to `hashchange` alone. Back between entries at the same
      // address fires only `popstate`, so the router does not see it, and a `hashchange` visit carries no state.
      if (!hash) {
        test('Back and Forward restore the state of entries that share an address', async ({ page, baseURL }) => {
          await page.goto(`${app}items`);
          await expect(page.locator('#page')).toHaveText('items');
          await expect(page.locator('#panel')).toHaveText('summary');

          // Two panels, two more history entries at the unchanged address.
          await page.locator('#panel-notes').click();
          await expect(page.locator('#panel')).toHaveText('notes');
          await page.locator('#panel-files').click();
          await expect(page.locator('#panel')).toHaveText('files');

          // Leave the page and come back first, so that the visits below follow a visit and not a `load`.
          // Right after a navigation through the router API, the router skips a visit to the address that this
          // navigation wrote. That rule is the router's own; this test is about what the browser reports and must not
          // depend on it.
          await page.locator('#load-b').click();
          await expect(page.locator('#page')).toHaveText('items/b');
          await expect(page.locator('#panel')).toHaveText('summary');
          await page.goBack();
          await expect(page.locator('#page')).toHaveText('items');
          await expect(page.locator('#panel')).toHaveText('files');

          // The address does not change between these entries; each visit is announced with `popstate`.
          await page.goBack();
          await expect(page.locator('#panel')).toHaveText('notes');
          await page.goBack();
          await expect(page.locator('#panel')).toHaveText('summary');
          await page.goForward();
          await expect(page.locator('#panel')).toHaveText('notes');

          await expect(page.locator('#page')).toHaveText('items');
          await expect(page).toHaveURL(`${baseURL}${app}items`);
        });
      }
    });
  }

  test.describe('a route named like the deployment prefix', () => {

    test('opens from a link, and on Back and Forward', async ({ page, baseURL }) => {
      await page.goto('/workspace/items/a');
      await expect(page.locator('#page')).toHaveText('items/a');

      await page.locator('#overview').click();
      await expect(page.locator('#page')).toHaveText('workspace');
      await expect(page).toHaveURL(`${baseURL}/workspace/workspace`);

      await page.goBack();
      await expect(page.locator('#page')).toHaveText('items/a');
      await page.goForward();
      await expect(page.locator('#page')).toHaveText('workspace');
      await expect(page).toHaveURL(`${baseURL}/workspace/workspace`);
    });

    test('opens by direct entry, and on Back to that entry', async ({ page, baseURL }) => {
      await page.goto('/workspace/workspace');
      await expect(page.locator('#page')).toHaveText('workspace');
      await expect(page).toHaveURL(`${baseURL}/workspace/workspace`);

      await page.locator('#load-b').click();
      await expect(page.locator('#page')).toHaveText('items/b');
      await page.goBack();
      await expect(page.locator('#page')).toHaveText('workspace');
      await expect(page).toHaveURL(`${baseURL}/workspace/workspace`);
    });

    test('opens again after a reload', async ({ page, baseURL }) => {
      await page.goto('/workspace/items/a');
      await expect(page.locator('#page')).toHaveText('items/a');
      await page.locator('#overview').click();
      await expect(page.locator('#page')).toHaveText('workspace');

      await page.reload();
      await expect(page.locator('#page')).toHaveText('workspace');
      await expect(page).toHaveURL(`${baseURL}/workspace/workspace`);
    });
  });
});
