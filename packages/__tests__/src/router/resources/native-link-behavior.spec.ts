import { LogLevel } from '@aurelia/kernel';
import { route, RouterConfiguration } from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, customElement, ILocation } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from '../_shared/configuration.js';

describe('router/resources/native-link-behavior.spec.ts', function () {
  // `load` and `href` render real links. Besides a navigation in place, the browser has its own uses for a click on
  // a link: open it in another tab or window, or download it. These tests click a link in a routed application and
  // check who ended up with the click: the router (the page changes in place) or the browser (the click is left alone).

  interface IAppOptions {
    /** Markup of the link under test, rendered next to the viewport of the root component. */
    link: string;
    /** The name of the window that the application runs in, as given by `window.open(url, name)` or `<iframe name>`. */
    windowName?: string;
    useHref?: boolean;
  }

  async function startApp({ link, windowName, useHref }: IAppOptions) {
    @customElement({ name: 'items-page', template: 'items' })
    class Items { }
    @customElement({ name: 'detail-page', template: 'detail' })
    class Detail { }

    @route({
      routes: [
        { path: ['', 'items'], component: Items },
        { path: 'detail', component: Detail },
      ],
    })
    @customElement({ name: 'app-root', template: `<nav>${link}</nav><au-viewport></au-viewport>` })
    class Root { }

    const ctx = TestContext.create();
    const { container, doc, wnd } = ctx;
    container.register(
      TestRouterConfiguration.for(LogLevel.error),
      RouterConfiguration.customize({ useHref }),
    );

    // The document and the window are shared by all tests, so everything changed here is taken back in `stop`.
    const originalWindowName = wnd.name;
    if (windowName !== void 0) {
      wnd.name = windowName;
    }
    // A link has to be in the document for the browser to follow it.
    const host = doc.body.appendChild(doc.createElement('div'));
    const au = new Aurelia(container).app({ component: Root, host });

    async function stop(): Promise<void> {
      try {
        await au.stop(true);
      } finally {
        host.remove();
        wnd.name = originalWindowName;
      }
    }

    try {
      await au.start();
    } catch (err) {
      await stop();
      throw err;
    }

    const linkElement = host.querySelector<HTMLElement>('nav > *')!;
    const location = container.get(ILocation) as unknown as MockBrowserHistoryLocation;

    return {
      link: linkElement,
      /** The content of the viewport. */
      get page(): string {
        return host.querySelector('au-viewport')!.textContent!;
      },
      /** The address that the application last wrote to the browser history. */
      get address(): string {
        return location.path;
      },
      /**
       * Clicks the link and waits for the router. Resolves to `true` when the click was canceled by the time it left
       * the link, which is what keeps the browser from acting on it, and to `false` when the browser may still do so.
       */
      async click(mouse?: MouseEventInit): Promise<boolean> {
        let canceled = false;
        const afterLink = (event: Event): void => {
          canceled = event.defaultPrevented;
          // Whoever got the click, the test runner itself must not open a tab, download a file or leave the page.
          event.preventDefault();
        };
        host.addEventListener('click', afterLink);
        try {
          linkElement.dispatchEvent(new ctx.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...mouse }));
          await tasksSettled();
        } finally {
          host.removeEventListener('click', afterLink);
        }
        return canceled;
      },
      stop,
    };
  }

  type Outcome = 'router' | 'browser';

  interface ILinkCase {
    /** What is clicked; completes the test title. */
    name: string;
    /** `router`: the page changes in place. `browser`: the click is left alone. Per attribute where they differ by design. */
    expect: Outcome | { load: Outcome; href: Outcome };
    element?: string;
    /** Further attributes of the link. */
    attributes?: string;
    mouse?: MouseEventInit;
    options?: Omit<IAppOptions, 'link'>;
    only?: 'load' | 'href';
  }

  function defineLinkTests(cases: ILinkCase[]): void {
    for (const attribute of ['load', 'href'] as const) {
      for (const { name, expect, element = 'a', attributes = '', mouse, options, only } of cases) {
        if (only !== void 0 && only !== attribute) continue;
        const outcome = typeof expect === 'string' ? expect : expect[attribute];

        it(`${attribute} ${outcome === 'router' ? 'navigates in place on' : 'leaves to the browser'} ${name}`, async function () {
          const app = await startApp({ link: `<${element} ${attribute}="detail" ${attributes}>open</${element}>`, ...options });
          try {
            assert.strictEqual(app.page, 'items', 'page before the click');
            const addressBefore = app.address;

            const canceled = await app.click(mouse);

            if (outcome === 'router') {
              assert.strictEqual(app.page, 'detail', 'page after the click');
              assert.match(app.address, /\/detail$/, 'address after the click');
              assert.strictEqual(canceled, true, 'the click is taken from the browser');
            } else {
              assert.strictEqual(app.page, 'items', 'page after the click');
              assert.strictEqual(app.address, addressBefore, 'address after the click');
              assert.strictEqual(canceled, false, 'the click is left to the browser');
              // The browser can only do its part when the link still points at the page.
              assert.match(app.link.getAttribute('href')!, /(^|\/)detail$/, 'href of the link');
            }
          } finally {
            await app.stop();
          }
        });
      }
    }
  }

  describe('ordinary and modified clicks', function () {
    defineLinkTests([
      { name: 'a plain click', expect: 'router' },
      { name: 'a Ctrl-click', mouse: { ctrlKey: true }, expect: 'browser' },
      { name: 'a Cmd-click', mouse: { metaKey: true }, expect: 'browser' },
      { name: 'a Shift-click', mouse: { shiftKey: true }, expect: 'browser' },
      { name: 'an Alt-click', mouse: { altKey: true }, expect: 'browser' },
      { name: 'a click with the middle button', mouse: { button: 1 }, expect: 'browser' },
      { name: 'a link marked external', attributes: 'external', expect: 'browser' },
      { name: 'a link marked data-external', attributes: 'data-external', expect: 'browser' },
      { name: 'a link in an application with useHref disabled', options: { useHref: false }, expect: { load: 'router', href: 'browser' } },
      { name: 'a button', element: 'button', only: 'load', expect: 'router' },
    ]);
  });

  describe('target and download of the link', function () {
    // For `load`, `_top` and `_parent` name the window of the application, unless that window is a frame: the browser
    // tests run in the frame of the test runner, the Node tests in a window of their own. `href` keeps its rule: every
    // target other than `_self` and the name of the window is left to the browser.
    // The window of a test's container, which is the window that the link reads.
    const { wnd } = TestContext.create();
    const framed = wnd.top !== wnd;
    const place = framed ? 'in a frame' : 'in a window that is not a frame';

    defineLinkTests([
      { name: 'a link with target="_self"', attributes: 'target="_self"', expect: 'router' },
      { name: `a link with target="_top" ${place}`, attributes: 'target="_top"', expect: { load: framed ? 'browser' : 'router', href: 'browser' } },
      { name: `a link with target="_parent" ${place}`, attributes: 'target="_parent"', expect: { load: framed ? 'browser' : 'router', href: 'browser' } },
      { name: 'a link with target="_blank"', attributes: 'target="_blank"', expect: 'browser' },
      { name: 'a link whose target names another window', attributes: 'target="reports"', options: { windowName: 'workspace' }, expect: 'browser' },
      { name: 'a link whose target names the window of the application', attributes: 'target="workspace"', options: { windowName: 'workspace' }, expect: 'router' },
      { name: 'a link with an empty target in a named window', attributes: 'target=""', options: { windowName: 'workspace' }, expect: { load: 'router', href: 'browser' } },
      { name: 'a link with an empty target in a window without a name', attributes: 'target=""', options: { windowName: '' }, expect: 'router' },
      { name: 'a download link', attributes: 'download', expect: 'browser' },
      // `target` and `download` only mean something to the browser on an anchor.
      { name: 'a button with target="_blank" and download', element: 'button', attributes: 'target="_blank" download', only: 'load', expect: 'router' },
    ]);
  });
});
