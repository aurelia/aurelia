import { LogLevel, Registration } from '@aurelia/kernel';
import { IRouter, route, RouterConfiguration } from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, ILocation, IWindow } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from '../_shared/configuration.js';

describe('router/resources/href-scope.spec.ts', function () {
  // Once the router is registered, the template compiler hands every `href` attribute in every component template to
  // the router's `href` custom attribute, whichever element carries it. Only on a link is that value an address in the
  // application: on `<a>`, on `<area>`, and on custom elements, whose link and button components read the address
  // from their element. On every other element a fragment-only value, which names a place in the same document, keeps
  // what was written. These tests render the elements that take an `href` in a routed application and read what ends
  // up in the DOM, in both URL modes and with the application deployed at the root of the site and under `/app/`.

  const origin = 'https://example.test';
  const htmlNamespace = 'http://www.w3.org/1999/xhtml';
  const svgNamespace = 'http://www.w3.org/2000/svg';

  interface IDeployment {
    name: string;
    /** `useUrlFragmentHash` */
    hash: boolean;
    /** The `<base href>` of the hosting document. */
    base: string;
  }

  const deployments: IDeployment[] = [
    { name: 'history mode at /', hash: false, base: '/' },
    { name: 'history mode under /app/', hash: false, base: '/app/' },
    { name: 'hash mode at /', hash: true, base: '/' },
    { name: 'hash mode under /app/', hash: true, base: '/app/' },
  ];

  /** The address of an application path: what the router writes to the history and renders into a link. */
  function addressOf({ hash, base }: IDeployment, path: string): string {
    return `${origin}${base}${hash ? '#/' : ''}${path}`;
  }

  type Place = 'root' | 'nested';
  const places: Place[] = ['root', 'nested'];
  const placeNames: Record<Place, string> = { root: 'the root component', nested: 'a nested routed component' };

  interface IAppOptions {
    /** Markup for the template of the root component, next to its viewport. */
    root?: string;
    /** Markup for the template of the routed `workspace` component, next to its own viewport. */
    nested?: string;
    /** The application path that is open when the test begins. Defaults to `workspace` when there is `nested` markup. */
    open?: string;
    /** The router option `useHref`. */
    useHref?: boolean;
    registrations?: readonly unknown[];
  }

  /** Starts an application with the routes /items (also /), /detail, /workspace/panel (also /workspace) and /workspace/settings. */
  async function startApp({ hash, base }: IDeployment, options: IAppOptions) {
    const { root = '', nested = '', open = nested === '' ? '' : 'workspace', useHref, registrations = [] } = options;

    @customElement({ name: 'items-page', template: 'items' })
    class Items { }
    @customElement({ name: 'detail-page', template: 'detail' })
    class Detail { }
    @customElement({ name: 'panel-page', template: 'panel' })
    class Panel { }
    @customElement({ name: 'settings-page', template: 'settings' })
    class Settings { }

    @route({
      routes: [
        { path: ['', 'panel'], component: Panel },
        { path: 'settings', component: Settings },
      ],
    })
    @customElement({ name: 'workspace-page', template: `workspace <section>${nested}</section><au-viewport></au-viewport>` })
    class Workspace { }

    @route({
      routes: [
        { path: ['', 'items'], component: Items },
        { path: 'detail', component: Detail },
        { path: 'workspace', component: Workspace },
      ],
    })
    @customElement({ name: 'app-root', template: `<nav>${root}</nav><au-viewport></au-viewport>` })
    class Root {
      /** For markup that binds its `href`. */
      public icon: string | null = '#icon';
    }

    const ctx = TestContext.create();
    const { container } = ctx;
    container.register(
      // `window`, as far as the router uses it. A `<base href>` shows up as `document.baseURI`.
      Registration.instance(IWindow, {
        name: '',
        document: { baseURI: `${origin}${base}` },
        addEventListener() { /* noop */ },
        removeEventListener() { /* noop */ },
      }),
      TestRouterConfiguration.for(LogLevel.error),
      RouterConfiguration.customize({ useUrlFragmentHash: hash, useHref }),
      ...registrations,
    );

    const host = ctx.createElement('div');
    const au = new Aurelia(container);
    try {
      await au.app({ component: Root, host }).start();
      if (open !== '') {
        await container.get(IRouter).load(open);
      }
    } catch (err) {
      // An application that fails while it opens is still taken down. The failure to report is the one from opening.
      try {
        await au.stop(true);
      } catch { /* see above */ }
      throw err;
    }
    const location = container.get(ILocation) as unknown as MockBrowserHistoryLocation;

    return {
      rootComponent: au.root.controller.viewModel as Root,
      /** The first element in the application that matches the selector. */
      find<T extends Element = HTMLElement>(selector: string): T {
        const element = host.querySelector<T>(selector);
        if (element === null) throw new Error(`No element matches "${selector}" in ${host.innerHTML}`);
        return element;
      },
      /** The rendered page, as the user reads it. */
      get page(): string {
        return host.querySelector('au-viewport')!.textContent!.replace(/\s+/g, ' ').trim();
      },
      /** The address that the application last wrote to the browser history. */
      get address(): string {
        return location.path;
      },
      /**
       * Clicks the element and waits for the router. Resolves to `true` when the click was canceled by the time it left
       * the application, which is what keeps the browser from following a link, and to `false` when it was left alone.
       */
      async click(element: Element): Promise<boolean> {
        let canceled = false;
        const afterElement = (event: Event): void => {
          canceled = event.defaultPrevented;
          // Whoever got the click, the test runner itself must not leave the page.
          event.preventDefault();
        };
        host.addEventListener('click', afterElement);
        try {
          element.dispatchEvent(new ctx.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
          await tasksSettled();
        } finally {
          host.removeEventListener('click', afterElement);
        }
        return canceled;
      },
      async stop(): Promise<void> {
        await au.stop(true);
      },
    };
  }

  describe('elements whose href is not a link', function () {
    // On these elements a fragment-only `href` names a place in the same document: the symbol that a `<use>` draws, a
    // gradient, a target in the page. Read as an application path it turns into the address of a page, which is no
    // longer that place. In hash mode `#icon` even reads as the route `icon`.
    const cases = [
      { name: 'SVG <use href="#icon">', markup: '<svg><use href="#icon"></use></svg>', selector: 'use', href: '#icon', namespace: svgNamespace },
    ];

    for (const deployment of deployments) {
      for (const place of places) {
        for (const { name, markup, selector, href, namespace } of cases) {
          it(`leaves ${name} in ${placeNames[place]} as authored - ${deployment.name}`, async function () {
            const app = await startApp(deployment, { [place]: markup });
            try {
              const element = app.find<Element>(selector);
              assert.strictEqual(element.namespaceURI, namespace, 'namespace of the element');
              assert.strictEqual(element.getAttribute('href'), href);
            } finally {
              await app.stop();
            }
          });
        }
      }

      it(`leaves the fragment-only href of other built-in elements as authored - ${deployment.name}`, async function () {
        const app = await startApp(deployment, { root: '<button href="#pane"></button>' });
        try {
          const button = app.find('button');
          assert.strictEqual(button.namespaceURI, htmlNamespace, 'namespace of the element');
          assert.strictEqual(button.getAttribute('href'), '#pane');
        } finally {
          await app.stop();
        }
      });

      // The template compiler takes the attribute off the element and gives its value to the router, so the router is
      // the one that has to write a bound value, and every later value, back.
      it(`writes the bound href of an SVG <use> as given - ${deployment.name}`, async function () {
        const app = await startApp(deployment, { root: '<svg><use href.bind="icon"></use></svg>' });
        try {
          const use = app.find<Element>('use');
          assert.strictEqual(use.getAttribute('href'), '#icon', 'href as rendered');

          app.rootComponent.icon = '#other';
          await tasksSettled();
          assert.strictEqual(use.getAttribute('href'), '#other', 'href after the bound value changed');

          app.rootComponent.icon = null;
          await tasksSettled();
          assert.strictEqual(use.hasAttribute('href'), false, 'href attribute after the bound value became null');
        } finally {
          await app.stop();
        }
      });
    }

    // Only a fragment-only value is left as written. Every other value on these elements is still resolved as an
    // application path: in history mode the base path is put in front of `/pic.png`, and in hash mode the result is an
    // address of the application and not the file.
    for (const deployment of deployments) {
      it(`still resolves the path of an SVG <image href="/pic.png"> (unchanged) - ${deployment.name}`, async function () {
        const app = await startApp(deployment, { root: '<svg><image href="/pic.png"></image></svg>' });
        try {
          const image = app.find<Element>('image');
          assert.strictEqual(image.namespaceURI, svgNamespace, 'namespace of the element');
          assert.strictEqual(image.getAttribute('href'), addressOf(deployment, 'pic.png'));
        } finally {
          await app.stop();
        }
      });
    }
  });

  describe('links', function () {
    // What `href` does on a link stays as it is.
    interface ILinkCase {
      place: Place;
      value: string;
      /** Further attributes of the link. */
      attributes?: string;
      /** The application path that the link stands for. Left out for a link that the router leaves to the browser. */
      path?: string;
      /** The page that a click on an `<a>` opens. */
      page?: string;
    }

    const cases: ILinkCase[] = [
      { place: 'root', value: 'detail', path: 'detail', page: 'detail' },
      { place: 'root', value: '/workspace/settings', path: 'workspace/settings', page: 'workspace settings' },
      // In a routed component a relative value is one of its own child routes, and `../` leaves the component.
      { place: 'nested', value: 'settings', path: 'workspace/settings', page: 'workspace settings' },
      { place: 'nested', value: '../detail', path: 'detail', page: 'detail' },
      { place: 'nested', value: '/detail', path: 'detail', page: 'detail' },
      { place: 'nested', value: 'https://example.org/docs' },
      { place: 'nested', value: '//example.org/docs' },
      { place: 'nested', value: 'mailto:x@example.org' },
      { place: 'nested', value: 'other.html', attributes: 'external' },
    ];

    for (const deployment of deployments) {
      for (const { place, value, attributes = '', path, page } of cases) {
        const link = `href="${value}"${attributes === '' ? '' : ` ${attributes}`}`;
        const rendered = path === void 0 ? value : addressOf(deployment, path);

        it(`${path === void 0 ? 'leaves' : 'resolves'} <a ${link}> in ${placeNames[place]}${path === void 0 ? ' to the browser' : ' and opens it on a click'} - ${deployment.name}`, async function () {
          const app = await startApp(deployment, { [place]: `<a ${link}></a>` });
          try {
            const anchor = app.find('a');
            const pageBefore = app.page;
            const addressBefore = app.address;
            assert.strictEqual(anchor.getAttribute('href'), rendered);

            const canceled = await app.click(anchor);

            if (path === void 0) {
              assert.strictEqual(canceled, false, 'the click is left to the browser');
              assert.strictEqual(app.page, pageBefore, 'page after the click');
              assert.strictEqual(app.address, addressBefore, 'address after the click');
            } else {
              assert.strictEqual(canceled, true, 'the click is taken from the browser');
              assert.strictEqual(app.page, page, 'page after the click');
              assert.strictEqual(app.address, rendered, 'address after the click');
            }
          } finally {
            await app.stop();
          }
        });

        // The router resolves the address of an image-map area, and has always left the click on it to the browser.
        it(`${path === void 0 ? 'leaves' : 'resolves'} <area ${link}> in ${placeNames[place]}${path === void 0 ? ' as authored' : ''} and leaves a click to the browser - ${deployment.name}`, async function () {
          const app = await startApp(deployment, { [place]: `<map name="regions"><area ${link} shape="rect" coords="0,0,9,9" alt=""></map>` });
          try {
            const area = app.find('area');
            const pageBefore = app.page;
            const addressBefore = app.address;
            assert.strictEqual(area.getAttribute('href'), rendered);

            const canceled = await app.click(area);

            assert.strictEqual(canceled, false, 'the click is left to the browser');
            assert.strictEqual(app.page, pageBefore, 'page after the click');
            assert.strictEqual(app.address, addressBefore, 'address after the click');
          } finally {
            await app.stop();
          }
        });
      }

      // Same for a link inside an SVG drawing: the address is resolved, the click has always been left to the browser.
      it(`resolves the href of an SVG <a> in a nested routed component and leaves a click to the browser - ${deployment.name}`, async function () {
        const app = await startApp(deployment, { nested: '<svg><a href="settings"></a></svg>' });
        try {
          const anchor = app.find<Element>('a');
          assert.strictEqual(anchor.namespaceURI, svgNamespace, 'namespace of the element');
          assert.strictEqual(anchor.getAttribute('href'), addressOf(deployment, 'workspace/settings'));

          const canceled = await app.click(anchor);

          assert.strictEqual(canceled, false, 'the click is left to the browser');
          assert.strictEqual(app.page, 'workspace panel', 'page after the click');
          assert.strictEqual(app.address, addressOf(deployment, 'workspace'), 'address after the click');
        } finally {
          await app.stop();
        }
      });
    }
  });

  describe('custom elements', function () {
    // Link and button components take an `href` too. A component that does not declare `href` itself gets the address
    // from the router, on its element: that is what makes `<ui-button href="/detail">` of a web-component library
    // open the right address in hash mode and under a base path. A component that declares `href` as a bindable keeps
    // what was written, and the link in its own template is resolved like any other.
    const values = [
      { value: 'settings', path: 'workspace/settings', page: 'workspace settings' },
      { value: '/detail', path: 'detail', page: 'detail' },
    ];

    const UiButton = CustomElement.define({ name: 'ui-button', template: '<button><au-slot></au-slot></button>' }, class UiButton { });
    const UiLink = CustomElement.define(
      { name: 'ui-link', template: '<a href.bind="href"><au-slot></au-slot></a>', bindables: ['href'] },
      class UiLink { public href: string = ''; },
    );

    /**
     * A development build warns, while it compiles `<ui-link href>`, that `href` is both a bindable of the element and a
     * custom attribute. That is the very situation under test, so the warning is kept out of the test output.
     */
    async function withoutAmbiguityWarning<T>(act: () => Promise<T>): Promise<T> {
      const warn = console.warn;
      console.warn = function (...args: unknown[]): void {
        if (!String(args[0]).includes('is ambiguous')) {
          warn.apply(console, args);
        }
      };
      try {
        return await act();
      } finally {
        console.warn = warn;
      }
    }

    for (const deployment of deployments) {
      for (const { value, path, page } of values) {
        const rendered = addressOf(deployment, path);

        for (const { name, tag, registrations } of [
          // A tag with a hyphen that Aurelia has no definition for: an element of a web-component library.
          { name: 'a web component', tag: 'lib-button', registrations: [] },
          { name: 'an Aurelia element without an href bindable', tag: 'ui-button', registrations: [UiButton] },
        ]) {
          it(`gives ${name} the resolved address for href="${value}" - ${deployment.name}`, async function () {
            const app = await startApp(deployment, { nested: `<${tag} href="${value}"></${tag}>`, registrations });
            try {
              const element = app.find(tag);
              assert.strictEqual(element.getAttribute('href'), rendered);

              const canceled = await app.click(element);

              assert.strictEqual(canceled, false, 'the click is left to the element');
              assert.strictEqual(app.page, 'workspace panel', 'page after the click');
            } finally {
              await app.stop();
            }
          });
        }

        it(`gives an Aurelia element with an href bindable the authored href="${value}" - ${deployment.name}`, async function () {
          const app = await withoutAmbiguityWarning(() => startApp(deployment, { nested: `<ui-link href="${value}"></ui-link>`, registrations: [UiLink] }));
          try {
            const component = CustomElement.for<InstanceType<typeof UiLink>>(app.find('ui-link')).viewModel;
            assert.strictEqual(component.href, value, 'href of the component');

            // The link in the template of the component belongs to the page that uses the component.
            const anchor = app.find('ui-link a');
            assert.strictEqual(anchor.getAttribute('href'), rendered, 'href of the link that the component renders');

            const canceled = await app.click(anchor);

            assert.strictEqual(canceled, true, 'the click is taken from the browser');
            assert.strictEqual(app.page, page, 'page after the click');
            assert.strictEqual(app.address, rendered, 'address after the click');
          } finally {
            await app.stop();
          }
        });
      }

      // A fragment-only value on a custom element is still resolved, as it is on a link: only built-in elements that
      // are not links keep it as written. In hash mode the fragment is the application path, so `#settings` reads like
      // `settings`. In history mode it stays a fragment, of the page that is open: the address of that page with
      // `#settings` behind it.
      for (const { name, tag, registrations } of [
        { name: 'a web component', tag: 'lib-button', registrations: [] },
        { name: 'an Aurelia element without an href bindable', tag: 'ui-button', registrations: [UiButton] },
      ]) {
        it(`gives ${name} the resolved address for href="#settings" - ${deployment.name}`, async function () {
          const app = await startApp(deployment, { nested: `<${tag} href="#settings"></${tag}>`, registrations });
          try {
            const element = app.find(tag);
            assert.strictEqual(
              element.getAttribute('href'),
              deployment.hash ? addressOf(deployment, 'workspace/settings') : `${addressOf(deployment, 'workspace')}#settings`,
            );

            const canceled = await app.click(element);

            assert.strictEqual(canceled, false, 'the click is left to the element');
            assert.strictEqual(app.page, 'workspace panel', 'page after the click');
          } finally {
            await app.stop();
          }
        });
      }
    }
  });

  describe('fragment-only links', function () {
    // These pin what such links do today, so that limiting `href` to links cannot change it unnoticed.
    for (const deployment of deployments.filter(d => d.hash)) {
      // In hash mode the application path is the fragment, so `#/items` is how a link to /items is commonly written.
      for (const place of places) {
        it(`reads <a href="#/items"> in ${placeNames[place]} as the application path /items - ${deployment.name}`, async function () {
          const app = await startApp(deployment, { [place]: '<a href="#/items"></a>', open: 'workspace/settings' });
          try {
            const anchor = app.find('a');
            assert.strictEqual(anchor.getAttribute('href'), addressOf(deployment, 'items'));

            const canceled = await app.click(anchor);

            assert.strictEqual(canceled, true, 'the click is taken from the browser');
            assert.strictEqual(app.page, 'items', 'page after the click');
            assert.strictEqual(app.address, addressOf(deployment, 'items'), 'address after the click');
          } finally {
            await app.stop();
          }
        });
      }

      // Without the slash the value reads exactly like the same value without `#`: a path relative to the routing
      // context of the component that renders the link.
      it(`reads <a href="#items"> in the root component like <a href="items"> - ${deployment.name}`, async function () {
        const app = await startApp(deployment, { root: '<a href="#items"></a><a href="items"></a>', open: 'detail' });
        try {
          const anchor = app.find('a');
          assert.strictEqual(anchor.getAttribute('href'), addressOf(deployment, 'items'));
          assert.strictEqual(anchor.getAttribute('href'), app.find('a:nth-of-type(2)').getAttribute('href'), 'href of <a href="items">');

          const canceled = await app.click(anchor);

          assert.strictEqual(canceled, true, 'the click is taken from the browser');
          assert.strictEqual(app.page, 'items', 'page after the click');
          assert.strictEqual(app.address, addressOf(deployment, 'items'), 'address after the click');
        } finally {
          await app.stop();
        }
      });

      it(`reads <a href="#settings"> in a nested routed component like <a href="settings"> - ${deployment.name}`, async function () {
        const app = await startApp(deployment, { nested: '<a href="#settings"></a><a href="settings"></a><a href="#items"></a>' });
        try {
          const anchor = app.find('a');
          assert.strictEqual(anchor.getAttribute('href'), addressOf(deployment, 'workspace/settings'));
          assert.strictEqual(anchor.getAttribute('href'), app.find('a:nth-of-type(2)').getAttribute('href'), 'href of <a href="settings">');
          // Not the root route `items`: there is no route `items` below `workspace`, so this link leads nowhere.
          assert.strictEqual(app.find('a:nth-of-type(3)').getAttribute('href'), addressOf(deployment, 'workspace/items'), 'href of <a href="#items">');

          const canceled = await app.click(anchor);

          assert.strictEqual(canceled, true, 'the click is taken from the browser');
          assert.strictEqual(app.page, 'workspace settings', 'page after the click');
          assert.strictEqual(app.address, addressOf(deployment, 'workspace/settings'), 'address after the click');
        } finally {
          await app.stop();
        }
      });
    }
  });

  describe('with useHref disabled', function () {
    // `useHref: false` turns off what the router does with `href`. Every `href` in a component template then stays as
    // written, on any element, and the router doesn't handle clicks on it: the browser resolves the link against the
    // document's base URL. In such an app, routes use `load`, which is not affected.
    const links: { place: Place; value: string }[] = [
      { place: 'root', value: 'detail' },
      { place: 'root', value: '/workspace/settings' },
      { place: 'root', value: '#pane' },
      { place: 'root', value: '?page=2' },
      // Values that an author writes in a routed component for the router while `useHref` is on (a child route, its
      // parent, a path from the root, a route in hash mode), and values meant for the browser: a file on the server,
      // an anchor on the page, a placeholder, a query.
      { place: 'nested', value: 'settings' },
      { place: 'nested', value: './settings' },
      { place: 'nested', value: '../detail' },
      { place: 'nested', value: '/detail' },
      { place: 'nested', value: '#/items' },
      { place: 'nested', value: 'files/report.pdf' },
      { place: 'nested', value: '#pane' },
      { place: 'nested', value: '#' },
      { place: 'nested', value: '?page=2' },
    ];

    const otherElements = [
      { name: '<area href="settings">', markup: '<map name="regions"><area href="settings" shape="rect" coords="0,0,9,9" alt=""></map>', selector: 'area', href: 'settings' },
      { name: 'an SVG <a href="settings">', markup: '<svg><a href="settings"></a></svg>', selector: 'a', href: 'settings' },
      { name: 'an SVG <image href="/pic.png">', markup: '<svg><image href="/pic.png"></image></svg>', selector: 'image', href: '/pic.png' },
      // A tag with a hyphen that Aurelia has no definition for: an element of a web-component library.
      { name: 'a web component <lib-button href="settings">', markup: '<lib-button href="settings"></lib-button>', selector: 'lib-button', href: 'settings' },
    ];

    for (const deployment of deployments) {
      for (const { place, value } of links) {
        it(`leaves <a href="${value}"> in ${placeNames[place]} as authored and leaves a click to the browser - ${deployment.name}`, async function () {
          const app = await startApp(deployment, { [place]: `<a href="${value}"></a>`, useHref: false });
          try {
            const anchor = app.find('a');
            const pageBefore = app.page;
            const addressBefore = app.address;
            assert.strictEqual(anchor.getAttribute('href'), value);

            const canceled = await app.click(anchor);

            assert.strictEqual(canceled, false, 'the click is left to the browser');
            assert.strictEqual(app.page, pageBefore, 'page after the click');
            assert.strictEqual(app.address, addressBefore, 'address after the click');
          } finally {
            await app.stop();
          }
        });
      }

      for (const { name, markup, selector, href } of otherElements) {
        it(`leaves the href of ${name} in a nested routed component as authored - ${deployment.name}`, async function () {
          const app = await startApp(deployment, { nested: markup, useHref: false });
          try {
            assert.strictEqual(app.find<Element>(selector).getAttribute('href'), href);
          } finally {
            await app.stop();
          }
        });
      }

      // The template compiler takes the attribute off the element and gives its value to the router, so the router is
      // the one that has to write a bound value, and every later value, back.
      it(`writes the bound href of a link as given - ${deployment.name}`, async function () {
        const app = await startApp(deployment, { root: '<a href.bind="icon"></a>', useHref: false });
        try {
          const anchor = app.find('a');
          assert.strictEqual(anchor.getAttribute('href'), '#icon', 'href as rendered');

          app.rootComponent.icon = 'detail';
          await tasksSettled();
          assert.strictEqual(anchor.getAttribute('href'), 'detail', 'href after the bound value changed');

          app.rootComponent.icon = null;
          await tasksSettled();
          assert.strictEqual(anchor.hasAttribute('href'), false, 'href attribute after the bound value became null');
        } finally {
          await app.stop();
        }
      });

      // The router does not read the value, so a value that isn't a string is converted to text, as the DOM does with
      // any attribute value. A route object belongs in `load`.
      it(`writes a bound value that is not a string as text - ${deployment.name}`, async function () {
        const app = await startApp(deployment, { root: '<a href.bind="icon"></a>', useHref: false });
        try {
          (app.rootComponent as { icon: unknown }).icon = { component: 'detail' };
          await tasksSettled();
          assert.strictEqual(app.find('a').getAttribute('href'), '[object Object]');
        } finally {
          await app.stop();
        }
      });

      // The `href` also stays as written while the application navigates.
      it(`keeps <a href="settings"> in a nested routed component as authored after a navigation - ${deployment.name}`, async function () {
        const app = await startApp(deployment, { nested: '<a href="settings"></a><a load="settings"></a>', useHref: false });
        try {
          const anchor = app.find('a');

          const canceled = await app.click(app.find('a:nth-of-type(2)'));

          assert.strictEqual(canceled, true, 'the click on the load link is taken from the browser');
          assert.strictEqual(app.page, 'workspace settings', 'page after the click');
          assert.strictEqual(anchor.getAttribute('href'), 'settings', 'href after the navigation');
        } finally {
          await app.stop();
        }
      });

      it(`still resolves <a load="settings"> in a nested routed component and opens it on a click (unchanged) - ${deployment.name}`, async function () {
        const app = await startApp(deployment, { nested: '<a load="settings"></a>', useHref: false });
        try {
          const anchor = app.find('a');
          assert.strictEqual(anchor.getAttribute('href'), addressOf(deployment, 'workspace/settings'));

          const canceled = await app.click(anchor);

          assert.strictEqual(canceled, true, 'the click is taken from the browser');
          assert.strictEqual(app.page, 'workspace settings', 'page after the click');
          assert.strictEqual(app.address, addressOf(deployment, 'workspace/settings'), 'address after the click');
        } finally {
          await app.stop();
        }
      });
    }
  });
});
