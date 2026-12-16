import { LogLevel, noop, resolve } from '@aurelia/kernel';
import { IContextRouter, IRouteViewModel, IRouter, IRouterEvents, LegacyUrlSyntax, NavigationInstruction, RouteNode, RouterConfiguration, route } from '@aurelia/router';
import { Aurelia, CustomElement, customElement, IHistory, lifecycleHooks } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';

import { isNode } from '../util.js';
import { getLocationChangeHandlerRegistration, TestRouterConfiguration } from './_shared/configuration.js';

describe('router/guard-redirect.spec.ts', function () {
  type GuardResult = boolean | NavigationInstruction | NavigationInstruction[];
  type Guard = () => GuardResult | Promise<GuardResult>;

  interface IAppOptions {
    /** The `canLoad` guards, by the name of the page that they guard. */
    guards?: Record<string, Guard>;
    /** Where a guard lives: on the view model of the page, or in a `@lifecycleHooks()` class that the page depends on. */
    hooks?: 'view-model' | 'lifecycle-hooks';
    restorePreviousRouteTreeOnError?: boolean;
    /** The `fallback` of the root. */
    fallback?: string;
    /** The address at which the application is opened; the root when omitted. */
    url?: string;
    /** The router option `useUrlFragmentHash`: the address has the path of the application behind a `#`. */
    useHash?: boolean;
    /** Whether `LegacyUrlSyntax` is registered, which reads an address of the browser with the syntax of earlier versions first. */
    legacyUrlSyntax?: boolean;
  }

  type App = Awaited<ReturnType<typeof start>>;

  const hookKinds = [
    ['view-model', 'canLoad of the view model'],
    ['lifecycle-hooks', 'canLoad of a lifecycle hooks class'],
  ] as const;

  /**
   * A guard that is entered more often than this cancels the navigation instead of doing what the test told it to do.
   * Cancelling ends a redirect loop, so that a regression is reported by the assertions on the guard calls and not by
   * the mocha timeout. (Throwing does not end it: with `restorePreviousRouteTreeOnError`, the router restores from that
   * failure as well, by entering the guard again.)
   */
  const maxGuardCalls = 5;

  /**
   * The application has the root pages `home`, `items`, `reports`, `settings`, `broken`, `not-found` and `workspace`;
   * `workspace` has the child pages `panel`, `summary` and `detail`. Every page renders its own name. `broken` fails
   * in its `loading` hook, and nothing is configured for `unconfigured`.
   */
  async function start({ guards = {}, hooks = 'view-model', restorePreviousRouteTreeOnError, fallback, url, useHash, legacyUrlSyntax = false }: IAppOptions) {
    const guardCalls: string[] = [];
    const enterGuard = (name: string): GuardResult | Promise<GuardResult> => {
      guardCalls.push(name);
      return guardCalls.length > maxGuardCalls ? false : guards[name]();
    };

    function page(name: string) {
      if (!(name in guards)) {
        @customElement({ name: `${name}-page`, template: name })
        class Page { }
        return Page;
      }
      if (hooks === 'view-model') {
        @customElement({ name: `${name}-page`, template: name })
        class GuardedPage implements IRouteViewModel {
          public canLoad(): GuardResult | Promise<GuardResult> { return enterGuard(name); }
        }
        return GuardedPage;
      }
      @lifecycleHooks()
      class PageGuard {
        public canLoad(): GuardResult | Promise<GuardResult> { return enterGuard(name); }
      }
      @customElement({ name: `${name}-page`, template: name, dependencies: [PageGuard] })
      class PageWithGuard { }
      return PageWithGuard;
    }

    @customElement({ name: 'broken-page', template: 'broken' })
    class Broken implements IRouteViewModel {
      public loading(): Promise<void> { return Promise.reject(new Error('the broken page cannot load')); }
    }

    @route({
      routes: [
        { path: 'panel', component: page('panel') },
        { path: 'summary', component: page('summary') },
        { path: 'detail', component: page('detail') },
      ],
    })
    @customElement({ name: 'workspace-page', template: 'workspace/<au-viewport></au-viewport>' })
    class Workspace {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
    }

    @route({
      routes: [
        { path: ['', 'home'], component: page('home') },
        { path: 'items', component: page('items') },
        { path: 'reports', component: page('reports') },
        { path: 'settings', component: page('settings') },
        { path: 'broken', component: Broken },
        { path: 'not-found', component: page('not-found') },
        { path: 'workspace', component: Workspace },
      ],
      // An absent `fallback` has to be an absent property: the route configuration rejects null and undefined.
      ...(fallback === void 0 ? {} : { fallback }),
    })
    @customElement({ name: 'app-root', template: '<a load="reports"></a><au-viewport></au-viewport>' })
    class AppRoot { }

    const ctx = TestContext.create();
    const { container } = ctx;
    container.register(
      TestRouterConfiguration.for(LogLevel.fatal),
      RouterConfiguration.customize({ restorePreviousRouteTreeOnError, useUrlFragmentHash: useHash }),
      // Lets `location.back()` reach the router as the event that a browser dispatches.
      getLocationChangeHandlerRegistration(),
    );
    if (legacyUrlSyntax) container.register(LegacyUrlSyntax);
    const location = container.get<MockBrowserHistoryLocation>(IHistory);
    if (url !== void 0) location.replaceState({}, '', url);

    const router = container.get(IRouter);
    const events: string[] = [];
    const routerEvents = container.get(IRouterEvents);
    for (const type of ['start', 'end', 'cancel', 'error'] as const) {
      routerEvents.subscribe(`au:router:navigation-${type}`, event => {
        events.push(`${type} ${event.id} '${event.instructions.toPath()}'`);
      });
    }

    // A failed navigation is for the caller of `load` to handle: whatever else rejects with it, unhandled, ends up here.
    // Only the two failures of this application are collected, so that a rejection left behind by another test is not.
    const unhandledRejections: unknown[] = [];
    const collect = (reason: unknown): void => {
      if (/unconfigured|broken page/.test(String(reason))) unhandledRejections.push(reason);
    };
    const onBrowserRejection = (event: PromiseRejectionEvent): void => { collect(event.reason); event.preventDefault(); };
    const inNode = isNode();
    if (inNode) process.on('unhandledRejection', collect);
    else window.addEventListener('unhandledrejection', onBrowserRejection);

    const au = new Aurelia(container);
    const host = ctx.createElement('div');
    let startError: unknown;
    try {
      await au.app({ component: AppRoot, host }).start();
    } catch (err) {
      startError = err;
    }

    const describeNode = (node: RouteNode): string => [node.component.name, ...node.children.map(describeNode)].join('/');

    return {
      host,
      router,
      location,
      /** `<event> <transition id> '<requested instructions>'`, for every navigation event that the router published. */
      events,
      /** The names of the guarded pages, in the order in which their guards were entered. */
      guardCalls,
      /** What starting the application failed with, if it failed. */
      startError,
      unhandledRejections,
      /** The router of the `workspace` page, which navigates relative to that page. */
      workspace(): IContextRouter {
        return CustomElement.for<Workspace>(host.querySelector('workspace-page')!).viewModel.contextRouter;
      },
      /**
       * Waits until the router has been idle for a few turns of the event loop, which also gives unhandled rejections
       * the time to be reported. The wait is bounded, so that a router that keeps navigating fails the test here.
       */
      async settle(): Promise<void> {
        for (let turns = 0, idle = 0, seen = -1; idle < 3; seen = events.length) {
          if (++turns > 100) assert.fail(`the router keeps navigating: ${events.slice(-6).join(', ')}`);
          await new Promise(res => setTimeout(res));
          idle = !router.isNavigating && events.length === seen ? idle + 1 : 0;
        }
      },
      /** Asserts that the rendered page, the address and the route tree agree on the page at the given path. */
      assertAt(path: string, message: string, text: string = path): void {
        assert.html.textContent(host, text, `${message} - page`);
        assert.match(location.path, new RegExp(`/${path}$`), `${message} - address`);
        assert.strictEqual(
          router.routeTree.root.children.map(describeNode).join('+'),
          text.split('/').map(name => `${name}-page`).join('/'),
          `${message} - route tree`,
        );
        assert.strictEqual(router.isNavigating, false, `${message} - isNavigating`);
      },
      async stop(): Promise<void> {
        if (inNode) process.removeListener('unhandledRejection', collect);
        else window.removeEventListener('unhandledrejection', onBrowserRejection);
        try {
          await au.stop(true);
        } catch (err) {
          // An application that failed to start reports that failure once more when it is stopped.
          if (err !== startError) throw err;
        }
      },
    };
  }

  async function withApp(options: IAppOptions, test: (app: App) => Promise<void>): Promise<void> {
    const app = await start(options);
    try {
      await test(app);
    } catch (err) {
      // Report the failed assertion, not what stopping a broken application would put in its place.
      await app.stop().catch(noop);
      throw err;
    }
    await app.stop();
  }

  describe('a canLoad redirect to a route that is not configured fails the navigation once', function () {
    /**
     * Leaves the `items` page for the guarded `reports` page, and asserts that this fails like a navigation to the
     * unconfigured route itself: once, after which the router is back on `items` and can be used.
     */
    async function assertFailsOnce(app: App): Promise<void> {
      await app.router.load('items');
      app.events.length = 0;

      await assert.rejects(() => app.router.load('reports'), /AUR3401.+unconfigured/);
      await app.settle();

      assert.deepStrictEqual(app.guardCalls, ['reports'], 'the guard is entered once');
      assert.deepStrictEqual(app.events, [
        `start 3 'reports'`,
        `cancel 3 'reports'`, // the guard redirects
        `start 4 'unconfigured'`,
        `cancel 4 'unconfigured'`, // nothing is configured for the target
        `start 5 'items'`, // the last committed page is restored
        `end 5 'items'`,
      ]);
      app.assertAt('items', 'after the failed redirect');
      assert.deepStrictEqual(app.unhandledRejections, [], 'only the caller of load() receives the error');

      assert.strictEqual(await app.router.load('settings'), true, 'the following navigation');
      app.assertAt('settings', 'after the following navigation');
    }

    for (const restorePreviousRouteTreeOnError of [true, false]) {
      for (const [hooks, hook] of hookKinds) {
        it(`${hook} returns a string - restorePreviousRouteTreeOnError: ${restorePreviousRouteTreeOnError}`, async function () {
          await withApp({ guards: { reports: () => 'unconfigured' }, hooks, restorePreviousRouteTreeOnError }, assertFailsOnce);
        });
      }
    }

    for (const [result, guard] of [
      // An object with a path is read like the string. An object that names a route by its id is another case: the
      // route is looked up before any navigation to it starts (see the tests of a canLoad result that names no route).
      ['a viewport instruction with a path', () => ({ path: 'unconfigured' })],
      ['an array of instructions', () => ['unconfigured']],
      ['a promise for a string', () => Promise.resolve('unconfigured')],
    ] as [string, Guard][]) {
      it(`canLoad returns ${result}`, async function () {
        await withApp({ guards: { reports: guard } }, assertFailsOnce);
      });
    }

    it('guard that would allow a second attempt is not asked again', async function () {
      // The failed redirect ends the navigation. Were the guarded page attempted once more, this guard would let it
      // load, and the caller of load() would be told that the navigation failed while the page changed.
      let entered = 0;
      await withApp({ guards: { reports: () => ++entered === 1 ? 'unconfigured' : true } }, assertFailsOnce);
    });

    it('redirect chain through a second guard', async function () {
      await withApp({ guards: { reports: () => 'settings', settings: () => 'unconfigured' } }, async app => {
        await app.router.load('items');
        app.events.length = 0;

        await assert.rejects(() => app.router.load('reports'), /AUR3401.+unconfigured/);
        await app.settle();

        assert.deepStrictEqual(app.guardCalls, ['reports', 'settings'], 'each guard is entered once');
        assert.deepStrictEqual(app.events, [
          `start 3 'reports'`,
          `cancel 3 'reports'`,
          `start 4 'settings'`,
          `cancel 4 'settings'`,
          `start 5 'unconfigured'`,
          `cancel 5 'unconfigured'`,
          `start 6 'items'`,
          `end 6 'items'`,
        ]);
        app.assertAt('items', 'after the failed redirect');
        assert.deepStrictEqual(app.unhandledRejections, [], 'only the caller of load() receives the error');
      });
    });

    it('guard of a child page, entered through the context router of its parent', async function () {
      await withApp({ guards: { detail: () => 'unconfigured' } }, async app => {
        await app.router.load('workspace/panel');
        app.events.length = 0;

        await assert.rejects(() => app.workspace().load('detail'), /AUR3401.+unconfigured/);
        await app.settle();

        assert.deepStrictEqual(app.guardCalls, ['detail'], 'the guard is entered once');
        assert.deepStrictEqual(app.events, [
          `start 3 'detail'`,
          `cancel 3 'detail'`,
          `start 4 'unconfigured'`,
          `cancel 4 'unconfigured'`,
          `start 5 'workspace/panel'`,
          `end 5 'workspace/panel'`,
        ]);
        app.assertAt('workspace/panel', 'after the failed redirect');
        assert.deepStrictEqual(app.unhandledRejections, [], 'only the caller of load() receives the error');

        assert.strictEqual(await app.workspace().load('summary'), true, 'the following navigation');
        app.assertAt('workspace/summary', 'after the following navigation');
      });
    });

    it('guard of a child page whose parent is loaded by the same navigation', async function () {
      await withApp({ guards: { detail: () => 'unconfigured' } }, async app => {
        await app.router.load('items');
        app.events.length = 0;

        // This guard is entered when its parent has already taken the place of the last committed page.
        await assert.rejects(() => app.router.load('workspace/detail'), /AUR3401.+unconfigured/);
        await app.settle();

        assert.deepStrictEqual(app.guardCalls, ['detail'], 'the guard is entered once');
        assert.deepStrictEqual(app.events, [
          `start 3 'workspace/detail'`,
          `cancel 3 'workspace/detail'`,
          `start 4 'unconfigured'`,
          `cancel 4 'unconfigured'`,
          `start 5 'items'`,
          `end 5 'items'`,
        ]);
        app.assertAt('items', 'after the failed redirect');
        assert.deepStrictEqual(app.unhandledRejections, [], 'only the caller of load() receives the error');

        assert.strictEqual(await app.router.load('workspace/panel'), true, 'the following navigation');
        app.assertAt('workspace/panel', 'after the following navigation');
      });
    });

    it('navigation started by a link', async function () {
      await withApp({ guards: { reports: () => 'unconfigured' } }, async app => {
        await app.router.load('items');
        app.events.length = 0;

        // Nothing awaits the navigation that a link starts, so its failure is not asserted here.
        app.host.querySelector('a')!.click();
        await app.settle();

        assert.deepStrictEqual(app.guardCalls, ['reports'], 'the guard is entered once');
        assert.deepStrictEqual(app.events, [
          `start 3 'reports'`,
          `cancel 3 'reports'`,
          `start 4 'unconfigured'`,
          `cancel 4 'unconfigured'`,
          `start 5 'items'`,
          `end 5 'items'`,
        ]);
        app.assertAt('items', 'after the failed redirect');

        assert.strictEqual(await app.router.load('settings'), true, 'the following navigation');
        app.assertAt('settings', 'after the following navigation');
      });
    });

    // Browser only, like the other specs that go back in history: outside of a browser, the document has no address
    // from which the mocked history could tell the router which route to go back to.
    (isNode() ? it.skip : it)('navigation started by the Back button', async function () {
      let entered = 0;
      await withApp({ guards: { reports: () => ++entered === 1 ? true : 'unconfigured' } }, async app => {
        await app.router.load('reports');
        await app.router.load('items');
        app.events.length = 0;

        // Nothing awaits this navigation either.
        app.location.back();
        await app.settle();

        assert.deepStrictEqual(app.guardCalls, ['reports', 'reports'], 'the guard is entered once per navigation');
        assert.deepStrictEqual(app.events, [
          `start 4 'reports'`,
          `cancel 4 'reports'`,
          `start 5 'unconfigured'`,
          `cancel 5 'unconfigured'`,
          `start 6 'items'`,
          `end 6 'items'`,
        ]);
        app.assertAt('items', 'after the failed redirect');

        assert.strictEqual(await app.router.load('settings'), true, 'the following navigation');
        app.assertAt('settings', 'after the following navigation');
      });
    });

    for (const restorePreviousRouteTreeOnError of [true, false]) {
      it(`first navigation of the application - restorePreviousRouteTreeOnError: ${restorePreviousRouteTreeOnError}`, async function () {
        await withApp({ guards: { reports: () => 'unconfigured' }, url: '/reports', restorePreviousRouteTreeOnError }, async app => {
          assert.match(String(app.startError), /AUR3401.+unconfigured/, 'starting the application fails with the error');
          await app.settle();

          assert.deepStrictEqual(app.guardCalls, ['reports'], 'the guard is entered once');
          assert.deepStrictEqual(app.events, [
            `start 1 'reports'`,
            `cancel 1 'reports'`,
            `start 2 'unconfigured'`,
            `cancel 2 'unconfigured'`, // there is no committed page to restore
          ]);
          assert.html.textContent(app.host, '', 'no page is rendered');
          assert.match(app.location.path, /\/reports$/, 'the address is not changed');
          assert.strictEqual(app.router.isNavigating, false, 'isNavigating');
          assert.deepStrictEqual(app.unhandledRejections, [], 'only the application start receives the error');
        });
      });
    }
  });

  /**
   * An object that a guard returns names a route of the root: by its id, or by its component. The route is looked up
   * when the guard has answered. Where the root has no such route, the navigation that asked the guard ends there,
   * the way it ends for a path that names no route: no navigation to what the guard named starts in between.
   */
  describe('a canLoad result that names no route fails the navigation once', function () {
    for (const useHash of [false, true]) {
      describe(useHash ? 'hash mode' : 'history mode', function () {
        /**
         * Leaves the `items` page for the guarded `reports` page, and asserts that this fails once: the router is back
         * on `items` afterwards, and can be used.
         */
        async function assertFailsOnce(app: App): Promise<void> {
          await app.router.load('items');
          app.events.length = 0;

          await assert.rejects(() => app.router.load('reports'), /AUR3405.+unconfigured/);
          await app.settle();

          assert.deepStrictEqual(app.guardCalls, ['reports'], 'the guard is entered once');
          assert.deepStrictEqual(app.events, [
            `start 3 'reports'`,
            `cancel 3 'reports'`, // what the guard names is no route
            `start 4 'items'`, // the last committed page is restored
            `end 4 'items'`,
          ]);
          app.assertAt('items', 'after the failed redirect');
          assert.deepStrictEqual(app.unhandledRejections, [], 'only the caller of load() receives the error');

          assert.strictEqual(await app.router.load('settings'), true, 'the following navigation');
          app.assertAt('settings', 'after the following navigation');
        }

        for (const restorePreviousRouteTreeOnError of [true, false]) {
          for (const [hooks, hook] of hookKinds) {
            it(`${hook} returns an object - restorePreviousRouteTreeOnError: ${restorePreviousRouteTreeOnError}`, async function () {
              await withApp({ guards: { reports: () => ({ route: 'unconfigured' }) }, hooks, restorePreviousRouteTreeOnError, useHash }, assertFailsOnce);
            });
          }
        }

        for (const [result, guard] of [
          ['an array with an object', () => [{ route: 'unconfigured' }]],
          ['a promise for an object', () => Promise.resolve({ route: 'unconfigured' })],
        ] as [string, Guard][]) {
          it(`canLoad returns ${result}`, async function () {
            await withApp({ guards: { reports: guard }, useHash }, assertFailsOnce);
          });
        }

        it('guard that would allow a second attempt is not asked again', async function () {
          let entered = 0;
          await withApp({ guards: { reports: () => ++entered === 1 ? { route: 'unconfigured' } : true }, useHash }, assertFailsOnce);
        });

        it('the guard is asked again by the next navigation to its page', async function () {
          let entered = 0;
          await withApp({ guards: { reports: () => ++entered === 1 ? { route: 'unconfigured' } : { route: 'settings' } }, useHash }, async app => {
            await assertFailsOnce(app);

            assert.strictEqual(await app.router.load('reports'), true);
            await app.settle();

            assert.deepStrictEqual(app.guardCalls, ['reports', 'reports']);
            app.assertAt('settings', 'after the redirect');
          });
        });

        it('redirect chain through a second guard', async function () {
          await withApp({ guards: { reports: () => 'settings', settings: () => ({ route: 'unconfigured' }) }, useHash }, async app => {
            await app.router.load('items');
            app.events.length = 0;

            await assert.rejects(() => app.router.load('reports'), /AUR3405.+unconfigured/);
            await app.settle();

            assert.deepStrictEqual(app.guardCalls, ['reports', 'settings'], 'each guard is entered once');
            assert.deepStrictEqual(app.events, [
              `start 3 'reports'`,
              `cancel 3 'reports'`,
              `start 4 'settings'`,
              `cancel 4 'settings'`,
              `start 5 'items'`,
              `end 5 'items'`,
            ]);
            app.assertAt('items', 'after the failed redirect');
            assert.deepStrictEqual(app.unhandledRejections, [], 'only the caller of load() receives the error');
          });
        });

        it('guard of a child page: its object names a route of the root, and none of the parent of the page', async function () {
          // `summary` is a page of the workspace, next to the guarded page. The root has no route with that id.
          await withApp({ guards: { detail: () => ({ route: 'summary' }) }, useHash }, async app => {
            await app.router.load('workspace/panel');
            app.events.length = 0;

            await assert.rejects(() => app.workspace().load('detail'), /AUR3405: No route has the route id 'summary'\. Searched: 'app-root'/);
            await app.settle();

            assert.deepStrictEqual(app.guardCalls, ['detail'], 'the guard is entered once');
            assert.deepStrictEqual(app.events, [
              `start 3 'detail'`,
              `cancel 3 'detail'`,
              `start 4 'workspace/panel'`,
              `end 4 'workspace/panel'`,
            ]);
            app.assertAt('workspace/panel', 'after the failed redirect');

            assert.strictEqual(await app.workspace().load('summary'), true, 'the following navigation');
            app.assertAt('workspace/summary', 'after the following navigation');
          });
        });

        it('guard of a child page whose parent is loaded by the same navigation', async function () {
          await withApp({ guards: { detail: () => ({ route: 'unconfigured' }) }, useHash }, async app => {
            await app.router.load('items');
            app.events.length = 0;

            // This guard is entered when its parent has already taken the place of the last committed page.
            await assert.rejects(() => app.router.load('workspace/detail'), /AUR3405.+unconfigured/);
            await app.settle();

            assert.deepStrictEqual(app.guardCalls, ['detail'], 'the guard is entered once');
            assert.deepStrictEqual(app.events, [
              `start 3 'workspace/detail'`,
              `cancel 3 'workspace/detail'`,
              `start 4 'items'`,
              `end 4 'items'`,
            ]);
            app.assertAt('items', 'after the failed redirect');
            assert.deepStrictEqual(app.unhandledRejections, [], 'only the caller of load() receives the error');

            assert.strictEqual(await app.router.load('workspace/panel'), true, 'the following navigation');
            app.assertAt('workspace/panel', 'after the following navigation');
          });
        });

        it('navigation started by a link', async function () {
          await withApp({ guards: { reports: () => ({ route: 'unconfigured' }) }, useHash }, async app => {
            await app.router.load('items');
            app.events.length = 0;

            app.host.querySelector('a')!.click();
            await app.settle();

            assert.deepStrictEqual(app.guardCalls, ['reports'], 'the guard is entered once');
            assert.deepStrictEqual(app.events, [
              `start 3 'reports'`,
              `cancel 3 'reports'`,
              `start 4 'items'`,
              `end 4 'items'`,
            ]);
            app.assertAt('items', 'after the failed redirect');
            // Nothing awaits the navigation that a link starts. The router has logged its failure.
            assert.deepStrictEqual(app.unhandledRejections, [], 'the click leaves nothing unhandled');

            assert.strictEqual(await app.router.load('settings'), true, 'the following navigation');
            app.assertAt('settings', 'after the following navigation');
          });
        });

        for (const legacyUrlSyntax of [false, true]) {
          for (const restorePreviousRouteTreeOnError of [true, false]) {
            it(`first navigation of the application${legacyUrlSyntax ? ', with LegacyUrlSyntax' : ''} - restorePreviousRouteTreeOnError: ${restorePreviousRouteTreeOnError}`, async function () {
              const url = useHash ? '/#/reports' : '/reports';
              await withApp({ guards: { reports: () => ({ route: 'unconfigured' }) }, url, restorePreviousRouteTreeOnError, useHash, legacyUrlSyntax }, async app => {
                assert.match(String(app.startError), /AUR3405.+unconfigured/, 'starting the application fails with the error');
                await app.settle();

                // What a guard names is not what the address said: the address is not read in another way for it.
                assert.deepStrictEqual(app.guardCalls, ['reports'], 'the guard is entered once');
                assert.deepStrictEqual(app.events, [
                  `start 1 'reports'`,
                  `cancel 1 'reports'`, // there is no committed page to restore
                ]);
                assert.html.textContent(app.host, '', 'no page is rendered');
                assert.match(app.location.path, /\/reports$/, 'the address is not changed');
                assert.strictEqual(app.router.isNavigating, false, 'isNavigating');
                assert.deepStrictEqual(app.unhandledRejections, [], 'only the application start receives the error');
              });
            });
          }
        }
      });
    }
  });

  describe('a canLoad redirect to a page that fails to load fails the navigation once', function () {
    for (const restorePreviousRouteTreeOnError of [true, false]) {
      it(`restorePreviousRouteTreeOnError: ${restorePreviousRouteTreeOnError}`, async function () {
        await withApp({ guards: { reports: () => 'broken' }, restorePreviousRouteTreeOnError }, async app => {
          await app.router.load('items');
          app.events.length = 0;

          await assert.rejects(() => app.router.load('reports'), /the broken page cannot load/);
          await app.settle();

          assert.deepStrictEqual(app.guardCalls, ['reports'], 'the guard is entered once');
          assert.deepStrictEqual(app.events, [
            `start 3 'reports'`,
            `cancel 3 'reports'`,
            `start 4 'broken'`,
            `error 4 'broken'`,
            // Only with the option, the router goes on to restore the last committed page.
            ...(restorePreviousRouteTreeOnError ? [`cancel 4 'broken'`, `start 5 'items'`, `end 5 'items'`] : []),
          ]);
          app.assertAt('items', 'after the failed redirect');
          assert.deepStrictEqual(app.unhandledRejections, [], 'only the caller of load() receives the error');

          assert.strictEqual(await app.router.load('settings'), true, 'the following navigation');
          app.assertAt('settings', 'after the following navigation');
        });
      });
    }
  });

  describe('a canLoad hook keeps deciding the navigation', function () {
    it('returns true', async function () {
      await withApp({ guards: { reports: () => true } }, async app => {
        await app.router.load('items');
        app.events.length = 0;

        assert.strictEqual(await app.router.load('reports'), true);

        assert.deepStrictEqual(app.guardCalls, ['reports']);
        assert.deepStrictEqual(app.events, [`start 3 'reports'`, `end 3 'reports'`]);
        app.assertAt('reports', 'after the navigation');
      });
    });

    it('returns false', async function () {
      await withApp({ guards: { reports: () => false } }, async app => {
        await app.router.load('items');
        app.events.length = 0;

        assert.strictEqual(await app.router.load('reports'), false);

        assert.deepStrictEqual(app.guardCalls, ['reports']);
        assert.deepStrictEqual(app.events, [`start 3 'reports'`, `cancel 3 'reports'`]);
        app.assertAt('items', 'after the cancelled navigation');

        assert.strictEqual(await app.router.load('settings'), true, 'the following navigation');
        app.assertAt('settings', 'after the following navigation');
      });
    });

    for (const restorePreviousRouteTreeOnError of [true, false]) {
      for (const [hooks, hook] of hookKinds) {
        it(`${hook} returns the path of another page - restorePreviousRouteTreeOnError: ${restorePreviousRouteTreeOnError}`, async function () {
          await withApp({ guards: { reports: () => 'settings' }, hooks, restorePreviousRouteTreeOnError }, async app => {
            await app.router.load('items');
            app.events.length = 0;

            assert.strictEqual(await app.router.load('reports'), true);
            await app.settle();

            assert.deepStrictEqual(app.guardCalls, ['reports']);
            assert.deepStrictEqual(app.events, [
              `start 3 'reports'`,
              `cancel 3 'reports'`,
              `start 4 'settings'`,
              `end 4 'settings'`,
            ]);
            app.assertAt('settings', 'after the redirect');
            assert.deepStrictEqual(app.unhandledRejections, []);
          });
        });
      }
    }

    it('returns a viewport instruction for another page', async function () {
      await withApp({ guards: { reports: () => ({ component: 'settings' }) } }, async app => {
        await app.router.load('items');
        app.events.length = 0;

        assert.strictEqual(await app.router.load('reports'), true);

        assert.deepStrictEqual(app.guardCalls, ['reports']);
        assert.deepStrictEqual(app.events, [
          `start 3 'reports'`,
          `cancel 3 'reports'`,
          `start 4 'settings'`,
          `end 4 'settings'`,
        ]);
        app.assertAt('settings', 'after the redirect');
      });
    });

    it('redirect chain through several guards that all resolve', async function () {
      await withApp({ guards: { reports: () => 'settings', settings: () => 'workspace/detail', detail: () => 'home' } }, async app => {
        await app.router.load('items');
        app.events.length = 0;

        assert.strictEqual(await app.router.load('reports'), true);
        await app.settle();

        assert.deepStrictEqual(app.guardCalls, ['reports', 'settings', 'detail']);
        assert.deepStrictEqual(app.events, [
          `start 3 'reports'`,
          `cancel 3 'reports'`,
          `start 4 'settings'`,
          `cancel 4 'settings'`,
          `start 5 'workspace/detail'`,
          `cancel 5 'workspace/detail'`,
          `start 6 'home'`,
          `end 6 'home'`,
        ]);
        app.assertAt('home', 'after the redirects');
        assert.deepStrictEqual(app.unhandledRejections, []);
      });
    });

    it('first navigation of the application is redirected', async function () {
      await withApp({ guards: { reports: () => 'settings' }, url: '/reports' }, async app => {
        assert.strictEqual(app.startError, void 0, 'the application starts');

        assert.deepStrictEqual(app.guardCalls, ['reports']);
        assert.deepStrictEqual(app.events, [
          `start 1 'reports'`,
          `cancel 1 'reports'`,
          `start 2 'settings'`,
          `end 2 'settings'`,
        ]);
        app.assertAt('settings', 'after the redirect');
      });
    });

    it('redirect to an unconfigured route renders the fallback', async function () {
      await withApp({ guards: { reports: () => 'unconfigured' }, fallback: 'not-found' }, async app => {
        await app.router.load('items');
        app.events.length = 0;

        assert.strictEqual(await app.router.load('reports'), true);
        await app.settle();

        assert.deepStrictEqual(app.guardCalls, ['reports']);
        assert.deepStrictEqual(app.events, [
          `start 3 'reports'`,
          `cancel 3 'reports'`,
          `start 4 'unconfigured'`,
          `end 4 'unconfigured'`,
        ]);
        app.assertAt('unconfigured', 'after the redirect', 'not-found');
        assert.deepStrictEqual(app.unhandledRejections, []);
      });
    });
  });

  describe('a navigation that fails without a guard restores the last committed page', function () {
    it('unconfigured route', async function () {
      await withApp({}, async app => {
        await app.router.load('items');
        app.events.length = 0;

        await assert.rejects(() => app.router.load('unconfigured'), /AUR3401.+unconfigured/);
        await app.settle();

        assert.deepStrictEqual(app.events, [
          `start 3 'unconfigured'`,
          `cancel 3 'unconfigured'`,
          `start 4 'items'`,
          `end 4 'items'`,
        ]);
        app.assertAt('items', 'after the failed navigation');
        assert.deepStrictEqual(app.unhandledRejections, []);
      });
    });

    it('page that fails to load', async function () {
      await withApp({}, async app => {
        await app.router.load('items');
        app.events.length = 0;

        await assert.rejects(() => app.router.load('broken'), /the broken page cannot load/);
        await app.settle();

        assert.deepStrictEqual(app.events, [
          `start 3 'broken'`,
          `error 3 'broken'`,
          `cancel 3 'broken'`,
          `start 4 'items'`,
          `end 4 'items'`,
        ]);
        app.assertAt('items', 'after the failed navigation');
        assert.deepStrictEqual(app.unhandledRejections, []);
      });
    });
  });
});
