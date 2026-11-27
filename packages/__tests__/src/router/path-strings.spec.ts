import { LogLevel, LoggerConfiguration, Registration, resolve } from '@aurelia/kernel';
import { IContextRouter, INavigationOptions, IRouter, IRouterEvents, NavigationInstruction, Params, route, RouterConfiguration } from '@aurelia/router';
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
    public readonly document = { baseURI: origin };
    private readonly entries: { url: URL; state: unknown }[];
    private index: number = 0;
    private listener: { handleEvent(event: object): void } | null = null;

    public constructor(address: string) {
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
    /** Whether the empty path has a route. Without one, the root viewport shows its `default`. */
    startPage?: boolean;
    /** Markup in front of the root viewport, for example a link. */
    links?: string;
    /** The viewport markup of the root component. */
    viewports?: string;
    /** The viewport markup of the settings page. */
    settingsViewports?: string;
    /** The `fallback` of the root component. */
    fallback?: string;
    /** What the `canLoad` hook of the settings page returns instead of `true`. */
    settingsCanLoad?: string;
  }

  for (const useHash of [false, true]) {
    describe(useHash ? 'hash mode' : 'history mode', function () {
      /** The address of an application path, as the tab shows it and as a link renders it. */
      const address = (path: string) => `${origin}${useHash ? '#/' : ''}${path}`;

      async function start({
        at = '',
        startPage = true,
        links = '',
        viewports = '<au-viewport></au-viewport>',
        settingsViewports = '<au-viewport></au-viewport>',
        fallback,
        settingsCanLoad,
      }: IStartOptions = {}) {
        // Route configuration is cached per component class, so every application gets classes of its own.
        @customElement({ name: 'home-page', template: 'home' })
        class Home { }

        @customElement({ name: 'detail-page', template: 'detail [${key}]' })
        class Detail {
          public key: string = '';
          public loading(params: Params): void { this.key = params.key!; }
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
          ],
        })
        @customElement({ name: 'settings-page', template: `settings ${settingsViewports}` })
        class Settings {
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          public canLoad(): boolean | string { return settingsCanLoad ?? true; }
        }

        @route({
          // The configuration is validated key by key, so the key is only present with a value.
          ...(fallback === void 0 ? {} : { fallback }),
          routes: [
            ...(startPage ? [{ path: '', component: Home }] : []),
            { path: 'items/:key', component: Detail },
            // The word `reports` is the id of one route and the path of another one.
            { id: 'reports', path: 'archive', component: Archive },
            { id: 'reports-page', path: 'reports', component: Reports },
            // The id `summary` is no route's path.
            { id: 'summary', path: 'overview', component: Overview },
            { id: 'missing', path: 'not-found', component: NotFound },
            { path: 'settings', component: Settings },
            { path: 'old-reports', redirectTo: 'reports' },
            { path: 'old-items/:key{{^(\\d+|new)$}}', redirectTo: 'items/:key' },
          ],
        })
        @customElement({ name: 'app-root', template: `${links}${viewports}` })
        class App { }

        const ctx = TestContext.create();
        const { container } = ctx;
        const tab = new BrowserTab(address(at));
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

      describe('configuration keeps its own lookup', function () {
        it('a viewport default may be a route id', async function () {
          const { host, tab } = await start({ startPage: false, viewports: '<au-viewport default="summary"></au-viewport>' });

          assert.html.textContent(host, 'overview');
          assert.strictEqual(tab.href, address('overview'));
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

        if (useHash) {
          it('what follows the first # is the path', async function () {
            const { host, tab, router } = await start();

            assert.strictEqual(await router.load('index.html#/reports'), true);

            assert.html.textContent(host, 'reports');
            assert.strictEqual(tab.href, address('reports'));
          });
        }
      });
    });
  }
});
