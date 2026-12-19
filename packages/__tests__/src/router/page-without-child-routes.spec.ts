import { Class, ILogEvent, ISink, LogLevel, resolve } from '@aurelia/kernel';
import { FallbackFunction, IContextRouter, IRouteConfig, IRouter, IRouterOptions, NavigationInstruction, Params, route, RouterConfiguration, Routeable, RouteType } from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, ILocation } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from './_shared/configuration.js';

/**
 * A page that has no child routes and renders no viewport cannot show anything below itself. A path that starts with
 * a name and is issued in such a page (`load('settings')`, where `settings` is a sibling page) therefore names
 * nothing: it is an error that says how the route is reached, and no `fallback` answers for it.
 */
describe('router/page-without-child-routes.spec.ts', function () {
  // What a developer reads in the console: the error lines, formatted the way the console sink prints them.
  class ErrorLog implements ISink {
    public readonly lines: string[] = [];
    public handleEvent(event: ILogEvent): void {
      if (event.severity >= LogLevel.error) this.lines.push(event.getFormattedLogInfo(true)[0]);
    }
  }

  // The warnings of a development build, each by its first line, for the tests that start the application with the
  // log level for them. One warning is left out, which every application with a start page gets for its empty route
  // path.
  class WarningLog implements ISink {
    public readonly lines: string[] = [];
    public handleEvent(event: ILogEvent): void {
      const message = String(event.message);
      if (event.severity === LogLevel.warn && !message.startsWith('AUR3176:')) this.lines.push(message.split('\n')[0]);
    }
  }

  // The first clause says where the router looked. The hint follows it.
  const notFound = (name: string, at: string, viewport: string = 'default') =>
    `AUR3401: Neither the route '${name}' matched any configured route at '${at}' nor a fallback is configured for the viewport '${viewport}' - `;
  const routeOfAncestor = (path: string, ancestor: string, component: string, spelling: string) =>
    `'${path}' matches a route in the routes list of '${ancestor}'; from '${component}' that route is '${spelling}'.`;
  // Where the hint has no path with '../' to give, it has the absolute path of the route.
  const routeOfAncestorAt = (path: string, ancestor: string, absolutePath: string) =>
    `'${path}' matches a route in the routes list of '${ancestor}'; its absolute path is '${absolutePath}'.`;
  const addToRoutesList = (name: string, component: string) =>
    `did you forget to add '${name}' to the routes list of the route decorator of '${component}'?`;
  const firstLine = (message: string) => message.split('\n')[0];

  const workspacePath = 'app-root/workspace-layout';
  const itemsPath = `${workspacePath}/items-page`;

  type RootFallback = Routeable | FallbackFunction | null;

  // A root with a section, and a section with pages. The items page is the page that most tests navigate from: it has
  // no child routes and no viewport. The board page has no child routes either, but it renders a viewport.
  function createApp(getFallback: (notFound: Class<object>) => RootFallback) {
    @customElement({ name: 'home-page', template: 'home' })
    class Home { }
    @customElement({ name: 'settings-page', template: 'settings' })
    class Settings { }
    @customElement({ name: 'notes-page', template: 'notes' })
    class Notes { }
    @customElement({ name: 'missing-page', template: 'missing' })
    class Missing { }
    @customElement({ name: 'detail-page', template: 'detail ${id}' })
    class Detail {
      public id: string = '';
      public loading(params: Params): void { this.id = params.id!; }
    }

    // The links of the page, each by the load attribute and by href: to the path of a sibling page, to a query alone
    // and to a fragment alone. Two more by the load attribute: one whose path is the route id of a sibling page, and
    // one by a path with a parameter, which takes its value from the page.
    @customElement({
      name: 'items-page',
      template: 'items'
        + '<a data-link="load" load="settings"></a><a data-link="href" href="settings"></a>'
        + '<a data-link="load-query" load="?tab=a"></a><a data-link="href-query" href="?tab=a"></a>'
        + '<a data-link="load-fragment" load="#top"></a><a data-link="href-fragment" href="#top"></a>'
        + '<a data-link="load-id" load="notes-id"></a>'
        + '<a data-link="load-params" load="path: detail/:id; params.bind: { id: detailId }"></a>',
    })
    class Items {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      public readonly router: IRouter = resolve(IRouter);
      // The value for the parameter of the last link. The page has none at first, as while its data is loading.
      public detailId: string | undefined = void 0;
    }

    // A second page without child routes. Its two links name the route of the notes by its route id, which is no
    // path: the first with '../' before the route id, a form that is deprecated and still read, and the second with
    // the route id alone.
    @customElement({
      name: 'overview-page',
      template: 'overview<a data-link="prefixed" load="route: ../notes-id"></a><a data-link="alone" load="route: notes-id"></a>',
    })
    class Overview { }

    // No child routes either, but the component configures its routes in a hook. Before the hook has answered that
    // cannot be told apart from "has none", so such a page is never treated as a page without child routes.
    @customElement({ name: 'hooked-page', template: 'hooked' })
    class Hooked {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      public getRouteConfig(): IRouteConfig { return {}; }
    }

    @customElement({ name: 'summary-page', template: 'summary' })
    class Summary {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
    }
    @customElement({ name: 'list-page', template: 'list' })
    class List { }
    @customElement({ name: 'chart-page', template: 'chart' })
    class Chart { }
    @route({
      routes: [
        { path: 'summary', component: Summary },
        { path: 'list', component: List },
        { path: 'chart', component: Chart, viewport: 'side' },
      ],
    })
    @customElement({ name: 'dashboard-layout', template: 'dashboard <au-viewport></au-viewport> <au-viewport name="side"></au-viewport>' })
    class Dashboard { }

    @customElement({ name: 'archive-settings-page', template: 'archive settings' })
    class ArchiveSettings { }
    // The child routes are listed as promises, as `routes: [import('./page')]` does. While they resolve the component
    // has no child routes yet, and its link is bound in that time.
    @route({
      routes: [
        { path: 'settings', component: Promise.resolve({ default: ArchiveSettings }) as unknown as RouteType },
      ],
    })
    @customElement({ name: 'archive-layout', template: 'archive<a data-link="href" href="settings"></a> <au-viewport></au-viewport>' })
    class Archive { }

    @customElement({ name: 'board-page', template: 'board <au-viewport></au-viewport>' })
    class Board {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
    }

    @customElement({ name: 'entry-page', template: 'entry ${key}' })
    class Entry {
      public key: string = '';
      public loading(params: Params): void { this.key = params.key!; }
    }
    @customElement({ name: 'index-page', template: 'index' })
    class Index {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
    }
    // A section that opens its entries by a parameter, next to an index page. The parameter route matches any name.
    @route({
      routes: [
        { path: 'index', component: Index },
        { path: ':key', component: Entry },
      ],
    })
    @customElement({ name: 'entries-layout', template: 'entries <au-viewport></au-viewport>' })
    class Entries { }

    @route({
      routes: [
        { path: 'items', component: Items },
        { path: 'overview', component: Overview },
        { path: 'board', component: Board },
        { path: 'hooked', component: Hooked },
        { path: 'settings', component: Settings },
        // The one route with a route id of its own that is not its route path as well.
        { id: 'notes-id', path: 'notes', component: Notes },
        { path: 'detail/:id', component: Detail },
        { path: 'dashboard', component: Dashboard },
        { path: 'archive', component: Archive },
        { path: 'entries', component: Entries },
      ],
    })
    @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
    class Workspace { }

    const fallback = getFallback(Missing);
    @route({
      routes: [
        { path: ['', 'home'], component: Home },
        { path: 'workspace', component: Workspace },
        { id: 'missing', path: 'missing', component: Missing },
      ],
      ...(fallback === null ? {} : { fallback }),
    })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class App { }

    return { App, Items, Board, Hooked, Summary, Index };
  }

  // A fallback of the root is inherited by every route below it that configures none, the items page included.
  const rootFallbacks: [name: string, getFallback: (missing: Class<object>) => RootFallback][] = [
    ['no fallback', () => null],
    ['the root configures a route id as fallback', () => 'missing'],
    ['the root configures a component as fallback', missing => missing],
    ['the root configures a function as fallback', () => () => 'missing'],
  ];

  // `logLevel` is the level from which the application logs. A test that reads the warnings asks for them: without
  // that, only errors are logged, and `warnings` stays empty.
  async function startApp(appRoot: Class<object>, options: IRouterOptions = {}, logLevel: LogLevel = LogLevel.error) {
    const ctx = TestContext.create();
    const { container } = ctx;
    container.register(
      TestRouterConfiguration.for(logLevel, [ErrorLog, WarningLog]),
      RouterConfiguration.customize(options),
    );
    const au = new Aurelia(container);
    const host = ctx.createElement('div');
    await au.app({ component: appRoot, host }).start();
    const router = container.get(IRouter);
    const location = container.get(ILocation) as unknown as MockBrowserHistoryLocation;
    const sinks = container.getAll(ISink);
    return {
      au,
      host,
      router,
      location,
      log: sinks.find(x => x instanceof ErrorLog) as ErrorLog,
      warnings: (sinks.find(x => x instanceof WarningLog) as WarningLog).lines,
      // Has the browser go to `url`, as it does for Back and Forward: the location changes, and the event follows.
      async browseTo(url: string): Promise<void> {
        location.pushState({}, '', url);
        ctx.wnd.dispatchEvent(options.useUrlFragmentHash === true ? new ctx.wnd.HashChangeEvent('hashchange') : new ctx.wnd.PopStateEvent('popstate'));
        // Nobody has the promise of that navigation, so wait for the router instead.
        do {
          await new Promise(res => setTimeout(res));
          await tasksSettled();
        } while (router.isNavigating);
      },
    };
  }

  async function start(getFallback: (missing: Class<object>) => RootFallback, options: IRouterOptions = {}, logLevel: LogLevel = LogLevel.error) {
    const { App, Items, Board, Hooked, Summary, Index } = createApp(getFallback);
    return { ...await startApp(App, options, logLevel), Items, Board, Hooked, Summary, Index };
  }

  async function startAtItems(getFallback: (missing: Class<object>) => RootFallback = () => null, options: IRouterOptions = {}, logLevel: LogLevel = LogLevel.error) {
    const app = await start(getFallback, options, logLevel);
    assert.strictEqual(await app.router.load('workspace/items'), true);
    assert.html.textContent(app.host, 'workspace items');
    const items = CustomElement.for<InstanceType<typeof app.Items>>(app.host.querySelector('items-page')!).viewModel;
    return { ...app, items };
  }

  // The index page of the entries section: a page without child routes whose host has a parameter route.
  async function startAtIndex(getFallback: (missing: Class<object>) => RootFallback = () => null) {
    const app = await start(getFallback);
    assert.strictEqual(await app.router.load('workspace/entries/index'), true);
    assert.html.textContent(app.host, 'workspace entries index');
    const index = CustomElement.for<InstanceType<typeof app.Index>>(app.host.querySelector('index-page')!).viewModel;
    return { ...app, index };
  }

  async function rejection(navigate: () => unknown): Promise<string> {
    let error: unknown = null;
    try {
      await navigate();
    } catch (err) {
      error = err;
    }
    assert.instanceOf(error, Error, 'the navigation fails');
    return (error as Error).message;
  }

  function assertStillAtItems(host: HTMLElement, location: MockBrowserHistoryLocation): void {
    assert.html.textContent(host, 'workspace items', 'the failed navigation leaves the page as it was');
    assert.match(location.path, /\/workspace\/items$/, 'the failed navigation leaves the address as it was');
  }

  // The two forms of a URL. In hash mode the path of a page stands in the fragment of the URL, behind '/#'.
  const urlModes: [mode: string, options: IRouterOptions][] = [
    ['history mode', {}],
    ['hash mode', { useUrlFragmentHash: true }],
  ];

  /**
   * Asserts that `url` is the URL of `path`: the path of a page from the root, with the query or the fragment behind
   * it. `url` is what the router wrote, to the history or to the href of a link. Only its end is compared: what
   * stands in front of the path is the place where the tests are deployed.
   */
  function assertUrl(url: string | null, path: string, options: IRouterOptions = {}, message: string = 'the URL'): void {
    const end = `${options.useUrlFragmentHash === true ? '/#' : ''}${path}`;
    assert.strictEqual(url?.slice(-end.length), end, message);
  }

  /** Asserts that the items page is shown, and that the URL is the one of that page with `behind` behind its path. */
  function assertAtItems(app: { host: HTMLElement; location: MockBrowserHistoryLocation }, options: IRouterOptions, behind: string = ''): void {
    assert.html.textContent(app.host, 'workspace items', 'the page');
    assertUrl(app.location.path, `/workspace/items${behind}`, options);
  }

  type ItemsPage = { contextRouter: IContextRouter; router: IRouter };
  const fromThePage: [how: string, load: (items: ItemsPage, path: string | string[]) => unknown][] = [
    ['IContextRouter.load', (items, path) => items.contextRouter.load(path as string)],
    ['IRouter.load with the page as context', (items, path) => items.router.load(path as string, { context: items })],
  ];

  // A link drops the promise of its navigation. Nothing awaits it, so wait for the router instead.
  async function clickAndWait(host: HTMLElement, router: IRouter, selector: string): Promise<void> {
    host.querySelector<HTMLElement>(selector)!.click();
    do {
      await new Promise(res => setTimeout(res));
      await tasksSettled();
    } while (router.isNavigating);
  }

  describe('a path that starts with a name is an error that names the spelling that resolves', function () {
    const indexPath = `${workspacePath}/entries-layout/index-page`;

    function assertStillAtIndex(host: HTMLElement, location: MockBrowserHistoryLocation): void {
      assert.html.textContent(host, 'workspace entries index', 'the failed navigation leaves the page as it was');
      assert.match(location.path, /\/workspace\/entries\/index$/, 'the failed navigation leaves the address as it was');
    }

    // The path 'settings' as an object that holds it, alone and in an array.
    const pathObjects: [written: string, target: NavigationInstruction | NavigationInstruction[]][] = [
      [`{ path: 'settings' }`, { path: 'settings' }],
      [`[{ path: 'settings' }]`, [{ path: 'settings' }]],
    ];

    for (const [fallbackName, getFallback] of rootFallbacks) {
      for (const [how, load] of fromThePage) {
        for (const path of ['settings', './settings']) {
          it(`${path}, a route of the parent - ${how} - ${fallbackName}`, async function () {
            const { au, host, location, items } = await startAtItems(getFallback);

            const message = await rejection(() => load(items, path));

            assert.strictEqual(
              firstLine(message),
              notFound('settings', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
            );
            assertStillAtItems(host, location);

            assert.strictEqual(await load(items, '../settings'), true, 'the spelling that the message names navigates');
            assert.html.textContent(host, 'workspace settings');

            await au.stop(true);
          });
        }
      }

      it(`a route of the parent with a parameter - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback);

        const message = await rejection(() => items.contextRouter.load('detail/42'));

        assert.strictEqual(
          firstLine(message),
          notFound('detail/42', itemsPath) + routeOfAncestor('detail/42', 'workspace-layout', 'items-page', '../detail/42'),
        );
        assertStillAtItems(host, location);

        await au.stop(true);
      });

      it(`a route of the root - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback);

        const message = await rejection(() => items.contextRouter.load('home'));

        assert.strictEqual(
          firstLine(message),
          notFound('home', itemsPath) + routeOfAncestor('home', 'app-root', 'items-page', '../../home'),
        );
        assertStillAtItems(host, location);

        await au.stop(true);
      });

      it(`a name that is no route anywhere - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback);

        const message = await rejection(() => items.contextRouter.load('nowhere'));

        assert.strictEqual(firstLine(message), notFound('nowhere', itemsPath) + addToRoutesList('nowhere', 'items-page'));
        assertStillAtItems(host, location);

        await au.stop(true);
      });

      it(`an array of one path - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback);

        const message = await rejection(() => items.contextRouter.load(['settings']));

        assert.strictEqual(
          firstLine(message),
          notFound('settings', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
        );
        assertStillAtItems(host, location);

        await au.stop(true);
      });

      // An array of several paths is one call with several instructions. The first of them names no route of the
      // page, and the error is for that one. A '../' at the start of one path moves all the paths of a call, so the
      // error says that the path which it names needs a call of its own.
      for (const [mode, options] of urlModes) {
        it(`several paths at once: the error is for the first, and says that the path with ../ needs a call of its own - ${mode} - ${fallbackName}`, async function () {
          const app = await startAtItems(getFallback, options);
          const { au, host, items } = app;

          const message = await rejection(() => items.contextRouter.load(['settings', 'detail/42']));

          assert.strictEqual(
            firstLine(message),
            `${notFound('settings', itemsPath)}${routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings')}`
              + ' In a call with several instructions, a \'../\' or \'/\' at the start of one of them sets the routing context for all of them, so navigate to \'../settings\' in a call of its own.',
          );
          assertAtItems(app, options);

          assert.strictEqual(await items.contextRouter.load('../settings'), true, 'the path that the message names navigates, in a call of its own');
          assert.html.textContent(host, 'workspace settings');

          await au.stop(true);
        });
      }

      // An object that holds a path is read exactly like the string, alone and in an array. So it is the same error
      // with the same spelling, and no fallback answers for it either.
      for (const [written, target] of pathObjects) {
        it(`an object that holds the path of a route of the parent - ${written} - ${fallbackName}`, async function () {
          const { au, host, location, items } = await startAtItems(getFallback);

          const message = await rejection(() => items.contextRouter.load(target));

          assert.strictEqual(
            firstLine(message),
            notFound('settings', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
          );
          assertStillAtItems(host, location);

          assert.strictEqual(await items.contextRouter.load({ path: '../settings' }), true, 'the spelling that the message names navigates');
          assert.html.textContent(host, 'workspace settings');

          await au.stop(true);
        });
      }

      it(`an object that holds the path of a route of the parent, with the values for its parameters - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback);

        // The values are filled in before the path is looked up, so the path that names no route is 'detail/42'.
        const message = await rejection(() => items.contextRouter.load({ path: 'detail/:id', params: { id: '42' } }));

        assert.strictEqual(
          firstLine(message),
          notFound('detail/42', itemsPath) + routeOfAncestor('detail/42', 'workspace-layout', 'items-page', '../detail/42'),
        );
        assertStillAtItems(host, location);

        await au.stop(true);
      });

      it(`in hash mode - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback, { useUrlFragmentHash: true });

        const message = await rejection(() => items.contextRouter.load('settings'));

        assert.strictEqual(
          firstLine(message),
          notFound('settings', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
        );
        assert.html.textContent(host, 'workspace items', 'the failed navigation leaves the page as it was');
        assert.match(location.hash, /^#\/workspace\/items$/, 'the failed navigation leaves the address as it was');

        await au.stop(true);
      });

      // In hash mode the text behind a '#' is the path. So '#settings' is the path 'settings' there, and the same
      // error. In history mode it is a fragment, which keeps the page.
      it(`in hash mode, a string that starts with # is the path behind the # - ${fallbackName}`, async function () {
        const options = { useUrlFragmentHash: true };
        const app = await startAtItems(getFallback, options);
        const { au, items } = app;

        for (const [how, load] of fromThePage) {
          const message = await rejection(() => load(items, '#settings'));

          assert.strictEqual(
            firstLine(message),
            notFound('settings', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
            how,
          );
          assertAtItems(app, options);
        }

        await au.stop(true);
      });

      // In an array a string is a path, taken as it stands: there '?tab=a' is text for a route to match, and the page
      // has no route. By itself the same string names no route, and keeps the page.
      for (const [mode, options] of urlModes) {
        it(`a string in an array that is only a query is a path that names no route - ${mode} - ${fallbackName}`, async function () {
          const app = await startAtItems(getFallback, options);
          const { au, items } = app;

          const message = await rejection(() => items.contextRouter.load(['?tab=a']));

          assert.strictEqual(firstLine(message), notFound('?tab=a', itemsPath) + addToRoutesList('?tab=a', 'items-page'));
          assertAtItems(app, options);

          await au.stop(true);
        });
      }

      it(`with useEagerLoading - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback, { useEagerLoading: true });

        const message = await rejection(() => items.contextRouter.load('settings'));

        // With eager loading the message has no path with '../' for the route. It names the absolute path instead.
        assert.strictEqual(firstLine(message), notFound('settings', itemsPath) + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings'));
        assertStillAtItems(host, location);

        assert.strictEqual(await items.contextRouter.load('/workspace/settings'), true, 'the path that the message names navigates');
        assert.html.textContent(host, 'workspace settings');

        await au.stop(true);
      });

      for (const attr of ['load', 'href']) {
        it(`a ${attr} link renders an address below the page, and its click changes nothing - ${fallbackName}`, async function () {
          const { au, host, router, location } = await startAtItems(getFallback);

          const link = host.querySelector<HTMLAnchorElement>(`a[data-link="${attr}"]`)!;
          assert.match(link.getAttribute('href')!, /\/workspace\/items\/settings$/, 'the rendered href');

          await clickAndWait(host, router, `a[data-link="${attr}"]`);

          assertStillAtItems(host, location);

          await au.stop(true);
        });

        // The path of a link is not looked up when the link is bound: the link has the URL that its path stands for,
        // and nothing is wrong with it until it is followed. When a navigation has ended, a link is brought up to
        // date. For this link that changes nothing, and says nothing.
        it(`a ${attr} link is never active, and only its click is an error, also after later navigations - ${fallbackName}`, async function () {
          const { au, host, router, location, log, items } = await startAtItems(getFallback, { activeClass: 'active' });
          const selector = `a[data-link="${attr}"]`;
          const link = host.querySelector<HTMLAnchorElement>(selector)!;
          const assertAsBound = (when: string): void => {
            assert.strictEqual(host.querySelector(selector), link, `the link is the one that was bound - ${when}`);
            assertUrl(link.getAttribute('href'), '/workspace/items/settings', {}, `the href - ${when}`);
            assert.strictEqual(link.classList.contains('active'), false, `active - ${when}`);
          };

          assertAsBound('when the page is shown');
          assert.deepStrictEqual(log.lines, [], 'nothing is said when the link is bound');

          await clickAndWait(host, router, selector);

          assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation of the click');
          assert.includes(
            log.lines[0],
            notFound('settings', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
          );
          assertStillAtItems(host, location);
          assertAsBound('after the click');

          // Two navigations that keep the page, and the link with it.
          assert.strictEqual(await items.contextRouter.load('?tab=a'), true);
          assert.strictEqual(await items.contextRouter.load('?tab=b'), true);

          assertAsBound('after two more navigations');
          assert.strictEqual(log.lines.length, 1, 'nothing more is said');

          await au.stop(true);
        });
      }

      // A link by a path that takes the value of its parameter from the page. While the page has no value for it,
      // the link has no href and says nothing: the value can still come. With the value it is a link like the two
      // above. Its path is not looked up, so it has the URL below the page, and only its click is the error.
      for (const [mode, options] of urlModes) {
        it(`a load link by a path with params has no href while its parameter has no value, and then a URL below the page, and its click is the error - ${mode} - ${fallbackName}`, async function () {
          const app = await startAtItems(getFallback, { ...options, activeClass: 'active' }, LogLevel.warn);
          const { au, host, router, log, warnings, items } = app;
          const selector = 'a[data-link="load-params"]';
          const link = host.querySelector<HTMLAnchorElement>(selector)!;

          assert.strictEqual(link.hasAttribute('href'), false, 'no href while the parameter has no value');
          await clickAndWait(host, router, selector);
          assertAtItems(app, options);

          items.detailId = '42';
          await tasksSettled();

          assertUrl(link.getAttribute('href'), '/workspace/items/detail/42', options, 'the href with the value');
          assert.strictEqual(link.classList.contains('active'), false, 'active');
          assert.deepStrictEqual([log.lines, warnings], [[], []], 'nothing is said before the link is followed');

          await clickAndWait(host, router, selector);

          assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation of the click');
          assert.includes(
            log.lines[0],
            notFound('detail/42', itemsPath) + routeOfAncestor('detail/42', 'workspace-layout', 'items-page', '../detail/42'),
          );
          assert.deepStrictEqual(warnings, [], 'no warning');
          assertAtItems(app, options);

          await au.stop(true);
        });
      }

      // The component that hosts the page opens its entries by a parameter. That route matches any name, but the page
      // did not name it: the name is looked up below the page, where nothing is.
      it(`a route of an ancestor, when the hosting component has a parameter route - ${fallbackName}`, async function () {
        const { au, host, location, index } = await startAtIndex(getFallback);

        const message = await rejection(() => index.contextRouter.load('settings'));

        assert.strictEqual(
          firstLine(message),
          notFound('settings', indexPath) + routeOfAncestor('settings', 'workspace-layout', 'index-page', '../../settings'),
        );
        assertStillAtIndex(host, location);

        await au.stop(true);
      });

      it(`a name that is no route anywhere, when the hosting component has a parameter route - ${fallbackName}`, async function () {
        const { au, host, location, index } = await startAtIndex(getFallback);

        const message = await rejection(() => index.contextRouter.load('first'));

        assert.strictEqual(firstLine(message), notFound('first', indexPath) + addToRoutesList('first', 'index-page'));
        assertStillAtIndex(host, location);

        await au.stop(true);
      });

      // An address that continues below the page reaches the page with a name too, and no fallback answers for it
      // either. No component above the page has a route for this name, so the message asks about the routes list.
      it(`the rest of an address below the page is an unknown route of the page - ${fallbackName}`, async function () {
        const { au, host, location, router } = await startAtItems(getFallback);

        const message = await rejection(() => router.load('/workspace/items/extra'));

        assert.strictEqual(firstLine(message), notFound('extra', itemsPath) + addToRoutesList('extra', 'items-page'));
        assertStillAtItems(host, location);

        await au.stop(true);
      });

      // The same address as objects: each route by its id, and the rest as a path below the page. That path reaches
      // the page like the rest of the address does.
      it(`a path below an object that names the page is an unknown route of the page - ${fallbackName}`, async function () {
        const { au, host, location, router } = await startAtItems(getFallback);

        const message = await rejection(() => router.load({ route: 'workspace', children: [{ route: 'items', children: [{ path: 'extra' }] }] }));

        assert.strictEqual(firstLine(message), notFound('extra', itemsPath) + addToRoutesList('extra', 'items-page'));
        assertStillAtItems(host, location);

        await au.stop(true);
      });

      // Where the component that hosts the page has a route for the name, the message names that route. The name was
      // not written in the page, so no path with '../' is counted from the page: the message has the absolute path.
      it(`the rest of a path below the page that is a route of the parent is the error that names the absolute path of that route - ${fallbackName}`, async function () {
        const { au, host, location, router } = await startAtItems(getFallback);

        const message = await rejection(() => router.load('/workspace/items/settings'));

        assert.strictEqual(firstLine(message), notFound('settings', itemsPath) + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings'));
        assertStillAtItems(host, location);

        assert.strictEqual(await router.load('/workspace/settings'), true, 'the path that the message names navigates');
        assert.html.textContent(host, 'workspace settings');

        await au.stop(true);
      });

      // The same below objects that name the page by route ids. A path below a route starts at the routes of that
      // route and takes no prefix, so the message says as well that the absolute path needs a call of its own.
      it(`a path below an object that names the page, and that is a route of the parent, is the error that names the absolute path for a call of its own - ${fallbackName}`, async function () {
        const { au, host, location, router } = await startAtItems(getFallback);

        const message = await rejection(() => router.load({ route: 'workspace', children: [{ route: 'items', children: [{ path: 'settings' }] }] }));

        assert.strictEqual(
          firstLine(message),
          `${notFound('settings', itemsPath)}${routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings')}`
            + ' After a route or a component in the same call, or below one, a path cannot start with \'/\'. Navigate to that path in a call of its own.',
        );
        assertStillAtItems(host, location);

        assert.strictEqual(await router.load('/workspace/settings'), true, 'the path that the message names navigates, in a call of its own');
        assert.html.textContent(host, 'workspace settings');

        await au.stop(true);
      });

      // A URL that the browser goes to is a path from the root, and what the routes above the page leave of it
      // reaches the page in the same way: it is the same error, and no fallback answers for it.
      for (const [mode, options] of urlModes) {
        // The URL that a browser has for a path of the application.
        const browserUrl = (path: string) => options.useUrlFragmentHash === true ? `#/${path}` : `/${path}`;

        it(`the rest of a URL that the browser goes to, below the page, is the error that names the absolute path of a route of the parent - ${mode} - ${fallbackName}`, async function () {
          const { au, host, log, warnings, browseTo } = await startAtItems(getFallback, options, LogLevel.warn);

          await browseTo(browserUrl('workspace/items/settings'));

          assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation');
          assert.includes(log.lines[0], `${notFound('settings', itemsPath)}${routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings')}\n`);
          assert.deepStrictEqual(warnings, [], 'no warning');
          assert.html.textContent(host, 'workspace items', 'the failed navigation leaves the page as it was');

          await au.stop(true);
        });

        // For a URL that looks like the legacy URL syntax a development build has a warning, which it writes only
        // where a fallback answers for the URL: where the navigation fails, the error is all that is said. In the
        // page no fallback answers. The error does not name LegacyUrlSyntax here: registering it would not open the
        // URL either, because the page has no route for what the syntax reads in the rest.
        it(`the rest of a URL that the browser goes to, below the page, is the error without a warning where it has a character of the legacy URL syntax - ${mode} - ${fallbackName}`, async function () {
          const { au, host, log, warnings, browseTo } = await startAtItems(getFallback, options, LogLevel.warn);

          await browseTo(browserUrl('workspace/items/extra@side'));

          assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation');
          assert.includes(log.lines[0], `${notFound('extra@side', itemsPath)}${addToRoutesList('extra@side', 'items-page')}\n`);
          assert.deepStrictEqual(warnings, [], 'no warning');
          assert.html.textContent(host, 'workspace items', 'the failed navigation leaves the page as it was');

          await au.stop(true);
        });
      }
    }

    // Asking whether a path is shown starts no navigation, so it raises no error: a path that names no route of the
    // page is not shown.
    for (const [mode, options] of urlModes) {
      it(`isActive answers false for a path that names no route of the page - ${mode}`, async function () {
        const { au, items } = await startAtItems(() => null, options);

        for (const path of ['settings', './settings', 'detail/42', 'nowhere', 'items']) {
          assert.strictEqual(items.contextRouter.isActive(path), false, `isActive('${path}')`);
        }
        assert.strictEqual(items.contextRouter.isActive({ path: 'settings' }), false, `isActive({ path: 'settings' })`);
        assert.strictEqual(items.contextRouter.isActive(['settings']), false, `isActive(['settings'])`);
        assert.strictEqual(items.router.isActive('settings', items), false, 'IRouter.isActive with the page as context');

        // The page is a route of the component that hosts it, and is reached from there.
        assert.strictEqual(items.contextRouter.isActive('../items'), true, `isActive('../items')`);

        await au.stop(true);
      });
    }
  });

  // A development build has a warning for two kinds of paths that name no route: a path that is the route id of a
  // route (AUR3413), and a path that is written in the legacy URL syntax (AUR3414). Each says what the path is, and
  // what to write. In a page without child routes such a path is the error of any path that names no route there,
  // with a fallback as without one: the warning is written first, and the error says in short what the warning says.
  describe('a path that is a route id, or is written in the legacy URL syntax, is the same error, after the warning that says what it is', function () {
    // The route with the route path 'notes' has the route id 'notes-id', and is a route of the component that hosts
    // the page. From the page its path starts with '../'. Its route id needs no prefix: a route id is looked up
    // among the routes of the page, and then among those of each component above it.
    const notesIdIsARouteId = `AUR3413: The path 'notes-id' matches no route path in '${itemsPath}': it is the route id of a route in '${workspacePath}', and that route has the route path 'notes'. Write the path to that route (load="../notes" in a template, '../notes' in code). Or use the route id in 'route' (load="route: notes-id" in a template, { route: 'notes-id' } in code).`;
    const notesIdIsNoPath = `${notFound('notes-id', itemsPath)}'notes-id' is the route id of a route in '${workspacePath}'. In its place, write '../notes' or { route: 'notes-id' }. The warning AUR3413, logged before this error, has the details.`;

    // A string for each of the three shapes of the legacy URL syntax: the string, what the warning says of it after
    // the path and the routing context, what the error says that the string has, and what the error says to write.
    const legacyPaths: [path: string, warning: string, has: string, inItsPlace: string][] = [
      [
        'settings@side',
        `in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route that 'settings' opens (viewport: 'side'), and write the path without '@side'; a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ path: 'settings', viewport: 'side' }" in a template, { path: 'settings', viewport: 'side' } in code). A URL carries a viewport that is chosen for one navigation only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`,
        `'@side'`,
        `{ path: 'settings', viewport: 'side' }`,
      ],
      [
        'settings+detail/42',
        `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'settings' and 'detail/42'); in a path it is ordinary text. Write the routes as an array (load.bind="['settings', 'detail/42']" in a template, ['settings', 'detail/42'] in code). A URL carries the routes of sibling viewports only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`,
        `'+'`,
        `['settings', 'detail/42']`,
      ],
      [
        'notes-id(tab=a)',
        `in the legacy URL syntax, '(tab=a)' holds the values for the parameters of the route before it; in a path it is ordinary text. Use the route id in 'route', with the values in 'params' (load="route: notes-id; params.bind: { tab: 'a' }" in a template, { route: 'notes-id', params: { tab: 'a' } } in code).`,
        `'(tab=a)'`,
        `{ route: 'notes-id', params: { tab: 'a' } }`,
      ],
    ];

    for (const [fallbackName, getFallback] of rootFallbacks) {
      for (const [mode, options] of urlModes) {
        it(`AUR3413 and then AUR3401 for a path that is the route id of a route of the parent, and what the error says to write opens that route - ${mode} - ${fallbackName}`, async function () {
          const app = await startAtItems(getFallback, options, LogLevel.warn);
          const { au, host, router, warnings, items } = app;

          const message = await rejection(() => items.contextRouter.load('notes-id'));

          assert.deepStrictEqual(warnings, [notesIdIsARouteId]);
          assert.strictEqual(firstLine(message), notesIdIsNoPath);
          assertAtItems(app, options);

          // Each of the two, written in the place of the path, opens the route of the parent.
          for (const written of ['../notes', { route: 'notes-id' }]) {
            const page = CustomElement.for<ItemsPage>(host.querySelector('items-page')!).viewModel;
            assert.strictEqual(await page.contextRouter.load(written), true, `load(${JSON.stringify(written)})`);
            assert.html.textContent(host, 'workspace notes');
            assert.strictEqual(await router.load('workspace/items'), true);
          }
          assert.deepStrictEqual(warnings, [notesIdIsARouteId], 'nothing more is said');

          await au.stop(true);
        });

        for (const [path, warning, has, inItsPlace] of legacyPaths) {
          it(`AUR3414 and then AUR3401 for a path that is written in the legacy URL syntax - ${path} - ${mode} - ${fallbackName}`, async function () {
            const app = await startAtItems(getFallback, options, LogLevel.warn);
            const { au, warnings, items } = app;

            const message = await rejection(() => items.contextRouter.load(path));

            assert.deepStrictEqual(warnings, [`AUR3414: The path '${path}' matches no route path in '${itemsPath}': ${warning}`]);
            assert.strictEqual(
              firstLine(message),
              `${notFound(path, itemsPath)}'${path}' is written in the legacy URL syntax (it has ${has}). In its place, write ${inItsPlace}. The warning AUR3414, logged before this error, has the details.`,
            );
            assertAtItems(app, options);

            await au.stop(true);
          });
        }
      }

      // A link does not look its path up when it is bound, and the page has no route with that route id: the link
      // has the URL below the page, and nothing is said. Its click is the navigation above.
      it(`a load link whose path is the route id of a route of the parent says nothing when it is bound, and its click is that warning and that error - ${fallbackName}`, async function () {
        const app = await startAtItems(getFallback, {}, LogLevel.warn);
        const { au, host, router, log, warnings } = app;
        const selector = 'a[data-link="load-id"]';

        assertUrl(host.querySelector(selector)!.getAttribute('href'), '/workspace/items/notes-id', {}, 'the href');
        assert.deepStrictEqual([log.lines, warnings], [[], []], 'nothing is said when the link is bound');

        await clickAndWait(host, router, selector);

        assert.deepStrictEqual(warnings, [notesIdIsARouteId]);
        assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation of the click');
        assert.includes(log.lines[0], notesIdIsNoPath);
        assertAtItems(app, {});

        await au.stop(true);
      });

      // What the error says to write stands in the place of the string, and starts at the page as the string did.
      // For the first string that is an object with a path. The path has no '../', so it names no route of the page
      // either, and is the error that names the path with '../'. So is the array for the second string, a call with
      // several paths from the page. For the third string it is a route id, which is looked up from the page
      // upward: it opens the route of the parent, with its value in the query.
      it(`what AUR3401 says to write in the place of such a string starts at the page: a path is the error that names it with ../, and a route id opens the route of the parent - ${fallbackName}`, async function () {
        const app = await startAtItems(getFallback, {}, LogLevel.warn);
        const { au, host, location, warnings, items } = app;

        const message = await rejection(() => items.contextRouter.load({ path: 'settings', viewport: 'side' }));

        assert.strictEqual(
          firstLine(message),
          notFound('settings', itemsPath, 'side') + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
        );
        assertAtItems(app, {});

        assert.strictEqual(await items.contextRouter.load({ route: 'notes-id', params: { tab: 'a' } }), true);
        assert.html.textContent(host, 'workspace notes');
        assertUrl(location.path, '/workspace/notes?tab=a');
        assert.deepStrictEqual(warnings, [], 'no warning');

        await au.stop(true);
      });
    }
  });

  describe('where the rule does not apply', function () {
    it('an array in which another path selects the parent itself is resolved there once', async function () {
      const app = await start(() => null);
      const { au, host, router } = app;
      assert.strictEqual(await router.load('workspace/dashboard/summary'), true);
      assert.html.textContent(host, 'workspace dashboard summary');
      const summary = CustomElement.for<InstanceType<typeof app.Summary>>(host.querySelector('summary-page')!).viewModel;

      // '../' moves the shared context of the array to the dashboard. The name in front of it is resolved there too.
      assert.strictEqual(await summary.contextRouter.load(['list', '../chart']), true);

      assert.html.textContent(host, 'workspace dashboard list chart');

      await au.stop(true);
    });

    it('a page that has been left does not start to navigate', async function () {
      const { au, host, location, items } = await startAtItems();
      // The sibling page replaces the items page. The component that hosted it stays.
      assert.strictEqual(await items.contextRouter.load('../settings'), true);
      assert.html.textContent(host, 'workspace settings');

      // The call resolves, as it did before: the context of the page is no longer part of what is shown, so there
      // is nothing for the navigation to change. Resolved from the hosting component it would open the detail page.
      await items.contextRouter.load('detail/42');

      assert.html.textContent(host, 'workspace settings');
      assert.match(location.path, /\/workspace\/settings$/);

      await au.stop(true);
    });

    // What names a route by its id or by its component is no path. It is looked up among the routes of the page, and
    // then among those of each component above it, so it finds the sibling page. No fallback is asked for it.
    // `component` is another name for `route`.
    const routeObjects: [written: string, target: NavigationInstruction][] = [
      [`{ route: 'settings' }`, { route: 'settings' }],
      [`{ component: 'settings' }`, { component: 'settings' }],
    ];
    for (const [fallbackName, getFallback] of rootFallbacks) {
      for (const [written, target] of routeObjects) {
        it(`an object that names a route by its id finds the route of the parent, and navigates - ${written} - ${fallbackName}`, async function () {
          const { au, host, location, items } = await startAtItems(getFallback);

          assert.strictEqual(await items.contextRouter.load(target), true);

          assert.html.textContent(host, 'workspace settings');
          assert.match(location.path, /\/workspace\/settings$/);

          await au.stop(true);
        });
      }
    }

    // A route id can also be written with a run of './' and '../' before it, which says where its lookup starts.
    // That form is deprecated, and still read. Such a text is no path either, so nothing of it reaches the page as
    // one: the route id is looked up from the component that hosts the page upward, and the route opens, with a
    // fallback as without one. A development build says that the form is deprecated, and what to write in its
    // place: the route id alone, which opens the same route from the page. It says so once for a text for as long
    // as the router lives, and a call and a link with the same route id have the same text. So the call and the
    // link each have an application of their own here.
    const notesIdHasAPrefix = `AUR3418: The route id 'notes-id' is written with a prefix, as '../notes-id'. That form is deprecated. Use the route id alone (load="route: notes-id" in a template, { route: 'notes-id' } in code); the lookup continues to the routes of the parents on its own, and finds 'notes-id' in '${workspacePath}'.`;
    for (const [fallbackName, getFallback] of rootFallbacks) {
      it(`a route id of the parent that is written with ../ before it finds that route as well, from a call and from a link, and a development build warns that the form is deprecated - ${fallbackName}`, async function () {
        const assertAtNotes = ({ host, location }: { host: HTMLElement; location: MockBrowserHistoryLocation }, how: string): void => {
          assert.html.textContent(host, 'workspace notes', how);
          assertUrl(location.path, '/workspace/notes', {}, how);
        };

        // A call in the page.
        const first = await startAtItems(getFallback, {}, LogLevel.warn);

        assert.strictEqual(await first.items.contextRouter.load({ route: '../notes-id' }), true);
        assertAtNotes(first, `load({ route: '../notes-id' })`);
        assert.deepStrictEqual(first.warnings, [notesIdHasAPrefix]);

        // In code, the warning says to write the route id alone.
        assert.strictEqual(await first.router.load('workspace/items'), true);
        const page = CustomElement.for<ItemsPage>(first.host.querySelector('items-page')!).viewModel;
        assert.strictEqual(await page.contextRouter.load({ route: 'notes-id' }), true);
        assertAtNotes(first, `load({ route: 'notes-id' })`);
        assert.deepStrictEqual([first.log.lines, first.warnings], [[], [notesIdHasAPrefix]], 'no error, and nothing more is said');

        await first.au.stop(true);

        // A link in a page. It is looked up when it is bound: the warning is written then, and the link has the URL
        // of the route that its click opens. That is the URL of the link next to it, which has the route id alone,
        // as the warning says to write it in a template.
        const second = await start(getFallback, {}, LogLevel.warn);
        const { host, router } = second;
        const showOverview = async (): Promise<void> => {
          assert.strictEqual(await router.load('workspace/overview'), true);
          assert.html.textContent(host, 'workspace overview');
        };

        await showOverview();
        const href = host.querySelector('a[data-link="prefixed"]')!.getAttribute('href');
        assertUrl(href, '/workspace/notes', {}, 'the href of the link');
        assert.strictEqual(host.querySelector('a[data-link="alone"]')!.getAttribute('href'), href, 'the href of the link with the route id alone');
        assert.deepStrictEqual(second.warnings, [notesIdHasAPrefix]);

        await clickAndWait(host, router, 'a[data-link="prefixed"]');
        assertAtNotes(second, 'a click on the link');

        // The page is shown again, and its links are bound again.
        await showOverview();
        await clickAndWait(host, router, 'a[data-link="alone"]');
        assertAtNotes(second, 'a click on the link with the route id alone');
        assert.deepStrictEqual([second.log.lines, second.warnings], [[], [notesIdHasAPrefix]], 'no error, and nothing more is said');

        await second.au.stop(true);
      });
    }

    it('a page that configures its routes in the getRouteConfig hook keeps the error that names the spelling', async function () {
      const app = await start(() => null);
      const { au, host, router } = app;
      assert.strictEqual(await router.load('workspace/hooked'), true);
      assert.html.textContent(host, 'workspace hooked');
      const hooked = CustomElement.for<InstanceType<typeof app.Hooked>>(host.querySelector('hooked-page')!).viewModel;

      const message = await rejection(() => hooked.contextRouter.load('settings'));

      assert.strictEqual(
        firstLine(message),
        notFound('settings', `${workspacePath}/hooked-page`) + routeOfAncestor('settings', 'workspace-layout', 'hooked-page', '../settings'),
      );
      assert.html.textContent(host, 'workspace hooked');

      await au.stop(true);
    });

    it('a link in a component whose child routes are still being resolved means its own child route', async function () {
      const { au, host, router, location } = await start(() => null);
      assert.strictEqual(await router.load('workspace/archive'), true);
      assert.html.textContent(host, 'workspace archive');

      const link = host.querySelector<HTMLAnchorElement>('archive-layout a[data-link="href"]')!;
      assert.match(link.getAttribute('href')!, /\/workspace\/archive\/settings$/, 'the rendered href');

      await clickAndWait(host, router, 'archive-layout a[data-link="href"]');

      assert.html.textContent(host, 'workspace archive archive settings');
      assert.match(location.path, /\/workspace\/archive\/settings$/);

      await au.stop(true);
    });
  });

  describe('what a page without child routes leaves as it was', function () {
    for (const [fallbackName, getFallback] of rootFallbacks) {
      it(`a path from the parent and a path from the root navigate - ${fallbackName}`, async function () {
        const { au, host, items } = await startAtItems(getFallback);

        assert.strictEqual(await items.contextRouter.load('../detail/42'), true);
        assert.html.textContent(host, 'workspace detail 42');

        assert.strictEqual(await items.router.load('/workspace/items'), true);
        assert.html.textContent(host, 'workspace items');

        await au.stop(true);
      });

      it(`its own route: the empty path, . and ./ - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback);

        for (const path of ['', '.', './']) {
          assert.strictEqual(await items.contextRouter.load(path), true, `load('${path}')`);
          assertStillAtItems(host, location);
        }

        await au.stop(true);
      });

      // A string that is only a query names no route. It keeps the page that is shown and replaces the query of that
      // page, so there is nothing that the page would need a route for. An object that holds such a path, and nothing
      // else, is read like the string.
      for (const [mode, options] of urlModes) {
        it(`a string that is only a query keeps the page and replaces its query - ${mode} - ${fallbackName}`, async function () {
          const app = await startAtItems(getFallback, options);
          const { au, host, items } = app;

          assert.strictEqual(await items.contextRouter.load('?tab=a'), true, `IContextRouter.load('?tab=a')`);
          assertAtItems(app, options, '?tab=a');

          assert.strictEqual(await items.router.load('?tab=b', { context: items }), true, `IRouter.load('?tab=b') with the page as context`);
          assertAtItems(app, options, '?tab=b');

          assert.strictEqual(await items.contextRouter.load({ path: '?tab=c' }), true, `IContextRouter.load({ path: '?tab=c' })`);
          assertAtItems(app, options, '?tab=c');

          assert.strictEqual(CustomElement.for(host.querySelector('items-page')!).viewModel, items, 'the page is the one that was shown');

          await au.stop(true);
        });
      }

      // In history mode a string that is only a fragment keeps the page as well, and sets the fragment of its URL.
      // In hash mode the text behind a '#' is a path.
      it(`in history mode, a string that is only a fragment keeps the page and sets its fragment - ${fallbackName}`, async function () {
        const app = await startAtItems(getFallback);
        const { au, host, items } = app;

        assert.strictEqual(await items.contextRouter.load('#top'), true, `IContextRouter.load('#top')`);
        assertAtItems(app, {}, '#top');

        assert.strictEqual(await items.router.load('#end', { context: items }), true, `IRouter.load('#end') with the page as context`);
        assertAtItems(app, {}, '#end');

        assert.strictEqual(await items.contextRouter.load({ path: '#mid' }), true, `IContextRouter.load({ path: '#mid' })`);
        assertAtItems(app, {}, '#mid');

        assert.strictEqual(CustomElement.for(host.querySelector('items-page')!).viewModel, items, 'the page is the one that was shown');

        await au.stop(true);
      });
    }

    // A link to a query alone, or in history mode to a fragment alone, leads to the page that is shown: its href is
    // the URL of that page with the query or the fragment of the link, and its click keeps the page. A load link is
    // active while the page has what the link gives it. An href link does not say whether it is active.
    const linksThatKeepThePage: [kind: string, behind: string, modes: typeof urlModes][] = [
      ['query', '?tab=a', urlModes],
      ['fragment', '#top', urlModes.slice(0, 1)],
    ];
    for (const [kind, behind, modes] of linksThatKeepThePage) {
      for (const [mode, options] of modes) {
        for (const attr of ['load', 'href']) {
          it(`a ${attr} link to a ${kind} alone has the URL of the page with that ${kind}, and its click keeps the page - ${mode}`, async function () {
            const app = await startAtItems(() => null, { ...options, activeClass: 'active' });
            const { au, host, router, items } = app;
            const selector = `a[data-link="${attr}-${kind}"]`;
            const link = host.querySelector<HTMLAnchorElement>(selector)!;

            assertUrl(link.getAttribute('href'), `/workspace/items${behind}`, options, 'the href');
            assert.strictEqual(link.classList.contains('active'), false, `active while the page has no ${kind}`);

            await clickAndWait(host, router, selector);

            assertAtItems(app, options, behind);
            assert.strictEqual(CustomElement.for(host.querySelector('items-page')!).viewModel, items, 'the page is the one that was shown');
            assert.strictEqual(link.classList.contains('active'), attr === 'load', `active while the page has the ${kind} of the link`);

            await au.stop(true);
          });
        }
      }
    }

    // A component without child routes that renders a viewport can show a fallback there, so it is asked for one.
    for (const [fallbackName, getFallback] of rootFallbacks.slice(1)) {
      it(`a component without child routes that renders a viewport shows the fallback in it - ${fallbackName}`, async function () {
        const app = await start(getFallback);
        const { au, host, router } = app;
        assert.strictEqual(await router.load('workspace/board'), true);
        assert.html.textContent(host, 'workspace board');
        const board = CustomElement.for<InstanceType<typeof app.Board>>(host.querySelector('board-page')!).viewModel;

        assert.strictEqual(await board.contextRouter.load('settings'), true);

        assert.html.textContent(host, 'workspace board missing');

        await au.stop(true);
      });

      // A string that is only a query keeps all of the page, with what a fallback shows of it: the fallback is asked
      // again for the path that named no route, in the component that has the viewport for it.
      it(`a component without child routes that renders a viewport keeps the fallback in it when only the query changes - ${fallbackName}`, async function () {
        const app = await start(getFallback);
        const { au, host, router, location } = app;
        assert.strictEqual(await router.load('workspace/board'), true);
        const board = CustomElement.for<InstanceType<typeof app.Board>>(host.querySelector('board-page')!).viewModel;
        assert.strictEqual(await board.contextRouter.load('settings'), true);
        assert.html.textContent(host, 'workspace board missing');
        assertUrl(location.path, '/workspace/board/settings');

        assert.strictEqual(await board.contextRouter.load('?tab=a'), true);

        assert.html.textContent(host, 'workspace board missing');
        assertUrl(location.path, '/workspace/board/settings?tab=a');

        await au.stop(true);
      });
    }
  });

  // The smallest application that has every place in which a path is written: two pages and a layout are routes of
  // the root, and the layout has two pages of its own. None of the four pages has child routes.
  describe('an application of two pages, and a layout with two pages of its own', function () {
    function createExample(getFallback: (missing: Class<object>) => RootFallback) {
      @customElement({ name: 'home-page', template: 'home<a load="about"></a>' })
      class Home {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @customElement({ name: 'about-page', template: 'about' })
      class About { }
      @customElement({ name: 'missing-page', template: 'missing' })
      class Missing { }

      @customElement({ name: 'members-page', template: 'members' })
      class Members {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @customElement({ name: 'admins-page', template: 'admins' })
      class Admins { }
      @route({
        routes: [
          { path: 'members', component: Members },
          { path: 'admins', component: Admins },
        ],
      })
      @customElement({ name: 'users-layout', template: 'users <au-viewport></au-viewport>' })
      class Users {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }

      const fallback = getFallback(Missing);
      @route({
        routes: [
          { path: 'home', component: Home },
          { path: 'about', component: About },
          { path: 'users', component: Users },
          { id: 'missing', path: 'missing', component: Missing },
        ],
        ...(fallback === null ? {} : { fallback }),
      })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class App { }

      return App;
    }

    // Opens `path`, which shows `page`. A component of the page is asked through its own router, by its element name.
    async function startAt(path: string, page: string, getFallback: (missing: Class<object>) => RootFallback = () => null) {
      const app = await startApp(createExample(getFallback));
      assert.strictEqual(await app.router.load(path), true);
      assert.html.textContent(app.host, page);
      const routerOf = (name: string): IContextRouter =>
        CustomElement.for<{ contextRouter: IContextRouter }>(app.host.querySelector(name)!).viewModel.contextRouter;
      return { ...app, routerOf };
    }

    const homePath = 'app-root/home-page';
    const usersPath = 'app-root/users-layout';
    const membersPath = `${usersPath}/members-page`;

    for (const [fallbackName, getFallback] of rootFallbacks) {
      it(`about and ./about, written in the home page, are an error that names ../about - ${fallbackName}`, async function () {
        const { au, host, location, routerOf } = await startAt('home', 'home', getFallback);
        const home = routerOf('home-page');

        for (const path of ['about', './about']) {
          const message = await rejection(() => home.load(path));

          assert.strictEqual(
            firstLine(message),
            notFound('about', homePath) + routeOfAncestor('about', 'app-root', 'home-page', '../about'),
            `load('${path}')`,
          );
          assert.html.textContent(host, 'home', 'the failed navigation leaves the page as it was');
          assertUrl(location.path, '/home', {}, 'the failed navigation leaves the URL as it was');
        }

        assert.strictEqual(await home.load('../about'), true, 'the spelling that the message names navigates');
        assert.html.textContent(host, 'about');
        assertUrl(location.path, '/about');

        await au.stop(true);
      });

      it(`admins and ./admins, written in the members page, are an error that names ../admins - ${fallbackName}`, async function () {
        const { au, host, location, routerOf } = await startAt('users/members', 'users members', getFallback);
        const members = routerOf('members-page');

        for (const path of ['admins', './admins']) {
          const message = await rejection(() => members.load(path));

          assert.strictEqual(
            firstLine(message),
            notFound('admins', membersPath) + routeOfAncestor('admins', 'users-layout', 'members-page', '../admins'),
            `load('${path}')`,
          );
          assert.html.textContent(host, 'users members', 'the failed navigation leaves the page as it was');
          assertUrl(location.path, '/users/members', {}, 'the failed navigation leaves the URL as it was');
        }

        await au.stop(true);
      });
    }

    it('a link to about in the home page has a URL below the page, and its click is the error that names ../about', async function () {
      const { au, host, router, location, log } = await startAt('home', 'home');

      assertUrl(host.querySelector('home-page a')!.getAttribute('href'), '/home/about', {}, 'the href');

      await clickAndWait(host, router, 'home-page a');

      assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation of the click');
      assert.includes(log.lines[0], notFound('about', homePath) + routeOfAncestor('about', 'app-root', 'home-page', '../about'));
      assert.html.textContent(host, 'home', 'the failed navigation leaves the page as it was');
      assertUrl(location.path, '/home', {}, 'the failed navigation leaves the URL as it was');

      await au.stop(true);
    });

    it('../admins, written in the members page, opens the admins page', async function () {
      const { au, host, location, routerOf } = await startAt('users/members', 'users members');

      assert.strictEqual(await routerOf('members-page').load('../admins'), true);

      assert.html.textContent(host, 'users admins');
      assertUrl(location.path, '/users/admins');

      await au.stop(true);
    });

    it('admins, written in the users layout, opens the admins page', async function () {
      const { au, host, location, routerOf } = await startAt('users/members', 'users members');

      assert.strictEqual(await routerOf('users-layout').load('admins'), true);

      assert.html.textContent(host, 'users admins');
      assertUrl(location.path, '/users/admins');

      await au.stop(true);
    });

    it('about, written in the users layout, is an error that names ../about', async function () {
      const { au, host, location, routerOf } = await startAt('users/members', 'users members');
      const users = routerOf('users-layout');

      const message = await rejection(() => users.load('about'));

      assert.strictEqual(
        firstLine(message),
        notFound('about', usersPath) + routeOfAncestor('about', 'app-root', 'users-layout', '../about'),
      );
      assert.html.textContent(host, 'users members', 'the failed navigation leaves the page as it was');
      assertUrl(location.path, '/users/members', {}, 'the failed navigation leaves the URL as it was');

      assert.strictEqual(await users.load('../about'), true, 'the spelling that the message names navigates');
      assert.html.textContent(host, 'about');
      assertUrl(location.path, '/about');

      await au.stop(true);
    });

    // The layout has a viewport, so a fallback can be shown in it. Where the root configures one, the layout inherits
    // it, and it answers for a name that is no route of the layout. Only a page without child routes asks none.
    for (const [fallbackName, getFallback] of rootFallbacks.slice(1)) {
      it(`about, written in the users layout, is answered by the fallback that the layout inherits - ${fallbackName}`, async function () {
        const { au, host, location, routerOf } = await startAt('users/members', 'users members', getFallback);

        assert.strictEqual(await routerOf('users-layout').load('about'), true);

        assert.html.textContent(host, 'users missing');
        assertUrl(location.path, '/users/about');

        await au.stop(true);
      });
    }
  });
});
