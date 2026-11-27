import { Class, ILogEvent, ISink, LogLevel, resolve } from '@aurelia/kernel';
import { FallbackFunction, IContextRouter, INavigationOptions, IRouteConfig, IRouteContext, IRouter, IRouterOptions, NavigationInstruction, Params, route, RouterConfiguration, Routeable, RouteType } from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, ILocation } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from './_shared/configuration.js';

/**
 * A page that has no child routes and renders no viewport cannot show anything below itself. A path that starts with
 * a name and is issued in such a page (`load('settings')`, where `settings` is a sibling page) therefore cannot mean
 * a route of the page: it is resolved from the component that hosts the page, as `../settings` is.
 * Where that does not apply, a path that names no route of the page is an error that says how the route is reached,
 * and no `fallback` answers for it.
 */
describe('router/page-without-child-routes.spec.ts', function () {
  // What a developer reads in the console: the error lines, with what the console sink prints for each. That is the
  // formatted line, and after it the error, where an error was logged as it was raised.
  class ErrorLog implements ISink {
    public readonly lines: string[] = [];
    public handleEvent(event: ILogEvent): void {
      if (event.severity >= LogLevel.error) this.lines.push(event.getFormattedLogInfo(true).map(String).join(' '));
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
  // What the hint adds where the call has several instructions.
  const inACallOfItsOwn = (spelled: string) =>
    ` In a call with several instructions, a '../' or '/' at the start of one of them sets the routing context for all of them, so navigate to '${spelled}' in a call of its own.`;
  const firstLine = (message: string) => message.split('\n')[0];

  const workspacePath = 'app-root/workspace-layout';
  const itemsPath = `${workspacePath}/items-page`;
  const dashboardPath = `${workspacePath}/dashboard-layout`;
  const entriesPath = `${workspacePath}/entries-layout`;

  type RootFallback = Routeable | FallbackFunction | null;

  // Markup that a test adds to the template of a page: links with what a message says to write in a template.
  type Markup = { readonly items?: string; readonly summary?: string; readonly index?: string };

  // A root with a section, and a section with pages. The items page is the page that most tests navigate from: it has
  // no child routes and no viewport. The board page has no child routes either, but it renders a viewport.
  //
  //     app-root              '' and home | workspace | missing | about (route id about-id)
  //       workspace-layout    items | overview | board | hooked | settings | notes (route id notes-id) | detail/:id
  //                           | dashboard | archive | entries | shortcuts
  //         dashboard-layout  summary | list | chart (in the viewport side) | table (route id table-id)
  //         entries-layout    index | :key
  function createApp(getFallback: (notFound: Class<object>) => RootFallback, markup: Markup = {}) {
    @customElement({ name: 'home-page', template: 'home' })
    class Home { }
    @customElement({ name: 'about-page', template: 'about' })
    class About { }
    @customElement({ name: 'settings-page', template: 'settings' })
    class Settings { }
    @customElement({ name: 'notes-page', template: 'notes' })
    class Notes { }
    @customElement({ name: 'missing-page', template: 'missing' })
    class Missing { }
    // A page without child routes that is shown for a value of a parameter. Its two links name its own route, each
    // with a value.
    @customElement({
      name: 'detail-page',
      template: 'detail ${id}<a data-link="detail-42" load="detail/42"></a><a data-link="detail-43" load="detail/43"></a>',
    })
    class Detail {
      public id: string = '';
      public loading(params: Params): void { this.id = params.id!; }
    }

    // The links of the page, each by the load attribute and by href: to the path of a sibling page, to a name that
    // the component which hosts the page has no route for, to a query alone and to a fragment alone. One more link
    // names the page itself, and one has a path with a parameter, which takes its value from the page.
    const itemsLinks = '<a data-link="load" load="settings"></a><a data-link="href" href="settings"></a>'
      + '<a data-link="self" load="items"></a>'
      + '<a data-link="load-unknown" load="nowhere"></a><a data-link="href-unknown" href="nowhere"></a>'
      + '<a data-link="load-query" load="?tab=a"></a><a data-link="href-query" href="?tab=a"></a>'
      + '<a data-link="load-fragment" load="#top"></a><a data-link="href-fragment" href="#top"></a>'
      + '<a data-link="load-params" load="path: detail/:id; params.bind: { id: detailId }"></a>';
    @customElement({ name: 'items-page', template: `items${itemsLinks}${markup.items ?? ''}` })
    class Items {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      public readonly router: IRouter = resolve(IRouter);
      public readonly context: IRouteContext = resolve(IRouteContext);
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

    // A page without child routes whose one link names a path and, after it, a route by a route id that no route
    // has.
    @customElement({ name: 'shortcuts-page', template: 'shortcuts<a load.bind="target"></a>' })
    class Shortcuts {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      public readonly target: NavigationInstruction[] = ['settings', { route: 'nowhere' }];
    }

    @customElement({ name: 'summary-page', template: `summary${markup.summary ?? ''}` })
    class Summary {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
    }
    @customElement({ name: 'list-page', template: 'list' })
    class List { }
    @customElement({ name: 'chart-page', template: 'chart' })
    class Chart { }
    @customElement({ name: 'table-page', template: 'table' })
    class Table { }
    @route({
      routes: [
        { path: 'summary', component: Summary },
        { path: 'list', component: List },
        { path: 'chart', component: Chart, viewport: 'side' },
        { id: 'table-id', path: 'table', component: Table },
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
    @customElement({ name: 'index-page', template: `index${markup.index ?? ''}` })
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
        // A route with a route id of its own that is not its route path as well. The dashboard and the root have
        // one each, too.
        { id: 'notes-id', path: 'notes', component: Notes },
        { path: 'detail/:id', component: Detail },
        { path: 'dashboard', component: Dashboard },
        { path: 'archive', component: Archive },
        { path: 'entries', component: Entries },
        { path: 'shortcuts', component: Shortcuts },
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
        { id: 'about-id', path: 'about', component: About },
      ],
      ...(fallback === null ? {} : { fallback }),
    })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class App { }

    return { App, Items, Board, Hooked, Summary, Index, Shortcuts };
  }

  // The route ids of each component of that application, as an error lists them where it says which routes it
  // searched. A route without a route id of its own is listed by its first route path.
  const routeIds = {
    root: `'', 'workspace', 'missing', 'about-id'`,
    workspace: `'items', 'overview', 'board', 'hooked', 'settings', 'notes-id', 'detail/:id', 'dashboard', 'archive', 'entries', 'shortcuts'`,
    dashboard: `'summary', 'list', 'chart', 'table-id'`,
  };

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

  async function start(getFallback: (missing: Class<object>) => RootFallback, options: IRouterOptions = {}, logLevel: LogLevel = LogLevel.error, markup: Markup = {}) {
    const { App, Items, Board, Hooked, Summary, Index, Shortcuts } = createApp(getFallback, markup);
    return { ...await startApp(App, options, logLevel), Items, Board, Hooked, Summary, Index, Shortcuts };
  }

  async function startAtItems(getFallback: (missing: Class<object>) => RootFallback = () => null, options: IRouterOptions = {}, logLevel: LogLevel = LogLevel.error, markup: Markup = {}) {
    const app = await start(getFallback, options, logLevel, markup);
    assert.strictEqual(await app.router.load('workspace/items'), true);
    assert.html.textContent(app.host, 'workspace items');
    const items = CustomElement.for<InstanceType<typeof app.Items>>(app.host.querySelector('items-page')!).viewModel;
    return { ...app, items };
  }

  // The index page of the entries section: a page without child routes whose host has a parameter route.
  async function startAtIndex(getFallback: (missing: Class<object>) => RootFallback = () => null, options: IRouterOptions = {}, logLevel: LogLevel = LogLevel.error) {
    const app = await start(getFallback, options, logLevel);
    assert.strictEqual(await app.router.load('workspace/entries/index'), true);
    assert.html.textContent(app.host, 'workspace entries index');
    const index = CustomElement.for<InstanceType<typeof app.Index>>(app.host.querySelector('index-page')!).viewModel;
    return { ...app, index };
  }

  // The summary page of the dashboard: a page without child routes whose host has a second viewport, for the chart,
  // and is itself two components below the root.
  async function startAtSummary(getFallback: (missing: Class<object>) => RootFallback = () => null, options: IRouterOptions = {}, logLevel: LogLevel = LogLevel.error) {
    const app = await start(getFallback, options, logLevel);
    assert.strictEqual(await app.router.load('workspace/dashboard/summary'), true);
    assert.html.textContent(app.host, 'workspace dashboard summary');
    // A navigation may show the page with a new instance, so the page is looked up whenever it is asked.
    const summary = () => CustomElement.for<InstanceType<typeof app.Summary>>(app.host.querySelector('summary-page')!).viewModel;
    return { ...app, summary };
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

  // The pages that a test can add markup to, each with the path that shows it and the name of its element.
  const pages = {
    items: ['workspace/items', 'items-page'],
    summary: ['workspace/dashboard/summary', 'summary-page'],
    index: ['workspace/entries/index', 'index-page'],
  } as const;

  /**
   * Does what a message says to write, in the page that the message was about: each instruction of `inCode` is
   * loaded by the page's own router, and each attribute of `inATemplate` is written on a link of the page, which is
   * clicked. Every one of them has to show `shows`. `page` is the page to write in, which is opened again each time.
   */
  async function assertOpensFromThePage(
    page: keyof Markup,
    inCode: readonly (NavigationInstruction | NavigationInstruction[])[],
    inATemplate: readonly string[],
    shows: string,
    options: IRouterOptions = {},
  ): Promise<void> {
    const [path, element] = pages[page];
    const links = inATemplate.map((attribute, i) => `<a data-written="${i}" ${attribute}></a>`).join('');
    const { au, host, router } = await start(() => null, options, LogLevel.error, { [page]: links });
    const open = async (): Promise<IContextRouter> => {
      assert.strictEqual(await router.load(path), true, `opening ${path}`);
      return CustomElement.for<{ contextRouter: IContextRouter }>(host.querySelector(element)!).viewModel.contextRouter;
    };

    for (const instruction of inCode) {
      const contextRouter = await open();
      assert.strictEqual(await contextRouter.load(instruction), true, `load(${JSON.stringify(instruction)})`);
      assert.html.textContent(host, shows, `load(${JSON.stringify(instruction)})`);
    }
    for (let i = 0; i < inATemplate.length; ++i) {
      await open();
      await clickAndWait(host, router, `a[data-written="${i}"]`);
      assert.html.textContent(host, shows, `<a ${inATemplate[i]}>`);
    }

    await au.stop(true);
  }

  describe('a path that starts with a name is resolved from the component that hosts the page', function () {
    // The path 'settings' as an object that holds it, alone and in an array.
    const pathObjects: [written: string, target: NavigationInstruction | NavigationInstruction[]][] = [
      [`{ path: 'settings' }`, { path: 'settings' }],
      [`[{ path: 'settings' }]`, [{ path: 'settings' }]],
    ];
    // Where an object has the values for the parameters of its path, the path is the one with those values in it.
    // A parameter that gets a name is that name. An optional parameter that gets nothing leaves no segment, so the
    // name behind it is what the path starts with.
    const namedByValues: [written: string, target: NavigationInstruction][] = [
      [`{ path: ':id', params: { id: 'settings' } }`, { path: ':id', params: { id: 'settings' } }],
      [`{ path: ':group?/settings', params: {} }`, { path: ':group?/settings', params: {} }],
    ];

    for (const [fallbackName, getFallback] of rootFallbacks) {
      for (const [how, load] of fromThePage) {
        for (const path of ['settings', './settings']) {
          it(`${path} is the sibling page - ${how} - ${fallbackName}`, async function () {
            const { au, host, location, items } = await startAtItems(getFallback);

            assert.strictEqual(await load(items, path), true);

            assert.html.textContent(host, 'workspace settings');
            assert.match(location.path, /\/workspace\/settings$/);

            await au.stop(true);
          });
        }
      }

      it(`a sibling page with a parameter - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback);

        assert.strictEqual(await items.contextRouter.load('detail/42'), true);

        assert.html.textContent(host, 'workspace detail 42');
        assert.match(location.path, /\/workspace\/detail\/42$/);

        await au.stop(true);
      });

      it(`an array of one path is the sibling page - ${fallbackName}`, async function () {
        const { au, host, items } = await startAtItems(getFallback);

        assert.strictEqual(await items.contextRouter.load(['settings']), true);

        assert.html.textContent(host, 'workspace settings');

        await au.stop(true);
      });

      // An object that holds a path is read exactly like the string, alone and in an array. So it is the sibling page
      // as well.
      for (const [written, target] of pathObjects) {
        it(`an object that holds the path is the sibling page - ${written} - ${fallbackName}`, async function () {
          const { au, host, location, items } = await startAtItems(getFallback);

          assert.strictEqual(await items.contextRouter.load(target), true);

          assert.html.textContent(host, 'workspace settings');
          assert.match(location.path, /\/workspace\/settings$/);

          await au.stop(true);
        });
      }

      it(`an object that holds the path of a sibling page, with the values for its parameters - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback);

        assert.strictEqual(await items.contextRouter.load({ path: 'detail/:id', params: { id: '42' } }), true);

        assert.html.textContent(host, 'workspace detail 42');
        assert.match(location.path, /\/workspace\/detail\/42$/);

        await au.stop(true);
      });

      for (const [written, target] of namedByValues) {
        it(`an object whose path is a name once its parameters have their values is the sibling page - ${written} - ${fallbackName}`, async function () {
          const { au, host, location, items } = await startAtItems(getFallback);

          assert.strictEqual(await items.contextRouter.load(target), true);

          assert.html.textContent(host, 'workspace settings');
          assert.match(location.path, /\/workspace\/settings$/);

          await au.stop(true);
        });
      }

      it(`in hash mode - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback, { useUrlFragmentHash: true });

        assert.strictEqual(await items.contextRouter.load('settings'), true);

        assert.html.textContent(host, 'workspace settings');
        assert.match(location.hash, /^#\/workspace\/settings$/);

        await au.stop(true);
      });

      it(`an object that holds the path, in hash mode - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback, { useUrlFragmentHash: true });

        assert.strictEqual(await items.contextRouter.load({ path: 'settings' }), true);

        assert.html.textContent(host, 'workspace settings');
        assert.match(location.hash, /^#\/workspace\/settings$/);

        await au.stop(true);
      });

      // In hash mode the text behind a '#' is the path. So '#settings' is the path 'settings' there, and the sibling
      // page. In history mode it is a fragment, which keeps the page.
      it(`in hash mode, a string that starts with # is the path behind the # - ${fallbackName}`, async function () {
        for (const [how, load] of fromThePage) {
          const { au, host, location, items } = await startAtItems(getFallback, { useUrlFragmentHash: true });

          assert.strictEqual(await load(items, '#settings'), true, how);

          assert.html.textContent(host, 'workspace settings', how);
          assert.match(location.hash, /^#\/workspace\/settings$/, how);

          await au.stop(true);
        }
      });

      // That holds wherever the '#' stands in the string: what is in front of it is not read as a path.
      it(`in hash mode, the path of a string is what stands behind its first # - ${fallbackName}`, async function () {
        for (const path of ['./#settings', 'x#settings', '?a=b#settings']) {
          const { au, host, location, items } = await startAtItems(getFallback, { useUrlFragmentHash: true });

          assert.strictEqual(await items.contextRouter.load(path), true, path);

          assert.html.textContent(host, 'workspace settings', path);
          assert.match(location.hash, /^#\/workspace\/settings$/, path);

          await au.stop(true);
        }
      });

      it(`with useEagerLoading - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback, { useEagerLoading: true });

        assert.strictEqual(await items.contextRouter.load('settings'), true);

        assert.html.textContent(host, 'workspace settings');
        assert.match(location.path, /\/workspace\/settings$/);

        await au.stop(true);
      });

      for (const attr of ['load', 'href']) {
        it(`a ${attr} link renders the URL of the sibling page and navigates to it - ${fallbackName}`, async function () {
          const { au, host, router, location } = await startAtItems(getFallback);

          const link = host.querySelector<HTMLAnchorElement>(`a[data-link="${attr}"]`)!;
          assert.match(link.getAttribute('href')!, /\/workspace\/settings$/, 'the rendered href');

          await clickAndWait(host, router, `a[data-link="${attr}"]`);

          assert.html.textContent(host, 'workspace settings');
          assert.match(location.path, /\/workspace\/settings$/);

          await au.stop(true);
        });
      }

      // A link by a path that takes the value of its parameter from the page. While the page has no value for it,
      // the path cannot be written: the link has no href and says nothing, because the value can still come. With
      // the value the path is the one of a sibling page, and the link leads there like the two above.
      for (const [mode, options] of urlModes) {
        it(`a load link by a path with params has no href while its parameter has no value, and then the URL of the sibling page, which its click opens - ${mode} - ${fallbackName}`, async function () {
          const app = await startAtItems(getFallback, { ...options, activeClass: 'active' }, LogLevel.warn);
          const { au, host, router, location, log, warnings, items } = app;
          const selector = 'a[data-link="load-params"]';
          const link = host.querySelector<HTMLAnchorElement>(selector)!;

          assert.strictEqual(link.hasAttribute('href'), false, 'no href while the parameter has no value');
          await clickAndWait(host, router, selector);
          assertAtItems(app, options);

          items.detailId = '42';
          await tasksSettled();

          assertUrl(link.getAttribute('href'), '/workspace/detail/42', options, 'the href with the value');
          assert.strictEqual(link.classList.contains('active'), false, 'active');

          await clickAndWait(host, router, selector);

          assert.html.textContent(host, 'workspace detail 42');
          assertUrl(location.path, '/workspace/detail/42', options);
          assert.deepStrictEqual([log.lines, warnings], [[], []], 'nothing is said');

          await au.stop(true);
        });
      }

      // The component that hosts the page opens its entries by a parameter. That route matches any name, so it takes
      // the name of a page of an ancestor as well, and the name of a page that does not exist. Nothing fails.
      it(`a route of an ancestor is shown as an entry, when the hosting component has a parameter route - ${fallbackName}`, async function () {
        const { au, host, location, index } = await startAtIndex(getFallback);

        assert.strictEqual(await index.contextRouter.load('settings'), true);

        assert.html.textContent(host, 'workspace entries entry settings');
        assert.match(location.path, /\/workspace\/entries\/settings$/);

        await au.stop(true);
      });

      it(`a name that is no route anywhere is shown as an entry, when the hosting component has a parameter route - ${fallbackName}`, async function () {
        const { au, host, location, index } = await startAtIndex(getFallback);

        assert.strictEqual(await index.contextRouter.load('first'), true);

        assert.html.textContent(host, 'workspace entries entry first');
        assert.match(location.path, /\/workspace\/entries\/first$/);

        await au.stop(true);
      });
    }

    // Several paths of one call are resolved from the hosting component together, each for a viewport of it.
    for (const [mode, options] of urlModes) {
      it(`several paths at once are resolved from the hosting component, each for a viewport of it - ${mode}`, async function () {
        const { au, host, location, summary } = await startAtSummary(() => null, options);

        assert.strictEqual(await summary().contextRouter.load(['list', 'chart']), true);

        assert.html.textContent(host, 'workspace dashboard list chart');
        assertUrl(location.path, '/workspace/dashboard/list', options);

        await au.stop(true);
      });
    }

    // The workspace has one viewport, so the second of two paths has none to go to: the navigation fails there, and
    // not in the page.
    it('several paths at once need a viewport each in the hosting component', async function () {
      const { au, host, location, items } = await startAtItems();

      const message = await rejection(() => items.contextRouter.load(['settings', 'detail/42']));

      assert.strictEqual(firstLine(message), `AUR3174: Failed to resolve VR(viewport:'default',component:'detail-page') at:`);
      assertStillAtItems(host, location);

      await au.stop(true);
    });

    // What the hosting component does not have either is an unknown route of the hosting component. The path was
    // written in the page, so the message counts the path to a route of a component further up from the page.
    it('a route of the root is an unknown route of the hosting component, and the message names the path to it from the page', async function () {
      const { au, host, location, items } = await startAtItems();

      const message = await rejection(() => items.contextRouter.load('home'));

      assert.strictEqual(
        firstLine(message),
        notFound('home', workspacePath) + routeOfAncestor('home', 'app-root', 'items-page', '../../home'),
      );
      assertStillAtItems(host, location);

      assert.strictEqual(await items.contextRouter.load('../../home'), true, 'the path that the message names navigates, written in the page');
      assert.html.textContent(host, 'home');

      await au.stop(true);
    });

    it('a name that is no route anywhere is reported for the hosting component', async function () {
      const { au, host, location, items } = await startAtItems();

      const message = await rejection(() => items.contextRouter.load('nowhere'));

      assert.strictEqual(firstLine(message), notFound('nowhere', workspacePath) + addToRoutesList('nowhere', 'workspace-layout'));
      assertStillAtItems(host, location);

      await au.stop(true);
    });

    // In a call with several paths, a '../' at the start of one of them moves all of them. So the message says
    // that the path which it names needs a call of its own.
    for (const [mode, options] of urlModes) {
      it(`several paths at once, of which the hosting component has no route for the first: the path to it from the page, for a call of its own - ${mode}`, async function () {
        const app = await startAtItems(() => null, options);
        const { au, host, items } = app;

        const message = await rejection(() => items.contextRouter.load(['home', 'detail/42']));

        assert.strictEqual(
          firstLine(message),
          notFound('home', workspacePath) + routeOfAncestor('home', 'app-root', 'items-page', '../../home') + inACallOfItsOwn('../../home'),
        );
        assertAtItems(app, options);

        assert.strictEqual(await items.contextRouter.load('../../home'), true, 'the path that the message names navigates, in a call of its own');
        assert.html.textContent(host, 'home');

        await au.stop(true);
      });
    }

    // With a fallback the same two names fail no longer: the hosting component shows its fallback. For the name
    // that a component further up has a route for, a development build says so, with the path from the page.
    for (const [fallbackName, getFallback] of rootFallbacks.slice(1)) {
      for (const [name, what, said] of [
        ['home', 'a route of the root', [`AUR3410: 'home' matches no route path in '${workspacePath}', so the fallback is shown. It matches a route in the routes list of 'app-root'; from 'items-page' that route is '../../home'.`]],
        ['nowhere', 'a name that is no route anywhere', []],
      ] as [name: string, what: string, said: string[]][]) {
        it(`${what} is answered by the fallback of the hosting component - ${fallbackName}`, async function () {
          const { au, host, location, warnings, items } = await startAtItems(getFallback, {}, LogLevel.warn);

          assert.strictEqual(await items.contextRouter.load(name), true);

          assert.html.textContent(host, 'workspace missing');
          assert.match(location.path, new RegExp(`/workspace/${name}$`));
          assert.deepStrictEqual(warnings, said);

          await au.stop(true);
        });
      }
    }

    // The instructions of one call share one context. What stands behind such a path is therefore resolved in the
    // hosting component as well, and a route that is named by its id is looked up among the routes of that component.
    it('a route id behind the path is looked up among the routes of the hosting component', async function () {
      const { au, host, summary } = await startAtSummary();

      assert.strictEqual(await summary().contextRouter.load(['list', { route: 'chart' }]), true);

      assert.html.textContent(host, 'workspace dashboard list chart');

      await au.stop(true);
    });

    it(`'..' in the place of a route id behind the path names no route of the hosting component`, async function () {
      const { au, host, location, items } = await startAtItems();

      // What stands under 'component' is the id of a route and never a path, so its '..' selects nothing. The path
      // in front of it starts at the hosting component, and that is where the id is looked up.
      const message = await rejection(() => items.contextRouter.load(['settings', { component: '..', children: [{ component: 'home' }] }]));

      assert.includes(firstLine(message), `AUR3405: No route has the route id '..'. Searched: '${workspacePath}' (route ids: 'items', `);
      assertStillAtItems(host, location);

      await au.stop(true);
    });

    // Such a path replaces everything that the hosting component shows, as the same path does behind '../'. Where
    // that component has a second viewport, the page that this viewport shows goes as well.
    for (const path of ['list', '../list']) {
      it(`${path}, from a page next to a second viewport of the hosting component, replaces what both viewports show`, async function () {
        const { au, host, location, summary } = await startAtSummary();
        // The chart is put next to the page with paths from the parent, which name the hosting component themselves.
        assert.strictEqual(await summary().contextRouter.load(['../summary', '../chart']), true);
        assert.html.textContent(host, 'workspace dashboard summary chart');

        assert.strictEqual(await summary().contextRouter.load(path), true);

        assert.html.textContent(host, 'workspace dashboard list');
        assert.strictEqual(host.querySelector('chart-page'), null, 'the page of the second viewport');
        assertUrl(location.path, '/workspace/dashboard/list');

        await au.stop(true);
      });
    }

    // A generated path, the answer of isActive and the href of a link come from the same reading of a path as a
    // navigation does. So they speak about the sibling page too.
    for (const [mode, options] of urlModes) {
      // A generated path that starts at the application root.
      const rooted = (path: string) => `${options.useUrlFragmentHash === true ? '/#/' : ''}${path}`;

      it(`a path that is generated in the page leads to the sibling page - ${mode}`, async function () {
        const { au, items } = await startAtItems(() => null, options);

        const toSettings: NavigationInstruction[] = ['settings', './settings', { path: 'settings' }, '../settings'];
        for (const target of toSettings) {
          assert.strictEqual(await items.context.generateRootedPath(target), rooted('workspace/settings'), JSON.stringify(target));
        }
        const toDetail: NavigationInstruction[] = ['detail/42', { path: 'detail/:id', params: { id: '42' } }];
        for (const target of toDetail) {
          assert.strictEqual(await items.context.generateRootedPath(target), rooted('workspace/detail/42'), JSON.stringify(target));
        }

        // A path that is not rooted is relative to the component in which it is resolved. Here that is the hosting
        // component, with '../' and without it.
        assert.strictEqual(await items.contextRouter.generatePath('settings'), 'settings');
        assert.strictEqual(await items.contextRouter.generatePath('../settings'), 'settings');

        await au.stop(true);
      });

      // Whether a path is shown is asked where the path is resolved: the routes that it names in the hosting
      // component are compared with the pages which that component shows. The page that asks is one of them.
      it(`isActive in the page answers for the pages that the hosting component shows - ${mode}`, async function () {
        const { au, items } = await startAtItems(() => null, options);

        const shown: (NavigationInstruction | NavigationInstruction[])[] = ['items', './items', { path: 'items' }, ['items'], '../items'];
        for (const target of shown) {
          assert.strictEqual(items.contextRouter.isActive(target), true, `isActive(${JSON.stringify(target)})`);
        }
        const notShown: (NavigationInstruction | NavigationInstruction[])[] = ['settings', './settings', 'detail/42', 'nowhere', { path: 'settings' }, ['settings']];
        for (const target of notShown) {
          assert.strictEqual(items.contextRouter.isActive(target), false, `isActive(${JSON.stringify(target)})`);
        }
        assert.strictEqual(items.router.isActive('items', items), true, 'IRouter.isActive with the page as context, for the page itself');
        assert.strictEqual(items.router.isActive('settings', items), false, 'IRouter.isActive with the page as context, for the sibling page');

        await au.stop(true);
      });

      it(`isActive in the page answers for the page itself and for the page next to it - ${mode}`, async function () {
        const { au, host, summary } = await startAtSummary(() => null, options);

        assert.strictEqual(summary().contextRouter.isActive('summary'), true, 'the page itself');
        assert.strictEqual(summary().contextRouter.isActive('chart'), false, 'the chart, before it is shown');

        // Two paths in one call are both resolved in the hosting component, which has a viewport for each.
        assert.strictEqual(await summary().contextRouter.load(['summary', 'chart']), true);
        assert.html.textContent(host, 'workspace dashboard summary chart');

        const { contextRouter } = summary();
        assert.strictEqual(contextRouter.isActive('chart'), true, 'the chart next to the page');
        assert.strictEqual(contextRouter.isActive({ path: 'chart' }), true, 'the chart, as an object that holds the path');
        assert.strictEqual(contextRouter.isActive('summary'), true, 'the page itself, next to the chart');
        assert.strictEqual(contextRouter.isActive('list'), false, 'a page that is not shown');

        await au.stop(true);
      });

      it(`a link in the page to the page itself has the URL of the page and is active, and a link to the sibling page is not active - ${mode}`, async function () {
        const { au, host, items } = await startAtItems(() => null, { ...options, activeClass: 'active' });

        const self = host.querySelector<HTMLAnchorElement>('a[data-link="self"]')!;
        assertUrl(self.getAttribute('href'), '/workspace/items', options, 'the href of the link to the page itself');
        assert.strictEqual(self.classList.contains('active'), true, 'active, for the link to the page itself');
        assert.strictEqual(items.contextRouter.isActive('items'), true, 'isActive');

        const sibling = host.querySelector<HTMLAnchorElement>('a[data-link="load"]')!;
        assertUrl(sibling.getAttribute('href'), '/workspace/settings', options, 'the href of the link to the sibling page');
        assert.strictEqual(sibling.classList.contains('active'), false, 'active, for the link to the sibling page');

        await au.stop(true);
      });

      // The page is shown for a value of a parameter. A link in it that names its route with that value leads to the
      // page itself, and one with another value leads to another page of the hosting component.
      it(`in a page that is shown for a parameter, the link with that value is active and the link with another value is not - ${mode}`, async function () {
        const { au, host, router, location } = await start(() => null, { ...options, activeClass: 'active' });
        assert.strictEqual(await router.load('workspace/detail/42'), true);
        assert.html.textContent(host, 'workspace detail 42');
        const link = (id: string) => host.querySelector<HTMLAnchorElement>(`a[data-link="detail-${id}"]`)!;
        const active = () => ['42', '43'].map(id => link(id).classList.contains('active'));

        assertUrl(link('42').getAttribute('href'), '/workspace/detail/42', options, 'the href of the link with the value that is shown');
        assertUrl(link('43').getAttribute('href'), '/workspace/detail/43', options, 'the href of the link with another value');
        assert.deepStrictEqual(active(), [true, false], 'active, for 42 and for 43, while 42 is shown');

        await clickAndWait(host, router, 'a[data-link="detail-43"]');

        assert.html.textContent(host, 'workspace detail 43');
        assertUrl(location.path, '/workspace/detail/43', options);
        assert.deepStrictEqual(active(), [false, true], 'active, for 42 and for 43, while 43 is shown');

        await au.stop(true);
      });

      // When a navigation has ended, a link is brought up to date. It keeps what its path was resolved to when it
      // was bound: after a navigation that keeps the page it still leads to the sibling page.
      for (const attr of ['load', 'href']) {
        it(`a ${attr} link keeps the URL of the sibling page after navigations that keep the page, and navigates to that page - ${mode}`, async function () {
          const { au, host, router, location, log, items } = await startAtItems(() => null, { ...options, activeClass: 'active' });
          const selector = `a[data-link="${attr}"]`;
          const link = host.querySelector<HTMLAnchorElement>(selector)!;
          const assertAsBound = (when: string): void => {
            assert.strictEqual(host.querySelector(selector), link, `the link is the one that was bound - ${when}`);
            assertUrl(link.getAttribute('href'), '/workspace/settings', options, `the href - ${when}`);
            assert.strictEqual(link.classList.contains('active'), false, `active - ${when}`);
          };

          assertAsBound('when the page is shown');

          assert.strictEqual(await items.contextRouter.load('?tab=a'), true);
          assertAsBound('after a navigation that changes the query');
          assert.strictEqual(await items.contextRouter.load('?tab=b'), true);
          assertAsBound('after a second one');
          assert.deepStrictEqual(log.lines, [], 'nothing is said');

          await clickAndWait(host, router, selector);

          assert.html.textContent(host, 'workspace settings');
          assertUrl(location.path, '/workspace/settings', options);

          await au.stop(true);
        });
      }
    }

    // The path of a link is not looked up when the link is bound. So a link to a name that the hosting component has
    // no route for has the URL that its path stands for in that component, and nothing is wrong with it until it is
    // followed. Bringing it up to date after a navigation changes nothing, and says nothing.
    for (const attr of ['load', 'href']) {
      it(`a ${attr} link to a name that the hosting component has no route for has a URL below that component, and only its click is an error, also after later navigations`, async function () {
        const { au, host, router, location, log, items } = await startAtItems(() => null, { activeClass: 'active' });
        const selector = `a[data-link="${attr}-unknown"]`;
        const link = host.querySelector<HTMLAnchorElement>(selector)!;
        const assertAsBound = (when: string): void => {
          assert.strictEqual(host.querySelector(selector), link, `the link is the one that was bound - ${when}`);
          assertUrl(link.getAttribute('href'), '/workspace/nowhere', {}, `the href - ${when}`);
          assert.strictEqual(link.classList.contains('active'), false, `active - ${when}`);
        };

        assertAsBound('when the page is shown');
        assert.deepStrictEqual(log.lines, [], 'nothing is said when the link is bound');

        await clickAndWait(host, router, selector);

        assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation of the click');
        assert.includes(log.lines[0], notFound('nowhere', workspacePath) + addToRoutesList('nowhere', 'workspace-layout'));
        assertStillAtItems(host, location);
        assertAsBound('after the click');

        // Two navigations that keep the page, and the link with it.
        assert.strictEqual(await items.contextRouter.load('?tab=a'), true);
        assert.strictEqual(await items.contextRouter.load('?tab=b'), true);

        assertAsBound('after two more navigations');
        assert.strictEqual(log.lines.length, 1, 'nothing more is said');

        await au.stop(true);
      });

      for (const [fallbackName, getFallback] of rootFallbacks.slice(1)) {
        it(`the click of a ${attr} link to a name that the hosting component has no route for is answered by the fallback of that component - ${fallbackName}`, async function () {
          const { au, host, router, location, log } = await startAtItems(getFallback);

          await clickAndWait(host, router, `a[data-link="${attr}-unknown"]`);

          assert.html.textContent(host, 'workspace missing');
          assertUrl(location.path, '/workspace/nowhere');
          assert.deepStrictEqual(log.lines, [], 'nothing is said');

          await au.stop(true);
        });
      }
    }

    // What a link names by the id of a route is looked up when the link is bound. Behind a path that starts in the
    // page it is looked up among the routes of the hosting component, and nowhere else. An id that no route has
    // there is said once, and the link has no href. The link looks again after each navigation, and stays quiet.
    it('a link with a route id behind its path that no route of the hosting component has is logged once and has no href, also after later navigations', async function () {
      const app = await start(() => null);
      const { au, host, router, log } = app;
      assert.strictEqual(await router.load('workspace/shortcuts'), true);
      assert.html.textContent(host, 'workspace shortcuts');
      const shortcuts = CustomElement.for<InstanceType<typeof app.Shortcuts>>(host.querySelector('shortcuts-page')!).viewModel;
      const link = host.querySelector<HTMLAnchorElement>('shortcuts-page a')!;

      assert.strictEqual(log.lines.length, 1, 'the link says once what is wrong with it');
      assert.includes(log.lines[0], `AUR3405: No route has the route id 'nowhere'. Searched: '${workspacePath}' (route ids: 'items', `);
      assert.strictEqual(link.hasAttribute('href'), false, 'the link has no href');

      // Two navigations that keep the page, and the link with it.
      assert.strictEqual(await shortcuts.contextRouter.load('?tab=a'), true);
      assert.strictEqual(await shortcuts.contextRouter.load('?tab=b'), true);

      assert.strictEqual(host.querySelector('shortcuts-page a'), link, 'the link is the one that was bound');
      assert.strictEqual(link.hasAttribute('href'), false, 'the link has no href after two more navigations');
      assert.strictEqual(log.lines.length, 1, 'nothing more is said');

      await au.stop(true);
    });
  });

  // A message that says what to write is for whoever wrote the path. Such a path was written in the page and read
  // in the component that hosts it. So a message names that component as the routing context in which the path
  // matches no route, and counts every path that it gives from the page: the level between the page and the hosting
  // component is in it as one '../'. Written in the page, each of them opens what the message says.
  describe('what a message says to write for a path of the page is counted from the page', function () {
    const summaryShown = 'workspace dashboard summary';

    // A path that is the route id of a route, and no route path: of a route of the hosting component, of the parent
    // of that component, and of the root. `path` is the path to the route from the summary page.
    const routeIdPaths: [whose: string, id: string, where: string, routePath: string, path: string, shows: string][] = [
      ['the hosting component', 'table-id', dashboardPath, 'table', '../table', 'workspace dashboard table'],
      ['the parent of the hosting component', 'notes-id', workspacePath, 'notes', '../../notes', 'workspace notes'],
      ['the root', 'about-id', 'app-root', 'about', '../../../about', 'about'],
    ];
    const isARouteId = (id: string, at: string, where: string, routePath: string, path: string) =>
      `AUR3413: The path '${id}' matches no route path in '${at}': it is the route id of a route in '${where}', and that route has the route path '${routePath}'. Write the path to that route (load="${path}" in a template, '${path}' in code). Or use the route id in 'route' (load="route: ${id}" in a template, { route: '${id}' } in code).`;
    const isNoPath = (id: string, at: string, where: string, path: string) =>
      `${notFound(id, at)}'${id}' is the route id of a route in '${where}'. In its place, write '${path}' or { route: '${id}' }. The warning AUR3413, logged before this error, has the details.`;

    // A string for each of the three shapes of the legacy URL syntax, with the page that it is written in: the string,
    // the routing context in which it is read, what the warning says of it after the path and the routing context,
    // what the error says that the string has, what the error says to write, and the page that shows a fallback.
    const legacyPaths: [path: string, page: 'items' | 'summary', at: string, warning: string, has: string, inItsPlace: string, fallbackShown: string][] = [
      [
        'chart@side',
        'summary',
        dashboardPath,
        `in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route that 'chart' opens (viewport: 'side'), and write the path without '@side'; a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ path: '../chart', viewport: 'side' }" in a template, { path: '../chart', viewport: 'side' } in code). A URL carries a viewport that is chosen for one navigation only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`,
        `'@side'`,
        `{ path: '../chart', viewport: 'side' }`,
        'workspace dashboard missing',
      ],
      [
        'list+chart',
        'summary',
        dashboardPath,
        `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'list' and 'chart'); in a path it is ordinary text. Write the routes as an array (load.bind="['../list', 'chart']" in a template, ['../list', 'chart'] in code). A URL carries the routes of sibling viewports only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`,
        `'+'`,
        `['../list', 'chart']`,
        'workspace dashboard missing',
      ],
      [
        'notes-id(tab=a)',
        'items',
        workspacePath,
        `in the legacy URL syntax, '(tab=a)' holds the values for the parameters of the route before it; in a path it is ordinary text. Use the route id in 'route', with the values in 'params' (load="route: notes-id; params.bind: { tab: 'a' }" in a template, { route: 'notes-id', params: { tab: 'a' } } in code).`,
        `'(tab=a)'`,
        `{ route: 'notes-id', params: { tab: 'a' } }`,
        'workspace missing',
      ],
    ];

    for (const [mode, options] of urlModes) {
      for (const [fallbackName, getFallback] of rootFallbacks) {
        const hasFallback = fallbackName !== 'no fallback';

        // The warning is written with a fallback as without one. Without one the navigation fails in the hosting
        // component, and the error says in short what the warning says. With one that component shows its fallback,
        // and the warning is all that tells what the path is.
        for (const [whose, id, where, routePath, path] of routeIdPaths) {
          it(`AUR3413 for a path that is the route id of a route of ${whose}: the path to that route starts at the page - ${mode} - ${fallbackName}`, async function () {
            const { au, host, warnings, summary } = await startAtSummary(getFallback, options, LogLevel.warn);

            if (hasFallback) {
              assert.strictEqual(await summary().contextRouter.load(id), true);
              assert.html.textContent(host, 'workspace dashboard missing', 'the hosting component shows its fallback');
            } else {
              assert.strictEqual(firstLine(await rejection(() => summary().contextRouter.load(id))), isNoPath(id, dashboardPath, where, path));
              assert.html.textContent(host, summaryShown, 'the failed navigation leaves the page as it was');
            }
            assert.deepStrictEqual(warnings, [isARouteId(id, dashboardPath, where, routePath, path)]);

            await au.stop(true);
          });
        }

        for (const [path, page, at, warning, has, inItsPlace, fallbackShown] of legacyPaths) {
          it(`AUR3414 for a path that is written in the legacy URL syntax: what it says to write starts at the page - ${path} - ${mode} - ${fallbackName}`, async function () {
            const app = await start(getFallback, options, LogLevel.warn);
            const { au, host, router, warnings } = app;
            const [pagePath, element] = pages[page];
            assert.strictEqual(await router.load(pagePath), true);
            const shown = host.textContent;
            const { contextRouter } = CustomElement.for<{ contextRouter: IContextRouter }>(host.querySelector(element)!).viewModel;

            if (hasFallback) {
              assert.strictEqual(await contextRouter.load(path), true);
              assert.html.textContent(host, fallbackShown, 'the hosting component shows its fallback');
            } else {
              assert.strictEqual(
                firstLine(await rejection(() => contextRouter.load(path))),
                `${notFound(path, at)}'${path}' is written in the legacy URL syntax (it has ${has}). In its place, write ${inItsPlace}. The warning AUR3414, logged before this error, has the details.`,
              );
              assert.strictEqual(host.textContent, shown, 'the failed navigation leaves the page as it was');
            }
            assert.deepStrictEqual(warnings, [`AUR3414: The path '${path}' matches no route path in '${at}': ${warning}`]);

            await au.stop(true);
          });
        }
      }

      for (const [whose, id, , , path, shows] of routeIdPaths) {
        it(`what AUR3413 says to write for the route id of a route of ${whose} opens that route, written in the page - ${mode}`, async function () {
          await assertOpensFromThePage('summary', [path, { route: id }], [`load="${path}"`, `load="route: ${id}"`], shows, options);
        });
      }

      // The route of the chart has the viewport configured, so its path without the name of the viewport leads into
      // that viewport, and so does the object that names the viewport. Either is one navigation of the hosting
      // component, which shows nothing else afterwards.
      it(`what AUR3414 says to write for a path with the name of a viewport opens the route in that viewport, written in the page - ${mode}`, async function () {
        await assertOpensFromThePage(
          'summary',
          ['chart', { path: '../chart', viewport: 'side' }],
          ['load="chart"', `load.bind="{ path: '../chart', viewport: 'side' }"`],
          'workspace dashboard chart',
          options,
        );
      });

      it(`what AUR3414 says to write for the routes of sibling viewports opens both, written in the page - ${mode}`, async function () {
        await assertOpensFromThePage('summary', [['../list', 'chart']], [`load.bind="['../list', 'chart']"`], 'workspace dashboard list chart', options);
      });

      it(`what AUR3414 says to write for a route id with values opens the route with them, written in the page - ${mode}`, async function () {
        await assertOpensFromThePage(
          'items',
          [{ route: 'notes-id', params: { tab: 'a' } }],
          [`load="route: notes-id; params.bind: { tab: 'a' }"`],
          'workspace notes',
          options,
        );
      });
    }

    // A link is resolved from the hosting component as well, so it is told what its path is when it is bound, once,
    // and again by the navigation of a click.
    for (const [fallbackName, getFallback] of rootFallbacks) {
      it(`AUR3413 is written when a link in the page gets a path that is the route id of a route of the hosting component, and again for its click - ${fallbackName}`, async function () {
        const app = await startAtItems(getFallback, {}, LogLevel.warn, { items: '<a data-link="load-id" load="notes-id"></a>' });
        const { au, host, router, location, log, warnings } = app;
        const selector = 'a[data-link="load-id"]';
        const said = isARouteId('notes-id', workspacePath, workspacePath, 'notes', '../notes');

        assertUrl(host.querySelector(selector)!.getAttribute('href'), '/workspace/notes-id', {}, 'the href');
        assert.deepStrictEqual([log.lines, warnings], [[], [said]], 'when the link is bound');

        await clickAndWait(host, router, selector);

        assert.deepStrictEqual(warnings, [said, said], 'after the click');
        if (fallbackName === 'no fallback') {
          assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation of the click');
          assert.includes(log.lines[0], isNoPath('notes-id', workspacePath, workspacePath, '../notes'));
          assertAtItems(app, {});
        } else {
          assert.deepStrictEqual(log.lines, [], 'no error');
          assert.html.textContent(host, 'workspace missing', 'the hosting component shows its fallback');
          assertUrl(location.path, '/workspace/notes-id');
        }

        await au.stop(true);
      });
    }

    it('what AUR3413 says to write for a link in the page opens the route, written in the page', async function () {
      await assertOpensFromThePage('items', ['../notes', { route: 'notes-id' }], ['load="../notes"', 'load="route: notes-id"'], 'workspace notes');
    });

    // The path that AUR3409 gives to the route of the component further up is counted from the page, and so is the
    // path that keeps the parameter route: both have the level between the page and the hosting component.
    it('AUR3409, where the parameter route of the hosting component takes the name: both paths that it gives start at the page', async function () {
      const { au, host, warnings, index } = await startAtIndex(() => null, {}, LogLevel.warn);

      assert.strictEqual(await index.contextRouter.load('settings'), true);

      assert.html.textContent(host, 'workspace entries entry settings');
      assert.deepStrictEqual(warnings, [
        `AUR3409: 'settings' opens the route with the route path ':key' in '${entriesPath}': that route takes it as the value of its parameter. 'settings' also matches a route in the routes list of 'workspace-layout'; from 'index-page' that route is '../../settings'. To keep opening the route with the route path ':key' without this warning, write the path with the value in 'params' (load="path: ../:key; params.bind: { key: 'settings' }" in a template, { path: '../:key', params: { key: 'settings' } } in code).`,
      ]);

      await au.stop(true);
    });

    it('AUR3409 is not written for a name that no component further up has a route for', async function () {
      const { au, host, warnings, index } = await startAtIndex(() => null, {}, LogLevel.warn);

      assert.strictEqual(await index.contextRouter.load('first'), true);

      assert.html.textContent(host, 'workspace entries entry first');
      assert.deepStrictEqual(warnings, []);

      await au.stop(true);
    });

    it('what AUR3409 says to write opens the route of the component further up, or keeps the parameter route, written in the page', async function () {
      await assertOpensFromThePage('index', ['../../settings'], ['load="../../settings"'], 'workspace settings');

      // The path with the value in params says that the parameter route is meant, so nothing is written for it.
      const links = `<a data-written="0" load="path: ../:key; params.bind: { key: 'settings' }"></a>`;
      const { au, host, router, warnings } = await start(() => null, {}, LogLevel.warn, { index: links });
      const open = async () => {
        assert.strictEqual(await router.load('workspace/entries/index'), true);
        return CustomElement.for<{ contextRouter: IContextRouter }>(host.querySelector('index-page')!).viewModel.contextRouter;
      };

      assert.strictEqual(await (await open()).load({ path: '../:key', params: { key: 'settings' } }), true);
      assert.html.textContent(host, 'workspace entries entry settings');

      await open();
      await clickAndWait(host, router, 'a[data-written="0"]');
      assert.html.textContent(host, 'workspace entries entry settings');
      assert.deepStrictEqual(warnings, [], 'no warning');

      await au.stop(true);
    });

    it('what AUR3410 says to write opens the route of the component further up, written in the page', async function () {
      await assertOpensFromThePage('items', ['../../home'], ['load="../../home"'], 'home');
    });

    // A path of which its dot segments leave a name is resolved from the hosting component like any other. Where
    // it goes above its start there, the error names that component as the routing context that the path starts at.
    it('AUR3408 names the hosting component for a path of the page that goes above its own start', async function () {
      const { au, host, location, items } = await startAtItems();

      const message = await rejection(() => items.contextRouter.load('settings/../../home'));

      assert.strictEqual(
        firstLine(message),
        `AUR3408: The path 'settings/../../home', which starts at '${workspacePath}', goes above its own start: inside a path, '..' only removes the segment before it. To start at the parent route, begin the path with '../'; to start at the application root, begin it with '/'.`,
      );
      assertStillAtItems(host, location);

      assert.strictEqual(await items.contextRouter.load('/home'), true);
      assert.html.textContent(host, 'home');

      await au.stop(true);
    });

    // A route id after a path that starts in the page is looked up among the routes of the hosting component, so the
    // error for it has searched that component, and what it says to write is written into the same call.
    it('AUR3405 for a route id after a path of the page has searched the hosting component, and what it says to write opens both routes', async function () {
      const { au, host, summary } = await startAtSummary();

      const message = await rejection(() => summary().contextRouter.load(['list', { route: 'table' }]));

      assert.strictEqual(
        firstLine(message),
        `AUR3405: No route has the route id 'table'. Searched: '${dashboardPath}' (route ids: ${routeIds.dashboard}). The instructions of one call share one routing context, the one in which the first of them is found. 'table' is a route path of the route with the route id 'table-id' in '${dashboardPath}', not a route id. Use a path in place of this instruction ('table' in code). Or use the route id of that route ({ route: 'table-id' } in code).`,
      );
      assert.html.textContent(host, summaryShown, 'the failed navigation leaves the page as it was');
      await au.stop(true);

      await assertOpensFromThePage('summary', [['list', 'table'], ['list', { route: 'table-id' }]], [], 'workspace dashboard list table');
    });

    // A route id is never moved: it is looked up among the routes of the page, and then among those of each
    // component above it. So the error for a route id that no route has is the one of any other component: it has
    // searched the page first, and the path that it gives starts at the page.
    it('AUR3405 for a route id written in the page has searched the page first, and what it says to write opens the route', async function () {
      const { au, host, summary } = await startAtSummary();

      const message = await rejection(() => summary().contextRouter.load({ route: 'table' }));

      assert.strictEqual(
        firstLine(message),
        `AUR3405: No route has the route id 'table'. Searched, nearest first: '${dashboardPath}/summary-page' (no routes), '${dashboardPath}' (route ids: ${routeIds.dashboard}), '${workspacePath}' (route ids: ${routeIds.workspace}), 'app-root' (route ids: ${routeIds.root}). 'table' is a route path of the route with the route id 'table-id' in '${dashboardPath}', not a route id. Use a path (load="../table" in a template, '../table' in code). Or use the route id of that route in 'route' (load="route: table-id" in a template, { route: 'table-id' } in code).`,
      );
      assert.html.textContent(host, summaryShown, 'the failed navigation leaves the page as it was');
      await au.stop(true);

      await assertOpensFromThePage('summary', ['../table', { route: 'table-id' }], ['load="../table"', 'load="route: table-id"'], 'workspace dashboard table');
    });

    // The same holds for a text that has a run of '../' before a name, in the place of a route id. The run is
    // counted from the page, where the lookup of a route id starts. So the error says what the name is from there:
    // the start of a route path where the run leads, or the route id of a route that the run leads past. And for a
    // route id that only another part of the application has, the error says how such a route is reached. Each
    // text is the one of any other component.
    it('AUR3405 for a text with ../ before a name, and for a route id that only another part of the application has, has searched the page first as well, and what it says to write opens the route', async function () {
      const { au, host, location, items } = await startAtItems();
      const searched = `Searched, nearest first: '${itemsPath}' (no routes), '${workspacePath}' (route ids: ${routeIds.workspace}), 'app-root' (route ids: ${routeIds.root}).`;

      const cases: [target: NavigationInstruction, said: string][] = [
        // The run leads to the workspace, which has a route whose route path starts with the name.
        [
          { route: '../detail', params: { id: '42' } },
          `AUR3405: No route has the route id '../detail'. ${searched} '../detail' looks like a path, and 'route' takes a route id or a component. 'detail' is the start of the route path 'detail/:id' of a route in '${workspacePath}'. Use a path with the values in 'params' (load="path: ../detail/:id; params.bind: { id: '42' }" in a template, { path: '../detail/:id', params: { id: '42' } } in code).`,
        ],
        // The run leads to the root. The workspace, which it leads past, has the route with that route id.
        [
          { route: '../../notes-id' },
          `AUR3405: No route has the route id '../../notes-id'. ${searched} '../../notes-id' looks like a path, and 'route' takes a route id or a component. The route with the route id 'notes-id' is in '${workspacePath}', and the prefix leads above it. Use the route id alone (load="route: notes-id" in a template, { route: 'notes-id' } in code).`,
        ],
        // A route of the dashboard, which is not on the way from the page to the root.
        [
          { route: 'table-id' },
          `AUR3405: No route has the route id 'table-id'. ${searched} A route elsewhere in the application is reached by a path, or through the route above it (load.bind="{ route: ..., children: [{ route: 'table-id' }] }" in a template, { route: ..., children: [{ route: 'table-id' }] } in code).`,
        ],
      ];
      for (const [target, said] of cases) {
        assert.strictEqual(firstLine(await rejection(() => items.contextRouter.load(target))), said, JSON.stringify(target));
        assertStillAtItems(host, location);
      }
      await au.stop(true);

      await assertOpensFromThePage(
        'items',
        [{ path: '../detail/:id', params: { id: '42' } }],
        [`load="path: ../detail/:id; params.bind: { id: '42' }"`],
        'workspace detail 42',
      );
      await assertOpensFromThePage('items', [{ route: 'notes-id' }], ['load="route: notes-id"'], 'workspace notes');
      // The route above the route of the table is the route of the dashboard.
      await assertOpensFromThePage(
        'items',
        [{ route: 'dashboard', children: [{ route: 'table-id' }] }, '../dashboard/table'],
        [`load.bind="{ route: 'dashboard', children: [{ route: 'table-id' }] }"`, 'load="../dashboard/table"'],
        'workspace dashboard table',
      );
    });

    describe('in a shelf with a front page, a list and a book', function () {
      // A shelf whose front page has the empty route path, and whose list has a route id of its own. The root has a
      // catalogue, which has the route id that is the route path of the list of the shelf.
      //
      //     app-root        catalogue (route id list) | shelf
      //       shelf-layout  '' (route id front-id) | list (route id own-list) | book
      function createShelf(bookMarkup: string = '') {
        @customElement({ name: 'catalogue-page', template: 'catalogue' })
        class Catalogue { }
        @customElement({ name: 'front-page', template: 'front' })
        class Front { }
        @customElement({ name: 'list-page', template: 'list' })
        class List { }
        // A page without child routes.
        @customElement({ name: 'book-page', template: `book${bookMarkup}` })
        class Book {
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
        }
        @route({
          routes: [
            { id: 'front-id', path: '', component: Front },
            { id: 'own-list', path: 'list', component: List },
            { path: 'book', component: Book },
          ],
        })
        @customElement({ name: 'shelf-layout', template: 'shelf <au-viewport></au-viewport>' })
        class Shelf {
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
        }
        @route({
          routes: [
            { id: 'list', path: 'catalogue', component: Catalogue },
            { path: 'shelf', component: Shelf },
          ],
        })
        @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
        class App { }

        return App;
      }

      const shelfPath = 'app-root/shelf-layout';

      /** Opens the shelf at its book, and gives the own router of a component that is shown, by its element name. */
      async function startAtBook(bookMarkup: string = '') {
        const app = await startApp(createShelf(bookMarkup), {}, LogLevel.warn);
        const routerOf = (name: string): IContextRouter =>
          CustomElement.for<{ contextRouter: IContextRouter }>(app.host.querySelector(name)!).viewModel.contextRouter;
        const openBook = async (): Promise<IContextRouter> => {
          assert.strictEqual(await app.router.load('shelf/book'), true);
          assert.html.textContent(app.host, 'shelf book');
          return routerOf('book-page');
        };
        return { ...app, routerOf, openBook };
      }

      // A route with the empty route path is the own route of its component. From the page that is the path '../':
      // without the level between the page and the hosting component it would be './', which is the page itself.
      it('AUR3413 for the route id of the route of the hosting component that has the empty route path: the path to it from the page is ../', async function () {
        const links = '<a data-written="0" load="../"></a><a data-written="1" load="route: front-id"></a>';
        const { au, host, router, warnings, openBook } = await startAtBook(links);
        const book = await openBook();
        warnings.length = 0;

        const message = await rejection(() => book.load('front-id'));

        assert.deepStrictEqual(warnings, [isARouteId('front-id', shelfPath, shelfPath, '', '../')]);
        assert.strictEqual(firstLine(message), isNoPath('front-id', shelfPath, shelfPath, '../'));
        assert.html.textContent(host, 'shelf book', 'the failed navigation leaves the page as it was');

        // Each of them, written in the page, opens the front page of the shelf.
        for (const written of ['../', { route: 'front-id' }]) {
          assert.strictEqual(await (await openBook()).load(written), true, `load(${JSON.stringify(written)})`);
          assert.html.textContent(host, 'shelf front', `load(${JSON.stringify(written)})`);
        }
        for (const selector of ['a[data-written="0"]', 'a[data-written="1"]']) {
          await openBook();
          await clickAndWait(host, router, selector);
          assert.html.textContent(host, 'shelf front', selector);
        }

        await au.stop(true);
      });

      // A route id that a component further up has, while the component where the lookup starts has a route with that
      // text as its route path, gets a warning: an earlier version of the router opened that route of the component
      // itself. The lookup of a route id that is written in the page starts at the page, which has no routes. So
      // nothing is said there, although the component that hosts the page has such a route: a route id was never
      // resolved from that component, and is not now.
      it('AUR3416 is not written for a route id in the page: the lookup starts at the page, and not at the component that hosts it', async function () {
        const { au, host, warnings, routerOf, openBook } = await startAtBook();
        const book = await openBook();
        warnings.length = 0;

        assert.strictEqual(await book.load({ route: 'list' }), true);

        assert.html.textContent(host, 'catalogue', 'the route id opens the route of the root');
        assert.deepStrictEqual(warnings, [], 'no warning for the page');

        // The same route id, written in the shelf itself: the lookup starts where the route with that route path is.
        await openBook();
        assert.strictEqual(await routerOf('shelf-layout').load({ route: 'list' }), true);

        assert.html.textContent(host, 'catalogue');
        assert.deepStrictEqual(warnings, [
          `AUR3416: The route id 'list' opens the route with the route path 'catalogue' in 'app-root'. '${shelfPath}', where the lookup started, has a route with the route path 'list' (its route id is 'own-list'); earlier versions of the router opened that route for 'list'. To open that route, use a path (load="list" in a template, 'list' in code). To keep opening the route in 'app-root' without this warning, write the path to it (load="/catalogue" in a template, '/catalogue' in code).`,
        ]);

        await au.stop(true);
      });
    });
  });

  describe('where the rule does not apply', function () {
    it('an array in which another path selects the parent itself is resolved there once', async function () {
      const cases: [input: NavigationInstruction[], page: string][] = [
        // '../' moves the shared context of the array to the dashboard. The name in front of it is resolved there too.
        [['list', '../chart'], 'workspace dashboard list chart'],
        // The same, with the second path as an object that holds it.
        [['list', { path: '../chart' }], 'workspace dashboard list chart'],
        // '../../' moves it to the workspace, two components up, and names nothing by itself. Had the name in front
        // of it moved the array to the dashboard already, the prefix would select nothing any more.
        [['settings', '../../'], 'workspace settings'],
      ];
      for (const [input, page] of cases) {
        const { au, host, summary } = await startAtSummary();

        assert.strictEqual(await summary().contextRouter.load(input), true, JSON.stringify(input));

        assert.html.textContent(host, page, JSON.stringify(input));

        await au.stop(true);
      }
    });

    // The dot segments of a path are resolved before anything else is read from it. A path of which they leave
    // nothing is the empty path, which names nothing: it keeps meaning the page.
    it('a path of which its dot segments leave nothing means the page itself', async function () {
      const { au, host, location, items } = await startAtItems();

      for (const path of ['settings/..', './settings/..', 'detail/42/../..']) {
        assert.strictEqual(await items.contextRouter.load(path), true, `load('${path}')`);
        assertStillAtItems(host, location);

        assert.strictEqual(await items.contextRouter.load({ path }), true, `load({ path: '${path}' })`);
        assertStillAtItems(host, location);
      }

      await au.stop(true);
    });

    // An object can have the values for the parameters that its path names. The path is then the one with those
    // values in it, and a parameter that needs no value and gets none leaves no segment. Where the path has nothing
    // else, it is the empty path, which names nothing: it keeps meaning the page.
    // `behind` is what the URL of the page then has behind its path. An empty string is no value for a parameter
    // of a path, so the path does not take it, and what a path does not take of the values goes to the query.
    const emptyOnceFilled: [written: string, target: NavigationInstruction, behind: string][] = [
      [`{ path: ':id?', params: {} }`, { path: ':id?', params: {} }, ''],
      [`{ path: ':id?', params: { id: '' } }`, { path: ':id?', params: { id: '' } }, '?id='],
      [`{ path: ':a?/:b?', params: {} }`, { path: ':a?/:b?', params: {} }, ''],
      [`{ path: '*rest', params: {} }`, { path: '*rest', params: {} }, ''],
    ];
    for (const [fallbackName, getFallback] of rootFallbacks) {
      it(`an object of whose path nothing is left once its parameters have their values means the page itself - ${fallbackName}`, async function () {
        const app = await startAtItems(getFallback);
        const { au, host, items } = app;

        for (const [written, target, behind] of emptyOnceFilled) {
          assert.strictEqual(await items.contextRouter.load(target), true, `load(${written})`);
          assertAtItems(app, {}, behind);
        }
        // The two pages are compared here, and the answer is asserted: a failed assertion prints both of its values,
        // and a page holds its routers.
        assert.strictEqual(CustomElement.for(host.querySelector('items-page')!).viewModel === items, true, 'the page is the one that was shown');

        await au.stop(true);
      });
    }

    // In hash mode the text behind the first '#' of a string is its path. Where nothing stands there, the string is
    // the empty path, whatever stands in front of the '#'. So it names nothing, and keeps meaning the page.
    for (const [fallbackName, getFallback] of rootFallbacks) {
      it(`in hash mode, a string with nothing behind its # means the page itself - ${fallbackName}`, async function () {
        const options = { useUrlFragmentHash: true };
        const app = await startAtItems(getFallback, options);
        const { au, host, items } = app;

        const targets: NavigationInstruction[] = ['settings#', { path: 'settings#' }, 'settings#.', '#'];
        for (const target of targets) {
          assert.strictEqual(await items.contextRouter.load(target), true, `load(${JSON.stringify(target)})`);
          assertAtItems(app, options);
        }
        assert.strictEqual(CustomElement.for(host.querySelector('items-page')!).viewModel === items, true, 'the page is the one that was shown');

        await au.stop(true);
      });
    }

    // A path that cannot be written with the values that its object brings is an error of the object, wherever the
    // path starts.
    it('an object whose path cannot be written with its values is an error, and the page stays', async function () {
      const { au, host, location, items } = await startAtItems();

      const cases: [target: NavigationInstruction, reason: string][] = [
        // A parameter that has to have a value and has none.
        [{ path: ':id', params: {} }, `No value for the required parameter 'id' is provided for the path: ':id'.`],
        // A value is never read as a part of the path, so '..' as a value is no step to the hosting component.
        [{ path: ':id', params: { id: '..' } }, `The value '..' for the parameter 'id' of the path ':id' `],
      ];
      for (const [target, reason] of cases) {
        const message = await rejection(() => items.contextRouter.load(target));

        assert.includes(message, 'AUR3166', JSON.stringify(target));
        assert.includes(message, reason, JSON.stringify(target));
        assertStillAtItems(host, location);
        assert.strictEqual(items.contextRouter.isActive(target), false, `isActive(${JSON.stringify(target)})`);
      }

      await au.stop(true);
    });

    // './' names the page itself, and a query or a fragment behind it names nothing more: the path has no segment.
    // So the page stays, with that query or that fragment.
    for (const [mode, options] of urlModes) {
      it(`./ with a query behind it is the page itself with that query - ${mode}`, async function () {
        const app = await startAtItems(() => null, options);
        const { au, host, items } = app;

        for (const [how, load] of fromThePage) {
          assert.strictEqual(await load(items, './?tab=a'), true, how);
          assertAtItems(app, options, '?tab=a');
        }
        assert.strictEqual(await items.contextRouter.load({ path: './?tab=b' }), true, `load({ path: './?tab=b' })`);
        assertAtItems(app, options, '?tab=b');

        assert.strictEqual(CustomElement.for(host.querySelector('items-page')!).viewModel === items, true, 'the page is the one that was shown');

        await au.stop(true);
      });
    }

    it('in history mode, ./ with a fragment behind it is the page itself with that fragment', async function () {
      const app = await startAtItems();
      const { au, host, items } = app;

      assert.strictEqual(await items.contextRouter.load('./#top'), true);
      assertAtItems(app, {}, '#top');

      assert.strictEqual(CustomElement.for(host.querySelector('items-page')!).viewModel === items, true, 'the page is the one that was shown');

      await au.stop(true);
    });

    // In an array a string is a path, taken as it stands: there '?tab=a' is text for a route to match. In front of
    // its '?' it has nothing, so it names nothing that the hosting component could have a route for, and it stays
    // with the page, which has no route. By itself the same string names no route, and keeps the page.
    for (const [fallbackName, getFallback] of rootFallbacks) {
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
    }

    it('a page that has been left does not start to navigate', async function () {
      const { au, host, location, items } = await startAtItems();
      // The sibling page replaces the items page. The component that hosted it stays.
      assert.strictEqual(await items.contextRouter.load('../settings'), true);
      assert.html.textContent(host, 'workspace settings');

      // The call resolves, as it did before: the context of the page is no longer part of what is shown, so there
      // is nothing for the navigation to change. Resolved from the hosting component it would open the detail page.
      assert.strictEqual(await items.contextRouter.load('detail/42'), true, `load('detail/42')`);
      assert.strictEqual(await items.contextRouter.load({ path: 'detail/42' }), true, `load({ path: 'detail/42' })`);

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

      // That lookup does not end at the hosting component, where a path from the page starts: 'missing' is a route
      // of the root. As a path it is an unknown route of the hosting component, or what its fallback answers for.
      it(`an object that names a route of the root by its id finds that route - ${fallbackName}`, async function () {
        const { au, host, location, items } = await startAtItems(getFallback);

        assert.strictEqual(await items.contextRouter.load({ route: 'missing' }), true);

        assert.html.textContent(host, 'missing');
        assert.match(location.path, /\/missing$/);
        assert.notMatch(location.path, /workspace/);

        await au.stop(true);
      });
    }

    // A route id can also be written with a run of './' and '../' before it, which says where its lookup starts.
    // That form is deprecated, and still read. Such a text is no path either, so it is not resolved from the
    // component that hosts the page: the run is counted from the page, where the text is written. With one '../'
    // the route id is looked up from the component that hosts the page upward, and the route opens, with a fallback
    // as without one. (Counted from that component, the run would lead to the root, which has no such route id.)
    // A development build says that the form is deprecated, and what to write in its place: the route id alone,
    // which opens the same route from the page. It says so once for a text for as long as the router lives, and a
    // call and a link with the same route id have the same text. So the call and the link each have an application
    // of their own here.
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

    // The lookup starts at the page itself, also where a path stands behind the object: the first target of a call
    // selects its context, and a target that names a route selects the one in which the route is found.
    it('an object that names no route is an error that lists the page as the first component searched', async function () {
      const { au, host, location, items } = await startAtItems();

      const inputs: (NavigationInstruction | NavigationInstruction[])[] = [{ route: 'nowhere' }, [{ route: 'nowhere' }, 'settings']];
      for (const input of inputs) {
        const message = await rejection(() => items.contextRouter.load(input));

        assert.includes(
          firstLine(message),
          `AUR3405: No route has the route id 'nowhere'. Searched, nearest first: '${itemsPath}' (no routes), '${workspacePath}' (route ids: 'items', `,
          JSON.stringify(input),
        );
        assertStillAtItems(host, location);
      }

      await au.stop(true);
    });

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

    // An address that continues below the page reaches the page with a name too. That name was not issued in the
    // page, so it stays an unknown route of the page, and no fallback answers for it. No component above the page
    // has a route for this name, so the message asks about the routes list.
    for (const [fallbackName, getFallback] of rootFallbacks) {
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

    // The router resolves the context of a call before a path of the call is read: a component, its controller or
    // its element stands for the routing context of that component. Whoever asks a routing context itself for
    // instructions, and hands it a component as the context, has the path read as it stands: nothing is looked up
    // from that component, so the path stays with the page. The error is then the one of the page, and the path
    // that it gives is counted from the page, whichever of the three names the component.
    it('a context that is not resolved to a routing context yet keeps the path in the page', async function () {
      const { au, host, location, items } = await startAtItems();
      const element = host.querySelector('items-page')!;

      // Each answer is compared here, and only what comes of it is asserted: a failed assertion prints both of its
      // values, and a routing context holds the whole application.
      const resolved = items.contextRouter.createViewportInstructions('settings', null, null);
      assert.strictEqual(resolved.options.context === items.context.parent, true, 'through the router, the path starts at the hosting component');

      const direct = items.context.createViewportInstructions('settings', { context: items.context }, null);
      assert.strictEqual(direct.options.context === items.context.parent, true, 'with the routing context itself as the context, the path starts at the hosting component');

      const components: [what: string, option: INavigationOptions['context']][] = [
        ['the component', items],
        ['its element', element],
        ['its controller', CustomElement.for(element)],
      ];
      for (const [what, option] of components) {
        const unresolved = items.context.createViewportInstructions('settings', { context: option }, null);
        assert.strictEqual(unresolved.options.context === items.context, true, `with ${what} as the context, the path starts at the page`);

        const message = await rejection(() => items.router.load(unresolved));

        assert.strictEqual(firstLine(message), notFound('settings', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'), what);
        assertStillAtItems(host, location);
      }

      await au.stop(true);
    });
  });

  describe('what a page without child routes leaves as it was', function () {
    // A link to a query alone, or in history mode to a fragment alone, leads to the page that is shown: its href is
    // the URL of that page with the query or the fragment of the link, and its click keeps the page. A load link is
    // active while the page has what the link gives it. An href link does not say whether it is active.
    const linksThatKeepThePage: [kind: string, behind: string, modes: typeof urlModes][] = [
      ['query', '?tab=a', urlModes],
      ['fragment', '#top', urlModes.slice(0, 1)],
    ];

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

          assert.strictEqual(await items.contextRouter.load({ path }), true, `load({ path: '${path}' })`);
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

      for (const [kind, behind, modes] of linksThatKeepThePage) {
        for (const [mode, options] of modes) {
          for (const attr of ['load', 'href']) {
            it(`a ${attr} link to a ${kind} alone has the URL of the page with that ${kind}, and its click keeps the page - ${mode} - ${fallbackName}`, async function () {
              const app = await startAtItems(getFallback, { ...options, activeClass: 'active' });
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
    }

    // A link to a query alone is active while the page has the query of the link, and no other. Its href stays the
    // URL of the page with the query of the link, whatever query the page has.
    for (const [mode, options] of urlModes) {
      it(`a load link to a query alone is active only while the page has exactly that query - ${mode}`, async function () {
        const app = await startAtItems(() => null, { ...options, activeClass: 'active' });
        const { au, host, items } = app;
        const loadLink = host.querySelector<HTMLAnchorElement>('a[data-link="load-query"]')!;
        const hrefLink = host.querySelector<HTMLAnchorElement>('a[data-link="href-query"]')!;

        const steps: [query: string, active: boolean][] = [
          ['?tab=a', true],
          ['?tab=a&more=1', false],
          ['?tab=b', false],
          ['?tab=a', true],
        ];
        for (const [query, active] of steps) {
          assert.strictEqual(await items.contextRouter.load(query), true, `load('${query}')`);

          assertAtItems(app, options, query);
          assert.strictEqual(loadLink.classList.contains('active'), active, `active while the page has the query ${query}`);
          assert.strictEqual(hrefLink.classList.contains('active'), false, 'an href link does not say whether it is active');
          for (const link of [loadLink, hrefLink]) {
            assertUrl(link.getAttribute('href'), '/workspace/items?tab=a', options, `the href while the page has the query ${query}`);
          }
        }

        await au.stop(true);
      });

      // A path that is generated for such a string is the path of the page that is shown, from the root, with the
      // query of the string.
      it(`a path that is generated in the page for a string that is only a query is the path of the page with that query - ${mode}`, async function () {
        const { au, items } = await startAtItems(() => null, options);
        const path = `${options.useUrlFragmentHash === true ? '/#/' : ''}workspace/items?tab=a`;

        assert.strictEqual(await items.context.generateRootedPath('?tab=a'), path, 'generateRootedPath');
        assert.strictEqual(await items.contextRouter.generatePath('?tab=a'), path, 'generatePath');

        await au.stop(true);
      });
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

    const usersPath = 'app-root/users-layout';

    /** Asserts that `url` is the URL of the about page, a route of the root: the path of no other page is in front of it. */
    function assertUrlOfAbout(url: string | null, message: string = 'the URL'): void {
      assertUrl(url, '/about', {}, message);
      assert.notMatch(url!, /\/home\/about$/, message);
    }

    for (const [fallbackName, getFallback] of rootFallbacks) {
      // The home page is a route of the root, so the component that hosts it is the root.
      for (const path of ['about', './about']) {
        it(`${path}, written in the home page, opens the about page - ${fallbackName}`, async function () {
          const { au, host, location, routerOf } = await startAt('home', 'home', getFallback);

          assert.strictEqual(await routerOf('home-page').load(path), true);

          assert.html.textContent(host, 'about');
          assertUrlOfAbout(location.path);

          await au.stop(true);
        });
      }

      for (const path of ['admins', './admins']) {
        it(`${path}, written in the members page, opens the admins page - ${fallbackName}`, async function () {
          const { au, host, location, routerOf } = await startAt('users/members', 'users members', getFallback);

          assert.strictEqual(await routerOf('members-page').load(path), true);

          assert.html.textContent(host, 'users admins');
          assertUrl(location.path, '/users/admins');

          await au.stop(true);
        });
      }
    }

    it('a link to about in the home page has the URL of the about page, and its click opens that page', async function () {
      const { au, host, router, location, log } = await startAt('home', 'home');

      assertUrlOfAbout(host.querySelector('home-page a')!.getAttribute('href'), 'the href');

      await clickAndWait(host, router, 'home-page a');

      assert.html.textContent(host, 'about');
      assertUrlOfAbout(location.path);
      assert.deepStrictEqual(log.lines, [], 'nothing is said');

      await au.stop(true);
    });

    // A name that the users layout has no route for is an unknown route of that layout. The root has the route, and
    // the message names the path to it from the members page, where the name was written.
    it('home, written in the members page, is an error for the users layout that names ../../home, the path from the page', async function () {
      const { au, host, location, routerOf } = await startAt('users/members', 'users members');
      const members = routerOf('members-page');

      const message = await rejection(() => members.load('home'));

      assert.strictEqual(
        firstLine(message),
        notFound('home', usersPath) + routeOfAncestor('home', 'app-root', 'members-page', '../../home'),
      );
      assert.html.textContent(host, 'users members', 'the failed navigation leaves the page as it was');
      assertUrl(location.path, '/users/members', {}, 'the failed navigation leaves the URL as it was');

      assert.strictEqual(await members.load('../../home'), true, 'the path that the message names navigates, written in the page');
      assert.html.textContent(host, 'home');
      assertUrl(location.path, '/home');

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

    // The layout has child routes, so a name that is written in it is one of them or an error: nothing is looked up
    // from the component that hosts the layout.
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
