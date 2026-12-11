import { Class, ILogConfig, ILogEvent, IModule, IRegistry, ISink, LogLevel, LoggerConfiguration, Registration, resolve } from '@aurelia/kernel';
import {
  IContextRouter,
  ICurrentRoute,
  ILocationManager,
  IRouteContext,
  IRouter,
  IRouterEvents,
  ITypedNavigationInstruction_string,
  IViewportInstruction,
  LegacyUrlSyntax,
  NavigationInstruction,
  NavigationOptions,
  NavigationStrategy,
  Params,
  pathUrlParser,
  route,
  Route,
  Routeable,
  RouteExpression,
  RouterConfiguration,
  RouteType,
  ServerLocationManager,
} from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, IHistory, ILocation, IWindow } from '@aurelia/runtime-html';
import { assert, TestContext } from '@aurelia/testing';

/**
 * `LegacyUrlSyntax`, registered next to `RouterConfiguration`, makes the router read and write addresses as earlier
 * versions wrote them: `+` between the routes of sibling viewports, `@name` for the viewport of a route, a parameter
 * list in parentheses, and the id of a route where a path has a segment.
 *
 * An address that comes from the browser is read like that first. Where that reading names a route or a viewport that
 * is not there, the address is read as the plain path that it is without the syntax. A string that the application
 * writes is always a plain path.
 *
 * The address that the router writes has the route of every viewport, and the name of a viewport where opening the
 * address would not find the viewport without it. What matters is that the address leads back: opened in a new tab,
 * it shows the same routes in the same viewports. What the syntax cannot say is left out, and the router says so.
 * The exception is a route whose own path has a character of the syntax: that path is written as it stands, and
 * leads back unless the application also has what the syntax reads in it.
 */
describe('router/legacy-url-syntax.spec.ts', function () {
  const origin = 'https://example.test';

  /**
   * What the router sees of a browser tab: the address bar, the history with the state of each entry, and the events
   * that tell of a visit. Every address goes through the platform's URL parser, as it does in a browser, so that a
   * second application can be opened at exactly the address that a reload, a bookmark or a shared link would hand it.
   */
  class BrowserTab {
    public readonly document: { baseURI: string } = { baseURI: `${origin}/` };
    /**
     * Some hosts announce the history writes of their applications: a micro-frontend shell patches `pushState` and
     * `replaceState`, and dispatches an event when a write changed the address. This tab dispatches what a browser
     * dispatches for a visit, so that the router hears of the write in either URL mode.
     */
    public announceWrites: boolean = false;
    private readonly entries: { url: URL; state: unknown }[];
    private index: number = 0;
    private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

    public constructor(
      address: string,
      private readonly wnd: Window & typeof globalThis,
    ) {
      this.entries = [{ url: new URL(address), state: null }];
    }

    private get url(): URL { return this.entries[this.index].url; }

    public get href(): string { return this.url.href; }
    public get pathname(): string { return this.url.pathname; }
    public get search(): string { return this.url.search; }
    public get hash(): string { return this.url.hash; }
    public get state(): unknown { return this.entries[this.index].state; }
    /** The number of entries in the history of the tab. */
    public get length(): number { return this.entries.length; }

    public pushState(state: unknown, _title: string, url: string): void {
      const from = this.url;
      this.entries.splice(++this.index, Infinity, { url: new URL(url, origin), state });
      if (this.announceWrites && from.href !== this.href) this.announce(from);
    }

    public replaceState(state: unknown, _title: string, url: string): void {
      const from = this.url;
      this.entries[this.index] = { url: new URL(url, origin), state };
      if (this.announceWrites && from.href !== this.href) this.announce(from);
    }

    /** The user goes to an address that the router did not write: a new entry, which has no state. */
    public visit(address: string): void {
      const from = this.url;
      this.entries.splice(++this.index, Infinity, { url: new URL(address), state: null });
      this.announce(from);
    }

    /** Back: the browser returns to the entry before this one, with the state that was written for that entry. */
    public back(): void { this.go(-1); }
    /** Forward: the same, to the entry after this one. */
    public forward(): void { this.go(1); }

    private go(delta: number): void {
      const from = this.url;
      this.index += delta;
      this.announce(from);
    }

    public addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
      let listeners = this.listeners.get(type);
      if (listeners === void 0) this.listeners.set(type, listeners = new Set());
      listeners.add(listener);
    }

    public removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
      this.listeners.get(type)?.delete(listener);
    }

    // A visit is announced with `popstate`, and with `hashchange` as well when the fragment differs.
    private announce(from: URL): void {
      this.dispatch(new this.wnd.PopStateEvent('popstate', { state: this.state }));
      if (from.hash !== this.url.hash) {
        this.dispatch(new this.wnd.HashChangeEvent('hashchange', { oldURL: from.href, newURL: this.url.href }));
      }
    }

    private dispatch(event: Event): void {
      for (const listener of [...this.listeners.get(event.type) ?? []]) {
        if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
      }
    }
  }

  /**
   * What a developer reads in the console: the navigations that failed, each as the message of its error, and the
   * two warnings about addresses, which the router writes in a development build only. All without the link to the
   * documentation.
   */
  class Console implements ISink {
    public readonly failures: string[] = [];
    public readonly warnings: string[] = [];
    public handleEvent(event: ILogEvent): void {
      const message = String(event.message);
      if (event.severity === LogLevel.error) {
        const error = event.optionalParams?.find(param => param instanceof Error) as Error | undefined;
        this.failures.push((error?.message ?? message).split('\n\nFor more information')[0]);
      } else if (event.severity === LogLevel.warn && /^AUR34(?:07|11):/.test(message)) {
        this.warnings.push(message.split('\n\nFor more information')[0]);
      }
    }
  }

  // AUR3407, as it reads where the syntax is registered: what is on screen and not in the URL, one line for each
  // viewport. The URL is named as the router wrote it, without the deployment base: in hash mode it starts with '/#/'.
  const notCarried = (useHash: boolean, path: string, ...viewports: string[]) =>
    `AUR3407: The URL '${useHash ? '/#' : ''}${path}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:${viewports.map(viewport => `\n- ${viewport}`).join('')}`;
  const shownByTheEmptyRoutePath = (viewport: string, at: string, component: string) =>
    `viewport '${viewport}' of '${at}', showing '${component}': its route has the empty route path, so no URL can name it, and opening the URL fills the viewport with the viewport's default instead. Give the route a route path that has text, as its first route path.`;
  const belowTheEmptyRoutePath = (viewport: string, at: string, component: string) =>
    `viewport '${viewport}' of '${at}', showing '${component}': it is below a route with the empty route path, where a URL has room for only one route, even with LegacyUrlSyntax. Give that route a route path that has text, as its first route path; the empty one can stay after it.`;
  const withoutAName = (viewport: string, at: string, component: string) =>
    `viewport '${viewport}' of '${at}', showing '${component}': the URL cannot name this viewport, which has no name of its own. Give the viewport a name (<au-viewport name="...">).`;
  const withTheNameOfAnEarlierViewport = (viewport: string, at: string, component: string) =>
    `viewport '${viewport}' of '${at}', showing '${component}': the URL cannot name this viewport: an earlier viewport has the same name, '${viewport}'. Give the viewport a name of its own.`;
  const keptByRouteConfiguration = (viewport: string, at: string, component: string) =>
    `viewport '${viewport}' of '${at}', showing '${component}': configure the viewport on the route of that component (viewport: '${viewport}'). A path to that route then leads into this viewport, so the URL can carry the component.`;
  const onAPageWithAFallback = (viewport: string, at: string, component: string, unknown: string) =>
    `viewport '${viewport}' of '${at}', showing '${component}': '${unknown}' matches no route path, so a fallback is shown for it. A URL with a part that no route path matches cannot carry the routes of sibling viewports, even with LegacyUrlSyntax. Add a route with the route path '${unknown}' to keep this viewport in the URL.`;

  @customElement({ name: 'home-page', template: 'home' })
  class Home { }

  @customElement({ name: 'about-page', template: 'about' })
  class About { }

  @customElement({ name: 'reports-page', template: 'reports' })
  class Reports { }

  @customElement({ name: 'summary-page', template: 'summary' })
  class Summary { }

  @customElement({ name: 'notes-panel', template: 'notes' })
  class Notes { }

  @customElement({ name: 'tools-panel', template: 'tools' })
  class Tools { }

  @customElement({ name: 'not-found', template: 'not found' })
  class NotFound { }

  @customElement({ name: 'item-page', template: 'item ${id}' })
  class Item {
    public id: string = '';
    public loading(params: Params): void { this.id = params.id!; }
  }

  @customElement({ name: 'search-page', template: 'search ${query}' })
  class Search {
    public query: string = '';
    public loading(params: Params): void { this.query = params.query!; }
  }

  @customElement({ name: 'user-page', template: 'user ${name}' })
  class User {
    public name: string = '';
    public loading(params: Params): void { this.name = params.name!; }
  }

  // A page with a viewport of its own, for the one route below it.
  @route({ routes: [{ path: ':name', component: User }] })
  @customElement({ name: 'users-page', template: 'users[<au-viewport></au-viewport>]' })
  class Users { }

  const twoViewports = 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right"></au-viewport>]';

  // Two viewports side by side. No route is configured for one of them, so a plain path leads into the left one.
  @route({
    routes: [
      { path: 'reports', component: Reports },
      { path: 'notes', component: Notes },
      { id: 'item', path: 'items/:id', component: Item },
      { path: 'search/:query', component: Search },
    ],
  })
  @customElement({ name: 'app-root', template: twoViewports })
  class Panes { }

  // A page with two viewports of its own, and a link to a route for each of them.
  @route({ routes: [{ path: 'notes', component: Notes }, { path: 'tools', component: Tools }] })
  @customElement({ name: 'work-space', template: 'workspace[<a load.bind="both"></a>one[<au-viewport name="one"></au-viewport>] two[<au-viewport name="two"></au-viewport>]]' })
  class Workspace {
    public readonly both: NavigationInstruction[] = ['notes', 'tools'];
    public readonly context: IRouteContext = resolve(IRouteContext);
    public readonly contextRouter: IContextRouter = resolve(IContextRouter);
  }

  // The workspace next to the reports.
  @route({ routes: [{ path: 'reports', component: Reports }, { path: 'workspace', component: Workspace }] })
  @customElement({ name: 'app-root', template: twoViewports })
  class Desk { }

  /** Stands in for `import('./page')`: the module of a page, which arrives after a moment. */
  const imported = (page: Class<object>, after: number = 0) =>
    new Promise<IModule>(resolve => { setTimeout(() => { resolve({ default: page }); }, after); });
  /** Stands in for `() => import('./page')`, as the component of a route. */
  const importing = (page: Class<object>, after?: number) => (() => imported(page, after)) as unknown as RouteType;
  // The forms in which a route configuration names a component that is still to be imported when its route is matched.
  const imports: [form: string, onDemand: (page: Class<object>) => Routeable][] = [
    ['a factory that imports a module', page => importing(page)],
    ['the promise of a module', page => imported(page)],
    ['a navigation strategy that imports a module', page => new NavigationStrategy(() => imported(page))],
  ];

  const running: Aurelia[] = [];
  afterEach(async function () {
    for (const au of running.splice(0)) await au.stop(true);
  });

  interface IOpenOptions {
    useHash: boolean;
    /** The address at which the tab opens the application. Defaults to the start page. */
    address?: string;
    /** What the application registers for its router. Defaults to the router and the legacy syntax. */
    registrations?: IRegistry[];
    /** Whether the tab announces the history writes of the application, as some hosts do. */
    announceWrites?: boolean;
  }

  /** Opens the application in a new tab. Nothing but the address is carried over from an earlier one. */
  async function open(
    root: Class<object>,
    {
      useHash,
      address = `${origin}/${useHash ? '#/' : ''}`,
      registrations = [RouterConfiguration.customize({ useUrlFragmentHash: useHash }), LegacyUrlSyntax],
      announceWrites = false,
    }: IOpenOptions,
  ) {
    const ctx = TestContext.create();
    const { container } = ctx;
    const tab = new BrowserTab(address, ctx.wnd);
    tab.announceWrites = announceWrites;
    container.register(
      LoggerConfiguration.create({ level: LogLevel.warn, sinks: [Console] }),
      Registration.instance(IWindow, tab),
      Registration.instance(IHistory, tab),
      Registration.instance(ILocation, tab),
      ...registrations,
    );
    // The current route follows the navigations that end after it was created.
    const current = container.get(ICurrentRoute);
    const navigations: string[] = [];
    container.get(IRouterEvents).subscribe('au:router:navigation-start', event => { navigations.push(event.trigger); });
    const host = ctx.createElement('div');
    const au = new Aurelia(container);
    await au.app({ component: root, host }).start();
    // An application that failed to start has nothing to stop: stopping it fails once more, with the same error.
    running.push(au);

    const router = container.get(IRouter);
    const log = container.getAll(ISink).find(sink => sink instanceof Console) as Console;
    return {
      container,
      host,
      tab,
      router,
      current,
      failures: log.failures,
      warnings: log.warnings,
      /** The trigger of every navigation that started, the one at startup included. */
      navigations,
      /** The rendered page, as the user reads it. */
      get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
      /** Waits until the router has heard what the browser announced, and has finished the navigations that follow from it. */
      async settled(): Promise<void> {
        await tasksSettled();
        while (router.isNavigating) await new Promise(resolve => setTimeout(resolve));
      },
    };
  }

  /**
   * Opens the address of `app` in a new tab, as a reload, a bookmark or a shared link does. The address has to lead
   * back: to the same routes in the same viewports, under the same address, without a warning.
   */
  async function reopen(root: Class<object>, app: { readonly tab: BrowserTab; readonly page: string }, useHash: boolean) {
    const reopened = await open(root, { useHash, address: app.tab.href });
    assert.strictEqual(reopened.page, app.page, `the page that ${app.tab.href} opens`);
    assert.strictEqual(reopened.tab.href, app.tab.href, `the address after ${app.tab.href} was opened`);
    assert.deepStrictEqual(reopened.failures, [], `failures while ${app.tab.href} was opened`);
    assert.deepStrictEqual(reopened.warnings, [], `warnings while ${app.tab.href} was opened`);
  }

  for (const useHash of [false, true]) {
    describe(useHash ? 'hash addresses' : 'path addresses', function () {
      /** What the address bar shows for an application path. */
      const address = (path: string) => `${origin}/${useHash ? '#/' : ''}${path}`;
      /** How `ICurrentRoute.url` and a path generated at the root spell an application path. */
      const rooted = (path: string) => `${useHash ? '/#/' : ''}${path}`;

      describe('an address from the browser', function () {
        it('opens the routes of sibling viewports, each in the viewport that it names', async function () {
          const app = await open(Panes, { useHash, address: address('reports@left+notes@right') });
          assert.strictEqual(app.page, 'left[reports] right[notes]');

          // The names decide, not the order.
          const swapped = await open(Panes, { useHash, address: address('reports@right+notes@left') });
          assert.strictEqual(swapped.page, 'left[notes] right[reports]');
        });

        it('opens them as well when the browser goes to such an address while the application runs', async function () {
          const app = await open(Panes, { useHash });
          assert.strictEqual(app.page, 'left[] right[]');

          app.tab.visit(address('notes@left+reports@right'));
          await app.settled();
          assert.strictEqual(app.page, 'left[notes] right[reports]');
        });

        it('opens them at startup for a location manager that is not the one of the browser', async function () {
          // On a server the address comes with the request, and the router reads it as it reads a string for `load`.
          const app = await open(Panes, {
            useHash,
            registrations: [
              RouterConfiguration.customize({ useUrlFragmentHash: useHash }),
              LegacyUrlSyntax,
              Registration.instance(ILocationManager, new ServerLocationManager('/reports@left+notes@right')),
            ],
          });
          assert.strictEqual(app.page, 'left[reports] right[notes]');
        });

        it('opens them whichever of the router and the syntax the application registers first', async function () {
          const app = await open(Panes, {
            useHash,
            address: address('reports@left+notes@right'),
            registrations: [LegacyUrlSyntax, RouterConfiguration.customize({ useUrlFragmentHash: useHash })],
          });
          assert.strictEqual(app.page, 'left[reports] right[notes]');
        });

        it('opens the route of an address that names the one viewport of the application', async function () {
          @route({ routes: [{ path: 'about', component: About }] })
          @customElement({ name: 'app-root', template: '<au-viewport name="main"></au-viewport>' })
          class Root { }

          const app = await open(Root, { useHash, address: address('about@main') });
          assert.strictEqual(app.page, 'about');
        });

        it('reads a parameter list, with the id of the route in front of it', async function () {
          const app = await open(Panes, { useHash, address: address('reports@left+item(id=7)@right') });
          assert.strictEqual(app.page, 'left[reports] right[item 7]');
        });

        it('keeps the query of the address', async function () {
          const app = await open(Panes, { useHash, address: address('reports@left+notes@right?sort=date') });
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.router.routeTree.queryParams.toString(), 'sort=date');
        });

        it('takes a segment for the id of a route, also where another route has that segment as its path', async function () {
          @route({
            routes: [
              { id: 'reports', path: 'summary', component: Summary },
              { id: 'all-reports', path: 'reports', component: Reports },
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const app = await open(Root, { useHash, address: address('reports') });
          assert.strictEqual(app.page, 'summary');
        });

        it('is read with the syntax also where it is a plain path of the application as well', async function () {
          // As a plain path this address is a search for 'tea+notes'.
          const app = await open(Panes, { useHash, address: address('search/tea+notes') });
          assert.strictEqual(app.page, 'left[search tea] right[notes]');
        });

        it('has a parameter list where a plain path has parentheses in a value, and no route takes that list', async function () {
          // As a plain path this address is a search for 'a(b)'. The syntax reads a parameter list behind 'a', as
          // earlier versions did. A parameter list is for the route whose id stands in front of it, and 'a' is the
          // value of a parameter here, so nothing takes the list. An address that the router writes for such a value
          // has the parentheses percent-encoded.
          const app = await open(Panes, { useHash, address: address('search/a(b)') });
          assert.strictEqual(app.page, 'left[search a] right[]');
          assert.strictEqual(app.tab.href, address('search/a'), 'address');
          assert.deepStrictEqual(app.navigations, ['api']);
          assert.deepStrictEqual(app.failures, []);
        });

        it('is not read as a plain path as well when a guard refuses what the syntax read', async function () {
          let asked = 0;

          @customElement({ name: 'members-page', template: 'members' })
          class Members {
            public canLoad(): boolean {
              ++asked;
              return false;
            }
          }

          // As a plain path, the address of this test is a route of its own.
          @route({
            routes: [
              { path: 'reports', component: Reports },
              { path: 'members', component: Members },
              { path: 'members@left+reports@right', component: About },
            ],
          })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash, address: address('reports') });
          app.tab.visit(address('members@left+reports@right'));
          await app.settled();
          // What the syntax read named routes and viewports that are there, so that is what the address means. The
          // refusal is the outcome of the visit, and no reason for another reading.
          assert.strictEqual(asked, 1, 'times the guard was asked');
          assert.strictEqual(app.page, 'left[reports] right[]', 'the page from before');
          assert.strictEqual(app.tab.href, address('members@left+reports@right'), 'address, which the router does not write for a visit that was refused');
          assert.deepStrictEqual(app.navigations, ['api', useHash ? 'hashchange' : 'popstate']);
          assert.deepStrictEqual(app.failures, []);
        });

        it('still asks the fallback for what the default of a viewport names', async function () {
          // No fallback is asked for a part of the address while the syntax reads it: a part that names no route
          // makes the address a plain path, and the fallback is for that path as a whole. The default of a viewport
          // is no part of the address. Here it names no route, and the fallback of the workspace answers as it does
          // for every other navigation into the workspace. Without it no address in the syntax could open this page.
          @route({ routes: [{ path: 'not-found', component: NotFound }], fallback: 'not-found' })
          @customElement({ name: 'work-space', template: 'workspace[<au-viewport default="welcome"></au-viewport>]' })
          class Workspace { }

          @route({ routes: [{ path: 'workspace', component: Workspace }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash, address: address('workspace@left+notes@right') });
          assert.strictEqual(app.page, 'left[workspace[not found]] right[notes]');
        });
      });

      describe('an address that the syntax does not resolve', function () {
        it('is read as a plain path when it is no expression of the syntax', async function () {
          const app = await open(Panes, { useHash, address: address('items/7;draft') });
          assert.strictEqual(app.page, 'left[item 7;draft] right[]');
          assert.deepStrictEqual(app.failures, []);
          // The syntax has nothing to say about such an address, so the plain reading is the only one.
          assert.deepStrictEqual(app.navigations, ['api']);
          // The router writes the value as the syntax reads it back.
          assert.strictEqual(app.tab.href, address('items/7%3Bdraft'), 'address');
          await reopen(Panes, app, useHash);
        });

        it('is read as a plain path when what looks like the name of a viewport is none', async function () {
          const app = await open(Panes, { useHash, address: address('items/sam@example.org') });
          assert.strictEqual(app.page, 'left[item sam@example.org] right[]');
          assert.deepStrictEqual(app.failures, []);
          // Two navigations: one for what the syntax read, which is given up, and one for the plain reading.
          assert.deepStrictEqual(app.navigations, ['api', 'api']);
          // In the address that the router writes for the page, the syntax finds no name of a viewport any more.
          assert.strictEqual(app.tab.href, address('items/sam%40example.org'), 'address');
          await reopen(Panes, app, useHash);
        });

        it('is seen by the application as a navigation that is cancelled, and one of the router that follows it', async function () {
          const app = await open(Panes, { useHash });
          const seen: string[] = [];
          const events = app.container.get(IRouterEvents);
          events.subscribe('au:router:navigation-start', event => { seen.push(`start (${event.trigger})`); });
          events.subscribe('au:router:navigation-cancel', () => { seen.push('cancel'); });
          events.subscribe('au:router:navigation-end', () => { seen.push('end'); });
          events.subscribe('au:router:navigation-error', () => { seen.push('error'); });

          app.tab.visit(address('items/bo@example.org'));
          await app.settled();
          assert.strictEqual(app.page, 'left[item bo@example.org] right[]');
          // What the syntax read starts as the visit that it is. The plain reading takes its place the way the
          // instructions of a guard take the place of a request: the router starts that navigation itself.
          assert.deepStrictEqual(seen, [`start (${useHash ? 'hashchange' : 'popstate'})`, 'cancel', 'start (api)', 'end']);
          assert.strictEqual(app.tab.href, address('items/bo%40example.org'), 'address');
          assert.strictEqual(app.tab.length, 2, 'history entries');
          assert.deepStrictEqual(app.failures, []);
          await reopen(Panes, app, useHash);
        });

        it('is read as a plain path also when the part that does not resolve is below a route that does', async function () {
          @route({ routes: [{ path: 'users', component: Users }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const app = await open(Root, { useHash, address: address('users/sam@example.org') });
          assert.strictEqual(app.page, 'users[user sam@example.org]');
          assert.deepStrictEqual(app.failures, []);
        });

        it('is read as a plain path also when a sibling viewport was still to be filled when that part did not resolve', async function () {
          // What answers for the plain path takes a moment to load, as most pages do.
          @customElement({ name: 'not-found', template: 'not found' })
          class NotFoundLater {
            public async loading(): Promise<void> { await Promise.resolve(); }
          }

          @route({
            routes: [
              { path: 'users', component: Users },
              { path: 'notes', component: Notes },
              { path: 'not-found', component: NotFoundLater },
            ],
            fallback: 'not-found',
          })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          // The syntax reads the users with a user below them for the left viewport, and the notes for the right one.
          // The users are on screen, and the notes are not yet, when the user turns out to name a viewport that is
          // not there.
          const app = await open(Root, { useHash, address: address('users@left/sam@nowhere+notes@right') });
          assert.strictEqual(app.page, 'left[not found] right[]');
          assert.deepStrictEqual(app.failures, []);
        });

        for (const [what, path] of [['a viewport', 'reports@left+notes@nowhere'], ['a route', 'reports@left+nothing@right']] as const) {
          it(`gets the fallback as the one path that it is when one of its parts names ${what} that is not there`, async function () {
            const asked: string[] = [];
            @route({
              routes: [
                { path: 'reports', component: Reports },
                { path: 'notes', component: Notes },
                { path: 'not-found', component: NotFound },
              ],
              fallback(instruction: IViewportInstruction): string {
                asked.push((instruction.component as ITypedNavigationInstruction_string).value);
                return 'not-found';
              },
            })
            @customElement({ name: 'app-root', template: twoViewports })
            class Root { }

            const app = await open(Root, { useHash, address: address(path) });
            assert.strictEqual(app.page, 'left[not found] right[]');
            // The fallback is asked once, for the whole path, and never for the part that the syntax made of it.
            assert.deepStrictEqual(asked, [path]);
            assert.deepStrictEqual(app.failures, []);
          });
        }

        it('fails like any unknown path where no fallback is configured, with the whole address in the error', async function () {
          const app = await open(Panes, { useHash, address: address('reports@left+notes@right') });

          app.tab.visit(address('reports@left+nothing@right'));
          await app.settled();
          assert.strictEqual(app.page, 'left[reports] right[notes]', 'the page from before');
          assert.strictEqual(app.failures.length, 1, 'one failure');
          assert.match(app.failures[0], /^AUR3401: Neither the route 'reports@left\+nothing@right' matched any configured route at 'app-root'/);
        });

        // The component of a route can still be on its way when another part of the address turns out to name
        // nothing. The reading of the syntax is given up at that moment. What arrives for it afterwards must not get
        // in the way of the plain reading, which waits for the same component.
        describe('while the component of one of its routes is still on its way', function () {
          // Every application gets a root of its own: the router keeps what it has loaded for the routes of a class
          // also for the next application of the same process, and a new tab has loaded nothing.
          const root = (onDemand: (page: Class<object>) => Routeable) => {
            @route({
              routes: [
                { path: 'users', component: onDemand(Users) },
                { path: 'workspace', component: onDemand(Workspace) },
                { path: 'notes', component: Notes },
              ],
            })
            @customElement({ name: 'app-root', template: twoViewports })
            class Root { }

            return Root;
          };

          for (const [form, onDemand] of imports) {
            it(`is read as a plain path behind a route whose component is ${form}`, async function () {
              // The syntax reads the users with the user 'a' for one viewport, and a route 'b' for the next one. That
              // there is no route 'b' shows while the users are still on their way.
              const app = await open(root(onDemand), { useHash, address: address('users/a+b') });
              assert.strictEqual(app.page, 'left[users[user a+b]] right[]');
              assert.strictEqual(app.tab.href, address('users/a%2Bb'), 'address');
              assert.deepStrictEqual(app.failures, []);

              // The same when the browser goes to the address while the application runs.
              const visited = await open(root(onDemand), { useHash, address: address('notes') });
              visited.tab.visit(address('users/a+b'));
              await visited.settled();
              assert.strictEqual(visited.page, 'left[users[user a+b]] right[]', 'page after a visit');
              assert.strictEqual(visited.tab.href, address('users/a%2Bb'), 'address after a visit');
              assert.deepStrictEqual(visited.failures, []);
            });

            it(`fails as the plain path that it is, where that path names no route either, behind a route whose component is ${form}`, async function () {
              const unknownPath = /AUR3401: Neither the route 'tools\+nothing' matched any configured route at 'app-root\/work-space'/;
              await assert.rejects(() => open(root(onDemand), { useHash, address: address('workspace/tools+nothing') }), unknownPath);

              const app = await open(root(onDemand), { useHash, address: address('notes') });
              app.tab.visit(address('workspace/tools+nothing'));
              await app.settled();
              assert.strictEqual(app.page, 'left[notes] right[]', 'the page from before');
              assert.strictEqual(app.failures.length, 1, 'one failure');
              assert.match(app.failures[0], unknownPath);

              // Nothing of that address is left in a viewport: the workspace opens when it is asked for.
              assert.strictEqual(await app.router.load('workspace/tools'), true);
              assert.strictEqual(app.page, 'left[workspace[one[tools] two[]]] right[]', 'page of the next navigation');
            });
          }

          it('leaves the page of the plain reading alone when the component for the reading of the syntax arrives after it', async function () {
            @customElement({ name: 'item-page', template: 'item ${id}' })
            class ItemInContext {
              public id: string = '';
              public readonly context: IRouteContext = resolve(IRouteContext);
              public loading(params: Params): void { this.id = params.id!; }
            }

            // A navigation strategy is asked for its component by every reading of an address. This one takes longer
            // for its second answer than for the others.
            let answers = 0;
            let late!: Promise<IModule>;
            const strategy = new NavigationStrategy(() => ++answers === 2 ? late = imported(ItemInContext, 20) : imported(ItemInContext));

            @route({ routes: [{ path: 'items/:id', component: strategy }] })
            @customElement({ name: 'app-root', template: twoViewports })
            class Root { }

            const app = await open(Root, { useHash, address: address('items/1') });
            // The syntax reads the item 7 next to a route that is not there, and asks the strategy for the second time.
            // The plain reading asks for the third time, and is on screen before the second answer is there.
            app.tab.visit(address('items/7+nothing'));
            await app.settled();
            assert.strictEqual(app.page, 'left[item 7+nothing] right[]');
            assert.strictEqual(answers, 3, 'answers of the strategy');

            await late;
            await new Promise(resolve => setTimeout(resolve));
            const item = CustomElement.for<ItemInContext>(app.host.querySelector('item-page')!).viewModel;
            assert.strictEqual(item.context.getRouteParameters().id, '7+nothing', 'route parameter of the page');
            assert.strictEqual(await app.router.load('items/8'), true);
            assert.strictEqual(app.page, 'left[item 8] right[]', 'page of the next navigation');
          });

          it('is not failed by a component for the reading of the syntax that does not arrive', async function () {
            // The page that answers for the plain path takes a moment to load.
            @customElement({ name: 'not-found', template: 'not found' })
            class NotFoundLater {
              public async loading(): Promise<void> { await new Promise(resolve => setTimeout(resolve, 40)); }
            }

            // Stands in for `() => import('./part')` where the module does not load.
            const failing = (() => new Promise<IModule>((_resolve, reject) => {
              setTimeout(() => { reject(new Error('the module of the part does not load')); }, 10);
            })) as unknown as RouteType;

            @route({ routes: [{ path: 'part', component: failing }, { path: 'not-found', component: NotFoundLater }], fallback: 'not-found' })
            @customElement({ name: 'archive-page', template: 'archive[<au-viewport></au-viewport>]' })
            class Archive { }

            @route({ routes: [{ path: 'archive', component: Archive }, { path: 'users', component: Users }, { path: 'reports', component: Reports }] })
            @customElement({ name: 'app-root', template: twoViewports })
            class Root { }

            const app = await open(Root, { useHash, address: address('reports') });
            // The syntax reads the part of the archive for one viewport, and for the other one a user in a viewport
            // that is not there. As a plain path, the address is the archive with a path below it that names no
            // route. Only the first reading asks for the part, and hears that it does not load when it was given up.
            app.tab.visit(address('archive/part+users/sam@nowhere'));
            await app.settled();
            assert.strictEqual(app.page, 'left[archive[not found]] right[]');
            assert.deepStrictEqual(app.failures, []);
          });
        });
      });

      // A request that a guard refused wrote no address. When the browser then announces the address of that request,
      // the router takes it for nothing new and does not ask the guard a second time. Whether an address repeats a
      // request is told by its text, whatever the syntax makes of that text.
      describe('an address that repeats a request which a guard has just refused', function () {
        let asked: number;

        @customElement({ name: 'members-page', template: 'members' })
        class Members {
          public canLoad(): boolean {
            ++asked;
            return false;
          }
        }

        @route({ routes: [{ path: 'reports', component: Reports }, { path: 'members', component: Members }] })
        @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
        class Root { }

        beforeEach(function () {
          asked = 0;
        });

        it('starts no navigation when the application had made the request', async function () {
          const app = await open(Root, { useHash, address: address('reports') });
          assert.strictEqual(await app.router.load('members'), false);

          app.tab.visit(address('members'));
          await app.settled();
          assert.strictEqual(asked, 1);
          assert.strictEqual(app.page, 'reports');
        });

        // In hash mode the router hears of a visit from `hashchange`, which a visit to the same address does not fire.
        if (!useHash) {
          it('starts no navigation when the request was the address at which the application started', async function () {
            const app = await open(Root, { useHash, address: address('members') });
            assert.strictEqual(asked, 1);

            app.tab.visit(address('members'));
            await app.settled();
            assert.strictEqual(asked, 1);
            assert.strictEqual(app.page, '');
          });
        }
      });

      describe('a string that the application writes', function () {
        it('stays a plain path, also where the address bar reads the same text with the syntax', async function () {
          const app = await open(Panes, { useHash });

          assert.strictEqual(await app.router.load('search/tea+notes'), true);
          assert.strictEqual(app.page, 'left[search tea+notes] right[]');

          await assert.rejects(() => app.router.load('reports@left+notes@right'), /AUR3401: Neither the route 'reports@left\+notes@right' matched/);
          await app.settled();
          assert.strictEqual(app.page, 'left[search tea+notes] right[]', 'the page from before');
        });
      });

      describe('the address that the router writes', function () {
        it('has the route of every viewport, in the order of the viewports', async function () {
          const app = await open(Panes, { useHash });
          // The instructions name the notes first. The address has the routes as the viewports come, because that is
          // how they are handed out when the address is opened: the first route to the first viewport that takes it.
          assert.strictEqual(await app.router.load([{ component: 'notes', viewport: 'right' }, { component: 'reports', viewport: 'left' }]), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports+notes'), 'address');
          assert.strictEqual(app.current.path, 'reports+notes', 'current route path');
          assert.strictEqual(app.current.url, rooted('reports+notes'), 'current route url');
          assert.deepStrictEqual(app.warnings, []);
          await reopen(Panes, app, useHash);

          // The same two routes, each in the other viewport.
          assert.strictEqual(await app.router.load([{ component: 'notes', viewport: 'left' }, { component: 'reports', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[notes] right[reports]');
          assert.strictEqual(app.tab.href, address('notes+reports'), 'address with the routes the other way round');
          assert.deepStrictEqual(app.warnings, []);
          await reopen(Panes, app, useHash);
        });

        it('names the viewport of a route where the place of the route among the others does not lead to it', async function () {
          const app = await open(Panes, { useHash });
          // Opened without a name, the notes go to the left viewport: it is the first that takes them.
          assert.strictEqual(await app.router.load({ component: 'notes', viewport: 'right' }), true);
          assert.strictEqual(app.page, 'left[] right[notes]');
          assert.strictEqual(app.tab.href, address('notes@right'), 'address');
          assert.strictEqual(app.current.path, 'notes@right', 'current route path');
          assert.deepStrictEqual(app.warnings, []);
          await reopen(Panes, app, useHash);
        });

        it('shows the routes of both viewports again on Back and Forward', async function () {
          const app = await open(Panes, { useHash });
          assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { component: 'notes', viewport: 'right' }]), true);
          // A path goes to a viewport as { path, viewport }.
          assert.strictEqual(await app.router.load({ path: 'search/tea', viewport: 'right' }), true);
          assert.strictEqual(app.page, 'left[] right[search tea]');
          assert.strictEqual(app.tab.href, address('search/tea@right'), 'address of the second page');

          app.tab.back();
          await app.settled();
          assert.strictEqual(app.tab.href, address('reports+notes'), 'address after Back');
          assert.strictEqual(app.page, 'left[reports] right[notes]', 'page after Back');

          app.tab.forward();
          await app.settled();
          assert.strictEqual(app.tab.href, address('search/tea@right'), 'address after Forward');
          assert.strictEqual(app.page, 'left[] right[search tea]', 'page after Forward');
          assert.strictEqual(app.tab.length, 3, 'history entries');
          assert.deepStrictEqual(app.failures, []);
        });

        it('names no viewport that the configuration of the route gives', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('notes'), true);
          assert.strictEqual(app.page, 'left[] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.deepStrictEqual(app.warnings, []);
          await reopen(Root, app, useHash);
        });

        it('percent-encodes the name of a viewport', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: 'main[<au-viewport name="main"></au-viewport>] side[<au-viewport name="side+bar"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load({ component: 'notes', viewport: 'side+bar' }), true);
          assert.strictEqual(app.page, 'main[] side[notes]');
          // Written as it is, the name would end at the plus, and 'bar' would be a route for the next viewport.
          assert.strictEqual(app.tab.href, address('notes@side%2Bbar'), 'address');
          await reopen(Root, app, useHash);
        });

        it('leaves out what the default of a viewport shows', async function () {
          @route({ routes: [{ path: 'home', component: Home }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default="home"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[home] right[]');
          // With nothing else to write, the address keeps the route that the default shows, as a plain path does.
          assert.strictEqual(app.tab.href, address('home'), 'address at the start');

          assert.strictEqual(await app.router.load({ component: 'notes', viewport: 'right' }), true);
          assert.strictEqual(app.page, 'left[home] right[notes]');
          // Home comes back without any text. So nothing stands in front of the notes, and they need their name.
          assert.strictEqual(app.tab.href, address('notes@right'), 'address');
          assert.deepStrictEqual(app.warnings, []);
          await reopen(Root, app, useHash);
        });

        it('groups the routes of the sibling viewports below a route in parentheses', async function () {
          const app = await open(Desk, { useHash });
          // The routes below the workspace are given as objects. Earlier versions wrote 'workspace/tools@two+notes@one'
          // for this, which reads as the notes next to the workspace.
          assert.strictEqual(await app.router.load({ component: 'workspace', children: [{ component: 'tools', viewport: 'two' }, { component: 'notes', viewport: 'one' }] }), true);
          assert.strictEqual(app.page, 'left[workspace[one[notes] two[tools]]] right[]');
          assert.strictEqual(app.tab.href, address('workspace/(notes+tools)'), 'address');
          assert.strictEqual(app.current.path, 'workspace/(notes+tools)', 'current route path');
          assert.deepStrictEqual(app.warnings, []);
          await reopen(Desk, app, useHash);

          // One route below the workspace needs no parentheses, with or without the name of its viewport.
          assert.strictEqual(await app.router.load([
            { component: 'reports', viewport: 'left' },
            { component: 'workspace', viewport: 'right', children: [{ component: 'tools', viewport: 'two' }] },
          ]), true);
          assert.strictEqual(app.page, 'left[reports] right[workspace[one[] two[tools]]]');
          assert.strictEqual(app.tab.href, address('reports+workspace/tools@two'), 'address with a route next to the workspace');
          await reopen(Desk, app, useHash);

          // The name of a viewport stands behind the route that is in it, in front of what is below that route.
          assert.strictEqual(await app.router.load({ component: 'workspace', viewport: 'right', children: [{ component: 'notes', viewport: 'one' }, { component: 'tools', viewport: 'two' }] }), true);
          assert.strictEqual(app.page, 'left[] right[workspace[one[notes] two[tools]]]');
          assert.strictEqual(app.tab.href, address('workspace@right/(notes+tools)'), 'address with the workspace in the right viewport');
          assert.deepStrictEqual(app.warnings, []);
          await reopen(Desk, app, useHash);
        });

        it('has no text for the route with the empty path that the default of a viewport shows', async function () {
          @route({ routes: [{ path: '', component: Home }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          // Earlier versions wrote '/+' for this page, and '/notes@right+' for the one below. Neither is an expression
          // of the syntax, so neither could be opened again.
          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[home] right[home]');
          assert.strictEqual(app.tab.href, address(''), 'address at the start');
          await reopen(Root, app, useHash);

          assert.strictEqual(await app.router.load({ component: 'notes', viewport: 'right' }), true);
          assert.strictEqual(app.page, 'left[home] right[notes]');
          assert.strictEqual(app.tab.href, address('notes@right'), 'address');
          assert.deepStrictEqual(app.warnings, []);
          await reopen(Root, app, useHash);
        });

        it('leaves out the route with the empty path where nothing shows it again, and says so', async function () {
          @route({ routes: [{ path: '', component: Home }, { path: 'about', component: About }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right" default="notes"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[home] right[notes]');

          // The syntax has no text for a route with the empty path: a part of an address needs a name in front of
          // the name of its viewport. The right viewport shows the notes when nothing is said about it.
          assert.strictEqual(await app.router.load(['about', { component: Home, viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[about] right[home]');
          assert.strictEqual(app.tab.href, address('about'), 'address');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/about', shownByTheEmptyRoutePath('right', 'app-root', 'home-page'))]);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[about] right[notes]', 'reopened page');
          assert.deepStrictEqual(reopened.warnings, []);
        });

        describe('at a route with the empty path', function () {
          // A layout that the root shows without any text in the address.
          @route({ routes: [{ path: 'notes', component: Notes }, { path: 'tools', component: Tools }] })
          @customElement({ name: 'lay-out', template: 'layout[one[<au-viewport name="one"></au-viewport>] two[<au-viewport name="two"></au-viewport>]]' })
          class Layout { }

          it('is a plain path below that route, and the router says what that leaves out', async function () {
            @route({ routes: [{ path: '', component: Layout }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }

            const app = await open(Root, { useHash });
            assert.strictEqual(app.page, 'layout[one[] two[]]');

            // The syntax finds a route with the empty path through the path of a route below it. Two routes below it
            // would be read as two layouts, and a viewport name behind one of them as the name of a viewport of the
            // root. So the address has one route for each level there, without a name.
            assert.strictEqual(await app.router.load({ component: Layout, children: [{ component: 'notes', viewport: 'one' }, { component: 'tools', viewport: 'two' }] }), true);
            assert.strictEqual(app.page, 'layout[one[notes] two[tools]]');
            assert.strictEqual(app.tab.href, address('notes'), 'address');
            assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/notes', belowTheEmptyRoutePath('two', 'app-root/lay-out', 'tools-panel'))]);

            const reopened = await open(Root, { useHash, address: app.tab.href });
            assert.strictEqual(reopened.page, 'layout[one[notes] two[]]', 'reopened page');
            assert.deepStrictEqual(reopened.warnings, []);
          });

          it('has that route where its place leads to its viewport, and leaves it out where only a name would', async function () {
            @route({ routes: [{ path: '', component: Layout }, { path: 'reports', component: Reports }] })
            @customElement({ name: 'app-root', template: twoViewports })
            class Root { }

            const app = await open(Root, { useHash });
            assert.strictEqual(app.page, 'left[layout[one[] two[]]] right[layout[one[] two[]]]');

            // Behind the reports, the path of the notes leads to the layout in the right viewport.
            assert.strictEqual(await app.router.load(['reports', { component: Layout, children: ['notes'] }]), true);
            assert.strictEqual(app.page, 'left[reports] right[layout[one[notes] two[]]]');
            assert.strictEqual(app.tab.href, address('reports+notes'), 'address');
            assert.deepStrictEqual(app.warnings, []);
            await reopen(Root, app, useHash);

            // Without the reports it leads to the layout in the left viewport, and the layout has no text that a
            // viewport name could stand behind.
            assert.strictEqual(await app.router.load({ component: Layout, viewport: 'right', children: ['notes'] }), true);
            assert.strictEqual(app.page, 'left[layout[one[] two[]]] right[layout[one[notes] two[]]]');
            assert.strictEqual(app.tab.href, address(''), 'address without the reports');
            assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/', shownByTheEmptyRoutePath('right', 'app-root', 'lay-out'))]);
          });
        });

        // Two viewports that no name tells apart: both have none, or both have the same. The warning tells the two
        // cases apart.
        for (const [what, name, attribute, unnamed] of [
          ['no name', 'default', '', withoutAName],
          ['the name of the viewport before it', 'pane', ' name="pane"', withTheNameOfAnEarlierViewport],
        ] as const) {
          it(`leaves out a route in a viewport that has ${what}, where its place does not lead back to it, and says so`, async function () {
            @route({ routes: [{ path: 'home', component: Home }, { path: 'notes', component: Notes }] })
            @customElement({ name: 'app-root', template: `one[<au-viewport${attribute} default="home"></au-viewport>] two[<au-viewport${attribute}></au-viewport>]` })
            class Root { }

            const app = await open(Root, { useHash });
            assert.strictEqual(await app.router.load(['home', 'notes']), true);
            assert.strictEqual(app.page, 'one[home] two[notes]');
            // Home comes back without any text, so the notes would be the first route of the address, and go to the
            // first viewport. Nothing that the address could say about their own viewport leads past the first one.
            assert.strictEqual(app.tab.href, address('home'), 'address');
            assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/home', unnamed(name, 'app-root', 'notes-panel'))]);

            const reopened = await open(Root, { useHash, address: app.tab.href });
            assert.strictEqual(reopened.page, 'one[home] two[]', 'reopened page');
          });
        }

        it('takes the name of a viewport without a name for no name', async function () {
          // The route is configured for the side viewport, and the instruction puts it into the first one, which has
          // no name. Without a name in the address the notes go where their route says, and 'default' is no name that
          // an address could have: it stands for any viewport.
          @route({ routes: [{ path: 'notes', component: Notes, viewport: 'side' }] })
          @customElement({ name: 'app-root', template: 'main[<au-viewport></au-viewport>] side[<au-viewport name="side"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load({ component: 'notes', viewport: 'default' }), true);
          assert.strictEqual(app.page, 'main[notes] side[]');
          assert.strictEqual(app.tab.href, address(''), 'address');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/', keptByRouteConfiguration('default', 'app-root', 'notes-panel'))]);
        });

        it('percent-encodes in a parameter value every character that the syntax reads', async function () {
          const app = await open(Panes, { useHash });
          // The value of a parameter that was given by itself. `encodeURIComponent` leaves these five characters.
          const id = 'a(b)!\'~';
          const targets: NavigationInstruction[] = [{ component: 'item', params: { id }, viewport: 'left' }, { component: 'notes', viewport: 'right' }];
          assert.strictEqual(await app.router.load(targets), true);
          assert.strictEqual(app.page, `left[item ${id}] right[notes]`);
          assert.strictEqual(app.tab.href, address('items/a%28b%29%21%27%7E+notes'), 'address');
          assert.strictEqual(app.current.path, 'items/a%28b%29%21%27%7E+notes', 'current route path');
          assert.strictEqual(await app.router.generatePath(targets), rooted('items/a%28b%29%21%27%7E@left+notes@right'), 'generated path');
          await reopen(Panes, app, useHash);

          // A value that came in with a plain path has all of them as they were typed.
          assert.strictEqual(await app.router.load('search/tea+notes@home;x=1,2&3'), true);
          assert.strictEqual(app.page, 'left[search tea+notes@home;x=1,2&3] right[]');
          assert.strictEqual(app.tab.href, address('search/tea%2Bnotes%40home%3Bx%3D1%2C2%263'), 'address of a plain path');
          assert.deepStrictEqual(app.warnings, []);
          await reopen(Panes, app, useHash);
        });

        it('writes the path of a route as it stands where the route itself has a character of the syntax in its path', async function () {
          @route({
            routes: [
              { path: 'q&a/:id', component: Item },
              { path: 'wiki(en)/:id', component: Item },
              { path: 'wiki', component: About },
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          // Percent-encoded, the text of a route would no longer be the path of that route, so such a path is written
          // as it stands, with the values in it. The syntax has no place for an ampersand: this path is no expression
          // of the syntax, and is read as the plain path that it is.
          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('q&a/x(y)'), true);
          assert.strictEqual(app.page, 'item x(y)');
          assert.strictEqual(app.tab.href, address('q&a/x(y)'), 'address');
          await reopen(Root, app, useHash);

          // In this path the syntax reads the route 'wiki' with a parameter list, and a route 'x' below it. The
          // application has the first and not the second, so the address is opened as the plain path that it is as
          // well.
          assert.strictEqual(await app.router.load('wiki(en)/x(y)'), true);
          assert.strictEqual(app.page, 'item x(y)');
          assert.strictEqual(app.tab.href, address('wiki(en)/x(y)'), 'address with parentheses in the text of the route');
          await reopen(Root, app, useHash);
        });

        it('does not lead back to a route whose own path the syntax reads as other routes of the application', async function () {
          // For the syntax, the path of the summary is the reports next to the notes, and both are routes here.
          @route({
            routes: [
              { path: 'reports', component: Reports },
              { path: 'notes', component: Notes },
              { path: 'reports+notes', component: Summary },
            ],
          })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('reports+notes'), true);
          assert.strictEqual(app.page, 'left[summary] right[]');
          assert.strictEqual(app.tab.href, address('reports+notes'), 'address');

          // An address is read with the syntax first, and what the syntax reads in this one is there. So the address
          // of the summary does not lead back to it: the text of a route cannot be spelled in another way, as a
          // value can.
          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[reports] right[notes]', 'reopened page');
          assert.strictEqual(reopened.tab.href, app.tab.href, 'reopened address');
          assert.deepStrictEqual(reopened.failures, []);
        });

        // The component of a route can be a module that is still to be imported when the address is opened. Such a
        // route takes its viewport when the module has arrived, and the routes behind it in the address do not wait
        // for that. So its place in the address stands for no viewport while they are placed.
        describe('for a page with a route whose component is loaded on demand', function () {
          /**
           * The pages of one application. Every application gets classes of its own: the router keeps the routes of
           * a class, with what it has loaded for them, also for the next application of the same process, and a new
           * tab has loaded nothing.
           */
          function pages() {
            @customElement({ name: 'reports-page', template: 'reports' })
            class Reports { }

            @customElement({ name: 'notes-panel', template: 'notes' })
            class Notes { }

            @customElement({ name: 'tools-panel', template: 'tools' })
            class Tools { }

            return { Reports, Notes, Tools };
          }

          // The forms in which a route configuration names such a component.
          const forms: [form: string, onDemand: (page: Class<object>) => Routeable][] = [
            ...imports,
            // A navigation strategy picks its component when its route is matched. Nothing tells what it will pick
            // when the address is opened, so it counts as loaded on demand whatever it picked for this page.
            ['a navigation strategy that has the component at hand', page => new NavigationStrategy(() => page as RouteType)],
          ];
          for (const [form, onDemand] of forms) {
            it(`names the viewport of a route behind a route whose component is ${form}`, async function () {
              const root = () => {
                const { Reports, Notes } = pages();

                @route({ routes: [{ path: 'reports', component: onDemand(Reports) }, { path: 'notes', component: Notes }] })
                @customElement({ name: 'app-root', template: twoViewports })
                class Root { }

                return Root;
              };

              const app = await open(root(), { useHash });
              assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { component: 'notes', viewport: 'right' }]), true);
              assert.strictEqual(app.page, 'left[reports] right[notes]');
              // Without the name, the notes would take the left viewport while the reports are still on their way.
              assert.strictEqual(app.tab.href, address('reports+notes@right'), 'address');
              assert.strictEqual(app.current.path, 'reports+notes@right', 'current route path');
              assert.deepStrictEqual(app.warnings, []);
              await reopen(root(), app, useHash);

              // An address of an earlier version keeps the name that is needed.
              const old = await open(root(), { useHash, address: address('reports@left+notes@right') });
              assert.strictEqual(old.page, 'left[reports] right[notes]', 'page that the old address opens');
              assert.strictEqual(old.tab.href, address('reports+notes@right'), 'address that replaces the old one');
              await reopen(root(), old, useHash);
            });
          }

          it('is needed: without the name, the routes of an address are placed in the order in which their components arrive', async function () {
            const root = () => {
              const { Reports, Notes } = pages();

              @route({ routes: [{ path: 'reports', component: importing(Reports) }, { path: 'notes', component: Notes }] })
              @customElement({ name: 'app-root', template: twoViewports })
              class Root { }

              return Root;
            };

            // Earlier versions wrote this address for the reports in the left and the notes in the right viewport.
            // The notes are placed while the reports are still on their way, and take the first viewport.
            const app = await open(root(), { useHash, address: address('reports+notes') });
            assert.strictEqual(app.page, 'left[notes] right[reports]');
            assert.strictEqual(app.tab.href, address('notes+reports'), 'address');
            await reopen(root(), app, useHash);
          });

          it('names no viewport where that route is the last one', async function () {
            const root = () => {
              const { Reports, Notes } = pages();

              @route({ routes: [{ path: 'reports', component: importing(Reports) }, { path: 'notes', component: Notes }] })
              @customElement({ name: 'app-root', template: twoViewports })
              class Root { }

              return Root;
            };

            const app = await open(root(), { useHash });
            assert.strictEqual(await app.router.load([{ component: 'notes', viewport: 'left' }, { component: 'reports', viewport: 'right' }]), true);
            assert.strictEqual(app.page, 'left[notes] right[reports]');
            // The reports arrive when the notes are in the left viewport, and take the next one.
            assert.strictEqual(app.tab.href, address('notes+reports'), 'address');
            assert.deepStrictEqual(app.warnings, []);
            await reopen(root(), app, useHash);
          });

          it('names no viewport behind that route where the configuration of the route gives it', async function () {
            const root = () => {
              const { Reports, Notes } = pages();

              @route({ routes: [{ path: 'reports', component: importing(Reports) }, { path: 'notes', component: Notes, viewport: 'right' }] })
              @customElement({ name: 'app-root', template: twoViewports })
              class Root { }

              return Root;
            };

            const app = await open(root(), { useHash });
            assert.strictEqual(await app.router.load(['reports', 'notes']), true);
            assert.strictEqual(app.page, 'left[reports] right[notes]');
            // The notes go where their route says, whether the left viewport is filled by then or not.
            assert.strictEqual(app.tab.href, address('reports+notes'), 'address');
            assert.deepStrictEqual(app.warnings, []);
            await reopen(root(), app, useHash);
          });

          for (const [first, reportsAfter, notesAfter] of [['the first', 0, 20], ['the second', 20, 0]] as const) {
            it(`names the viewport of the second of two such routes, where ${first} arrives first`, async function () {
              const root = () => {
                const { Reports, Notes } = pages();

                @route({ routes: [{ path: 'reports', component: importing(Reports, reportsAfter) }, { path: 'notes', component: importing(Notes, notesAfter) }] })
                @customElement({ name: 'app-root', template: twoViewports })
                class Root { }

                return Root;
              };

              const app = await open(root(), { useHash });
              assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { component: 'notes', viewport: 'right' }]), true);
              assert.strictEqual(app.page, 'left[reports] right[notes]');
              // The first of them needs no name: with the second one named, only the left viewport is left for it.
              assert.strictEqual(app.tab.href, address('reports+notes@right'), 'address');
              assert.deepStrictEqual(app.warnings, []);
              await reopen(root(), app, useHash);
            });
          }

          it('names the viewport of a route behind that route, and of none in front of it', async function () {
            const root = () => {
              const { Reports, Notes, Tools } = pages();

              @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: importing(Notes) }, { path: 'tools', component: Tools }] })
              @customElement({ name: 'app-root', template: 'one[<au-viewport name="one"></au-viewport>] two[<au-viewport name="two"></au-viewport>] three[<au-viewport name="three"></au-viewport>]' })
              class Root { }

              return Root;
            };

            const app = await open(root(), { useHash });
            assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'one' }, { component: 'notes', viewport: 'two' }, { component: 'tools', viewport: 'three' }]), true);
            assert.strictEqual(app.page, 'one[reports] two[notes] three[tools]');
            // The reports are in their viewport when the tools are placed, and the notes are not.
            assert.strictEqual(app.tab.href, address('reports+notes+tools@three'), 'address');
            assert.deepStrictEqual(app.warnings, []);
            await reopen(root(), app, useHash);
          });

          it('names the viewport of a route behind that route among the routes below a route', async function () {
            const root = () => {
              const { Notes, Tools } = pages();

              @route({ routes: [{ path: 'notes', component: importing(Notes) }, { path: 'tools', component: Tools }] })
              @customElement({ name: 'work-space', template: 'workspace[one[<au-viewport name="one"></au-viewport>] two[<au-viewport name="two"></au-viewport>]]' })
              class Workspace { }

              @route({ routes: [{ path: 'workspace', component: Workspace }] })
              @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
              class Root { }

              return Root;
            };

            const app = await open(root(), { useHash });
            assert.strictEqual(await app.router.load({ component: 'workspace', children: [{ component: 'notes', viewport: 'one' }, { component: 'tools', viewport: 'two' }] }), true);
            assert.strictEqual(app.page, 'workspace[one[notes] two[tools]]');
            assert.strictEqual(app.tab.href, address('workspace/(notes+tools@two)'), 'address');
            assert.deepStrictEqual(app.warnings, []);
            await reopen(root(), app, useHash);
          });

          it('leaves out a route behind that route in a viewport that has no name of its own, and says so', async function () {
            const root = () => {
              const { Reports, Notes } = pages();

              @route({ routes: [{ path: 'reports', component: importing(Reports) }, { path: 'notes', component: Notes }] })
              @customElement({ name: 'app-root', template: 'one[<au-viewport></au-viewport>] two[<au-viewport></au-viewport>]' })
              class Root { }

              return Root;
            };

            const app = await open(root(), { useHash });
            // Once the reports are loaded, they are placed in the order of the instructions.
            assert.strictEqual(await app.router.load('reports'), true);
            assert.strictEqual(await app.router.load(['reports', 'notes']), true);
            assert.strictEqual(app.page, 'one[reports] two[notes]');
            // Opened from an address, the notes would take the first viewport before the reports. Nothing that the
            // address could say about their own viewport leads past the first one.
            assert.strictEqual(app.tab.href, address('reports'), 'address');
            assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/reports', withoutAName('default', 'app-root', 'notes-panel'))]);

            const reopened = await open(root(), { useHash, address: app.tab.href });
            assert.strictEqual(reopened.page, 'one[reports] two[]', 'reopened page');
            assert.deepStrictEqual(reopened.warnings, []);
          });

          // Such a component is in place before any route of the address is looked up, or as soon as its route is.
          for (const [form, routeOf] of [
            ['the promise of a module that stands in the list of routes by itself', (page: Class<object>) => imported(Route.configure('reports', page))],
            ['a factory that has the component at hand', (page: Class<object>) => ({ path: 'reports', component: () => page as RouteType })],
          ] as const) {
            it(`keeps the place of a route behind a route whose component is ${form}`, async function () {
              const root = () => {
                const { Reports, Notes } = pages();

                @route({ routes: [routeOf(Reports), { path: 'notes', component: Notes }] })
                @customElement({ name: 'app-root', template: twoViewports })
                class Root { }

                return Root;
              };

              const app = await open(root(), { useHash });
              assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { component: 'notes', viewport: 'right' }]), true);
              assert.strictEqual(app.page, 'left[reports] right[notes]');
              assert.strictEqual(app.tab.href, address('reports+notes'), 'address');
              assert.deepStrictEqual(app.warnings, []);
              await reopen(root(), app, useHash);
            });
          }
        });

        // The syntax asks no fallback when it reads an address. An address with a part that names no route is read as
        // the plain path that it is, and what the syntax wrote next to that part would be gone. So the address of a
        // page in which a fallback answered is a plain path as a whole: one route for each level, and no viewport name.
        describe('for a page in which a fallback answered', function () {
          @route({
            routes: [
              { path: 'reports', component: Reports },
              { path: 'notes', component: Notes },
              { id: 'item', path: 'items/:id', component: Item },
              { path: 'not-found', component: NotFound },
            ],
            fallback: 'not-found',
          })
          @customElement({ name: 'app-root', template: twoViewports })
          class PanesWithFallback { }

          it('is a plain path with the part that names no route, and the router says what that leaves out', async function () {
            const app = await open(PanesWithFallback, { useHash });
            assert.strictEqual(await app.router.load(['nowhere', { component: 'notes', viewport: 'right' }]), true);
            assert.strictEqual(app.page, 'left[not found] right[notes]');
            assert.strictEqual(app.tab.href, address('nowhere'), 'address');
            assert.strictEqual(app.current.path, 'nowhere', 'current route path');
            assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/nowhere', onAPageWithAFallback('right', 'app-root', 'notes-panel', 'nowhere'))]);

            // The address leads back to the page that it has.
            const reopened = await open(PanesWithFallback, { useHash, address: app.tab.href });
            assert.strictEqual(reopened.page, 'left[not found] right[]', 'reopened page');
            assert.strictEqual(reopened.tab.href, app.tab.href, 'reopened address');
            assert.deepStrictEqual(reopened.failures, []);
            assert.deepStrictEqual(reopened.warnings, []);
          });

          it('is the plain path of the page also where that part is in a later viewport, and has no room for the part', async function () {
            const app = await open(PanesWithFallback, { useHash });
            // A fallback answers for a path that matches no route. An object sends such a path to a viewport as
            // { path, viewport }; an object that names a route is never answered by a fallback.
            assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { path: 'nowhere', viewport: 'right' }]), true);
            assert.strictEqual(app.page, 'left[reports] right[not found]');
            assert.strictEqual(app.tab.href, address('reports'), 'address');
            assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/reports', onAPageWithAFallback('right', 'app-root', 'not-found', 'nowhere'))]);

            const reopened = await open(PanesWithFallback, { useHash, address: app.tab.href });
            assert.strictEqual(reopened.page, 'left[reports] right[]', 'reopened page');
            assert.strictEqual(reopened.tab.href, app.tab.href, 'reopened address');

            // An address without that part is read with the syntax when it is opened, so the value of a parameter is
            // still written as the syntax reads it back.
            assert.strictEqual(await app.router.load([{ component: 'item', params: { id: 'a(b)' }, viewport: 'left' }, { path: 'nowhere', viewport: 'right' }]), true);
            assert.strictEqual(app.page, 'left[item a(b)] right[not found]');
            assert.strictEqual(app.tab.href, address('items/a%28b%29'), 'address with a parameter value');
            const withValue = await open(PanesWithFallback, { useHash, address: app.tab.href });
            assert.strictEqual(withValue.page, 'left[item a(b)] right[]', 'reopened page with a parameter value');
            assert.strictEqual(withValue.tab.href, app.tab.href, 'reopened address with a parameter value');
          });

          it('has the part that names no route percent-encoded where the syntax would read something into it', async function () {
            const app = await open(PanesWithFallback, { useHash });
            // As it stands, this text is the reports in the right viewport for the syntax when the address is opened.
            assert.strictEqual(await app.router.load('reports@right'), true);
            assert.strictEqual(app.page, 'left[not found] right[]');
            assert.strictEqual(app.tab.href, address('reports%40right'), 'address');
            assert.strictEqual(app.current.path, 'reports%40right', 'current route path');
            assert.deepStrictEqual(app.warnings, []);
            await reopen(PanesWithFallback, app, useHash);

            // And this one is two routes.
            assert.strictEqual(await app.router.load('reports+notes'), true);
            assert.strictEqual(app.page, 'left[not found] right[]');
            assert.strictEqual(app.tab.href, address('reports%2Bnotes'), 'address of a text with a plus');
            await reopen(PanesWithFallback, app, useHash);
          });

          it('hands a fallback function the whole text of a string, and the percent-encoded text of the URL when that URL is opened again', async function () {
            const asked: string[] = [];
            @route({
              routes: [
                { path: 'reports', component: Reports },
                { path: 'notes', component: Notes },
                { path: 'not-found', component: NotFound },
              ],
              fallback(instruction: IViewportInstruction): string {
                asked.push((instruction.component as ITypedNavigationInstruction_string).value);
                return 'not-found';
              },
            })
            @customElement({ name: 'app-root', template: twoViewports })
            class Root { }

            const app = await open(Root, { useHash });
            // A string is a path: '@right' names no viewport, and the fallback shows in the first one.
            assert.strictEqual(await app.router.load('reports@right'), true);
            assert.strictEqual(app.page, 'left[not found] right[]');
            assert.deepStrictEqual(asked, ['reports@right']);
            assert.strictEqual(app.tab.href, address('reports%40right'), 'URL');

            asked.length = 0;
            const reopened = await open(Root, { useHash, address: app.tab.href });
            assert.strictEqual(reopened.page, 'left[not found] right[]', 'reopened page');
            assert.deepStrictEqual(asked, ['reports%40right'], 'what the function gets for the reopened URL');
          });

          it('is a plain path as a whole where the fallback answered below a route', async function () {
            @route({ routes: [{ path: 'not-found', component: NotFound }], fallback: 'not-found' })
            @customElement({ name: 'work-space', template: 'workspace[<au-viewport></au-viewport>]' })
            class Workspace { }

            @route({ routes: [{ path: 'workspace', component: Workspace }, { path: 'reports', component: Reports }] })
            @customElement({ name: 'app-root', template: twoViewports })
            class Root { }

            const app = await open(Root, { useHash });
            assert.strictEqual(await app.router.load(['workspace/nowhere', { component: 'reports', viewport: 'right' }]), true);
            assert.strictEqual(app.page, 'left[workspace[not found]] right[reports]');
            // The reports are no neighbours of the part that names no route. They are left out all the same: the
            // address is read as one plain path from its first character on.
            assert.strictEqual(app.tab.href, address('workspace/nowhere'), 'address');
            assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/workspace/nowhere', onAPageWithAFallback('right', 'app-root', 'reports-page', 'nowhere'))]);

            const reopened = await open(Root, { useHash, address: app.tab.href });
            assert.strictEqual(reopened.page, 'left[workspace[not found]] right[]', 'reopened page');
            assert.strictEqual(reopened.tab.href, app.tab.href, 'reopened address');
            assert.deepStrictEqual(reopened.failures, []);
          });

          it('is a plain path as well where the fallback is the one of a viewport', async function () {
            @route({ routes: [{ path: 'notes', component: Notes }, { path: 'not-found', component: NotFound }] })
            @customElement({ name: 'app-root', template: 'main[<au-viewport fallback="not-found"></au-viewport>] side[<au-viewport name="side"></au-viewport>]' })
            class Root { }

            const app = await open(Root, { useHash });
            assert.strictEqual(await app.router.load(['nowhere', { component: 'notes', viewport: 'side' }]), true);
            assert.strictEqual(app.page, 'main[not found] side[notes]');
            assert.strictEqual(app.tab.href, address('nowhere'), 'address');
            assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/nowhere', onAPageWithAFallback('side', 'app-root', 'notes-panel', 'nowhere'))]);

            const reopened = await open(Root, { useHash, address: app.tab.href });
            assert.strictEqual(reopened.page, 'main[not found] side[]', 'reopened page');
            assert.strictEqual(reopened.tab.href, app.tab.href, 'reopened address');
            assert.deepStrictEqual(reopened.failures, []);
          });

          it('is a plain path as well where the fallback answered for what the default of a viewport names', async function () {
            @route({ routes: [{ path: 'not-found', component: NotFound }], fallback: 'not-found' })
            @customElement({ name: 'work-space', template: 'workspace[<au-viewport default="welcome"></au-viewport>]' })
            class Workspace { }

            @route({ routes: [{ path: 'workspace', component: Workspace }, { path: 'notes', component: Notes }] })
            @customElement({ name: 'app-root', template: twoViewports })
            class Root { }

            // The address keeps the route that a default shows where nothing else is written at its level, as a plain
            // path does. Here that is a part that names no route.
            const app = await open(Root, { useHash, address: address('workspace@left+notes@right') });
            assert.strictEqual(app.page, 'left[workspace[not found]] right[notes]');
            assert.strictEqual(app.tab.href, address('workspace/welcome'), 'address');
            assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/workspace/welcome', onAPageWithAFallback('right', 'app-root', 'notes-panel', 'welcome'))]);

            const reopened = await open(Root, { useHash, address: app.tab.href });
            assert.strictEqual(reopened.page, 'left[workspace[not found]] right[]', 'reopened page');
            assert.strictEqual(reopened.tab.href, app.tab.href, 'reopened address');
            assert.deepStrictEqual(reopened.failures, []);
          });
        });
      });

      describe('an address in the syntax that the browser brings', function () {
        it('is replaced by the address that the router writes for the page, in the same history entry', async function () {
          const app = await open(Panes, { useHash, address: address('reports@left+notes@right') });
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          // The viewports follow from the order of the routes, so the names go.
          assert.strictEqual(app.tab.href, address('reports+notes'), 'address');
          assert.strictEqual(app.tab.length, 1, 'history entries');
          assert.deepStrictEqual(app.navigations, ['api']);
          assert.deepStrictEqual(app.warnings, []);

          // A name that is needed stays.
          const named = await open(Panes, { useHash, address: address('notes@right') });
          assert.strictEqual(named.tab.href, address('notes@right'), 'address with a name that is needed');

          // A parameter list becomes the path of its route, and the query of the address stays.
          const withParameters = await open(Panes, { useHash, address: address('reports@left+item(id=7)@right?sort=date') });
          assert.strictEqual(withParameters.page, 'left[reports] right[item 7]');
          assert.strictEqual(withParameters.tab.href, address('reports+items/7?sort=date'), 'address of a parameter list');
        });

        it('is replaced as well when the browser goes to it while the application runs', async function () {
          const app = await open(Panes, { useHash });

          app.tab.visit(address('notes@left+reports@right'));
          await app.settled();
          assert.strictEqual(app.page, 'left[notes] right[reports]');
          assert.strictEqual(app.tab.href, address('notes+reports'), 'address');
          // The entry of the visit was rewritten. No entry was added, and no navigation was needed for it.
          assert.strictEqual(app.tab.length, 2, 'history entries');
          assert.deepStrictEqual(app.navigations, ['api', useHash ? 'hashchange' : 'popstate']);

          app.tab.back();
          await app.settled();
          assert.strictEqual(app.page, 'left[] right[]', 'page after Back');
          assert.strictEqual(app.tab.href, address(''), 'address after Back');
        });

        it('keeps a parameter list that no route takes', async function () {
          // The segment is the path of the route here, and not its id, so the route has no place for the parameter.
          @route({ routes: [{ id: 'overview', path: 'reports', component: Reports }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const app = await open(Root, { useHash, address: address('reports(year=2024)') });
          assert.strictEqual(app.page, 'reports');
          assert.strictEqual(app.tab.href, address('reports(year=2024)'), 'address');
          assert.deepStrictEqual(app.warnings, []);
        });

        it('loses the name of the one viewport of an application', async function () {
          @route({ routes: [{ path: 'about', component: About }] })
          @customElement({ name: 'app-root', template: '<au-viewport name="main"></au-viewport>' })
          class Root { }

          const app = await open(Root, { useHash, address: address('about@main') });
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.tab.href, address('about'), 'address');
          assert.strictEqual(app.tab.length, 1, 'history entries');
        });
      });

      describe('a link and a generated path', function () {
        it('have every route that they were asked for, and the viewports as the instructions name them', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: `<a load.bind="paths"></a><a load.bind="named"></a>${twoViewports}` })
          class Root {
            public readonly paths: NavigationInstruction[] = ['reports', 'notes'];
            public readonly named: NavigationInstruction[] = [{ component: 'notes', viewport: 'right' }, { component: 'reports', viewport: 'left' }];
          }

          const app = await open(Root, { useHash });
          const root = CustomElement.for<Root>(app.host).viewModel;
          const [paths, named] = Array.from(app.host.querySelectorAll('a'));
          assert.strictEqual(paths.href, address('reports+notes'), 'href of two paths');
          assert.strictEqual(await app.router.generatePath(root.paths), rooted('reports+notes'), 'generated path of two paths');
          // Instructions have the names of viewports and not the viewports. Nothing tells in which order those come,
          // or whether a name is needed, so the instructions are written as they are.
          assert.strictEqual(named.href, address('notes@right+reports@left'), 'href of two instructions that name their viewports');
          assert.strictEqual(await app.router.generatePath(root.named), rooted('notes@right+reports@left'), 'generated path of those instructions');
          assert.deepStrictEqual(app.warnings, []);

          // The click loads both routes. The address is written for the page, where the viewports are known.
          named.click();
          await app.settled();
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports+notes'), 'address after the click');

          // Opened in a new tab, the link shows the same page.
          const opened = await open(Root, { useHash, address: named.href });
          assert.strictEqual(opened.page, 'left[reports] right[notes]', 'page that the href opens');
          assert.strictEqual(opened.tab.href, address('reports+notes'), 'address that the href ends at');
        });

        it('without the syntax a link to two routes says what its href leaves out and names the registration; with that registration the href has both routes', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: `<a load.bind="paths"></a>${twoViewports}` })
          class Root {
            public readonly paths: NavigationInstruction[] = ['reports', 'notes'];
          }
          const router = RouterConfiguration.customize({ useUrlFragmentHash: useHash });

          const plain = await open(Root, { useHash, registrations: [router] });
          assert.strictEqual(plain.host.querySelector('a')!.href, address('reports'), 'href without the syntax');
          assert.deepStrictEqual(plain.warnings, [
            'AUR3411: The path \'reports\' leaves out \'notes\': a path has room for one route at each level of nested viewports. A click on a link still loads every one of these routes; the href of that link, like a path from generatePath, opens only \'reports\'. Register LegacyUrlSyntax (an export of \'@aurelia/router\') along with RouterConfiguration to write the routes of sibling viewports into the URL.',
          ]);

          const registered = await open(Root, { useHash, registrations: [router, LegacyUrlSyntax] });
          assert.strictEqual(registered.host.querySelector('a')!.href, address('reports+notes'), 'href with the syntax');
          assert.deepStrictEqual(registered.warnings, []);
        });

        it('group the routes of sibling viewports behind the route of the page that asks for them', async function () {
          const app = await open(Desk, { useHash });
          assert.strictEqual(await app.router.load('workspace'), true);
          const workspace = CustomElement.for<Workspace>(app.host.querySelector('work-space')!).viewModel;
          const link = app.host.querySelector('a')!;

          // Earlier versions wrote 'workspace/notes+tools' for this link, which reads as the tools next to the workspace.
          assert.strictEqual(link.href, address('workspace/(notes+tools)'), 'href');
          assert.strictEqual(await workspace.context.generateRootedPath(workspace.both), rooted('workspace/(notes+tools)'), 'IRouteContext.generateRootedPath');
          assert.strictEqual(await app.router.generatePath({ component: 'workspace', children: workspace.both }), rooted('workspace/(notes+tools)'), 'IRouter.generatePath');
          // A path that is relative to the workspace has no route in front of it.
          assert.strictEqual(await workspace.contextRouter.generatePath(workspace.both), 'notes+tools', 'IContextRouter.generatePath');
          assert.strictEqual(await workspace.context.generateRelativePath(workspace.both), 'notes+tools', 'IRouteContext.generateRelativePath');
          assert.deepStrictEqual(app.warnings, []);

          link.click();
          await app.settled();
          assert.strictEqual(app.page, 'left[workspace[one[notes] two[tools]]] right[]');
          assert.strictEqual(app.tab.href, link.href, 'address after the click');
          await reopen(Desk, app, useHash);
        });

        it('have the address of the page for a link that asks for nothing below it, as they have without the syntax', async function () {
          @customElement({ name: 'reports-page', template: 'reports<a load="."></a>' })
          class ReportsWithLink { }

          @route({ routes: [{ path: 'reports', component: ReportsWithLink }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const router = RouterConfiguration.customize({ useUrlFragmentHash: useHash });
          for (const registrations of [[router, LegacyUrlSyntax], [router]]) {
            const app = await open(Root, { useHash, address: address('reports'), registrations });
            assert.strictEqual(app.host.querySelector('a')!.href, address('reports'), `href with ${registrations.length} registrations`);
          }
        });

        it('have a rooted path also for a page that has left the screen, as they have without the syntax', async function () {
          const router = RouterConfiguration.customize({ useUrlFragmentHash: useHash });
          const paths: string[] = [];
          for (const registrations of [[router, LegacyUrlSyntax], [router]]) {
            const app = await open(Desk, { useHash, address: address('workspace'), registrations });
            const workspace = CustomElement.for<Workspace>(app.host.querySelector('work-space')!).viewModel;
            // The workspace leaves, and nothing takes its place in the left viewport.
            assert.strictEqual(await app.router.load({ component: 'reports', viewport: 'right' }), true);
            assert.strictEqual(app.page, 'left[] right[reports]');
            paths.push(await workspace.context.generateRootedPath('notes'));
          }
          assert.strictEqual(paths[0], paths[1]);
        });

        it('are not written for an object that names no route: its text is never read as a path in the place of an id', async function () {
          const app = await open(Panes, { useHash });
          // An object names a route by its id, and 'items/7' is the id of no route. So no path is generated: there is
          // no route to give the tab to, and the text is never read as a path in the place of an id. The error says how
          // the text is written as a path with its params, and no longer explains how a path takes its parameters.
          await assert.rejects(
            async () => app.router.generatePath([{ component: 'items/7', params: { tab: 'notes' } }, 'notes']),
            (err: Error) => err.message.startsWith('AUR3405: No route has the route id \'items/7\'.')
              && err.message.includes('\'items/7\' looks like a path, and \'route\' takes a route id or a component. Use a path with its \'params\' (load="path: /items/7; params.bind: { tab: \'notes\' }" in a template, { path: \'/items/7\', params: { tab: \'notes\' } } in code).')
              && !err.message.includes('A path names its parameters as segments'),
          );
          assert.deepStrictEqual(app.warnings, []);
        });

        it('percent-encode a parameter value in the path of the page that asks for them as well', async function () {
          @customElement({ name: 'page-history', template: 'history' })
          class PageHistory { }

          @route({ routes: [{ path: 'history', component: PageHistory }] })
          @customElement({ name: 'wiki-page', template: 'page ${title}[<a load="history"></a><au-viewport></au-viewport>]' })
          class WikiPage {
            public title: string = '';
            public loading(params: Params): void { this.title = params.title!; }
          }

          @route({ routes: [{ id: 'page', path: 'wiki/:title', component: WikiPage }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load({ component: 'page', params: { title: 'Foo_(bar)' } }), true);
          assert.strictEqual(app.page, 'page Foo_(bar)[]');
          assert.strictEqual(app.tab.href, address('wiki/Foo_%28bar%29'), 'address');

          // As it stands, '(bar)' would be read as a parameter list of the page 'Foo_'.
          const link = app.host.querySelector('a')!;
          assert.strictEqual(link.href, address('wiki/Foo_%28bar%29/history'), 'href');
          const opened = await open(Root, { useHash, address: link.href });
          assert.strictEqual(opened.page, 'page Foo_(bar)[history]', 'page that the href opens');

          // The path of a route node is spelled like the address, level by level.
          link.click();
          await app.settled();
          assert.strictEqual(app.page, 'page Foo_(bar)[history]', 'page after the click');
          const [page] = app.router.routeTree.root.children;
          assert.strictEqual(page.computeAbsolutePath(), 'wiki/Foo_%28bar%29', 'RouteNode.computeAbsolutePath of the page');
          assert.strictEqual(page.children[0].computeAbsolutePath(), 'wiki/Foo_%28bar%29/history', 'RouteNode.computeAbsolutePath below the page');
        });

        it('percent-encode the values that fill the parameters of a path as they do the values of a route, and the address has the same text', async function () {
          // The five characters that `encodeURIComponent` leaves in a value and the syntax reads.
          const id = 'f(x)~it\'s!';
          const text = 'items/f%28x%29%7Eit%27s%21';

          @route({
            routes: [
              { id: 'item', path: 'items/:id', component: Item },
              // The text of this route has a character of the syntax, so its path is written as it stands, values included.
              { id: 'answer', path: 'q&a/:id', component: Item },
            ],
          })
          @customElement({ name: 'app-root', template: '<a load.bind="target"></a><au-viewport></au-viewport>' })
          class Root {
            public target: NavigationInstruction | null = null;
          }

          const targets: [form: string, target: NavigationInstruction, written: string][] = [
            ['a path with params', { path: 'items/:id', params: { id } }, text],
            ['a route with params', { route: 'item', params: { id } }, text],
            ['a path with params, for a route with a character of the syntax', { path: 'q&a/:id', params: { id } }, `q&a/${id}`],
            ['a route with params, for a route with a character of the syntax', { route: 'answer', params: { id } }, `q&a/${id}`],
          ];
          for (const [form, target, written] of targets) {
            const app = await open(Root, { useHash });
            CustomElement.for<Root>(app.host).viewModel.target = target;
            await app.settled();

            const link = app.host.querySelector('a')!;
            assert.strictEqual(link.href, address(written), `href for ${form}`);
            assert.strictEqual(await app.router.generatePath(target), rooted(written), `generated path for ${form}`);

            link.click();
            await app.settled();
            assert.strictEqual(app.page, `item ${id}`, `page for ${form}`);
            assert.strictEqual(app.tab.href, link.href, `address for ${form}`);
            assert.deepStrictEqual(app.warnings, []);
            await reopen(Root, app, useHash);
          }
        });
      });

      // Some hosts announce the history writes of their applications. The router must not take its own write for a
      // request, also where the address that it wrote has the routes of several viewports.
      describe('an address that the browser announces', function () {
        it('starts no navigation when the router has just written it', async function () {
          const app = await open(Panes, { useHash, announceWrites: true });
          assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { component: 'notes', viewport: 'right' }]), true);
          await app.settled();
          assert.strictEqual(app.tab.href, address('reports+notes'), 'address');
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.deepStrictEqual(app.navigations, ['api', 'api']);

          // An entry with another address is followed, as it always was.
          app.tab.visit(address('notes@right'));
          await app.settled();
          assert.strictEqual(app.page, 'left[] right[notes]');
          assert.deepStrictEqual(app.navigations, ['api', 'api', useHash ? 'hashchange' : 'popstate']);
        });

        it('starts no navigation when the router has just written it and the browser percent-encodes a part of it', async function () {
          const app = await open(Panes, { useHash, announceWrites: true });
          // The browser percent-encodes the space and the character outside ASCII, and announces the address like that.
          assert.strictEqual(await app.router.load(['search/café au lait', { component: 'notes', viewport: 'right' }]), true);
          await app.settled();
          assert.strictEqual(app.tab.href, address('search/caf%C3%A9%20au%20lait+notes'), 'address');
          assert.strictEqual(app.page, 'left[search café au lait] right[notes]');
          assert.deepStrictEqual(app.navigations, ['api', 'api']);
        });

        it('starts no navigation when the router has just replaced the address of the start page by it', async function () {
          const app = await open(Panes, { useHash, address: address('reports@left+notes@right'), announceWrites: true });
          await app.settled();
          assert.strictEqual(app.tab.href, address('reports+notes'), 'address');
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.deepStrictEqual(app.navigations, ['api']);
        });

        it('starts no navigation when the router has just written it with a query that a route below gave', async function () {
          const app = await open(Desk, { useHash, announceWrites: true });
          // The route of the tools has no place for the tab, so the tab goes to the query. The router learns that
          // while it resolves the workspace, after the navigation was asked for.
          assert.strictEqual(await app.router.load([
            { component: 'reports', viewport: 'left' },
            { component: 'workspace', viewport: 'right', children: [{ component: 'tools', params: { tab: 'log' } }] },
          ]), true);
          await app.settled();
          assert.strictEqual(app.tab.href, address('reports+workspace/tools?tab=log'), 'address');
          assert.strictEqual(app.page, 'left[reports] right[workspace[one[tools] two[]]]');
          assert.deepStrictEqual(app.navigations, ['api', 'api']);
        });

        it('is followed once when the router has just replaced the address of a visit by it, and asks the pages nothing again', async function () {
          // What the router asks of each page, in the order in which it asks.
          const asked: string[] = [];
          const page = (name: string, text: string) => {
            @customElement({ name, template: text })
            class Page {
              public constructor() { asked.push(`${text}: created`); }
              public canLoad(): boolean { asked.push(`${text}: canLoad`); return true; }
              public loading(): void { asked.push(`${text}: loading`); }
              public loaded(): void { asked.push(`${text}: loaded`); }
              public canUnload(): boolean { asked.push(`${text}: canUnload`); return true; }
              public unloading(): void { asked.push(`${text}: unloading`); }
            }
            return Page;
          };

          // The route of the reports asks for its hooks again when it is loaded once more with other parameters.
          @route({
            routes: [
              { path: 'notes', component: page('notes-panel', 'notes') },
              { path: 'reports', component: page('reports-page', 'reports'), transitionPlan: 'invoke-lifecycles' },
            ],
          })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash, announceWrites: true });
          const visit = useHash ? 'hashchange' : 'popstate';
          let ended = 0;
          app.container.get(IRouterEvents).subscribe('au:router:navigation-end', () => { ++ended; });

          // After a navigation that followed the browser, the router takes every event for a visit, also one for the
          // address that it is on: Back and Forward go between entries of one address as well. So it follows the
          // announcement of the address that it wrote for the visit. That address opens the page which is on screen,
          // and is written as it is, so nothing further is announced.
          app.tab.visit(address('notes@left+reports@right'));
          await app.settled();
          assert.strictEqual(app.tab.href, address('notes+reports'), 'address');
          assert.strictEqual(app.page, 'left[notes] right[reports]');
          assert.strictEqual(app.tab.length, 2, 'history entries');
          // The application sees two navigations, each from its start to its end.
          assert.deepStrictEqual(app.navigations, ['api', visit, visit]);
          assert.strictEqual(ended, 2, 'navigations that ended after the start page');
          // The second one finds every route on screen with the parameters that it has. Such a route is left as it
          // is, whatever its configuration says about loading it again, so every page was asked once.
          assert.deepStrictEqual(asked.sort(), [
            'notes: canLoad', 'notes: created', 'notes: loaded', 'notes: loading',
            'reports: canLoad', 'reports: created', 'reports: loaded', 'reports: loading',
          ]);
        });

        // Two entries can have one address and show different routes, also with the syntax: where it has to leave a
        // route out. In hash mode a browser tells of a visit with `hashchange`, which needs another fragment, so the
        // router hears nothing of a visit from one to the other.
        const sameAddress = useHash
          ? 'does not come on Back and Forward between two entries that have the same address: the router keeps what it shows'
          : 'is followed on Back and Forward between two entries that have the same address and showed different routes';
        it(sameAddress, async function () {
          // No name tells the two viewports apart, so the address cannot lead to the notes in the second one.
          @route({ routes: [{ path: 'home', component: Home }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: 'one[<au-viewport default="home"></au-viewport>] two[<au-viewport></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'one[home] two[]');
          assert.strictEqual(app.tab.href, address('home'), 'address at the start');
          assert.strictEqual(await app.router.load(['home', 'notes']), true);
          assert.strictEqual(app.page, 'one[home] two[notes]');
          assert.strictEqual(app.tab.href, address('home'), 'address');
          assert.strictEqual(app.tab.length, 2, 'history entries');

          // The entry before this one has the same address and showed home alone. It is another entry than the one
          // that the router has just written, so the router goes where the user goes.
          const visit = useHash ? [] : ['popstate'];
          app.tab.back();
          await app.settled();
          assert.strictEqual(app.tab.href, address('home'), 'address after Back');
          assert.strictEqual(app.page, useHash ? 'one[home] two[notes]' : 'one[home] two[]', 'page after Back');
          assert.deepStrictEqual(app.navigations, ['api', 'api', ...visit]);

          // The entry of the two routes has the address of home as well, and that is all the router can open.
          app.tab.forward();
          await app.settled();
          assert.strictEqual(app.page, useHash ? 'one[home] two[notes]' : 'one[home] two[]', 'page after Forward');
          assert.deepStrictEqual(app.navigations, ['api', 'api', ...visit, ...visit]);
        });
      });

      // Whoever follows a navigation in the log finds there that the router gave up what the syntax read, and went on
      // with the plain path. The router says so at debug level, in a development build only.
      describe('the debug line for a URL that the legacy URL syntax does not resolve', function () {
        /** What is logged at debug level, as the logger gets it: each text with its placeholders. */
        class DebugLog implements ISink {
          public readonly lines: string[] = [];
          public handleEvent(event: ILogEvent): void {
            if (event.severity === LogLevel.debug) this.lines.push(String(event.message));
          }
        }

        it('is written once, and says that the URL is read as a plain path', async function () {
          const app = await open(Panes, {
            useHash,
            registrations: [Registration.singleton(ISink, DebugLog), RouterConfiguration.customize({ useUrlFragmentHash: useHash }), LegacyUrlSyntax],
          });
          const log = app.container.getAll(ISink).find(sink => sink instanceof DebugLog) as DebugLog;
          app.container.get(ILogConfig).level = LogLevel.debug;

          // What looks like the name of a viewport is none, so the plain reading takes the place of what the syntax read.
          app.tab.visit(address('items/sam@example.org'));
          await app.settled();
          assert.strictEqual(app.page, 'left[item sam@example.org] right[]');
          assert.deepStrictEqual(
            log.lines.filter(line => line.startsWith('AUR3273:')),
            ['AUR3273: The URL, as the legacy URL syntax reads it, does not resolve in transition %s (%s); reading the URL as a plain path instead'],
          );
        });

        it('says that the URL does not resolve as the legacy URL syntax reads it', async function () {
          const app = await open(Panes, {
            useHash,
            registrations: [Registration.singleton(ISink, DebugLog), RouterConfiguration.customize({ useUrlFragmentHash: useHash }), LegacyUrlSyntax],
          });
          const log = app.container.getAll(ISink).find(sink => sink instanceof DebugLog) as DebugLog;
          app.container.get(ILogConfig).level = LogLevel.debug;

          app.tab.visit(address('items/sam@example.org'));
          await app.settled();
          assert.strictEqual(app.page, 'left[item sam@example.org] right[]');
          assert.deepStrictEqual(
            log.lines.filter(line => line.startsWith('AUR3273:')),
            ['AUR3273: The URL, as the legacy URL syntax reads it, does not resolve in transition %s (%s); reading the URL as a plain path instead'],
          );
        });

        it('the debug line for instructions that cannot be compared with the page says that they are treated as inactive', async function () {
          const app = await open(Panes, {
            useHash,
            registrations: [Registration.singleton(ISink, DebugLog), RouterConfiguration.customize({ useUrlFragmentHash: useHash }), LegacyUrlSyntax],
          });
          const log = app.container.getAll(ISink).find(sink => sink instanceof DebugLog) as DebugLog;
          app.container.get(ILogConfig).level = LogLevel.debug;

          // The route of the search decodes the value that it matches, and this one does not decode.
          assert.strictEqual(app.router.isActive('search/50%', app.container.get(IRouteContext)), false);
          assert.deepStrictEqual(
            log.lines.filter(line => line.startsWith('AUR3274:')),
            ['AUR3274: The instructions %s could not be compared with what is shown, so they are treated as inactive: %s'],
          );
        });
      });

      // The warning for what is on screen and not in the URL, where LegacyUrlSyntax writes the URL: what each line
      // says, and that what it says to do leaves nothing to say.
      describe('what the warning for a viewport that the URL leaves out says with LegacyUrlSyntax', function () {
        /** The URL of an application path, as the warning names it. */
        const shown = (path: string) => `${useHash ? '/#/' : '/'}${path}`;
        const warningFor = (path: string, ...lines: string[]) =>
          `AUR3407: The URL '${shown(path)}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:${lines.map(line => `\n- ${line}`).join('')}`;
        const emptyRoutePath = (how: string = '') =>
          `its route has the empty route path, so no URL can name it, and opening the URL fills the viewport with the viewport's default instead. Give the route a route path that has text, as its first route path${how}.`;

        it('the routes of sibling viewports are in the URL once LegacyUrlSyntax is registered, which the text without it names', async function () {
          const plain = await open(Panes, { useHash, registrations: [RouterConfiguration.customize({ useUrlFragmentHash: useHash })] });
          assert.strictEqual(await plain.router.load(['reports', 'notes']), true);
          assert.deepStrictEqual(plain.warnings, [
            warningFor('reports', `viewport 'right' of 'app-root', showing 'notes-panel': a plain path cannot carry the component. Register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to write the routes of sibling viewports into the URL.`),
          ]);

          const app = await open(Panes, { useHash });
          assert.strictEqual(await app.router.load(['reports', 'notes']), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports+notes'), 'address');
          assert.deepStrictEqual(app.warnings, []);
        });

        it('a viewport without a name, and a viewport with the name of an earlier one: the URL cannot name either, and a name of its own repairs both', async function () {
          const rootWith = (first: string, second: string) => {
            @route({ routes: [{ path: 'home', component: Home }, { path: 'notes', component: Notes }] })
            @customElement({ name: 'app-root', template: `one[<au-viewport${first} default="home"></au-viewport>] two[<au-viewport${second}></au-viewport>]` })
            class Root { }
            return Root;
          };

          const unnamed = await open(rootWith('', ''), { useHash });
          assert.strictEqual(await unnamed.router.load(['home', 'notes']), true);
          assert.strictEqual(unnamed.page, 'one[home] two[notes]');
          assert.deepStrictEqual(unnamed.warnings, [
            `AUR3407: The URL '${useHash ? '/#/home' : '/home'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'default' of 'app-root', showing 'notes-panel': the URL cannot name this viewport, which has no name of its own. Give the viewport a name (<au-viewport name="...">).`,
          ]);

          const sameName = await open(rootWith(' name="pane"', ' name="pane"'), { useHash });
          assert.strictEqual(await sameName.router.load(['home', 'notes']), true);
          assert.strictEqual(sameName.page, 'one[home] two[notes]');
          assert.deepStrictEqual(sameName.warnings, [
            `AUR3407: The URL '${useHash ? '/#/home' : '/home'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'pane' of 'app-root', showing 'notes-panel': the URL cannot name this viewport: an earlier viewport has the same name, 'pane'. Give the viewport a name of its own.`,
          ]);

          // With a name of its own, the URL names the viewport.
          for (const first of ['', ' name="pane"']) {
            const repaired = await open(rootWith(first, ' name="two"'), { useHash });
            assert.strictEqual(await repaired.router.load(['home', 'notes']), true);
            assert.strictEqual(repaired.page, 'one[home] two[notes]');
            assert.strictEqual(repaired.tab.href, address('notes@two'), 'address');
            assert.deepStrictEqual(repaired.warnings, []);
            await reopen(rootWith(first, ' name="two"'), repaired, useHash);
          }
        });

        it('a viewport that does not take the component by its name any more: the text says what is, and has nothing to do', async function () {
          const filter = { usedBy: '' };
          // While it is loaded, the panel is taken off the list of what the second viewport is used by.
          @customElement({ name: 'late-panel', template: 'late' })
          class Late {
            public loading(): void { filter.usedBy = 'notes-panel'; }
          }
          @route({ routes: [{ path: 'home', component: Home }, { path: 'late', component: Late }] })
          @customElement({ name: 'app-root', template: 'one[<au-viewport name="one" default="home"></au-viewport>] two[<au-viewport name="two" used-by.bind="filter.usedBy"></au-viewport>]' })
          class Root {
            public readonly filter: { usedBy: string } = filter;
          }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load(['home', 'late']), true);
          assert.strictEqual(app.page, 'one[home] two[late]');
          assert.deepStrictEqual(app.warnings, [
            `AUR3407: The URL '${useHash ? '/#/home' : '/home'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'two' of 'app-root', showing 'late-panel': a URL that names this viewport does not lead 'late-panel' back into it.`,
          ]);
        });

        it('a page in which a fallback answered: the path that no route path matches keeps the URL plain, and a route for it repairs that', async function () {
          const rootWith = (routes: Routeable[]) => {
            @route({ routes: [{ path: 'notes', component: Notes }, { path: 'not-found', component: NotFound }, ...routes], fallback: 'not-found' })
            @customElement({ name: 'app-root', template: twoViewports })
            class Root { }
            return Root;
          };

          const app = await open(rootWith([]), { useHash });
          assert.strictEqual(await app.router.load(['nowhere', { component: 'notes', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[not found] right[notes]');
          assert.deepStrictEqual(app.warnings, [
            `AUR3407: The URL '${useHash ? '/#/nowhere' : '/nowhere'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'right' of 'app-root', showing 'notes-panel': 'nowhere' matches no route path, so a fallback is shown for it. A URL with a part that no route path matches cannot carry the routes of sibling viewports, even with LegacyUrlSyntax. Add a route with the route path 'nowhere' to keep this viewport in the URL.`,
          ]);

          const repaired = await open(rootWith([{ path: 'nowhere', component: About }]), { useHash });
          assert.strictEqual(await repaired.router.load(['nowhere', { component: 'notes', viewport: 'right' }]), true);
          assert.strictEqual(repaired.page, 'left[about] right[notes]');
          assert.strictEqual(repaired.tab.href, address('nowhere+notes'), 'address');
          assert.deepStrictEqual(repaired.warnings, []);
        });

        it('below a route with the empty route path: a URL has room for one route there, and a first route path that has text repairs that', async function () {
          @route({ routes: [{ path: 'notes', component: Notes }, { path: 'tools', component: Tools }] })
          @customElement({ name: 'lay-out', template: 'layout[one[<au-viewport name="one"></au-viewport>] two[<au-viewport name="two"></au-viewport>]]' })
          class Layout { }
          const rootWith = (path: string[]) => {
            @route({ routes: [{ path, component: Layout }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }
            return Root;
          };
          const both: NavigationInstruction = { component: Layout, children: [{ component: 'notes', viewport: 'one' }, { component: 'tools', viewport: 'two' }] };

          const app = await open(rootWith(['']), { useHash });
          assert.strictEqual(await app.router.load(both), true);
          assert.strictEqual(app.page, 'layout[one[notes] two[tools]]');
          assert.deepStrictEqual(app.warnings, [
            `AUR3407: The URL '${useHash ? '/#/notes' : '/notes'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'two' of 'app-root/lay-out', showing 'tools-panel': it is below a route with the empty route path, where a URL has room for only one route, even with LegacyUrlSyntax. Give that route a route path that has text, as its first route path; the empty one can stay after it.`,
          ]);

          const repaired = await open(rootWith(['desk', '']), { useHash });
          assert.strictEqual(repaired.page, 'layout[one[] two[]]', 'the empty route path still opens the layout');
          assert.strictEqual(await repaired.router.load(both), true);
          assert.strictEqual(repaired.page, 'layout[one[notes] two[tools]]');
          assert.strictEqual(repaired.tab.href, address('desk/(notes+tools)'), 'address');
          assert.deepStrictEqual(repaired.warnings, []);
        });

        it('a route with the empty route path: no URL can name it, and nothing more where the URL has the route once it has text', async function () {
          const rootWith = (path: string[]) => {
            @route({ routes: [{ path, component: Home }, { path: 'about', component: About }, { path: 'notes', component: Notes }] })
            @customElement({ name: 'app-root', template: 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right" default="notes"></au-viewport>]' })
            class Root { }
            return Root;
          };

          const app = await open(rootWith(['']), { useHash });
          assert.strictEqual(await app.router.load(['about', { component: Home, viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[about] right[home]');
          assert.deepStrictEqual(app.warnings, [warningFor('about', `viewport 'right' of 'app-root', showing 'home-page': ${emptyRoutePath()}`)]);

          const repaired = await open(rootWith(['home', '']), { useHash });
          assert.strictEqual(await repaired.router.load(['about', { component: Home, viewport: 'right' }]), true);
          assert.strictEqual(repaired.page, 'left[about] right[home]');
          assert.strictEqual(repaired.tab.href, address('about+home'), 'address');
          assert.deepStrictEqual(repaired.warnings, []);
        });

        it('a route with the empty route path in a viewport that the URL could not name: what the viewport needs once the route has text', async function () {
          @customElement({ name: 'blank-panel', template: 'blank' })
          class Blank { }
          const rootWith = (path: string[], second: string) => {
            @route({ routes: [{ path: 'home', component: Home }, { path, component: Blank }] })
            @customElement({ name: 'app-root', template: `one[<au-viewport default="home"></au-viewport>] two[<au-viewport${second} default.bind="null"></au-viewport>]` })
            class Root { }
            return Root;
          };

          const app = await open(rootWith([''], ''), { useHash });
          assert.strictEqual(await app.router.load(['home', { path: '' }]), true);
          assert.strictEqual(app.page, 'one[home] two[blank]');
          assert.deepStrictEqual(app.warnings, [
            `AUR3407: The URL '${useHash ? '/#/home' : '/home'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'default' of 'app-root', showing 'blank-panel': its route has the empty route path, so no URL can name it, and opening the URL fills the viewport with the viewport's default instead. Give the route a route path that has text, as its first route path, and navigate to the route by a path that matches it. Once it has one: the URL cannot name this viewport, which has no name of its own. Give the viewport a name (<au-viewport name="...">).`,
          ]);

          // Both done: a route path that has text, by which the route is navigated to, and a name for the viewport.
          const repaired = await open(rootWith(['blank', ''], ' name="two"'), { useHash });
          assert.strictEqual(await repaired.router.load(['home', 'blank']), true);
          assert.strictEqual(repaired.page, 'one[home] two[blank]');
          assert.strictEqual(repaired.tab.href, address('blank@two'), 'address');
          assert.deepStrictEqual(repaired.warnings, []);
          await reopen(rootWith(['blank', ''], ' name="two"'), repaired, useHash);
        });
      });
    });
  }

  // What the syntax writes for the instructions that it reads, whatever the URL mode. Parentheses are written where
  // the instructions need them, and not where the text that was read had them: a group in front of a slash gives
  // what follows the slash to its last route only, and the text that is written says so.
  describe('the syntax writes what it reads', function () {
    const texts: [read: string, written?: string][] = [
      ['a'],
      ['a/b'],
      ['a+b'],
      ['a@x+b@y'],
      ['a/(b+c)'],
      ['a@x/(b@y+c)'],
      ['a/b/(c+d)+e'],
      ['a@x%20y'],
      ['a%28b%29/c'],
      ['a(1)'],
      ['a($1=1,$2=2)@x'],
      ['a(x=a%20b)'],
      ['a(x=%28b%29)/b'],
      ['+a', 'a'],
      ['a!', 'a'],
      ['(a)', 'a'],
      ['(a+b)', 'a+b'],
      ['(a/b)+c', 'a/b+c'],
      ['a/(b/c)', 'a/b/c'],
      ['a/((b+c))', 'a/(b+c)'],
      ['(a+b)/c', 'a+b/c'],
      ['((a+b)+c)/d', 'a+b+c/d'],
      ['a/(b+(c/d))', 'a/(b+c/d)'],
      ['a@x/(b@y+c)/d', 'a@x/(b@y+c/d)'],
      ['a(x=1,2)', 'a(1=2,x=1)'],
    ];

    for (const [text, written = text] of texts) {
      it(`'${text}' as '${written}'`, async function () {
        const app = await open(Panes, { useHash: false });
        const options = NavigationOptions.create(app.router.options, { context: app.container.get(IRouteContext) });
        const read = (path: string) => RouteExpression.parse(pathUrlParser.parse(path)).toInstructionTree(options);

        assert.strictEqual(read(text).toPath(), written);
        // What is written is read as the same instructions, and written the same again.
        assert.strictEqual(read(written).equals(read(text)), true, 'the instructions that are read from what was written');
        assert.strictEqual(read(written).toPath(), written, 'written a second time');
        assert.deepStrictEqual(app.warnings, []);
      });
    }
  });
});
