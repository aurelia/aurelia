import { Class, ILogEvent, ISink, LogLevel, LoggerConfiguration, Registration, resolve } from '@aurelia/kernel';
import { IChildRouteConfig, IContextRouter, IRouteConfig, IRouteContext, IRouter, IRouterEvents, NavigationEndEvent, NavigationInstruction, NavigationStartEvent, NavigationStrategy, Params, route, RouterConfiguration, RouteType } from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, IHistory, ILocation, IWindow, lifecycleHooks } from '@aurelia/runtime-html';
import { assert, TestContext } from '@aurelia/testing';
import { isNode } from '../util.js';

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

  /** Asserts that the message of `err` has none of `texts`. */
  function assertNotIn(err: Error, ...texts: string[]): void {
    for (const text of texts) {
      assert.strictEqual(err.message.includes(text), false, `did not expect '${text}' in: ${err.message}`);
    }
  }

  /** Asserts that `err` has this text, without the link to the page of its code. */
  function assertText(err: Error, text: string): void {
    assert.strictEqual(err.message.split('\n\nFor more information')[0], text);
  }

  // The parts of AUR3405, the error for a route id or a component that names no route.
  const noRouteWithId = (id: string) => `AUR3405: No route has the route id '${id}'.`;
  const noRouteWithComponent = (name: string) => `AUR3405: No route has the component '${name}'.`;
  /** The routes of one component, as the error lists them: the route ids, and how many routes are not loaded yet. */
  const routesOf = (component: string, ids: string[], notLoaded: number = 0) =>
    `'${component}' (${ids.length === 0 ? 'no routes' : `route ids: ${ids.map(id => `'${id}'`).join(', ')}`}${notLoaded === 0 ? '' : `; ${notLoaded} ${notLoaded === 1 ? 'route' : 'routes'} not loaded yet`})`;
  const searched = (...routes: string[]) => `Searched${routes.length > 1 ? ', nearest first' : ''}: ${routes.join(', ')}.`;
  const sharedContext = 'The instructions of one call share one routing context, the one in which the first of them is found.';
  const childrenOnly = 'A child is looked up only among the routes of its parent route.';
  /** Said only where a routing context of the page that is shown has the route, and the lookup started at the root. */
  const shownHasIt = (chain: string, id: string) =>
    `'${chain}', which is shown now, has a route with the route id '${id}', but the lookup started at the application root. To start it at a component, use resolve(IContextRouter) in that component, or pass the component as the 'context' option.`;
  const startedAtRoot = 'but the lookup started at the application root';
  // How the last sentence of the error starts where the error has nothing else to say about the first instruction
  // of a call: the route may be one of another part of the application, which the lookup does not reach.
  const otherBranch = 'A route elsewhere in the application is reached by a path, or through the route above it';
  /** That sentence for the route id `id`, and for a component (`null`), which a template cannot name. */
  const reachedElsewhere = (id: string | null) => id === null
    ? `${otherBranch} ({ route: ..., children: [{ route: ... }] } in code).`
    : `${otherBranch} (load.bind="{ route: ..., children: [{ route: '${id}' }] }" in a template, { route: ..., children: [{ route: '${id}' }] } in code).`;
  const usePath = (path: string) => `Use a path (load="${path}" in a template, '${path}' in code).`;
  /** A route path of a route that was searched; `routeId` is the route id of that route where somebody wrote one. */
  const isPathOfRoute = (id: string, routeId: string | null, component: string, path: string) =>
    `'${id}' is a route path of ${routeId === null ? 'a route' : `the route with the route id '${routeId}'`} in '${component}', not a route id. ${usePath(path)}${routeId === null ? '' : ` Or use the route id of that route in 'route' (load="route: ${routeId}" in a template, { route: '${routeId}' } in code).`}`;
  const looksLikePath = (id: string) => `'${id}' looks like a path, and 'route' takes a route id or a component.`;
  // AUR3408 for a path with a prefix after a route in the same call, and for a path after a route that goes above its
  // own start. Each follows "The path '...'". The second names no routing context: the path starts where the route
  // before it is found, and that route is not looked up yet when the path is read.
  const afterARoute = ' comes after a route or a component in the same call, so it cannot start with \'/\' or \'../\': the instructions of one call share one routing context, the one in which the first of them is found. Navigate to that path in a call of its own.';
  const aboveItsStartAfterARoute = ' goes above its own start: inside a path, \'..\' only removes the segment before it. Navigate to that path in a call of its own, where it can begin with \'../\' or \'/\'.';
  /** The reason of AUR3166 for a value of '.' or '..', with the sentence that a development build adds. */
  const cannotAppearInAUrl = (value: string, key: string, path: string) =>
    `The value '${value}' for the parameter '${key}' of the path '${path}' cannot appear in a URL: a browser treats a segment that is '.' or '..' as a step in the path, even when it is escaped. To carry such a value, take the parameter '${key}' out of that path and pass the value in 'params': it then goes into the query.`;
  /** What an instruction is, as the error for an object that is no instruction ends. */
  const anInstructionObject = 'or an instruction object: { route, params?, viewport?, children? } or { path, params?, viewport? }. In the first object, \'route\' takes a route id (a string) or a component, and \'component\' is another key for \'route\'.';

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
          assertError(
            err,
            'AUR3405',
            noRouteWithId('admins'),
            searched(atUsers),
            childrenOnly,
            // Below a route a string is a route id, as the call itself shows, so the path is spelled as an object.
            // It has no prefix there, and the spellings are for code.
            '\'admins\' is a route path of the route with the route id \'managers\' in \'app-root/users-page\', not a route id. Use a path in place of this instruction ({ path: \'admins\' } in code). Or use the route id of that route ({ route: \'managers\' } in code).',
          );
          assertNothingHappened(app, 'users members', 'users/members');

          // Each of the two, written in the place of the string, opens the page.
          for (const child of [{ path: 'admins' }, { route: 'managers' }]) {
            assert.strictEqual(await app.router.load({ route: 'users', children: [child] }), true);
            assert.strictEqual(app.page, 'users admins');
            assert.strictEqual(app.tab.href, address('users/admins'));
            assert.strictEqual(await app.router.load({ route: 'users', children: [{ route: 'members' }] }), true);
          }
        });

        // Each object, as the error quotes it and with what is wrong with it.
        const neither = 'it has no value in any of \'route\', \'component\', and \'path\'';
        const unreadable: [what: string, instruction: object, invalid: string][] = [
          ['both route and component', { route: 'about', component: 'users' }, '{ route: \'about\', component: \'users\' }: it has both \'route\' and \'component\''],
          ['a viewport and nothing to load', { viewport: 'side' }, `{ viewport: 'side' }: ${neither}`],
          ['parameters and nothing to load', { params: { id: '7' } }, `{ params: { id: '7' } }: ${neither}`],
          ['a route that has no value', { route: void 0, params: { id: '7' } }, `{ route: undefined, params: { id: '7' } }: ${neither}`],
          ['a component that is null', { component: null }, `{ component: null }: ${neither}`],
          ['a name where route belongs', { name: 'about', params: { id: '7' } }, `{ name: 'about', params: { id: '7' } }: ${neither}`],
          ['a path next to route', { route: 'about', path: 'about-us' }, '{ route: \'about\', path: \'about-us\' }: it has \'path\' along with \'route\''],
          ['the keys of a route configuration', { path: 'about-us', component: About, title: 'About' }, '{ path: \'about-us\', component: About, title: \'About\' }: it has \'path\' along with \'component\''],
          ['a path and children', { path: 'users', children: ['members'] }, '{ path: \'users\', children: [\'members\'] }: it has \'children\' along with \'path\', and \'children\' goes only with \'route\''],
          ['a path that is no string', { path: 42 }, '{ path: 42 }: its \'path\' is not a string'],
        ];
        for (const [what, instruction, invalid] of unreadable) {
          it(`an object with ${what} is an error`, async function () {
            const app = await open(createApp().Root);
            app.navigations.length = 0;

            const err = await rejection(() => app.router.load(instruction as NavigationInstruction));

            assertError(
              err,
              'AUR3400',
              `Invalid instruction ${invalid}.`,
              anInstructionObject,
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
          ['fourth', 'a path that is not the first', isPathOfRoute('fourth', null, 'app-root', '/fourth')],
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

            assertError(err, 'AUR3406', 'The route id \'same\' is given to more than one route in \'app-root\': the routes with the route paths \'a\' and \'b\'. A route id names one route, so give each of them a route id of its own.');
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
            'AUR3179: The route with the route path \'reports\' in \'app-root\' had the route id \'reports\' until its component was loaded; the component declares the route id \'reports-home\'. From now on the route answers to both. Write the route id on the route, next to its route path (id: \'reports-home\'), so that the route has only that route id from the start.',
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

          assertError(err, 'AUR3405', noRouteWithId('home'), searched(atRoot), isPathOfRoute('home', null, 'app-root', '/home'));
          // No routing context of the page has the route, so nothing is said about where the lookup started.
          assertNotIn(err, startedAtRoot, otherBranch);
          assertNothingHappened(app, 'about', 'about-us');
        });

        it('a route with a parameter in its first path has that whole path as its id, and the error says so for the start of it', async function () {
          const app = await open(createApp().Root);
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: 'items', params: { id: '7' } }));

          assertError(
            err,
            'AUR3405',
            noRouteWithId('items'),
            searched(atRoot),
            '\'items\' is the start of the route path \'items/:id\' of a route in \'app-root\', and that route has no route id of its own. Give it one (id: \'items\'). Or use a path with the values in \'params\' (load="path: /items/:id; params.bind: { id: \'7\' }" in a template, { path: \'/items/:id\', params: { id: \'7\' } } in code).',
          );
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
          // The users layout, which is shown, has the route.
          assertError(err, 'AUR3405', `${noRouteWithId('managers')} ${searched(atRoot)} ${shownHasIt('app-root/users-page', 'managers')}`);
          assertNotIn(err, otherBranch);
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
          // No routing context of the page that is shown has the route: after what was searched, the error says how
          // a route of another part of the application is reached.
          assertText(err, `${noRouteWithId('members')} ${searched(atRoot)} ${reachedElsewhere('members')}`);
          assertNothingHappened(app, 'about', 'about-us');

          assert.strictEqual(await app.router.load({ route: 'users', children: [{ route: 'members' }] }), true);
          assert.strictEqual(app.page, 'users members');
        });

        it('the error lists every component that was searched, nearest first', async function () {
          const app = await openAtMembers();

          const err = await rejection(() => app.members.contextRouter.load({ route: 'nowhere' }));

          assertText(err, `${noRouteWithId('nowhere')} ${searched(atMembers, atUsers, atRoot)} ${reachedElsewhere('nowhere')}`);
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

            assertText(err, `${noRouteWithId('managers')} ${searched(atRoot)} ${sharedContext}`);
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

              assertError(err, 'AUR3408', `The path '${path}' comes after a route or a component in the same call, so it cannot start with '/' or '../': the instructions of one call share one routing context, the one in which the first of them is found. Navigate to that path in a call of its own.`);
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
            assertText(err, `${noRouteWithId('about')} ${searched(atUsers)} ${sharedContext}`);
            assertNothingHappened(app, 'users admins [members]', 'users/admins');
          });
        });

        it('a child is looked up among the routes of its parent, and not above', async function () {
          const app = await open(createApp().Root);
          app.navigations.length = 0;

          const err = await rejection(() => app.router.load({ route: 'users', children: [{ route: 'about' }] }));

          assertText(err, `${noRouteWithId('about')} ${searched(atUsers)} ${childrenOnly}`);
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

            assertText(err, `${noRouteWithComponent('contact-page')} ${searched(atMembers, atUsers, atRoot)} ${reachedElsewhere(null)}`);
            assertNothingHappened(app, 'users members', 'users/members');
          });

          it('a component that no route has once the routes that are loaded on demand are loaded as well: the error reaches the caller of load, and nobody else', async function () {
            const { Root, imports } = createProfileApp(false);
            const app = await open(Root, { at: 'users/members' });
            const members = app.component<Members>('members-page');
            app.navigations.length = 0;

            // The call waits for its instructions, and its error comes when the routes are loaded. Whatever else
            // rejects with that error, with nobody to handle it, ends up here. Only this error is collected, so
            // that a rejection which another test left behind is not.
            const unhandled: unknown[] = [];
            const collect = (reason: unknown): void => {
              if (String(reason).includes('contact-page')) unhandled.push(reason);
            };
            const onBrowserRejection = (event: PromiseRejectionEvent): void => { collect(event.reason); event.preventDefault(); };
            const inNode = isNode();
            if (inNode) process.on('unhandledRejection', collect);
            else window.addEventListener('unhandledrejection', onBrowserRejection);
            try {
              const err = await rejection(() => members.contextRouter.load(Contact));

              assertError(err, 'AUR3405', noRouteWithComponent('contact-page'));
              assert.deepStrictEqual(imports, { users: 1, root: 1 }, 'the routes of both were loaded for it');
              // A rejection that nobody handles is reported in a later turn of the event loop.
              await new Promise(resolve => setTimeout(resolve, 50));
              assert.deepStrictEqual(unhandled, [], 'only the caller of load receives the error');
            } finally {
              if (inNode) process.removeListener('unhandledRejection', collect);
              else window.removeEventListener('unhandledrejection', onBrowserRejection);
            }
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

        // A prefix that selects a context belongs to a path. Before a route id it is still read, as the place where
        // the lookup starts, and a warning says that the form is deprecated (AUR3418).
        describe('a prefix that selects a context belongs to a path, and before a route id it is deprecated', function () {
          it('../ before a route id of the parent: the route opens, and the warning names the route id alone', async function () {
            const app = await openAtMembers();

            assert.strictEqual(await app.members.contextRouter.load({ component: '../managers' }), true);

            assert.strictEqual(app.page, 'users admins');
            assert.strictEqual(app.tab.href, address('users/admins'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'managers\' is written with a prefix, as \'../managers\'. That form is deprecated. Use the route id alone (load="route: managers" in a template, { route: \'managers\' } in code); the lookup continues to the routes of the parents on its own, and finds \'managers\' in \'app-root/users-page\'.',
            ]);
          });

          it('with parameters, the route opens with them, and the warning has a place for each value', async function () {
            const app = await openAtMembers();

            assert.strictEqual(await app.members.contextRouter.load({ route: '../../order', params: { no: '7' } }), true);

            assert.strictEqual(app.page, 'order 7');
            assert.strictEqual(app.tab.href, address('orders/7'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'order\' is written with a prefix, as \'../../order\'. That form is deprecated. Use the route id alone (load="route: order; params.bind: { no: ... }" in a template, { route: \'order\', params: { no: ... } } in code); the lookup continues to the routes of the parents on its own, and finds \'order\' in \'app-root\'.',
            ]);

            // The path to that route, with the value in params, opens the order as well. The route path has a
            // constraint with a backslash, which is typed here as source writes it.
            assert.strictEqual(await app.router.load('users/members'), true);
            assert.strictEqual(await app.component<Members>('members-page').contextRouter.load({ path: '../../orders/:no{{^\\d+$}}', params: { no: '7' } }), true);
            assert.strictEqual(app.page, 'order 7');
            // The warning prints the route id alone with a place for the value, and that object opens the order too.
            assert.strictEqual(await app.router.load('users/members'), true);
            assert.strictEqual(await app.component<Members>('members-page').contextRouter.load({ route: 'order', params: { no: '7' } }), true);
            assert.strictEqual(app.page, 'order 7');
          });

          it('../ before a route id that a nearer component has as well: the route of the parent opens, and the warning names the path to it', async function () {
            const app = await openAtMembers({ localAbout: true });

            // Without the prefix, the id is the route of the users layout, and not the route of the root that the
            // prefix selects from there.
            assert.strictEqual(await app.users.contextRouter.load({ route: '../about' }), true);

            assert.strictEqual(app.page, 'about');
            assert.strictEqual(app.tab.href, address('about-us'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'about\' is written with a prefix, as \'../about\'. That form is deprecated. Without the prefix, \'about\' opens the route in \'app-root/users-page\'. To keep opening the route in \'app-root\', use a path (load="/about-us" in a template, \'/about-us\' in code).',
            ]);

            // From the users layout, that path opens the route of the root, and the route id alone the route of
            // the layout itself.
            assert.strictEqual(await app.router.load('users/members'), true);
            assert.strictEqual(await app.component<Asking>('users-page').contextRouter.load('/about-us'), true);
            assert.strictEqual(app.page, 'about');
            assert.strictEqual(app.tab.href, address('about-us'));
            assert.strictEqual(await app.router.load('users/members'), true);
            assert.strictEqual(await app.component<Asking>('users-page').contextRouter.load({ route: 'about' }), true);
            assert.strictEqual(app.page, 'users about the users');
            assert.strictEqual(app.tab.href, address('users/about-users'));
          });

          for (const [written, path] of [['/about-us', '/about-us'], ['./about-us', '/about-us'], ['..', '/'], ['.', '/'], ['users/admins', '/users/admins']]) {
            it(`from the root, the error names the path from the root: ${written}`, async function () {
              const app = await open(createApp().Root);
              app.navigations.length = 0;

              const err = await rejection(() => app.router.load({ component: written }));

              assertText(err, `${noRouteWithId(written)} ${searched(atRoot)} ${looksLikePath(written)} ${usePath(path)}`);
              assertNothingHappened(app, 'home', '');
            });
          }

          it('.. and . are ids like any other text, and are not found', async function () {
            const app = await openAtMembers();

            for (const written of ['..', '.']) {
              const err = await rejection(() => app.members.contextRouter.load({ component: written, children: [{ component: 'about' }] }));
              assertText(err, `${noRouteWithId(written)} ${searched(atMembers, atUsers, atRoot)} ${looksLikePath(written)} ${usePath(written)}`);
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

              assertError(err, 'AUR3405', `${noRouteWithId('nowhere')} ${searched(routesOf(`app-root/${parent}-page`, ['inner']))} ${childrenOnly}`);
              assertNotIn(err, otherBranch);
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
              'AUR3411: The path \'lazy/inner\' leaves out the values { tab: \'notes\' } for \'inner\': the routes among which \'inner\' is looked up are not known when the href is written. A click on the link still navigates with the values; its href does not have them. To have them in the href, write a path with each value in place of its parameter.',
            ]);

            // The navigation looks the child up when its parent is there.
            assert.strictEqual(await app.router.load(instructions), true);
            assert.strictEqual(app.page, 'lazy about');
            assert.strictEqual(app.tab.href, address('lazy/in?tab=notes'));
          });

          it('a path is not generated for a child below a route whose routes come from its instance: until the page is there, it has no routes', async function () {
            const { Root } = createLateApp();
            const app = await open(Root);

            const err = await failure(() => app.router.generatePath({ component: 'hooked', children: [{ component: 'inner', params: { tab: 'notes' } }] }));

            assertText(err, `${noRouteWithId('inner')} ${searched(routesOf('app-root/hooked-page', []))} ${childrenOnly}`);
            assert.deepStrictEqual(app.log, []);
            // A path is written as it is given, so it does not need the routes of the page.
            assert.strictEqual(await app.router.generatePath('hooked/in?tab=notes'), rooted('hooked/in?tab=notes'));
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

            assertError(err, 'AUR3166', 'for the route \'items/:id\'', cannotAppearInAUrl(value, 'id', 'items/:id'));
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

          assertError(await failure(() => app.router.generatePath({ route: 'managers' })), 'AUR3405', noRouteWithId('managers'), searched(atRoot), shownHasIt('app-root/users-page', 'managers'));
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

              // The late page of the root is not loaded, and the users layout, which was shown when the guard was
              // asked, has the route.
              assertError(
                err,
                'AUR3405',
                `${noRouteWithId('managers')} ${searched(routesOfRoot)} A route id that the component of a route declares is known only once that component is loaded. If 'managers' is one, write it on the route as well, next to its route path (id: 'managers'). ${shownHasIt('app-root/users-page', 'managers')}`,
              );
              assertNotIn(err, otherBranch);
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

              assertError(err, 'AUR3408', `The path '${path}'${path.startsWith('members/') ? aboveItsStartAfterARoute : afterARoute}`);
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
            assertText(err, `${noRouteWithId('about')} ${searched(atUsers)} ${sharedContext}`);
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

              assertError(err, 'AUR3408', `The path '${path}' is below a route or a component, where a path cannot start with '/' or go above its own start with '..': it starts at the routes of that route or component. Navigate to that path in a call of its own.`);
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
              assertError(err, 'AUR3166', 'for the path \'items/:id\'', cannotAppearInAUrl(value, 'id', 'items/:id'));

              // In front of a path it selects no context either.
              const errInFront = await rejection(() => app.router.load({ path: ':up/items/7', params: { up: value } }));
              assertError(errInFront, 'AUR3166', cannotAppearInAUrl(value, 'up', ':up/items/7'));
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

          assertError(err, 'AUR3400', 'Invalid instruction { route: { path: \'items/:id\', params: { id: \'7\' } } }: it has an object with a path in \'route\', where a route id or a component goes.');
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

      // What the errors of this spec say, each as the whole text that a developer reads in the console, and each
      // spelling that a text gives, navigated with as it is printed.
      describe('what the errors say', function () {
        /** The text of an error as the console shows it, without the link to its page. */
        const textOf = (err: Error): string => err.message.split('\n\nFor more information')[0];

        @customElement({ name: 'welcome-page', template: 'welcome' })
        class Welcome { }

        @customElement({ name: 'start-page', template: 'start' })
        class Start { }

        @customElement({ name: 'people-page', template: 'people ${id}' })
        class People {
          public id: string = '';
          public loading(params: Params): void { this.id = params.id ?? 'all'; }
        }

        @customElement({ name: 'user-page', template: 'user ${id}' })
        class User {
          public id: string = '';
          public loading(params: Params): void { this.id = params.id!; }
        }

        @customElement({ name: 'a-page', template: 'a' })
        class APage { }

        @customElement({ name: 'detail-page', template: 'detail' })
        class DetailPage { }

        @customElement({ name: 'inner-page', template: 'inner' })
        class Inner { }

        @customElement({ name: 'opening-page', template: 'opening' })
        class Opening { }

        // A site whose routes show each thing that a text in the place of a route id can be.
        //
        //     site-root      welcome (id home) | start and begin | orders/:no (id order) | members and people/:id
        //                    users/:id | apage (id a) | items/:id (id item) | area
        //       area-layout  detail | in (id inner) | opening (id begin)
        //
        // The root has a second viewport, named side, for a call with two instructions. `links` is markup of the
        // root component, and `areaLinks` of the area layout.
        function createSite(links: string = '', areaLinks: string = '') {
          @route({ routes: [{ path: 'detail', component: DetailPage }, { id: 'inner', path: 'in', component: Inner }, { id: 'begin', path: 'opening', component: Opening }] })
          @customElement({ name: 'area-layout', template: `area ${areaLinks}<au-viewport></au-viewport>` })
          class Area extends Asking { }

          @route({
            routes: [
              { id: 'home', path: 'welcome', component: Welcome },
              { path: ['start', 'begin'], component: Start },
              { id: 'order', path: 'orders/:no', component: Order },
              { path: ['members', 'people/:id'], component: People },
              { path: 'users/:id', component: User },
              { id: 'a', path: 'apage', component: APage },
              { id: 'item', path: 'items/:id', component: Item },
              { path: 'area', component: Area },
            ],
          })
          @customElement({ name: 'site-root', template: `${links}<au-viewport></au-viewport> [<au-viewport name="side" default.bind="null"></au-viewport>]` })
          class Site { }

          return Site;
        }

        const siteRoutes = '\'site-root\' (route ids: \'home\', \'start\', \'order\', \'members\', \'users/:id\', \'a\', \'item\', \'area\')';
        const areaRoutes = '\'site-root/area-layout\' (route ids: \'detail\', \'inner\', \'begin\')';
        const searchedSite = `Searched: ${siteRoutes}.`;
        const sharedRoutingContext = 'The instructions of one call share one routing context, the one in which the first of them is found.';
        const amongRoutesOfParent = 'A child is looked up only among the routes of its parent route.';

        /** Opens the site at the detail page of its area, and returns the area layout with it. */
        async function openArea(links: string = '', areaLinks: string = '') {
          const app = await open(createSite(links, areaLinks), { at: 'area/detail' });
          assert.strictEqual(app.page, 'area detail []');
          app.navigations.length = 0;
          return Object.assign(app, { area: app.component<Asking>('area-layout') });
        }

        /** Clicks the link, and waits for what comes of it. */
        async function click(app: App, selector: string): Promise<void> {
          app.host.querySelector<HTMLElement>(selector)!.click();
          await app.settled();
        }

        describe('AUR3405, for the first instruction of a call', function () {
          it('a route path of a route whose route id is written: the path, and the route id of that route', async function () {
            const app = await open(createSite('<a id="path" load="/welcome"></a><a id="id" load="route: home"></a>'));

            const err = await rejection(() => app.router.load({ route: 'welcome' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'welcome'. ${searchedSite} 'welcome' is a route path of the route with the route id 'home' in 'site-root', not a route id. Use a path (load="/welcome" in a template, '/welcome' in code). Or use the route id of that route in 'route' (load="route: home" in a template, { route: 'home' } in code).`,
            );

            // Each of the four spellings opens the page.
            const spellings: (() => unknown)[] = [
              () => app.router.load('/welcome'),
              () => app.router.load({ route: 'home' }),
              () => click(app, '#path'),
              () => click(app, '#id'),
            ];
            for (const navigate of spellings) {
              assert.strictEqual(await app.router.load('start'), true);
              await navigate();
              assert.strictEqual(app.page, 'welcome []');
              assert.strictEqual(app.tab.href, address('welcome'));
            }
          });

          it('a route path of a route of the parent: the path with ../ for each level between the component and that route', async function () {
            const app = await openArea('', '<a load="../welcome"></a>');

            const err = await rejection(() => app.area.contextRouter.load({ route: 'welcome' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'welcome'. Searched, nearest first: ${areaRoutes}, ${siteRoutes}. 'welcome' is a route path of the route with the route id 'home' in 'site-root', not a route id. Use a path (load="../welcome" in a template, '../welcome' in code). Or use the route id of that route in 'route' (load="route: home" in a template, { route: 'home' } in code).`,
            );

            const spellings: ((area: Asking) => unknown)[] = [
              area => area.contextRouter.load('../welcome'),
              area => area.contextRouter.load({ route: 'home' }),
              () => click(app, 'a'),
            ];
            for (const navigate of spellings) {
              assert.strictEqual(await app.router.load('area/detail'), true);
              await navigate(app.component<Asking>('area-layout'));
              assert.strictEqual(app.page, 'welcome []');
            }
          });

          it('a route path of a route of the parent whose route id a nearer route has as well: the path alone, because the route id names the nearer route', async function () {
            @route({ routes: [{ path: 'detail', component: DetailPage }, { id: 'home', path: 'own-home', component: Inner }] })
            @customElement({ name: 'area-layout', template: 'area <au-viewport></au-viewport>' })
            class Area extends Asking { }
            @route({ routes: [{ id: 'home', path: 'welcome', component: Welcome }, { path: 'area', component: Area }] })
            @customElement({ name: 'site-root', template: '<au-viewport></au-viewport>' })
            class Site { }
            const app = await open(Site, { at: 'area/detail' });
            const area = app.component<Asking>('area-layout');

            const err = await rejection(() => area.contextRouter.load({ route: 'welcome' }));
            assert.strictEqual(
              textOf(err),
              'AUR3405: No route has the route id \'welcome\'. Searched, nearest first: \'site-root/area-layout\' (route ids: \'detail\', \'home\'), \'site-root\' (route ids: \'home\', \'area\'). \'welcome\' is a route path of the route with the route id \'home\' in \'site-root\', not a route id. Use a path (load="../welcome" in a template, \'../welcome\' in code).',
            );

            // From the area, the route id names the route of the area, and the path leads to the route of the root.
            assert.strictEqual(await area.contextRouter.load({ route: 'home' }), true);
            assert.strictEqual(app.page, 'area inner');
            assert.strictEqual(await app.component<Asking>('area-layout').contextRouter.load('../welcome'), true);
            assert.strictEqual(app.page, 'welcome');
          });

          it('a route path of a route whose route id nobody wrote: the path alone', async function () {
            const app = await open(createSite('<a load="/begin"></a>'));

            const err = await rejection(() => app.router.load({ route: 'begin' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'begin'. ${searchedSite} 'begin' is a route path of a route in 'site-root', not a route id. Use a path (load="/begin" in a template, '/begin' in code).`,
            );

            assert.strictEqual(await app.router.load('/begin'), true);
            assert.strictEqual(app.page, 'start []');
            assert.strictEqual(await app.router.load('welcome'), true);
            await click(app, 'a');
            assert.strictEqual(app.page, 'start []');
            assert.strictEqual(app.tab.href, address('begin'));
          });

          it('a route path that takes values: the path with the values in params, and the route id with them', async function () {
            const app = await open(createSite(
              '<a id="path" load="path: /orders/:no; params.bind: { no: \'7\' }"></a><a id="id" load="route: order; params.bind: { no: \'8\' }"></a>',
            ));

            const err = await rejection(() => app.router.load({ route: 'orders/:no' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'orders/:no'. ${searchedSite} 'orders/:no' is a route path of the route with the route id 'order' in 'site-root', not a route id. Use a path with the values in 'params' (load="path: /orders/:no; params.bind: { no: ... }" in a template, { path: '/orders/:no', params: { no: ... } } in code). Or use the route id of that route in 'route' (load="route: order; params.bind: { no: ... }" in a template, { route: 'order', params: { no: ... } } in code).`,
            );

            // The spellings, with a value where the text has its dots.
            assert.strictEqual(await app.router.load({ path: '/orders/:no', params: { no: '5' } }), true);
            assert.strictEqual(app.page, 'order 5 []');
            assert.strictEqual(await app.router.load({ route: 'order', params: { no: '6' } }), true);
            assert.strictEqual(app.page, 'order 6 []');
            await click(app, '#path');
            assert.strictEqual(app.page, 'order 7 []');
            await click(app, '#id');
            assert.strictEqual(app.page, 'order 8 []');
            assert.strictEqual(app.tab.href, address('orders/8'));
          });

          it('a route path that takes values, in an instruction that has params: the spellings have those values', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load({ route: 'people/:id', params: { id: '7' } }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'people/:id'. ${searchedSite} 'people/:id' is a route path of a route in 'site-root', not a route id. Use a path with the values in 'params' (load="path: /people/:id; params.bind: { id: '7' }" in a template, { path: '/people/:id', params: { id: '7' } } in code).`,
            );

            assert.strictEqual(await app.router.load({ path: '/people/:id', params: { id: '7' } }), true);
            assert.strictEqual(app.page, 'people 7 []');
            assert.strictEqual(app.tab.href, address('people/7'));
          });

          it('a route path that takes no value, in an instruction that has params: the path and the route id, each with those params, which go into the query', async function () {
            const app = await open(createSite(
              '<a id="path" load="path: /apage; params.bind: { tab: \'x\' }"></a><a id="id" load="route: a; params.bind: { tab: \'x\' }"></a>',
            ));

            const err = await rejection(() => app.router.load({ route: 'apage', params: { tab: 'x' } }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'apage'. ${searchedSite} 'apage' is a route path of the route with the route id 'a' in 'site-root', not a route id. Use a path with its 'params' (load="path: /apage; params.bind: { tab: 'x' }" in a template, { path: '/apage', params: { tab: 'x' } } in code). Or use the route id of that route in 'route' (load="route: a; params.bind: { tab: 'x' }" in a template, { route: 'a', params: { tab: 'x' } } in code).`,
            );

            // Each of the four spellings opens the page with the value in the query.
            const spellings: (() => unknown)[] = [
              () => app.router.load({ path: '/apage', params: { tab: 'x' } }),
              () => app.router.load({ route: 'a', params: { tab: 'x' } }),
              () => click(app, '#path'),
              () => click(app, '#id'),
            ];
            for (const navigate of spellings) {
              assert.strictEqual(await app.router.load('start'), true);
              await navigate();
              assert.strictEqual(app.page, 'a []');
              assert.strictEqual(app.tab.href, address('apage?tab=x'));
            }

            // Without the params, the path opens the page without the query.
            assert.strictEqual(await app.router.load('start'), true);
            assert.strictEqual(await app.router.load('/apage'), true);
            assert.strictEqual(app.page, 'a []');
            assert.strictEqual(app.tab.href, address('apage'));
          });

          it('a route path of a route whose route id nobody wrote, in an instruction that has params: the path alone, with those params', async function () {
            const app = await open(createSite('<a load="path: /begin; params.bind: { tab: \'x\' }"></a>'));

            const err = await rejection(() => app.router.load({ route: 'begin', params: { tab: 'x' } }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'begin'. ${searchedSite} 'begin' is a route path of a route in 'site-root', not a route id. Use a path with its 'params' (load="path: /begin; params.bind: { tab: 'x' }" in a template, { path: '/begin', params: { tab: 'x' } } in code).`,
            );

            assert.strictEqual(await app.router.load({ path: '/begin', params: { tab: 'x' } }), true);
            assert.strictEqual(app.page, 'start []');
            assert.strictEqual(app.tab.href, address('begin?tab=x'));
            assert.strictEqual(await app.router.load('welcome'), true);
            await click(app, 'a');
            assert.strictEqual(app.page, 'start []');
            assert.strictEqual(app.tab.href, address('begin?tab=x'));
          });

          it('a route path of a route of the parent that takes no value, in an instruction that has params: the path with ../ and the route id, each with those params', async function () {
            const app = await openArea('', '<a id="path" load="path: ../welcome; params.bind: { tab: \'x\' }"></a><a id="id" load="route: home; params.bind: { tab: \'x\' }"></a>');

            const err = await rejection(() => app.area.contextRouter.load({ route: 'welcome', params: { tab: 'x' } }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'welcome'. Searched, nearest first: ${areaRoutes}, ${siteRoutes}. 'welcome' is a route path of the route with the route id 'home' in 'site-root', not a route id. Use a path with its 'params' (load="path: ../welcome; params.bind: { tab: 'x' }" in a template, { path: '../welcome', params: { tab: 'x' } } in code). Or use the route id of that route in 'route' (load="route: home; params.bind: { tab: 'x' }" in a template, { route: 'home', params: { tab: 'x' } } in code).`,
            );

            // From the area, each of the four spellings opens the page of the root with the value in the query.
            const spellings: ((area: Asking) => unknown)[] = [
              area => area.contextRouter.load({ path: '../welcome', params: { tab: 'x' } }),
              area => area.contextRouter.load({ route: 'home', params: { tab: 'x' } }),
              () => click(app, '#path'),
              () => click(app, '#id'),
            ];
            for (const navigate of spellings) {
              assert.strictEqual(await app.router.load('area/detail'), true);
              await navigate(app.component<Asking>('area-layout'));
              assert.strictEqual(app.page, 'welcome []');
              assert.strictEqual(app.tab.href, address('welcome?tab=x'));
            }
          });

          it('a route path whose parameters are all optional, in an instruction that has params: the path keeps a parameter that those params have a value for, as the route id does', async function () {
            @customElement({ name: 'board-page', template: 'board ${tab}' })
            class Board {
              public tab: string = '';
              public loading(params: Params): void { this.tab = params.tab ?? 'all'; }
            }

            @route({ routes: [{ id: 'board', path: 'boards/:tab?', component: Board }, { path: 'start', component: Start }] })
            @customElement({
              name: 'site-root',
              template: '<a id="path" load="path: /boards/:tab?; params.bind: { tab: \'open\' }"></a><a id="id" load="route: board; params.bind: { tab: \'open\' }"></a><au-viewport></au-viewport>',
            })
            class Boards { }

            const app = await open(Boards);
            const isRoutePath = 'AUR3405: No route has the route id \'boards/:tab?\'. Searched: \'site-root\' (route ids: \'board\', \'start\'). \'boards/:tab?\' is a route path of the route with the route id \'board\' in \'site-root\', not a route id.';

            // Without params, the path is written without the parameter: it has no value to take.
            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'boards/:tab?' }))),
              `${isRoutePath} Use a path (load="/boards" in a template, '/boards' in code). Or use the route id of that route in 'route' (load="route: board" in a template, { route: 'board' } in code).`,
            );
            // With a value for the parameter, the path is the route path as it is, so that the value goes where
            // the route id puts it.
            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'boards/:tab?', params: { tab: 'open' } }))),
              `${isRoutePath} Use a path with its 'params' (load="path: /boards/:tab?; params.bind: { tab: 'open' }" in a template, { path: '/boards/:tab?', params: { tab: 'open' } } in code). Or use the route id of that route in 'route' (load="route: board; params.bind: { tab: 'open' }" in a template, { route: 'board', params: { tab: 'open' } } in code).`,
            );
            const spellings: (() => unknown)[] = [
              () => app.router.load({ path: '/boards/:tab?', params: { tab: 'open' } }),
              () => app.router.load({ route: 'board', params: { tab: 'open' } }),
              () => click(app, '#path'),
              () => click(app, '#id'),
            ];
            for (const navigate of spellings) {
              assert.strictEqual(await app.router.load('start'), true);
              await navigate();
              assert.strictEqual(app.page, 'board open');
              assert.strictEqual(app.tab.href, address('boards/open'));
            }
            // Written without the parameter, the path would send that value into the query.
            assert.strictEqual(await app.router.load('start'), true);
            assert.strictEqual(await app.router.load({ path: '/boards', params: { tab: 'open' } }), true);
            assert.strictEqual(app.page, 'board all');
            assert.strictEqual(app.tab.href, address('boards?tab=open'));

            // With params that have no value for the parameter, the path is written without it, and both
            // spellings send the params into the query.
            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'boards/:tab?', params: { sort: 'asc' } }))),
              `${isRoutePath} Use a path with its 'params' (load="path: /boards; params.bind: { sort: 'asc' }" in a template, { path: '/boards', params: { sort: 'asc' } } in code). Or use the route id of that route in 'route' (load="route: board; params.bind: { sort: 'asc' }" in a template, { route: 'board', params: { sort: 'asc' } } in code).`,
            );
            for (const spelling of [{ path: '/boards', params: { sort: 'asc' } }, { route: 'board', params: { sort: 'asc' } }]) {
              assert.strictEqual(await app.router.load('start'), true);
              assert.strictEqual(await app.router.load(spelling), true);
              assert.strictEqual(app.page, 'board all');
              assert.strictEqual(app.tab.href, address('boards?sort=asc'));
            }

            // The route id with ./ before it is read, and gives the value to the parameter as the route id alone
            // does. The warning for that form has a place for the value.
            assert.strictEqual(await app.router.load('start'), true);
            assert.deepStrictEqual(app.log, []);
            assert.strictEqual(await app.router.load({ route: './board', params: { tab: 'open' } }), true);
            assert.strictEqual(app.page, 'board open');
            assert.strictEqual(app.tab.href, address('boards/open'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'board\' is written with a prefix, as \'./board\'. That form is deprecated. Use the route id alone (load="route: board; params.bind: { tab: ... }" in a template, { route: \'board\', params: { tab: ... } } in code).',
            ]);
          });

          it('the start of the first route path of a route without a route id of its own: a route id for the route, or the path with its values', async function () {
            const app = await open(createSite('<a load="path: /users/:id; params.bind: { id: \'7\' }"></a>'));

            const err = await rejection(() => app.router.load({ route: 'users' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'users'. ${searchedSite} 'users' is the start of the route path 'users/:id' of a route in 'site-root', and that route has no route id of its own. Give it one (id: 'users'). Or use a path with the values in 'params' (load="path: /users/:id; params.bind: { id: ... }" in a template, { path: '/users/:id', params: { id: ... } } in code).`,
            );

            assert.strictEqual(await app.router.load({ path: '/users/:id', params: { id: '5' } }), true);
            assert.strictEqual(app.page, 'user 5 []');
            await click(app, 'a');
            assert.strictEqual(app.page, 'user 7 []');
            assert.strictEqual(app.tab.href, address('users/7'));

            // With the route id written on the route, the instruction names that route.
            @route({ routes: [{ id: 'users', path: 'users/:id', component: User }] })
            @customElement({ name: 'site-root', template: '<au-viewport></au-viewport>' })
            class WithId { }
            const repaired = await open(WithId);
            assert.strictEqual(await repaired.router.load({ route: 'users', params: { id: '9' } }), true);
            assert.strictEqual(repaired.page, 'user 9');
          });

          it('a text with a slash: a path from the application root, where the lookup started there', async function () {
            const app = await open(createSite('<a load="/area/detail"></a>'));

            const err = await rejection(() => app.router.load({ route: 'area/detail' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'area/detail'. ${searchedSite} 'area/detail' looks like a path, and 'route' takes a route id or a component. Use a path (load="/area/detail" in a template, '/area/detail' in code).`,
            );

            assert.strictEqual(await app.router.load('/area/detail'), true);
            assert.strictEqual(app.page, 'area detail []');
            assert.strictEqual(await app.router.load('welcome'), true);
            await click(app, 'a');
            assert.strictEqual(app.page, 'area detail []');
          });

          it('a text with a slash, in an instruction that has params: a path with its params', async function () {
            const app = await open(createSite('<a load="path: /area/detail; params.bind: { tab: \'notes\' }"></a>'));

            const err = await rejection(() => app.router.load({ route: 'area/detail', params: { tab: 'notes' } }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'area/detail'. ${searchedSite} 'area/detail' looks like a path, and 'route' takes a route id or a component. Use a path with its 'params' (load="path: /area/detail; params.bind: { tab: 'notes' }" in a template, { path: '/area/detail', params: { tab: 'notes' } } in code).`,
            );

            assert.strictEqual(await app.router.load({ path: '/area/detail', params: { tab: 'notes' } }), true);
            assert.strictEqual(app.page, 'area detail []');
            assert.strictEqual(app.tab.href, address('area/detail?tab=notes'));
            assert.strictEqual(await app.router.load('welcome'), true);
            await click(app, 'a');
            assert.strictEqual(app.tab.href, address('area/detail?tab=notes'));
          });

          it('../ before a route id of the parent: the route opens, and a warning names the route id alone', async function () {
            const app = await openArea('', '<a id="path" load="../apage"></a><a id="id" load="route: a"></a>');

            assert.strictEqual(await app.area.contextRouter.load({ route: '../a' }), true);
            assert.strictEqual(app.page, 'a []');
            assert.strictEqual(app.tab.href, address('apage'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'a\' is written with a prefix, as \'../a\'. That form is deprecated. Use the route id alone (load="route: a" in a template, { route: \'a\' } in code); the lookup continues to the routes of the parents on its own, and finds \'a\' in \'site-root\'.',
            ]);

            // The route id alone opens the same page, in code and in a link, and so does the path to that route.
            const spellings: ((area: Asking) => unknown)[] = [
              area => area.contextRouter.load('../apage'),
              area => area.contextRouter.load({ route: 'a' }),
              () => click(app, '#path'),
              () => click(app, '#id'),
            ];
            for (const navigate of spellings) {
              assert.strictEqual(await app.router.load('area/detail'), true);
              await navigate(app.component<Asking>('area-layout'));
              assert.strictEqual(app.page, 'a []');
              assert.strictEqual(app.tab.href, address('apage'));
            }
          });

          it('../ before a route id of the parent, in an instruction that has params: the route opens with them, and the warning has a place for each value', async function () {
            const app = await openArea('', '<a id="id" load="route: item; params.bind: { id: \'7\' }"></a><a id="path" load="path: ../items/:id; params.bind: { id: \'7\' }"></a>');

            assert.strictEqual(await app.area.contextRouter.load({ route: '../item', params: { id: '7' } }), true);
            assert.strictEqual(app.page, 'item 7 []');
            assert.strictEqual(app.tab.href, address('items/7'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'item\' is written with a prefix, as \'../item\'. That form is deprecated. Use the route id alone (load="route: item; params.bind: { id: ... }" in a template, { route: \'item\', params: { id: ... } } in code); the lookup continues to the routes of the parents on its own, and finds \'item\' in \'site-root\'.',
            ]);

            // The route id alone with the value opens the item, in code and in a link, and so does the path to
            // that route with the value in params.
            const spellings: ((area: Asking) => unknown)[] = [
              area => area.contextRouter.load({ route: 'item', params: { id: '7' } }),
              area => area.contextRouter.load({ path: '../items/:id', params: { id: '7' } }),
              () => click(app, '#id'),
              () => click(app, '#path'),
            ];
            for (const navigate of spellings) {
              assert.strictEqual(await app.router.load('area/detail'), true);
              await navigate(app.component<Asking>('area-layout'));
              assert.strictEqual(app.page, 'item 7 []');
              assert.strictEqual(app.tab.href, address('items/7'));
            }

            // Without the params, the route id names a route that cannot be opened: its route path needs the value.
            assert.strictEqual(await app.router.load('area/detail'), true);
            const withoutParams = await rejection(() => app.component<Asking>('area-layout').contextRouter.load({ route: 'item' }));
            assertError(withoutParams, 'AUR3166', 'No value for the required parameter \'id\' is provided for the path: \'items/:id\'.');
            assert.strictEqual(app.page, 'area detail []');
          });

          it('../ before a route id of the parent whose route path takes values, in an instruction without params: the error for the value that is missing, as for the route id alone', async function () {
            const app = await openArea();

            // The route is found, and its route path cannot be written without the value. No warning is written.
            const err = await rejection(() => app.area.contextRouter.load({ route: '../item' }));
            assert.strictEqual(
              textOf(err),
              'AUR3166: Unable to eagerly generate path for the route \'item\'; reasons: No value for the required parameter \'id\' is provided for the path: \'items/:id\'.',
            );
            assertNothingHappened(app, 'area detail []', 'area/detail');
            assert.deepStrictEqual(app.log, []);

            // With a value, the path to that route and the route id alone each open the item.
            for (const spelling of [{ path: '../items/:id', params: { id: '5' } }, { route: 'item', params: { id: '5' } }]) {
              assert.strictEqual(await app.router.load('area/detail'), true);
              assert.strictEqual(await app.component<Asking>('area-layout').contextRouter.load(spelling), true);
              assert.strictEqual(app.page, 'item 5 []');
            }
          });

          it('../ before a route id of the parent, in an instruction whose params no parameter of the route takes: the route opens with them in the query, and the warning has a place for each of them', async function () {
            const app = await openArea('', '<a load="route: a; params.bind: { tab: \'notes\' }"></a><a id="path" load="path: ../apage; params.bind: { tab: \'notes\' }"></a>');

            assert.strictEqual(await app.area.contextRouter.load({ route: '../a', params: { tab: 'notes' } }), true);
            assert.strictEqual(app.page, 'a []');
            assert.strictEqual(app.tab.href, address('apage?tab=notes'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'a\' is written with a prefix, as \'../a\'. That form is deprecated. Use the route id alone (load="route: a; params.bind: { tab: ... }" in a template, { route: \'a\', params: { tab: ... } } in code); the lookup continues to the routes of the parents on its own, and finds \'a\' in \'site-root\'.',
            ]);

            // The route id with the params opens the page with the value in the query, from code and from a link.
            assert.strictEqual(await app.router.load('area/detail'), true);
            assert.strictEqual(await app.component<Asking>('area-layout').contextRouter.load({ route: 'a', params: { tab: 'notes' } }), true);
            assert.strictEqual(app.page, 'a []');
            assert.strictEqual(app.tab.href, address('apage?tab=notes'));
            assert.strictEqual(await app.router.load('area/detail'), true);
            await click(app, 'a');
            assert.strictEqual(app.page, 'a []');
            assert.strictEqual(app.tab.href, address('apage?tab=notes'));

            // The path with the params opens the same URL, from code and from a link.
            assert.strictEqual(await app.router.load('area/detail'), true);
            assert.strictEqual(await app.component<Asking>('area-layout').contextRouter.load({ path: '../apage', params: { tab: 'notes' } }), true);
            assert.strictEqual(app.page, 'a []');
            assert.strictEqual(app.tab.href, address('apage?tab=notes'));
            assert.strictEqual(await app.router.load('area/detail'), true);
            await click(app, '#path');
            assert.strictEqual(app.page, 'a []');
            assert.strictEqual(app.tab.href, address('apage?tab=notes'));

            // Without the params, the path opens the page without the query.
            assert.strictEqual(await app.router.load('area/detail'), true);
            assert.strictEqual(await app.component<Asking>('area-layout').contextRouter.load('../apage'), true);
            assert.strictEqual(app.tab.href, address('apage'));
          });

          it('a route path with a constraint: in code the path has its backslash as source writes it, and each spelling opens the page', async function () {
            @customElement({ name: 'invoice-page', template: 'invoice ${no}' })
            class Invoice {
              public no: string = '';
              public loading(params: Params): void { this.no = params.no!; }
            }

            @route({ routes: [{ path: 'list', component: Start }] })
            @customElement({ name: 'billing-layout', template: 'billing <a load="path: ../invoices/:no{{^\\d+$}}; params.bind: { no: \'7\' }"></a><au-viewport></au-viewport>' })
            class Billing extends Asking { }

            @route({ routes: [{ id: 'invoice', path: 'invoices/:no{{^\\d+$}}', component: Invoice }, { path: 'billing', component: Billing }] })
            @customElement({ name: 'billing-root', template: '<au-viewport></au-viewport>' })
            class BillingRoot { }

            const app = await open(BillingRoot, { at: 'billing/list' });
            assert.strictEqual(app.page, 'billing start');

            // The route id of that route with ../ before it is read, and opens the invoice: the warning for that
            // form names the route id alone, and no path.
            assert.strictEqual(await app.component<Asking>('billing-layout').contextRouter.load({ route: '../invoice', params: { no: '7' } }), true);
            assert.strictEqual(app.page, 'invoice 7');
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'invoice\' is written with a prefix, as \'../invoice\'. That form is deprecated. Use the route id alone (load="route: invoice; params.bind: { no: ... }" in a template, { route: \'invoice\', params: { no: ... } } in code); the lookup continues to the routes of the parents on its own, and finds \'invoice\' in \'billing-root\'.',
            ]);
            assert.strictEqual(await app.router.load('billing/list'), true);

            // The route path in the place of a route id is an error, and the error gives the path to that route.
            const err = await rejection(() => app.component<Asking>('billing-layout').contextRouter.load({ route: 'invoices/:no{{^\\d+$}}', params: { no: '7' } }));
            assert.strictEqual(
              textOf(err),
              'AUR3405: No route has the route id \'invoices/:no{{^\\d+$}}\'. Searched, nearest first: \'billing-root/billing-layout\' (route ids: \'list\'), \'billing-root\' (route ids: \'invoice\', \'billing\'). \'invoices/:no{{^\\d+$}}\' is a route path of the route with the route id \'invoice\' in \'billing-root\', not a route id. Use a path with the values in \'params\' (load="path: ../invoices/:no{{^\\d+$}}; params.bind: { no: \'7\' }" in a template, { path: \'../invoices/:no{{^\\\\d+$}}\', params: { no: \'7\' } } in code). Or use the route id of that route in \'route\' (load="route: invoice; params.bind: { no: \'7\' }" in a template, { route: \'invoice\', params: { no: \'7\' } } in code).',
            );

            // With one backslash in the source, the string would have another constraint, which the value does not
            // satisfy. This is that string: a backslash before a d means nothing in source.
            const withOneBackslash = await rejection(() => app.component<Asking>('billing-layout').contextRouter.load({ path: '../invoices/:no{{^d+$}}', params: { no: '7' } }));
            assertError(withOneBackslash, 'AUR3166', 'The value \'7\' for the parameter \'no\' of the path \'invoices/:no{{^d+$}}\' does not satisfy the pattern \'/^d+$/\'.');
            assert.strictEqual(app.page, 'billing start');
            // The object is typed here as the message prints it for code.
            assert.strictEqual(await app.component<Asking>('billing-layout').contextRouter.load({ path: '../invoices/:no{{^\\d+$}}', params: { no: '7' } }), true);
            assert.strictEqual(app.page, 'invoice 7');
            // The link of the layout is written as the message prints it for a template.
            assert.strictEqual(await app.router.load('billing/list'), true);
            await click(app, 'a');
            assert.strictEqual(app.page, 'invoice 7');
          });

          it('./ before a route id, at the application root: the route opens, and a warning names the route id alone', async function () {
            const app = await open(createSite());

            assert.strictEqual(await app.router.load({ route: './a' }), true);
            assert.strictEqual(app.page, 'a []');
            assert.strictEqual(app.tab.href, address('apage'));
            // The route is found where the call is made, so the warning says nothing about the parents.
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'a\' is written with a prefix, as \'./a\'. That form is deprecated. Use the route id alone (load="route: a" in a template, { route: \'a\' } in code).',
            ]);

            // The path to that route opens the same page.
            assert.strictEqual(await app.router.load('start'), true);
            assert.strictEqual(await app.router.load('/apage'), true);
            assert.strictEqual(app.page, 'a []');
          });

          it('../ before a text that is no route id there: the text as the path that it is', async function () {
            const app = await openArea('', '<a load="../welcome"></a>');

            const err = await rejection(() => app.area.contextRouter.load({ route: '../welcome' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id '../welcome'. Searched, nearest first: ${areaRoutes}, ${siteRoutes}. '../welcome' looks like a path, and 'route' takes a route id or a component. Use a path (load="../welcome" in a template, '../welcome' in code).`,
            );

            assert.strictEqual(await app.area.contextRouter.load('../welcome'), true);
            assert.strictEqual(app.page, 'welcome []');
            assert.strictEqual(await app.router.load('area/detail'), true);
            await click(app, 'a');
            assert.strictEqual(app.page, 'welcome []');
          });

          it('a component: the routes that were searched, and how a route elsewhere in the application is reached', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load({ route: Contact }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the component 'contact-page'. ${searchedSite} A route elsewhere in the application is reached by a path, or through the route above it ({ route: ..., children: [{ route: ... }] } in code).`,
            );
          });

          it('a text that is none of these: the routes that were searched, and how a route elsewhere in the application is reached', async function () {
            const app = await openArea();
            const elsewhere = 'A route elsewhere in the application is reached by a path, or through the route above it (load.bind="{ route: ..., children: [{ route: \'nowhere\' }] }" in a template, { route: ..., children: [{ route: \'nowhere\' }] } in code).';

            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'nowhere' }))),
              `AUR3405: No route has the route id 'nowhere'. ${searchedSite} ${elsewhere}`,
            );
            assert.strictEqual(
              textOf(await rejection(() => app.area.contextRouter.load({ route: 'nowhere' }))),
              `AUR3405: No route has the route id 'nowhere'. Searched, nearest first: ${areaRoutes}, ${siteRoutes}. ${elsewhere}`,
            );
            // A page without child routes is listed as that.
            const detail = app.component<object>('detail-page');
            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'nowhere' }, { context: detail }))),
              `AUR3405: No route has the route id 'nowhere'. Searched, nearest first: 'site-root/area-layout/detail-page' (no routes), ${areaRoutes}, ${siteRoutes}. ${elsewhere}`,
            );
          });
        });

        describe('AUR3405, for a later instruction of a call and for a child', function () {
          it('a later instruction that is a route path: the path without a prefix, for code, and the route id', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load(['start', { route: 'welcome' }]));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'welcome'. ${searchedSite} ${sharedRoutingContext} 'welcome' is a route path of the route with the route id 'home' in 'site-root', not a route id. Use a path in place of this instruction ('welcome' in code). Or use the route id of that route ({ route: 'home' } in code).`,
            );

            for (const second of ['welcome', { route: 'home' }]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load(['start', second]), true);
              assert.strictEqual(app.page, 'start [welcome]');
            }
          });

          it('a later instruction that is a route path, with params: the path as an object with those params, and the route id with them', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load(['start', { route: 'apage', params: { tab: 'x' } }]));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'apage'. ${searchedSite} ${sharedRoutingContext} 'apage' is a route path of the route with the route id 'a' in 'site-root', not a route id. Use a path in place of this instruction ({ path: 'apage', params: { tab: 'x' } } in code). Or use the route id of that route ({ route: 'a', params: { tab: 'x' } } in code).`,
            );

            // In the place of the instruction, each of the two opens the page, and the URL has the value in its query.
            for (const second of [{ path: 'apage', params: { tab: 'x' } }, { route: 'a', params: { tab: 'x' } }]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load(['start', second]), true);
              assert.strictEqual(app.page, 'start [a]');
              assert.strictEqual(app.tab.href, address('start?tab=x'));
            }
            // The path as a string has no place for the value.
            assert.strictEqual(await app.router.load('begin'), true);
            assert.strictEqual(await app.router.load(['start', 'apage']), true);
            assert.strictEqual(app.page, 'start [a]');
            assert.strictEqual(app.tab.href, address('start'));
          });

          it('the path for a later instruction has no prefix, so it can come after a route: with / at its start it could not', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load([{ route: 'a' }, { route: 'welcome' }]));
            assert.strictEqual(textOf(err).includes('Use a path in place of this instruction (\'welcome\' in code).'), true, textOf(err));

            assert.strictEqual(await app.router.load([{ route: 'a' }, 'welcome']), true);
            assert.strictEqual(app.page, 'a [welcome]');

            // The path from the application root, which the first instruction of a call is given, is an error there.
            const prefixed = await rejection(() => app.router.load([{ route: 'a' }, '/welcome']));
            assert.strictEqual(prefixed.message.startsWith('AUR3408:'), true, prefixed.message);
          });

          it('a later instruction that is a route path which takes values: the path and the route id, each with the values', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load(['start', { route: 'orders/:no' }]));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'orders/:no'. ${searchedSite} ${sharedRoutingContext} 'orders/:no' is a route path of the route with the route id 'order' in 'site-root', not a route id. Use a path with the values in 'params' in place of this instruction ({ path: 'orders/:no', params: { no: ... } } in code). Or use the route id of that route ({ route: 'order', params: { no: ... } } in code).`,
            );

            for (const second of [{ path: 'orders/:no', params: { no: '7' } }, { route: 'order', params: { no: '7' } }]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load(['start', second]), true);
              assert.strictEqual(app.page, 'start [order 7]');
            }
          });

          it('a later instruction that is the start of a route path: a route id for the route, or the path with its values', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load(['start', { route: 'users' }]));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'users'. ${searchedSite} ${sharedRoutingContext} 'users' is the start of the route path 'users/:id' of a route in 'site-root', and that route has no route id of its own. Give it one (id: 'users'). Or use a path with the values in 'params' in place of this instruction ({ path: 'users/:id', params: { id: ... } } in code).`,
            );

            assert.strictEqual(await app.router.load(['start', { path: 'users/:id', params: { id: '7' } }]), true);
            assert.strictEqual(app.page, 'start [user 7]');
          });

          it('a later instruction with ./ before a route id: the path to that route, or the route id alone', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load(['start', { route: './a' }]));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id './a'. ${searchedSite} ${sharedRoutingContext} './a' looks like a path, and 'route' takes a route id or a component. Use a path in place of this instruction ('apage' in code). Or use the route id alone ({ route: 'a' } in code).`,
            );

            for (const second of ['apage', { route: 'a' }]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load(['start', second]), true);
              assert.strictEqual(app.page, 'start [a]');
            }
          });

          it('a later instruction with ./ before a route id, and with params: the route id with those params first, then the path with the values', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load(['start', { route: './item', params: { id: '7' } }]));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id './item'. ${searchedSite} ${sharedRoutingContext} './item' looks like a path, and 'route' takes a route id or a component. Use the route id alone ({ route: 'item', params: { id: '7' } } in code). Or use a path with the values in 'params' in place of this instruction ({ path: 'items/:id', params: { id: '7' } } in code).`,
            );

            for (const second of [{ route: 'item', params: { id: '7' } }, { path: 'items/:id', params: { id: '7' } }]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load(['start', second]), true);
              assert.strictEqual(app.page, 'start [item 7]');
            }
          });

          it('a later instruction with ./ before a route id whose route path takes values, without params: the path first, and each spelling with a place for the values', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load(['start', { route: './item' }]));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id './item'. ${searchedSite} ${sharedRoutingContext} './item' looks like a path, and 'route' takes a route id or a component. Use a path with the values in 'params' in place of this instruction ({ path: 'items/:id', params: { id: ... } } in code). Or use the route id alone ({ route: 'item', params: { id: ... } } in code).`,
            );

            // The spellings, with a value where the text has its dots.
            for (const second of [{ path: 'items/:id', params: { id: '5' } }, { route: 'item', params: { id: '5' } }]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load(['start', second]), true);
              assert.strictEqual(app.page, 'start [item 5]');
            }
            // Without a value, the route id names a route that cannot be opened.
            assert.strictEqual(await app.router.load('begin'), true);
            const withoutParams = await rejection(() => app.router.load(['start', { route: 'item' }]));
            assertError(withoutParams, 'AUR3166', 'No value for the required parameter \'id\' is provided for the path: \'items/:id\'.');
            assert.strictEqual(app.page, 'start []');
          });

          it('a later instruction with ./ before a route id, and with params that no parameter of the route takes: the route id and the path, each with those params', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load(['start', { route: './a', params: { tab: 'x' } }]));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id './a'. ${searchedSite} ${sharedRoutingContext} './a' looks like a path, and 'route' takes a route id or a component. Use the route id alone ({ route: 'a', params: { tab: 'x' } } in code). Or use a path in place of this instruction ({ path: 'apage', params: { tab: 'x' } } in code).`,
            );

            for (const second of [{ route: 'a', params: { tab: 'x' } }, { path: 'apage', params: { tab: 'x' } }]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load(['start', second]), true);
              assert.strictEqual(app.page, 'start [a]');
              assert.strictEqual(app.tab.href, address('start?tab=x'));
            }
          });

          it('a later instruction that looks like a path: the text without its prefix, and with params as an object', async function () {
            const app = await open(createSite());

            assert.strictEqual(
              textOf(await rejection(() => app.router.load(['start', { route: '/welcome' }]))),
              `AUR3405: No route has the route id '/welcome'. ${searchedSite} ${sharedRoutingContext} '/welcome' looks like a path, and 'route' takes a route id or a component. Use a path in place of this instruction ('welcome' in code).`,
            );
            assert.strictEqual(
              textOf(await rejection(() => app.router.load(['start', { route: 'area/detail', params: { tab: 'notes' } }]))),
              `AUR3405: No route has the route id 'area/detail'. ${searchedSite} ${sharedRoutingContext} 'area/detail' looks like a path, and 'route' takes a route id or a component. Use a path in place of this instruction ({ path: 'area/detail', params: { tab: 'notes' } } in code).`,
            );

            assert.strictEqual(await app.router.load(['start', 'welcome']), true);
            assert.strictEqual(app.page, 'start [welcome]');
            assert.strictEqual(await app.router.load(['start', { path: 'area/detail', params: { tab: 'notes' } }]), true);
            assert.strictEqual(app.page, 'start [area detail]');
          });

          it('a child that is a route path: the path as an object, because a string below a route is a route id', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load({ route: 'area', children: [{ route: 'in' }] }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'in'. Searched: ${areaRoutes}. ${amongRoutesOfParent} 'in' is a route path of the route with the route id 'inner' in 'site-root/area-layout', not a route id. Use a path in place of this instruction ({ path: 'in' } in code). Or use the route id of that route ({ route: 'inner' } in code).`,
            );

            for (const child of [{ path: 'in' }, { route: 'inner' }]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load({ route: 'area', children: [child] }), true);
              assert.strictEqual(app.page, 'area inner []');
            }
            // The same text as a string is looked up as a route id again.
            const again = await rejection(() => app.router.load({ route: 'area', children: ['in'] }));
            assert.strictEqual(again.message.startsWith('AUR3405: No route has the route id \'in\'.'), true, again.message);
          });

          it('a child that is a route path, or has ./ before a route id, with params that no parameter of the route takes: the path and the route id, each with those params', async function () {
            const app = await open(createSite());

            const routePath = await rejection(() => app.router.load({ route: 'area', children: [{ route: 'in', params: { tab: 'x' } }] }));
            assert.strictEqual(
              textOf(routePath),
              `AUR3405: No route has the route id 'in'. Searched: ${areaRoutes}. ${amongRoutesOfParent} 'in' is a route path of the route with the route id 'inner' in 'site-root/area-layout', not a route id. Use a path in place of this instruction ({ path: 'in', params: { tab: 'x' } } in code). Or use the route id of that route ({ route: 'inner', params: { tab: 'x' } } in code).`,
            );
            const prefixed = await rejection(() => app.router.load({ route: 'area', children: [{ route: './inner', params: { tab: 'x' } }] }));
            assert.strictEqual(
              textOf(prefixed),
              `AUR3405: No route has the route id './inner'. Searched: ${areaRoutes}. ${amongRoutesOfParent} './inner' looks like a path, and 'route' takes a route id or a component. Use the route id alone ({ route: 'inner', params: { tab: 'x' } } in code). Or use a path in place of this instruction ({ path: 'in', params: { tab: 'x' } } in code).`,
            );

            // As the child, each of the two opens the page, and the URL has the value in its query.
            for (const child of [{ path: 'in', params: { tab: 'x' } }, { route: 'inner', params: { tab: 'x' } }]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load({ route: 'area', children: [child] }), true);
              assert.strictEqual(app.page, 'area inner []');
              assert.strictEqual(app.tab.href, address('area/in?tab=x'));
            }
            // Without the params, the path opens the page without the query.
            assert.strictEqual(await app.router.load('begin'), true);
            assert.strictEqual(await app.router.load({ route: 'area', children: [{ path: 'in' }] }), true);
            assert.strictEqual(app.tab.href, address('area/in'));
          });

          it('a child that looks like a path: the text without its prefix, as an object', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load({ route: 'area', children: [{ route: './detail/x' }] }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id './detail/x'. Searched: ${areaRoutes}. ${amongRoutesOfParent} './detail/x' looks like a path, and 'route' takes a route id or a component. Use a path in place of this instruction ({ path: 'detail/x' } in code).`,
            );
          });

          it('a child with ./ before a route id whose route path takes values: the route id with the params of the instruction, or with a place for the values', async function () {
            const app = await open(createApp({ section: true }).Root);
            const searchedUsers = searched(routesOf('app-root/users-page', [...usersIds, 'section']));

            const withParams = await rejection(() => app.router.load({ route: 'users', children: [{ route: './section', params: { section: 'staff' } }] }));
            assert.strictEqual(
              textOf(withParams),
              `AUR3405: No route has the route id './section'. ${searchedUsers} ${amongRoutesOfParent} './section' looks like a path, and 'route' takes a route id or a component. Use the route id alone ({ route: 'section', params: { section: 'staff' } } in code). Or use a path with the values in 'params' in place of this instruction ({ path: ':section', params: { section: 'staff' } } in code).`,
            );
            const withoutParams = await rejection(() => app.router.load({ route: 'users', children: [{ route: './section' }] }));
            assert.strictEqual(
              textOf(withoutParams),
              `AUR3405: No route has the route id './section'. ${searchedUsers} ${amongRoutesOfParent} './section' looks like a path, and 'route' takes a route id or a component. Use a path with the values in 'params' in place of this instruction ({ path: ':section', params: { section: ... } } in code). Or use the route id alone ({ route: 'section', params: { section: ... } } in code).`,
            );

            for (const child of [{ route: 'section', params: { section: 'staff' } }, { path: ':section', params: { section: 'staff' } }]) {
              assert.strictEqual(await app.router.load('about-us'), true);
              assert.strictEqual(await app.router.load({ route: 'users', children: [child] }), true);
              assert.strictEqual(app.page, 'users section staff');
            }
            // Without a value, the route id names a route that cannot be opened.
            assert.strictEqual(await app.router.load('about-us'), true);
            const withoutValue = await rejection(() => app.router.load({ route: 'users', children: [{ route: 'section' }] }));
            assertError(withoutValue, 'AUR3166', 'No value for the required parameter \'section\' is provided for the path: \':section\'.');
            assert.strictEqual(app.page, 'about');
          });
        });

        // An instruction can name the viewport that its route goes to. What the error says to write in its place
        // names that viewport as well: every spelling is an object then, with the viewport as its last key, and a
        // template binds that object to the attribute. Written without the viewport, a spelling would open the page
        // in the first viewport that is free.
        describe('AUR3405, for an instruction that names a viewport', function () {
          it('a route path of a route whose route id is written: the path and the route id, each as an object with the viewport, which opens the page there', async function () {
            const app = await open(createSite(
              '<a id="path" load.bind="{ path: \'/welcome\', viewport: \'side\' }"></a><a id="id" load.bind="{ route: \'home\', viewport: \'side\' }"></a>',
            ));

            const err = await rejection(() => app.router.load({ route: 'welcome', viewport: 'side' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'welcome'. ${searchedSite} 'welcome' is a route path of the route with the route id 'home' in 'site-root', not a route id. Use a path (load.bind="{ path: '/welcome', viewport: 'side' }" in a template, { path: '/welcome', viewport: 'side' } in code). Or use the route id of that route in 'route' (load.bind="{ route: 'home', viewport: 'side' }" in a template, { route: 'home', viewport: 'side' } in code).`,
            );

            // Each of the four spellings opens the page in the side viewport, and the first viewport stays free.
            const spellings: (() => unknown)[] = [
              () => app.router.load({ path: '/welcome', viewport: 'side' }),
              () => app.router.load({ route: 'home', viewport: 'side' }),
              () => click(app, '#path'),
              () => click(app, '#id'),
            ];
            for (const navigate of spellings) {
              assert.strictEqual(await app.router.load('start'), true);
              assert.strictEqual(app.page, 'start []');
              await navigate();
              assert.strictEqual(app.page, '[welcome]');
            }

            // Without the viewport, the same path opens the page in the first viewport.
            assert.strictEqual(await app.router.load('start'), true);
            assert.strictEqual(await app.router.load('/welcome'), true);
            assert.strictEqual(app.page, 'welcome []');
          });

          it('a route path that takes no value, in an instruction that has params: the path and the route id, each as an object with those params before the viewport', async function () {
            const app = await open(createSite(
              '<a id="path" load.bind="{ path: \'/apage\', params: { tab: \'x\' }, viewport: \'side\' }"></a><a id="id" load.bind="{ route: \'a\', params: { tab: \'x\' }, viewport: \'side\' }"></a>',
            ));

            const err = await rejection(() => app.router.load({ route: 'apage', params: { tab: 'x' }, viewport: 'side' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'apage'. ${searchedSite} 'apage' is a route path of the route with the route id 'a' in 'site-root', not a route id. Use a path with its 'params' (load.bind="{ path: '/apage', params: { tab: 'x' }, viewport: 'side' }" in a template, { path: '/apage', params: { tab: 'x' }, viewport: 'side' } in code). Or use the route id of that route in 'route' (load.bind="{ route: 'a', params: { tab: 'x' }, viewport: 'side' }" in a template, { route: 'a', params: { tab: 'x' }, viewport: 'side' } in code).`,
            );

            // Each of the four spellings opens the page in the side viewport, and the URL has the value in its query.
            const spellings: (() => unknown)[] = [
              () => app.router.load({ path: '/apage', params: { tab: 'x' }, viewport: 'side' }),
              () => app.router.load({ route: 'a', params: { tab: 'x' }, viewport: 'side' }),
              () => click(app, '#path'),
              () => click(app, '#id'),
            ];
            for (const navigate of spellings) {
              assert.strictEqual(await app.router.load('start'), true);
              assert.strictEqual(app.page, 'start []');
              await navigate();
              assert.strictEqual(app.page, '[a]');
              assert.strictEqual(app.tab.href, address('?tab=x'));
            }
          });

          it('a route path that takes values: the values come before the viewport', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load({ route: 'orders/:no', viewport: 'side' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'orders/:no'. ${searchedSite} 'orders/:no' is a route path of the route with the route id 'order' in 'site-root', not a route id. Use a path with the values in 'params' (load.bind="{ path: '/orders/:no', params: { no: ... }, viewport: 'side' }" in a template, { path: '/orders/:no', params: { no: ... }, viewport: 'side' } in code). Or use the route id of that route in 'route' (load.bind="{ route: 'order', params: { no: ... }, viewport: 'side' }" in a template, { route: 'order', params: { no: ... }, viewport: 'side' } in code).`,
            );

            // The spellings, with a value where the text has its dots.
            assert.strictEqual(await app.router.load({ path: '/orders/:no', params: { no: '5' }, viewport: 'side' }), true);
            assert.strictEqual(app.page, '[order 5]');
            assert.strictEqual(await app.router.load({ route: 'order', params: { no: '6' }, viewport: 'side' }), true);
            assert.strictEqual(app.page, '[order 6]');

            // The values that the instruction has are in the spelling as they were given.
            const withValues = await rejection(() => app.router.load({ route: 'people/:id', params: { id: '7' }, viewport: 'side' }));
            assert.strictEqual(
              textOf(withValues),
              `AUR3405: No route has the route id 'people/:id'. ${searchedSite} 'people/:id' is a route path of a route in 'site-root', not a route id. Use a path with the values in 'params' (load.bind="{ path: '/people/:id', params: { id: '7' }, viewport: 'side' }" in a template, { path: '/people/:id', params: { id: '7' }, viewport: 'side' } in code).`,
            );
            assert.strictEqual(await app.router.load({ path: '/people/:id', params: { id: '7' }, viewport: 'side' }), true);
            assert.strictEqual(app.page, '[people 7]');
          });

          it('a route path that takes values, without a viewport and with one: the options of the attribute, or an object that is bound to it', async function () {
            @route({ routes: [{ id: 'user', path: 'users/:id', component: User }, { path: 'start', component: Start }] })
            @customElement({ name: 'site-root', template: '<au-viewport></au-viewport> [<au-viewport name="side" default.bind="null"></au-viewport>]' })
            class Users { }
            const app = await open(Users);
            const isRoutePath = 'AUR3405: No route has the route id \'users/:id\'. Searched: \'site-root\' (route ids: \'user\', \'start\'). \'users/:id\' is a route path of the route with the route id \'user\' in \'site-root\', not a route id.';

            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'users/:id' }))),
              `${isRoutePath} Use a path with the values in 'params' (load="path: /users/:id; params.bind: { id: ... }" in a template, { path: '/users/:id', params: { id: ... } } in code). Or use the route id of that route in 'route' (load="route: user; params.bind: { id: ... }" in a template, { route: 'user', params: { id: ... } } in code).`,
            );
            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'users/:id', viewport: 'side' }))),
              `${isRoutePath} Use a path with the values in 'params' (load.bind="{ path: '/users/:id', params: { id: ... }, viewport: 'side' }" in a template, { path: '/users/:id', params: { id: ... }, viewport: 'side' } in code). Or use the route id of that route in 'route' (load.bind="{ route: 'user', params: { id: ... }, viewport: 'side' }" in a template, { route: 'user', params: { id: ... }, viewport: 'side' } in code).`,
            );

            // With a value where the text has its dots: the first two open the page in the first viewport, and
            // the other two in the side viewport.
            for (const [instruction, page] of [
              [{ path: '/users/:id', params: { id: '7' } }, 'user 7 []'],
              [{ route: 'user', params: { id: '7' } }, 'user 7 []'],
              [{ path: '/users/:id', params: { id: '7' }, viewport: 'side' }, '[user 7]'],
              [{ route: 'user', params: { id: '7' }, viewport: 'side' }, '[user 7]'],
            ] as [NavigationInstruction, string][]) {
              assert.strictEqual(await app.router.load('start'), true);
              assert.strictEqual(await app.router.load(instruction), true);
              assert.strictEqual(app.page, page);
            }
          });

          it('the start of a route path: the route id to give the route is a configuration and has no viewport, and the path with its values has it', async function () {
            const app = await open(createSite());

            const err = await rejection(() => app.router.load({ route: 'users', viewport: 'side' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'users'. ${searchedSite} 'users' is the start of the route path 'users/:id' of a route in 'site-root', and that route has no route id of its own. Give it one (id: 'users'). Or use a path with the values in 'params' (load.bind="{ path: '/users/:id', params: { id: ... }, viewport: 'side' }" in a template, { path: '/users/:id', params: { id: ... }, viewport: 'side' } in code).`,
            );

            assert.strictEqual(await app.router.load({ path: '/users/:id', params: { id: '5' }, viewport: 'side' }), true);
            assert.strictEqual(app.page, '[user 5]');
          });

          it('../ before a route id of the parent: the route opens in the viewport, and the warning names the route id alone as an object with the viewport', async function () {
            const app = await openArea();
            // A URL has no room for the side viewport, which the router says for each navigation that fills it.
            const deprecated = () => app.log.filter(line => line.startsWith('AUR3418:'));

            assert.strictEqual(await app.area.contextRouter.load({ route: '../a', viewport: 'side' }), true);
            assert.strictEqual(app.page, '[a]');
            assert.deepStrictEqual(deprecated(), [
              'AUR3418: The route id \'a\' is written with a prefix, as \'../a\'. That form is deprecated. Use the route id alone (load.bind="{ route: \'a\', viewport: \'side\' }" in a template, { route: \'a\', viewport: \'side\' } in code); the lookup continues to the routes of the parents on its own, and finds \'a\' in \'site-root\'.',
            ]);

            // From the area, the path to that route and the route id alone each open the page in the side
            // viewport of the root.
            for (const spelling of [{ path: '../apage', viewport: 'side' }, { route: 'a', viewport: 'side' }]) {
              assert.strictEqual(await app.router.load('area/detail'), true);
              assert.strictEqual(app.page, 'area detail []');
              assert.strictEqual(await app.component<Asking>('area-layout').contextRouter.load(spelling), true);
              assert.strictEqual(app.page, '[a]');
            }

            // With values, the object has a place for each of them before the viewport.
            assert.strictEqual(await app.router.load('area/detail'), true);
            assert.strictEqual(await app.component<Asking>('area-layout').contextRouter.load({ route: '../item', params: { id: '7' }, viewport: 'side' }), true);
            assert.strictEqual(app.page, '[item 7]');
            assert.strictEqual(
              deprecated()[1],
              'AUR3418: The route id \'item\' is written with a prefix, as \'../item\'. That form is deprecated. Use the route id alone (load.bind="{ route: \'item\', params: { id: ... }, viewport: \'side\' }" in a template, { route: \'item\', params: { id: ... }, viewport: \'side\' } in code); the lookup continues to the routes of the parents on its own, and finds \'item\' in \'site-root\'.',
            );
            assert.strictEqual(deprecated().length, 2);
            for (const spelling of [{ route: 'item', params: { id: '7' }, viewport: 'side' }, { path: '../items/:id', params: { id: '7' }, viewport: 'side' }]) {
              assert.strictEqual(await app.router.load('area/detail'), true);
              assert.strictEqual(await app.component<Asking>('area-layout').contextRouter.load(spelling), true);
              assert.strictEqual(app.page, '[item 7]');
            }
          });

          it('../ before a route id of the parent whose route path takes values, without params: the error for the value that is missing; with the value, the route id alone and the path each open the page in the viewport', async function () {
            const app = await openArea(
              '',
              '<a id="id" load.bind="{ route: \'item\', params: { id: \'7\' }, viewport: \'side\' }"></a><a id="path" load.bind="{ path: \'../items/:id\', params: { id: \'7\' }, viewport: \'side\' }"></a>',
            );

            // The route is found, and its route path cannot be written without the value, as for the route id
            // alone. No warning about the prefix is written.
            const err = await rejection(() => app.area.contextRouter.load({ route: '../item', viewport: 'side' }));
            assert.strictEqual(
              textOf(err),
              'AUR3166: Unable to eagerly generate path for the route \'item\'; reasons: No value for the required parameter \'id\' is provided for the path: \'items/:id\'.',
            );
            assertNothingHappened(app, 'area detail []', 'area/detail');
            assert.deepStrictEqual(app.log.filter(line => line.startsWith('AUR3418:')), []);

            // The links of the area have the two objects with a value: each opens the item in the side viewport.
            for (const link of ['#id', '#path']) {
              assert.strictEqual(await app.router.load('area/detail'), true);
              assert.strictEqual(app.page, 'area detail []');
              await click(app, link);
              assert.strictEqual(app.page, '[item 7]');
            }

            // Without the value, the object with the route id names a route that cannot be opened.
            assert.strictEqual(await app.router.load('area/detail'), true);
            const withoutValue = await rejection(() => app.component<Asking>('area-layout').contextRouter.load({ route: 'item', viewport: 'side' }));
            assertError(withoutValue, 'AUR3166', 'No value for the required parameter \'id\' is provided for the path: \'items/:id\'.');
            assert.strictEqual(app.page, 'area detail []');
          });

          it('a text that looks like a path: the path as an object with the viewport, after the params where the instruction has them', async function () {
            const app = await open(createSite());

            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'area/detail', viewport: 'side' }))),
              `AUR3405: No route has the route id 'area/detail'. ${searchedSite} 'area/detail' looks like a path, and 'route' takes a route id or a component. Use a path (load.bind="{ path: '/area/detail', viewport: 'side' }" in a template, { path: '/area/detail', viewport: 'side' } in code).`,
            );
            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'area/detail', params: { tab: 'notes' }, viewport: 'side' }))),
              `AUR3405: No route has the route id 'area/detail'. ${searchedSite} 'area/detail' looks like a path, and 'route' takes a route id or a component. Use a path with its 'params' (load.bind="{ path: '/area/detail', params: { tab: 'notes' }, viewport: 'side' }" in a template, { path: '/area/detail', params: { tab: 'notes' }, viewport: 'side' } in code).`,
            );

            assert.strictEqual(await app.router.load({ path: '/area/detail', viewport: 'side' }), true);
            assert.strictEqual(app.page, '[area detail]');
            assert.strictEqual(await app.router.load('start'), true);
            assert.strictEqual(await app.router.load({ path: '/area/detail', params: { tab: 'notes' }, viewport: 'side' }), true);
            assert.strictEqual(app.page, '[area detail]');
          });

          // What the error says of each instruction, after the routes that were searched and the sentence about the
          // routing context of a call.
          const later: [what: string, instruction: NavigationInstruction, id: string, says: string][] = [
            [
              'a route path',
              { route: 'welcome', viewport: 'side' },
              'welcome',
              '\'welcome\' is a route path of the route with the route id \'home\' in \'site-root\', not a route id. Use a path in place of this instruction ({ path: \'welcome\', viewport: \'side\' } in code). Or use the route id of that route ({ route: \'home\', viewport: \'side\' } in code).',
            ],
            [
              'a route path that takes values',
              { route: 'orders/:no', viewport: 'side' },
              'orders/:no',
              '\'orders/:no\' is a route path of the route with the route id \'order\' in \'site-root\', not a route id. Use a path with the values in \'params\' in place of this instruction ({ path: \'orders/:no\', params: { no: ... }, viewport: \'side\' } in code). Or use the route id of that route ({ route: \'order\', params: { no: ... }, viewport: \'side\' } in code).',
            ],
            [
              'the start of a route path',
              { route: 'users', viewport: 'side' },
              'users',
              '\'users\' is the start of the route path \'users/:id\' of a route in \'site-root\', and that route has no route id of its own. Give it one (id: \'users\'). Or use a path with the values in \'params\' in place of this instruction ({ path: \'users/:id\', params: { id: ... }, viewport: \'side\' } in code).',
            ],
            [
              './ before a route id',
              { route: './a', viewport: 'side' },
              './a',
              '\'./a\' looks like a path, and \'route\' takes a route id or a component. Use a path in place of this instruction ({ path: \'apage\', viewport: \'side\' } in code). Or use the route id alone ({ route: \'a\', viewport: \'side\' } in code).',
            ],
            [
              './ before a route id, with params',
              { route: './item', params: { id: '7' }, viewport: 'side' },
              './item',
              '\'./item\' looks like a path, and \'route\' takes a route id or a component. Use the route id alone ({ route: \'item\', params: { id: \'7\' }, viewport: \'side\' } in code). Or use a path with the values in \'params\' in place of this instruction ({ path: \'items/:id\', params: { id: \'7\' }, viewport: \'side\' } in code).',
            ],
            [
              './ before a route id whose route path takes values, without params',
              { route: './item', viewport: 'side' },
              './item',
              '\'./item\' looks like a path, and \'route\' takes a route id or a component. Use a path with the values in \'params\' in place of this instruction ({ path: \'items/:id\', params: { id: ... }, viewport: \'side\' } in code). Or use the route id alone ({ route: \'item\', params: { id: ... }, viewport: \'side\' } in code).',
            ],
            [
              'a text that looks like a path',
              { route: '/welcome', viewport: 'side' },
              '/welcome',
              '\'/welcome\' looks like a path, and \'route\' takes a route id or a component. Use a path in place of this instruction ({ path: \'welcome\', viewport: \'side\' } in code).',
            ],
            [
              'a text that looks like a path, with params',
              { route: 'area/detail', params: { tab: 'notes' }, viewport: 'side' },
              'area/detail',
              '\'area/detail\' looks like a path, and \'route\' takes a route id or a component. Use a path in place of this instruction ({ path: \'area/detail\', params: { tab: \'notes\' }, viewport: \'side\' } in code).',
            ],
            [
              'a route path, with params that no parameter of the route takes',
              { route: 'welcome', params: { tab: 'x' }, viewport: 'side' },
              'welcome',
              '\'welcome\' is a route path of the route with the route id \'home\' in \'site-root\', not a route id. Use a path in place of this instruction ({ path: \'welcome\', params: { tab: \'x\' }, viewport: \'side\' } in code). Or use the route id of that route ({ route: \'home\', params: { tab: \'x\' }, viewport: \'side\' } in code).',
            ],
            [
              './ before a route id, with params that no parameter of the route takes',
              { route: './a', params: { tab: 'x' }, viewport: 'side' },
              './a',
              '\'./a\' looks like a path, and \'route\' takes a route id or a component. Use the route id alone ({ route: \'a\', params: { tab: \'x\' }, viewport: \'side\' } in code). Or use a path in place of this instruction ({ path: \'apage\', params: { tab: \'x\' }, viewport: \'side\' } in code).',
            ],
          ];
          for (const [what, instruction, id, says] of later) {
            it(`a later instruction of a call: each spelling for code is an object with the viewport - ${what}`, async function () {
              const app = await open(createSite());

              const err = await rejection(() => app.router.load(['start', instruction]));

              assert.strictEqual(textOf(err), `AUR3405: No route has the route id '${id}'. ${searchedSite} ${sharedRoutingContext} ${says}`);
            });
          }

          it('a later instruction of a call: each spelling, written in its place, opens the page in the viewport', async function () {
            const app = await open(createSite());

            for (const [second, page] of [
              [{ path: 'welcome', viewport: 'side' }, 'start [welcome]'],
              [{ route: 'home', viewport: 'side' }, 'start [welcome]'],
              [{ path: 'orders/:no', params: { no: '7' }, viewport: 'side' }, 'start [order 7]'],
              [{ route: 'order', params: { no: '7' }, viewport: 'side' }, 'start [order 7]'],
              [{ path: 'apage', viewport: 'side' }, 'start [a]'],
              [{ route: 'item', params: { id: '7' }, viewport: 'side' }, 'start [item 7]'],
              [{ path: 'items/:id', params: { id: '7' }, viewport: 'side' }, 'start [item 7]'],
            ] as [NavigationInstruction, string][]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load(['start', second]), true);
              assert.strictEqual(app.page, page);
            }
          });

          it('a later instruction of a call, in a root with three viewports: each spelling opens the page in the viewport that it names, and without the viewport the page goes to another one', async function () {
            // This root has one more viewport between the first one and the side viewport. The second instruction
            // of a call goes there unless it names a viewport, so the side viewport is reached by its name alone.
            @route({
              routes: [
                { id: 'home', path: 'welcome', component: Welcome },
                { path: ['start', 'begin'], component: Start },
                { id: 'order', path: 'orders/:no', component: Order },
              ],
            })
            @customElement({
              name: 'site-root',
              template: '<au-viewport></au-viewport> [<au-viewport name="middle" default.bind="null"></au-viewport>] [<au-viewport name="side" default.bind="null"></au-viewport>]',
            })
            class Wide { }

            const app = await open(Wide);

            const err = await rejection(() => app.router.load(['start', { route: 'welcome', viewport: 'side' }]));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'welcome'. Searched: 'site-root' (route ids: 'home', 'start', 'order'). ${sharedRoutingContext} 'welcome' is a route path of the route with the route id 'home' in 'site-root', not a route id. Use a path in place of this instruction ({ path: 'welcome', viewport: 'side' } in code). Or use the route id of that route ({ route: 'home', viewport: 'side' } in code).`,
            );

            // In the place of the instruction, each spelling opens the page in the side viewport, and the middle
            // one stays free. The same spelling without its viewport opens the page in the middle viewport.
            for (const [second, page] of [
              [{ path: 'welcome', viewport: 'side' }, 'start [] [welcome]'],
              ['welcome', 'start [welcome] []'],
              [{ route: 'home', viewport: 'side' }, 'start [] [welcome]'],
              [{ route: 'home' }, 'start [welcome] []'],
              [{ path: 'orders/:no', params: { no: '7' }, viewport: 'side' }, 'start [] [order 7]'],
              [{ path: 'orders/:no', params: { no: '7' } }, 'start [order 7] []'],
              [{ route: 'order', params: { no: '7' }, viewport: 'side' }, 'start [] [order 7]'],
              [{ route: 'order', params: { no: '7' } }, 'start [order 7] []'],
            ] as [NavigationInstruction, string][]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(app.page, 'start [] []');
              assert.strictEqual(await app.router.load(['start', second]), true);
              assert.strictEqual(app.page, page);
            }
          });

          it('a later instruction of a call, with params that no parameter of its route takes: each spelling, written in its place, opens the page in the viewport, and the URL has the value in its query', async function () {
            const app = await open(createSite());

            for (const [second, page] of [
              [{ path: 'welcome', params: { tab: 'x' }, viewport: 'side' }, 'start [welcome]'],
              [{ route: 'home', params: { tab: 'x' }, viewport: 'side' }, 'start [welcome]'],
              [{ route: 'a', params: { tab: 'x' }, viewport: 'side' }, 'start [a]'],
              [{ path: 'apage', params: { tab: 'x' }, viewport: 'side' }, 'start [a]'],
            ] as [NavigationInstruction, string][]) {
              assert.strictEqual(await app.router.load('begin'), true);
              assert.strictEqual(await app.router.load(['start', second]), true);
              assert.strictEqual(app.page, page);
              assert.strictEqual(app.tab.href, address('start?tab=x'));
            }
          });

          it('a second route path of the start page: the path as an object with the viewport, for the first instruction of a call and for a later one', async function () {
            const app = await open(createApp({ rootSide: true }).Root);
            assert.strictEqual(app.page, 'home []');

            const first = await rejection(() => app.router.load({ route: 'home', viewport: 'side' }));
            assert.strictEqual(
              textOf(first),
              `AUR3405: No route has the route id 'home'. ${searched(atRoot)} 'home' is a route path of a route in 'app-root', not a route id. Use a path (load.bind="{ path: '/home', viewport: 'side' }" in a template, { path: '/home', viewport: 'side' } in code).`,
            );
            const second = await rejection(() => app.router.load([{ route: 'about' }, { route: 'home', viewport: 'side' }]));
            assert.strictEqual(
              textOf(second),
              `AUR3405: No route has the route id 'home'. ${searched(atRoot)} ${sharedContext} 'home' is a route path of a route in 'app-root', not a route id. Use a path in place of this instruction ({ path: 'home', viewport: 'side' } in code).`,
            );
            // Without a viewport, a later instruction gets the path as a string.
            const plain = await rejection(() => app.router.load([{ route: 'about' }, { route: 'home' }]));
            assert.strictEqual(
              textOf(plain),
              `AUR3405: No route has the route id 'home'. ${searched(atRoot)} ${sharedContext} 'home' is a route path of a route in 'app-root', not a route id. Use a path in place of this instruction ('home' in code).`,
            );

            // The page opens in the side viewport. The first viewport is free then, and shows the start page, as it
            // does whenever nothing else is asked for it.
            assert.strictEqual(await app.router.load('about-us'), true);
            assert.strictEqual(app.page, 'about []');
            assert.strictEqual(await app.router.load({ path: '/home', viewport: 'side' }), true);
            assert.strictEqual(app.page, 'home [home]');
            assert.strictEqual(await app.router.load([{ route: 'about' }, { path: 'home', viewport: 'side' }]), true);
            assert.strictEqual(app.page, 'about [home]');
          });

          it('a child: each spelling for code is an object with the viewport, and opens the page in that viewport of its parent', async function () {
            const app = await open(createApp({ side: true }).Root);

            const err = await rejection(() => app.router.load({ route: 'users', children: [{ route: 'admins', viewport: 'side' }] }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'admins'. ${searched(atUsers)} ${childrenOnly} 'admins' is a route path of the route with the route id 'managers' in 'app-root/users-page', not a route id. Use a path in place of this instruction ({ path: 'admins', viewport: 'side' } in code). Or use the route id of that route ({ route: 'managers', viewport: 'side' } in code).`,
            );

            for (const child of [{ path: 'admins', viewport: 'side' }, { route: 'managers', viewport: 'side' }]) {
              assert.strictEqual(await app.router.load('about-us'), true);
              assert.strictEqual(await app.router.load({ route: 'users', children: [child] }), true);
              assert.strictEqual(app.page, 'users [admins]');
            }
            // Without the viewport, the page opens in the first viewport of the users page.
            assert.strictEqual(await app.router.load('about-us'), true);
            assert.strictEqual(await app.router.load({ route: 'users', children: [{ path: 'admins' }] }), true);
            assert.strictEqual(app.page, 'users admins []');

            const pathLike = await rejection(() => app.router.load({ route: 'users', children: [{ route: './admins/x', viewport: 'side' }] }));
            assert.strictEqual(
              textOf(pathLike),
              `AUR3405: No route has the route id './admins/x'. ${searched(atUsers)} ${childrenOnly} './admins/x' looks like a path, and 'route' takes a route id or a component. Use a path in place of this instruction ({ path: 'admins/x', viewport: 'side' } in code).`,
            );
          });

          it('a child with ./ before a route id, and with params: the route id and the path, each with the values before the viewport', async function () {
            const app = await open(createApp({ section: true, side: true }).Root);

            const err = await rejection(() => app.router.load({ route: 'users', children: [{ route: './section', params: { section: 'staff' }, viewport: 'side' }] }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id './section'. ${searched(routesOf('app-root/users-page', [...usersIds, 'section']))} ${childrenOnly} './section' looks like a path, and 'route' takes a route id or a component. Use the route id alone ({ route: 'section', params: { section: 'staff' }, viewport: 'side' } in code). Or use a path with the values in 'params' in place of this instruction ({ path: ':section', params: { section: 'staff' }, viewport: 'side' } in code).`,
            );

            for (const child of [{ route: 'section', params: { section: 'staff' }, viewport: 'side' }, { path: ':section', params: { section: 'staff' }, viewport: 'side' }]) {
              assert.strictEqual(await app.router.load('about-us'), true);
              assert.strictEqual(await app.router.load({ route: 'users', children: [child] }), true);
              assert.strictEqual(app.page, 'users [section staff]');
            }
          });

          it('a child that is a route path, with params that no parameter of the route takes: the path and the route id, each with those params before the viewport', async function () {
            const app = await open(createApp({ side: true }).Root);

            const err = await rejection(() => app.router.load({ route: 'users', children: [{ route: 'admins', params: { tab: 'x' }, viewport: 'side' }] }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'admins'. ${searched(atUsers)} ${childrenOnly} 'admins' is a route path of the route with the route id 'managers' in 'app-root/users-page', not a route id. Use a path in place of this instruction ({ path: 'admins', params: { tab: 'x' }, viewport: 'side' } in code). Or use the route id of that route ({ route: 'managers', params: { tab: 'x' }, viewport: 'side' } in code).`,
            );

            // As the child, each of the two opens the page in the side viewport of the users page, and the URL has
            // the value in its query.
            for (const child of [{ path: 'admins', params: { tab: 'x' }, viewport: 'side' }, { route: 'managers', params: { tab: 'x' }, viewport: 'side' }]) {
              assert.strictEqual(await app.router.load('about-us'), true);
              assert.strictEqual(await app.router.load({ route: 'users', children: [child] }), true);
              assert.strictEqual(app.page, 'users [admins]');
              assert.strictEqual(app.tab.href, address('users?tab=x'));
            }
          });

          it('a viewport without text is none: the spellings are those of an instruction without a viewport', async function () {
            const app = await open(createSite());

            for (const viewport of ['', null]) {
              const err = await rejection(() => app.router.load({ route: 'welcome', viewport }));
              assert.strictEqual(
                textOf(err),
                `AUR3405: No route has the route id 'welcome'. ${searchedSite} 'welcome' is a route path of the route with the route id 'home' in 'site-root', not a route id. Use a path (load="/welcome" in a template, '/welcome' in code). Or use the route id of that route in 'route' (load="route: home" in a template, { route: 'home' } in code).`,
              );
            }
          });
        });

        // A text in 'route' can have a prefix that selects a routing context, a run of ./ and ../, before one name.
        // Where a route has that name as its route id as the prefix leads to it, the error gives the path to that
        // route and the route id alone. The name can be two other things, and the error says which: the start of the
        // route path of a route that has no route id of its own, or the route id of a route that the prefix leads
        // above.
        describe('AUR3405, for a prefix before a name that is no route id where the prefix leads', function () {
          @customElement({ name: 'bar-page', template: 'bar ${id}' })
          class Bar {
            public id: string = '';
            public loading(params: Params): void { this.id = params.id!; }
          }

          @customElement({ name: 'log-page', template: 'log ${day}' })
          class Log {
            public day: string = '';
            public loading(params: Params): void { this.day = params.day!; }
          }

          @customElement({ name: 'tabs-page', template: 'tabs ${tab}' })
          class Tabs {
            public tab: string = '';
            public loading(params: Params): void { this.tab = params.tab ?? 'all'; }
          }

          @customElement({ name: 'list-page', template: 'list' })
          class List { }

          @customElement({ name: 'own-page', template: 'own' })
          class Own { }

          @customElement({ name: 'entry-page', template: 'entry ${no}' })
          class Entry {
            public no: string = '';
            public loading(params: Params): void { this.no = params.no!; }
          }

          interface IShellOptions {
            /** Markup of the root component. */
            links?: string;
            /** Markup of the shell. */
            shellLinks?: string;
            /** Markup of the desk page. */
            deskLinks?: string;
            /** Whether the desk page has a route with the route id bar. */
            deskHasBar?: boolean;
          }

          // An application in which three routes have a parameter in their route path and no route id of their own,
          // so that the route id of each is its whole route path:
          //
          //     app            shell | logs/:day
          //       shell        desk | list | bar/:id | tabs/:tab?      (a viewport without a name, and one named side)
          //         desk-page  own (route id mine) | entries/:no (route id entry)
          function createShell({ links = '', shellLinks = '', deskLinks = '', deskHasBar = false }: IShellOptions = {}) {
            @route({
              routes: [
                { id: 'mine', path: 'own', component: Own },
                { id: 'entry', path: 'entries/:no', component: Entry },
                ...(deskHasBar ? [{ id: 'bar', path: 'own-bar', component: Own }] : []),
              ],
            })
            @customElement({ name: 'desk-page', template: `desk ${deskLinks}(<au-viewport></au-viewport>)` })
            class Desk extends Asking { }

            @route({
              routes: [
                { path: 'desk', component: Desk },
                { path: 'list', component: List },
                { path: 'bar/:id', component: Bar },
                { path: 'tabs/:tab?', component: Tabs },
              ],
            })
            @customElement({ name: 'shell', template: `shell ${shellLinks}[<au-viewport></au-viewport>] [<au-viewport name="side" default.bind="null"></au-viewport>]` })
            class Shell extends Asking { }

            @route({ routes: [{ path: 'shell', component: Shell }, { path: 'logs/:day', component: Log }] })
            @customElement({ name: 'app', template: `${links}<au-viewport></au-viewport>` })
            class Root { }

            return Root;
          }

          const deskRoutes = '\'app/shell/desk-page\' (route ids: \'mine\', \'entry\')';
          const shellRoutes = '\'app/shell\' (route ids: \'desk\', \'list\', \'bar/:id\', \'tabs/:tab?\')';
          const appRoutes = '\'app\' (route ids: \'shell\', \'logs/:day\')';
          const searchedFromDesk = `Searched, nearest first: ${deskRoutes}, ${shellRoutes}, ${appRoutes}.`;
          const looksLikeAPath = (text: string) => `'${text}' looks like a path, and 'route' takes a route id or a component.`;
          const isStartOfBar = '\'bar\' is the start of the route path \'bar/:id\' of a route in \'app/shell\'.';

          /** Opens the application at its desk page, two levels below the root. */
          async function openDesk(options: IShellOptions = {}) {
            const app = await open(createShell(options), { at: 'shell/desk' });
            assert.strictEqual(app.page, 'shell [desk ()] []');
            return Object.assign(app, {
              /** The desk page that is shown now. */
              desk: () => app.component<Asking>('desk-page'),
              /** Shows the desk page again. */
              async backToDesk(): Promise<void> {
                assert.strictEqual(await app.router.load('shell/desk'), true);
                assert.strictEqual(app.page, 'shell [desk ()] []');
              },
            });
          }

          it('../ before the start of a route path of the parent: the path to that route path, with the params of the instruction as its values', async function () {
            const app = await openDesk({ deskLinks: '<a load="path: ../bar/:id; params.bind: { id: \'1\' }"></a>' });

            const err = await rejection(() => app.desk().contextRouter.load({ route: '../bar', params: { id: '1' } }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id '../bar'. ${searchedFromDesk} ${looksLikeAPath('../bar')} ${isStartOfBar} Use a path with the values in 'params' (load="path: ../bar/:id; params.bind: { id: '1' }" in a template, { path: '../bar/:id', params: { id: '1' } } in code).`,
            );

            // From the desk page, the object and the link each open the page of that route with the value.
            assert.strictEqual(await app.desk().contextRouter.load({ path: '../bar/:id', params: { id: '1' } }), true);
            assert.strictEqual(app.page, 'shell [bar 1] []');
            assert.strictEqual(app.tab.href, address('shell/bar/1'));
            await app.backToDesk();
            await click(app, 'a');
            assert.strictEqual(app.page, 'shell [bar 1] []');
            assert.strictEqual(app.tab.href, address('shell/bar/1'));

            // The name alone is no path to that route: its route path has the parameter as a segment.
            await app.backToDesk();
            const nameAsPath = await rejection(() => app.desk().contextRouter.load({ path: '../bar', params: { id: '1' } }));
            assertError(nameAsPath, 'AUR3401', 'Neither the route \'bar\' matched any configured route at \'app/shell\'');
          });

          it('../ before the start of a route path of the parent, in an instruction without params: the path with a place for each value', async function () {
            const app = await openDesk({ deskLinks: '<a load="path: ../bar/:id; params.bind: { id: \'5\' }"></a>' });

            const err = await rejection(() => app.desk().contextRouter.load({ route: '../bar' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id '../bar'. ${searchedFromDesk} ${looksLikeAPath('../bar')} ${isStartOfBar} Use a path with the values in 'params' (load="path: ../bar/:id; params.bind: { id: ... }" in a template, { path: '../bar/:id', params: { id: ... } } in code).`,
            );

            // The object and the link, each with a value where the text has its dots.
            assert.strictEqual(await app.desk().contextRouter.load({ path: '../bar/:id', params: { id: '5' } }), true);
            assert.strictEqual(app.page, 'shell [bar 5] []');
            await app.backToDesk();
            await click(app, 'a');
            assert.strictEqual(app.page, 'shell [bar 5] []');
            assert.strictEqual(app.tab.href, address('shell/bar/5'));
          });

          it('../ before the start of a route path of the parent, in an instruction that names a viewport: the path as an object with the values before the viewport', async function () {
            const app = await openDesk({ deskLinks: '<a load.bind="{ path: \'../bar/:id\', params: { id: \'1\' }, viewport: \'side\' }"></a>' });

            const err = await rejection(() => app.desk().contextRouter.load({ route: '../bar', params: { id: '1' }, viewport: 'side' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id '../bar'. ${searchedFromDesk} ${looksLikeAPath('../bar')} ${isStartOfBar} Use a path with the values in 'params' (load.bind="{ path: '../bar/:id', params: { id: '1' }, viewport: 'side' }" in a template, { path: '../bar/:id', params: { id: '1' }, viewport: 'side' } in code).`,
            );

            // From the desk page, the object and the link each open the page in the side viewport of the shell.
            assert.strictEqual(await app.desk().contextRouter.load({ path: '../bar/:id', params: { id: '1' }, viewport: 'side' }), true);
            assert.strictEqual(app.page, 'shell [] [bar 1]');
            await app.backToDesk();
            await click(app, 'a');
            assert.strictEqual(app.page, 'shell [] [bar 1]');

            // Without the viewport, the same path opens the page in the first viewport.
            await app.backToDesk();
            assert.strictEqual(await app.desk().contextRouter.load({ path: '../bar/:id', params: { id: '1' } }), true);
            assert.strictEqual(app.page, 'shell [bar 1] []');
          });

          it('a prefix before the start of a route path, in a call at the application root: the path from the root', async function () {
            const app = await open(createShell({ links: '<a load="path: /logs/:day; params.bind: { day: \'7\' }"></a>' }));

            // At the root, every prefix that selects a routing context leads to the root.
            for (const text of ['./logs', '../logs', '../../logs']) {
              const err = await rejection(() => app.router.load({ route: text, params: { day: '7' } }));
              assert.strictEqual(
                textOf(err),
                `AUR3405: No route has the route id '${text}'. Searched: ${appRoutes}. ${looksLikeAPath(text)} 'logs' is the start of the route path 'logs/:day' of a route in 'app'. Use a path with the values in 'params' (load="path: /logs/:day; params.bind: { day: '7' }" in a template, { path: '/logs/:day', params: { day: '7' } } in code).`,
              );
            }

            assert.strictEqual(await app.router.load({ path: '/logs/:day', params: { day: '7' } }), true);
            assert.strictEqual(app.page, 'log 7');
            assert.strictEqual(app.tab.href, address('logs/7'));
            assert.strictEqual(await app.router.load('shell/list'), true);
            await click(app, 'a');
            assert.strictEqual(app.page, 'log 7');
            assert.strictEqual(app.tab.href, address('logs/7'));
          });

          it('a prefix before the start of a route path of a route above the routing context that the prefix selects: one more ../ for each level up to that route', async function () {
            const app = await openDesk({
              deskLinks: '<a id="logs" load="path: ../../logs/:day; params.bind: { day: \'7\' }"></a><a id="bar" load="path: ./../bar/:id; params.bind: { id: \'1\' }"></a>',
            });

            // ../ selects the shell, and the route is a route of the root, one level above the shell.
            const aboveTheShell = await rejection(() => app.desk().contextRouter.load({ route: '../logs', params: { day: '7' } }));
            assert.strictEqual(
              textOf(aboveTheShell),
              `AUR3405: No route has the route id '../logs'. ${searchedFromDesk} ${looksLikeAPath('../logs')} 'logs' is the start of the route path 'logs/:day' of a route in 'app'. Use a path with the values in 'params' (load="path: ../../logs/:day; params.bind: { day: '7' }" in a template, { path: '../../logs/:day', params: { day: '7' } } in code).`,
            );
            assert.strictEqual(await app.desk().contextRouter.load({ path: '../../logs/:day', params: { day: '7' } }), true);
            assert.strictEqual(app.page, 'log 7');
            await app.backToDesk();
            await click(app, '#logs');
            assert.strictEqual(app.page, 'log 7');
            assert.strictEqual(app.tab.href, address('logs/7'));

            // ./ selects the desk page itself, and the route is a route of the shell, one level above it.
            await app.backToDesk();
            const aboveTheDesk = await rejection(() => app.desk().contextRouter.load({ route: './bar', params: { id: '1' } }));
            assert.strictEqual(
              textOf(aboveTheDesk),
              `AUR3405: No route has the route id './bar'. ${searchedFromDesk} ${looksLikeAPath('./bar')} ${isStartOfBar} Use a path with the values in 'params' (load="path: ./../bar/:id; params.bind: { id: '1' }" in a template, { path: './../bar/:id', params: { id: '1' } } in code).`,
            );
            assert.strictEqual(await app.desk().contextRouter.load({ path: './../bar/:id', params: { id: '1' } }), true);
            assert.strictEqual(app.page, 'shell [bar 1] []');
            await app.backToDesk();
            await click(app, '#bar');
            assert.strictEqual(app.page, 'shell [bar 1] []');
            assert.strictEqual(app.tab.href, address('shell/bar/1'));
          });

          it('a prefix in which ./ comes after another part of it: the path has the prefix as it was written where a path follows that, and else as many ../ as it has', async function () {
            const app = await openDesk({
              deskLinks: '<a id="written" load="path: .././bar/:id; params.bind: { id: \'1\' }"></a><a id="plain" load="path: ../bar/:id; params.bind: { id: \'1\' }"></a>',
            });

            // A path follows ../ in one run at its start, after at most one ./, so it follows this prefix as it is.
            const followed = await rejection(() => app.desk().contextRouter.load({ route: '.././bar', params: { id: '1' } }));
            assert.strictEqual(
              textOf(followed),
              `AUR3405: No route has the route id '.././bar'. ${searchedFromDesk} ${looksLikeAPath('.././bar')} ${isStartOfBar} Use a path with the values in 'params' (load="path: .././bar/:id; params.bind: { id: '1' }" in a template, { path: '.././bar/:id', params: { id: '1' } } in code).`,
            );
            assert.strictEqual(await app.desk().contextRouter.load({ path: '.././bar/:id', params: { id: '1' } }), true);
            assert.strictEqual(app.page, 'shell [bar 1] []');
            await app.backToDesk();
            await click(app, '#written');
            assert.strictEqual(app.page, 'shell [bar 1] []');

            // This prefix selects the desk page, and the route is one level up. With one more ../ after it, a path
            // would have that ../ after the second ./, where it is an error.
            await app.backToDesk();
            const notFollowed = await rejection(() => app.desk().contextRouter.load({ route: '././bar', params: { id: '1' } }));
            assert.strictEqual(
              textOf(notFollowed),
              `AUR3405: No route has the route id '././bar'. ${searchedFromDesk} ${looksLikeAPath('././bar')} ${isStartOfBar} Use a path with the values in 'params' (load="path: ../bar/:id; params.bind: { id: '1' }" in a template, { path: '../bar/:id', params: { id: '1' } } in code).`,
            );
            assert.strictEqual(await app.desk().contextRouter.load({ path: '../bar/:id', params: { id: '1' } }), true);
            assert.strictEqual(app.page, 'shell [bar 1] []');
            await app.backToDesk();
            await click(app, '#plain');
            assert.strictEqual(app.page, 'shell [bar 1] []');
            await app.backToDesk();
            const withTheRun = await rejection(() => app.desk().contextRouter.load({ path: '././../bar/:id', params: { id: '1' } }));
            assertError(withTheRun, 'AUR3408', 'The path \'./../bar/:id\', which starts at \'app/shell/desk-page\', goes above its own start');
          });

          it('./ before the start of a route path, from the layout that has the route: the path with the prefix as it was written', async function () {
            const app = await openDesk({ shellLinks: '<a load="path: ./bar/:id; params.bind: { id: \'1\' }"></a>' });
            const shell = () => app.component<Asking>('shell');

            const err = await rejection(() => shell().contextRouter.load({ route: './bar', params: { id: '1' } }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id './bar'. Searched, nearest first: ${shellRoutes}, ${appRoutes}. ${looksLikeAPath('./bar')} ${isStartOfBar} Use a path with the values in 'params' (load="path: ./bar/:id; params.bind: { id: '1' }" in a template, { path: './bar/:id', params: { id: '1' } } in code).`,
            );

            assert.strictEqual(await shell().contextRouter.load({ path: './bar/:id', params: { id: '1' } }), true);
            assert.strictEqual(app.page, 'shell [bar 1] []');
            await app.backToDesk();
            await click(app, 'a');
            assert.strictEqual(app.page, 'shell [bar 1] []');
            assert.strictEqual(app.tab.href, address('shell/bar/1'));
          });

          it('a child with a prefix before the start of a route path: the route path as a path with the values, whatever the prefix', async function () {
            const app = await open(createShell());

            // A child is looked up among the routes of its parent route, and a path in its place has no prefix.
            for (const text of ['./bar', '../bar']) {
              const err = await rejection(() => app.router.load({ route: 'shell', children: [{ route: text, params: { id: '1' } }] }));
              assert.strictEqual(
                textOf(err),
                `AUR3405: No route has the route id '${text}'. Searched: ${shellRoutes}. ${amongRoutesOfParent} ${looksLikeAPath(text)} ${isStartOfBar} Use a path with the values in 'params' in place of this instruction ({ path: 'bar/:id', params: { id: '1' } } in code).`,
              );
            }
            // Without params, the object has a place for the value.
            const withoutParams = await rejection(() => app.router.load({ route: 'shell', children: [{ route: './bar' }] }));
            assert.strictEqual(
              textOf(withoutParams),
              `AUR3405: No route has the route id './bar'. Searched: ${shellRoutes}. ${amongRoutesOfParent} ${looksLikeAPath('./bar')} ${isStartOfBar} Use a path with the values in 'params' in place of this instruction ({ path: 'bar/:id', params: { id: ... } } in code).`,
            );

            assert.strictEqual(await app.router.load({ route: 'shell', children: [{ path: 'bar/:id', params: { id: '1' } }] }), true);
            assert.strictEqual(app.page, 'shell [bar 1] []');
            assert.strictEqual(app.tab.href, address('shell/bar/1'));
          });

          it('a later instruction with a prefix before the start of a route path: the route path as a path with the values, whatever the prefix', async function () {
            const app = await openDesk();
            const shell = () => app.component<Asking>('shell');

            // The list is a route of the shell, so both instructions are looked up among the routes of the shell.
            for (const text of ['./bar', '../bar']) {
              const err = await rejection(() => shell().contextRouter.load(['list', { route: text, params: { id: '1' } }]));
              assert.strictEqual(
                textOf(err),
                `AUR3405: No route has the route id '${text}'. Searched: ${shellRoutes}. ${sharedRoutingContext} ${looksLikeAPath(text)} ${isStartOfBar} Use a path with the values in 'params' in place of this instruction ({ path: 'bar/:id', params: { id: '1' } } in code).`,
              );
            }
            // With a viewport, the object has it after the values.
            const withViewport = await rejection(() => shell().contextRouter.load(['list', { route: './bar', params: { id: '1' }, viewport: 'side' }]));
            assert.strictEqual(
              textOf(withViewport),
              `AUR3405: No route has the route id './bar'. Searched: ${shellRoutes}. ${sharedRoutingContext} ${looksLikeAPath('./bar')} ${isStartOfBar} Use a path with the values in 'params' in place of this instruction ({ path: 'bar/:id', params: { id: '1' }, viewport: 'side' } in code).`,
            );

            for (const second of [{ path: 'bar/:id', params: { id: '1' } }, { path: 'bar/:id', params: { id: '1' }, viewport: 'side' }]) {
              await app.backToDesk();
              assert.strictEqual(await shell().contextRouter.load(['list', second]), true);
              assert.strictEqual(app.page, 'shell [list] [bar 1]');
            }
          });

          it('a prefix before the start of a route path whose only parameter is optional: the path without the parameter, and with it where the params have a value for it', async function () {
            const app = await openDesk({
              deskLinks: '<a id="plain" load="../tabs"></a><a id="value" load="path: ../tabs/:tab?; params.bind: { tab: \'open\' }"></a><a id="query" load="path: ../tabs; params.bind: { sort: \'asc\' }"></a>',
            });
            const isStartOfTabs = `AUR3405: No route has the route id '../tabs'. ${searchedFromDesk} ${looksLikeAPath('../tabs')} 'tabs' is the start of the route path 'tabs/:tab?' of a route in 'app/shell'.`;

            // Without params, the path is written without the parameter: it has no value to take.
            assert.strictEqual(
              textOf(await rejection(() => app.desk().contextRouter.load({ route: '../tabs' }))),
              `${isStartOfTabs} Use a path (load="../tabs" in a template, '../tabs' in code).`,
            );
            // With a value for the parameter, the path is the route path as it is, so that the parameter takes it.
            assert.strictEqual(
              textOf(await rejection(() => app.desk().contextRouter.load({ route: '../tabs', params: { tab: 'open' } }))),
              `${isStartOfTabs} Use a path with its 'params' (load="path: ../tabs/:tab?; params.bind: { tab: 'open' }" in a template, { path: '../tabs/:tab?', params: { tab: 'open' } } in code).`,
            );
            // With params that have no value for the parameter, the path is written without it.
            assert.strictEqual(
              textOf(await rejection(() => app.desk().contextRouter.load({ route: '../tabs', params: { sort: 'asc' } }))),
              `${isStartOfTabs} Use a path with its 'params' (load="path: ../tabs; params.bind: { sort: 'asc' }" in a template, { path: '../tabs', params: { sort: 'asc' } } in code).`,
            );

            // From the desk page, each spelling opens the page: without a value, with the value as the parameter,
            // and with the other value in the query.
            const spellings: [navigate: () => unknown, page: string, path: string][] = [
              [() => app.desk().contextRouter.load('../tabs'), 'shell [tabs all] []', 'shell/tabs'],
              [() => click(app, '#plain'), 'shell [tabs all] []', 'shell/tabs'],
              [() => app.desk().contextRouter.load({ path: '../tabs/:tab?', params: { tab: 'open' } }), 'shell [tabs open] []', 'shell/tabs/open'],
              [() => click(app, '#value'), 'shell [tabs open] []', 'shell/tabs/open'],
              [() => app.desk().contextRouter.load({ path: '../tabs', params: { sort: 'asc' } }), 'shell [tabs all] []', 'shell/tabs?sort=asc'],
              [() => click(app, '#query'), 'shell [tabs all] []', 'shell/tabs?sort=asc'],
            ];
            for (const [navigate, page, path] of spellings) {
              await app.backToDesk();
              await navigate();
              assert.strictEqual(app.page, page);
              assert.strictEqual(app.tab.href, address(path));
            }

            // Written without the parameter, the path would send the value for it into the query.
            await app.backToDesk();
            assert.strictEqual(await app.desk().contextRouter.load({ path: '../tabs', params: { tab: 'open' } }), true);
            assert.strictEqual(app.page, 'shell [tabs all] []');
            assert.strictEqual(app.tab.href, address('shell/tabs?tab=open'));
          });

          it('a prefix that leads above the routing context whose route has the route id: the route id alone', async function () {
            const app = await openDesk({ deskLinks: '<a load="route: mine"></a>' });

            // The desk page has the route itself. Each of these prefixes starts the lookup above the desk page.
            for (const text of ['../mine', '../../mine', '../../../mine']) {
              const err = await rejection(() => app.desk().contextRouter.load({ route: text }));
              assert.strictEqual(
                textOf(err),
                `AUR3405: No route has the route id '${text}'. ${searchedFromDesk} ${looksLikeAPath(text)} The route with the route id 'mine' is in 'app/shell/desk-page', and the prefix leads above it. Use the route id alone (load="route: mine" in a template, { route: 'mine' } in code).`,
              );
            }

            // From the desk page, the route id alone opens the route, in code and in a link.
            assert.strictEqual(await app.desk().contextRouter.load({ route: 'mine' }), true);
            assert.strictEqual(app.page, 'shell [desk (own)] []');
            assert.strictEqual(app.tab.href, address('shell/desk/own'));
            await app.backToDesk();
            await click(app, 'a');
            assert.strictEqual(app.page, 'shell [desk (own)] []');
            assert.strictEqual(app.tab.href, address('shell/desk/own'));

            // The text itself is no path to that route: one level up, no route path is that name.
            await app.backToDesk();
            const textAsPath = await rejection(() => app.desk().contextRouter.load('../mine'));
            assertError(textAsPath, 'AUR3401', 'Neither the route \'mine\' matched any configured route at \'app/shell\'');
          });

          it('a prefix that leads above the routing context whose route has the route id: the route id alone has the params and the viewport of the instruction, or a place for each value that its route path needs', async function () {
            const app = await openDesk({
              deskLinks: '<a id="query" load="route: mine; params.bind: { tab: \'x\' }"></a><a id="value" load="route: entry; params.bind: { no: \'4\' }"></a><a id="side" load.bind="{ route: \'list\', viewport: \'side\' }"></a>',
            });
            const isAboveTheDesk = (text: string, id: string) =>
              `AUR3405: No route has the route id '${text}'. ${searchedFromDesk} ${looksLikeAPath(text)} The route with the route id '${id}' is in 'app/shell/desk-page', and the prefix leads above it.`;

            // Params that no parameter of the route path takes: they go into the query.
            assert.strictEqual(
              textOf(await rejection(() => app.desk().contextRouter.load({ route: '../mine', params: { tab: 'x' } }))),
              `${isAboveTheDesk('../mine', 'mine')} Use the route id alone (load="route: mine; params.bind: { tab: 'x' }" in a template, { route: 'mine', params: { tab: 'x' } } in code).`,
            );
            assert.strictEqual(await app.desk().contextRouter.load({ route: 'mine', params: { tab: 'x' } }), true);
            assert.strictEqual(app.page, 'shell [desk (own)] []');
            assert.strictEqual(app.tab.href, address('shell/desk/own?tab=x'));
            await app.backToDesk();
            await click(app, '#query');
            assert.strictEqual(app.tab.href, address('shell/desk/own?tab=x'));

            // A route path that takes a value: the params of the instruction, or a place for the value.
            await app.backToDesk();
            assert.strictEqual(
              textOf(await rejection(() => app.desk().contextRouter.load({ route: '../entry', params: { no: '4' } }))),
              `${isAboveTheDesk('../entry', 'entry')} Use the route id alone (load="route: entry; params.bind: { no: '4' }" in a template, { route: 'entry', params: { no: '4' } } in code).`,
            );
            assert.strictEqual(
              textOf(await rejection(() => app.desk().contextRouter.load({ route: '../entry' }))),
              `${isAboveTheDesk('../entry', 'entry')} Use the route id alone (load="route: entry; params.bind: { no: ... }" in a template, { route: 'entry', params: { no: ... } } in code).`,
            );
            assert.strictEqual(await app.desk().contextRouter.load({ route: 'entry', params: { no: '4' } }), true);
            assert.strictEqual(app.page, 'shell [desk (entry 4)] []');
            await app.backToDesk();
            await click(app, '#value');
            assert.strictEqual(app.page, 'shell [desk (entry 4)] []');
            assert.strictEqual(app.tab.href, address('shell/desk/entries/4'));

            // A viewport: the route id as an object with it. The list is a route of the shell, and ../../ leads
            // from the desk page to the root, above the shell.
            await app.backToDesk();
            assert.strictEqual(
              textOf(await rejection(() => app.desk().contextRouter.load({ route: '../../list', viewport: 'side' }))),
              `AUR3405: No route has the route id '../../list'. ${searchedFromDesk} ${looksLikeAPath('../../list')} The route with the route id 'list' is in 'app/shell', and the prefix leads above it. Use the route id alone (load.bind="{ route: 'list', viewport: 'side' }" in a template, { route: 'list', viewport: 'side' } in code).`,
            );
            assert.strictEqual(await app.desk().contextRouter.load({ route: 'list', viewport: 'side' }), true);
            assert.strictEqual(app.page, 'shell [] [list]');
            await app.backToDesk();
            await click(app, '#side');
            assert.strictEqual(app.page, 'shell [] [list]');
          });

          it('a prefix before a name that is both: the route id that the prefix leads above is what the error names', async function () {
            const app = await openDesk({ deskHasBar: true, deskLinks: '<a load="route: bar; params.bind: { id: \'1\' }"></a>' });

            // The shell has the route path bar/:id, and the desk page has a route with the route id bar.
            const err = await rejection(() => app.desk().contextRouter.load({ route: '../bar', params: { id: '1' } }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id '../bar'. Searched, nearest first: 'app/shell/desk-page' (route ids: 'mine', 'entry', 'bar'), ${shellRoutes}, ${appRoutes}. ${looksLikeAPath('../bar')} The route with the route id 'bar' is in 'app/shell/desk-page', and the prefix leads above it. Use the route id alone (load="route: bar; params.bind: { id: '1' }" in a template, { route: 'bar', params: { id: '1' } } in code).`,
            );

            // From the desk page, the route id alone opens that route, in code and in a link: no parameter of its
            // route path takes the value, so the value goes into the query.
            assert.strictEqual(await app.desk().contextRouter.load({ route: 'bar', params: { id: '1' } }), true);
            assert.strictEqual(app.page, 'shell [desk (own)] []');
            assert.strictEqual(app.tab.href, address('shell/desk/own-bar?id=1'));
            await app.backToDesk();
            await click(app, 'a');
            assert.strictEqual(app.page, 'shell [desk (own)] []');
            assert.strictEqual(app.tab.href, address('shell/desk/own-bar?id=1'));
          });
        });

        describe('AUR3405, for a route that is not loaded yet', function () {
          @route({ id: 'summary' })
          @customElement({ name: 'reports-page', template: 'reports' })
          class Reports { }

          /** A stand-in for `() => import('./page')`. */
          const onDemand = (page: Class<object>) => (() => Promise.resolve({ default: page })) as unknown as RouteType;

          function createRoot(routes: IChildRouteConfig[]) {
            @route({ routes: [{ path: 'welcome', component: Welcome }, ...routes] })
            @customElement({ name: 'lazy-root', template: '<au-viewport></au-viewport>' })
            class LazyRoot { }
            return LazyRoot;
          }

          it('says that a component can declare the route id, and where to write it; with the route id written there, the route is found', async function () {
            const app = await open(createRoot([{ path: 'reports', component: onDemand(Reports) }]));

            const err = await rejection(() => app.router.load({ route: 'summary' }));
            assert.strictEqual(
              textOf(err),
              'AUR3405: No route has the route id \'summary\'. Searched: \'lazy-root\' (route ids: \'welcome\', \'reports\'; 1 route not loaded yet). A route id that the component of a route declares is known only once that component is loaded. If \'summary\' is one, write it on the route as well, next to its route path (id: \'summary\').',
            );

            const repaired = await open(createRoot([{ id: 'summary', path: 'reports', component: onDemand(Reports) }]));
            assert.strictEqual(await repaired.router.load({ route: 'summary' }), true);
            assert.strictEqual(repaired.page, 'reports');
            assert.deepStrictEqual(repaired.log, []);
          });

          it('counts the routes that are not loaded yet', async function () {
            const app = await open(createRoot([{ path: 'reports', component: onDemand(Reports) }, { path: 'archive', component: onDemand(Start) }]));

            const err = await rejection(() => app.router.load({ route: 'summary' }));
            assert.strictEqual(
              textOf(err),
              'AUR3405: No route has the route id \'summary\'. Searched: \'lazy-root\' (route ids: \'welcome\', \'reports\', \'archive\'; 2 routes not loaded yet). A route id that the component of a route declares is known only once that component is loaded. If \'summary\' is one, write it on the route as well, next to its route path (id: \'summary\').',
            );
          });

          it('says what the text is instead, where the routes that are known show it', async function () {
            const app = await open(createRoot([{ path: 'reports', component: onDemand(Reports) }]));

            const err = await rejection(() => app.router.load({ route: 'welcome/x' }));
            assert.strictEqual(
              textOf(err),
              'AUR3405: No route has the route id \'welcome/x\'. Searched: \'lazy-root\' (route ids: \'welcome\', \'reports\'; 1 route not loaded yet). \'welcome/x\' looks like a path, and \'route\' takes a route id or a component. Use a path (load="/welcome/x" in a template, \'/welcome/x\' in code).',
            );
          });
        });

        describe('AUR3405, where the lookup started at the application root', function () {
          const shownInArea = (has: string) =>
            `'site-root/area-layout', which is shown now, ${has}, but the lookup started at the application root. To start it at a component, use resolve(IContextRouter) in that component, or pass the component as the 'context' option.`;

          it('names the routing context that is shown and has a route with the route id; from that component, the route is found', async function () {
            const app = await openArea();

            const err = await rejection(() => app.area.router.load({ route: 'inner' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'inner'. ${searchedSite} ${shownInArea('has a route with the route id \'inner\'')}`,
            );

            // The router of the component, and the component as the context option.
            assert.strictEqual(await app.area.contextRouter.load({ route: 'inner' }), true);
            assert.strictEqual(app.page, 'area inner []');
            assert.strictEqual(await app.router.load('area/detail'), true);
            assert.strictEqual(await app.router.load({ route: 'inner' }, { context: app.component<Asking>('area-layout') }), true);
            assert.strictEqual(app.page, 'area inner []');
          });

          it('names it for a component as well', async function () {
            const app = await openArea();

            const err = await rejection(() => app.area.router.load({ route: Inner }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the component 'inner-page'. ${searchedSite} ${shownInArea('has a route for the component \'inner-page\'')}`,
            );

            assert.strictEqual(await app.area.contextRouter.load({ route: Inner }), true);
            assert.strictEqual(app.page, 'area inner []');
          });

          it('comes after what the text is among the routes that were searched', async function () {
            const app = await openArea();

            // 'begin' is a route path of a route of the root, and the route id of a route of the area.
            const err = await rejection(() => app.router.load({ route: 'begin' }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'begin'. ${searchedSite} 'begin' is a route path of a route in 'site-root', not a route id. Use a path (load="/begin" in a template, '/begin' in code). ${shownInArea('has a route with the route id \'begin\'')}`,
            );
          });

          it('names the routing context of the page that is shown while a navigation runs: what a canLoad hook returns is looked up from the root', async function () {
            // The guarded page of the root sends on to a route id that only the area has.
            @customElement({ name: 'guarded-page', template: 'guarded' })
            class Guarded {
              public canLoad(): NavigationInstruction { return { route: 'inner' }; }
            }
            @route({ routes: [{ path: 'detail', component: DetailPage }, { id: 'inner', path: 'in', component: Inner }] })
            @customElement({ name: 'area-layout', template: 'area <au-viewport></au-viewport>' })
            class Area { }
            @route({ routes: [{ path: 'area', component: Area }, { path: 'guarded', component: Guarded }] })
            @customElement({ name: 'site-root', template: '<au-viewport></au-viewport>' })
            class Site { }
            const app = await open(Site, { at: 'area/detail' });

            // The area is shown when the navigation starts, and the navigation is building a page without it.
            const err = await rejection(() => app.router.load('guarded'));
            await app.settled();

            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the route id 'inner'. Searched: 'site-root' (route ids: 'area', 'guarded'). ${shownInArea('has a route with the route id \'inner\'')}`,
            );
            assert.strictEqual(app.page, 'area detail');
          });

          it('is not said where no routing context that is shown has such a route: a route id that no route has, and a layout that is not shown', async function () {
            const app = await openArea();

            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'nowhere' }))),
              `AUR3405: No route has the route id 'nowhere'. ${searchedSite} A route elsewhere in the application is reached by a path, or through the route above it (load.bind="{ route: ..., children: [{ route: 'nowhere' }] }" in a template, { route: ..., children: [{ route: 'nowhere' }] } in code).`,
            );

            // The area is not shown any more, so nothing says that it has the route. What the error says of a route
            // elsewhere in the application holds for it: with the area as the route above, the object opens the page.
            assert.strictEqual(await app.router.load('welcome'), true);
            assert.strictEqual(
              textOf(await rejection(() => app.router.load({ route: 'inner' }))),
              `AUR3405: No route has the route id 'inner'. ${searchedSite} A route elsewhere in the application is reached by a path, or through the route above it (load.bind="{ route: ..., children: [{ route: 'inner' }] }" in a template, { route: ..., children: [{ route: 'inner' }] } in code).`,
            );
            assert.strictEqual(await app.router.load({ route: 'area', children: [{ route: 'inner' }] }), true);
            assert.strictEqual(app.page, 'area inner []');
          });

          it('is not said to a component whose lookup started below the root, nor of a later instruction or a child', async function () {
            const app = await openArea();

            // The detail page asks, and the lookup goes up through the area: its routes were searched.
            const detail = app.component<object>('detail-page');
            const err = await rejection(() => app.router.load({ route: 'nowhere' }, { context: detail }));
            assert.strictEqual(textOf(err).includes('which is shown now'), false, textOf(err));

            const later = await rejection(() => app.router.load(['start', { route: 'inner' }]));
            assert.strictEqual(textOf(later), `AUR3405: No route has the route id 'inner'. ${searchedSite} ${sharedRoutingContext}`);
          });
        });

        // A route id, or a component, can be the one of a route that the lookup does not reach: the lookup goes
        // from the component that asks up to the root, and the route is below another route. Where the error has
        // nothing else to say about the first instruction of a call, it ends with how such a route is reached.
        describe('AUR3405, for a route elsewhere in the application', function () {
          @customElement({ name: 'board-page', template: 'board' })
          class Board { }

          @customElement({ name: 'list-page', template: 'list' })
          class List { }

          @customElement({ name: 'invoice-page', template: 'invoice' })
          class Invoice { }

          // An application with two branches. The invoice is a route of the about layout. The calls are made in the
          // shell, and neither the shell nor the root has a route with that route id, or for that component:
          //
          //     app          shell | about
          //       shell      board | list
          //       about      inv (route id invoice)
          //
          // `shellLinks` is markup of the shell.
          function createBranches(shellLinks: string = '') {
            @route({ routes: [{ path: 'board', component: Board }, { path: 'list', component: List }] })
            @customElement({ name: 'shell', template: `shell ${shellLinks}[<au-viewport></au-viewport>]` })
            class Shell extends Asking { }

            @route({ routes: [{ id: 'invoice', path: 'inv', component: Invoice }] })
            @customElement({ name: 'about', template: 'about [<au-viewport></au-viewport>]' })
            class AboutLayout { }

            @route({ routes: [{ path: 'shell', component: Shell }, { path: 'about', component: AboutLayout }] })
            @customElement({ name: 'app', template: '<au-viewport></au-viewport>' })
            class Root { }

            return Root;
          }

          const searchedFromShell = 'Searched, nearest first: \'app/shell\' (route ids: \'board\', \'list\'), \'app\' (route ids: \'shell\', \'about\').';
          const searchedShell = 'Searched: \'app/shell\' (route ids: \'board\', \'list\').';

          /** Opens the application at the board of its shell, and returns a way to the shell with it. */
          async function openShell(shellLinks: string = '') {
            const app = await open(createBranches(shellLinks), { at: 'shell/board' });
            assert.strictEqual(app.page, 'shell [board]');
            return Object.assign(app, { shell: () => app.component<Asking>('shell') });
          }

          it('a route id that only a route elsewhere has: how such a route is reached, and each form opens the route once the route above it is filled in', async function () {
            const app = await openShell('<a load.bind="{ route: \'about\', children: [{ route: \'invoice\' }] }"></a>');

            const err = await rejection(() => app.shell().contextRouter.load({ route: 'invoice' }));
            assert.strictEqual(
              textOf(err),
              'AUR3405: No route has the route id \'invoice\'. Searched, nearest first: \'app/shell\' (route ids: \'board\', \'list\'), \'app\' (route ids: \'shell\', \'about\'). A route elsewhere in the application is reached by a path, or through the route above it (load.bind="{ route: ..., children: [{ route: \'invoice\' }] }" in a template, { route: ..., children: [{ route: \'invoice\' }] } in code).',
            );
            assert.strictEqual(app.page, 'shell [board]');

            // The route above the invoice is the about layout. With its route id where the text has its dots, the
            // object opens the invoice, from the shell in code and in the link of the shell.
            assert.strictEqual(await app.shell().contextRouter.load({ route: 'about', children: [{ route: 'invoice' }] }), true);
            assert.strictEqual(app.page, 'about [invoice]');
            assert.strictEqual(app.tab.href, address('about/inv'));
            assert.strictEqual(await app.router.load('shell/board'), true);
            await click(app, 'a');
            assert.strictEqual(app.page, 'about [invoice]');
            assert.strictEqual(app.tab.href, address('about/inv'));

            // And a path reaches it: from the shell, one level up and then down the other branch.
            assert.strictEqual(await app.router.load('shell/board'), true);
            assert.strictEqual(await app.shell().contextRouter.load('../about/inv'), true);
            assert.strictEqual(app.page, 'about [invoice]');
          });

          it('a component that only a route elsewhere has: the same sentence, with the form for code alone', async function () {
            const app = await openShell();

            const err = await rejection(() => app.shell().contextRouter.load({ route: Invoice }));
            assert.strictEqual(
              textOf(err),
              `AUR3405: No route has the component 'invoice-page'. ${searchedFromShell} A route elsewhere in the application is reached by a path, or through the route above it ({ route: ..., children: [{ route: ... }] } in code).`,
            );

            // With the route above it and the component where the text has its dots, the object opens the invoice.
            assert.strictEqual(await app.shell().contextRouter.load({ route: 'about', children: [{ route: Invoice }] }), true);
            assert.strictEqual(app.page, 'about [invoice]');
            assert.strictEqual(app.tab.href, address('about/inv'));
          });

          it('is not written for a later instruction of a call, nor for a child: each has a sentence of its own', async function () {
            const app = await openShell();

            const later = await rejection(() => app.shell().contextRouter.load([{ route: 'board' }, { route: 'invoice' }]));
            assert.strictEqual(textOf(later), `AUR3405: No route has the route id 'invoice'. ${searchedShell} ${sharedRoutingContext}`);

            const child = await rejection(() => app.router.load({ route: 'shell', children: [{ route: 'invoice' }] }));
            assert.strictEqual(textOf(child), `AUR3405: No route has the route id 'invoice'. ${searchedShell} ${amongRoutesOfParent}`);
          });

          it('is not written where the error says what the text is, nor where it names a routing context that is shown and has the route', async function () {
            const app = await openArea();

            // What the error says in the place of that sentence, for each thing that a text can be.
            const says: [instruction: NavigationInstruction, what: string][] = [
              [{ route: 'welcome' }, '\'welcome\' is a route path of the route with the route id \'home\' in \'site-root\', not a route id.'],
              [{ route: 'users' }, '\'users\' is the start of the route path \'users/:id\' of a route in \'site-root\', and that route has no route id of its own.'],
              [{ route: 'area/detail' }, '\'area/detail\' looks like a path, and \'route\' takes a route id or a component.'],
              [{ route: 'inner' }, '\'site-root/area-layout\', which is shown now, has a route with the route id \'inner\', but the lookup started at the application root.'],
            ];
            for (const [instruction, what] of says) {
              const text = textOf(await rejection(() => app.router.load(instruction)));
              assert.strictEqual(text.includes(what), true, text);
              assert.strictEqual(text.includes(otherBranch), false, text);
            }

            // And for a route id that the component of a route which is not loaded yet can declare.
            @route({
              routes: [
                { path: 'welcome', component: Welcome },
                // stand-in for `component: () => import('./start-page')`
                { path: 'start', component: (() => Promise.resolve({ default: Start })) as unknown as RouteType },
              ],
            })
            @customElement({ name: 'lazy-root', template: '<au-viewport></au-viewport>' })
            class LazyRoot { }
            const lazy = await open(LazyRoot);
            const text = textOf(await rejection(() => lazy.router.load({ route: 'summary' })));
            assert.strictEqual(text.includes('A route id that the component of a route declares is known only once that component is loaded.'), true, text);
            assert.strictEqual(text.includes(otherBranch), false, text);
          });
        });

        describe('AUR3400, for an object that is no instruction', function () {
          const whatAnInstructionIs = 'An instruction is a path (a string), a component (a class, a custom element view model, or a custom element definition, whole or partial), or an instruction object: { route, params?, viewport?, children? } or { path, params?, viewport? }. In the first object, \'route\' takes a route id (a string) or a component, and \'component\' is another key for \'route\'.';
          const invalid = (value: string, reason: string) => `AUR3400: Invalid instruction ${value}: ${reason}. ${whatAnInstructionIs}`;
          const noValue = 'it has no value in any of \'route\', \'component\', and \'path\'';
          const pathNotRead = 'an object with a path is an instruction only where it is passed to a call or a link, by itself, in an array, or in \'children\'';

          const objects: [what: string, instruction: () => unknown, value: string, reason: string][] = [
            ['route and component', () => ({ route: 'a', component: About }), '{ route: \'a\', component: About }', 'it has both \'route\' and \'component\''],
            ['a path next to route', () => ({ path: 'a', route: 'b' }), '{ path: \'a\', route: \'b\' }', 'it has \'path\' along with \'route\''],
            ['a path next to component', () => ({ path: 'about', component: About }), '{ path: \'about\', component: About }', 'it has \'path\' along with \'component\''],
            ['an object with a path in route', () => ({ route: { path: 'a' } }), '{ route: { path: \'a\' } }', 'it has an object with a path in \'route\', where a route id or a component goes'],
            ['an object with a path in component', () => ({ component: { path: 'a', params: { id: '7' } } }), '{ component: { path: \'a\', params: { id: \'7\' } } }', 'it has an object with a path in \'component\', where a route id or a component goes'],
            ['an array in route', () => ({ route: ['about'] }), '{ route: [\'about\'] }', 'it has an array in \'route\', where a route id or a component goes'],
            ['an array in component', () => ({ component: ['about'] }), '{ component: [\'about\'] }', 'it has an array in \'component\', where a route id or a component goes'],
            ['an array as an element of an array', () => [['a', 'b']], '[\'a\', \'b\']', 'it is an array'],
            ['an array after another instruction of a call', () => ['about-us', ['users']], '[\'users\']', 'it is an array'],
            ['an array as a child', () => ({ route: 'users', children: [['members']] }), '[\'members\']', 'it is an array'],
            ['children next to a path', () => ({ path: 'a', children: [] }), '{ path: \'a\', children: [] }', 'it has \'children\' along with \'path\', and \'children\' goes only with \'route\''],
            ['a path that is no string', () => ({ path: 5 }), '{ path: 5 }', 'its \'path\' is not a string'],
            ['a path that is no string, next to params', () => ({ path: 5, params: {} }), '{ path: 5, params: {} }', 'its \'path\' is not a string'],
            ['params and nothing to load', () => ({ params: {} }), '{ params: {} }', noValue],
            ['no key at all', () => ({}), '{}', noValue],
            ['a route that is null', () => ({ route: null }), '{ route: null }', noValue],
            ['a path in an object that a function returns', () => () => ({ path: 'a' }), '{ path: \'a\' }', pathNotRead],
            ['a path with params in an object that a function returns', () => () => ({ path: 'a', params: {} }), '{ path: \'a\', params: {} }', pathNotRead],
            ['a navigation strategy', () => ({ route: new NavigationStrategy(() => About) }), '(an instance of NavigationStrategy)', 'a navigation strategy is not an instruction; it goes in the \'component\' of a route configuration'],
          ];
          for (const [what, instruction, value, reason] of objects) {
            it(`says what is wrong with the object, before what an instruction is: ${what}`, async function () {
              const app = await open(createApp().Root);
              app.navigations.length = 0;

              const err = await rejection(() => app.router.load(instruction() as NavigationInstruction));

              assert.strictEqual(textOf(err), invalid(value, reason));
              assertNothingHappened(app, 'home', '');
            });
          }

          it('a value that is no object and no function is the error that it was', async function () {
            const app = await open(createApp().Root);

            for (const value of [42, null, { route: 42 }]) {
              const err = await rejection(() => app.router.load(value as unknown as NavigationInstruction));
              assert.strictEqual(err.message.startsWith('AUR3554:'), true, `${String(value)}: ${err.message}`);
            }
          });

          it('quotes the object as source would write it: each kind of value', async function () {
            const app = await open(createApp().Root);
            const classes = [class { }];
            const object = {
              text: 'it\'s a \\ and\na break',
              count: 1.5,
              yes: true,
              nothing: null,
              missing: void 0,
              mark: Symbol('mark'),
              big: BigInt(10),
              page: About,
              unnamed: classes[0],
              callback: () => 1,
              later: Promise.resolve(),
              list: [1, 'a', [2]],
              'not-a-name': 1,
              when: new Date(0),
              empty: {},
            };

            const err = await rejection(() => app.router.load(object as unknown as NavigationInstruction));

            assert.strictEqual(
              textOf(err),
              invalid(
                '{ text: \'it\\\'s a \\\\ and\\na break\', count: 1.5, yes: true, nothing: null, missing: undefined, mark: Symbol(mark), big: 10, page: About, unnamed: (class), callback: (function), later: (promise), list: [1, \'a\', [2]], \'not-a-name\': 1, when: (an instance of Date), empty: {} }',
                noValue,
              ),
            );
          });

          it('quotes four levels of an object, and what is below them as {...} or [...]', async function () {
            const app = await open(createApp().Root);
            const object = { one: { two: { three: { four: { five: 1 } }, list: [[1]] } } };

            const err = await rejection(() => app.router.load(object as unknown as NavigationInstruction));

            assert.strictEqual(textOf(err), invalid('{ one: { two: { three: { four: {...} }, list: [[...]] } } }', noValue));
          });

          it('cuts a text of more than 300 characters, and says of a key that cannot be read that it cannot', async function () {
            const app = await open(createApp().Root);

            const long = await rejection(() => app.router.load({ note: 'x'.repeat(400) } as unknown as NavigationInstruction));
            assert.strictEqual(textOf(long), invalid(`{ note: '${'x'.repeat(287)} ...`, noValue));

            const unreadable = { get broken(): string { throw new Error('not now'); }, after: 1 };
            const err = await rejection(() => app.router.load(unreadable as unknown as NavigationInstruction));
            assert.strictEqual(textOf(err), invalid('{ broken: (unreadable), after: 1 }', noValue));
          });
        });

        describe('AUR3406, for a route id that two routes have', function () {
          it('names the route id, the routing context and the first route path of each of the two routes', async function () {
            @route({ routes: [{ id: 'same', path: ['a', 'first'], component: Home }, { id: 'same', path: 'b', component: About }, { path: 'c', component: Contact }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }
            const app = await open(Root);

            const err = await rejection(() => app.router.load({ route: 'same' }));
            assert.strictEqual(
              textOf(err),
              'AUR3406: The route id \'same\' is given to more than one route in \'app-root\': the routes with the route paths \'a\' and \'b\'. A route id names one route, so give each of them a route id of its own.',
            );

            // With a route id of its own, each route is named.
            @route({ routes: [{ id: 'one', path: ['a', 'first'], component: Home }, { id: 'other', path: 'b', component: About }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Repaired { }
            const repaired = await open(Repaired);
            assert.strictEqual(await repaired.router.load({ route: 'one' }), true);
            assert.strictEqual(repaired.page, 'home');
            assert.strictEqual(await repaired.router.load({ route: 'other' }), true);
            assert.strictEqual(repaired.page, 'about');
          });
        });

        describe('AUR3408, for a path that cannot start where it is written', function () {
          const aboveItsStart = 'goes above its own start: inside a path, \'..\' only removes the segment before it.';
          const inACallOfItsOwn = 'Navigate to that path in a call of its own, where it can begin with \'../\' or \'/\'.';

          it('a path that goes above its own start: where it starts, and how a path starts at the parent route or at the root', async function () {
            const app = await openAtMembers();

            // The members page has no child routes, so a path that names something is resolved from the users layout
            // that hosts it. That is where this path starts, and where it goes above its start.
            const err = await rejection(() => app.members.contextRouter.load('settings/../../about-us'));
            assert.strictEqual(
              textOf(err),
              `AUR3408: The path 'settings/../../about-us', which starts at 'app-root/users-page', ${aboveItsStart} To start at the parent route, begin the path with '../'; to start at the application root, begin it with '/'.`,
            );
            assertNothingHappened(app, 'users members', 'users/members');

            // With ../ in front, a path starts at the parent route, and with / at the application root.
            assert.strictEqual(await app.members.contextRouter.load('../admins'), true);
            assert.strictEqual(app.page, 'users admins');
            assert.strictEqual(await app.router.load('users/members'), true);
            assert.strictEqual(await app.component<Members>('members-page').contextRouter.load('/about-us'), true);
            assert.strictEqual(app.page, 'about');
          });

          it('names the path and its routing context as they are after the ../ at the start of the path was read', async function () {
            const app = await openAtMembers();

            for (const instruction of ['../settings/../../about-us', { path: '../settings/../../about-us' }]) {
              const err = await rejection(() => app.members.contextRouter.load(instruction));
              assert.strictEqual(
                textOf(err),
                `AUR3408: The path 'settings/../../about-us', which starts at 'app-root/users-page', ${aboveItsStart} To start at the parent route, begin the path with '../'; to start at the application root, begin it with '/'.`,
              );
            }
          });

          it('a later path of a call that goes above its own start: a call of its own, where it can have a prefix', async function () {
            const app = await openAtMembers({ side: true });

            const err = await rejection(() => app.members.contextRouter.load([{ path: '../admins' }, { path: 'members/../../about-us', viewport: 'side' }]));
            assert.strictEqual(
              textOf(err),
              `AUR3408: The path 'members/../../about-us', which starts at 'app-root/users-page', ${aboveItsStart} ${inACallOfItsOwn}`,
            );

            assert.strictEqual(await app.members.contextRouter.load('../../about-us'), true);
            assert.strictEqual(app.page, 'about');
          });

          it('a later path after a route that goes above its own start: its routing context is that of the route, which is not known yet, so none is named', async function () {
            const app = await openAtMembers({ side: true });

            // The route is one of the users layout, and the members page asks.
            const err = await rejection(() => app.members.contextRouter.load([{ route: 'managers' }, { path: 'members/../../about-us', viewport: 'side' }]));
            assert.strictEqual(textOf(err), `AUR3408: The path 'members/../../about-us' ${aboveItsStart} ${inACallOfItsOwn}`);

            // A route of the root is found two levels above the page that asks, and the path would start there. The
            // error is raised before that lookup, so it is the same.
            const above = await rejection(() => app.members.contextRouter.load([{ route: 'about' }, { path: 'members/../../about-us', viewport: 'side' }]));
            assert.strictEqual(textOf(above), `AUR3408: The path 'members/../../about-us' ${aboveItsStart} ${inACallOfItsOwn}`);
          });

          it('a path with a prefix after a route or a component: a call of its own', async function () {
            const app = await openAtMembers({ side: true });

            for (const path of ['../about-us', '/about-us']) {
              const err = await rejection(() => app.members.contextRouter.load([{ route: 'managers' }, path]));
              assert.strictEqual(
                textOf(err),
                `AUR3408: The path '${path}' comes after a route or a component in the same call, so it cannot start with '/' or '../': the instructions of one call share one routing context, the one in which the first of them is found. Navigate to that path in a call of its own.`,
              );
            }

            assert.strictEqual(await app.members.contextRouter.load('/about-us'), true);
            assert.strictEqual(app.page, 'about');
          });

          it('a path below a route that starts with / or goes above its own start: a call of its own', async function () {
            const app = await open(createApp().Root);

            for (const path of ['/about-us', '../about-us', 'members/../../about-us']) {
              const err = await rejection(() => app.router.load({ route: 'users', children: [{ path }] }));
              assert.strictEqual(
                textOf(err),
                `AUR3408: The path '${path}' is below a route or a component, where a path cannot start with '/' or go above its own start with '..': it starts at the routes of that route or component. Navigate to that path in a call of its own.`,
              );
            }

            assert.strictEqual(await app.router.load('/about-us'), true);
            assert.strictEqual(app.page, 'about');
          });
        });

        describe('AUR3166, for a path that cannot be written with its values', function () {
          const cannotAppear = (value: string) =>
            `The value '${value}' for the parameter 'id' of the path 'items/:id' cannot appear in a URL: a browser treats a segment that is '.' or '..' as a step in the path, even when it is escaped. To carry such a value, take the parameter 'id' out of that path and pass the value in 'params': it then goes into the query.`;

          it('a value that no URL can carry: the text says why, and how such a value is carried: in the query, for a route path without that parameter', async function () {
            const app = await open(createApp().Root);

            const byRoute = await rejection(() => app.router.load({ route: 'items/:id', params: { id: '..' } }));
            assert.strictEqual(textOf(byRoute), `AUR3166: Unable to eagerly generate path for the route 'items/:id'; reasons: ${cannotAppear('..')}`);
            const byPath = await rejection(() => app.router.load({ path: 'items/:id', params: { id: '.' } }));
            assert.strictEqual(textOf(byPath), `AUR3166: Unable to eagerly generate path for the path 'items/:id'; reasons: ${cannotAppear('.')}`);

            // The route path of the about page has no parameter, so the value goes into the query.
            assert.strictEqual(await app.router.load({ route: 'about', params: { id: '..' } }), true);
            assert.strictEqual(app.page, 'about');
            assert.strictEqual(app.tab.href, address('about-us?id=..'));
            assert.strictEqual(await app.router.load({ path: 'about-us', params: { id: '.' } }), true);
            assert.strictEqual(app.tab.href, address('about-us?id=.'));
          });

          it('a link that has no params is told every value that the route path of its route needs; with them in params it has its href', async function () {
            @route({ routes: [{ path: '', component: Home }, { id: 'post', path: 'users/:id/posts/:post', component: Item }] })
            @customElement({
              name: 'app-root',
              template: '<a id="mistake" load="route: post"></a><a id="repaired" load="route: post; params.bind: { id: 7, post: 3 }"></a><au-viewport></au-viewport>',
            })
            class Root { }
            const app = await open(Root);

            // The log has the error as it was raised.
            assert.deepStrictEqual(app.log, [
              'Error: AUR3166: Unable to eagerly generate path for the route \'post\'; reasons: No value for the required parameter \'id\' is provided for the path: \'users/:id/posts/:post\'. The link has no \'params\', and so no value for any parameter. Add the values in \'params\' (load="route: ...; params.bind: { id: ..., post: ... }" in a template, { route: ..., params: { id: ..., post: ... } } in an object that is bound to load or to href).',
            ]);
            assert.strictEqual(app.host.querySelector('#mistake')!.getAttribute('href'), null);
            assert.strictEqual(app.host.querySelector('#repaired')!.getAttribute('href'), address('users/7/posts/3'));
          });
        });

        describe('AUR3411, for values that no route path has taken', function () {
          it('names the values and the instruction, once for a text, and says what the link does with them; a path with the values has them in the href', async function () {
            @route({ routes: [{ id: 'inner', path: 'in/:tab', component: About }] })
            @customElement({ name: 'lazy-page', template: 'lazy <au-viewport></au-viewport>' })
            class Lazy { }

            @route({
              routes: [
                { path: '', component: Home },
                // stand-in for `component: () => import('./lazy-page')`
                { path: 'lazy', component: (() => Promise.resolve({ default: Lazy })) as unknown as RouteType },
              ],
            })
            @customElement({
              name: 'app-root',
              template: '<a load.bind="target"></a><a load.bind="target"></a><a id="path" load="lazy/in/notes"></a><au-viewport></au-viewport>',
            })
            class Root {
              public readonly target: NavigationInstruction = { route: 'lazy', children: [{ route: 'inner', params: { tab: 'notes' } }] };
            }
            const app = await open(Root);
            const links = app.host.querySelectorAll('a');

            // Both links have the href without the values, and the two of them are told once.
            assert.strictEqual(links[0].getAttribute('href'), address('lazy/inner'));
            assert.strictEqual(links[1].getAttribute('href'), address('lazy/inner'));
            assert.deepStrictEqual(app.log, [
              'AUR3411: The path \'lazy/inner\' leaves out the values { tab: \'notes\' } for \'inner\': the routes among which \'inner\' is looked up are not known when the href is written. A click on the link still navigates with the values; its href does not have them. To have them in the href, write a path with each value in place of its parameter.',
            ]);

            // A click navigates with the values.
            links[0].click();
            await app.settled();
            assert.strictEqual(app.page, 'lazy about');
            assert.strictEqual(app.tab.href, address('lazy/in/notes'));

            // The link with the path has the URL of that page as its href.
            assert.strictEqual(app.host.querySelector('#path')!.getAttribute('href'), address('lazy/in/notes'));
          });
        });
      });
    });
  }
});
