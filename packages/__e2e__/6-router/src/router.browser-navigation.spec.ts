import { expect, test, type Page } from '@playwright/test';
import { addCoverage } from '../../playwright-coverage';

/**
 * In these tests the browser navigates, not the router API: Back and Forward, an address
 * that is opened directly or reloaded, and a link that the browser opens in another tab.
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

      // Hash addresses run only "draft-100". In hash mode the router decodes the whole fragment before it decodes
      // the route parameter, so on Back a "%" in a parameter is decoded twice and throws URIError (#2498).
      for (const id of hash ? ['draft-100'] : ['draft-100', '100%']) {
        test(`the route parameter "${id}" survives navigation, reload and Back`, async ({ page, baseURL }) => {
          await page.goto(app);
          await expect(page.locator('#page')).toHaveText('home');
          const home = page.url();

          await page.locator('#item-id').fill(id);
          await page.locator('#open-item').click();
          await expect(page.locator('#page')).toHaveText(`items/${id}`);
          await expect(page).not.toHaveURL(home);
          // The address carries the value encoded once: "100%" is written as "100%25".
          await expect(page).toHaveURL(`${baseURL}${app}items/${encodeURIComponent(id)}`);

          // The address that the router published has to open the same page again.
          const address = page.url();
          await page.reload();
          await expect(page.locator('#page')).toHaveText(`items/${id}`);
          await expect(page).toHaveURL(address);

          // So has the history entry that it left behind.
          await page.locator('#overview').click();
          await expect(page.locator('#page')).toHaveText('workspace');
          await page.goBack();
          await expect(page.locator('#page')).toHaveText(`items/${id}`);
          await expect(page).toHaveURL(address);
        });
      }

      test('a Ctrl/Cmd click on a link opens its destination in a new tab', async ({ page, baseURL }) => {
        await page.goto(`${app}items/a`);
        await expect(page.locator('#page')).toHaveText('items/a');

        await expectItemBInNewTab(page, `${baseURL}${app}items/b`, () => page.locator('#load-b').click({ modifiers: ['ControlOrMeta'] }));
      });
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

  test.describe('links that the browser opens in another tab', () => {

    for (const attribute of ['load', 'href']) {
      test(`a ${attribute} link with target="_blank" opens its destination in a new tab`, async ({ page, baseURL }) => {
        await page.goto('/workspace/items/a');
        await expect(page.locator('#page')).toHaveText('items/a');

        await expectItemBInNewTab(page, `${baseURL}/workspace/items/b`, () => page.locator(`#${attribute}-b-blank`).click());
      });

      test(`a ${attribute} link with target="_self" stays in its tab below <base target="_blank">`, async ({ page, baseURL }) => {
        await serveWithBaseTarget(page);
        await page.goto('/workspace/items/a');
        await expect(page.locator('#page')).toHaveText('items/a');
        await expect(page.locator('base')).toHaveAttribute('target', '_blank');

        await page.locator(`#${attribute}-b-self`).click();
        await expect(page.locator('#page')).toHaveText('items/b');
        await expect(page).toHaveURL(`${baseURL}/workspace/items/b`);
        expect(page.context().pages()).toHaveLength(1);
        // The router navigated in place. Left to the browser, such a link also stays in its tab,
        // but it loads the document again, and the page starts counting at 1.
        await expect(page.locator('#navigations')).toHaveText('2');
      });
    }
  });
});

/**
 * Runs `open` on a page that shows item a, and expects that the browser then shows item b
 * in a second tab while the first tab stays as it was.
 *
 * The number of tabs is polled instead of awaiting the context's `page` event, so that a
 * click which the router handled in place fails with the tab count and not with a test timeout.
 */
async function expectItemBInNewTab(page: Page, address: string, open: () => Promise<void>) {
  const tabs = () => page.context().pages();
  const current = page.url();

  await open();
  await expect.poll(() => tabs().length).toBe(2);
  const tab = tabs()[1];
  await expect(tab.locator('#page')).toHaveText('items/b');
  await expect(tab).toHaveURL(address);

  await expect(page.locator('#page')).toHaveText('items/a');
  await expect(page).toHaveURL(current);
}

/**
 * Serves the application's document with `<base target="_blank">`, like a host page whose
 * links open in new tabs unless they say otherwise. Only documents that this page requests
 * are changed; a tab that it opens receives the ordinary document.
 */
async function serveWithBaseTarget(page: Page) {
  await page.route(url => url.pathname.startsWith('/workspace/'), async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('<base ', '<base target="_blank" ') });
  });
}
