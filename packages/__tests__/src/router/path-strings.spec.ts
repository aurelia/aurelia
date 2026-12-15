import { LogLevel, LoggerConfiguration, Registration, resolve } from '@aurelia/kernel';
import { FallbackFunction, IContextRouter, INavigationOptions, IRouter, IRouterEvents, ITypedNavigationInstruction_string, NavigationInstruction, Params, route, RouterConfiguration, RouteType } from '@aurelia/router';
import { Aurelia, CustomElement, customElement, IHistory, ILocation, IWindow } from '@aurelia/runtime-html';
import { assert, TestContext } from '@aurelia/testing';

/**
 * A string that an application hands to the router is a path: in code, in a link, as the result of a guard, in an
 * array, and in the address bar. Only `/`, `?` and `#` structure it. It is matched against the configured paths,
 * never against route ids, and no other character has a meaning.
 */
describe('router/path-strings.spec.ts', function () {
  const origin = 'https://example.test/';

  /**
   * What the router sees of a browser tab: the address bar with its session history, and the event of a Back step.
   * Every address goes through the platform's URL parser, as it does in a browser. The shared history mock can
   * neither be opened at an address nor raise its event under Node, and its addresses depend on the test runner.
   */
  class BrowserTab {
    public readonly document: { baseURI: string };
    private readonly entries: { url: URL; state: unknown }[];
    private index: number = 0;
    private listener: { handleEvent(event: object): void } | null = null;

    /**
     * @param base - The folder the application is deployed in, for example `app/`. It is what `<base href>` says.
     */
    public constructor(address: string, base: string) {
      this.document = { baseURI: `${origin}${base}` };
      this.entries = [{ url: new URL(address), state: null }];
    }

    public get href(): string { return this.entries[this.index].url.href; }
    public get pathname(): string { return this.entries[this.index].url.pathname; }
    public get search(): string { return this.entries[this.index].url.search; }
    public get hash(): string { return this.entries[this.index].url.hash; }

    public pushState(state: unknown, _title: string, url: string): void {
      this.entries.splice(++this.index, this.entries.length, { url: new URL(url, origin), state });
    }

    public replaceState(state: unknown, _title: string, url: string): void {
      this.entries[this.index] = { url: new URL(url, origin), state };
    }

    public back(): void {
      this.listener?.handleEvent({ state: this.entries[--this.index].state });
    }

    // The router listens to one event: `popstate`, or `hashchange` in hash mode.
    public addEventListener(_type: string, listener: { handleEvent(event: object): void }): void {
      this.listener = listener;
    }

    public removeEventListener(): void {
      this.listener = null;
    }
  }

  /** The error of a navigation that must not succeed, whether `load` throws it or rejects with it. */
  async function failure(navigate: () => unknown): Promise<Error> {
    try {
      await navigate();
    } catch (err) {
      return err as Error;
    }
    throw new Error('The navigation succeeded.');
  }

  function assertError(err: Error, code: string, text: string): void {
    assert.strictEqual(err.message.startsWith(`${code}:`), true, `expected ${code}, got: ${err.message}`);
    assert.strictEqual(err.message.includes(text), true, `expected '${text}' in: ${err.message}`);
  }

  const apps: Aurelia[] = [];
  afterEach(async function () {
    for (const au of apps.splice(0)) {
      if (au.isRunning) await au.stop(true);
    }
  });

  interface IStartOptions {
    /** The application path in the address bar when the tab opens the application. */
    at?: string;
    /** The folder the application is deployed in, for example `app/`. Empty for the root of the site. */
    base?: string;
    /** Whether the empty path has a route. Without one, the root viewport shows its `default`. */
    startPage?: boolean;
    /** Whether the route of the empty path is a layout with child routes of its own, instead of the start page. */
    layout?: boolean;
    /** The router option `useEagerLoading`: every route configuration is read when the application starts. */
    eager?: boolean;
    /** Whether route components are configured as factories, the way `() => import('./page')` is. */
    factories?: boolean;
    /** Markup in front of the root viewport, for example a link. */
    links?: string;
    /** The viewport markup of the root component. */
    viewports?: string;
    /** The viewport markup of the settings page. */
    settingsViewports?: string;
    /** The `fallback` of the root component. */
    fallback?: string | FallbackFunction;
    /** What the `canLoad` hook of the settings page returns instead of `true`. */
    settingsCanLoad?: string;
  }

  for (const useHash of [false, true]) {
    describe(useHash ? 'hash mode' : 'history mode', function () {
      /** The address of an application path, as the tab shows it and as a link renders it. */
      const address = (path: string, base: string = '') => `${origin}${base}${useHash ? '#/' : ''}${path}`;

      async function start({
        at = '',
        base = '',
        startPage = true,
        layout = false,
        eager = false,
        factories = false,
        links = '',
        viewports = '<au-viewport></au-viewport>',
        settingsViewports = '<au-viewport></au-viewport>',
        fallback,
        settingsCanLoad,
      }: IStartOptions = {}) {
        // Route configuration is cached per component class, so every application gets classes of its own.
        @customElement({ name: 'home-page', template: 'home' })
        class Home { }

        @customElement({ name: 'detail-page', template: 'detail [${values}]' })
        class Detail {
          public values: string = '';
          // The parameter values as the component receives them, in the order of the route's path.
          public loading(params: Params): void { this.values = Object.values(params).join('|'); }
        }

        @customElement({ name: 'archive-page', template: 'archive' })
        class Archive { }

        @customElement({ name: 'reports-page', template: 'reports' })
        class Reports { }

        @customElement({ name: 'overview-page', template: 'overview' })
        class Overview { }

        @customElement({ name: 'not-found-page', template: 'not found' })
        class NotFound { }

        @customElement({ name: 'account-page', template: 'account' })
        class Account { }

        @customElement({ name: 'tracking-page', template: 'tracking' })
        class Tracking { }

        @route({ routes: [{ id: 'cookies', path: 'tracking', component: Tracking }] })
        @customElement({ name: 'privacy-page', template: 'privacy <au-viewport></au-viewport>' })
        class Privacy { }

        @route({
          routes: [
            { id: 'profile', path: 'account', component: Account },
            { path: 'privacy', component: Privacy },
            { path: 'entries/:key', component: Detail },
          ],
        })
        @customElement({ name: 'settings-page', template: `settings ${settingsViewports}` })
        class Settings {
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          public canLoad(): boolean | string { return settingsCanLoad ?? true; }
        }

        @customElement({ name: 'inbox-page', template: 'inbox' })
        class Inbox { }

        // The path of a layout is empty, so the paths of its child routes start where its own path starts.
        @route({
          routes: [
            { path: '', component: Home },
            { id: 'drafts', path: 'inbox', component: Inbox },
            { path: 'notes/:key', component: Detail },
          ],
        })
        @customElement({ name: 'layout-page', template: 'layout <au-viewport></au-viewport>' })
        class Layout { }

        // A factory is only called when its route is matched, so the router knows the path but not yet the component.
        const component = (type: RouteType): RouteType => factories
          ? (() => Promise.resolve({ default: type })) as unknown as RouteType
          : type;

        @route({
          // The configuration is validated key by key, so the key is only present with a value.
          ...(fallback === void 0 ? {} : { fallback }),
          routes: [
            ...(startPage ? [{ path: '', component: layout ? Layout : Home }] : []),
            { path: 'items/:key', component: component(Detail) },
            { path: 'pair/:first/:second?', component: Detail },
            { path: 'files/*rest', component: Detail },
            // The word `reports` is the id of one route and the path of another one.
            { id: 'reports', path: 'archive', component: Archive },
            { id: 'reports-page', path: 'reports', component: component(Reports) },
            // The id `summary` is no route's path.
            { id: 'summary', path: 'overview', component: Overview },
            { id: 'missing', path: 'not-found', component: NotFound },
            { path: 'settings', component: component(Settings) },
            { path: 'old-reports', redirectTo: 'reports' },
            { path: 'old-items/:key{{^(\\d+|new)$}}', redirectTo: 'items/:key' },
            { path: 'old-pair/:first/:second', redirectTo: 'pair/:second/:first' },
            { path: 'old-optional/:first?/end', redirectTo: 'pair/:first?/end' },
            { path: 'old-literal', redirectTo: 'items/a+b' },
            { path: 'old-fixed/:key', redirectTo: 'pair/all/:key' },
          ],
        })
        @customElement({ name: 'app-root', template: `${links}${viewports}` })
        class App { }

        const ctx = TestContext.create();
        const { container } = ctx;
        const tab = new BrowserTab(address(at, base), base);
        container.register(
          LoggerConfiguration.create({ level: LogLevel.fatal }),
          RouterConfiguration.customize({ useUrlFragmentHash: useHash, useEagerLoading: eager, activeClass: 'active' }),
          Registration.instance(IWindow, tab),
          Registration.instance(IHistory, tab),
          Registration.instance(ILocation, tab),
        );

        const host = ctx.createElement('div');
        const au = new Aurelia(container);
        apps.push(au);
        await au.app({ component: App, host }).start();

        const events = container.get(IRouterEvents);
        return {
          host,
          tab,
          router: container.get(IRouter),
          /** The router of the settings page, which resolves relative paths in that page's routes. */
          settingsRouter: () => CustomElement.for<Settings>(host.querySelector('settings-page')!).viewModel.contextRouter,
          /** Runs what a user does (a click, a Back step) and waits until the router has finished the navigation. */
          navigated: (act: () => void) => new Promise<void>(done => {
            const subscription = events.subscribe('au:router:navigation-end', () => {
              subscription.dispose();
              done();
            });
            act();
          }),
        };
      }

      // Each of these characters was syntax in a string: `@` named a viewport, `+` separated siblings, `(` and `)`
      // enclosed parameters, and `!`, `'` and `~` were reserved.
      for (const key of ['item@example.org', 'a+b', 'f(x)~it\'s!']) {
        describe(`the parameter value ${key}`, function () {
          it('reaches the component from router.load', async function () {
            const { host, tab, router } = await start();

            assert.strictEqual(await router.load(`items/${key}`), true);

            assert.html.textContent(host, `detail [${key}]`);
            assert.strictEqual(tab.href, address(`items/${key}`));
          });

          it('reaches the component from an array element', async function () {
            const { host, tab, router } = await start();

            assert.strictEqual(await router.load([`items/${key}`]), true);

            assert.html.textContent(host, `detail [${key}]`);
            assert.strictEqual(tab.href, address(`items/${key}`));
          });

          for (const attribute of ['load', 'href']) {
            it(`reaches the component from the ${attribute} attribute`, async function () {
              const { host, tab, navigated } = await start({ links: `<a ${attribute}="items/${key}"></a>` });
              const link = host.querySelector('a')!;
              assert.strictEqual(link.getAttribute('href'), address(`items/${key}`), 'rendered href');

              await navigated(() => link.click());

              assert.html.textContent(host, `detail [${key}]`);
              assert.strictEqual(tab.href, address(`items/${key}`));
            });
          }

          it('reaches the component when the application is opened at the address', async function () {
            const { host, tab } = await start({ at: `items/${key}` });

            assert.html.textContent(host, `detail [${key}]`);
            assert.strictEqual(tab.href, address(`items/${key}`));
          });

          it('reaches the component again with Back', async function () {
            const { host, tab, router, navigated } = await start();
            await router.load(`items/${key}`);
            await router.load('overview');
            assert.html.textContent(host, 'overview');

            await navigated(() => tab.back());

            assert.html.textContent(host, `detail [${key}]`);
            assert.strictEqual(tab.href, address(`items/${key}`));
          });
        });
      }

      describe('a parameter value arrives as it was written', function () {
        // One character at a time: those of the legacy URL syntax and the two that mark a parameter in a route path.
        // Then percent-encoded text, a space, and text outside ASCII.
        for (const [written, received] of [
          ...Array.from('+@()!,;\'~&=:*', character => [`x${character}y`, `x${character}y`]),
          ['50%25', '50%'],
          ['x%2Fy', 'x/y'],
          ['x y', 'x y'],
          ['café', 'café'],
          ['日本', '日本'],
        ]) {
          it(`items/${written} passes ${received}`, async function () {
            const { host, tab, router } = await start();

            assert.strictEqual(await router.load(`items/${written}`), true);

            assert.html.textContent(host, `detail [${received}]`);
            // The tab keeps the address as a browser does: a space and text outside ASCII are percent-encoded.
            assert.strictEqual(tab.href, new URL(address(`items/${written}`)).href);
          });
        }

        it('in every parameter of a path with several parameters', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('pair/x@y'), true);
          assert.html.textContent(host, 'detail [x@y|]', 'without the optional parameter');

          assert.strictEqual(await router.load('pair/x@y/z+(1)'), true);
          assert.html.textContent(host, 'detail [x@y|z+(1)]');
          assert.strictEqual(tab.href, address('pair/x@y/z+(1)'));
        });

        it('in a parameter that takes the rest of the path', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('files/a+b/c@d/e(1).txt'), true);

          assert.html.textContent(host, 'detail [a+b/c@d/e(1).txt]');
          assert.strictEqual(tab.href, address('files/a+b/c@d/e(1).txt'));
        });

        it('in a path relative to a routed component, from a link of that component and from its code', async function () {
          const { host, tab, router, settingsRouter, navigated } = await start({
            settingsViewports: '<a load="entries/x@y"></a><au-viewport></au-viewport>',
          });
          await router.load('settings');
          const link = host.querySelector('a')!;
          assert.strictEqual(link.getAttribute('href'), address('settings/entries/x@y'), 'rendered href');

          await navigated(() => link.click());
          assert.html.textContent(host, 'settings detail [x@y]');
          assert.strictEqual(tab.href, address('settings/entries/x@y'));

          assert.strictEqual(await settingsRouter().load('entries/a+b'), true);
          assert.html.textContent(host, 'settings detail [a+b]');
          assert.strictEqual(tab.href, address('settings/entries/a+b'));
        });

        it('in a string returned by canLoad', async function () {
          const { host, tab, router } = await start({ settingsCanLoad: 'items/x@y+z' });

          await router.load('settings');

          assert.html.textContent(host, 'detail [x@y+z]');
          assert.strictEqual(tab.href, address('items/x@y+z'));
        });

        it('in each element of an array for two viewports', async function () {
          const { host, router } = await start({ viewports: '<au-viewport></au-viewport><au-viewport default.bind="null"></au-viewport>' });

          assert.strictEqual(await router.load(['items/a+b', 'items/c@d']), true);

          assert.html.textContent(host, 'detail [a+b]detail [c@d]');
        });

        it('in a viewport default', async function () {
          const { host, tab } = await start({ startPage: false, viewports: '<au-viewport default="items/x@y+z"></au-viewport>' });

          assert.html.textContent(host, 'detail [x@y+z]');
          assert.strictEqual(tab.href, address('items/x@y+z'));
        });

        if (useHash) {
          it('in a string that starts with #/', async function () {
            const { host, tab, router } = await start();

            assert.strictEqual(await router.load('#/items/x@y+z'), true);

            assert.html.textContent(host, 'detail [x@y+z]');
            assert.strictEqual(tab.href, address('items/x@y+z'));
          });
        }
      });

      // The same rules under the configurations that change how a path gets to the route recognizer.
      for (const [configuration, options] of [
        ['the application deployed in a folder', { base: 'app/' }],
        ['useEagerLoading', { eager: true }],
        ['route components given as factories', { factories: true }],
      ] as [string, IStartOptions][]) {
        describe(`with ${configuration}`, function () {
          const base = options.base;
          const key = 'x@y+z';

          it('a parameter value with characters of the legacy URL syntax reaches the component from router.load, and again with Back', async function () {
            const { host, tab, router, navigated } = await start(options);

            assert.strictEqual(await router.load(`items/${key}`), true);
            assert.html.textContent(host, `detail [${key}]`);
            assert.strictEqual(tab.href, address(`items/${key}`, base));

            await router.load('overview');
            await navigated(() => tab.back());

            assert.html.textContent(host, `detail [${key}]`);
            assert.strictEqual(tab.href, address(`items/${key}`, base));
          });

          it('a link renders the address of its path and leads to the component', async function () {
            const { host, tab, navigated } = await start({ ...options, links: `<a load="items/${key}"></a>` });
            const link = host.querySelector('a')!;
            assert.strictEqual(link.getAttribute('href'), address(`items/${key}`, base), 'rendered href');

            await navigated(() => link.click());

            assert.html.textContent(host, `detail [${key}]`);
            assert.strictEqual(tab.href, address(`items/${key}`, base));
          });

          it('the address opens the component', async function () {
            const { host, tab } = await start({ ...options, at: `items/${key}` });

            assert.html.textContent(host, `detail [${key}]`);
            assert.strictEqual(tab.href, address(`items/${key}`, base));
          });

          it('a path wins over a route id, and an id alone is an unknown route at every level', async function () {
            const { host, tab, router } = await start(options);

            assert.strictEqual(await router.load('reports'), true);
            assert.html.textContent(host, 'reports');
            assert.strictEqual(tab.href, address('reports', base));

            assertError(await failure(() => router.load('summary')), 'AUR3401', 'summary');
            assertError(await failure(() => router.load('settings/profile')), 'AUR3401', 'profile');
            assertError(await failure(() => router.load('settings/privacy/cookies')), 'AUR3401', 'cookies');
            assert.html.textContent(host, 'reports');
          });

          it('a route with child routes opens by its own path and by the path of a child', async function () {
            const { host, tab, router } = await start(options);

            assert.strictEqual(await router.load('settings'), true);
            assert.html.textContent(host, 'settings');
            assert.strictEqual(tab.href, address('settings', base));

            assert.strictEqual(await router.load('settings/privacy'), true);
            assert.html.textContent(host, 'settings privacy');

            assert.strictEqual(await router.load('settings/privacy/tracking'), true);
            assert.html.textContent(host, 'settings privacy tracking');
            assert.strictEqual(tab.href, address('settings/privacy/tracking', base));
          });

          it('the address of a route with child routes opens it', async function () {
            const { host, tab } = await start({ ...options, at: 'settings' });

            assert.html.textContent(host, 'settings');
            assert.strictEqual(tab.href, address('settings', base));
          });
        });
      }

      describe('a layout with the empty path', function () {
        it('the paths of its child routes start at the application root, also when they have a parameter', async function () {
          const { host, tab, router } = await start({ layout: true });
          assert.html.textContent(host, 'layout home');

          assert.strictEqual(await router.load('inbox'), true);
          assert.html.textContent(host, 'layout inbox');
          assert.strictEqual(tab.href, address('inbox'));

          assert.strictEqual(await router.load('notes/x@y+z'), true);
          assert.html.textContent(host, 'layout detail [x@y+z]');
          assert.strictEqual(tab.href, address('notes/x@y+z'));
        });

        it('the address of a child route opens it', async function () {
          const { host, tab } = await start({ layout: true, at: 'notes/x@y+z' });

          assert.html.textContent(host, 'layout detail [x@y+z]');
          assert.strictEqual(tab.href, address('notes/x@y+z'));
        });

        it('the id of a child route is not found', async function () {
          const { host, router } = await start({ layout: true });

          assertError(await failure(() => router.load('drafts')), 'AUR3401', 'drafts');

          assert.html.textContent(host, 'layout home');
        });
      });

      describe('a route id is not a path', function () {
        for (const path of ['/reports', 'reports']) {
          it(`router.load('${path}') shows the route whose path is reports`, async function () {
            const { host, tab, router } = await start();

            assert.strictEqual(await router.load(path), true);

            assert.html.textContent(host, 'reports');
            assert.strictEqual(tab.href, address('reports'));
          });
        }

        it('the address reports opens the route whose path is reports', async function () {
          const { host, tab } = await start({ at: 'reports' });

          assert.html.textContent(host, 'reports');
          assert.strictEqual(tab.href, address('reports'));
        });

        for (const attribute of ['load', 'href']) {
          it(`${attribute}="reports" leads to the route whose path is reports`, async function () {
            const { host, tab, navigated } = await start({ links: `<a ${attribute}="reports"></a>` });

            await navigated(() => host.querySelector('a')!.click());

            assert.html.textContent(host, 'reports');
            assert.strictEqual(tab.href, address('reports'));
          });
        }

        it('a string returned by canLoad redirects to the route whose path it is', async function () {
          const { host, tab, router } = await start({ settingsCanLoad: 'reports' });

          await router.load('settings');

          assert.html.textContent(host, 'reports');
          assert.strictEqual(tab.href, address('reports'));
        });

        for (const [form, instruction] of [['a string', 'summary'], ['an array element', ['summary']]] as const) {
          it(`${form} that is only a route id is an unknown route`, async function () {
            const { host, tab, router } = await start();

            const err = await failure(() => router.load(instruction as NavigationInstruction));

            assertError(err, 'AUR3401', 'summary');
            assert.html.textContent(host, 'home');
            assert.strictEqual(tab.href, address(''));
          });
        }

        it('a string that is only a route id gets the fallback, which itself may be given as a route id', async function () {
          const { host, tab, router } = await start({ fallback: 'missing' });

          assert.strictEqual(await router.load('summary'), true);

          assert.html.textContent(host, 'not found');
          assert.strictEqual(tab.href, address('summary'));
        });

        // The fallback is given once as a route id and once as a path.
        for (const fallback of ['missing', 'not-found']) {
          it(`an unknown path of several segments gets the fallback ${fallback} and stays in the address as a whole`, async function () {
            const { host, tab, router } = await start({ fallback });

            assert.strictEqual(await router.load('nowhere/at/all'), true);

            assert.html.textContent(host, 'not found');
            assert.strictEqual(tab.href, address('nowhere/at/all'));
          });
        }

        it('a fallback function gets an unknown path of several segments as one path, without children, also below a route', async function () {
          @customElement({ name: 'lost-page', template: 'lost' })
          class Lost { }
          const asked: [path: string, children: number][] = [];
          const { host, router, settingsRouter } = await start({
            fallback: instruction => {
              asked.push([(instruction.component as ITypedNavigationInstruction_string).value, instruction.children?.length ?? 0]);
              return Lost;
            },
          });

          assert.strictEqual(await router.load('nowhere/at/all'), true);
          assert.html.textContent(host, 'lost');

          // The settings page inherits the fallback of the root.
          assert.strictEqual(await router.load('settings'), true);
          assert.strictEqual(await settingsRouter().load('nowhere/account'), true);
          assert.html.textContent(host, 'settings lost');

          assert.deepStrictEqual(asked, [['nowhere/at/all', 0], ['nowhere/account', 0]]);
        });

        it('an unknown address gets the fallback and stays as it is, also when Back returns to it', async function () {
          const { host, tab, router, navigated } = await start({ at: 'nowhere/at/all', fallback: 'missing' });
          assert.html.textContent(host, 'not found');
          assert.strictEqual(tab.href, address('nowhere/at/all'));

          await router.load('overview');
          await navigated(() => tab.back());

          assert.html.textContent(host, 'not found');
          assert.strictEqual(tab.href, address('nowhere/at/all'));
        });

        // What a matched route leaves of a path is a path as well, at every level.
        for (const [byId, byPath, shown] of [
          ['settings/profile', 'settings/account', 'settings account'],
          ['settings/privacy/cookies', 'settings/privacy/tracking', 'settings privacy tracking'],
        ]) {
          it(`${byId} does not reach the child route with that id`, async function () {
            const { host, router } = await start();

            const err = await failure(() => router.load(byId));

            assertError(err, 'AUR3401', byId.slice(byId.lastIndexOf('/') + 1));
            assert.strictEqual(await router.load(byPath), true);
            assert.html.textContent(host, shown);
          });
        }
      });

      // A string is a path. An object names a route: what stands under its component, and each of its children, is an
      // id, and is never read as a path, not even in part.
      describe('an instruction object is not a path', function () {
        it('its component and its children are route ids, and a path in their place names no route', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load({ component: 'reports' }), true);
          assert.html.textContent(host, 'archive', 'the route whose id is reports');

          assert.strictEqual(await router.load({ component: 'settings', children: ['profile'] }), true);
          assert.html.textContent(host, 'settings account', 'a child given by its id');

          // No route has the whole text as its route id. The call fails before a navigation starts, and the error says
          // how the text is written as a path.
          const err = await failure(() => router.load({ component: 'settings/privacy/cookies' }));
          assertError(err, 'AUR3405', 'No route has the route id \'settings/privacy/cookies\'.');
          assertError(err, 'AUR3405', '\'settings/privacy/cookies\' looks like a path, and \'route\' takes a route id or a component. Use a path (load="/settings/privacy/cookies" in a template, \'/settings/privacy/cookies\' in code).');
          assert.html.textContent(host, 'settings account', 'the page stays');
          assert.strictEqual(tab.href, address('settings/account'));
        });
      });

      describe('configuration keeps its own lookup', function () {
        it('a viewport default may be a route id', async function () {
          const { host, tab } = await start({ startPage: false, viewports: '<au-viewport default="summary"></au-viewport>' });

          assert.html.textContent(host, 'overview');
          assert.strictEqual(tab.href, address('overview'));
        });

        // The word `reports` is one route's id and another route's path: the two configuration strings differ on it.
        it('a viewport default prefers the route with that path over the route with that id', async function () {
          const { host, tab } = await start({ startPage: false, viewports: '<au-viewport default="reports"></au-viewport>' });

          assert.html.textContent(host, 'reports');
          assert.strictEqual(tab.href, address('reports'));
        });

        it('a fallback prefers the route with that id over the route with that path', async function () {
          const { host, tab, router } = await start({ fallback: 'reports' });

          assert.strictEqual(await router.load('nowhere'), true);

          assert.html.textContent(host, 'archive');
          assert.strictEqual(tab.href, address('nowhere'));
        });

        it('a viewport default may name a child route by its id', async function () {
          const { host, tab } = await start({ startPage: false, viewports: '<au-viewport default="settings/profile"></au-viewport>' });

          assert.html.textContent(host, 'settings account');
          assert.strictEqual(tab.href, address('settings/account'));
        });

        it('the viewport default of a routed component may be a route id, also when that component stays', async function () {
          const { host, router } = await start({ settingsViewports: '<au-viewport default="profile"></au-viewport>' });

          await router.load('settings');
          assert.html.textContent(host, 'settings account', 'the settings page is loaded');

          await router.load('settings/privacy');
          assert.html.textContent(host, 'settings privacy');

          await router.load('settings');
          assert.html.textContent(host, 'settings account', 'the settings page is kept');
        });

        it('redirectTo is a path of the same route table', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('old-reports'), true);

          assert.html.textContent(host, 'reports');
          assert.strictEqual(tab.href, address('reports'));
        });

        it('a route with a constrained parameter passes the parameter on to its redirect', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('old-items/12'), true);

          assert.html.textContent(host, 'detail [12]');
          assert.strictEqual(tab.href, address('items/12'));
        });

        it('redirectTo moves parameter values to other positions, whatever their text', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('old-pair/x@y/z+(1)'), true);

          assert.html.textContent(host, 'detail [z+(1)|x@y]');
          assert.strictEqual(tab.href, address('pair/z+(1)/x@y'));
        });

        it('what follows an optional parameter of redirectTo is kept, with and without a value', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('old-optional/7/end'), true);
          assert.html.textContent(host, 'detail [7|end]');
          assert.strictEqual(tab.href, address('pair/7/end'));

          assert.strictEqual(await router.load('old-optional/end'), true);
          assert.html.textContent(host, 'detail [end|]');
          assert.strictEqual(tab.href, address('pair/end'));
        });

        it('a + in redirectTo is text', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('old-literal'), true);

          assert.html.textContent(host, 'detail [a+b]');
          assert.strictEqual(tab.href, address('items/a+b'));
        });

        // As before, values move by position, not by name: a parameter of redirectTo is only filled where the
        // redirecting path has a parameter at the same position.
        it('a parameter of redirectTo stays as text where the redirecting path has no parameter at that position', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('old-fixed/7'), true);

          assert.html.textContent(host, 'detail [all|:key]');
          assert.strictEqual(tab.href, address('pair/all/:key'));
        });
      });

      describe('dot segments inside a path', function () {
        it('.. removes the segment in front of it', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('/settings/../reports'), true);

          assert.html.textContent(host, 'reports');
          assert.strictEqual(tab.href, address('reports'));
        });

        it('. is skipped', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('settings/./privacy'), true);

          assert.html.textContent(host, 'settings privacy');
          assert.strictEqual(tab.href, address('settings/privacy'));
        });

        it('a path relative to a routed component is normalized the same way', async function () {
          const { host, tab, router, settingsRouter } = await start();
          await router.load('settings/account');

          assert.strictEqual(await settingsRouter().load('account/../privacy'), true);

          assert.html.textContent(host, 'settings privacy');
          assert.strictEqual(tab.href, address('settings/privacy'));
        });

        it('a path relative to a routed component cannot leave itself with ..', async function () {
          const { host, tab, router, settingsRouter } = await start();
          await router.load('settings/account');

          const err = await failure(() => settingsRouter().load('account/../../reports'));

          assertError(err, 'AUR3408', 'account/../../reports');
          assert.html.textContent(host, 'settings account');
          assert.strictEqual(tab.href, address('settings/account'));
        });

        it('the error for such a path says where the path starts, and how a path starts at the parent route or at the application root', async function () {
          const { host, router, settingsRouter } = await start();
          await router.load('settings/account');

          const err = await failure(() => settingsRouter().load('account/../../reports'));
          assert.strictEqual(
            err.message.split('\n\nFor more information')[0],
            'AUR3408: The path \'account/../../reports\', which starts at \'app-root/settings-page\', goes above its own start: inside a path, \'..\' only removes the segment before it. To start at the parent route, begin the path with \'../\'; to start at the application root, begin it with \'/\'.',
          );

          // With either prefix the path leads to the reports, which are a route of the root.
          for (const path of ['../reports', '/reports']) {
            await router.load('settings/account');
            assert.strictEqual(await settingsRouter().load(path), true, path);
            assert.html.textContent(host, 'reports');
          }
        });

        for (const path of ['/../reports', '/settings/../../reports', 'settings/../../reports']) {
          it(`${path} stops at the application root, as in a browser`, async function () {
            const { host, tab, router } = await start();

            assert.strictEqual(await router.load(path), true);

            assert.html.textContent(host, 'reports');
            assert.strictEqual(tab.href, address('reports'));
          });
        }

        // A browser removes the dot segments of a path before the application sees the address, but not those of a hash.
        if (useHash) {
          it('an address with dot segments opens the normalized path', async function () {
            const { host, tab } = await start({ at: 'settings/../reports' });

            assert.html.textContent(host, 'reports');
            assert.strictEqual(tab.href, address('reports'));
          });
        }

        it('they are removed before a parameter takes the rest of the path', async function () {
          const { host, tab, router } = await start();

          assert.strictEqual(await router.load('files/drafts/../final/./a.txt'), true);

          assert.html.textContent(host, 'detail [final/a.txt]');
          assert.strictEqual(tab.href, address('files/final/a.txt'));
        });

        for (const key of ['.hidden', '..x', 'x..', '...']) {
          it(`the dots of items/${key} are text`, async function () {
            const { host, tab, router } = await start();

            assert.strictEqual(await router.load(`items/${key}`), true);

            assert.html.textContent(host, `detail [${key}]`);
            assert.strictEqual(tab.href, address(`items/${key}`));
          });
        }
      });

      describe('the removed instruction syntax is ordinary text', function () {
        // A second viewport, so that the old meaning of `@side` and of `+` would be available.
        const viewports = '<au-viewport></au-viewport><au-viewport name="side" default.bind="null"></au-viewport>';

        for (const path of ['reports@side', 'reports+settings', 'reports(year=2026)']) {
          it(`${path} is an unknown route`, async function () {
            const { host, router } = await start({ viewports });

            const err = await failure(() => router.load(path));

            assertError(err, 'AUR3401', path);
            assert.html.textContent(host, 'home');
          });
        }

        it('items/7@side passes 7@side to the parameter', async function () {
          const { host, tab, router } = await start({ viewports });

          assert.strictEqual(await router.load('items/7@side'), true);

          assert.html.textContent(host, 'detail [7@side]');
          assert.strictEqual(tab.href, address('items/7@side'));
        });
      });

      describe('the rest of a string', function () {
        it('the query of the string, the query option and the fragment end up in the address', async function () {
          const { host, tab, router } = await start();
          // In hash mode the first `#` of a string starts the path, so the fragment can only be given as an option.
          const [path, options]: [string, INavigationOptions] = useHash
            ? ['overview?year=2026', { queryParams: { quarter: '2' }, fragment: 'totals' }]
            : ['overview?year=2026#totals', { queryParams: { quarter: '2' } }];

          assert.strictEqual(await router.load(path, options), true);

          assert.html.textContent(host, 'overview');
          assert.strictEqual(tab.href, address('overview?year=2026&quarter=2#totals'));
        });

        it('the empty string is the start page', async function () {
          const { host, tab, router } = await start({ at: 'overview' });
          assert.html.textContent(host, 'overview');

          assert.strictEqual(await router.load(''), true);

          assert.html.textContent(host, 'home');
          assert.strictEqual(tab.href, address(''));
        });

        it('a slash at the end is ignored, in the address and in a string', async function () {
          const { host, tab, router } = await start({ at: 'settings/account/' });
          assert.html.textContent(host, 'settings account');
          assert.strictEqual(tab.href, address('settings/account'));

          assert.strictEqual(await router.load('overview/'), true);

          assert.html.textContent(host, 'overview');
          assert.strictEqual(tab.href, address('overview'));
        });

        if (useHash) {
          it('what follows the first # is the path', async function () {
            const { host, tab, router } = await start();

            assert.strictEqual(await router.load('index.html#/reports'), true);

            assert.html.textContent(host, 'reports');
            assert.strictEqual(tab.href, address('reports'));
          });
        }
      });

      describe('the active state of a link', function () {
        const links = '<a load="items/7"></a><a load="settings/account"></a>';

        it('a link to a route with a parameter is active when its path is shown', async function () {
          const { host } = await start({ at: 'items/7', links });

          assert.deepStrictEqual(Array.from(host.querySelectorAll('a'), link => link.classList.contains('active')), [true, false]);
        });

        it('a link to the route of a child component is active when its path is shown', async function () {
          const { host } = await start({ at: 'settings/account', links });

          assert.deepStrictEqual(Array.from(host.querySelectorAll('a'), link => link.classList.contains('active')), [false, true]);
        });

        /** A link for each path, in that order. */
        const linksTo = (...paths: string[]) => paths.map(path => `<a load="${path}"></a>`).join('');
        /** For each link below `parent`, in the order of the markup: whether it is marked as active. */
        const marked = (parent: Element) => Array.from(parent.querySelectorAll('a'), link => link.classList.contains('active'));

        // A path is compared with the pages one level at a time: each component on the way down has routes of its
        // own, and the path names one of them at each level. That holds however the routes get to the recognizer.
        for (const [configuration, options] of [
          ['', {}],
          [' - with the application deployed in a folder', { base: 'app/' }],
          [' - with useEagerLoading', { eager: true }],
          [' - with route components given as factories', { factories: true }],
        ] as [string, IStartOptions][]) {
          it(`a path is active while a page is shown for all of its text, level by level${configuration}`, async function () {
            const paths = ['items/7', 'settings', 'settings/account', 'settings/privacy', 'settings/privacy/tracking', 'settings/entries/7'];
            const { host, router } = await start({ ...options, at: 'settings/account', links: linksTo(...paths) });
            const active = () => paths.filter((_, i) => marked(host)[i]);

            // A link to the settings page is active whatever that page shows below it.
            assert.deepStrictEqual(active(), ['settings', 'settings/account']);

            assert.strictEqual(await router.load('settings/privacy/tracking'), true);
            assert.deepStrictEqual(active(), ['settings', 'settings/privacy', 'settings/privacy/tracking']);

            // The same component with the same parameter value, below another route.
            assert.strictEqual(await router.load('settings/entries/7'), true);
            assert.deepStrictEqual(active(), ['settings', 'settings/entries/7']);

            assert.strictEqual(await router.load('items/7'), true);
            assert.deepStrictEqual(active(), ['items/7']);
          });
        }

        it('a parameter that the path of a link leaves out is a parameter without a value', async function () {
          const { host, router } = await start({ at: 'pair/a/b', links: linksTo('pair/a', 'pair/a/b', 'pair/b') });
          assert.html.textContent(host, 'detail [a|b]');
          assert.deepStrictEqual(marked(host), [false, true, false]);

          assert.strictEqual(await router.load('pair/a'), true);
          assert.deepStrictEqual(marked(host), [true, false, false]);
        });

        it('a path starts where a click on its link starts: at the page of the link, at a page above it, or at the root', async function () {
          const paths = ['account', '../settings/account', '/settings/account', '../settings/privacy', '/settings', '../overview', '/overview'];
          const { host, router, settingsRouter } = await start({ at: 'settings/account', settingsViewports: `${linksTo(...paths)}<au-viewport></au-viewport>` });
          const active = () => paths.filter((_, i) => marked(host)[i]);

          assert.deepStrictEqual(active(), ['account', '../settings/account', '/settings/account', '/settings']);
          assert.strictEqual(settingsRouter().isActive('../settings'), true);
          assert.strictEqual(settingsRouter().isActive('privacy'), false);
          assert.strictEqual(router.isActive('account', router.routeTree.root.context), false, 'from the root, account names no route');

          assert.strictEqual(await router.load('settings/privacy'), true);
          assert.deepStrictEqual(active(), ['../settings/privacy', '/settings']);
        });

        // Two viewports can show one route. Each of the two pages has links of its own, and a link is compared with
        // what its own page shows.
        it('a link in one of two pages of the same route is active for what its own page shows', async function () {
          const { host, router } = await start({
            viewports: '<au-viewport name="left"></au-viewport><au-viewport name="right" default.bind="null"></au-viewport>',
            settingsViewports: '<a load="account"></a><au-viewport></au-viewport>',
          });
          assert.strictEqual(await router.load([{ path: 'settings', viewport: 'left' }, { path: 'settings', viewport: 'right' }]), true);
          const [left, right] = Array.from(
            host.querySelectorAll('settings-page'),
            page => CustomElement.for<{ contextRouter: IContextRouter }>(page).viewModel.contextRouter,
          );
          assert.deepStrictEqual(marked(host), [false, false]);

          assert.strictEqual(await right.load('account'), true);
          assert.html.textContent(host, 'settings settings account');
          assert.deepStrictEqual(marked(host), [false, true]);
          assert.deepStrictEqual([left.isActive('account'), right.isActive('account')], [false, true]);

          assert.strictEqual(await left.load('privacy'), true);
          assert.html.textContent(host, 'settings privacy settings account');
          assert.deepStrictEqual(marked(host), [false, true]);
          // A route that is named by its id is compared with the page of whoever asks as well.
          assert.deepStrictEqual([left.isActive({ route: 'profile' }), right.isActive({ route: 'profile' })], [false, true]);

          assert.strictEqual(await left.load('account'), true);
          assert.strictEqual(await right.load('privacy'), true);
          assert.deepStrictEqual(marked(host), [true, false]);
        });

        it('several targets are compared with the pages of several viewports in their order, and a viewport of a target has to be the one', async function () {
          const { host, router } = await start({ viewports: '<au-viewport name="left"></au-viewport><au-viewport name="right" default.bind="null"></au-viewport>' });
          const isActive = (target: NavigationInstruction | readonly NavigationInstruction[]) => router.isActive(target, router.routeTree.root.context);
          // The start page is in the first of the two viewports.
          assert.html.textContent(host, 'home');
          assert.deepStrictEqual([isActive({ path: '', viewport: 'left' }), isActive({ path: '', viewport: 'right' })], [true, false]);

          assert.strictEqual(await router.load([{ path: 'overview', viewport: 'left' }, { path: 'settings/account', viewport: 'right' }]), true);
          assert.html.textContent(host, 'overviewsettings account');

          assert.strictEqual(isActive(['overview', 'settings/account']), true);
          assert.strictEqual(isActive(['overview', 'settings']), true);
          assert.strictEqual(isActive(['settings/account', 'overview']), false, 'in the other order');
          assert.strictEqual(isActive(['overview', 'settings/privacy']), false);
          assert.strictEqual(isActive('settings/account'), true, 'one of the two');
          assert.strictEqual(isActive({ path: 'settings/account', viewport: 'right' }), true);
          assert.strictEqual(isActive({ path: 'settings/account', viewport: 'left' }), false);
          // A path next to a route that is named by its id.
          assert.strictEqual(isActive([{ route: 'summary' }, 'settings/account']), true);
          assert.strictEqual(isActive([{ route: 'summary' }, 'settings/privacy']), false);
          assert.strictEqual(isActive(['overview', { route: 'settings', children: [{ route: 'profile' }] }]), true);
        });

        // A path without text behind its prefixes leads to the own route of a routing context: the one of the link,
        // or the one that the prefixes select. Such a link is active while a click on it would change nothing: that
        // context shows what the click shows there, down to the last level. That is the route of the empty path, or
        // the defaults of its viewports where it has no such route.
        describe('a link to the own route of a routing context', function () {
          it('is active while the route of the empty path is shown', async function () {
            const { host, router } = await start({ links: linksTo('/', '.', './', 'overview') });
            const root = router.routeTree.root.context;
            assert.html.textContent(host, 'home');
            assert.deepStrictEqual(marked(host), [true, true, true, false]);
            assert.strictEqual(router.isActive('', root), true);

            assert.strictEqual(await router.load('overview'), true);
            assert.deepStrictEqual(marked(host), [false, false, false, true]);
            assert.strictEqual(router.isActive('', root), false);
          });

          it('is not active while the route of the empty path shows another page than the one that it opens with', async function () {
            const { host, router, navigated } = await start({ layout: true, links: linksTo('/', 'inbox') });
            const layout = router.routeTree.root.children[0].context;
            const isActive = () => [router.isActive('./', layout), router.isActive('../', layout)];
            assert.html.textContent(host, 'layout home');
            assert.deepStrictEqual(marked(host), [true, false]);
            assert.deepStrictEqual(isActive(), [true, true]);

            // The layout is the route of the empty path of the root, and it is still shown. But a click on the link
            // to the root shows the start page in it again, and so does a navigation to the own route of the layout.
            assert.strictEqual(await router.load('inbox'), true);
            assert.html.textContent(host, 'layout inbox');
            assert.deepStrictEqual(marked(host), [false, true]);
            assert.deepStrictEqual(isActive(), [false, false]);

            await navigated(() => host.querySelector('a')!.click());
            assert.html.textContent(host, 'layout home');
            assert.deepStrictEqual(marked(host), [true, false]);
          });

          it('is active while nothing is shown below a page that has no route for the empty path, and a link to that page from above is active with any of its pages', async function () {
            const { host, router } = await start({
              at: 'settings',
              links: linksTo('settings'),
              settingsViewports: `${linksTo('./', '.', '../settings', 'account')}<au-viewport></au-viewport>`,
            });
            assert.html.textContent(host, 'settings');
            assert.deepStrictEqual(marked(host), [true, true, true, true, false]);

            // The link of the root leads to the settings page, whatever that page shows, and so does the link of
            // the settings page that names it from above. The other two lead to that page with nothing below it.
            assert.strictEqual(await router.load('settings/account'), true);
            assert.deepStrictEqual(marked(host), [true, false, false, true, true]);
          });

          it('is active while the viewports of its page show their default again, with nothing else below it', async function () {
            const settingsViewports = `${linksTo('./', 'privacy', 'account')}<au-viewport default="privacy"></au-viewport>`;
            const { host, tab, router } = await start({ at: 'settings', settingsViewports });
            assert.html.textContent(host, 'settings privacy');
            assert.strictEqual(tab.href, address('settings/privacy'));
            assert.deepStrictEqual(marked(host), [true, true, false]);

            // What was navigated to below the default has to be in the address: a click on the link would take it away.
            assert.strictEqual(await router.load('settings/privacy/tracking'), true);
            assert.deepStrictEqual(marked(host), [false, true, false]);

            assert.strictEqual(await router.load('settings/account'), true);
            assert.deepStrictEqual(marked(host), [false, false, true]);

            // The page that the default names, navigated to by its path.
            assert.strictEqual(await router.load('settings/privacy'), true);
            assert.deepStrictEqual(marked(host), [true, true, false]);
          });

          it('is as active when the page is opened from its URL as after a navigation to it', async function () {
            const settingsViewports = `${linksTo('./', 'privacy', 'account')}<au-viewport default="privacy"></au-viewport>`;
            const { host, tab } = await start({ at: 'settings/privacy', settingsViewports });
            assert.html.textContent(host, 'settings privacy');
            assert.strictEqual(tab.href, address('settings/privacy'));

            assert.deepStrictEqual(marked(host), [true, true, false]);
          });
        });

        // What the router hands out with a navigation is no path as an application writes one: each of those
        // instructions has the route that it was resolved to, and the instructions for what is shown below it.
        for (const eager of [false, true]) {
          it(`the instructions that a navigation ended with are compared as they are, text by text${eager ? ' - with useEagerLoading' : ''}`, async function () {
            const { router } = await start({ eager, at: 'settings/account' });
            const root = router.routeTree.root.context;
            const shown = router.currentTr.finalInstructions;
            const isActive = () => [router.isActive(shown, root), router.isActive(shown.children[0], root)];
            assert.deepStrictEqual(isActive(), [true, true]);

            assert.strictEqual(await router.load('settings/privacy'), true);
            assert.deepStrictEqual(isActive(), [false, false]);
          });
        }

        it('a link to a path that names no route is not active, also while a fallback shows a page for that path', async function () {
          const { host, router } = await start({ at: 'nowhere', fallback: 'missing', links: linksTo('nowhere', 'not-found') });
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(marked(host), [false, false]);

          assert.strictEqual(await router.load('not-found'), true);
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(marked(host), [false, true]);
        });

        it('a link to a path that redirects is not active: the route that it leads to has another path', async function () {
          const { host, tab } = await start({ at: 'old-reports', links: linksTo('old-reports', 'reports') });
          assert.html.textContent(host, 'reports');
          assert.strictEqual(tab.href, address('reports'));

          assert.deepStrictEqual(marked(host), [false, true]);
        });

        it('the query of a path takes no part', async function () {
          const { host, router } = await start({ at: 'overview?year=2025', links: linksTo('overview?year=2026', 'overview', 'reports?year=2025') });
          assert.deepStrictEqual(marked(host), [true, true, false]);

          assert.strictEqual(await router.load('reports'), true);
          assert.deepStrictEqual(marked(host), [false, false, true]);
        });

        it('a path is active while the URL spells it in another case, or with a character percent-encoded: the route is the same', async function () {
          const settings = await start({ at: 'Settings/Account', links: linksTo('settings/account', 'settings/privacy') });
          assert.html.textContent(settings.host, 'settings account');
          assert.deepStrictEqual(marked(settings.host), [true, false]);
          assert.strictEqual(settings.router.isActive('settings/account', settings.router.routeTree.root.context), true);

          const item = await start({ at: 'items/a%20b', links: linksTo('items/a b', 'items/a') });
          assert.html.textContent(item.host, 'detail [a b]');
          assert.deepStrictEqual(marked(item.host), [true, false]);
          assert.strictEqual(item.router.isActive('items/a b', item.router.routeTree.root.context), true);
        });

        it('a path with a value that cannot be decoded is not active, and nothing is thrown for it', async function () {
          const { host, router } = await start({ at: 'items/7', links: linksTo('items/%E0%A4%A', 'items/7') });
          assert.html.textContent(host, 'detail [7]');

          assert.deepStrictEqual(marked(host), [false, true]);
          assert.strictEqual(router.isActive('items/%E0%A4%A', router.routeTree.root.context), false);
          // The link is none the worse for it: it has the href that it was written with.
          assert.strictEqual(host.querySelector('a')!.getAttribute('href'), address('items/%E0%A4%A'));
        });

        // With useEagerLoading the routes of every component are in one recognizer, which remembers what it was
        // asked. Asking whether a path is active must not change what a navigation to that path finds afterwards.
        it('with useEagerLoading, a navigation finds the same routes for a path after the path was asked for', async function () {
          const { host, tab, router, settingsRouter } = await start({
            eager: true,
            at: 'settings',
            links: linksTo('settings/account', 'settings/privacy/tracking'),
            settingsViewports: `${linksTo('account', 'privacy/tracking', 'entries/7')}<au-viewport></au-viewport>`,
          });
          assert.deepStrictEqual(marked(host), [false, false, false, false, false]);

          // Asked from the settings page, opened from the root.
          assert.strictEqual(await router.load('settings/account'), true);
          assert.html.textContent(host, 'settings account');
          assert.strictEqual(tab.href, address('settings/account'));
          assert.deepStrictEqual(marked(host), [true, false, true, false, false]);

          assert.strictEqual(await router.load('settings/privacy/tracking'), true);
          assert.html.textContent(host, 'settings privacy tracking');
          assert.strictEqual(tab.href, address('settings/privacy/tracking'));
          assert.deepStrictEqual(marked(host), [false, true, false, true, false]);

          // Asked from the root, opened from the settings page.
          assert.strictEqual(router.isActive('settings/entries/7', router.routeTree.root.context), false);
          assert.strictEqual(await settingsRouter().load('entries/7'), true);
          assert.html.textContent(host, 'settings detail [7]');
          assert.strictEqual(tab.href, address('settings/entries/7'));
          assert.strictEqual(router.isActive('settings/entries/7', router.routeTree.root.context), true);
          assert.deepStrictEqual(marked(host), [false, false, false, false, true]);
        });
      });
    });
  }
});
