import { Constructable, ILogEvent, IRegistry, ISink, LogLevel, LoggerConfiguration, Registration, resolve } from '@aurelia/kernel';
import {
  AuNavId,
  HistoryStrategy,
  IContextRouter,
  ICurrentRoute,
  INavigationOptions,
  IRouteContext,
  IRouter,
  IRouterEvents,
  IRouteViewModel,
  LegacyUrlSyntax,
  NavigationInstruction,
  NavigationStartEvent,
  NavigationStrategy,
  Params,
  route,
  RouterConfiguration,
  RouteType,
} from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { AppTask, Aurelia, CustomElement, customElement, IHistory, ILocation, INode, IWindow } from '@aurelia/runtime-html';
import { assert, TestContext } from '@aurelia/testing';

/**
 * A string that is only a query (`?page=2`) or only a fragment (`#top`) names no route. It keeps the page that is
 * shown, whichever component asks, and replaces the query of that page, or its fragment. Nothing of the page is
 * loaded again for it.
 *
 * That holds for a string as its author wrote it: in a call, in a link, as the path of an instruction object, and
 * as the one string that a path is generated for. An address from the browser is the page that it names, and a
 * string that names a routing context in front of its query (`/?page=2`, `./?page=2`, `../?page=2`) is the route of
 * that context.
 */
describe('router/query-and-fragment-strings.spec.ts', function () {
  const origin = 'https://example.test';

  /**
   * What the router sees of a browser tab: the address bar, the history with the state of each entry, and the event
   * that tells of a visit. Every address goes through the platform's URL parser, as it does in a browser.
   */
  class BrowserTab {
    public readonly document: { baseURI: string };
    private readonly entries: { url: URL; state: unknown }[];
    private index: number = 0;
    private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    /** How often the application has asked the tab to scroll. */
    public scrolls: number = 0;

    /**
     * @param base - The folder the application is deployed in, for example `app/`. It is what `<base href>` says.
     */
    public constructor(
      address: string,
      base: string,
      public readonly wnd: Window & typeof globalThis,
    ) {
      this.document = { baseURI: `${origin}/${base}` };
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
      this.entries.splice(++this.index, Infinity, { url: new URL(url, origin), state });
    }

    public replaceState(state: unknown, _title: string, url: string): void {
      this.entries[this.index] = { url: new URL(url, origin), state };
    }

    public scrollTo(): void { ++this.scrolls; }
    public scrollBy(): void { ++this.scrolls; }

    /** Back: the browser returns to the entry before this one, with the state that was written for that entry. */
    public back(): void {
      const from = this.url;
      --this.index;
      this.dispatch(new this.wnd.PopStateEvent('popstate', { state: this.state }));
      if (from.hash !== this.url.hash) {
        this.dispatch(new this.wnd.HashChangeEvent('hashchange', { oldURL: from.href, newURL: this.url.href }));
      }
    }

    public addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
      let listeners = this.listeners.get(type);
      if (listeners === void 0) this.listeners.set(type, listeners = new Set());
      listeners.add(listener);
    }

    public removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
      this.listeners.get(type)?.delete(listener);
    }

    private dispatch(event: Event): void {
      for (const listener of [...this.listeners.get(event.type) ?? []]) {
        if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
      }
    }
  }

  /**
   * What a developer reads in the console from the router: its warnings and errors, without the link to the
   * documentation. One warning is left out, which every application with a start page gets for its empty path.
   */
  class RouterLog implements ISink {
    public readonly lines: string[] = [];
    public handleEvent(event: ILogEvent): void {
      const message = String(event.message);
      if (event.severity >= LogLevel.warn && !message.startsWith('AUR3176:')) this.lines.push(message.split('\n\nFor more information')[0]);
    }
  }

  /** What the tests reach of the links in the template of a component. */
  interface ILinking {
    /** Whether the template renders the links that it holds back with `if.bind="linked"`. */
    linked: boolean;
    /** What the template binds a link to with `load.bind="target"` or `href.bind="target"`. */
    target: unknown;
    /** The href of the first link of the component, read when the component was attached. */
    readonly hrefWhenAttached: string | null;
  }

  /** What the tests reach of a routed component: its links, and the routers that it asks. */
  interface IAsking extends ILinking {
    readonly router: IRouter;
    readonly contextRouter: IContextRouter;
    readonly context: IRouteContext;
  }

  /**
   * The error of a call that the router does not carry out. `load` hands every such error over as a promise that
   * rejects: a call that throws fails the test.
   */
  async function rejection(call: () => unknown): Promise<Error> {
    let returned: unknown;
    try {
      returned = call();
    } catch (err) {
      throw new Error(`The call threw, where it has to return a promise that rejects: ${(err as Error).message}`);
    }
    try {
      await returned;
    } catch (err) {
      return err as Error;
    }
    throw new Error('The call succeeded.');
  }

  function assertError(err: Error, code: string, ...texts: string[]): void {
    assert.strictEqual(err.message.startsWith(`${code}:`), true, `expected ${code}, got: ${err.message}`);
    for (const text of texts) {
      assert.strictEqual(err.message.includes(text), true, `expected '${text}' in: ${err.message}`);
    }
  }

  /** The state of a history entry without the navigation id that the router keeps in it. */
  function ownState(state: unknown): Record<string, unknown> {
    const { [AuNavId]: _, ...rest } = state as Record<string, unknown>;
    return rest;
  }

  interface IAppOptions {
    /** Markup of the root component, in front of its viewports. */
    rootMarkup?: string;
    /** Markup of the users layout, in front of its viewport. */
    layoutMarkup?: string;
    /** Markup of the members page. */
    pageMarkup?: string;
    /** The viewports of the root component. */
    viewports?: string;
    /** Whether the members page refuses to be unloaded. */
    membersStay?: boolean;
    /** Whether the members page and the admins page take a while to load. */
    slow?: boolean;
    /** Whether the root component has a fallback for a path that names no route. */
    fallback?: boolean;
    /** Whether the root component has the route `pick`, whose component a navigation strategy picks. */
    strategy?: boolean;
    /** What the `canLoad` hook of the about page returns instead of `true`. */
    aboutCanLoad?: string;
  }

  // An application with a few pages, and a users layout with pages of its own.
  //
  //     app-root        '' (home) | about | users | reports | notes | items/:id | archive (a module to import)
  //       users-page    members | admins
  //
  // Route configuration is cached per component class, so every application gets classes of its own.
  function createApp({
    rootMarkup = '',
    layoutMarkup = '',
    pageMarkup = '',
    viewports = '<au-viewport></au-viewport>',
    membersStay = false,
    slow = false,
    fallback = false,
    strategy = false,
    aboutCanLoad,
  }: IAppOptions = {}) {
    /**
     * What happened to the pages: each page that was created, each hook of a page that the router called, and each
     * time that the navigation strategy or the fallback was asked.
     */
    const calls: string[] = [];

    abstract class Linking implements ILinking {
      public linked: boolean = false;
      public target: unknown = '?page=2';
      public hrefWhenAttached: string | null = null;
      private readonly host: HTMLElement = resolve(INode) as HTMLElement;

      public attached(): void {
        this.hrefWhenAttached = this.host.querySelector('a')?.getAttribute('href') ?? null;
      }
    }

    abstract class Page extends Linking implements IAsking, IRouteViewModel {
      public readonly router: IRouter = resolve(IRouter);
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      public readonly context: IRouteContext = resolve(IRouteContext);
      protected readonly name: string = CustomElement.getDefinition(this.constructor as Constructable).name;

      public constructor() {
        super();
        calls.push(`${this.name} created`);
      }

      public canLoad(): boolean | string { this.called('canLoad'); return true; }
      public loading(_params: Params): void | Promise<void> { this.called('loading'); }
      public loaded(): void { this.called('loaded'); }
      public canUnload(): boolean { this.called('canUnload'); return true; }
      public unloading(): void { this.called('unloading'); }

      /** Notes that the router called a hook of this page. */
      protected called(hook: string): void { calls.push(`${this.name}.${hook}`); }
    }

    abstract class SlowPage extends Page {
      public loading(): void | Promise<void> {
        this.called('loading');
        if (slow) return new Promise(resolve => setTimeout(resolve, 20));
      }
    }

    @customElement({ name: 'home-page', template: 'home' })
    class Home extends Page { }

    @customElement({ name: 'about-page', template: 'about' })
    class About extends Page {
      public canLoad(): boolean | string { this.called('canLoad'); return aboutCanLoad ?? true; }
    }

    @customElement({ name: 'reports-page', template: 'reports' })
    class Reports extends Page { }

    @customElement({ name: 'notes-page', template: 'notes' })
    class Notes extends Page { }

    @customElement({ name: 'not-found-page', template: 'not found' })
    class NotFound extends Page { }

    @customElement({ name: 'archive-page', template: 'archive' })
    class Archive extends Page { }

    @customElement({ name: 'item-page', template: 'item ${id}' })
    class Item extends Page {
      public id: string = '';
      public loading(params: Params): void { this.called('loading'); this.id = params.id!; }
    }

    @customElement({ name: 'members-page', template: `members${pageMarkup}` })
    class Members extends SlowPage {
      public canUnload(): boolean { this.called('canUnload'); return !membersStay; }
    }

    @customElement({ name: 'admins-page', template: 'admins' })
    class Admins extends SlowPage { }

    @route({ routes: [{ path: 'members', component: Members }, { path: 'admins', component: Admins }] })
    @customElement({ name: 'users-page', template: `users ${layoutMarkup}<au-viewport></au-viewport>` })
    class Users extends Page { }

    @route({
      // The configuration is validated key by key, so the key is only present with a value.
      ...(fallback ? { fallback: () => { calls.push('fallback asked'); return NotFound; } } : {}),
      routes: [
        { path: '', component: Home },
        { path: 'about', component: About },
        { path: 'users', component: Users },
        { path: 'reports', component: Reports },
        { path: 'notes', component: Notes },
        { path: 'items/:id', component: Item },
        // A factory is called when its route is matched, the way `() => import('./archive')` is.
        { path: 'archive', component: (() => { calls.push('module imported'); return Promise.resolve({ default: Archive }); }) as unknown as RouteType },
        ...(strategy ? [{ path: 'pick', component: new NavigationStrategy(() => { calls.push('strategy asked'); return Reports; }) }] : []),
      ],
    })
    @customElement({ name: 'app-root', template: `${rootMarkup}${viewports}` })
    class Root extends Linking { }

    return { Root, calls };
  }

  const twoViewports = 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right"></au-viewport>]';

  const apps: Aurelia[] = [];
  afterEach(async function () {
    for (const au of apps.splice(0)) {
      if (au.isRunning) await au.stop(true);
    }
  });

  for (const useHash of [false, true]) {
    describe(useHash ? 'hash mode' : 'history mode', function () {
      /** The address of an application path, as the tab shows it and as a link renders it. */
      const address = (path: string, base: string = '') => `${origin}/${base}${useHash ? '#/' : ''}${path}`;
      /** A generated path that starts at the application root. */
      const rooted = (path: string) => `${useHash ? '/#/' : ''}${path}`;

      interface IStartOptions extends IAppOptions {
        /** The application path in the address bar when the tab opens the application. */
        at?: string;
        /** The whole address in the address bar when the tab opens the application, where `at` cannot say it. */
        address?: string;
        /** The folder the application is deployed in, for example `app/`. Empty for the root of the site. */
        base?: string;
        /** The router option `useEagerLoading`: every route configuration is read when the application starts. */
        eager?: boolean;
        /** The router option `historyStrategy`: what a navigation does to the history where its call does not say. */
        historyStrategy?: HistoryStrategy | (() => HistoryStrategy);
        /** What is registered next to the router. */
        registrations?: IRegistry[];
        /** A call that the application makes before the router has read the address. */
        first?: (router: IRouter) => unknown;
      }

      async function start({ at = '', base = '', address: opened = address(at, base), eager = false, historyStrategy = 'push', registrations = [], first, ...appOptions }: IStartOptions = {}) {
        const { Root, calls } = createApp(appOptions);
        const ctx = TestContext.create();
        const { container } = ctx;
        const tab = new BrowserTab(opened, base, ctx.wnd);
        container.register(
          LoggerConfiguration.create({ level: LogLevel.warn, sinks: [RouterLog] }),
          // The tasks of one slot run in the order in which they were registered. So this one runs when the root
          // component is there, and before the router reads the address.
          ...(first === void 0 ? [] : [AppTask.activated(IRouter, first)]),
          RouterConfiguration.customize({ useUrlFragmentHash: useHash, useEagerLoading: eager, historyStrategy }),
          ...registrations,
          Registration.instance(IWindow, tab),
          Registration.instance(IHistory, tab),
          Registration.instance(ILocation, tab),
        );
        // The current route follows the navigations that end after it was created.
        const current = container.get(ICurrentRoute);
        const router = container.get(IRouter);
        const events = container.get(IRouterEvents);
        const started: NavigationStartEvent['instructions'][] = [];
        const ended: { page: string; address: string }[] = [];
        const host = ctx.createElement('div');
        const page = () => (host.textContent ?? '').replace(/\s+/g, ' ').trim();
        events.subscribe('au:router:navigation-start', event => { started.push(event.instructions); });
        events.subscribe('au:router:navigation-end', () => { ended.push({ page: page(), address: tab.href }); });

        const au = new Aurelia(container);
        apps.push(au);
        await au.app({ component: Root, host }).start();

        return {
          host,
          tab,
          router,
          current,
          /** The routing context of the root component. */
          rootContext: container.get(IRouteContext),
          rootComponent: au.root.controller.viewModel as ILinking,
          /** What happened to the pages since the list was last emptied (`createApp`). */
          calls,
          log: (container.getAll(ISink).find(sink => sink instanceof RouterLog) as RouterLog).lines,
          /** The instructions that each navigation started with, as the router hands them to the application. */
          started,
          /** What each navigation ended with: the page, and the address in the tab. */
          ended,
          /** The rendered page, as the user reads it. */
          get page(): string { return page(); },
          /** A component that is on the page. */
          component(name: string): IAsking { return CustomElement.for<IAsking>(host.querySelector(name)!).viewModel; },
          /** The link of the page with this attribute, such as `load` or `href`. */
          link(attribute: string = 'load'): HTMLElement {
            const link = host.querySelector<HTMLElement>(`a[data-by="${attribute}"]`);
            if (link === null) throw new Error(`No link by ${attribute} in ${host.innerHTML}`);
            return link;
          },
          /** Runs what a user does (a click, a Back step) and waits until the router has finished the navigation. */
          navigated: (act: () => void) => new Promise<void>(done => {
            const subscription = events.subscribe('au:router:navigation-end', () => {
              subscription.dispose();
              done();
            });
            act();
          }),
          /**
           * Clicks `link` as a user does, and waits until the router has finished the navigation of the click. Says
           * whether the click was taken from the browser, which otherwise follows the href of the link itself.
           */
          async click(link: HTMLElement): Promise<boolean> {
            let isLeftToBrowser = true;
            await this.navigated(() => {
              isLeftToBrowser = link.dispatchEvent(new ctx.wnd.MouseEvent('click', { bubbles: true, cancelable: true }));
            });
            return !isLeftToBrowser;
          },
          /** Waits until the router has finished what it is doing. */
          async settled(): Promise<void> {
            await tasksSettled();
            for (let i = 0; router.isNavigating && i < 100; ++i) await new Promise(resolve => setTimeout(resolve));
            await tasksSettled();
          },
        };
      }

      type App = Awaited<ReturnType<typeof start>>;

      /** Opens the members page of the users layout, and forgets what happened to the pages on the way. */
      async function startAtMembers(options: IStartOptions = {}): Promise<App> {
        const app = await start(options);
        assert.strictEqual(await app.router.load('users/members'), true);
        assert.strictEqual(app.page, 'users members');
        app.calls.length = 0;
        return app;
      }

      /** The page that the tests start from is still there as it was, and its address has `text` behind its path. */
      function assertKept(app: App, text: string, base?: string): void {
        assert.strictEqual(app.page, 'users members', 'the page is kept');
        assert.strictEqual(app.tab.href, address(`users/members${text}`, base), 'the address');
        assert.deepStrictEqual(app.calls, [], 'no page is created and no hook is called');
      }

      // A link that says how it is written, so that a test finds it: by the `load` attribute or by `href`.
      const linkTo = (target: string, attribute: string = 'load') => `<a data-by="${attribute}" ${attribute}="${target}"></a>`;

      describe('a string that is only a query keeps the page', function () {
        // Each of them asks from another place: the layout and the page with the router of their component, the
        // page also with the router of the application and itself as the context, and a service, which has the
        // router of the application alone.
        const callers: [string, (app: App) => (instruction: NavigationInstruction, options?: INavigationOptions) => unknown][] = [
          ['the layout, which is above the page', app => {
            const users = app.component('users-page');
            return (instruction, options) => users.contextRouter.load(instruction, options);
          }],
          ['the page itself, with the router of its component', app => {
            const members = app.component('members-page');
            return (instruction, options) => members.contextRouter.load(instruction, options);
          }],
          ['the page itself, with IRouter and the component as the context', app => {
            const members = app.component('members-page');
            return (instruction, options) => members.router.load(instruction, { ...options, context: members });
          }],
          ['IRouter, which starts at the root', app => (instruction, options) => app.router.load(instruction, options)],
        ];

        for (const [caller, loadOf] of callers) {
          it(`from ${caller}`, async function () {
            const app = await startAtMembers();
            const load = loadOf(app);

            assert.strictEqual(await load('?page=2'), true);

            assertKept(app, '?page=2');
            assert.strictEqual(app.current.path, 'users/members', 'current route path');
            assert.strictEqual(app.current.url, rooted('users/members?page=2'), 'current route url');
            assert.strictEqual(app.current.query.toString(), 'page=2', 'current route query');
            assert.deepStrictEqual(app.log, []);

            // Another query takes the place of the first one.
            assert.strictEqual(await load('?sort=name'), true);
            assertKept(app, '?sort=name');
          });

          it(`from ${caller}, as the path of an object`, async function () {
            const app = await startAtMembers();
            const load = loadOf(app);

            assert.strictEqual(await load({ path: '?page=2' }), true);
            assertKept(app, '?page=2');

            // With `params`, what the path does not take goes to the query, and a path that is only `?` takes nothing.
            assert.strictEqual(await load({ path: '?', params: { page: '3', sort: 'name' } }), true);
            assertKept(app, '?page=3&sort=name');
          });

          it(`from ${caller}, where the page refuses to be unloaded`, async function () {
            const app = await startAtMembers({ membersStay: true });

            assert.strictEqual(await loadOf(app)('?tab=notes'), true);

            // The page is not asked: it does not go anywhere.
            assertKept(app, '?tab=notes');
          });
        }

        for (const attribute of ['load', 'href']) {
          for (const [place, markup] of [['the layout', 'layoutMarkup'], ['the page', 'pageMarkup'], ['the root component', 'rootMarkup']] as const) {
            it(`from a click on a link by ${attribute} in ${place}`, async function () {
              const app = await startAtMembers({ [markup]: linkTo('?page=2', attribute) });

              await app.navigated(() => app.link(attribute).click());

              assertKept(app, '?page=2');
            });
          }
        }

        it('under a deployment base', async function () {
          const app = await startAtMembers({ base: 'app/' });

          assert.strictEqual(await app.router.load('?page=2'), true);

          assertKept(app, '?page=2', 'app/');
        });

        it('with useEagerLoading', async function () {
          const app = await startAtMembers({ eager: true });

          assert.strictEqual(await app.component('users-page').contextRouter.load('?page=2'), true);

          assertKept(app, '?page=2');
        });

        it('hands the page with its new query to the events of the navigation', async function () {
          const app = await startAtMembers();
          app.started.length = 0;

          assert.strictEqual(await app.component('users-page').contextRouter.load('?page=2'), true);

          assert.strictEqual(app.started.length, 1, 'one navigation');
          const [instructions] = app.started;
          assert.strictEqual(instructions.toPath(), 'users/members', 'path of the instructions');
          assert.strictEqual(instructions.queryParams.toString(), 'page=2', 'query of the instructions');
          assert.strictEqual(instructions.isAbsolute, true, 'the instructions start at the root');
          assert.strictEqual(instructions.options.context === app.rootContext, true, 'the context of the options is the root');
          assert.strictEqual(app.router.currentTr.instructionsChanged, false, 'the instructions did not change');
        });

        // What the events carry are the instructions of a page, like those of any other navigation. An application
        // can keep them and load them later, from wherever it is by then.
        it('hands instructions to the events that lead back to the page with that query, from any other page', async function () {
          const app = await startAtMembers();
          app.started.length = 0;
          assert.strictEqual(await app.router.load('?page=2'), true);
          // The same query once more: this navigation leaves the address as it is.
          assert.strictEqual(await app.router.load('?page=2'), true);
          const [changing, repeating] = app.started;

          assert.strictEqual(await app.router.load('about?page=2'), true);
          assert.strictEqual(app.page, 'about');
          assert.deepStrictEqual(
            [app.router.isActive(changing, app.rootContext), app.router.isActive(repeating, app.rootContext)],
            [false, false],
            'neither is shown on another page that has the same query',
          );

          for (const instructions of [changing, repeating]) {
            assert.strictEqual(await app.router.load('about'), true);
            const entries = app.tab.length;

            assert.strictEqual(await app.router.load(instructions), true);

            assert.strictEqual(app.page, 'users members', 'the page of the navigation');
            assert.strictEqual(app.tab.href, address('users/members?page=2'), 'the address of the navigation');
            assert.strictEqual(app.tab.length, entries + 1, 'a new entry, as for any navigation to another address');
            assert.strictEqual(app.router.isActive(instructions, app.rootContext), true, 'shown on its own page');
          }
        });
      });

      describe('the whole page is kept', function () {
        it('with a second viewport that shows its default', async function () {
          const app = await start({ viewports: 'left[<au-viewport name="left" default.bind="null"></au-viewport>] right[<au-viewport name="right" default="notes"></au-viewport>]' });
          assert.strictEqual(await app.router.load({ path: 'reports', viewport: 'left' }), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports'));
          app.calls.length = 0;

          assert.strictEqual(await app.router.load('?page=2'), true);

          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports?page=2'));
          assert.deepStrictEqual(app.calls, []);
          assert.deepStrictEqual(app.log, []);
        });

        it('with a viewport whose component the address does not carry', async function () {
          const app = await start({ viewports: twoViewports, rootMarkup: `<template if.bind="linked">${linkTo('?page=2')}${linkTo('?page=2', 'href')}</template>` });
          // The address has room for one of the two, and takes the one of the first viewport.
          assert.strictEqual(await app.router.load([{ route: 'notes', viewport: 'right' }, { route: 'reports', viewport: 'left' }]), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports'));
          app.calls.length = 0;

          assert.strictEqual(await app.router.load('?page=2'), true);

          assert.strictEqual(app.page, 'left[reports] right[notes]', 'both viewports keep what they show');
          assert.strictEqual(app.tab.href, address('reports?page=2'));
          assert.deepStrictEqual(app.calls, []);

          // A link to a query has the address of the page, which is not the path of the first of its instructions.
          app.rootComponent.linked = true;
          await tasksSettled();
          assert.strictEqual(app.link('load').getAttribute('href'), address('reports?page=2'), 'href of the link by load');
          assert.strictEqual(app.link('href').getAttribute('href'), address('reports?page=2'), 'href of the link by href');
        });

        it('with LegacyUrlSyntax, which writes sibling viewports into the address', async function () {
          const app = await start({ viewports: twoViewports, registrations: [LegacyUrlSyntax], rootMarkup: `<template if.bind="linked">${linkTo('?page=2')}</template>` });
          assert.strictEqual(await app.router.load([{ route: 'reports', viewport: 'left' }, { route: 'notes', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports+notes'));
          app.calls.length = 0;

          assert.strictEqual(await app.router.load('?page=2'), true);

          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports+notes?page=2'));
          assert.deepStrictEqual(app.calls, []);
          assert.deepStrictEqual(app.log, []);

          app.rootComponent.linked = true;
          await tasksSettled();
          assert.strictEqual(app.link().getAttribute('href'), address('reports+notes?page=2'), 'href of a link to the query');
        });

        it('where a navigation strategy picks the component: it is asked again, and what it picks again stays', async function () {
          const app = await start({ strategy: true });
          assert.strictEqual(await app.router.load('pick'), true);
          assert.strictEqual(app.page, 'reports');
          app.calls.length = 0;

          assert.strictEqual(await app.router.load('?page=2'), true);

          assert.strictEqual(app.page, 'reports');
          assert.strictEqual(app.tab.href, address('pick?page=2'));
          assert.deepStrictEqual(app.calls, ['strategy asked']);
        });

        it('with the parameters of its route, however the page was opened', async function () {
          const app = await start();
          for (const [target, query] of [['items/7', 'page=2'], [{ route: 'items/:id', params: { id: '8' } }, 'page=3']] as const) {
            assert.strictEqual(await app.router.load(target), true);
            const page = app.page;
            app.calls.length = 0;

            assert.strictEqual(await app.router.load(`?${query}`), true);

            assert.strictEqual(app.page, page);
            assert.strictEqual(app.tab.href, address(`${page.replace('item ', 'items/')}?${query}`));
            assert.deepStrictEqual(app.calls, []);
          }
        });

        it('where the component of the route was imported: nothing is imported again', async function () {
          const app = await start();
          assert.strictEqual(await app.router.load('archive'), true);
          assert.strictEqual(app.page, 'archive');
          assert.deepStrictEqual(app.calls.filter(call => call === 'module imported'), ['module imported']);
          app.calls.length = 0;

          assert.strictEqual(await app.router.load('?page=2'), true);

          assert.strictEqual(app.page, 'archive');
          assert.strictEqual(app.tab.href, address('archive?page=2'));
          assert.deepStrictEqual(app.calls, []);
        });

        it('where a fallback shows the page: it is asked again, and the page stays', async function () {
          const app = await start({ fallback: true });
          assert.strictEqual(await app.router.load('nowhere'), true);
          assert.strictEqual(app.page, 'not found');
          app.calls.length = 0;

          assert.strictEqual(await app.router.load('?page=2'), true);

          assert.strictEqual(app.page, 'not found');
          assert.strictEqual(app.tab.href, address('nowhere?page=2'));
          assert.deepStrictEqual(app.calls, ['fallback asked']);
        });

        it('after navigations that the page refused', async function () {
          const app = await startAtMembers({ membersStay: true });
          assert.strictEqual(await app.router.load('about'), false);
          assert.strictEqual(await app.router.load('reports'), false);
          app.calls.length = 0;

          assert.strictEqual(await app.router.load('?page=2'), true);

          assertKept(app, '?page=2');
        });

        it('after a navigation that failed', async function () {
          const app = await startAtMembers();
          assertError(await rejection(() => app.router.load('nowhere')), 'AUR3401', 'nowhere');
          await app.settled();
          assert.strictEqual(app.page, 'users members');
          app.calls.length = 0;

          assert.strictEqual(await app.router.load('?page=2'), true);

          assertKept(app, '?page=2');
        });
      });

      describe('the page is the one that is shown when the navigation starts', function () {
        it('a call that is made while a navigation runs keeps the page which that navigation commits', async function () {
          const app = await startAtMembers({ slow: true });

          const toAdmins = app.router.load('users/admins');
          const toQuery = app.router.load('?page=2');

          assert.deepStrictEqual(await Promise.all([toAdmins, toQuery]), [true, true]);
          assert.strictEqual(app.page, 'users admins');
          assert.strictEqual(app.tab.href, address('users/admins?page=2'));
        });

        it('a link keeps the page of each click', async function () {
          const app = await startAtMembers({ rootMarkup: linkTo('?page=2') });
          const link = app.link();

          await app.navigated(() => link.click());
          assertKept(app, '?page=2');

          assert.strictEqual(await app.router.load('about'), true);
          assert.strictEqual(app.page, 'about');

          await app.navigated(() => link.click());
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.tab.href, address('about?page=2'));
        });

        it('a Back step that arrives while such a navigation runs is followed after it', async function () {
          const app = await startAtMembers({ slow: true });

          // With a plan the pages are loaded again, which takes a while here.
          const toQuery = app.router.load('?page=2', { transitionPlan: 'invoke-lifecycles' });
          app.tab.back();

          assert.strictEqual(await toQuery, true);
          await app.settled();
          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.tab.href, address(''));
        });

        it('before the router has shown anything, that is the start page', async function () {
          const app = await start({ at: 'users/members', first: router => router.load('?lang=en') });
          await app.settled();

          assert.deepStrictEqual(app.ended[0], { page: 'home', address: address('?lang=en') }, 'the navigation of the call');
          // The router reads the address after that call, and follows it.
          assert.strictEqual(app.page, 'users members');
          assert.strictEqual(app.tab.href, address('users/members'));
        });
      });

      describe('the options are those of the caller', function () {
        it('the queryParams option is added to the query of the string', async function () {
          const app = await startAtMembers();

          assert.strictEqual(await app.router.load('?page=2', { queryParams: { sort: 'name' } }), true);

          assertKept(app, '?page=2&sort=name');
        });

        it('the fragment option sets the fragment', async function () {
          const app = await startAtMembers();

          assert.strictEqual(await app.router.load('?page=2', { fragment: 'top' }), true);

          assertKept(app, '?page=2#top');
        });

        it('the history strategy and the state are those of the call, and not those of the navigation that showed the page', async function () {
          const app = await start();
          assert.strictEqual(await app.router.load('users/members', { historyStrategy: 'replace', state: { from: 'list' } }), true);
          assert.strictEqual(app.tab.length, 1);
          assert.deepStrictEqual(ownState(app.tab.state), { from: 'list' });
          app.calls.length = 0;

          assert.strictEqual(await app.router.load('?page=2', { state: { step: 'two' } }), true);
          assertKept(app, '?page=2');
          assert.strictEqual(app.tab.length, 2, 'a new entry, as the router is configured');
          assert.deepStrictEqual(ownState(app.tab.state), { step: 'two' }, 'the state of the call');

          assert.strictEqual(await app.router.load('?page=3', { historyStrategy: 'replace' }), true);
          assertKept(app, '?page=3');
          assert.strictEqual(app.tab.length, 2, 'the entry is replaced, as the call says');
          assert.deepStrictEqual(ownState(app.tab.state), {}, 'a call without state leaves none');
        });

        it('a transition plan applies to every level of the page', async function () {
          const app = await startAtMembers();

          assert.strictEqual(await app.router.load('?page=2', { transitionPlan: 'invoke-lifecycles' }), true);

          assert.strictEqual(app.page, 'users members');
          assert.strictEqual(app.tab.href, address('users/members?page=2'));
          assert.deepStrictEqual(
            [...app.calls].sort(),
            ['members-page', 'users-page'].flatMap(name => ['canLoad', 'canUnload', 'loaded', 'loading', 'unloading'].map(hook => `${name}.${hook}`)),
            'the hooks of the layout and of the page are called, and nothing is created',
          );
        });
      });

      describe('the history', function () {
        it('gets no new entry from a navigation that leaves the address as it is, unless the call names a history strategy', async function () {
          const app = await startAtMembers();
          const entries = app.tab.length;

          assert.strictEqual(await app.router.load('?page=2'), true);
          assert.strictEqual(app.tab.length, entries + 1, 'a new entry for a new address');

          assert.strictEqual(await app.router.load('?page=2'), true);
          assertKept(app, '?page=2');
          assert.strictEqual(app.tab.length, entries + 1, 'no new entry for the same address');

          assert.strictEqual(await app.router.load('?page=2', { historyStrategy: 'push' }), true);
          assertKept(app, '?page=2');
          assert.strictEqual(app.tab.length, entries + 2, 'a new entry where the call asks for one');
        });

        it('compares a navigation with the one before it, also where that one wrote nothing: the same query again replaces the entry of the URL that is shown', async function () {
          const app = await startAtMembers();
          const entries = app.tab.length;
          assert.strictEqual(await app.router.load('?page=2'), true);

          assert.strictEqual(await app.router.load('?page=3', { historyStrategy: 'none' }), true);
          assertKept(app, '?page=2');

          assert.strictEqual(await app.router.load('?page=3'), true);
          assertKept(app, '?page=3');
          assert.strictEqual(app.tab.length, entries + 1, 'the entry of ?page=2 is replaced');

          await app.navigated(() => app.tab.back());
          assert.strictEqual(app.tab.href, address('users/members'), 'Back leads past ?page=2');
        });

        it('leads back through the queries, and the page stays', async function () {
          const app = await startAtMembers();
          assert.strictEqual(await app.router.load('?page=2'), true);
          assert.strictEqual(await app.router.load('?page=3'), true);

          await app.navigated(() => app.tab.back());
          assert.strictEqual(app.page, 'users members');
          assert.strictEqual(app.tab.href, address('users/members?page=2'));
          assert.strictEqual(app.current.query.toString(), 'page=2', 'current route query');

          await app.navigated(() => app.tab.back());
          assert.strictEqual(app.page, 'users members');
          assert.strictEqual(app.tab.href, address('users/members'));
          assert.deepStrictEqual(app.calls.filter(call => call.endsWith('created')), [], 'no page is created');
        });

        it('gets no new entry from clicks on a link that leads where the page is', async function () {
          const app = await startAtMembers({ layoutMarkup: linkTo('?') });
          const entries = app.tab.length;

          for (let i = 0; i < 3; ++i) await app.navigated(() => app.link().click());

          assertKept(app, '');
          assert.strictEqual(app.tab.length, entries);
        });

        it('stays as it is where the router is configured to write nothing, also for the same query again', async function () {
          const app = await startAtMembers({ historyStrategy: 'none' });
          const written = () => ({ address: app.tab.href, entries: app.tab.length, state: app.tab.state });
          const before = written();

          assert.strictEqual(await app.router.load('?page=2'), true);
          assert.strictEqual(await app.router.load('?page=2', { state: { step: 'again' } }), true);

          assert.strictEqual(app.page, 'users members');
          assert.strictEqual(app.current.query.toString(), 'page=2', 'current route query');
          assert.deepStrictEqual(written(), before);
          assert.deepStrictEqual(app.calls, []);
        });

        it('a history strategy that is a function is asked once for each navigation, and only its push becomes a replace', async function () {
          let answer: HistoryStrategy = 'push';
          let asked = 0;
          const app = await startAtMembers({ historyStrategy: () => { ++asked; return answer; } });
          const entries = app.tab.length;
          asked = 0;

          assert.strictEqual(await app.router.load('?page=2'), true);
          assert.deepStrictEqual([asked, app.tab.length], [1, entries + 1], 'a new address is pushed');

          // The same address again: the entry is replaced, which shows in its state.
          assert.strictEqual(await app.router.load('?page=2', { state: { step: 'replaced' } }), true);
          assert.deepStrictEqual([asked, app.tab.length], [2, entries + 1], 'the same address replaces its entry');
          assert.deepStrictEqual(ownState(app.tab.state), { step: 'replaced' });

          // A strategy that writes nothing writes nothing here either.
          answer = 'none';
          assert.strictEqual(await app.router.load('?page=2', { state: { step: 'not written' } }), true);
          assert.deepStrictEqual([asked, app.tab.length], [3, entries + 1], 'nothing is written');
          assert.deepStrictEqual(ownState(app.tab.state), { step: 'replaced' });

          answer = 'push';
          assert.strictEqual(await app.router.load('?page=3'), true);
          assert.deepStrictEqual([asked, app.tab.length], [4, entries + 2], 'another address is pushed again');
          assertKept(app, '?page=3');
        });

        // The browser goes back to an address, and the router follows it as it follows any address: as a navigation
        // to the path of that address, which is the path of the page here. Such a navigation finds out level by level
        // what it changes, and asks a page below the first level whether it can be unloaded before it knows that the
        // page stays. So a page that refuses keeps the browser from going back over its own queries.
        it('a Back step over the entry of such a navigation asks a page below the layout whether it can be unloaded', async function () {
          const app = await startAtMembers({ membersStay: true });
          assert.strictEqual(await app.router.load('?tab=notes'), true);
          assert.strictEqual(await app.router.load('?tab=files'), true);
          assertKept(app, '?tab=files');

          app.tab.back();
          await app.settled();

          assert.deepStrictEqual(app.calls, ['members-page.canUnload']);
          assert.strictEqual(app.page, 'users members');
          assert.strictEqual(app.current.url, rooted('users/members?tab=files'), 'the navigation of the Back step was refused');
        });
      });

      describe('a bare ?', function () {
        it('removes the query, and the fragment with it', async function () {
          const app = await startAtMembers();
          assert.strictEqual(await app.router.load('?page=2', { fragment: 'top' }), true);
          assertKept(app, '?page=2#top');

          assert.strictEqual(await app.component('users-page').contextRouter.load('?'), true);

          assertKept(app, '');
          assert.strictEqual(app.current.query.toString(), '', 'current route query');
        });
      });

      if (useHash) {
        describe('a string that contains #', function () {
          // In hash mode the text behind the first `#` of a string is the route. That reading stays as it is, also
          // where the string starts with `?`.
          it('is the route behind the #', async function () {
            const app = await startAtMembers();

            assert.strictEqual(await app.component('users-page').contextRouter.load('#admins'), true);

            assert.strictEqual(app.page, 'users admins');
            assert.strictEqual(app.tab.href, address('users/admins'));
          });

          it('is the route behind the #, also behind a query', async function () {
            const app = await startAtMembers();

            assert.strictEqual(await app.component('users-page').contextRouter.load('?page=2#admins'), true);

            assert.strictEqual(app.page, 'users admins');
            assert.strictEqual(app.tab.href, address('users/admins'));
          });

          it('is the route of the component that asks where nothing but a query is behind the #', async function () {
            const app = await startAtMembers();

            assert.strictEqual(await app.component('users-page').contextRouter.load('#?page=2'), true);

            assert.strictEqual(app.page, 'users');
            assert.strictEqual(app.tab.href, address('users?page=2'));
          });
        });
      } else {
        describe('a string that is only a fragment keeps the page and its query', function () {
          for (const [caller, loadOf] of [
            ['the layout', (app: App) => app.component('users-page').contextRouter],
            ['the page', (app: App) => app.component('members-page').contextRouter],
            ['IRouter', (app: App) => app.router],
          ] as const) {
            it(`from ${caller}`, async function () {
              const app = await startAtMembers();
              assert.strictEqual(await app.router.load('?page=2'), true);

              assert.strictEqual(await loadOf(app).load('#top'), true);
              assertKept(app, '?page=2#top');
              assert.strictEqual(app.current.query.toString(), 'page=2', 'current route query');

              // Another fragment takes the place of the first one.
              assert.strictEqual(await loadOf(app).load('#end'), true);
              assertKept(app, '?page=2#end');
            });
          }

          // The click is the router's. The browser is kept from following the href, which would scroll to the element
          // that the fragment names, and the router scrolls nothing either.
          for (const attribute of ['load', 'href']) {
            it(`from a click on a link by ${attribute}, which scrolls nothing`, async function () {
              const app = await startAtMembers({ layoutMarkup: `${linkTo('#top', attribute)}<h2 id="top"></h2>` });
              assert.strictEqual(await app.router.load('?page=2'), true);
              let scrolledTo = 0;
              app.host.querySelector<HTMLElement>('#top')!.scrollIntoView = () => { ++scrolledTo; };

              assert.strictEqual(await app.click(app.link(attribute)), true, 'the click is taken from the browser');

              assertKept(app, '?page=2#top');
              assert.deepStrictEqual([scrolledTo, app.tab.scrolls], [0, 0], 'nothing is scrolled');
            });
          }

          it('as the path of an object', async function () {
            const app = await startAtMembers();
            assert.strictEqual(await app.router.load('?page=2'), true);

            assert.strictEqual(await app.component('users-page').contextRouter.load({ path: '#top' }), true);

            assertKept(app, '?page=2#top');
          });

          it('the queryParams option is added to the query of the page', async function () {
            const app = await startAtMembers();
            assert.strictEqual(await app.router.load('?page=2'), true);

            assert.strictEqual(await app.router.load('#top', { queryParams: { sort: 'name' } }), true);

            assertKept(app, '?page=2&sort=name#top');
          });

          it('a query in front of a fragment replaces the query and sets the fragment', async function () {
            const app = await startAtMembers();
            assert.strictEqual(await app.router.load('?page=2', { fragment: 'top' }), true);

            assert.strictEqual(await app.router.load('?page=3#end'), true);

            assertKept(app, '?page=3#end');
          });

          it('a bare # removes the fragment and keeps the query', async function () {
            const app = await startAtMembers();
            assert.strictEqual(await app.router.load('?page=2', { fragment: 'top' }), true);

            assert.strictEqual(await app.router.load('#'), true);

            assertKept(app, '?page=2');
          });

          it('clicks on a link to a bare # add no entry to the history', async function () {
            const app = await startAtMembers({ layoutMarkup: linkTo('#', 'href') });
            const entries = app.tab.length;

            for (let i = 0; i < 3; ++i) await app.navigated(() => app.link('href').click());

            assertKept(app, '');
            assert.strictEqual(app.tab.length, entries);
          });
        });
      }

      describe('a string that names a context in front of its query is the route of that context', function () {
        it('/?page=2 is the start page', async function () {
          const app = await startAtMembers();

          assert.strictEqual(await app.component('users-page').contextRouter.load('/?page=2'), true);

          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.tab.href, address('?page=2'));
        });

        it('./?page=2 is the route of the component that asks', async function () {
          const app = await startAtMembers();

          assert.strictEqual(await app.component('users-page').contextRouter.load('./?page=2'), true);

          assert.strictEqual(app.page, 'users');
          assert.strictEqual(app.tab.href, address('users?page=2'));
        });

        it('../?page=2 is the route of the parent', async function () {
          const app = await startAtMembers();

          assert.strictEqual(await app.component('members-page').contextRouter.load('../?page=2'), true);

          assert.strictEqual(app.page, 'users');
          assert.strictEqual(app.tab.href, address('users?page=2'));
        });

        it('the deployment base in front of a query is the start page', async function () {
          const app = await startAtMembers({ base: 'app/' });

          assert.strictEqual(await app.component('users-page').contextRouter.load('/app?page=2'), true);

          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.tab.href, address('?page=2', 'app/'));
        });

        for (const path of ['', '.', './']) {
          it(`'${path}' is the route of the component that asks`, async function () {
            const app = await startAtMembers();

            assert.strictEqual(await app.component('users-page').contextRouter.load(path), true);

            assert.strictEqual(app.page, 'users');
            assert.strictEqual(app.tab.href, address('users'));
          });
        }
      });

      describe('what is not a string of the application by itself', function () {
        it('a string in an array is a path as it stands', async function () {
          const app = await startAtMembers();

          assertError(await rejection(() => app.component('users-page').contextRouter.load(['?page=2'])), 'AUR3401', '?page=2');

          await app.settled();
          assert.strictEqual(app.page, 'users members');
          assert.strictEqual(app.tab.href, address('users/members'));
        });

        it('the path of an object in an array is the route of the component that asks', async function () {
          const app = await startAtMembers();

          assert.strictEqual(await app.component('users-page').contextRouter.load([{ path: '?page=2' }]), true);

          assert.strictEqual(app.page, 'users');
          assert.strictEqual(app.tab.href, address('users?page=2'));
        });

        it('a string that a canLoad hook returns is the start page with that query', async function () {
          const app = await startAtMembers({ aboutCanLoad: '?denied=1' });

          await app.router.load('about');
          await app.settled();

          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.tab.href, address('?denied=1'));
        });

        it('an address with nothing but a query is the start page, when the application is opened at it', async function () {
          const app = await start({ at: '?page=1' });

          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.tab.href, address('?page=1'));
          assert.strictEqual(app.current.query.toString(), 'page=1', 'current route query');
        });

        it('an address with nothing but a query is the start page, when the browser goes back to it', async function () {
          const app = await start({ at: '?page=1' });
          assert.strictEqual(await app.router.load('users/members'), true);
          assert.strictEqual(app.page, 'users members');

          await app.navigated(() => app.tab.back());

          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.tab.href, address('?page=1'));
        });

        if (useHash) {
          for (const [name, registrations] of [['', []], [', with LegacyUrlSyntax', [LegacyUrlSyntax]]] as const) {
            it(`an address with nothing but a query behind its # is the start page${name}`, async function () {
              const app = await start({ address: `${origin}/#?page=1`, registrations: [...registrations] });

              assert.strictEqual(app.page, 'home');
              assert.strictEqual(app.tab.href, address('?page=1'));
              assert.strictEqual(app.current.query.toString(), 'page=1', 'current route query');
            });
          }
        }
      });

      describe('a viewport next to such a path', function () {
        it('is an error, and nothing happens', async function () {
          const app = await startAtMembers();
          app.started.length = 0;

          const err = await rejection(() => app.router.load({ path: '?page=2', viewport: 'side' }));

          // What is wrong with this object stands right behind it, in front of what an instruction is in general.
          assertError(err, 'AUR3400', 'Invalid instruction { path: \'?page=2\', viewport: \'side\' }: a query-only or fragment-only path keeps the page that is shown, so an object with one cannot name a viewport. An instruction is a path');
          assert.deepStrictEqual(app.started, [], 'no navigation started');
          assertKept(app, '');
        });

        it('the error says why such an object cannot name a viewport, before what an instruction is; without the viewport the page is kept', async function () {
          const app = await startAtMembers();

          for (const [path, quoted] of [['?x=1', '{ path: \'?x=1\', viewport: \'v\' }'], ['#top', '{ path: \'#top\', viewport: \'v\' }']]) {
            // With useUrlFragmentHash the text after a # is a route, so only a query keeps the page there.
            if (useHash && path === '#top') continue;
            const err = await rejection(() => app.router.load({ path, viewport: 'v' }));
            assert.strictEqual(
              err.message.split('\n\nFor more information')[0],
              `AUR3400: Invalid instruction ${quoted}: a query-only or fragment-only path keeps the page that is shown, so an object with one cannot name a viewport. An instruction is a path (a string), a component (a class, a custom element view model, or a custom element definition, whole or partial), or an instruction object: { route, params?, viewport?, children? } or { path, params?, viewport? }. In the first object, 'route' takes a route id (a string) or a component, and 'component' is another key for 'route'.`,
            );
          }

          assert.strictEqual(await app.router.load({ path: '?x=1' }), true);
          assertKept(app, '?x=1');
        });

        // An object that names no viewport can have the key all the same, as an object has that an application
        // fills in step by step.
        for (const viewport of ['', null]) {
          it(`is none where the viewport has no name: ${JSON.stringify(viewport)}`, async function () {
            const app = await startAtMembers();

            assert.strictEqual(await app.router.load({ path: '?page=2', viewport }), true);

            assertKept(app, '?page=2');
          });
        }
      });

      describe('the href of a link', function () {
        for (const attribute of ['load', 'href']) {
          it(`by ${attribute} is the address of the page with the query, when the link is bound and when its value changes`, async function () {
            const app = await startAtMembers({
              base: 'app/',
              layoutMarkup: `<template if.bind="linked">${linkTo('?page=2', attribute)}<a data-by="bound" ${attribute}.bind="target"></a></template>`,
            });
            const users = app.component('users-page');

            users.linked = true;
            await tasksSettled();
            assert.strictEqual(app.link(attribute).getAttribute('href'), address('users/members?page=2', 'app/'), 'href when bound');
            assert.strictEqual(app.link('bound').getAttribute('href'), address('users/members?page=2', 'app/'), 'href of the bound value');

            users.target = '?page=3';
            await tasksSettled();
            assert.strictEqual(app.link('bound').getAttribute('href'), address('users/members?page=3', 'app/'), 'href after the value changed');

            // An object that holds such a path is a target like the string.
            users.target = { path: '?', params: { page: '4' } };
            await tasksSettled();
            assert.strictEqual(app.link('bound').getAttribute('href'), address('users/members?page=4', 'app/'), 'href for an object');
          });

          it(`by ${attribute} in a page that is being loaded has the address of the page before it`, async function () {
            const app = await start({ pageMarkup: linkTo('?page=2', attribute) });
            assert.strictEqual(await app.router.load('about'), true);

            assert.strictEqual(await app.router.load('users/members'), true);

            assert.strictEqual(app.component('members-page').hrefWhenAttached, address('about?page=2'));
          });

          it(`by ${attribute} in the root component has the address of the start page before the router has shown anything`, async function () {
            const app = await start({ at: 'users/members', rootMarkup: linkTo('?lang=en', attribute) });

            assert.strictEqual(app.rootComponent.hrefWhenAttached, address('?lang=en'));
          });

          if (!useHash) {
            it(`by ${attribute} to a fragment is the address of the page with its query and the fragment`, async function () {
              const app = await startAtMembers({ layoutMarkup: `<template if.bind="linked">${linkTo('#top', attribute)}</template>` });
              assert.strictEqual(await app.router.load('?page=2'), true);

              app.component('users-page').linked = true;
              await tasksSettled();

              assert.strictEqual(app.link(attribute).getAttribute('href'), address('users/members?page=2#top'));
            });
          }
        }
      });

      describe('a generated path', function () {
        // For such a string each generator answers as it does for the path of the page from the root.
        it('is the path of the page with the query', async function () {
          const app = await startAtMembers();
          const members = app.component('members-page');
          const users = app.component('users-page');
          const expected = rooted('users/members?page=2');

          assert.strictEqual(await app.router.generatePath('?page=2'), expected, 'IRouter.generatePath');
          assert.strictEqual(await app.router.generatePath('?page=2', members.context), expected, 'IRouter.generatePath with a context');
          assert.strictEqual(await users.contextRouter.generatePath('?page=2'), expected, 'IContextRouter.generatePath');
          assert.strictEqual(await members.context.generateRelativePath('?page=2'), expected, 'generateRelativePath');
          assert.strictEqual(await users.context.generateRootedPath('?page=2'), expected, 'generateRootedPath');
          assert.strictEqual(await users.context.generateRootedPath({ path: '?', params: { page: '2' } }), expected, 'generateRootedPath for an object');

          assert.strictEqual(await app.router.generatePath('/users/members?page=2'), expected, 'IRouter.generatePath for the path of the page');
          assert.strictEqual(await members.context.generateRelativePath('/users/members?page=2'), expected, 'generateRelativePath for the path of the page');
          assert.strictEqual(await users.context.generateRootedPath('/users/members?page=2'), expected, 'generateRootedPath for the path of the page');
          assert.deepStrictEqual(app.calls, [], 'nothing is navigated to');
        });

        if (!useHash) {
          it('is the path of the page with its query and the fragment', async function () {
            const app = await startAtMembers();
            assert.strictEqual(await app.router.load('?page=2'), true);
            const users = app.component('users-page');
            const expected = 'users/members?page=2#top';

            assert.strictEqual(await app.router.generatePath('#top'), expected, 'IRouter.generatePath');
            assert.strictEqual(await users.context.generateRelativePath('#top'), expected, 'generateRelativePath');
            assert.strictEqual(await users.context.generateRootedPath('#top'), expected, 'generateRootedPath');
          });
        }

        it('with LegacyUrlSyntax is the address of the page as that syntax writes it', async function () {
          const app = await start({ viewports: twoViewports, registrations: [LegacyUrlSyntax] });
          assert.strictEqual(await app.router.load([{ route: 'reports', viewport: 'left' }, { route: 'notes', viewport: 'right' }]), true);
          const expected = rooted('reports+notes?page=2');

          assert.strictEqual(await app.router.generatePath('?page=2'), expected, 'IRouter.generatePath');
          assert.strictEqual(await app.rootContext.generateRelativePath('?page=2'), expected, 'generateRelativePath');
          assert.strictEqual(await app.rootContext.generateRootedPath('?page=2'), expected, 'generateRootedPath');
        });
      });
    });
  }
});
