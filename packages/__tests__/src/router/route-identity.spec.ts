import { Class, ILogEvent, ISink, LogLevel, LoggerConfiguration, Registration, resolve } from '@aurelia/kernel';
import { IChildRouteConfig, IContextRouter, IRouteConfig, IRouteContext, IRouter, IRouterEvents, NavigationEndEvent, NavigationInstruction, NavigationStartEvent, NavigationStrategy, Params, route, RouterConfiguration, RouteType } from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, IHistory, ILocation, IWindow, lifecycleHooks } from '@aurelia/runtime-html';
import { assert, TestContext } from '@aurelia/testing';

/**
 * An object that an application hands to the router names a route: by the id of the route, or by its component.
 * `{ route }` is such an object, and `component` is another name for `route`; a component given by itself is one
 * too. The route is looked up among the routes of the component that asks, then among those of each parent, nearest
 * first, and the navigation happens where it is found. What such an object names is never read as a path, and no
 * fallback answers for it: a route that is not found is an error, raised before any navigation starts.
 *
 * An object can hold a path instead: `{ path, params?, viewport? }`. It is read exactly like the string, with a
 * viewport to send it to, and with the values for the parameters that its path names.
 */
describe('router/route-identity.spec.ts', function () {
  const origin = 'https://example.test/';

  /**
   * What the router sees of a browser tab: the address bar and its session history. Every address goes through the
   * platform's URL parser, as it does in a browser.
   */
  class BrowserTab {
    public readonly document: { baseURI: string };
    private readonly entries: URL[];
    private index: number = 0;

    /**
     * @param base - The folder the application is deployed in, for example `app/`. It is what `<base href>` says.
     */
    public constructor(address: string, base: string = '') {
      this.document = { baseURI: `${origin}${base}` };
      this.entries = [new URL(address)];
    }

    public get href(): string { return this.entries[this.index].href; }
    public get pathname(): string { return this.entries[this.index].pathname; }
    public get search(): string { return this.entries[this.index].search; }
    public get hash(): string { return this.entries[this.index].hash; }
    /** The number of history entries of the tab. */
    public get length(): number { return this.entries.length; }

    public pushState(_state: unknown, _title: string, url: string): void {
      this.entries.splice(++this.index, this.entries.length, new URL(url, origin));
    }

    public replaceState(_state: unknown, _title: string, url: string): void {
      this.entries[this.index] = new URL(url, origin);
    }

    public addEventListener(): void { /* no test of this spec goes Back */ }
    public removeEventListener(): void { /* see above */ }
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

  /**
   * The error of a call that the router does not carry out. `load` hands every such error over as a promise that
   * rejects, so that one `catch` behind the call sees it: a call that throws fails the test.
   */
  async function rejection(call: () => unknown): Promise<Error> {
    let returned: unknown;
    try {
      returned = call();
    } catch (err) {
      throw new Error(`The call threw, where it has to return a promise that rejects: ${(err as Error).message}`);
    }
    assert.instanceOf(returned, Promise, 'the call returns a promise');
    try {
      await returned;
    } catch (err) {
      return err as Error;
    }
    throw new Error('The call succeeded.');
  }

  /** The error of a path generation that must fail, whether it throws at once or rejects. */
  async function failure(generate: () => unknown): Promise<Error> {
    try {
      await generate();
    } catch (err) {
      return err as Error;
    }
    throw new Error('A path was generated.');
  }

  function assertError(err: Error, code: string, ...texts: string[]): void {
    assert.strictEqual(err.message.startsWith(`${code}:`), true, `expected ${code}, got: ${err.message}`);
    for (const text of texts) {
      assert.strictEqual(err.message.includes(text), true, `expected '${text}' in: ${err.message}`);
    }
  }

  /**
   * Asserts that `actual` is the object `expected`. A routing context, and a component that holds one, is not handed
   * to `assert.strictEqual` itself: where that fails, it writes both objects out for its message, and from a context
   * that is most of the application.
   */
  function assertSame(actual: unknown, expected: object, message: string): void {
    assert.strictEqual(actual === expected, true, message);
  }

  // The parts of AUR3405, the error for an id or a component that names no route.
  const noRouteWithId = (id: string) => `AUR3405: No route has the id '${id}'.`;
  const noRouteWithComponent = (name: string) => `AUR3405: No route has the component '${name}'.`;
  /** The routes of one component, as the error lists them: the ids, and how many routes are not loaded yet. */
  const routesOf = (component: string, ids: string[], notLoaded: number = 0) =>
    `'${component}' (${ids.length === 0 ? 'no routes' : `route ids: ${ids.map(id => `'${id}'`).join(', ')}`}${notLoaded === 0 ? '' : `; ${notLoaded} not loaded yet`})`;
  const searched = (...routes: string[]) => `Searched${routes.length > 1 ? ', nearest first' : ''}: ${routes.join(', ')}.`;
  const sharedContext = 'The targets of one call share one context: the one in which the first of them is found.';
  const childrenOnly = 'A child is looked up among the routes of the route above it only.';
  const startedAtRoot = 'The search started at the application root, as it does for IRouter without a context option. resolve(IContextRouter), or the context option, starts it at a component.';
  const otherBranch = 'A route of another branch is reached by a path, or through the route above it: { route, children: [{ route }] }.';
  const asPath = (path: string) => `load="${path}" in a template (path: ${path} next to other options), { path: '${path}' } in code`;
  const isPathOfRoute = (id: string, routeId: string, component: string, path: string) =>
    `'${id}' is a path of the route with the id '${routeId}' in '${component}', and a path is not an id. Write a path as a path: ${asPath(path)}.`;
  const isStartOfPath = (id: string, firstPath: string, component: string, path: string) =>
    `'${id}' is the start of '${firstPath}', the first path of a route in '${component}'. A route without an id of its own has its first path as its id. Give the route an id (id: '${id}'), or write { path: '${path}', params }, or { route: '${firstPath}', params }.`;
  const looksLikePath = (id: string) => `'${id}' looks like a path, and a route id is never read as a path.`;
  const writeAsPath = (path: string) => `Write a path as a path: ${asPath(path)}.`;
  const byIdAlone = (id: string, component: string) =>
    `route: ${id} in a template, { route: '${id}' } in code. The lookup goes on to the routes of the parents by itself, and finds '${id}' in '${component}'.`;

  @customElement({ name: 'home-page', template: 'home' })
  class Home { }

  @customElement({ name: 'about-page', template: 'about' })
  class About { }

  @customElement({ name: 'contact-page', template: 'contact' })
  class Contact { }

  @customElement({ name: 'not-found-page', template: 'not found' })
  class NotFound { }

  @customElement({ name: 'item-page', template: 'item ${id}' })
  class Item {
    public id: string = '';
    public loading(params: Params): void { this.id = params.id!; }
  }

  @customElement({ name: 'order-page', template: 'order ${no}' })
  class Order {
    public no: string = '';
    public loading(params: Params): void { this.no = params.no!; }
  }

  @customElement({ name: 'admins-page', template: 'admins' })
  class Admins { }

  @customElement({ name: 'local-about-page', template: 'about the users' })
  class LocalAbout { }

  @customElement({ name: 'section-page', template: 'section ${section}' })
  class Section {
    public section: string = '';
    public loading(params: Params): void { this.section = params.section!; }
  }

  /** A component that asks the router from where it stands: with its own router, and with its own routing context. */
  abstract class Asking {
    public readonly router: IRouter = resolve(IRouter);
    public readonly contextRouter: IContextRouter = resolve(IContextRouter);
    public readonly context: IRouteContext = resolve(IRouteContext);
  }

  // A page without child routes: every route that it can name is a route of one of its parents.
  @customElement({ name: 'members-page', template: 'members' })
  class Members extends Asking { }

  const apps: Aurelia[] = [];
  afterEach(async function () {
    for (const au of apps.splice(0)) {
      if (au.isRunning) await au.stop(true);
    }
  });

  for (const useHash of [false, true]) {
    describe(useHash ? 'hash mode' : 'history mode', function () {
      /** The address of an application path, as the tab shows it. */
      const address = (path: string, base: string = '') => `${origin}${base}${useHash ? '#/' : ''}${path}`;
      /** A generated path that starts at the application root. */
      const rooted = (path: string) => `${useHash ? '/#/' : ''}${path}`;

      interface IOpenOptions {
        /** The application path in the address bar when the tab opens the application. */
        at?: string;
        /** The folder the application is deployed in, for example `app/`. Empty for the root of the site. */
        base?: string;
        /** The router option `useEagerLoading`: every route configuration is read when the application starts. */
        eager?: boolean;
      }

      async function open(root: Class<object>, { at = '', base = '', eager = false }: IOpenOptions = {}) {
        const ctx = TestContext.create();
        const { container } = ctx;
        const tab = new BrowserTab(address(at, base), base);
        container.register(
          LoggerConfiguration.create({ level: LogLevel.warn, sinks: [RouterLog] }),
          RouterConfiguration.customize({ useUrlFragmentHash: useHash, useEagerLoading: eager }),
          Registration.instance(IWindow, tab),
          Registration.instance(IHistory, tab),
          Registration.instance(ILocation, tab),
        );
        const host = ctx.createElement('div');
        const au = new Aurelia(container);
        apps.push(au);
        await au.app({ component: root, host }).start();

        const router = container.get(IRouter);
        const events = container.get(IRouterEvents);
        const navigations: string[] = [];
        const requests: NavigationStartEvent['instructions'][] = [];
        let ended: NavigationEndEvent['finalInstructions'] | null = null;
        events.subscribe('au:router:navigation-start', event => { navigations.push('start'); requests.push(event.instructions); });
        events.subscribe('au:router:navigation-end', event => { navigations.push('end'); ended = event.finalInstructions; });
        events.subscribe('au:router:navigation-cancel', () => { navigations.push('cancel'); });
        events.subscribe('au:router:navigation-error', () => { navigations.push('error'); });
        return {
          host,
          tab,
          router,
          /** The routing context of the root component. */
          root: container.get(IRouteContext),
          log: (container.getAll(ISink).find(sink => sink instanceof RouterLog) as RouterLog).lines,
          /** The events of every navigation since the application opened. */
          navigations,
          /** The instructions that each of those navigations started with. */
          requests,
          /** The instructions that the last navigation ended with, as the router hands them to the application. */
          get finalInstructions(): NavigationEndEvent['finalInstructions'] { return ended!; },
          /** The rendered page, as the user reads it. */
          get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
          /** The view model of a component that is on the page. */
          component<T extends object>(name: string): T { return CustomElement.for<T>(host.querySelector(name)!).viewModel; },
          /** Waits until the router has finished what it is doing, a navigation that restores the previous page included. */
          async settled(): Promise<void> {
            await tasksSettled();
            for (let i = 0; router.isNavigating && i < 100; ++i) await new Promise(resolve => setTimeout(resolve));
            await tasksSettled();
          },
        };
      }

      type App = Awaited<ReturnType<typeof open>>;

      /**
       * What a call leaves behind that the router did not carry out, because it raised the error before any
       * navigation started: no event of a navigation, no entry in the history, and the page as it was.
       */
      function assertNothingHappened(app: App, page: string, path: string, entries: number = app.tab.length): void {
        assert.deepStrictEqual(app.navigations, [], 'no navigation started');
        assert.strictEqual(app.page, page, 'the page stays as it was');
        assert.strictEqual(app.tab.href, address(path), 'the address stays as it was');
        assert.strictEqual(app.tab.length, entries, 'the history has no new entry');
      }

      interface IAppOptions {
        /** The `fallback` of the root component: the id of the route for a path that names no route. */
        fallback?: boolean;
        /** Whether the users layout has a route with the id `about`, like the root. */
        localAbout?: boolean;
        /** Whether the users layout has a route that takes any name as its parameter. */
        section?: boolean;
        /** Whether the users layout has a second viewport, named `side`. */
        side?: boolean;
        /** Whether the root has a second viewport, named `side`. */
        rootSide?: boolean;
      }

      // An application with a few pages, and a users layout with pages of its own. A route with an `id` is named by it;
      // any other route has its first path as its id.
      //
      //     app-root        '' and home | about (path about-us) | users | items/:id | order (path orders/:no) | old-about (a redirect)
      //       users-page    members | managers (path admins)
      function createApp({ fallback = false, localAbout = false, section = false, side = false, rootSide = false }: IAppOptions = {}) {
        // Without a default of its own, the viewport of the root would show the start page.
        const sideViewport = ' [<au-viewport name="side" default.bind="null"></au-viewport>]';

        @route({
          routes: [
            { path: 'members', component: Members },
            { id: 'managers', path: 'admins', component: Admins },
            ...(localAbout ? [{ id: 'about', path: 'about-users', component: LocalAbout }] : []),
            ...(section ? [{ id: 'section', path: ':section', component: Section }] : []),
          ],
        })
        @customElement({ name: 'users-page', template: `users <au-viewport></au-viewport>${side ? sideViewport : ''}` })
        class Users extends Asking {
          public static created: number = 0;
          public constructor() {
            super();
            ++Users.created;
          }
        }

        @route({
          ...(fallback ? { fallback: 'not-found' } : {}),
          routes: [
            { path: ['', 'home'], component: Home },
            { id: 'about', path: 'about-us', component: About },
            { path: 'users', component: Users },
            { path: 'items/:id', component: Item },
            { id: 'order', path: 'orders/:no{{^\\d+$}}', component: Order },
            { path: 'old-about', redirectTo: 'about-us' },
            ...(fallback ? [{ path: 'not-found', component: NotFound }] : []),
          ],
        })
        @customElement({ name: 'app-root', template: `<au-viewport></au-viewport>${rootSide ? sideViewport : ''}` })
        class Root { }

        return { Root, Users };
      }

      const rootIds = ['', 'about', 'users', 'items/:id', 'order', 'old-about'];
      const usersIds = ['members', 'managers'];
      const atRoot = routesOf('app-root', rootIds);
      const atUsers = routesOf('app-root/users-page', usersIds);
      const atMembers = routesOf('app-root/users-page/members-page', []);

      /** Opens the application at the members page, which is where most of the tests ask from. */
      async function openAtMembers(options: IAppOptions = {}) {
        const { Root, Users } = createApp(options);
        const app = await open(Root, { at: 'users/members' });
        assert.strictEqual(app.page, `users members${options.side ? ' []' : ''}${options.rootSide ? ' []' : ''}`);
        app.navigations.length = 0;
        // Added to the application itself, which reads the page and the last instructions when it is asked.
        return Object.assign(app, { Users, members: app.component<Members>('members-page'), users: app.component<Asking>('users-page') });
      }

      describe('what names a route', function () {
        it('{ route } names a route by its id, and component is another name for route', async function () {
          const app = await open(createApp().Root);
          assert.strictEqual(app.page, 'home');

          assert.strictEqual(await app.router.load({ route: 'about' }), true);
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.tab.href, address('about-us'));

          assert.strictEqual(await app.router.load({ component: 'users' }), true);
          assert.strictEqual(app.page, 'users');
          assert.strictEqual(app.tab.href, address('users'));

          assert.strictEqual(await app.router.load({ route: 'items/:id', params: { id: '7' } }), true);
          assert.strictEqual(app.page, 'item 7');
          assert.strictEqual(app.tab.href, address('items/7'));
        });

        it('the empty id is an id like any other', async function () {
          const app = await open(createApp().Root, { at: 'about-us' });
          assert.strictEqual(app.page, 'about');

          // The first path of the start page is the empty path, and so that is its id.
          assert.strictEqual(await app.router.load({ route: '' }), true);
          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.tab.href, address(''));
        });

        // A route is also named by its component: the class, its definition, an instance, or a function that
        // returns the class. Both keys take each of them, and so does the place of the object itself.
        const byComponent: [form: string, target: () => NavigationInstruction][] = [
          ['the class', () => About],
          ['the class under route', () => ({ route: About })],
          ['the class under component', () => ({ component: About })],
          ['the definition under route', () => ({ route: CustomElement.getDefinition(About) })],
          ['an instance under route', () => ({ route: new About() })],
          ['a function that returns the class, under route', () => ({ route: () => About })],
          ['a function that returns the class, under component', () => ({ component: () => About })],
        ];
        for (const [form, target] of byComponent) {
          it(`a component names its route: ${form}`, async function () {
            const app = await open(createApp().Root);

            assert.strictEqual(await app.router.load(target()), true);

            assert.strictEqual(app.page, 'about');
            assert.strictEqual(app.tab.href, address('about-us'));
          });
        }

        // A module stands in for `import('./about-page')`. It is imported first, and then its component is looked up.
        const byModule: [form: string, target: () => NavigationInstruction][] = [
          ['a module under route', () => ({ route: Promise.resolve({ default: About }) })],
          ['a module under component', () => ({ component: Promise.resolve({ default: About }) })],
          ['a function that returns a module, under route', () => ({ route: (() => Promise.resolve({ default: About })) as unknown as RouteType })],
        ];
        for (const [form, target] of byModule) {
          it(`a component that has to be imported names its route: ${form}`, async function () {
            const app = await open(createApp().Root);

            assert.strictEqual(await app.router.load(target()), true);

            assert.strictEqual(app.page, 'about');
            assert.strictEqual(app.tab.href, address('about-us'));
          });
        }

        it('a child is named like its parent: a string below an object is an id', async function () {
          const app = await open(createApp().Root);

          assert.strictEqual(await app.router.load({ route: 'users', children: ['managers'] }), true);
          assert.strictEqual(app.page, 'users admins');
          assert.strictEqual(app.tab.href, address('users/admins'));

          assert.strictEqual(await app.router.load({ route: 'users', children: [{ route: 'members' }] }), true);
          assert.strictEqual(app.page, 'users members');
          assert.strictEqual(app.tab.href, address('users/members'));

          // `admins` is the path of the managers page, and not its id.
          app.navigations.length = 0;
          const err = await rejection(() => app.router.load({ route: 'users', children: ['admins'] }));
          assertError(err, 'AUR3405', noRouteWithId('admins'), searched(atUsers), childrenOnly, isPathOfRoute('admins', 'managers', 'app-root/users-page', 'admins'));
          assertNothingHappened(app, 'users members', 'users/members');
        });

        const unreadable: [what: string, instruction: object][] = [
          ['both route and component', { route: 'about', component: 'users' }],
          ['a viewport and nothing to load', { viewport: 'side' }],
          ['parameters and nothing to load', { params: { id: '7' } }],
          ['a route that has no value', { route: void 0, params: { id: '7' } }],
          ['a component that is null', { component: null }],
          ['a name where route belongs', { name: 'about', params: { id: '7' } }],
          ['a path next to route', { route: 'about', path: 'about-us' }],
          ['the keys of a route configuration', { path: 'about-us', component: About, title: 'About' }],
          ['a path and children', { path: 'users', children: ['members'] }],
          ['a path that is no string', { path: 42 }],
        ];
        for (const [what, instruction] of unreadable) {
          it(`an object with ${what} is an error`, async function () {
            const app = await open(createApp().Root);
            app.navigations.length = 0;

            const err = await rejection(() => app.router.load(instruction as NavigationInstruction));

            assertError(
              err,
              'AUR3400',
              `Invalid instruction ${JSON.stringify(instruction)}`,
              'an object that names a route or a component: { route, params?, viewport?, children? }. The id of the route, or the component, goes under \'route\'; \'component\' is another name for \'route\'. Such an object has one of the two names, and no \'path\'.',
            );
            assertNothingHappened(app, 'home', '');
          });
        }

        it('the error for an object that is no instruction names both shapes of one', async function () {
          const app = await open(createApp().Root);
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: 'about', path: 'about-us' }));

          assertError(err, 'AUR3400', '{ route, params?, viewport?, children? }', '{ path, params?, viewport? }');
          assertNothingHappened(app, 'home', '');
        });

        it('a name without a value counts as not written', async function () {
          const app = await open(createApp().Root);

          assert.strictEqual(await app.router.load({ route: 'about', component: void 0 }), true);

          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.tab.href, address('about-us'));
        });

        it('a path without a value counts as not written, and so do the names next to a path', async function () {
          const app = await open(createApp().Root);

          assert.strictEqual(await app.router.load({ route: 'users', path: void 0 }), true);
          assert.strictEqual(app.page, 'users');

          assert.strictEqual(await app.router.load({ path: 'about-us', route: void 0, component: null }), true);
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.tab.href, address('about-us'));
        });

        it('a navigation strategy names no route', async function () {
          const app = await open(createApp().Root);
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: new NavigationStrategy(() => About) }));

          assertError(err, 'AUR3400', 'Invalid instruction');
          assertNothingHappened(app, 'home', '');
        });
      });

      describe('the id of a route', function () {
        @route({ id: 'declared', path: 'two' })
        @customElement({ name: 'two-page', template: 'two' })
        class Two { }

        @customElement({ name: 'three-page', template: 'three' })
        class Three {
          public static id: string = 'static-id';
        }

        @route('five')
        @customElement({ name: 'five-page', template: 'five' })
        class Five { }

        @customElement({ name: 'six-page', template: 'six' })
        class Six { }

        function createRoot() {
          @route({
            routes: [
              { id: 'written', path: 'one', component: Home },
              Two,
              { path: 'three', component: Three },
              { path: ['four', 'fourth'], component: About },
              { path: 'fifth', component: Five },
              Six,
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }
          return Root;
        }
        const ids = ['written', 'declared', 'static-id', 'four', 'fifth', 'six-page'];

        for (const [id, what, page, path] of [
          ['written', 'the id that is written on the route', 'home', 'one'],
          ['declared', 'the id that the route decorator of the component declares', 'two', 'two'],
          ['static-id', 'the static id of the component', 'three', 'three'],
          ['four', 'the first path of a route without an id', 'about', 'four'],
          ['fifth', 'the first path under which the parent mounts a component, whatever path the component declares', 'five', 'fifth'],
          ['six-page', 'the name of a component that is a route without any configuration', 'six', 'six-page'],
        ]) {
          it(`is ${what}`, async function () {
            const app = await open(createRoot());

            assert.strictEqual(await app.router.load({ route: id }), true);

            assert.strictEqual(app.page, page);
            assert.strictEqual(app.tab.href, address(path));
          });
        }

        for (const [id, why, hint] of [
          ['fourth', 'a path that is not the first', isPathOfRoute('fourth', 'four', 'app-root', '/fourth')],
          ['one', 'the path of a route that has an id', isPathOfRoute('one', 'written', 'app-root', '/one')],
          ['three', 'the path of a route whose component has an id', isPathOfRoute('three', 'static-id', 'app-root', '/three')],
          ['five', 'the path that a component declares, where the parent mounts it under another', ''],
        ]) {
          it(`is not ${why}`, async function () {
            const app = await open(createRoot());
            app.navigations.length = 0;

            const err = await rejection(() => app.router.load({ route: id }));

            assertError(err, 'AUR3405', noRouteWithId(id), searched(routesOf('app-root', ids)), hint);
            assertNothingHappened(app, '', '');
          });
        }

        it('an id that is written wins over the same text as the first path of another route', async function () {
          @route({
            routes: [
              { path: 'reports', component: Home },
              { id: 'reports', path: 'archive', component: About },
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }
          const app = await open(Root);

          assert.strictEqual(await app.router.load({ route: 'reports' }), true);

          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.tab.href, address('archive'));
        });

        @route({ id: 'same' })
        @customElement({ name: 'left-page', template: 'left' })
        class Left { }

        @route({ id: 'same' })
        @customElement({ name: 'right-page', template: 'right' })
        class Right { }

        const duplicates: [how: string, routes: IChildRouteConfig[]][] = [
          ['is written on two routes', [{ id: 'same', path: 'a', component: Home }, { id: 'same', path: 'b', component: About }]],
          ['is written on two routes of one component', [{ id: 'same', path: 'a', component: Home }, { id: 'same', path: 'b', component: Home }]],
          ['is declared by the components of two routes', [{ path: 'a', component: Left }, { path: 'b', component: Right }]],
          ['is written on one route and declared by the component of another', [{ id: 'same', path: 'a', component: Home }, { path: 'b', component: Right }]],
        ];
        for (const [how, routes] of duplicates) {
          it(`an id that ${how} names none of them`, async function () {
            @route({ routes: [...routes, { path: 'c', component: Contact }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }
            const app = await open(Root);
            app.navigations.length = 0;

            const err = await rejection(() => app.router.load({ route: 'same' }));

            assertError(err, 'AUR3406', 'The id \'same\' is written for more than one route of \'app-root\': the routes with the paths \'a\' and \'b\'.');
            assertNothingHappened(app, '', '');

            // The mistake is only met by whoever asks for that id.
            assert.strictEqual(await app.router.load({ route: 'c' }), true);
            assert.strictEqual(app.page, 'contact');
          });
        }

        it('the routes of one component share the id that the component declares, and the path that takes most of the parameters is used', async function () {
          @route({ id: 'editor' })
          @customElement({ name: 'editor-page', template: 'editor ${text}' })
          class Editor {
            public text: string = '';
            public loading(params: Params): void { this.text = Object.entries(params).map(([key, value]) => `${key}=${value}`).join(' '); }
          }

          @route({
            routes: [
              { path: 'new', component: Editor },
              { path: 'edit/:id', component: Editor },
              { path: 'edit/:id/:tab/:mode', component: Editor },
              { path: 'edit/:id/:tab', component: Editor },
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }
          const app = await open(Root);

          assert.strictEqual(await app.router.load({ route: 'editor' }), true);
          assert.strictEqual(app.tab.href, address('new'));

          assert.strictEqual(await app.router.load({ route: 'editor', params: { id: '7' } }), true);
          assert.strictEqual(app.page, 'editor id=7');
          assert.strictEqual(app.tab.href, address('edit/7'));

          assert.strictEqual(await app.router.load({ route: 'editor', params: { id: '7', tab: 'text', mode: 'draft' } }), true);
          assert.strictEqual(app.page, 'editor id=7 tab=text mode=draft');
          assert.strictEqual(app.tab.href, address('edit/7/text/draft'));

          assert.strictEqual(await app.router.load({ route: 'editor', params: { id: '8', tab: 'text' } }), true);
          assert.strictEqual(app.page, 'editor id=8 tab=text');
          assert.strictEqual(app.tab.href, address('edit/8/text'));

          // Where the routes are listed, in the error for an id that none of them has, their one id is there once.
          const err = await rejection(() => app.router.load({ route: 'viewer' }));
          assertError(err, 'AUR3405', noRouteWithId('viewer'), searched(routesOf('app-root', ['editor'])));
        });

        it('a route that is loaded on demand keeps the id that it had, and gets the id that its component declares when that is loaded', async function () {
          @route({ id: 'reports-home' })
          @customElement({ name: 'reports-page', template: 'reports' })
          class Reports { }

          @route({
            routes: [
              { path: '', component: Home },
              // stand-in for `component: () => import('./reports-page')`
              { path: 'reports', component: (() => Promise.resolve({ default: Reports })) as unknown as RouteType },
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }
          const app = await open(Root);
          app.navigations.length = 0;

          // Before the component is loaded, nobody knows the id that it declares.
          const err = await rejection(() => app.router.load({ route: 'reports-home' }));
          assertError(err, 'AUR3405', noRouteWithId('reports-home'), searched(routesOf('app-root', ['', 'reports'], 1)));
          assertNothingHappened(app, 'home', '');
          assert.deepStrictEqual(app.log, []);

          assert.strictEqual(await app.router.load({ route: 'reports' }), true);
          assert.strictEqual(app.page, 'reports');
          assert.deepStrictEqual(app.log, [
            'AUR3179: The route with the path \'reports\' of \'app-root\' was known by the id \'reports\' until its component was loaded, which declares the id \'reports-home\'. From now on the route answers to both. Write the id on the route, next to its path, and the route has that one id from the start.',
          ]);

          for (const id of ['reports-home', 'reports']) {
            assert.strictEqual(await app.router.load({ route: '' }), true);
            assert.strictEqual(app.page, 'home');
            assert.strictEqual(await app.router.load({ route: id }), true, id);
            assert.strictEqual(app.page, 'reports', id);
            assert.strictEqual(app.tab.href, address('reports'), id);
          }
        });

        it('a route that has several paths has the first of them as its id, and the error says so for another one', async function () {
          const app = await open(createApp().Root, { at: 'about-us' });
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: 'home' }));

          assertError(err, 'AUR3405', noRouteWithId('home'), searched(atRoot), isPathOfRoute('home', '', 'app-root', '/home'), startedAtRoot, otherBranch);
          assertNothingHappened(app, 'about', 'about-us');
        });

        it('a route with a parameter in its first path has that whole path as its id, and the error says so for the start of it', async function () {
          const app = await open(createApp().Root);
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: 'items', params: { id: '7' } }));

          assertError(err, 'AUR3405', noRouteWithId('items'), searched(atRoot), isStartOfPath('items', 'items/:id', 'app-root', '/items/:id'));
          assertNothingHappened(app, 'home', '');
        });
      });

      describe('where a route is looked up', function () {
        it('among the routes of the component that asks, then of each parent, nearest first', async function () {
          const app = await openAtMembers();

          // The members page has no routes. The route is one of the users layout, which stays as it is.
          assert.strictEqual(await app.members.contextRouter.load({ route: 'managers' }), true);
          assert.strictEqual(app.page, 'users admins');
          assert.strictEqual(app.tab.href, address('users/admins'));
          assert.strictEqual(app.Users.created, 1, 'the users layout stays');
          assert.strictEqual(app.component<Asking>('users-page'), app.users);
        });

        it('up to the root, where the navigation then replaces what is below the root', async function () {
          const app = await openAtMembers();

          assert.strictEqual(await app.members.contextRouter.load({ route: 'about' }), true);

          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.tab.href, address('about-us'));
        });

        it('the nearest route with the id wins', async function () {
          const app = await openAtMembers({ localAbout: true });

          assert.strictEqual(await app.members.contextRouter.load({ route: 'about' }), true);
          assert.strictEqual(app.page, 'users about the users');
          assert.strictEqual(app.tab.href, address('users/about-users'));

          // The same id from the root is the route of the root.
          assert.strictEqual(await app.router.load({ route: 'about' }), true);
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.tab.href, address('about-us'));
        });

        it('IRouter starts at the root, and with the context option at that component', async function () {
          const app = await openAtMembers();

          const err = await rejection(() => app.members.router.load({ route: 'managers' }));
          assertError(err, 'AUR3405', noRouteWithId('managers'), searched(atRoot), startedAtRoot, otherBranch);
          assertNothingHappened(app, 'users members', 'users/members');

          assert.strictEqual(await app.members.router.load({ route: 'managers' }, { context: app.members }), true);
          assert.strictEqual(app.page, 'users admins');
        });

        it('an id that only another branch has is not found, and the error lists what was searched', async function () {
          const { Root } = createApp();
          const app = await open(Root, { at: 'about-us' });
          app.navigations.length = 0;

          // From the root, the pages of the users layout are another branch.
          const err = await rejection(() => app.router.load({ route: 'members' }));
          assertError(err, 'AUR3405', `${noRouteWithId('members')} ${searched(atRoot)} ${startedAtRoot} ${otherBranch}`);
          assertNothingHappened(app, 'about', 'about-us');

          assert.strictEqual(await app.router.load({ route: 'users', children: [{ route: 'members' }] }), true);
          assert.strictEqual(app.page, 'users members');
        });

        it('the error lists every component that was searched, nearest first', async function () {
          const app = await openAtMembers();

          const err = await rejection(() => app.members.contextRouter.load({ route: 'nowhere' }));

          assertError(err, 'AUR3405', `${noRouteWithId('nowhere')} ${searched(atMembers, atUsers, atRoot)} ${otherBranch}`);
          assertNothingHappened(app, 'users members', 'users/members');
        });

        it('the context in which the route is found is the context of the instructions, and the options of the caller stay as they are', async function () {
          const app = await openAtMembers();
          const options = { context: app.members };

          const toAbout = await app.router.createViewportInstructions({ route: 'about' }, options, null, false, true);
          assertSame(toAbout.options.context, app.members.context.root, 'found at the root');
          assertSame(options.context, app.members, 'the options of the caller');

          // The same options start the next lookup at the members page again.
          const toManagers = await app.router.createViewportInstructions({ route: 'managers' }, options, null, false, true);
          assertSame(toManagers.options.context, app.users.context, 'found in the users layout');
          assertSame(options.context, app.members, 'the options of the caller');
        });

        it('a viewport takes no part in the lookup', async function () {
          const app = await openAtMembers({ localAbout: true, rootSide: true });

          // The root has a route with the id about and a viewport named side. The users layout is nearer and has the
          // id as well, so its route is the one that is named. It has no such viewport, which is the error that a
          // missing viewport always was.
          const err = await rejection(() => app.members.contextRouter.load({ route: 'about', viewport: 'side' }));
          await app.settled();

          assertError(err, 'AUR3174');
          assert.strictEqual(app.page, 'users members []');
        });

        describe('the targets of one call share the context of the first', function () {
          it('a later route is looked up in the context in which the first was found', async function () {
            const app = await openAtMembers({ side: true });

            assert.strictEqual(await app.members.contextRouter.load([{ route: 'managers' }, { route: 'members', viewport: 'side' }]), true);

            assert.strictEqual(app.page, 'users admins [members]');
          });

          it('a later route that this context does not have is not found, although the component that asks has it', async function () {
            const app = await openAtMembers({ side: true });

            // The first is found at the root. The users layout, which asks, has the second; the root has not.
            const err = await rejection(() => app.users.contextRouter.load([{ route: 'about' }, { route: 'managers', viewport: 'side' }]));

            assertError(err, 'AUR3405', `${noRouteWithId('managers')} ${searched(atRoot)} ${sharedContext} ${otherBranch}`);
            assertNothingHappened(app, 'users members []', 'users/members');
          });

          it('a later path is a path in that context, and ./ in front of it means nothing', async function () {
            for (const path of ['members', './members']) {
              const app = await openAtMembers({ side: true });

              assert.strictEqual(await app.members.contextRouter.load([{ route: 'managers' }, path]), true, path);

              assert.strictEqual(app.page, 'users admins [members]', path);
            }
          });

          for (const path of ['../about-us', '/about-us', './../about-us', '..']) {
            it(`a later path cannot select another context: ${path}`, async function () {
              const app = await openAtMembers({ side: true });

              const err = await rejection(() => app.members.contextRouter.load([{ route: 'managers' }, path]));

              assertError(err, 'AUR3408', `The path '${path}'`, 'Behind a route or a component in the same call, a path can start with neither');
              assertNothingHappened(app, 'users members []', 'users/members');
            });
          }

          it('behind a path, a route is looked up in the context that the path selects, and nowhere else', async function () {
            const app = await openAtMembers({ side: true });

            assert.strictEqual(await app.members.contextRouter.load(['../admins', { route: 'members', viewport: 'side' }]), true);
            assert.strictEqual(app.page, 'users admins [members]');

            // The path selects the users layout. The root has the route with the id about; the users layout has not.
            app.navigations.length = 0;
            const err = await rejection(() => app.users.contextRouter.load(['admins', { route: 'about', viewport: 'side' }]));
            assertError(err, 'AUR3405', `${noRouteWithId('about')} ${searched(atUsers)} ${sharedContext} ${otherBranch}`);
            assertNothingHappened(app, 'users admins [members]', 'users/admins');
          });
        });

        it('a child is looked up among the routes of its parent, and not above', async function () {
          const app = await open(createApp().Root);
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: 'users', children: [{ route: 'about' }] }));

          assertError(err, 'AUR3405', `${noRouteWithId('about')} ${searched(atUsers)} ${childrenOnly} ${otherBranch}`);
          assertNothingHappened(app, 'home', '');
        });

        describe('by component', function () {
          @customElement({ name: 'profile-page', template: 'profile' })
          class Profile { }

          /**
           * The users layout has the profile page behind a route that is loaded on demand. The root has it too:
           * as a route that is known from the start, or behind another route that is loaded on demand.
           */
          function createProfileApp(rootHasItLoaded: boolean) {
            const imports = { users: 0, root: 0 };

            @route({
              routes: [
                { path: 'members', component: Members },
                // stand-in for `component: () => import('./profile-page')`
                { path: 'profile', component: (() => { ++imports.users; return Promise.resolve({ default: Profile }); }) as unknown as RouteType },
              ],
            })
            @customElement({ name: 'users-page', template: 'users <au-viewport></au-viewport>' })
            class Users { }

            @route({
              routes: [
                { path: '', component: Home },
                { path: 'users', component: Users },
                { path: 'me', component: rootHasItLoaded ? Profile : (() => { ++imports.root; return Promise.resolve({ default: Profile }); }) as unknown as RouteType },
              ],
            })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }

            return { Root, imports };
          }

          it('a component is found in the routes of a parent', async function () {
            const app = await openAtMembers();

            assert.strictEqual(await app.members.contextRouter.load(About), true);

            assert.strictEqual(app.page, 'about');
            assert.strictEqual(app.tab.href, address('about-us'));
          });

          it('a route that is known wins over a nearer route that is not loaded yet, until that one is loaded', async function () {
            const { Root, imports } = createProfileApp(true);
            const app = await open(Root, { at: 'users/members' });
            const members = app.component<Members>('members-page');

            // Nothing tells that the users layout has the component as well: its route is not loaded.
            assert.strictEqual(await members.contextRouter.load(Profile), true);
            assert.strictEqual(app.page, 'profile');
            assert.strictEqual(app.tab.href, address('me'));
            assert.deepStrictEqual(imports, { users: 0, root: 0 });

            // A visit loads the route of the users layout. From then on it is the nearest route that is known.
            assert.strictEqual(await app.router.load('users/profile'), true);
            assert.strictEqual(await app.router.load('users/members'), true);
            assert.strictEqual(await app.component<Members>('members-page').contextRouter.load({ route: Profile }), true);
            assert.strictEqual(app.page, 'users profile');
            assert.strictEqual(app.tab.href, address('users/profile'));
          });

          it('a component that no known route has is looked for behind the routes that are loaded on demand, nearest first', async function () {
            const { Root, imports } = createProfileApp(false);
            const app = await open(Root, { at: 'users/members' });
            const members = app.component<Members>('members-page');

            assert.strictEqual(await members.contextRouter.load(Profile), true);

            assert.strictEqual(app.page, 'users profile');
            assert.strictEqual(app.tab.href, address('users/profile'));
            assert.deepStrictEqual(imports, { users: 1, root: 0 }, 'the routes of the root are not loaded for it');
          });

          it('a component that no route has is not found, and the error names it by its element name', async function () {
            const app = await openAtMembers();

            const err = await rejection(() => app.members.contextRouter.load({ route: Contact }));

            assertError(err, 'AUR3405', `${noRouteWithComponent('contact-page')} ${searched(atMembers, atUsers, atRoot)} ${otherBranch}`);
            assertNothingHappened(app, 'users members', 'users/members');
          });

          it('a route whose component a navigation strategy picks is passed over', async function () {
            @route({ routes: [{ path: 'members', component: Members }] })
            @customElement({ name: 'users-page', template: 'users <au-viewport></au-viewport>' })
            class Users { }

            @route({
              routes: [
                { path: 'users', component: Users },
                { path: 'picked', component: new NavigationStrategy(() => Contact) },
                { path: 'about-us', component: About },
              ],
            })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }
            const app = await open(Root, { at: 'users/members' });
            const members = app.component<Members>('members-page');
            app.navigations.length = 0;

            const err = await rejection(() => members.contextRouter.load(Contact));
            assertError(err, 'AUR3405', noRouteWithComponent('contact-page'));
            assertNothingHappened(app, 'users members', 'users/members');

            assert.strictEqual(await members.contextRouter.load(About), true);
            assert.strictEqual(app.page, 'about');
          });
        });

        it('routes that are still being resolved are waited for', async function () {
          // The module of the late page arrives after the first call. Until then nobody knows the route.
          let arrive!: (module: { default: Class<object> }) => void;
          const module = new Promise<{ default: Class<object> }>(resolve => { arrive = resolve; });

          @route({ routes: [{ path: '', component: Home }, { path: 'late', component: module as unknown as RouteType }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const ctx = TestContext.create();
          const { container } = ctx;
          const tab = new BrowserTab(address(''));
          container.register(
            LoggerConfiguration.create({ level: LogLevel.fatal }),
            RouterConfiguration.customize({ useUrlFragmentHash: useHash }),
            Registration.instance(IWindow, tab),
            Registration.instance(IHistory, tab),
            Registration.instance(ILocation, tab),
          );
          const host = ctx.createElement('div');
          const au = new Aurelia(container);
          apps.push(au);

          // The application asks for the late page as soon as its first navigation starts.
          const asked: { result: Promise<boolean> | null } = { result: null };
          const subscription = container.get(IRouterEvents).subscribe('au:router:navigation-start', () => {
            subscription.dispose();
            asked.result = container.get(IRouter).load({ route: 'late' }) as Promise<boolean>;
          });
          const started = au.app({ component: Root, host }).start();
          for (let i = 0; asked.result === null && i < 100; ++i) await new Promise(resolve => setTimeout(resolve));
          assert.notStrictEqual(asked.result, null, 'the application has asked');

          arrive({ default: About });
          await started;

          assert.strictEqual(await asked.result, true);
          assert.strictEqual(host.textContent, 'about');
          assert.strictEqual(tab.href, address('late'));
        });

        it('with useEagerLoading, also below the first level', async function () {
          @route({ routes: [{ id: 'entry', path: 'entries/:id', component: Item }, { path: 'summary', component: About }] })
          @customElement({ name: 'team-page', template: 'team <au-viewport></au-viewport>' })
          class Team extends Asking { }

          @route({ routes: [{ path: 'team', component: Team }, { path: 'members', component: Members }] })
          @customElement({ name: 'users-page', template: 'users <au-viewport></au-viewport>' })
          class Users { }

          @route({ routes: [{ path: 'home', component: Home }, { path: 'users', component: Users }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const app = await open(Root, { at: 'users/team/summary', eager: true });
          assert.strictEqual(app.page, 'users team about');
          const team = app.component<Asking>('team-page');

          assert.strictEqual(await team.contextRouter.generatePath({ route: 'entry', params: { id: '7' } }), 'entries/7');
          assert.strictEqual(await team.context.generateRootedPath({ route: 'entry', params: { id: '7' } }), rooted('users/team/entries/7'));

          assert.strictEqual(await team.contextRouter.load({ route: 'entry', params: { id: '7' } }), true);
          assert.strictEqual(app.page, 'users team item 7');
          assert.strictEqual(app.tab.href, address('users/team/entries/7'));

          // One level up, from the same component.
          assert.strictEqual(await team.contextRouter.load({ route: 'members' }), true);
          assert.strictEqual(app.page, 'users members');
          assert.strictEqual(app.tab.href, address('users/members'));

          // And a child that is looked up below a route that the same call names.
          assert.strictEqual(await app.router.load({ route: 'users', children: [{ route: 'team', children: [{ route: 'entry', params: { id: '8' } }] }] }), true);
          assert.strictEqual(app.page, 'users team item 8');
          assert.strictEqual(app.tab.href, address('users/team/entries/8'));
        });

        for (const eager of [false, true]) {
          it(`a link to a route of a parent has the address that its click opens as its href${eager ? ', also with useEagerLoading' : ''}`, async function () {
            // The links are in a page of the users layout, and their route is a route of that layout.
            @customElement({ name: 'team-page', template: `<a id="route" load.bind="{ route: 'managers' }"></a><a id="path" load="../admins"></a>team` })
            class Team extends Asking { }

            @route({ routes: [{ path: 'team', component: Team }, { id: 'managers', path: 'admins', component: Admins }] })
            @customElement({ name: 'users-page', template: 'users <au-viewport></au-viewport>' })
            class Users { }

            @route({ routes: [{ path: 'home', component: Home }, { path: 'users', component: Users }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }

            for (const id of ['route', 'path']) {
              const app = await open(Root, { at: 'users/team', eager });
              assert.strictEqual(app.page, 'users team');
              const link = app.host.querySelector<HTMLElement>(`#${id}`)!;

              assert.strictEqual(link.getAttribute('href'), address('users/admins'), `the href of the link with a ${id}`);
              assert.strictEqual(await app.component<Asking>('team-page').context.generateRootedPath({ route: 'managers' }), rooted('users/admins'));

              link.click();
              await app.settled();
              assert.strictEqual(app.page, 'users admins', `the page after a click on the link with a ${id}`);
              assert.strictEqual(app.tab.href, address('users/admins'));
              assert.deepStrictEqual(app.log, []);
            }
          });
        }
      });

      describe('what names a route is never read as a path', function () {
        it('the path of a route is not its id', async function () {
          const app = await open(createApp().Root);
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: 'about-us' }));

          assertError(err, 'AUR3405', noRouteWithId('about-us'), searched(atRoot), isPathOfRoute('about-us', 'about', 'app-root', '/about-us'));
          assertNothingHappened(app, 'home', '');

          // The path itself keeps working as a path.
          assert.strictEqual(await app.router.load('about-us'), true);
          assert.strictEqual(app.page, 'about');
        });

        it('no fallback answers for it', async function () {
          const app = await open(createApp({ fallback: true }).Root);
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: 'nowhere' }));
          assertError(err, 'AUR3405', noRouteWithId('nowhere'));
          assertNothingHappened(app, 'home', '');

          const errByComponent = await rejection(() => app.router.load({ component: Contact }));
          assertError(errByComponent, 'AUR3405', noRouteWithComponent('contact-page'));
          assertNothingHappened(app, 'home', '');

          // The fallback is for a path that names no route.
          assert.strictEqual(await app.router.load('nowhere'), true);
          assert.strictEqual(app.page, 'not found');
        });

        it('no route with a parameter takes it for a value', async function () {
          const app = await openAtMembers({ section: true });

          const err = await rejection(() => app.members.contextRouter.load({ route: 'nowhere' }));
          assertError(err, 'AUR3405', noRouteWithId('nowhere'));
          assertNothingHappened(app, 'users members', 'users/members');

          // The same text as a path is a value for the parameter.
          assert.strictEqual(await app.users.contextRouter.load('nowhere'), true);
          assert.strictEqual(app.page, 'users section nowhere');
        });

        it('a route that starts with a parameter is named by its id without the warning for a name of the parent', async function () {
          const app = await openAtMembers({ section: true });

          // `about-us` is a route of the root, and here it is the value of the parameter, as the call says.
          assert.strictEqual(await app.members.contextRouter.load({ route: 'section', params: { section: 'about-us' } }), true);

          assert.strictEqual(app.page, 'users section about-us');
          assert.strictEqual(app.tab.href, address('users/about-us'));
          assert.deepStrictEqual(app.log, []);
        });

        describe('a prefix that selects a context belongs to a path', function () {
          it('../ in front of an id of the parent: the error names the path and the id alone', async function () {
            const app = await openAtMembers();

            const err = await rejection(() => app.members.contextRouter.load({ component: '../managers' }));

            assertError(
              err,
              'AUR3405',
              `${noRouteWithId('../managers')} ${searched(atMembers, atUsers, atRoot)} ${looksLikePath('../managers')} ${writeAsPath('../managers')} Or name the route by its id alone: ${byIdAlone('managers', 'app-root/users-page')} ${otherBranch}`,
            );
            assertNothingHappened(app, 'users members', 'users/members');
          });

          it('with parameters, the error names the id first and says how a path takes parameters', async function () {
            const app = await openAtMembers();

            const err = await rejection(() => app.members.contextRouter.load({ route: '../../order', params: { no: '7' } }));

            assertError(
              err,
              'AUR3405',
              `${looksLikePath('../../order')} Name the route by its id alone: ${byIdAlone('order', 'app-root')} Or write a path as a path: ${asPath('../../order')}. A path names its parameters as segments, such as :id, and takes their values from params.`,
            );
            assertNothingHappened(app, 'users members', 'users/members');
          });

          it('../ in front of an id that a nearer component has as well: the error names the path only', async function () {
            const app = await openAtMembers({ localAbout: true });

            // Without the prefix, the id is the route of the users layout, and not the route of the root that the
            // prefix selects from there.
            const err = await rejection(() => app.users.contextRouter.load({ route: '../about' }));

            assertError(err, 'AUR3405', `${looksLikePath('../about')} ${writeAsPath('../about')} ${otherBranch}`);
            assertNothingHappened(app, 'users members', 'users/members');
          });

          for (const [written, path] of [['/about-us', '/about-us'], ['./about-us', '/about-us'], ['..', '/'], ['.', '/'], ['users/admins', '/users/admins']]) {
            it(`from the root, the error names the path from the root: ${written}`, async function () {
              const app = await open(createApp().Root);
              app.navigations.length = 0;

              const err = await rejection(() => app.router.load({ component: written }));

              assertError(err, 'AUR3405', `${noRouteWithId(written)} ${searched(atRoot)} ${looksLikePath(written)} ${writeAsPath(path)} ${startedAtRoot} ${otherBranch}`);
              assertNothingHappened(app, 'home', '');
            });
          }

          it('.. and . are ids like any other text, and are not found', async function () {
            const app = await openAtMembers();

            for (const written of ['..', '.']) {
              const err = await rejection(() => app.members.contextRouter.load({ component: written, children: [{ component: 'about' }] }));
              assertError(err, 'AUR3405', `${noRouteWithId(written)} ${searched(atMembers, atUsers, atRoot)} ${looksLikePath(written)} ${writeAsPath(written)} ${otherBranch}`);
              assertNothingHappened(app, 'users members', 'users/members');
            }
          });
        });

        describe('a child whose routes are only known once its parent is there', function () {
          function createLateApp() {
            const imports = { lazy: 0 };

            @route({ routes: [{ id: 'inner', path: 'in', component: About }] })
            @customElement({ name: 'lazy-page', template: 'lazy <au-viewport></au-viewport>' })
            class Lazy { }

            // The routes of this page come from a hook of its instance.
            @customElement({ name: 'hooked-page', template: 'hooked <au-viewport></au-viewport>' })
            class Hooked {
              public getRouteConfig(): IRouteConfig {
                return { routes: [{ id: 'inner', path: 'in', component: About }] };
              }
            }

            @route({
              routes: [
                { path: '', component: Home },
                { path: 'hooked', component: Hooked },
                // stand-in for `component: () => import('./lazy-page')`
                { path: 'lazy', component: (() => { ++imports.lazy; return Promise.resolve({ default: Lazy }); }) as unknown as RouteType },
              ],
            })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }

            return { Root, imports };
          }

          for (const parent of ['hooked', 'lazy']) {
            it(`is looked up while the navigation runs: below ${parent}`, async function () {
              const { Root } = createLateApp();
              const app = await open(Root);

              assert.strictEqual(await app.router.load({ route: parent, children: [{ route: 'inner' }] }), true);

              assert.strictEqual(app.page, `${parent} about`);
              assert.strictEqual(app.tab.href, address(`${parent}/in`));
            });

            it(`is an unknown route when it is not found then, and the previous page is restored: below ${parent}`, async function () {
              const { Root, imports } = createLateApp();
              const app = await open(Root);
              app.navigations.length = 0;
              const entries = app.tab.length;

              const err = await rejection(() => app.router.load({ route: parent, children: [{ route: 'nowhere' }] }));
              await app.settled();

              assertError(err, 'AUR3405', `${noRouteWithId('nowhere')} ${searched(routesOf(`app-root/${parent}-page`, ['inner']))} ${childrenOnly} ${otherBranch}`);
              // What an unknown path does as well: the navigation is cancelled, and another one restores the page.
              assert.deepStrictEqual(app.navigations, ['start', 'cancel', 'start', 'end']);
              assert.strictEqual(app.page, 'home');
              assert.strictEqual(app.tab.href, address(''));
              assert.strictEqual(app.tab.length, entries, 'the history has no new entry');
              if (parent === 'lazy') assert.strictEqual(imports.lazy, 1, 'the page was loaded by the navigation');

              // The router is ready for the next navigation.
              assert.strictEqual(await app.router.load({ route: parent, children: ['inner'] }), true);
              assert.strictEqual(app.page, `${parent} about`);
            });
          }

          it('a route that is loaded on demand is not loaded to look its children up before the navigation', async function () {
            const { Root, imports } = createLateApp();
            const app = await open(Root);

            const instructions = await app.router.createViewportInstructions({ route: 'lazy', children: [{ route: 'inner', params: { tab: 'notes' } }] }, null, null, false, true);

            assert.strictEqual(imports.lazy, 0);
            assert.strictEqual(instructions.children[0].children[0].recognizedRoute, null, 'the child has no route yet');
            // A path that is written for them has the id of the child as its text, and the router says what it could
            // not place.
            assert.strictEqual(instructions.toPath(), 'lazy/inner');
            assert.deepStrictEqual(app.log, [
              'AUR3411: The path \'lazy/inner\' leaves out the parameters tab=notes of \'inner\': a parameter is written where the path of a route has it, and what the path does not have goes to the query. Here no route has taken them yet: the instruction is only looked up among the routes when it is loaded, because those routes were not known when the path was written. That is so below a component that is loaded on demand, or that configures its routes in a hook.',
            ]);

            // The navigation looks the child up when its parent is there.
            assert.strictEqual(await app.router.load(instructions), true);
            assert.strictEqual(app.page, 'lazy about');
            assert.strictEqual(app.tab.href, address('lazy/in?tab=notes'));
          });
        });
      });

      describe('errors of a call', function () {
        it('a required parameter without a value: the error names the route, the path and the parameter', async function () {
          const app = await open(createApp().Root);
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: 'items/:id' }));
          assertError(err, 'AUR3166', 'for the route \'items/:id\'', 'No value for the required parameter \'id\' is provided for the path: \'items/:id\'.');
          assertNothingHappened(app, 'home', '');

          const errByComponent = await rejection(() => app.router.load({ route: Item, params: { key: '7' } }));
          assertError(errByComponent, 'AUR3166', 'for the route of \'item-page\'', 'No value for the required parameter \'id\' is provided for the path: \'items/:id\'.');
          assertNothingHappened(app, 'home', '');
        });

        it('a value that the constraint of its parameter rejects: the error names the route, the path, the parameter and the pattern', async function () {
          const app = await open(createApp().Root);
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: 'order', params: { no: 'seven' } }));

          assertError(err, 'AUR3166', 'for the route \'order\'', 'The value \'seven\' for the parameter \'no\' of the path \'orders/:no{{^\\d+$}}\' does not satisfy the pattern \'/^\\d+$/\'.');
          assertNothingHappened(app, 'home', '');

          // A value that passes takes the place of the parameter with its constraint.
          assert.strictEqual(await app.router.load({ route: 'order', params: { no: '7' } }), true);
          assert.strictEqual(app.page, 'order 7');
          assert.strictEqual(app.tab.href, address('orders/7'));
        });

        for (const value of ['..', '.']) {
          it(`a value that no address can carry: ${value}`, async function () {
            const app = await open(createApp().Root);
            app.navigations.length = 0;

            const err = await rejection(() => app.router.load({ route: 'items/:id', params: { id: value } }));

            assertError(err, 'AUR3166', 'for the route \'items/:id\'', `The value '${value}' for the parameter 'id' of the path 'items/:id' cannot stand in an address`);
            assertNothingHappened(app, 'home', '');
          });
        }

        it('parameters that the path does not take go to the query', async function () {
          const app = await open(createApp().Root);

          assert.strictEqual(await app.router.load({ route: 'items/:id', params: { id: '7', tab: 'notes' } }), true);

          assert.strictEqual(app.page, 'item 7');
          assert.strictEqual(app.tab.href, address('items/7?tab=notes'));
          assert.deepStrictEqual(app.log, []);
        });

        it('the object with the parameters stays the caller\'s own, and can be changed for the next call', async function () {
          const app = await open(createApp().Root);
          const params: Params = { id: '7' };

          assert.strictEqual(await app.router.load({ route: 'items/:id', params }), true);
          assert.strictEqual(app.page, 'item 7');

          params.id = '8';
          assert.strictEqual(await app.router.load({ route: 'items/:id', params }), true);
          assert.strictEqual(app.page, 'item 8');
          assert.strictEqual(app.tab.href, address('items/8'));
        });

        it('every error of a call is a promise that rejects, also for a path and for the context option', async function () {
          const app = await openAtMembers();

          assertError(await rejection(() => app.members.contextRouter.load('settings/../../about-us')), 'AUR3408');
          assertError(await rejection(() => app.router.load('about-us', { context: 42 as unknown as IRouteContext })), 'AUR3170');
          assertNothingHappened(app, 'users members', 'users/members');
        });

        it('a call that still waits for its routes when a later call has started its navigation starts none', async function () {
          // The module of the slow page arrives when the test says so.
          let arrive!: () => void;
          const arrived = new Promise<void>(resolve => { arrive = resolve; });

          @customElement({ name: 'slow-page', template: 'slow' })
          class Slow { }

          @route({
            routes: [
              { path: '', component: Home },
              { path: 'about-us', component: About },
              // stand-in for `component: () => import('./slow-page')`
              { path: 'slow', component: (() => arrived.then(() => ({ default: Slow }))) as unknown as RouteType },
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }
          const app = await open(Root);
          app.navigations.length = 0;

          // The class can only be found once its route is loaded.
          let settled = false;
          void (app.router.load(Slow) as Promise<boolean>).then(() => { settled = true; }, () => { settled = true; });
          assert.strictEqual(await app.router.load('about-us'), true);
          assert.strictEqual(app.page, 'about');

          arrive();
          await new Promise(resolve => setTimeout(resolve, 10));
          await app.settled();

          assert.strictEqual(app.page, 'about', 'the later call is what the application shows');
          assert.strictEqual(app.tab.href, address('about-us'));
          assert.deepStrictEqual(app.navigations, ['start', 'end'], 'one navigation');
          assert.strictEqual(settled, false, 'the earlier call ends like a navigation that a newer one replaced');

          // Nor does it start one afterwards: the next navigation is the second, and the call is still not answered.
          assert.strictEqual(await app.router.load(''), true);
          assert.deepStrictEqual(app.navigations, ['start', 'end', 'start', 'end']);
          assert.strictEqual(settled, false);
        });

        for (const first of ['earlier', 'later'] as const) {
          it(`of two calls that wait for their routes, the later one decides what is shown: the ${first} one is ready first`, async function () {
            @route({
              routes: [
                { path: '', component: Home },
                { path: 'about-us', component: About },
                { path: 'contact', component: Contact },
              ],
            })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }
            const app = await open(Root);
            app.navigations.length = 0;

            // Each call names its page by a module, a stand-in for `import('./about-page')`, and has to wait until
            // that module has arrived.
            const arrive: Record<string, () => void> = {};
            const answered: Record<string, boolean> = {};
            const load = (call: 'earlier' | 'later', page: Class<object>): void => {
              const module = new Promise<{ default: Class<object> }>(resolve => { arrive[call] = () => resolve({ default: page }); });
              void (app.router.load(module as unknown as RouteType) as Promise<boolean>).then(ok => { answered[call] = ok; });
            };
            // The module of a call arrives when the test says so. It is taken in without a timer: after one, the call
            // has started its navigation or has given up, and the router is waited for.
            const arrived = async (call: 'earlier' | 'later'): Promise<void> => {
              arrive[call]();
              await new Promise(resolve => setTimeout(resolve));
              await app.settled();
            };
            load('earlier', About);
            load('later', Contact);

            if (first === 'earlier') {
              // No later call has started its navigation yet, so the earlier one starts its own.
              await arrived('earlier');
              assert.strictEqual(answered.earlier, true);
              assert.strictEqual(app.page, 'about');

              // That an earlier call has navigated in the meantime is no reason for the later one to give up.
              await arrived('later');
              assert.strictEqual(answered.later, true, 'the later call navigates');
              assert.deepStrictEqual(app.navigations, ['start', 'end', 'start', 'end']);
            } else {
              await arrived('later');
              assert.strictEqual(answered.later, true);

              await arrived('earlier');
              assert.deepStrictEqual(app.navigations, ['start', 'end'], 'the earlier call starts no navigation');
              assert.strictEqual(answered.earlier, void 0, 'the earlier call ends like a navigation that a newer one replaced');
            }

            assert.strictEqual(app.page, 'contact');
            assert.strictEqual(app.tab.href, address('contact'));
          });
        }
      });

      describe('instructions that are created without waiting', function () {
        it('have the route that is known, and keep what is not known for the navigation to look up', async function () {
          const app = await openAtMembers();

          // The form that returns at once: nothing is waited for, nothing is loaded, and a miss is no error yet.
          const found = app.members.contextRouter.createViewportInstructions({ route: 'managers' }, null, null);
          assertSame(found.options.context, app.users.context, 'found in the users layout');
          assert.strictEqual(found.children[0].recognizedRoute?.route.endpoint.route.path, 'admins');

          const missing = app.members.contextRouter.createViewportInstructions({ route: 'nowhere' }, null, null);
          assertSame(missing.options.context, app.members.context, 'not found: the context of the caller');
          assert.strictEqual(missing.children[0].recognizedRoute, null);
          assertNothingHappened(app, 'users members', 'users/members');

          // Loaded as they are, they fail the way a child does that is only found missing while the navigation runs.
          const err = await rejection(() => app.router.load(missing));
          await app.settled();
          assertError(err, 'AUR3405', noRouteWithId('nowhere'), searched(atMembers));
          assert.deepStrictEqual(app.navigations, ['start', 'cancel', 'start', 'end']);
          assert.strictEqual(app.page, 'users members');
        });
      });

      describe('path generation', function () {
        it('a string is a path, as it is for load', async function () {
          const app = await openAtMembers();

          // The id of a route is not looked up: the string is written as the path that it is.
          assert.strictEqual(await app.router.generatePath('about'), rooted('about'));
          assert.strictEqual(await app.router.generatePath('users/admins?tab=notes'), rooted('users/admins?tab=notes'));
          assert.strictEqual(await app.router.generatePath('/users/./admins'), rooted('users/admins'));
          // A path with ../ is relative to the context that the prefix selects.
          assert.strictEqual(await app.members.contextRouter.generatePath('../admins'), 'admins');
          assert.strictEqual(await app.members.context.generateRelativePath('./admins'), 'admins');
          assert.strictEqual(await app.members.context.generateRootedPath('../admins'), rooted('users/admins'));
          assert.strictEqual(await app.members.contextRouter.generatePath('../../about-us'), rooted('about-us'));
          assertNothingHappened(app, 'users members', 'users/members');
        });

        it('an object names a route, and the path is relative to the context in which the route is found', async function () {
          const app = await openAtMembers();

          assert.strictEqual(await app.members.contextRouter.generatePath({ route: 'managers' }), 'admins');
          assert.strictEqual(await app.members.context.generateRelativePath({ route: 'managers' }), 'admins');
          assert.strictEqual(await app.members.context.generateRootedPath({ route: 'managers' }), rooted('users/admins'));

          assert.strictEqual(await app.members.contextRouter.generatePath({ route: 'about' }), rooted('about-us'));
          assert.strictEqual(await app.members.context.generateRootedPath({ route: 'about' }), rooted('about-us'));
          assert.strictEqual(await app.members.contextRouter.generatePath({ route: 'items/:id', params: { id: '7', tab: 'notes' } }), rooted('items/7?tab=notes'));
          assert.strictEqual(await app.router.generatePath({ route: 'users', children: ['managers'] }), rooted('users/admins'));
          assertNothingHappened(app, 'users members', 'users/members');
        });

        it('an object with a path is written as the path that it is, as the string is, with its parameters filled in', async function () {
          const app = await openAtMembers();

          assert.strictEqual(await app.router.generatePath({ path: 'users/admins?tab=notes' }), rooted('users/admins?tab=notes'));
          assert.strictEqual(await app.router.generatePath({ path: '/users/./admins' }), rooted('users/admins'));
          assert.strictEqual(await app.router.generatePath({ path: 'items/:id?page=2', params: { id: '7', tab: 'notes' } }), rooted('items/7?page=2&tab=notes'));
          // A path with ../ is relative to the context that the prefix selects.
          assert.strictEqual(await app.members.contextRouter.generatePath({ path: '../admins' }), 'admins');
          assert.strictEqual(await app.members.context.generateRelativePath({ path: './admins' }), 'admins');
          assert.strictEqual(await app.members.context.generateRootedPath({ path: '../admins' }), rooted('users/admins'));
          assert.strictEqual(await app.members.contextRouter.generatePath({ path: '../../items/:id', params: { id: '7' } }), rooted('items/7'));
          // That a path names a route is not checked when it is written, for an object as for a string.
          assert.strictEqual(await app.router.generatePath({ path: 'nowhere/:id', params: { id: '7' } }), rooted('nowhere/7'));
          assertError(await failure(() => app.router.generatePath({ path: 'items/:id', params: {} })), 'AUR3166', 'for the path \'items/:id\'', 'No value for the required parameter \'id\'');
          assertNothingHappened(app, 'users members', 'users/members');
          assert.deepStrictEqual(app.log, []);
        });

        it('an id or a component that names no route, and a parameter without a value, are the errors that they are for load', async function () {
          const app = await openAtMembers();

          assertError(await failure(() => app.router.generatePath({ route: 'managers' })), 'AUR3405', noRouteWithId('managers'), searched(atRoot), startedAtRoot);
          assertError(await failure(() => app.members.contextRouter.generatePath({ route: 'about-us' })), 'AUR3405', noRouteWithId('about-us'));
          assertError(await failure(() => app.members.contextRouter.generatePath(Contact)), 'AUR3405', noRouteWithComponent('contact-page'));
          assertError(await failure(() => app.router.generatePath({ route: 'users', children: ['admins'] })), 'AUR3405', noRouteWithId('admins'), searched(atUsers), childrenOnly);
          assertError(await failure(() => app.members.context.generateRootedPath({ route: 'items/:id' })), 'AUR3166', 'No value for the required parameter \'id\'');
          assertNothingHappened(app, 'users members', 'users/members');
        });
      });

      describe('the result of a guard', function () {
        type GuardResult = boolean | NavigationInstruction | NavigationInstruction[];

        @customElement({ name: 'late-page', template: 'late' })
        class Late { }

        interface IGuardedAppOptions {
          /** The `fallback` of the root component: the id of the route for a path that names no route. */
          fallback?: boolean;
          /** Whether the module of the late page fails to arrive. */
          lateFails?: boolean;
        }

        // An application like the one of `createApp`. The checked page of the users layout has a guard, which answers
        // what the test tells it to. The late page of the root is loaded on demand. And the users layout has a route
        // with the id `about`, like the root.
        //
        //     app-root        '' and home | about (path about-us) | users | items/:id | late | not-found (with a fallback)
        //       users-page    members | managers (path admins) | about (path about-users) | checked
        function createGuardedApp(guardedBy: 'the page' | 'a lifecycle hooks class', { fallback = false, lateFails = false }: IGuardedAppOptions) {
          const guard = {
            /** What the guard answers. */
            result: true as GuardResult,
            /** How often the guard was asked. */
            asked: 0,
          };
          const imports = { late: 0 };
          const ask = (): GuardResult => { ++guard.asked; return guard.result; };

          @customElement({ name: 'checked-page', template: 'checked' })
          class CheckedByItself {
            public canLoad(): GuardResult { return ask(); }
          }

          @lifecycleHooks()
          class Guard {
            public canLoad(): GuardResult { return ask(); }
          }

          @customElement({ name: 'checked-page', template: 'checked', dependencies: [Guard] })
          class CheckedByHooks { }

          @route({
            routes: [
              { path: 'members', component: Members },
              { id: 'managers', path: 'admins', component: Admins },
              { id: 'about', path: 'about-users', component: LocalAbout },
              { path: 'checked', component: guardedBy === 'the page' ? CheckedByItself : CheckedByHooks },
            ],
          })
          @customElement({ name: 'users-page', template: 'users <au-viewport></au-viewport>' })
          class Users { }

          @route({
            ...(fallback ? { fallback: 'not-found' } : {}),
            routes: [
              { path: ['', 'home'], component: Home },
              { id: 'about', path: 'about-us', component: About },
              { path: 'users', component: Users },
              { path: 'items/:id', component: Item },
              // stand-in for `component: () => import('./late-page')`
              { path: 'late', component: (() => { ++imports.late; return lateFails ? Promise.reject(new Error('the late page did not arrive')) : Promise.resolve({ default: Late }); }) as unknown as RouteType },
              ...(fallback ? [{ path: 'not-found', component: NotFound }] : []),
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          return { Root, guard, imports };
        }

        /** Opens the application at the members page. From there the tests go to the checked page, past its guard. */
        async function openGuarded(guardedBy: 'the page' | 'a lifecycle hooks class', options: IGuardedAppOptions = {}) {
          const { Root, guard, imports } = createGuardedApp(guardedBy, options);
          const app = await open(Root, { at: 'users/members' });
          assert.strictEqual(app.page, 'users members');
          app.navigations.length = 0;
          app.requests.length = 0;
          return Object.assign(app, { guard, imports });
        }

        const routesOfRoot = routesOf('app-root', ['', 'about', 'users', 'items/:id', 'late'], 1);

        for (const guardedBy of ['the page', 'a lifecycle hooks class'] as const) {
          describe(`of ${guardedBy}`, function () {
            it('an object names a route of the root, by its id or by its component', async function () {
              const app = await openGuarded(guardedBy);

              // The users layout, which has the checked page, has a route with this id as well. What a guard names is
              // looked up from the root, so the route is the one of the root.
              app.guard.result = { route: 'about' };
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'about');
              assert.strictEqual(app.tab.href, address('about-us'));
              // The navigation to the checked page is cancelled, and one to the route of the guard follows.
              assert.deepStrictEqual(app.navigations, ['start', 'cancel', 'start', 'end']);
              assert.deepStrictEqual(app.requests.map(x => x.toPath()), ['users/checked', 'about-us']);

              app.guard.result = { component: 'items/:id', params: { id: '7', tab: 'notes' } };
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'item 7');
              assert.strictEqual(app.tab.href, address('items/7?tab=notes'));

              app.guard.result = { route: 'users', children: [{ route: 'managers' }] };
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'users admins');
              assert.strictEqual(app.tab.href, address('users/admins'));

              app.guard.result = About;
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'about');
              assert.strictEqual(app.guard.asked, 4);
            });

            it('a component is found behind a route of the root that is loaded on demand, before the navigation to it starts', async function () {
              const app = await openGuarded(guardedBy);
              app.guard.result = Late;

              assert.strictEqual(await app.router.load('users/checked'), true);

              assert.strictEqual(app.page, 'late');
              assert.strictEqual(app.tab.href, address('late'));
              assert.strictEqual(app.imports.late, 1);
              // The navigation that follows the guard starts with the route, which was looked up before.
              assert.deepStrictEqual(app.navigations, ['start', 'cancel', 'start', 'end']);
              assert.deepStrictEqual(app.requests.map(x => x.toPath()), ['users/checked', 'late']);
            });

            it('an object that names no route of the root fails the navigation as an unknown route, and the previous page is restored', async function () {
              const app = await openGuarded(guardedBy);
              const entries = app.tab.length;
              // A route of the users layout, in which the guard stands. The root has no route with this id.
              app.guard.result = { route: 'managers' };

              const err = await rejection(() => app.router.load('users/checked'));
              await app.settled();

              assertError(err, 'AUR3405', `${noRouteWithId('managers')} ${searched(routesOfRoot)}`, otherBranch);
              // What an unknown path does as well: the navigation is cancelled, and another one restores the page.
              // No navigation to what the guard named was started in between.
              assert.deepStrictEqual(app.navigations, ['start', 'cancel', 'start', 'end']);
              assert.deepStrictEqual(app.requests.map(x => x.toPath()), ['users/checked', 'users/members']);
              assert.strictEqual(app.page, 'users members');
              assert.strictEqual(app.tab.href, address('users/members'));
              assert.strictEqual(app.tab.length, entries, 'the history has no new entry');
              assert.strictEqual(app.guard.asked, 1);

              // The router is ready for the next navigation, also for one past the same guard.
              app.guard.result = true;
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'users checked');
              app.guard.result = { route: 'about' };
              assert.strictEqual(await app.router.load('users/members'), true);
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'about');
            });

            it('an object is never read as a path, and no fallback answers for it', async function () {
              const app = await openGuarded(guardedBy, { fallback: true });

              // The path of the route with the id about.
              app.guard.result = { route: 'about-us' };
              const err = await rejection(() => app.router.load('users/checked'));
              await app.settled();
              assertError(err, 'AUR3405', noRouteWithId('about-us'), isPathOfRoute('about-us', 'about', 'app-root', '/about-us'));
              assert.strictEqual(app.page, 'users members');

              app.guard.result = { route: 'nowhere' };
              const errUnknown = await rejection(() => app.router.load('users/checked'));
              await app.settled();
              assertError(errUnknown, 'AUR3405', noRouteWithId('nowhere'));
              assert.strictEqual(app.page, 'users members');

              // The fallback is for a path that names no route, which is what a string from a guard can be.
              app.guard.result = 'nowhere';
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'not found');
            });

            it('a string stays a path from the root', async function () {
              const app = await openGuarded(guardedBy);

              app.guard.result = 'users/admins';
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'users admins');
              assert.strictEqual(app.tab.href, address('users/admins'));

              // The id of a route is not looked up for a string, and a path of the users layout is none of the root.
              for (const path of ['about', 'admins']) {
                app.guard.result = path;
                app.navigations.length = 0;
                const err = await rejection(() => app.router.load('users/checked'));
                await app.settled();
                assertError(err, 'AUR3401', `'${path}'`);
                // A path is only looked at by the navigation that follows the guard, which fails for it.
                assert.deepStrictEqual(app.navigations, ['start', 'cancel', 'start', 'cancel', 'start', 'end'], path);
                assert.strictEqual(app.page, 'users admins', path);
              }
            });

            it('an object with a path is a path from the root, as the string is', async function () {
              const app = await openGuarded(guardedBy, { fallback: true });

              app.guard.result = { path: 'users/./admins?tab=notes' };
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'users admins');
              assert.strictEqual(app.tab.href, address('users/admins?tab=notes'));
              assert.deepStrictEqual(app.navigations, ['start', 'cancel', 'start', 'end']);
              assert.deepStrictEqual(app.requests.map(x => x.toPath()), ['users/checked', 'users/admins']);

              // The values for its parameters are filled in, and what the path does not take goes to the query.
              app.guard.result = { path: '/items/:id', params: { id: '7', tab: 'notes' } };
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'item 7');
              assert.strictEqual(app.tab.href, address('items/7?tab=notes'));

              // A path of the users layout is none of the root. The fallback answers for a path that names no route.
              app.guard.result = { path: 'admins' };
              assert.strictEqual(await app.router.load('users/checked'), true);
              assert.strictEqual(app.page, 'not found');
              assert.strictEqual(app.guard.asked, 3);
            });

            it('an object with a path that lacks a value for a parameter fails the navigation, and the previous page is restored', async function () {
              const app = await openGuarded(guardedBy);
              app.guard.result = { path: 'items/:id', params: {} };

              const err = await rejection(() => app.router.load('users/checked'));
              await app.settled();

              assertError(err, 'AUR3166', 'for the path \'items/:id\'', 'No value for the required parameter \'id\' is provided for the path: \'items/:id\'.');
              // What a hook that fails does as well: the navigation reports the error, and the previous page is restored.
              assert.deepStrictEqual(app.navigations, ['start', 'error', 'cancel', 'start', 'end']);
              assert.strictEqual(app.page, 'users members');
              assert.strictEqual(app.tab.href, address('users/members'));
            });
          });
        }

        it('a module that does not arrive while the route of a component is looked up fails the navigation with its error', async function () {
          const app = await openGuarded('the page', { lateFails: true });
          // No route that is known has the page, so the route that is loaded on demand is loaded for it.
          app.guard.result = Late;

          const err = await rejection(() => app.router.load('users/checked'));
          await app.settled();

          assert.strictEqual(err.message, 'the late page did not arrive');
          assert.strictEqual(app.imports.late, 1);
          // What a hook that fails does as well: the navigation reports the error, and the previous page is restored.
          assert.deepStrictEqual(app.navigations, ['start', 'error', 'cancel', 'start', 'end']);
          assert.deepStrictEqual(app.requests.map(x => x.toPath()), ['users/checked', 'users/members']);
          assert.strictEqual(app.page, 'users members');

          app.guard.result = { route: 'about' };
          assert.strictEqual(await app.router.load('users/checked'), true);
          assert.strictEqual(app.page, 'about');
        });

        it('a guard that has decided is not overruled by a route that another guard was still looking up', async function () {
          const imports = { late: 0 };

          // Two pages side by side. The guard of the first asks for the late page, whose route has to be loaded
          // before it is known. Meanwhile the guard of the second refuses the navigation.
          @customElement({ name: 'left-page', template: 'left' })
          class Left {
            public canLoad(): NavigationInstruction { return Late; }
          }

          @customElement({ name: 'right-page', template: 'right' })
          class Right {
            public canLoad(): boolean { return false; }
          }

          @route({
            routes: [
              { path: 'left', component: Left, viewport: 'left' },
              { path: 'right', component: Right, viewport: 'right' },
              // stand-in for `component: () => import('./late-page')`
              { path: 'late', component: (() => { ++imports.late; return Promise.resolve({ default: Late }); }) as unknown as RouteType, viewport: 'left' },
            ],
          })
          @customElement({ name: 'app-root', template: '[<au-viewport name="left"></au-viewport>] [<au-viewport name="right"></au-viewport>]' })
          class Root { }
          const app = await open(Root);
          app.navigations.length = 0;

          assert.strictEqual(await app.router.load([{ route: 'left' }, { route: 'right' }]), false);
          await app.settled();

          assert.strictEqual(app.page, '[] []');
          assert.deepStrictEqual(app.navigations, ['start', 'cancel']);
          assert.strictEqual(imports.late, 1, 'the route was looked up');
        });
      });

      describe('whether a route is active', function () {
        it('a route that is shown is active for its id and for its component, looked up as load looks it up', async function () {
          const app = await openAtMembers();

          // The members page has no routes. Its own route is one of the users layout, which is where it is compared.
          assert.strictEqual(app.members.contextRouter.isActive({ route: 'members' }), true);
          assert.strictEqual(app.members.contextRouter.isActive(Members), true);
          assert.strictEqual(app.members.contextRouter.isActive({ route: 'managers' }), false);
          assert.strictEqual(app.members.contextRouter.isActive({ route: 'users' }), true);
          assert.strictEqual(app.members.contextRouter.isActive({ route: 'about' }), false);

          assert.strictEqual(app.router.isActive({ route: 'users', children: [{ route: 'members' }] }, app.root), true);
          assert.strictEqual(app.router.isActive({ route: 'users', children: [{ route: 'managers' }] }, app.root), false);
          assertNothingHappened(app, 'users members', 'users/members');
          assert.deepStrictEqual(app.log, []);
        });

        it('what names no route is not active, also where its text is the path of the route that is shown', async function () {
          const { Root } = createApp();
          const app = await open(Root, { at: 'users/admins' });
          assert.strictEqual(app.page, 'users admins');
          app.navigations.length = 0;
          const users = app.component<Asking>('users-page');

          // The managers page is shown. Its path is admins, and its id is managers.
          assert.strictEqual(users.contextRouter.isActive({ route: 'managers' }), true);
          assert.strictEqual(users.contextRouter.isActive({ route: 'admins' }), false);
          assert.strictEqual(users.contextRouter.isActive({ route: 'nowhere' }), false);
          assert.strictEqual(app.router.isActive({ route: 'users', children: [{ route: 'managers' }] }, app.root), true);
          assert.strictEqual(app.router.isActive({ route: 'users', children: [{ route: 'admins' }] }, app.root), false);
          assert.strictEqual(app.router.isActive([{ route: 'users' }, { route: 'nowhere' }], app.root), false);
          // The same text as a string is a path, and the path is shown.
          assert.strictEqual(users.contextRouter.isActive('admins'), true);
          assertNothingHappened(app, 'users admins', 'users/admins');
          assert.deepStrictEqual(app.log, []);
        });

        it('an object with a path is active where the string is, with its parameters filled in', async function () {
          const app = await open(createApp().Root, { at: 'items/7' });
          assert.strictEqual(app.page, 'item 7');
          app.navigations.length = 0;

          assert.strictEqual(app.router.isActive('items/7', app.root), true);
          assert.strictEqual(app.router.isActive({ path: 'items/7' }, app.root), true);
          assert.strictEqual(app.router.isActive({ path: '/items/:id', params: { id: '7' } }, app.root), true);
          assert.strictEqual(app.router.isActive({ path: 'items/:id', params: { id: '8' } }, app.root), false);
          assert.strictEqual(app.router.isActive({ path: 'about-us' }, app.root), false);
          // What is an error for load is not active, and nothing is thrown for it.
          assert.strictEqual(app.router.isActive({ path: 'items/:id', params: {} }, app.root), false);
          assertNothingHappened(app, 'item 7', 'items/7');
          assert.deepStrictEqual(app.log, []);
        });

        it('what is an error for load is not active, and nothing is thrown for it', async function () {
          @route({
            routes: [
              { id: 'order', path: 'orders/:no{{^\\d+$}}', component: Order },
              { id: 'same', path: 'a', component: Home },
              { id: 'same', path: 'b', component: About },
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }
          const app = await open(Root, { at: 'orders/7' });
          assert.strictEqual(app.page, 'order 7');
          app.navigations.length = 0;

          assert.strictEqual(app.router.isActive({ route: 'order', params: { no: '7' } }, app.root), true);
          // A value that the constraint of the parameter rejects.
          assert.strictEqual(app.router.isActive({ route: 'order', params: { no: 'seven' } }, app.root), false);
          // An id that is written for two routes.
          assert.strictEqual(app.router.isActive({ route: 'same' }, app.root), false);
          assert.strictEqual(app.router.isActive([{ route: 'order', params: { no: '7' } }, { route: 'same' }], app.root), false);
          assertNothingHappened(app, 'order 7', 'orders/7');
          assert.deepStrictEqual(app.log, []);
        });

        it('nothing is loaded for it, and nothing is waited for', async function () {
          @customElement({ name: 'late-page', template: 'late' })
          class Late { }

          // The module of the slow page arrives when the test says so. Until then the routes of the root are not all
          // known.
          let arrive!: (module: { default: Class<object> }) => void;
          const module = new Promise<{ default: Class<object> }>(resolve => { arrive = resolve; });
          const imports = { late: 0 };

          @route({
            routes: [
              { path: '', component: Home },
              { path: 'slow', component: module as unknown as RouteType },
              // stand-in for `component: () => import('./late-page')`
              { path: 'late', component: (() => { ++imports.late; return Promise.resolve({ default: Late }); }) as unknown as RouteType },
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const ctx = TestContext.create();
          const { container } = ctx;
          const tab = new BrowserTab(address('late'));
          container.register(
            LoggerConfiguration.create({ level: LogLevel.fatal }),
            RouterConfiguration.customize({ useUrlFragmentHash: useHash }),
            Registration.instance(IWindow, tab),
            Registration.instance(IHistory, tab),
            Registration.instance(ILocation, tab),
          );
          const host = ctx.createElement('div');
          const au = new Aurelia(container);
          apps.push(au);
          const router = container.get(IRouter);

          // The application asks as soon as its first navigation starts, while the routes of the root are still
          // being resolved. The answer is there at once.
          const answers: unknown[] = [];
          const subscription = container.get(IRouterEvents).subscribe('au:router:navigation-start', () => {
            subscription.dispose();
            const root = container.get(IRouteContext);
            answers.push(router.isActive({ route: 'late' }, root), router.isActive({ route: 'slow' }, root), router.isActive(Late, root));
          });
          const started = au.app({ component: Root, host }).start();
          for (let i = 0; answers.length === 0 && i < 100; ++i) await new Promise(resolve => setTimeout(resolve));
          assert.deepStrictEqual(answers, [false, false, false]);
          assert.strictEqual(imports.late, 0);

          arrive({ default: About });
          await started;
          assert.strictEqual(host.textContent, 'late');
          assert.strictEqual(imports.late, 1, 'the navigation has loaded the page');

          const root = container.get(IRouteContext);
          assert.strictEqual(router.isActive({ route: 'late' }, root), true);
          assert.strictEqual(router.isActive(Late, root), true);
          // A module that is still to arrive is not waited for, so its component cannot be told.
          assert.strictEqual(router.isActive({ route: Promise.resolve({ default: Late }) }, root), false);
        });

        it('a component behind a route that is not loaded is not active, and stays unloaded', async function () {
          @customElement({ name: 'late-page', template: 'late' })
          class Late { }
          const imports = { late: 0 };

          @route({
            routes: [
              { path: '', component: Home },
              // stand-in for `component: () => import('./late-page')`
              { path: 'late', component: (() => { ++imports.late; return Promise.resolve({ default: Late }); }) as unknown as RouteType },
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }
          const app = await open(Root);

          assert.strictEqual(app.router.isActive(Late, app.root), false);
          assert.strictEqual(app.router.isActive({ route: 'late', children: [{ route: 'inner' }] }, app.root), false);
          assert.strictEqual(imports.late, 0);
        });

        it('what is below a route whose component a navigation strategy picks is active while it is shown', async function () {
          @route({ routes: [{ path: 'summary', component: Home }, { path: 'members', component: Members }] })
          @customElement({ name: 'board-page', template: 'board <au-viewport></au-viewport>' })
          class Board { }

          @route({ routes: [{ path: 'board', component: new NavigationStrategy(() => Board) }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }
          const app = await open(Root, { at: 'board/summary' });
          assert.strictEqual(app.page, 'board home');
          app.navigations.length = 0;

          // Which component the board has, and so which routes are below it, is only known to a navigation. A child
          // of such a target cannot be looked up for the answer, and is compared with what is shown as it is.
          assert.strictEqual(app.router.isActive({ route: 'board' }, app.root), true);
          assert.strictEqual(app.router.isActive({ route: 'board', children: [{ route: 'summary' }] }, app.root), true);
          assert.strictEqual(app.router.isActive({ route: 'board', children: [{ route: 'members' }] }, app.root), false);
          assertNothingHappened(app, 'board home', 'board/summary');
          assert.deepStrictEqual(app.log, []);
        });
      });

      describe('an object with a path', function () {
        type Asker = 'the root' | 'the users layout' | 'the members page';

        /** Opens the application at the members page, and has `asker` load `target` from where it stands. */
        async function loadFrom(asker: Asker, target: NavigationInstruction | NavigationInstruction[], options: IAppOptions = {}) {
          const app = await openAtMembers(options);
          const call = () => asker === 'the root'
            ? app.router.load(target)
            : (asker === 'the users layout' ? app.users : app.members).contextRouter.load(target);
          return { app, call };
        }

        describe('is read exactly like the string', function () {
          /** What a navigation leaves behind: its result or its error, then the page and the address. */
          async function outcomeOf(asker: Asker, target: NavigationInstruction): Promise<string> {
            const { app, call } = await loadFrom(asker, target);
            let result: string;
            try {
              result = String(await call());
            } catch (err) {
              result = (err as Error).message;
            }
            await app.settled();
            return `${result}: ${app.page} at ${app.tab.href}`;
          }

          // Each text with what it does as a string: the page that it shows, and the path of its address.
          const shown: [asker: Asker, text: string, page: string, path: string][] = [
            ['the root', 'about-us', 'about', 'about-us'],
            ['the root', '/about-us', 'about', 'about-us'],
            ['the root', '', 'home', ''],
            // The query is split off.
            ['the root', 'about-us?tab=notes', 'about', 'about-us?tab=notes'],
            // Dot segments are resolved, and above the root there is nothing to go to.
            ['the root', 'users/./admins', 'users admins', 'users/admins'],
            ['the root', 'users/members/../admins', 'users admins', 'users/admins'],
            ['the root', '../about-us', 'about', 'about-us'],
            // A prefix selects the context: the component that asks, one of its parents, or the root.
            ['the users layout', 'admins', 'users admins', 'users/admins'],
            ['the users layout', './admins', 'users admins', 'users/admins'],
            ['the members page', '../admins', 'users admins', 'users/admins'],
            ['the members page', './../admins', 'users admins', 'users/admins'],
            ['the members page', '../admins?tab=notes', 'users admins', 'users/admins?tab=notes'],
            ['the members page', '../../about-us', 'about', 'about-us'],
            ['the members page', '/about-us', 'about', 'about-us'],
            ['the members page', '..', 'users', 'users'],
            ['the members page', '..?tab=notes', 'users', 'users?tab=notes'],
          ];
          for (const [asker, text, page, path] of shown) {
            it(`'${text}' from ${asker}`, async function () {
              const asString = await outcomeOf(asker, text);
              assert.strictEqual(asString, `true: ${page} at ${address(path)}`, 'the string');

              assert.strictEqual(await outcomeOf(asker, { path: text }), asString);
            });
          }

          // What a `#` in a path means depends on where the application keeps its addresses, in the path or in the
          // hash, and some paths name no route. Whatever the string does there, the object does as well.
          const alike: [asker: Asker, text: string][] = [
            ['the root', 'about-us#top'],
            ['the root', 'about-us?tab=notes#top'],
            ['the root', '#/about-us'],
            ['the root', 'x#/about-us'],
            ['the root', 'nowhere'],
            ['the members page', 'nowhere'],
            // A path cannot go above its own start.
            ['the members page', 'admins/../../about-us'],
          ];
          for (const [asker, text] of alike) {
            it(`'${text}' from ${asker}, whatever that is as a string`, async function () {
              assert.strictEqual(await outcomeOf(asker, { path: text }), await outcomeOf(asker, text));
            });
          }

          it('the deployment base is removed from it', async function () {
            for (const target of ['/app/about-us', { path: '/app/about-us' }]) {
              const app = await open(createApp().Root, { base: 'app/' });
              assert.strictEqual(app.tab.href, address('', 'app/'));

              assert.strictEqual(await app.router.load(target), true);

              assert.strictEqual(app.page, 'about');
              assert.strictEqual(app.tab.href, address('about-us', 'app/'));
            }
          });

          it('the queryParams option is taken as it is for the string: a value that is not set is left out', async function () {
            for (const target of ['about-us?tab=notes', { path: 'about-us?tab=notes' }]) {
              const app = await open(createApp().Root);

              assert.strictEqual(await app.router.load(target, { queryParams: { page: '2', sort: void 0 } }), true);

              assert.strictEqual(app.page, 'about');
              assert.strictEqual(app.tab.href, address('about-us?tab=notes&page=2'));
            }

            // An object that names a route takes the option in the same way. What the path of its route does not
            // take of its parameters stands behind the option.
            for (const [target, written] of [
              [{ route: 'about' }, 'about-us?page=2'],
              [{ route: 'about', params: { tab: 'notes' } }, 'about-us?page=2&tab=notes'],
            ] as [NavigationInstruction, string][]) {
              const app = await open(createApp().Root);

              assert.strictEqual(await app.router.load(target, { queryParams: { page: '2', sort: void 0 } }), true);

              assert.strictEqual(app.page, 'about');
              assert.strictEqual(app.tab.href, address(written));
            }
          });

          it('the object stays the caller\'s own, and can be given again', async function () {
            const app = await openAtMembers();
            const target = Object.freeze({ path: '../admins?tab=notes', params: Object.freeze({ page: '2' }) });

            assert.strictEqual(await app.members.contextRouter.load(target), true);
            assert.strictEqual(app.tab.href, address('users/admins?tab=notes&page=2'));
            assert.deepStrictEqual(target, { path: '../admins?tab=notes', params: { page: '2' } });

            assert.strictEqual(await app.router.load('users/members'), true);
            assert.strictEqual(await app.component<Members>('members-page').contextRouter.load(target), true);
            assert.strictEqual(app.page, 'users admins');
            assert.strictEqual(app.tab.href, address('users/admins?tab=notes&page=2'));
          });
        });

        describe('goes to the viewport that it names', function () {
          it('alone', async function () {
            const app = await open(createApp({ rootSide: true }).Root);
            assert.strictEqual(app.page, 'home []');

            assert.strictEqual(await app.router.load({ path: 'items/7', viewport: 'side' }), true);
            assert.strictEqual(app.page, 'home [item 7]');

            assert.strictEqual(await app.router.load({ path: 'items/:id', params: { id: '8' }, viewport: 'side' }), true);
            assert.strictEqual(app.page, 'home [item 8]');
          });

          it('in an array, where it is read like the string as well: with its query and its dot segments', async function () {
            const { app, call } = await loadFrom('the users layout', [{ path: './members?tab=notes' }, { path: 'members/../admins', viewport: 'side' }], { side: true });

            assert.strictEqual(await call(), true);

            assert.strictEqual(app.page, 'users members [admins]');
            assert.strictEqual(app.tab.href, address('users/members?tab=notes'));
          });

          it('in an array, the prefix of the first path selects the context for all of them', async function () {
            const { app, call } = await loadFrom('the members page', [{ path: '../admins' }, { path: 'members', viewport: 'side' }], { side: true });

            assert.strictEqual(await call(), true);

            assert.strictEqual(app.page, 'users admins [members]');
          });

          it('in an array, a prefix can stand in front of a query, which a string in an array does not have', async function () {
            const { app, call } = await loadFrom('the members page', [{ path: '..?tab=notes' }]);

            assert.strictEqual(await call(), true);

            assert.strictEqual(app.page, 'users');
            assert.strictEqual(app.tab.href, address('users?tab=notes'));
          });

          it('next to a string', async function () {
            const { app, call } = await loadFrom('the users layout', ['admins', { path: 'members', viewport: 'side' }], { side: true });

            assert.strictEqual(await call(), true);

            assert.strictEqual(app.page, 'users admins [members]');
          });
        });

        describe('behind a route or a component in the same call', function () {
          it('is a path in the context in which the first target was found, and ./ in front of it means nothing', async function () {
            for (const path of ['members', './members', 'admins/../members?tab=notes']) {
              const { app, call } = await loadFrom('the members page', [{ route: 'managers' }, { path, viewport: 'side' }], { side: true });

              assert.strictEqual(await call(), true, path);

              assert.strictEqual(app.page, 'users admins [members]', path);
            }
          });

          for (const path of ['../about-us', '/about-us', './../about-us', '..', 'members/../../about-us']) {
            it(`cannot select another context: ${path}`, async function () {
              const { app, call } = await loadFrom('the members page', [{ route: 'managers' }, { path, viewport: 'side' }], { side: true });

              const err = await rejection(call);

              assertError(err, 'AUR3408', `The path '${path}'`, 'Behind a route or a component in the same call, a path can start with neither');
              assertNothingHappened(app, 'users members []', 'users/members');
            });
          }

          it('in front of a route, it selects the context in which that route is looked up', async function () {
            const { app, call } = await loadFrom('the members page', [{ path: '../admins' }, { route: 'members', viewport: 'side' }], { side: true });
            assert.strictEqual(await call(), true);
            assert.strictEqual(app.page, 'users admins [members]');

            // The path selects the users layout. The root has the route with the id about; the users layout has not.
            app.navigations.length = 0;
            const err = await rejection(() => app.component<Members>('members-page').contextRouter.load([{ path: '../admins' }, { route: 'about', viewport: 'side' }]));
            assertError(err, 'AUR3405', `${noRouteWithId('about')} ${searched(atUsers)} ${sharedContext} ${otherBranch}`);
            assertNothingHappened(app, 'users admins [members]', 'users/admins');
          });
        });

        describe('below a route or a component', function () {
          it('is recognized among the routes of that route', async function () {
            const app = await open(createApp().Root);

            assert.strictEqual(await app.router.load({ route: 'users', children: [{ path: 'admins' }] }), true);
            assert.strictEqual(app.page, 'users admins');
            assert.strictEqual(app.tab.href, address('users/admins'));

            // It is read like the string here as well: `./` means nothing, and the query is that of the navigation.
            assert.strictEqual(await app.router.load({ route: 'users', children: [{ path: './members?tab=notes' }] }), true);
            assert.strictEqual(app.page, 'users members');
            assert.strictEqual(app.tab.href, address('users/members?tab=notes'));

            assert.strictEqual(await app.router.generatePath({ route: 'users', children: [{ path: 'admins' }] }), rooted('users/admins'));
          });

          it('takes its parameters, and what it does not take goes to the query with what the route above it does not take', async function () {
            @route({ routes: [{ path: 'entries/:id', component: Item }] })
            @customElement({ name: 'team-page', template: 'team ${name} <au-viewport></au-viewport>' })
            class Team {
              public name: string = '';
              public loading(params: Params): void { this.name = params.name!; }
            }

            @route({ routes: [{ path: '', component: Home }, { id: 'team', path: 'teams/:name', component: Team }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }
            const app = await open(Root);

            assert.strictEqual(await app.router.load({
              route: 'team',
              params: { name: 'blue', sort: 'date' },
              children: [{ path: 'entries/:id', params: { id: '7', tab: 'notes' } }],
            }), true);

            assert.strictEqual(app.page, 'team blue item 7');
            assert.strictEqual(app.tab.href, address('teams/blue/entries/7?sort=date&tab=notes'));
          });

          it('is an unknown path when no route of that route has it, as the string would be there', async function () {
            const app = await open(createApp().Root);
            app.navigations.length = 0;

            // The root has this path, and the users layout has not.
            const err = await rejection(() => app.router.load({ route: 'users', children: [{ path: 'about-us' }] }));
            await app.settled();

            assertError(err, 'AUR3401', '\'about-us\'');
            assert.deepStrictEqual(app.navigations, ['start', 'cancel', 'start', 'end']);
            assert.strictEqual(app.page, 'home');
          });

          it('below a route that is loaded on demand', async function () {
            @route({ routes: [{ id: 'inner', path: 'in', component: About }] })
            @customElement({ name: 'lazy-page', template: 'lazy <au-viewport></au-viewport>' })
            class Lazy { }

            @route({
              routes: [
                { path: '', component: Home },
                // stand-in for `component: () => import('./lazy-page')`
                { path: 'lazy', component: (() => Promise.resolve({ default: Lazy })) as unknown as RouteType },
              ],
            })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }
            const app = await open(Root);

            assert.strictEqual(await app.router.load({ route: 'lazy', children: [{ path: 'in?tab=notes' }] }), true);

            assert.strictEqual(app.page, 'lazy about');
            assert.strictEqual(app.tab.href, address('lazy/in?tab=notes'));
          });

          for (const path of ['../about-us', '/about-us', './../about-us', '..', 'members/../../about-us']) {
            it(`cannot leave the routes of that route: ${path}`, async function () {
              const app = await open(createApp().Root);
              app.navigations.length = 0;

              const err = await rejection(() => app.router.load({ route: 'users', children: [{ path }] }));

              assertError(err, 'AUR3408', `The path '${path}'`, 'Below a route or a component, a path starts at the routes of that route');
              assertNothingHappened(app, 'home', '');
            });
          }
        });

        // A page that shows the parameters that it received.
        @customElement({ name: 'detail-page', template: 'detail [${values}]' })
        class Detail {
          public values: string = '';
          public loading(params: Params): void {
            this.values = Object.entries(params).filter(([, value]) => value !== void 0).map(([key, value]) => `${key}=${value}`).join(' ');
          }
        }

        // An application whose routes take parameters in each way that a path can name one.
        //
        //     app-root    '' (home) | items/:id | pair/:first/:second? | files/*rest | orders/:no (digits only)
        function createPatternApp(links: string = '', state: Record<string, unknown> = {}) {
          @route({
            routes: [
              { path: '', component: Home },
              { path: 'items/:id', component: Detail },
              { path: 'pair/:first/:second?', component: Detail },
              { path: 'files/*rest', component: Detail },
              { path: 'orders/:no{{^\\d+$}}', component: Detail },
            ],
          })
          @customElement({ name: 'app-root', template: `${links}<au-viewport></au-viewport>` })
          class Root {
            public constructor() { Object.assign(this, state); }
          }
          return Root;
        }

        describe('with params, the segments of its path that name a parameter take their values', function () {
          it(':name takes the value of that name', async function () {
            const app = await open(createPatternApp());

            assert.strictEqual(await app.router.load({ path: 'items/:id', params: { id: '7' } }), true);
            assert.strictEqual(app.page, 'detail [id=7]');
            assert.strictEqual(app.tab.href, address('items/7'));

            // The names are those of the path of the object, whatever the route calls its parameters.
            assert.strictEqual(await app.router.load({ path: '/pair/:x/:y', params: { y: 'b', x: 'a' } }), true);
            assert.strictEqual(app.page, 'detail [first=a second=b]');
            assert.strictEqual(app.tab.href, address('pair/a/b'));
          });

          it(':name? is left out when it has no value', async function () {
            const app = await open(createPatternApp());

            assert.strictEqual(await app.router.load({ path: 'pair/:first/:second?', params: { first: 'a' } }), true);
            assert.strictEqual(app.page, 'detail [first=a]');
            assert.strictEqual(app.tab.href, address('pair/a'));

            assert.strictEqual(await app.router.load({ path: 'pair/:first/:second?', params: { first: 'a', second: 'b' } }), true);
            assert.strictEqual(app.page, 'detail [first=a second=b]');
            assert.strictEqual(app.tab.href, address('pair/a/b'));

            // Also in the middle of a path.
            assert.strictEqual(await app.router.load({ path: 'pair/:lead?/b', params: {} }), true);
            assert.strictEqual(app.page, 'detail [first=b]');
            assert.strictEqual(app.tab.href, address('pair/b'));
          });

          it('a ? behind a parameter marks it as optional where its segment ends, and starts the query anywhere else', async function () {
            const app = await open(createPatternApp());

            assert.strictEqual(await app.router.load({ path: 'pair/:first/:second?tab=notes', params: { first: 'a', second: 'b' } }), true);
            assert.strictEqual(app.page, 'detail [first=a second=b]');
            assert.strictEqual(app.tab.href, address('pair/a/b?tab=notes'));

            assert.strictEqual(await app.router.load({ path: 'pair/:first/:second??tab=notes', params: { first: 'a' } }), true);
            assert.strictEqual(app.page, 'detail [first=a]');
            assert.strictEqual(app.tab.href, address('pair/a?tab=notes'));

            // Without the mark the parameter has to have a value.
            const err = await rejection(() => app.router.load({ path: 'pair/:first/:second?tab=notes', params: { first: 'a' } }));
            assertError(err, 'AUR3166', 'No value for the required parameter \'second\'');
          });

          it('*name takes the rest of a path as one value, with its slashes escaped', async function () {
            const app = await open(createPatternApp());

            assert.strictEqual(await app.router.load({ path: 'files/*rest', params: { rest: 'notes/2026.txt' } }), true);

            assert.strictEqual(app.page, 'detail [rest=notes/2026.txt]');
            assert.strictEqual(app.tab.href, address('files/notes%2F2026.txt'));
          });

          it('a segment can have the constraint that the path of a route has, and a value has to pass it', async function () {
            const app = await open(createPatternApp());

            assert.strictEqual(await app.router.load({ path: 'orders/:no{{^\\d+$}}', params: { no: '7' } }), true);
            assert.strictEqual(app.page, 'detail [no=7]');
            assert.strictEqual(app.tab.href, address('orders/7'));

            assert.strictEqual(await app.router.load({ path: 'pair/a/:second{{^\\d+$}}?', params: {} }), true);
            assert.strictEqual(app.tab.href, address('pair/a'));

            app.navigations.length = 0;
            const err = await rejection(() => app.router.load({ path: 'orders/:no{{^\\d+$}}', params: { no: 'seven' } }));
            assertError(err, 'AUR3166', 'for the path \'orders/:no{{^\\d+$}}\'', 'The value \'seven\' for the parameter \'no\' of the path \'orders/:no{{^\\d+$}}\' does not satisfy the pattern \'/^\\d+$/\'.');
            assertNothingHappened(app, 'detail [first=a]', 'pair/a');
          });

          const noValue: [what: string, params: Params | null | undefined][] = [
            ['an empty object', {}],
            ['not set', void 0],
            ['null', null],
            ['an object in which the value is not set', { id: void 0 }],
            ['an object in which the value is the empty string', { id: '' }],
          ];
          for (const [what, params] of noValue) {
            it(`a parameter without a value is an error that names the path and the parameter: params is ${what}`, async function () {
              const app = await open(createPatternApp());
              app.navigations.length = 0;

              const err = await rejection(() => app.router.load({ path: 'items/:id', params }));

              assertError(err, 'AUR3166', 'for the path \'items/:id\'', 'No value for the required parameter \'id\' is provided for the path: \'items/:id\'.');
              assertNothingHappened(app, 'home', '');
            });
          }

          it('without params the path is literal, like the string', async function () {
            const app = await open(createPatternApp());

            assert.strictEqual(await app.router.load({ path: 'items/:id' }), true);

            assert.strictEqual(app.page, 'detail [id=:id]');
            assert.strictEqual(app.tab.href, address('items/:id'));
          });

          it('what no segment takes goes to the query: behind the query of the path and the queryParams option', async function () {
            const app = await open(createPatternApp());

            assert.strictEqual(await app.router.load({ path: 'items/:id?a=1', params: { id: '7', c: '3' } }, { queryParams: { b: '2' } }), true);

            assert.strictEqual(app.page, 'detail [id=7]');
            assert.strictEqual(app.tab.href, address('items/7?a=1&b=2&c=3'));
            assert.deepStrictEqual(app.log, []);
          });

          it('a path without a segment for them sends all of them to the query', async function () {
            const app = await open(createPatternApp());

            assert.strictEqual(await app.router.load({ path: 'items/7', params: { tab: 'notes', page: '2' } }), true);

            assert.strictEqual(app.tab.href, address('items/7?tab=notes&page=2'));
          });

          it('a link with a value that its parameter rejects logs the error and has no href, and its page is shown', async function () {
            const app = await open(createPatternApp('<a load.bind="target"></a>', { target: { path: 'orders/:no{{^\\d+$}}', params: { no: 'seven' } } }));

            assert.strictEqual(app.page, 'home');
            assert.strictEqual(app.host.querySelector('a')!.hasAttribute('href'), false);
            assert.strictEqual(app.log.length, 1, app.log.join('\n'));
            assert.strictEqual(app.log[0].includes('AUR3166: Unable to eagerly generate path for the path \'orders/:no{{^\\d+$}}\'; reasons: The value \'seven\' for the parameter \'no\' of the path \'orders/:no{{^\\d+$}}\' does not satisfy the pattern \'/^\\d+$/\'.'), true, app.log[0]);
          });
        });

        describe('a value never changes what the path means', function () {
          // Each value with the text that the address has for it.
          const values: [value: string, written: string][] = [
            ['a/b', 'a%2Fb'],
            ['x?y', 'x%3Fy'],
            ['#z', '%23z'],
            ['/about-us', '%2Fabout-us'],
            ['../about-us', '..%2Fabout-us'],
            ['a b', 'a%20b'],
            ['50%', '50%25'],
            ['café', 'caf%C3%A9'],
            ['日本', '%E6%97%A5%E6%9C%AC'],
          ];
          for (const [value, written] of values) {
            it(`the value ${value} is one segment of the path, and arrives as it was given`, async function () {
              const app = await open(createPatternApp());

              assert.strictEqual(await app.router.load({ path: 'items/:id', params: { id: value } }), true);

              assert.strictEqual(app.page, `detail [id=${value}]`);
              assert.strictEqual(app.tab.href, address(`items/${written}`));
            });
          }

          for (const value of ['..', '.']) {
            it(`the value ${value} is an error, because no address can carry it`, async function () {
              const app = await open(createPatternApp());
              app.navigations.length = 0;

              const err = await rejection(() => app.router.load({ path: 'items/:id', params: { id: value } }));
              assertError(err, 'AUR3166', 'for the path \'items/:id\'', `The value '${value}' for the parameter 'id' of the path 'items/:id' cannot stand in an address`);

              // In front of a path it selects no context either.
              const errInFront = await rejection(() => app.router.load({ path: ':up/items/7', params: { up: value } }));
              assertError(errInFront, 'AUR3166', `The value '${value}' for the parameter 'up' of the path ':up/items/7' cannot stand in an address`);
              assertNothingHappened(app, 'home', '');
            });
          }

          it('the context is selected by what is written in front of the path, whatever the first value is', async function () {
            const { app, call } = await loadFrom('the members page', { path: '../:page', params: { page: 'admins' } });

            assert.strictEqual(await call(), true);

            assert.strictEqual(app.page, 'users admins');
            assert.strictEqual(app.tab.href, address('users/admins'));
          });

          if (useHash) {
            it('also in a path that is read from behind a #', async function () {
              const app = await open(createPatternApp());

              assert.strictEqual(await app.router.load({ path: '#/items/:id', params: { id: 'x?y/z#w' } }), true);
              assert.strictEqual(app.page, 'detail [id=x?y/z#w]');
              assert.strictEqual(app.tab.href, address('items/x%3Fy%2Fz%23w'));

              assert.strictEqual(await app.router.load({ path: 'index.html#/pair/:first/:second?', params: { first: 'a#b' } }), true);
              assert.strictEqual(app.page, 'detail [first=a#b]');
              assert.strictEqual(app.tab.href, address('pair/a%23b'));
            });
          }
        });

        describe('names the route that an id names with the same parameters, and every consumer writes the same text for both', function () {
          for (const value of ['7', 'a/b', 'x?y', '#z', 'a b', '50%', 'a+b@c', 'f(x)~it\'s!', 'café']) {
            it(`for the value ${value}`, async function () {
              const params = { id: value, tab: 'notes' };
              const byPath = { path: 'items/:id', params };
              const byRoute = { route: 'items/:id', params };
              const app = await open(createPatternApp('<a id="by-path" load.bind="byPath"></a><a id="by-route" load.bind="byRoute"></a>', { byPath, byRoute }));
              const text = `items/${encodeURIComponent(value)}?tab=notes`;

              // The path that is generated for them.
              assert.strictEqual(await app.router.generatePath(byRoute), rooted(text), 'generatePath for the id');
              assert.strictEqual(await app.router.generatePath(byPath), rooted(text), 'generatePath for the path');
              assert.strictEqual(await app.root.generateRootedPath(byPath), await app.root.generateRootedPath(byRoute), 'generateRootedPath');
              assert.strictEqual(await app.root.generateRelativePath(byPath), await app.root.generateRelativePath(byRoute), 'generateRelativePath');

              // The href of a link to them.
              const hrefByRoute = app.host.querySelector('#by-route')!.getAttribute('href');
              assert.strictEqual(hrefByRoute, address(text), 'the href for the id');
              assert.strictEqual(app.host.querySelector('#by-path')!.getAttribute('href'), hrefByRoute, 'the href for the path');

              // The address after a navigation to them.
              assert.strictEqual(await app.router.load(byRoute), true);
              assert.strictEqual(app.page, `detail [id=${value}]`);
              assert.strictEqual(app.tab.href, address(text), 'the address for the id');

              assert.strictEqual(await app.router.load(''), true);
              assert.strictEqual(await app.router.load(byPath), true);
              assert.strictEqual(app.page, `detail [id=${value}]`);
              assert.strictEqual(app.tab.href, address(text), 'the address for the path');
              assert.deepStrictEqual(app.log, []);
            });
          }

          it('for a parameter that is left out, and for the rest of a path', async function () {
            const app = await open(createPatternApp());

            for (const [path, params] of [
              ['pair/:first/:second?', { first: 'a' }],
              ['pair/:first/:second?', { first: 'a', second: 'b' }],
              ['files/*rest', { rest: 'notes/2026.txt' }],
            ] as [string, Params][]) {
              const generated = await app.router.generatePath({ route: path, params });
              assert.strictEqual(await app.router.generatePath({ path, params }), generated, `generatePath for ${path}`);

              assert.strictEqual(await app.router.load({ route: path, params }), true);
              const shown = app.tab.href;
              const page = app.page;
              assert.strictEqual(await app.router.load(''), true);
              assert.strictEqual(await app.router.load({ path, params }), true);
              assert.strictEqual(app.tab.href, shown, `the address for ${path}`);
              assert.strictEqual(app.page, page, `the page for ${path}`);
              assert.strictEqual(new URL(generated, origin).href, shown, `the generated path for ${path} is the address`);
            }
          });
        });

        it('a link shows it as its href, and loads it on a click', async function () {
          const app = await open(createPatternApp(
            '<a id="load" load.bind="target"></a><a id="href" href.bind="target"></a>',
            { target: { path: 'items/:id?page=2', params: { id: '7', tab: 'notes' } } },
          ));

          for (const id of ['load', 'href']) {
            const link = app.host.querySelector<HTMLElement>(`#${id}`)!;
            assert.strictEqual(link.getAttribute('href'), address('items/7?page=2&tab=notes'), id);

            link.click();
            await app.settled();

            assert.strictEqual(app.page, 'detail [id=7]', id);
            assert.strictEqual(app.tab.href, address('items/7?page=2&tab=notes'), id);
            assert.strictEqual(await app.router.load(''), true);
          }
          assert.deepStrictEqual(app.log, []);
        });

        it('it names no route: under route it is an error', async function () {
          const app = await open(createPatternApp());
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: { path: 'items/:id', params: { id: '7' } } } as unknown as NavigationInstruction));

          assertError(err, 'AUR3400', 'Invalid instruction {"path":"items/:id","params":{"id":"7"}}');
          assertNothingHappened(app, 'home', '');
        });
      });

      describe('what follows from it', function () {
        it('a redirect on the route that is named is followed', async function () {
          const app = await openAtMembers();

          assert.strictEqual(await app.members.contextRouter.load({ route: 'old-about' }), true);

          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.tab.href, address('about-us'));
        });

        it('a page without child routes names the routes of its parents like any other component', async function () {
          const app = await openAtMembers();

          assert.strictEqual(await app.members.contextRouter.load({ component: 'managers' }), true);
          assert.strictEqual(app.page, 'users admins');

          assert.strictEqual(await app.router.load('users/members'), true);
          assert.strictEqual(await app.component<Members>('members-page').contextRouter.load({ component: 'users', children: [{ component: 'managers' }] }), true);
          assert.strictEqual(app.page, 'users admins');
          assert.strictEqual(app.tab.href, address('users/admins'));
        });

        it('an instruction of a finished navigation is resolved again where it is passed in: what names a route, by the lookup', async function () {
          const app = await open(createApp().Root);
          assert.strictEqual(await app.router.load({ route: 'order', params: { no: '7' } }), true);
          const [toOrder] = app.finalInstructions.children;

          assert.strictEqual(await app.router.load('users/members'), true);
          const members = app.component<Members>('members-page');

          // The members page finds the route where it finds the id: at the root.
          assert.strictEqual(await members.contextRouter.generatePath(toOrder), rooted('orders/7'));
          assert.strictEqual(await members.contextRouter.load(toOrder), true);
          assert.strictEqual(app.page, 'order 7');
          assert.strictEqual(app.tab.href, address('orders/7'));
        });

        it('an instruction of a finished navigation is resolved again where it is passed in: a path, as a path', async function () {
          const app = await open(createApp().Root);
          assert.strictEqual(await app.router.load('orders/7'), true);
          const [toOrder] = app.finalInstructions.children;

          assert.strictEqual(await app.router.load('users/members'), true);
          const members = app.component<Members>('members-page');
          app.navigations.length = 0;

          // From the members page the path names nothing, as the string would not.
          const err = await rejection(() => members.contextRouter.load(toOrder));
          await app.settled();
          assertError(err, 'AUR3401', 'orders/7');
          assert.strictEqual(app.page, 'users members');

          // From the root it is the path of the order again.
          assert.strictEqual(await app.router.load(toOrder), true);
          assert.strictEqual(app.page, 'order 7');
          assert.strictEqual(app.tab.href, address('orders/7'));
        });
      });
    });
  }
});
