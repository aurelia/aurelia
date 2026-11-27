import { Class, ILogEvent, IRegistry, ISink, LogLevel, resolve } from '@aurelia/kernel';
import {
  IContextRouter,
  ICurrentRoute,
  IRouteContext,
  IRouter,
  IRouterEvents,
  LegacyUrlSyntax,
  NavigationEndEvent,
  NavigationInstruction,
  Params,
  route,
  RouterConfiguration,
  RouteType,
} from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, IHistory } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from './_shared/configuration.js';

/**
 * A string is a path, and a path is matched against route paths only. So a string that is the id of a route, and no
 * route path, names no route: a fallback answers for it, or the navigation fails. A development build says what the
 * string is, and what to write (AUR3413): where such a path names no route in a navigation, and where a link gets
 * such a path or a path is generated for one.
 */
describe('router/route-id-as-path.spec.ts', function () {
  // What a developer reads in the console: the first line of each warning. One warning is left out, which every
  // application with a start page gets for its empty route path.
  class WarningLog implements ISink {
    public readonly lines: string[] = [];
    public handleEvent(event: ILogEvent): void {
      const message = String(event.message);
      if (event.severity === LogLevel.warn && !message.startsWith('AUR3176:')) this.lines.push(message.split('\n')[0]);
    }
  }

  // The warning: what the path is, and then what to write.
  const warning = (path: string, at: string, ...sentences: string[]) =>
    `AUR3413: The path '${path}' matches no route path in '${at}': ${sentences.join(' ')}`;
  const isIdOf = (where: string, routePath: string) =>
    `it is the route id of a route in '${where}', and that route has the route path '${routePath}'.`;
  const startsWithIdOf = (segment: string, where: string, routePath: string) =>
    `its first segment, '${segment}', is the route id of a route in '${where}', and that route has the route path '${routePath}'.`;
  /** The path to the route, and the route id in 'route' where a lookup from the place of the path finds it. */
  const pathOrId = (path: string, id?: string) =>
    `Write the path to that route (load="${path}" in a template, '${path}' in code).${id === void 0 ? '' : ` Or use the route id in 'route' (load="route: ${id}" in a template, { route: '${id}' } in code).`}`;
  // A route whose route path needs values is named by its route id first, and both spellings take the values. A
  // template has the path as it is. Code has it as source writes it: the backslash of a constraint is doubled there,
  // because with one, the string in the source would be another constraint.
  const idOrPathWithValues = (id: string, path: string, values: string) =>
    `Use the route id in 'route', with the values in 'params' (load="route: ${id}; params.bind: ${values}" in a template, { route: '${id}', params: ${values} } in code). Or write the path to that route, with the values in 'params' (load="path: ${path}; params.bind: ${values}" in a template, { path: '${path.replace(/\\/g, '\\\\')}', params: ${values} } in code).`;
  // Where the route id is the first segment of a longer path, and its route takes no value.
  const pathInPlaceOf = (id: string, path: string) =>
    `Write the path to that route in place of '${id}' (load="${path}" in a template, '${path}' in code).`;

  // The error of an unknown route. Where the warning was written, its hint has what the warning says the path is,
  // with what to write in code, and names the warning.
  const notFound = (name: string, at: string) =>
    `AUR3401: Neither the route '${name}' matched any configured route at '${at}' nor a fallback is configured for the viewport 'default' - `;
  const isNoPath = (gist: string) => `${gist} The warning AUR3413, logged before this error, has the details.`;
  const gistOf = (path: string, where: string, ...forms: string[]) =>
    `'${path}' is the route id of a route in '${where}'.${forms.length === 0 ? '' : ` In its place, write ${forms.join(' or ')}.`}`;
  const addToRoutesList = (name: string, component: string) =>
    `did you forget to add '${name}' to the routes list of the route decorator of '${component}'?`;
  const routeOfAncestor = (path: string, ancestor: string, component: string, spelling: string) =>
    `'${path}' matches a route in the routes list of '${ancestor}'; from '${component}' that route is '${spelling}'.`;
  const firstLine = (message: string) => message.split('\n')[0];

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

  const workspacePath = 'app-root/workspace-layout';
  const itemsPath = 'app-root/workspace-layout/items-page';

  for (const useHash of [false, true]) {
    describe(`useHash: ${useHash}`, function () {
      /** The URL of a path of the application, as the router writes it. */
      const urlOf = (path: string) => `${useHash ? '/#/' : ''}${path}`;
      /** The URL that a browser has for a path of the application. */
      const browserUrl = (path: string) => useHash ? `#/${path}` : `/${path}`;

      /** Starts an application, at `url` where the browser opens it with one. */
      async function start(App: Class<object>, { url, useEagerLoading = false, registrations = [] }: { url?: string; useEagerLoading?: boolean; registrations?: IRegistry[] } = {}) {
        const ctx = TestContext.create();
        const { container } = ctx;
        container.register(
          TestRouterConfiguration.for(LogLevel.warn, [WarningLog]),
          RouterConfiguration.customize({ useUrlFragmentHash: useHash, useEagerLoading }),
          ...registrations,
        );
        const location = container.get<MockBrowserHistoryLocation>(IHistory);
        if (url !== void 0) location.replaceState({}, '', url);

        const au = new Aurelia(container);
        const host = ctx.createElement('div');
        // The page that is shown is read from here, from the first navigation on.
        const current = container.get(ICurrentRoute);
        const started = au.app({ component: App, host }).start();
        const router = container.get(IRouter);
        /** Waits until the router has finished what it is doing. Nobody has the promise of the navigation of a click. */
        const settled = async (): Promise<void> => {
          for (let quiet = 0, i = 0; quiet < 2 && i < 100; ++i) {
            await new Promise(res => setTimeout(res));
            await tasksSettled();
            quiet = router.isNavigating ? 0 : quiet + 1;
          }
        };
        return {
          au,
          host,
          router,
          current,
          started,
          settled,
          /** The routing context of the root. */
          root: container.get(IRouteContext),
          events: container.get(IRouterEvents),
          log: (container.getAll(ISink).find(sink => sink instanceof WarningLog) as WarningLog).lines,
          vm: <T>(name: string) => CustomElement.for<T>(host.querySelector(name)!).viewModel,
          /** Clicks the link, and waits for what comes of it. */
          async click(selector: string): Promise<void> {
            host.querySelector<HTMLElement>(selector)!.click();
            await settled();
          },
          /** Has the browser go to `url`, as it does for Back and Forward: the location changes, and the event follows. */
          async browseTo(url: string): Promise<void> {
            location.pushState({}, '', url);
            ctx.wnd.dispatchEvent(useHash ? new ctx.wnd.HashChangeEvent('hashchange') : new ctx.wnd.PopStateEvent('popstate'));
            await settled();
          },
        };
      }

      /** Starts an application and waits until it shows its start page. */
      async function open(App: Class<object>, options?: Parameters<typeof start>[1]) {
        const app = await start(App, options);
        await app.started;
        return app;
      }

      type Component = { readonly router: IRouter; readonly contextRouter: IContextRouter };

      /**
       * A site with a few pages, and a workspace with pages of its own. Five routes have an id that is written for
       * them, and that is no route path of theirs: 'home', 'user' and 'reports' at the root, and 'settings-id' and
       * 'summary' in the workspace. Two of those ids are a route path one level away: 'reports' in the workspace, and
       * 'summary' at the root.
       *
       * `fallback` gives the root a fallback, which the routes below it inherit. The other options add links to the
       * templates, and `viewport` is the markup of the viewport of the root. With `itemsViewport` the items page
       * renders a viewport: a path that is written in it then starts at the page itself, and not at the workspace.
       */
      function createSite({ fallback = false, links = '', workspaceLinks = '', itemsLinks = '', itemsViewport = false, viewport = '<au-viewport></au-viewport>' }: {
        fallback?: boolean;
        links?: string;
        workspaceLinks?: string;
        itemsLinks?: string;
        itemsViewport?: boolean;
        viewport?: string;
      } = {}) {
        @customElement({ name: 'start-page', template: 'start' })
        class Start { }
        @customElement({ name: 'details-page', template: 'details' })
        class Details { }
        @route({ routes: [{ path: 'details', component: Details }] })
        @customElement({ name: 'welcome-page', template: 'welcome <au-viewport></au-viewport>' })
        class Welcome { }
        @customElement({ name: 'about-page', template: 'about' })
        class About { }
        @customElement({ name: 'user-page', template: 'user ${id}' })
        class User {
          public id: string = '';
          public loading(params: Params): void { this.id = params.id!; }
        }
        @customElement({ name: 'products-page', template: 'products' })
        class Products { }
        @customElement({ name: 'report-list', template: 'report list' })
        class ReportList { }
        @customElement({ name: 'not-found', template: 'not found' })
        class NotFound { }

        @customElement({ name: 'summary-page', template: 'summary' })
        class Summary { }

        @customElement({ name: 'settings-page', template: 'settings' })
        class Settings { }
        @customElement({ name: 'overview-page', template: 'overview' })
        class Overview { }
        @customElement({ name: 'reports-page', template: 'reports' })
        class Reports { }
        // A page without child routes. A path that starts with a name and is written in it is resolved from the
        // workspace, unless the page renders a viewport.
        @customElement({ name: 'items-page', template: `items${itemsLinks}${itemsViewport ? '<au-viewport></au-viewport>' : ''}` })
        class Items {
          public readonly router: IRouter = resolve(IRouter);
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
        }

        @route({
          routes: [
            { id: 'settings-id', path: 'settings', component: Settings },
            { id: 'summary', path: 'overview', component: Overview },
            { path: 'reports', component: Reports },
            { path: 'items', component: Items },
          ],
        })
        @customElement({ name: 'workspace-layout', template: `workspace${workspaceLinks} <au-viewport></au-viewport>` })
        class Workspace {
          public readonly router: IRouter = resolve(IRouter);
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
        }

        @route({
          routes: [
            { path: ['', 'start'], component: Start },
            { id: 'home', path: 'welcome', component: Welcome },
            { path: 'about', component: About },
            { id: 'user', path: 'users/:id', component: User },
            { id: 'products', path: 'products', component: Products },
            { id: 'reports', path: 'report-list', component: ReportList },
            { path: 'summary', component: Summary },
            { path: 'workspace', component: Workspace },
            { path: 'not-found', component: NotFound },
          ],
          ...(fallback ? { fallback: 'not-found' } : {}),
        })
        @customElement({ name: 'app-root', template: `${links}${viewport}` })
        class App {
          /** What a link of the root is bound to, where a test gives it such a link. */
          public target: unknown = 'home';
        }

        return App;
      }

      const homeAtRoot = warning('home', 'app-root', isIdOf('app-root', 'welcome'), pathOrId('/welcome', 'home'));
      const homeGist = gistOf('home', 'app-root', '\'/welcome\'', '{ route: \'home\' }');
      const settingsAtWorkspace = warning('settings-id', workspacePath, isIdOf(workspacePath, 'settings'), pathOrId('settings', 'settings-id'));
      const settingsGist = gistOf('settings-id', workspacePath, '\'settings\'', '{ route: \'settings-id\' }');
      // Written in the items page, the path is resolved from the workspace. The path that the warning gives is for
      // whoever wrote the path, so it starts at the page.
      const settingsFromItems = warning('settings-id', workspacePath, isIdOf(workspacePath, 'settings'), pathOrId('../settings', 'settings-id'));
      // A path that comes with params is told what the path alone is told.
      const userAtRoot = warning('user', 'app-root', isIdOf('app-root', 'users/:id'), idOrPathWithValues('user', '/users/:id', '{ id: ... }'));
      const userGist = gistOf('user', 'app-root', '{ route: \'user\', params: { id: ... } }', '{ path: \'/users/:id\', params: { id: ... } }');

      /** Opens the site, and the workspace in it. */
      async function openWorkspace(options?: Parameters<typeof createSite>[0], at: string = 'workspace') {
        const app = await open(createSite(options));
        assert.strictEqual(await app.router.load(at), true);
        return { ...app, workspace: app.vm<Component>('workspace-layout') };
      }

      /** Opens the site, and the items page of its workspace: two routing contexts below the root. */
      async function openItems(options?: Parameters<typeof createSite>[0]) {
        const app = await openWorkspace(options, 'workspace/items');
        assert.html.textContent(app.host, 'workspace items');
        return { ...app, items: app.vm<Component>('items-page') };
      }

      for (const fallback of [false, true]) {
        describe(fallback ? 'where a fallback answers for the path' : 'where the navigation fails for the path', function () {
          /**
           * Navigates with a path that names no route in `at`. With a fallback that shows `shows`, and without one the
           * navigation fails with AUR3401, whose hint names the warning, and the page stays as it is (`stays`).
           */
          async function miss(host: HTMLElement, navigate: () => unknown, name: string, at: string, shows: string, stays: string, gist: string): Promise<void> {
            if (fallback) {
              assert.strictEqual(await navigate(), true);
              assert.html.textContent(host, shows);
            } else {
              assert.strictEqual(firstLine(await rejection(navigate)), notFound(name, at) + isNoPath(gist));
              assert.html.textContent(host, stays);
            }
          }

          for (const [form, instruction] of [
            ['a string', 'home'],
            ['an object that holds the path', { path: 'home' }],
            ['an object that holds the path, and params without a value', { path: 'home', params: {} }],
            ['an array of one path', ['home']],
            ['an array of one object', [{ path: 'home' }]],
          ] as [form: string, instruction: NavigationInstruction | NavigationInstruction[]][]) {
            it(`AUR3413: a path that is the route id of a route of the root, and no route path - ${form}`, async function () {
              const { au, host, router, log } = await open(createSite({ fallback }));
              assert.html.textContent(host, 'start');

              await miss(host, () => router.load(instruction), 'home', 'app-root', 'not found', 'start', homeGist);
              assert.deepStrictEqual(log, [homeAtRoot]);

              await au.stop(true);
            });
          }

          it('AUR3413 names two spellings that open the route: its path from the root, and its id', async function () {
            const { au, host, router, log, current } = await open(createSite({ fallback }));

            await miss(host, () => router.load('home'), 'home', 'app-root', 'not found', 'start', homeGist);
            assert.deepStrictEqual(log, [homeAtRoot]);

            assert.strictEqual(await router.load('/welcome'), true);
            assert.html.textContent(host, 'welcome');
            assert.strictEqual(await router.load('about'), true);
            assert.strictEqual(await router.load({ route: 'home' }), true);
            assert.html.textContent(host, 'welcome');
            assert.strictEqual(current.url, urlOf('welcome'));
            assert.deepStrictEqual(log, [homeAtRoot], 'nothing is said about a path or an id that names a route');

            await au.stop(true);
          });

          it('AUR3413: a path that is the route id of a route of the component that it starts at, below the root', async function () {
            const { au, host, workspace, log } = await openWorkspace({ fallback });

            await miss(host, () => workspace.contextRouter.load('settings-id'), 'settings-id', workspacePath, 'workspace not found', 'workspace', settingsGist);
            assert.deepStrictEqual(log, [settingsAtWorkspace]);

            // Below the root the path of the route is written as the component writes a path: without a prefix.
            assert.strictEqual(await workspace.contextRouter.load('settings'), true);
            assert.html.textContent(host, 'workspace settings');
            assert.strictEqual(await workspace.contextRouter.load('items'), true);
            assert.strictEqual(await workspace.contextRouter.load({ route: 'settings-id' }), true);
            assert.html.textContent(host, 'workspace settings');
            assert.deepStrictEqual(log, [settingsAtWorkspace]);

            await au.stop(true);
          });

          // A name from Aurelia 1 that is written as a string in a page is mostly the route id of a route of a parent.
          for (const [how, load] of [
            ['IContextRouter.load', (items, path) => items.contextRouter.load(path)],
            ['IRouter.load with the page as context', (items, path) => items.router.load(path, { context: items })],
          ] as [how: string, load: (items: Component, path: NavigationInstruction) => boolean | Promise<boolean>][]) {
            it(`AUR3413: a path in a page that is the route id of a route of the parent - ${how}`, async function () {
              const { au, host, router, vm, items, log } = await openItems({ fallback });

              // The page has no child routes, so the path is resolved from the workspace that hosts it, and names no
              // route there. A fallback is shown by the workspace, which has a viewport for it.
              await miss(host, () => load(items, 'settings-id'), 'settings-id', workspacePath, 'workspace not found', 'workspace items', gistOf('settings-id', workspacePath, '\'../settings\'', '{ route: \'settings-id\' }'));
              assert.deepStrictEqual(log, [settingsFromItems]);

              // The path of the route starts with one ../ for each level up from the page.
              if (fallback) assert.strictEqual(await router.load('workspace/items'), true);
              assert.strictEqual(await load(vm<Component>('items-page'), '../settings'), true);
              assert.html.textContent(host, 'workspace settings');

              await au.stop(true);
            });
          }

          it('AUR3413: a path in a page that is the route id of a route of the root, two levels up', async function () {
            const { au, host, router, vm, items, log } = await openItems({ fallback });

            // The path is resolved from the workspace, and the route id is found one level above that. The path that
            // the warning gives starts at the page, two levels below the root.
            await miss(host, () => items.contextRouter.load('home'), 'home', workspacePath, 'workspace not found', 'workspace items', gistOf('home', 'app-root', '\'../../welcome\'', '{ route: \'home\' }'));
            assert.deepStrictEqual(log, [
              warning('home', workspacePath, isIdOf('app-root', 'welcome'), pathOrId('../../welcome', 'home')),
            ]);

            if (fallback) assert.strictEqual(await router.load('workspace/items'), true);
            assert.strictEqual(await vm<Component>('items-page').contextRouter.load('../../welcome'), true);
            assert.html.textContent(host, 'welcome');

            await au.stop(true);
          });

          it('the route id that AUR3413 names opens the route of the parent from the page, and nothing is written: it is looked up in the parents by itself', async function () {
            const { au, host, items, log } = await openItems({ fallback });

            assert.strictEqual(await items.contextRouter.load({ route: 'settings-id' }), true);
            assert.html.textContent(host, 'workspace settings');
            assert.deepStrictEqual(log, []);

            await au.stop(true);
          });

          it('AUR3413: the first segment of a longer path is the route id of a route', async function () {
            const { au, host, router, log } = await open(createSite({ fallback }));
            const expected = warning('home/details', 'app-root', startsWithIdOf('home', 'app-root', 'welcome'), pathInPlaceOf('home', '/welcome/details'));
            const gist = 'The first segment of \'home/details\', \'home\', is the route id of a route in \'app-root\'. In its place, write \'/welcome/details\'.';

            await miss(host, () => router.load('home/details'), 'home/details', 'app-root', 'not found', 'start', gist);
            assert.deepStrictEqual(log, [expected]);

            // The path has the path of the route in the place of the id, and the object has the rest of the path below the id.
            assert.strictEqual(await router.load('/welcome/details'), true);
            assert.html.textContent(host, 'welcome details');
            assert.strictEqual(await router.load('about'), true);
            assert.strictEqual(await router.load({ route: 'home', children: [{ path: 'details' }] }), true);
            assert.html.textContent(host, 'welcome details');
            assert.deepStrictEqual(log, [expected]);

            await au.stop(true);
          });

          it('AUR3413: the route of the id has a required parameter, so its id comes first, and both spellings take the values', async function () {
            const { au, host, router, log } = await open(createSite({ fallback }));

            await miss(host, () => router.load('user'), 'user', 'app-root', 'not found', 'start', userGist);
            assert.deepStrictEqual(log, [userAtRoot]);

            assert.strictEqual(await router.load({ route: 'user', params: { id: '7' } }), true);
            assert.html.textContent(host, 'user 7');
            assert.strictEqual(await router.load({ path: '/users/:id', params: { id: '8' } }), true);
            assert.html.textContent(host, 'user 8');
            assert.deepStrictEqual(log, [userAtRoot]);

            await au.stop(true);
          });

          it('AUR3413: a path that comes with params and has no segment for them, and is the route id of a route that has one', async function () {
            const { au, host, router, log, current } = await open(createSite({ fallback }));

            await miss(host, () => router.load({ path: 'user', params: { id: '7' } }), 'user', 'app-root', 'not found', 'start', userGist);
            // The values went to the query, as they do for every path that has no segment for them.
            if (fallback) assert.strictEqual(current.url, urlOf('user?id=7'));
            assert.deepStrictEqual(log, [userAtRoot]);

            await au.stop(true);
          });

          it('AUR3413 is written in front of what the router says about a route of the parent that the path names as well', async function () {
            const { au, host, workspace, log } = await openWorkspace({ fallback });
            // 'summary' is the route id of a page of the workspace, and the route path of a page of the root.
            const expected = warning('summary', workspacePath, isIdOf(workspacePath, 'overview'), pathOrId('overview', 'summary'));

            if (fallback) {
              assert.strictEqual(await workspace.contextRouter.load('summary'), true);
              assert.html.textContent(host, 'workspace not found');
              assert.deepStrictEqual(log, [
                expected,
                `AUR3410: 'summary' matches no route path in '${workspacePath}', so the fallback is shown. It matches a route in the routes list of 'app-root'; from 'workspace-layout' that route is '../summary'.`,
              ]);
            } else {
              // The hint of the error names the route of the parent, as it does without the warning.
              assert.strictEqual(
                firstLine(await rejection(() => workspace.contextRouter.load('summary'))),
                notFound('summary', workspacePath) + routeOfAncestor('summary', 'app-root', 'workspace-layout', '../summary'),
              );
              assert.html.textContent(host, 'workspace');
              assert.deepStrictEqual(log, [expected]);
            }

            await au.stop(true);
          });

          for (const attr of ['load', 'href']) {
            it(`AUR3413 is written when a link gets such a path, and again for the navigation of a click - <a ${attr}>`, async function () {
              const { au, host, click, log } = await open(createSite({ fallback, links: `<a ${attr}="home"></a>` }));

              assert.strictEqual(host.querySelector('a')!.getAttribute('href')!.endsWith(useHash ? '/#/home' : '/home'), true, 'the href has the path as it was written');
              assert.deepStrictEqual(log, [homeAtRoot], 'when the link is bound');

              await click('a');
              assert.html.textContent(host, fallback ? 'not found' : 'start');
              assert.deepStrictEqual(log, [homeAtRoot, homeAtRoot], 'after the click');

              await au.stop(true);
            });
          }

          it('AUR3413 is written when a link in a page gets a path that is the route id of a route of the parent, and again for the navigation of a click', async function () {
            const { au, host, click, log } = await openItems({ fallback, itemsLinks: '<a load="settings-id"></a>' });
            // The path of the link is resolved from the workspace that hosts the page, so the link looks at the routes
            // of the workspace.
            assert.deepStrictEqual(log, [settingsFromItems], 'when the link is bound');

            await click('items-page a');
            assert.html.textContent(host, fallback ? 'workspace not found' : 'workspace items');
            assert.deepStrictEqual(log, [settingsFromItems, settingsFromItems], 'after the click');

            await au.stop(true);
          });
        });
      }

      describe('what the warning is not written for', function () {
        it('a path that names a route, also one that is the route id of that same route, and one whose params go to the query', async function () {
          const { au, host, router, log, current } = await open(createSite());

          assert.strictEqual(await router.load('about'), true);
          assert.html.textContent(host, 'about');
          assert.strictEqual(await router.load('products'), true);
          assert.html.textContent(host, 'products');
          // A filter that the route path has no parameter for goes to the query, which is right for a list.
          assert.strictEqual(await router.load({ path: 'products', params: { category: 'shoes' } }), true);
          assert.strictEqual(current.url, urlOf('products?category=shoes'));
          assert.strictEqual(await router.load('workspace/settings'), true);
          assert.html.textContent(host, 'workspace settings');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('a path that names no route and is no route id: AUR3401 asks about the routes list', async function () {
          const { au, host, router, log } = await open(createSite());

          assert.strictEqual(firstLine(await rejection(() => router.load('nowhere'))), notFound('nowhere', 'app-root') + addToRoutesList('nowhere', 'app-root'));
          assert.html.textContent(host, 'start');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('a path that a parameter route takes, although it is the route id of another route', async function () {
          @customElement({ name: 'entry-page', template: 'entry ${key}' })
          class Entry {
            public key: string = '';
            public loading(params: Params): void { this.key = params.key!; }
          }
          @customElement({ name: 'item-page', template: 'item' })
          class Item { }
          @route({ routes: [{ id: 'detail', path: 'item', component: Item }, { path: ':key', component: Entry }] })
          @customElement({ name: 'app-root', template: '<a load="detail"></a><a load="path: detail; params.bind: { id: 42 }"></a><au-viewport></au-viewport>' })
          class App { }

          const { au, host, router, click, log, current } = await open(App);
          assert.deepStrictEqual(log, [], 'when the links are bound');

          assert.strictEqual(await router.load('detail'), true);
          assert.html.textContent(host, 'entry detail');
          assert.strictEqual(await router.load('item'), true);
          await click('a');
          assert.html.textContent(host, 'entry detail');
          assert.strictEqual(await router.load({ path: 'detail', params: { id: '42' } }), true);
          assert.strictEqual(current.url, urlOf('detail?id=42'));
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('a longer path that is written as a path of the route whose route id its first segment is, with a value that the route does not take', async function () {
          @customElement({ name: 'product-page', template: 'product ${id}' })
          class Product {
            public id: string = '';
            public loading(params: Params): void { this.id = params.id!; }
          }
          @customElement({ name: 'not-found', template: 'not found' })
          class NotFound { }
          @route({
            routes: [
              { id: 'product', path: 'product/:id{{^\\d+$}}', component: Product },
              { path: 'not-found', component: NotFound },
            ],
            fallback: 'not-found',
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const { au, host, router, log } = await open(App);

          assert.strictEqual(await router.load('product/7'), true);
          assert.html.textContent(host, 'product 7');
          // The path is written as a path of the route. What is wrong with it is its value.
          assert.strictEqual(await router.load('product/seven'), true);
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, []);

          // By itself the same text is the route id, and no path.
          assert.strictEqual(await router.load('product'), true);
          assert.deepStrictEqual(log, [
            warning('product', 'app-root', isIdOf('app-root', 'product/:id{{^\\d+$}}'), idOrPathWithValues('product', '/product/:id{{^\\d+$}}', '{ id: ... }')),
          ]);

          // Each spelling for code, typed as source with a value, opens the product.
          assert.strictEqual(await router.load({ route: 'product', params: { id: '8' } }), true);
          assert.html.textContent(host, 'product 8');
          assert.strictEqual(await router.load({ path: '/product/:id{{^\\d+$}}', params: { id: '9' } }), true);
          assert.html.textContent(host, 'product 9');
          assert.strictEqual(log.length, 1);

          await au.stop(true);
        });

        it('a longer path whose first segment a parameter route takes, although it is the route id of another route', async function () {
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @customElement({ name: 'notes-page', template: 'notes' })
          class Notes { }
          @route({ routes: [{ path: 'notes', component: Notes }] })
          @customElement({ name: 'entry-layout', template: 'entry <au-viewport></au-viewport>' })
          class Entry { }
          @route({ routes: [{ id: 'home', path: 'welcome', component: Welcome }, { path: ':key', component: Entry }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const { au, router, log } = await open(App);

          // 'details' is looked up among the routes of the entry, and 'home' was a path there.
          assert.strictEqual(
            firstLine(await rejection(() => router.load('home/details'))),
            notFound('details', 'app-root/entry-layout') + addToRoutesList('details', 'entry-layout'),
          );
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('a route id of a page below, in a call of IRouter from inside that page without a context: the path starts at the root', async function () {
          const { au, host, items, log } = await openItems();

          assert.strictEqual(firstLine(await rejection(() => items.router.load('settings-id'))), notFound('settings-id', 'app-root') + addToRoutesList('settings-id', 'app-root'));
          assert.html.textContent(host, 'workspace items');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        // An id that nobody wrote is the first route path of its route. A path that names a route of an ancestor
        // like this gets the hint of AUR3401, which has the path that leads there.
        it('a path that is the route path of a route of an ancestor: AUR3401 names the path with ../', async function () {
          const { au, host, workspace, log } = await openWorkspace();

          assert.strictEqual(
            firstLine(await rejection(() => workspace.contextRouter.load('about'))),
            notFound('about', workspacePath) + routeOfAncestor('about', 'app-root', 'workspace-layout', '../about'),
          );
          assert.html.textContent(host, 'workspace');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('a route id of a level above, behind a route that took a part of the path', async function () {
          const { au, host, router, log } = await open(createSite());

          // 'home' is looked up among the routes of the workspace, where the path leads. The route id of the root is none of them.
          assert.strictEqual(firstLine(await rejection(() => router.load('workspace/home'))), notFound('home', workspacePath) + addToRoutesList('home', 'workspace-layout'));
          assert.html.textContent(host, 'start');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('a route id of a level above the component that the path was written for, behind a route that took a part of the path', async function () {
          const { au, host, workspace, log } = await openWorkspace();

          // 'home' is looked up among the routes of the reports page, which has none, and no further up.
          assert.strictEqual(
            firstLine(await rejection(() => workspace.contextRouter.load('reports/home'))),
            notFound('home', `${workspacePath}/reports-page`) + addToRoutesList('home', 'reports-page'),
          );
          assert.html.textContent(host, 'workspace');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('a route id of a level above, below a route id of the same call', async function () {
          const { au, host, router, log } = await open(createSite());

          assert.strictEqual(
            firstLine(await rejection(() => router.load({ route: 'workspace', children: [{ path: 'home' }] }))),
            notFound('home', workspacePath) + addToRoutesList('home', 'workspace-layout'),
          );
          assert.html.textContent(host, 'start');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('the default of a viewport, which is read as a route id as well', async function () {
          const { au, host, router, log } = await open(createSite({ viewport: '<au-viewport></au-viewport> <au-viewport name="side" default="home/details" fallback="not-found"></au-viewport>' }));
          assert.html.textContent(host, 'start not found');

          // The second viewport is filled from its default again by every navigation that leaves it free.
          assert.strictEqual(await router.load('about'), true);
          assert.html.textContent(host, 'about not found');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('a URL where LegacyUrlSyntax is registered, which reads a route id in a URL and finds no value for its parameter', async function () {
          const { au, host, router, log } = await open(createSite({ fallback: true }), { url: browserUrl('user'), registrations: [LegacyUrlSyntax] });
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, []);

          // A string is a path with or without LegacyUrlSyntax.
          assert.strictEqual(await router.load('home'), true);
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [homeAtRoot]);

          await au.stop(true);
        });

        it('a navigation that keeps the page: a pager on the page that the fallback shows for the path', async function () {
          const { au, host, router, click, log, current } = await open(createSite({ fallback: true, links: '<a id="p1" load="?page=1"></a><a id="p2" load="?page=2"></a><a id="p3" href="?page=3"></a>' }));

          assert.strictEqual(await router.load('home'), true);
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [homeAtRoot], 'when the page is opened');

          for (const page of [1, 2, 3]) {
            await click(`#p${page}`);
            assert.strictEqual(current.url, urlOf(`home?page=${page}`));
          }
          assert.strictEqual(await router.load('?page=4'), true);
          assert.strictEqual(current.url, urlOf('home?page=4'));
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [homeAtRoot], 'nothing is said about the page again');

          await au.stop(true);
        });

        it('the page before, which the router shows again after a navigation that failed', async function () {
          // The viewport of the root has the fallback, and nothing below the root has one.
          const { au, host, router, settled, log } = await open(createSite({ viewport: '<au-viewport fallback="not-found"></au-viewport>' }));

          assert.strictEqual(await router.load('home'), true);
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [homeAtRoot], 'when the page is opened');

          assert.match(await rejection(() => router.load('workspace/nowhere')), /^AUR3401:/);
          await settled();
          assert.html.textContent(host, 'not found', 'the page before is shown again');
          assert.deepStrictEqual(log, [homeAtRoot], 'nobody wrote a path for that');

          await au.stop(true);
        });

        it('a redirect to a route id: AUR3402 says that the redirect names no route', async function () {
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @route({ routes: [{ id: 'home', path: 'welcome', component: Welcome }, { path: 'old', redirectTo: 'home' }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const { au, router, log } = await open(App);

          assert.match(await rejection(() => router.load('old')), /^AUR3402:/);
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });
      });

      describe('a navigation of its own gets the warning', function () {
        it('the instructions of a page that the application loads again from another page', async function () {
          const { au, host, router, events, log } = await open(createSite({ fallback: true }));
          let last!: NavigationEndEvent['finalInstructions'];
          events.subscribe('au:router:navigation-end', event => { last = event.finalInstructions; });

          assert.strictEqual(await router.load('home'), true);
          const page = last;
          assert.strictEqual(await router.load('about'), true);
          assert.html.textContent(host, 'about');
          assert.deepStrictEqual(log, [homeAtRoot]);

          assert.strictEqual(await router.load(page), true);
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [homeAtRoot, homeAtRoot]);

          await au.stop(true);
        });

        it('a path that a canLoad hook returns, which starts at the root', async function () {
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @customElement({ name: 'members-page', template: 'members' })
          class Members {
            public canLoad(): string { return 'home'; }
          }
          @customElement({ name: 'not-found', template: 'not found' })
          class NotFound { }
          @route({
            routes: [
              { id: 'home', path: 'welcome', component: Welcome },
              { path: 'members', component: Members },
              { path: 'not-found', component: NotFound },
            ],
            fallback: 'not-found',
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const { au, host, router, settled, log } = await open(App);

          await router.load('members');
          await settled();
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [homeAtRoot]);

          await au.stop(true);
        });

        it('a path that IRouter is given with a ../ and without a context, which the router says in front of it', async function () {
          const { au, host, router, log } = await open(createSite({ fallback: true }));

          assert.strictEqual(await router.load('../home'), true);
          assert.html.textContent(host, 'not found');
          assert.strictEqual(log.length, 2, log.join(' | '));
          assert.strictEqual(log[0].startsWith(`AUR3415: The '..' at the start of the path '../home' has no effect, and the path is read as 'home':`), true, log[0]);
          assert.strictEqual(log[1], homeAtRoot);

          await au.stop(true);
        });

        it('each navigation with such a path, however often', async function () {
          const { au, router, log } = await open(createSite({ fallback: true }));

          assert.strictEqual(await router.load('home'), true);
          assert.strictEqual(await router.load('about'), true);
          assert.strictEqual(await router.load('home'), true);
          assert.deepStrictEqual(log, [homeAtRoot, homeAtRoot]);

          await au.stop(true);
        });
      });

      describe('where the route id is looked for', function () {
        it('AUR3413 gives the whole path where the route id is behind a route that took a part of the path, and no route id for such a part', async function () {
          const { au, host, router, log } = await open(createSite());

          // The error quotes what the workspace left of the path. The path to the route is a spelling for the whole
          // path, which does not go in the place of that part, so the error leaves it to the warning.
          assert.strictEqual(
            firstLine(await rejection(() => router.load('workspace/settings-id'))),
            notFound('settings-id', workspacePath) + isNoPath(gistOf('settings-id', workspacePath)),
          );
          assert.deepStrictEqual(log, [
            warning('settings-id', workspacePath, isIdOf(workspacePath, 'settings'), pathOrId('/workspace/settings')),
          ]);

          // Written where the part was, the path to the route names no route; written as the whole path, it opens it.
          assert.match(await rejection(() => router.load('workspace//workspace/settings')), /^AUR3401:/);
          assert.strictEqual(await router.load('/workspace/settings'), true);
          assert.html.textContent(host, 'workspace settings');

          await au.stop(true);
        });

        it('AUR3413 gives a path without a prefix, and the route id, for a path below a route id of the same call', async function () {
          const { au, host, router, log } = await open(createSite());

          assert.strictEqual(
            firstLine(await rejection(() => router.load({ route: 'workspace', children: [{ path: 'settings-id' }] }))),
            notFound('settings-id', workspacePath) + isNoPath(settingsGist),
          );
          assert.deepStrictEqual(log, [settingsAtWorkspace]);

          for (const child of [{ path: 'settings' }, { route: 'settings-id' }]) {
            assert.strictEqual(await router.load({ route: 'workspace', children: [child] }), true);
            assert.html.textContent(host, 'workspace settings');
            assert.strictEqual(await router.load('about'), true);
          }

          await au.stop(true);
        });

        // A board with two viewports, below a root that has a route id of its own.
        function createBoardSite() {
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @customElement({ name: 'list-page', template: 'list' })
          class List { }
          @customElement({ name: 'chart-page', template: 'chart' })
          class Chart { }
          @route({ routes: [{ id: 'list-id', path: 'list', component: List }, { path: 'chart', component: Chart }] })
          @customElement({ name: 'board-layout', template: 'board <au-viewport name="left"></au-viewport><au-viewport name="right"></au-viewport>' })
          class Board {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({ routes: [{ id: 'home', path: 'welcome', component: Welcome }, { path: 'board', component: Board }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }
          return { App };
        }
        const boardPath = 'app-root/board-layout';
        const listIdAtBoard = warning('list-id', boardPath, isIdOf(boardPath, 'list'), pathOrId('list', 'list-id'));
        const listIdGist = (where: string) => gistOf('list-id', where, '\'list\'', '{ route: \'list-id\' }');

        it('AUR3413 gives a path without a prefix, and the route id, for a path behind a route id of the same call, and looks no further up', async function () {
          const { App } = createBoardSite();
          const { au, host, router, vm, log } = await open(App);
          assert.strictEqual(await router.load('board'), true);
          const board = vm<{ contextRouter: IContextRouter }>('board-layout');

          // The route id selects the board for both targets.
          assert.strictEqual(
            firstLine(await rejection(() => board.contextRouter.load([{ route: 'chart' }, 'list-id']))),
            notFound('list-id', boardPath) + isNoPath(listIdGist(boardPath)),
          );
          assert.deepStrictEqual(log, [listIdAtBoard]);
          log.length = 0;

          // A URL has no room for the second page, which the router says of a navigation that writes one.
          for (const second of ['list', { route: 'list-id' }]) {
            assert.strictEqual(await board.contextRouter.load([{ route: 'chart' }, second], { historyStrategy: 'none' }), true);
            assert.html.textContent(host, 'board chartlist');
            assert.strictEqual(await board.contextRouter.load('chart', { historyStrategy: 'none' }), true);
          }

          // Behind a route id a path cannot lead to a route of a parent, and neither can a route id.
          assert.match(await rejection(() => board.contextRouter.load([{ route: 'chart' }, 'home'])), /^AUR3401:/);
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('AUR3413 looks no further up for a path behind another path of the same call either: the targets of one call share one routing context', async function () {
          const { App } = createBoardSite();
          const { au, host, router, vm, log } = await open(App);
          assert.strictEqual(await router.load('board'), true);
          const board = vm<{ contextRouter: IContextRouter }>('board-layout');

          assert.strictEqual(
            firstLine(await rejection(() => board.contextRouter.load(['chart', 'list-id']))),
            notFound('list-id', boardPath) + isNoPath(listIdGist(boardPath)),
          );
          assert.deepStrictEqual(log, [listIdAtBoard]);
          log.length = 0;

          assert.strictEqual(await board.contextRouter.load(['chart', { route: 'list-id' }], { historyStrategy: 'none' }), true);
          assert.html.textContent(host, 'board chartlist');

          // A route id behind another target is looked up in that one routing context, and a '../' there moves the whole call.
          assert.match(await rejection(() => board.contextRouter.load(['chart', 'home'])), /^AUR3401:/);
          assert.match(await rejection(() => board.contextRouter.load(['chart', { route: 'home' }])), /^AUR3405:/);
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('AUR3413 gives a path without a prefix behind a route id of the same call at the root as well, where a path cannot start with / either', async function () {
          @customElement({ name: 'list-page', template: 'list' })
          class List { }
          @customElement({ name: 'chart-page', template: 'chart' })
          class Chart { }
          @route({ routes: [{ id: 'list-id', path: 'list', component: List }, { path: 'chart', component: Chart }] })
          @customElement({ name: 'app-root', template: '<au-viewport name="left"></au-viewport><au-viewport name="right"></au-viewport>' })
          class App { }

          const { au, host, router, log } = await open(App);

          assert.strictEqual(
            firstLine(await rejection(() => router.load([{ route: 'chart' }, 'list-id']))),
            notFound('list-id', 'app-root') + isNoPath(listIdGist('app-root')),
          );
          assert.deepStrictEqual(log, [
            warning('list-id', 'app-root', isIdOf('app-root', 'list'), pathOrId('list', 'list-id')),
          ]);

          assert.match(await rejection(() => router.load([{ route: 'chart' }, '/list'])), /^AUR3408:/);
          assert.strictEqual(await router.load([{ route: 'chart' }, 'list'], { historyStrategy: 'none' }), true);
          assert.html.textContent(host, 'chartlist');

          await au.stop(true);
        });

        // A layout that the root shows by its empty route path hands a path on to its own routes.
        function createShellSite(idAtRoot: boolean, links: string = '') {
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @customElement({ name: 'news-page', template: 'news' })
          class News { }
          @route({ routes: [{ ...(idAtRoot ? {} : { id: 'home' }), path: 'welcome', component: Welcome }, { path: 'news', component: News }] })
          @customElement({ name: 'shell-layout', template: 'shell <au-viewport></au-viewport>' })
          class Shell {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({ routes: [{ ...(idAtRoot ? { id: 'home' } : {}), path: '', component: Shell }] })
          @customElement({ name: 'app-root', template: `${links}<au-viewport></au-viewport>` })
          class App { }
          return App;
        }
        const shellPath = 'app-root/shell-layout';
        const homeIsTheShell = warning('home', shellPath, isIdOf('app-root', ''), pathOrId('/', 'home'));

        it('AUR3413: the route id of the layout that took nothing of the path, whose path from the root is /', async function () {
          const { au, host, router, log } = await open(createShellSite(true));
          assert.html.textContent(host, 'shell');
          assert.strictEqual(await router.load('news'), true);

          assert.strictEqual(firstLine(await rejection(() => router.load('home'))), notFound('home', shellPath) + isNoPath(gistOf('home', 'app-root', '\'/\'', '{ route: \'home\' }')));
          assert.deepStrictEqual(log, [homeIsTheShell]);

          for (const instruction of ['/', { route: 'home' }]) {
            assert.strictEqual(await router.load(instruction), true);
            assert.html.textContent(host, 'shell');
            assert.strictEqual(await router.load('news'), true);
          }

          await au.stop(true);
        });

        it('AUR3413: a link to the route id of such a layout gets nothing when it is bound, because the layout takes the path, and the warning when it is clicked', async function () {
          const { au, host, click, log } = await open(createShellSite(true, '<a load="home"></a>'));
          assert.deepStrictEqual(log, [], 'when the link is bound');

          await click('a');
          assert.html.textContent(host, 'shell');
          assert.deepStrictEqual(log, [homeIsTheShell]);

          await au.stop(true);
        });

        it('AUR3413 gives the path alone for a route id of such a layout, which a route id written at the root does not find', async function () {
          const { au, host, router, vm, log } = await open(createShellSite(false));

          assert.strictEqual(firstLine(await rejection(() => router.load('home'))), notFound('home', shellPath) + isNoPath(gistOf('home', shellPath, '\'/welcome\'')));
          assert.deepStrictEqual(log, [
            warning('home', shellPath, isIdOf(shellPath, 'welcome'), pathOrId('/welcome')),
          ]);
          assert.match(await rejection(() => router.load({ route: 'home' })), /^AUR3405:/);
          assert.strictEqual(await router.load('/welcome'), true);
          assert.html.textContent(host, 'shell welcome');
          log.length = 0;

          // Written in the layout itself, the path starts where the route id is.
          assert.strictEqual(await router.load('news'), true);
          const shell = vm<{ contextRouter: IContextRouter }>('shell-layout');
          assert.match(await rejection(() => shell.contextRouter.load('home')), /^AUR3401:/);
          assert.deepStrictEqual(log, [
            warning('home', shellPath, isIdOf(shellPath, 'welcome'), pathOrId('welcome', 'home')),
          ]);

          await au.stop(true);
        });

        it('AUR3413 gives the path alone where a nearer parent has a route with that route path, which a route id would find first', async function () {
          // The items page renders a viewport, so the path starts at the page. Without one it would be resolved from
          // the workspace, where it names a route.
          const { au, host, items, log } = await openItems({ itemsViewport: true });

          // The workspace has the route path 'reports', and the root has the route id 'reports' for another route.
          assert.strictEqual(
            firstLine(await rejection(() => items.contextRouter.load('reports'))),
            notFound('reports', itemsPath) + routeOfAncestor('reports', 'workspace-layout', 'items-page', '../reports'),
          );
          assert.deepStrictEqual(log, [
            warning('reports', itemsPath, isIdOf('app-root', 'report-list'), pathOrId('../../report-list')),
          ]);

          assert.strictEqual(await items.contextRouter.load({ route: 'reports' }), true);
          assert.html.textContent(host, 'workspace reports');
          assert.strictEqual(await items.router.load('workspace/items'), true);
          assert.strictEqual(await items.router.load('../../report-list', { context: host.querySelector('items-page')! }), true);
          assert.html.textContent(host, 'report list');

          await au.stop(true);
        });

        it('AUR3413 gives the path alone where a nearer parent has a route that was known by that text before its component was loaded', async function () {
          @customElement({ name: 'report-list', template: 'report list' })
          class ReportList { }
          // The component declares an id, so its route has two: that one, and the route path that was its id before.
          @route({ id: 'monthly' })
          @customElement({ name: 'reports-page', template: 'reports' })
          class Reports { }
          // The page renders a viewport, so a path that is written in it starts at the page.
          @customElement({ name: 'items-page', template: 'items<au-viewport></au-viewport>' })
          class Items {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({
            routes: [
              { path: 'items', component: Items },
              // stand-in for `component: () => import('./reports-page')`
              { path: 'reports', component: (() => Promise.resolve({ default: Reports })) as unknown as RouteType },
            ],
          })
          @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
          class Workspace { }
          @route({ routes: [{ id: 'reports', path: 'report-list', component: ReportList }, { path: 'workspace', component: Workspace }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const { au, host, router, vm, log } = await open(App);
          assert.strictEqual(await router.load('workspace/reports'), true);
          assert.strictEqual(await router.load('workspace/items'), true);
          const items = vm<{ contextRouter: IContextRouter }>('items-page');
          // The router has said that the route of the workspace has two ids now.
          log.length = 0;

          assert.match(await rejection(() => items.contextRouter.load('reports')), /^AUR3401:/);
          assert.deepStrictEqual(log, [
            warning('reports', itemsPath, isIdOf('app-root', 'report-list'), pathOrId('../../report-list')),
          ]);
          assert.strictEqual(await items.contextRouter.load({ route: 'reports' }), true);
          assert.html.textContent(host, 'workspace reports', 'the route id finds the route of the workspace first');

          await au.stop(true);
        });

        it('AUR3413: a route id that the component of the route declares, and one of a route that is loaded on demand, which is not loaded for the message', async function () {
          @route({ id: 'profile-id', path: 'profile' })
          @customElement({ name: 'profile-page', template: 'profile' })
          class Profile { }
          @customElement({ name: 'archive-page', template: 'archive' })
          class Archive { }
          let imports = 0;
          @route({
            routes: [
              Profile,
              // stand-in for `component: () => import('./archive-page')`
              { id: 'archive-id', path: 'archive', component: (() => { ++imports; return Promise.resolve({ default: Archive }); }) as unknown as RouteType },
            ],
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const { au, router, log } = await open(App);

          assert.match(await rejection(() => router.load('profile-id')), /^AUR3401:/);
          assert.match(await rejection(() => router.load('archive-id')), /^AUR3401:/);
          assert.deepStrictEqual(log, [
            warning('profile-id', 'app-root', isIdOf('app-root', 'profile'), pathOrId('/profile', 'profile-id')),
            warning('archive-id', 'app-root', isIdOf('app-root', 'archive'), pathOrId('/archive', 'archive-id')),
          ]);
          assert.strictEqual(imports, 0, 'a message must not import a page');

          await au.stop(true);
        });

        it('AUR3413 leaves an optional parameter out of a path, takes values for the rest of a path, and writes ./ for a route path without text below the root', async function () {
          @customElement({ name: 'list-page', template: 'list ${page}' })
          class List {
            public page: string = '';
            public loading(params: Params): void { this.page = params.page ?? ''; }
          }
          @customElement({ name: 'files-page', template: 'files ${rest}' })
          class Files {
            public rest: string = '';
            public loading(params: Params): void { this.rest = params.rest ?? ''; }
          }
          @customElement({ name: 'summary-page', template: 'summary' })
          class Summary { }
          @route({
            routes: [
              { id: 'overview', path: '', component: Summary },
              { id: 'list-id', path: 'list/:page?', component: List },
              { id: 'files-id', path: 'files/*rest', component: Files },
            ],
          })
          @customElement({ name: 'section-layout', template: 'section <au-viewport></au-viewport>' })
          class Section {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({ routes: [{ path: 'section', component: Section }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const { au, host, router, vm, log } = await open(App);
          assert.strictEqual(await router.load('section/list'), true);
          const section = vm<{ contextRouter: IContextRouter }>('section-layout');
          const sectionPath = 'app-root/section-layout';

          for (const id of ['list-id', 'files-id', 'overview']) {
            assert.match(await rejection(() => section.contextRouter.load(id)), /^AUR3401:/, id);
          }
          assert.deepStrictEqual(log, [
            warning('list-id', sectionPath, isIdOf(sectionPath, 'list/:page?'), pathOrId('list', 'list-id')),
            // A path names a route with the rest of a path only where it has a value for that rest.
            warning('files-id', sectionPath, isIdOf(sectionPath, 'files/*rest'), idOrPathWithValues('files-id', 'files/*rest', '{ rest: ... }')),
            warning('overview', sectionPath, isIdOf(sectionPath, ''), pathOrId('./', 'overview')),
          ]);

          for (const [path, shows] of [
            ['list', 'section list'],
            [{ path: 'files/*rest', params: { rest: 'a/b' } }, 'section files a/b'],
            [{ route: 'files-id', params: { rest: 'c' } }, 'section files c'],
            ['./', 'section summary'],
          ] as [path: NavigationInstruction, shows: string][]) {
            assert.strictEqual(await section.contextRouter.load(path), true);
            assert.html.textContent(host, shows);
          }

          await au.stop(true);
        });

        it('AUR3413 gives a path that starts where the path was written, as its route id does: what the components above show next to it stays', async function () {
          @customElement({ name: 'summary-page', template: 'summary' })
          class Summary { }
          @customElement({ name: 'list-page', template: 'list' })
          class List { }
          @customElement({ name: 'notes-page', template: 'notes' })
          class Notes { }
          @route({ routes: [{ id: 'overview', path: '', component: Summary }, { path: 'list', component: List }] })
          @customElement({ name: 'section-layout', template: 'section <au-viewport></au-viewport>' })
          class Section {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          // The root shows two pages next to each other.
          @route({ routes: [{ path: 'section', component: Section }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: '<au-viewport name="main"></au-viewport> | <au-viewport name="side" default.bind="null"></au-viewport>' })
          class App { }

          const { au, host, router, vm, log } = await open(App);
          const sectionPath = 'app-root/section-layout';
          const openBoth = async () => {
            assert.strictEqual(await router.load([{ path: 'section/list', viewport: 'main' }, { path: 'notes', viewport: 'side' }]), true);
            assert.html.textContent(host, 'section list | notes');
            log.length = 0;
            return vm<{ contextRouter: IContextRouter }>('section-layout').contextRouter;
          };

          assert.match(await rejection(async () => (await openBoth()).load('overview')), /^AUR3401:/);
          // A URL has room for one of the two pages, which the router says of every navigation that writes such a URL.
          assert.deepStrictEqual(log.filter(line => !line.startsWith('AUR3407:')), [
            warning('overview', sectionPath, isIdOf(sectionPath, ''), pathOrId('./', 'overview')),
          ]);

          // Both spellings are navigations of the section, as the path was: the notes next to the section stay.
          for (const instruction of ['./', { route: 'overview' }]) {
            assert.strictEqual(await (await openBoth()).load(instruction), true);
            assert.html.textContent(host, 'section summary | notes');
          }
          // The absolute path of the same route is a navigation of the root, which replaces everything that the root shows.
          assert.strictEqual(await (await openBoth()).load('/section'), true);
          assert.html.textContent(host, 'section summary |');

          await au.stop(true);
        });
      });

      describe('when a link gets a path, and when a path is generated', function () {
        it('AUR3413 is written once for a path in a routing context, however many links have it', async function () {
          const { au, host, log } = await open(createSite({ links: '<a repeat.for="i of 300" load="home"></a><a href="home"></a>' }));

          assert.strictEqual(host.querySelectorAll('a').length, 301);
          assert.deepStrictEqual(log, [homeAtRoot]);

          await au.stop(true);
        });

        it('AUR3413 is written for a link next to a route that has the empty route path and another one: that route takes nothing of the path', async function () {
          @customElement({ name: 'home-page', template: 'home' })
          class Home { }
          @customElement({ name: 'about-page', template: 'about' })
          class About { }
          @route({ routes: [{ path: ['', 'home'], component: Home }, { id: 'about-id', path: 'about', component: About }] })
          @customElement({ name: 'app-root', template: '<a load="about-id"></a><a load="home"></a><au-viewport></au-viewport>' })
          class App { }

          const { au, log } = await open(App);

          assert.deepStrictEqual(log, [
            warning('about-id', 'app-root', isIdOf('app-root', 'about'), pathOrId('/about', 'about-id')),
          ]);

          await au.stop(true);
        });

        it('AUR3413 is written for a link whose instructions are there only when a route was waited for', async function () {
          @customElement({ name: 'start-page', template: 'start' })
          class Start { }
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @customElement({ name: 'archive-page', template: 'archive' })
          class Archive { }
          @route({
            routes: [
              { path: '', component: Start },
              { id: 'home', path: 'welcome', component: Welcome },
              // stand-in for `component: () => import('./archive-page')`
              { path: 'archive', component: (() => Promise.resolve({ default: Archive })) as unknown as RouteType },
            ],
          })
          @customElement({ name: 'app-root', template: '<a load.bind="targets"></a><au-viewport></au-viewport>' })
          class App {
            // The route of the second page is only known when its module is loaded, which the link waits for.
            public readonly targets: NavigationInstruction[] = ['home', { route: Archive }];
          }

          const { au, log } = await open(App);

          // The link has two targets, and its href has room for one, which the router says as well.
          assert.strictEqual(log.length, 2, log.join(' | '));
          assert.strictEqual(log[0], homeAtRoot);
          assert.strictEqual(log[1].startsWith('AUR3411:'), true, log[1]);

          await au.stop(true);
        });

        it('AUR3413 gives a path without a prefix for a link whose path stands behind a route id, at the root as well', async function () {
          @customElement({ name: 'list-page', template: 'list' })
          class List { }
          @customElement({ name: 'chart-page', template: 'chart' })
          class Chart { }
          @route({ routes: [{ id: 'list-id', path: 'list', component: List }, { path: 'chart', component: Chart }] })
          @customElement({ name: 'app-root', template: '<a load.bind="targets"></a><au-viewport name="left"></au-viewport><au-viewport name="right"></au-viewport>' })
          class App {
            public readonly targets: NavigationInstruction[] = [{ route: 'chart' }, 'list-id'];
          }

          const { au, log } = await open(App);

          // The link has two targets, and its href has room for one, which the router says as well.
          assert.strictEqual(log.length, 2, log.join(' | '));
          assert.strictEqual(log[0], warning('list-id', 'app-root', isIdOf('app-root', 'list'), pathOrId('list', 'list-id')));
          assert.strictEqual(log[1].startsWith('AUR3411:'), true, log[1]);

          await au.stop(true);
        });

        it('AUR3413 is written once for a path in each routing context in which it is a route id, for links and for generated paths', async function () {
          @customElement({ name: 'list-page', template: 'list' })
          class List { }
          @customElement({ name: 'entries-page', template: 'entries' })
          class Entries { }
          // 'list-id' is a route id of the root and of the workspace, for two routes.
          @route({ routes: [{ id: 'list-id', path: 'entries', component: Entries }] })
          @customElement({ name: 'workspace-layout', template: 'workspace<a load="list-id"></a><a href="list-id"></a> <au-viewport></au-viewport>' })
          class Workspace {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({ routes: [{ id: 'list-id', path: 'list', component: List }, { path: 'workspace', component: Workspace }] })
          @customElement({ name: 'app-root', template: '<a load="list-id"></a><a href="list-id"></a><au-viewport></au-viewport>' })
          class App { }

          const { au, router, vm, log } = await open(App);
          const atRoot = warning('list-id', 'app-root', isIdOf('app-root', 'list'), pathOrId('/list', 'list-id'));
          const atWorkspace = warning('list-id', workspacePath, isIdOf(workspacePath, 'entries'), pathOrId('entries', 'list-id'));
          assert.deepStrictEqual(log, [atRoot], 'for the links of the root');

          assert.strictEqual(await router.load('workspace'), true);
          assert.deepStrictEqual(log, [atRoot, atWorkspace], 'for the links of the workspace');

          // Each routing context has said it now: neither says it again, for a path that is generated or for a link.
          const workspace = vm<{ contextRouter: IContextRouter }>('workspace-layout');
          assert.strictEqual(await workspace.contextRouter.generatePath('list-id'), 'list-id');
          assert.strictEqual(await router.generatePath('list-id'), urlOf('list-id'));
          assert.strictEqual(await router.load('/'), true);
          assert.strictEqual(await router.load('workspace'), true);
          assert.deepStrictEqual(log, [atRoot, atWorkspace]);

          await au.stop(true);
        });

        it('AUR3413 is written for a link in the template of a component below the root, where its path starts', async function () {
          const { au, log } = await openWorkspace({ workspaceLinks: '<a load="settings-id"></a>' });

          assert.deepStrictEqual(log, [settingsAtWorkspace]);

          await au.stop(true);
        });

        it('AUR3413 is written for a link whose path starts at another component by its prefix', async function () {
          const { au, log } = await openItems({ workspaceLinks: '<a load="/home"></a>', itemsLinks: '<a load="../settings-id"></a><a load="../home"></a>' });

          // '../home' starts at the workspace, which has no route with that route id. The path that the text gives for
          // '../settings-id' has the ../ that the link has.
          assert.deepStrictEqual(log, [homeAtRoot, warning('settings-id', workspacePath, isIdOf(workspacePath, 'settings'), pathOrId('../settings', 'settings-id'))]);

          await au.stop(true);
        });

        it('AUR3413 is written for a link whose path comes with params and has no segment for them', async function () {
          const { au, host, log } = await open(createSite({ links: '<a load="path: user; params.bind: { id: 7 }"></a>' }));

          assert.strictEqual(host.querySelector('a')!.getAttribute('href')!.endsWith(useHash ? '/#/user?id=7' : '/user?id=7'), true, 'the values went to the query');
          assert.deepStrictEqual(log, [userAtRoot]);

          await au.stop(true);
        });

        it('AUR3413 is not written for a link whose path names a route, with or without params that go to the query, nor for a link by route', async function () {
          // 'products' is the route id of a route and the route path of that same route.
          const { au, host, log } = await open(createSite({
            links: `<a load="about"></a><a href="start"></a><a load="users/7"></a><a load="products"></a><a href="products"></a><a load="route: home"></a><a load="route: user; params.bind: { id: 7 }"></a><a id="filter" load="path: products; params.bind: { category: 'shoes' }"></a>`,
          }));

          assert.strictEqual(host.querySelector('#filter')!.getAttribute('href')!.endsWith(useHash ? '/#/products?category=shoes' : '/products?category=shoes'), true);
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('AUR3413 is written again for another path, and not again for a path that a link had before, nor after a navigation', async function () {
          const { au, host, router, log } = await open(createSite({ links: '<a load.bind="target"></a>' }));
          const root = CustomElement.for<{ target: unknown }>(host).viewModel;
          assert.deepStrictEqual(log, [homeAtRoot]);

          // After a navigation the link writes its href again, and looks nothing up.
          assert.strictEqual(await router.load('about'), true);
          assert.strictEqual(await router.load('start'), true);
          assert.deepStrictEqual(log, [homeAtRoot]);

          root.target = 'user';
          await tasksSettled();
          assert.deepStrictEqual(log, [homeAtRoot, userAtRoot]);

          root.target = 'home';
          await tasksSettled();
          root.target = { path: 'home' };
          await tasksSettled();
          assert.deepStrictEqual(log, [homeAtRoot, userAtRoot]);

          await au.stop(true);
        });

        type SiteApp = Awaited<ReturnType<typeof open>>;
        for (const [who, generate] of [
          ['IRouter.generatePath', ({ router }, instruction) => router.generatePath(instruction)],
          ['IRouter.generatePath with the routing context of the root', ({ router, root }, instruction) => router.generatePath(instruction, root)],
          ['generateRootedPath of a routing context', ({ root }, instruction) => root.generateRootedPath(instruction)],
          ['generateRelativePath of a routing context', ({ root }, instruction) => root.generateRelativePath(instruction)],
        ] as [who: string, generate: (app: SiteApp, instruction: NavigationInstruction | NavigationInstruction[]) => string | Promise<string>][]) {
          it(`AUR3413 is written once for a path that is generated again and again, in whichever form - ${who}`, async function () {
            const app = await open(createSite());

            // The path is written as it is given: a path generator does not ask whether a path names a route.
            for (const instruction of ['home', 'home', { path: 'home' }, ['home']]) {
              assert.strictEqual(await generate(app, instruction), urlOf('home'));
            }
            assert.deepStrictEqual(app.log, [homeAtRoot]);

            // The path with params is told what the path alone is told, and that has been said.
            assert.strictEqual(await generate(app, 'user'), urlOf('user'));
            assert.strictEqual(await generate(app, { path: 'user', params: { id: '7' } }), urlOf('user?id=7'));
            assert.strictEqual(await generate(app, 'about'), urlOf('about'));
            assert.deepStrictEqual(app.log, [homeAtRoot, userAtRoot]);

            await app.au.stop(true);
          });
        }

        it('AUR3413 is written for a path that IContextRouter.generatePath is given, and looks at the routing context of the component alone', async function () {
          const { au, workspace, router, log } = await openWorkspace();

          assert.strictEqual(await workspace.contextRouter.generatePath('settings-id'), 'settings-id');
          assert.strictEqual(await workspace.contextRouter.generatePath('home'), 'home');
          assert.strictEqual(await router.generatePath('settings-id'), urlOf('settings-id'));
          assert.deepStrictEqual(log, [settingsAtWorkspace]);

          await au.stop(true);
        });

        it('AUR3413 is written once for a path, whether a link has it or a path is generated for it', async function () {
          const { au, router, root, log } = await open(createSite({ links: '<a load="home"></a>' }));

          assert.strictEqual(await router.generatePath('home'), urlOf('home'));
          assert.strictEqual(await root.generateRootedPath('home'), urlOf('home'));
          assert.deepStrictEqual(log, [homeAtRoot]);

          await au.stop(true);
        });

        it('AUR3413 is not written where instructions are created, nor where it is asked whether they are shown', async function () {
          const { au, router, root, log } = await open(createSite());

          router.createViewportInstructions('home', null, null);
          assert.strictEqual(router.isActive('home', root), false);
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('AUR3413 is not written while the routes of the component are still being resolved: one of them can have the path', async function () {
          @customElement({ name: 'start-page', template: 'start' })
          class Start { }
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @customElement({ name: 'about-page', template: 'about' })
          class About { }
          @route('home')
          @customElement({ name: 'home-page', template: 'home' })
          class Home { }
          // The module of the home page arrives after the links are bound. Until then nobody knows its route path.
          let arrive!: (module: { default: Class<object> }) => void;
          const module = new Promise<{ default: Class<object> }>(res => { arrive = res; });
          @route({
            routes: [
              { path: '', component: Start },
              { id: 'home', path: 'welcome', component: Welcome },
              { id: 'about-id', path: 'about', component: About },
              module as unknown as RouteType,
            ],
          })
          @customElement({ name: 'app-root', template: '<a href="home"></a><a load="about-id"></a><au-viewport></au-viewport>' })
          class App { }

          const { au, host, router, started, log } = await start(App);
          for (let i = 0; host.querySelector('a') === null && i < 100; ++i) await new Promise(res => setTimeout(res));
          assert.strictEqual(host.querySelector('a')!.getAttribute('href')!.endsWith(useHash ? '/#/home' : '/home'), true, 'the link by href is bound');
          assert.deepStrictEqual(log, [], 'while the routes are being resolved');

          arrive({ default: Home });
          await started;

          // When the module is there, 'home' is the route id of one route and the route path of another, which is said
          // once for the table. The link by load looks its path up when the routes are there, and 'home' is a route path
          // by then.
          assert.deepStrictEqual(log, [
            `AUR3180: 'home' is the route id of the route with the route path 'welcome' in 'app-root', and a route path of another route there. As a path, 'home' opens that other route; in 'route' (load="route: home" in a template, { route: 'home' } in code), it opens the route with the route path 'welcome'. So that 'home' names one route, give the route with the route path 'welcome' another route id, and use the new one wherever 'home' is written in 'route'.`,
            warning('about-id', 'app-root', isIdOf('app-root', 'about'), pathOrId('/about', 'about-id')),
          ]);
          assert.strictEqual(await router.load('home'), true);
          assert.html.textContent(host, 'home');

          await au.stop(true);
        });

        it('AUR3413 is not written for a link by instructions that name a route by its id, also where that route was not looked up when they were created', async function () {
          @customElement({ name: 'start-page', template: 'start' })
          class Start { }
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @customElement({ name: 'late-page', template: 'late' })
          class Late { }
          let arrive!: (module: { default: Class<object> }) => void;
          const module = new Promise<{ default: Class<object> }>(res => { arrive = res; });
          @route({
            routes: [
              { path: '', component: Start },
              { id: 'home', path: 'welcome', component: Welcome },
              module as unknown as RouteType,
            ],
          })
          @customElement({ name: 'app-root', template: '<a load.bind="target"></a><au-viewport></au-viewport>' })
          class App {
            public target: unknown = null;
          }

          const { au, host, router, started, click, log } = await start(App);
          // While the routes are being resolved, instructions are created without their route.
          const byId = router.createViewportInstructions({ route: 'home' }, null, null);
          arrive({ default: Late });
          await started;

          CustomElement.for<App>(host).viewModel.target = byId;
          await tasksSettled();
          assert.deepStrictEqual(log, []);

          // The route id is looked up when the instructions are navigated to.
          await click('a');
          assert.html.textContent(host, 'welcome');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('AUR3413 is not written, and the link is bound, where a parameter route cannot read the path', async function () {
          @customElement({ name: 'half-page', template: 'half' })
          class Half { }
          @customElement({ name: 'entry-page', template: 'entry' })
          class Entry { }
          // ':key' decodes what it matches, and '50%' does not decode.
          @route({ routes: [{ id: '50%', path: 'half', component: Half }, { path: ':key', component: Entry }] })
          @customElement({ name: 'app-root', template: '<a load="50%"></a><au-viewport></au-viewport>' })
          class App { }

          const { au, host, log } = await open(App);

          assert.strictEqual(host.querySelector('a')!.getAttribute('href')!.endsWith(useHash ? '/#/50%' : '/50%'), true);
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        describe('with useEagerLoading', function () {
          it('AUR3413 is written for a link at the root and for one below it, and for the navigation of a call', async function () {
            const { au, host, router, vm, log } = await open(
              createSite({ links: '<a load="home"></a><a load="about"></a>', workspaceLinks: '<a load="settings-id"></a><a load="settings"></a>' }),
              { useEagerLoading: true },
            );
            assert.deepStrictEqual(log, [homeAtRoot]);

            assert.strictEqual(await router.load('workspace'), true);
            assert.deepStrictEqual(log, [homeAtRoot, settingsAtWorkspace]);

            const workspace = vm<Component>('workspace-layout');
            assert.match(await rejection(() => workspace.contextRouter.load('settings-id')), /^AUR3401:/);
            assert.html.textContent(host, 'workspace');
            assert.deepStrictEqual(log, [homeAtRoot, settingsAtWorkspace, settingsAtWorkspace]);

            await au.stop(true);
          });

          it('AUR3413 is not written for a link where the shared route table answers with a route of another component', async function () {
            @customElement({ name: 'tools-page', template: 'tools' })
            class Tools { }
            @customElement({ name: 'utilities-page', template: 'utilities' })
            class Utilities { }
            // The routes of a component that has the empty route path alone have no path in front of them in the shared
            // route table, like the routes of the root. The component renders no viewport: only its routes matter here.
            @route({ routes: [{ path: 'tools', component: Tools }] })
            @customElement({ name: 'menu-page', template: 'menu' })
            class Menu { }
            @route({ routes: [{ path: '', component: Menu }, { id: 'tools', path: 'utilities', component: Utilities }] })
            @customElement({ name: 'app-root', template: '<a load="tools"></a><au-viewport></au-viewport>' })
            class App { }

            const { au, host, log } = await open(App, { useEagerLoading: true });

            assert.html.textContent(host, 'menu');
            assert.deepStrictEqual(log, []);

            await au.stop(true);
          });
        });
      });

      // A navigation that keeps the page builds the route tree of that page again. What a development build said
      // about the page when it was opened is not said again for it.
      describe('a pager on a page that a development build warned about', function () {
        /**
         * Opens a page with `navigate`, which writes one warning with the code `code`, and clicks three links that
         * change the query of that page. `shows` is what the page shows, before and after.
         */
        async function assertWarnedOnce(App: Class<object>, navigate: (app: Awaited<ReturnType<typeof open>>) => Promise<unknown>, code: string, shows: string, path: string) {
          const app = await open(App);
          const { au, host, click, log, current } = app;

          await navigate(app);
          assert.html.textContent(host, shows);
          const opened = [...log];
          assert.strictEqual(opened.length, 1, `one warning when the page is opened: ${opened.join(' | ')}`);
          assert.strictEqual(opened[0].startsWith(`${code}:`), true, opened[0]);

          for (const page of [1, 2, 3]) {
            await click(`#p${page}`);
            assert.strictEqual(current.url, urlOf(`${path}?page=${page}`));
            assert.html.textContent(host, shows);
          }
          assert.deepStrictEqual(log, opened, 'nothing is said about the page again');

          await au.stop(true);
        }
        const pager = '<a id="p1" load="?page=1"></a><a id="p2" load="?page=2"></a><a id="p3" href="?page=3"></a>';

        // A section with a page, next to a page that is named like a path which the section has no route for.
        function createSectionSite(routes: { path: string; component: Class<object> }[], fallback: boolean) {
          @customElement({ name: 'settings-page', template: 'settings' })
          class Settings { }
          @customElement({ name: 'missing-page', template: 'missing' })
          class Missing { }
          @route({ routes })
          @customElement({ name: 'section-layout', template: 'section <au-viewport></au-viewport>' })
          class Section {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({
            routes: [
              { path: 'section', component: Section },
              { path: 'settings', component: Settings },
              { path: 'missing', component: Missing },
            ],
            ...(fallback ? { fallback: 'missing' } : {}),
          })
          @customElement({ name: 'app-root', template: `${pager}<au-viewport></au-viewport>` })
          class App { }
          return App;
        }
        const loadSettingsFromSection = async ({ router, vm }: Awaited<ReturnType<typeof open>>) => {
          assert.strictEqual(await router.load('section'), true);
          return vm<{ contextRouter: IContextRouter }>('section-layout').contextRouter.load('settings');
        };

        it('AUR3410 is written once for a page that a fallback shows for a path that names a route of the parent', async function () {
          @customElement({ name: 'note-page', template: 'note' })
          class Note { }

          await assertWarnedOnce(createSectionSite([{ path: 'note', component: Note }], true), loadSettingsFromSection, 'AUR3410', 'section missing', 'section/settings');
        });

        it('AUR3409 is written once for a page that a parameter route shows for a path that names a route of the parent', async function () {
          @customElement({ name: 'entry-page', template: 'entry ${key}' })
          class Entry {
            public key: string = '';
            public loading(params: Params): void { this.key = params.key!; }
          }

          await assertWarnedOnce(createSectionSite([{ path: ':key', component: Entry }], false), loadSettingsFromSection, 'AUR3409', 'section entry settings', 'section/settings');
        });

        it('AUR3407 is written once for a page next to a viewport that the URL does not carry', async function () {
          @customElement({ name: 'reports-page', template: 'reports' })
          class Reports { }
          @customElement({ name: 'notes-page', template: 'notes' })
          class Notes { }
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: `${pager}<au-viewport name="main"></au-viewport> <au-viewport name="side" default.bind="null"></au-viewport>` })
          class App { }

          await assertWarnedOnce(App, ({ router }) => router.load([{ path: 'reports', viewport: 'main' }, { path: 'notes', viewport: 'side' }]) as Promise<boolean>, 'AUR3407', 'reports notes', 'reports');
        });
      });

      // Nobody wrote a URL that the browser opens. Where LegacyUrlSyntax is not registered, such a URL is a path like
      // a string, and a route id in it names no route. The warning says so, and names what reads a route id in a URL
      // in the place of what to write.
      describe('a URL from the browser that is a route id', function () {
        const fromTheUrl = 'The path comes from the URL that the browser opened.';
        /** The sentence for a URL that an earlier version may have written, without its period. */
        const registerLegacyUrlSyntax = 'If an earlier version of the router wrote this URL, register LegacyUrlSyntax (an export of \'@aurelia/router\') along with RouterConfiguration to have URLs read in the legacy URL syntax';
        const aRouteIdInAUrl = `${registerLegacyUrlSyntax}, in which a route id can take the place of a path.`;
        const homeFromTheUrl = warning('home', 'app-root', 'it is the route id of a route in \'app-root\', and that route has the route path \'welcome\'; the path to that route is \'/welcome\'.', fromTheUrl, aRouteIdInAUrl);
        // A route that takes values: no path to it can be written from the URL, and LegacyUrlSyntax would not open it.
        const userFromTheUrl = warning('user', 'app-root', isIdOf('app-root', 'users/:id'), fromTheUrl);

        it('AUR3413 says of the URL that the browser opens the application with that nobody wrote it, and names LegacyUrlSyntax in the place of what to write', async function () {
          const { au, host, router, log } = await open(createSite({ fallback: true }), { url: browserUrl('home') });

          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [homeFromTheUrl]);

          // The same text in a string was written by somebody, who is told what to write.
          assert.strictEqual(await router.load('about'), true);
          assert.strictEqual(await router.load('home'), true);
          assert.deepStrictEqual(log, [homeFromTheUrl, homeAtRoot]);

          await au.stop(true);
        });

        it('AUR3413 says the same of a URL that the browser goes to, also where the first segment of the URL is the route id', async function () {
          const { au, host, browseTo, log } = await open(createSite({ fallback: true }));

          await browseTo(browserUrl('home/details'));
          assert.html.textContent(host, 'not found');
          await browseTo(browserUrl('about'));
          assert.html.textContent(host, 'about');
          assert.deepStrictEqual(log, [
            warning('home/details', 'app-root', 'its first segment, \'home\', is the route id of a route in \'app-root\', and that route has the route path \'welcome\'; the path to that route is \'/welcome/details\'.', fromTheUrl, aRouteIdInAUrl),
          ]);

          await au.stop(true);
        });

        it('AUR3413 is written in front of AUR3401 where no fallback answers for such a URL, and the error names the warning', async function () {
          const { started, log } = await start(createSite(), { url: browserUrl('home') });

          // The error has what the warning says of the URL, and names the warning.
          assert.strictEqual(
            firstLine(await rejection(() => started)),
            `${notFound('home', 'app-root')}'home' is the route id of a route in 'app-root'; the path to that route is '/welcome'. ${aRouteIdInAUrl} The warning AUR3413, logged before this error, has the details.`,
          );
          assert.deepStrictEqual(log, [homeFromTheUrl]);
        });

        it('AUR3413 is left out where no fallback answers and the URL has an @ as well: AUR3401 names LegacyUrlSyntax itself there', async function () {
          const path = 'home/details@side';
          const { started, log } = await start(createSite(), { url: browserUrl(path) });

          assert.strictEqual(firstLine(await rejection(() => started)), `${notFound(path, 'app-root')}${addToRoutesList(path, 'app-root')} ${registerLegacyUrlSyntax}.`);
          assert.deepStrictEqual(log, []);

          // Where a fallback answers, nothing else says what the URL is.
          const withFallback = await open(createSite({ fallback: true }), { url: browserUrl(path) });
          assert.html.textContent(withFallback.host, 'not found');
          assert.deepStrictEqual(withFallback.log, [
            // The path has a shape of the legacy URL syntax: the warning for the route id says what the path is, and the
            // other one names LegacyUrlSyntax.
            warning(path, 'app-root', startsWithIdOf('home', 'app-root', 'welcome'), fromTheUrl),
            `AUR3414: The path '${path}' matches no route path in 'app-root': in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. ${fromTheUrl} ${registerLegacyUrlSyntax}.`,
          ]);
          await withFallback.au.stop(true);
        });

        it('AUR3413 is written for the URL that the browser opens the application with, and for one that it goes to', async function () {
          const { au, host, browseTo, log } = await open(createSite({ fallback: true }), { url: browserUrl('home') });
          assert.html.textContent(host, 'not found');

          await browseTo(browserUrl('about'));
          assert.html.textContent(host, 'about');
          await browseTo(browserUrl('user'));
          assert.html.textContent(host, 'not found');
          // A URL names no values for parameters, so the warning for 'user' says no more than the one for 'home'.
          assert.deepStrictEqual(log, [
            homeFromTheUrl,
            userFromTheUrl,
          ]);

          await au.stop(true);
        });

        it('AUR3413 is not written for a URL that the browser goes back to where the application wrote its path, and was told what to write', async function () {
          const { au, host, router, browseTo, log, current } = await open(createSite({ fallback: true }));

          // The router writes the path of a navigation into the URL, also where a fallback answered for it.
          assert.strictEqual(await router.load('home'), true);
          assert.html.textContent(host, 'not found');
          assert.strictEqual(current.url, urlOf('home'));
          assert.strictEqual(await router.load('about'), true);
          assert.deepStrictEqual(log, [homeAtRoot]);

          // The browser goes to that URL again, as it does on Back.
          await browseTo(browserUrl('home'));
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [homeAtRoot], 'no earlier version of the router wrote that URL');

          // A URL whose path nobody was told about is told in the words for a URL.
          await browseTo(browserUrl('user'));
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [
            homeAtRoot,
            userFromTheUrl,
          ]);

          await au.stop(true);
        });

        it('AUR3413 is written for such a URL all the same where no fallback answers for it by then: the error of that navigation names the warning', async function () {
          @customElement({ name: 'start-page', template: 'start' })
          class Start { }
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @customElement({ name: 'about-page', template: 'about' })
          class About { }
          @customElement({ name: 'not-found', template: 'not found' })
          class NotFound { }
          // A fallback that answers until it is switched off.
          const fallback = { answers: true };
          @route({
            routes: [
              { path: ['', 'start'], component: Start },
              { id: 'home', path: 'welcome', component: Welcome },
              { path: 'about', component: About },
              { path: 'not-found', component: NotFound },
            ],
            fallback: () => fallback.answers ? 'not-found' : null,
          })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const { au, host, router, browseTo, log } = await open(App);
          assert.strictEqual(await router.load('home'), true);
          assert.html.textContent(host, 'not found');
          assert.strictEqual(await router.load('about'), true);
          assert.deepStrictEqual(log, [homeAtRoot]);

          // The navigation to the URL fails now, and the page stays.
          fallback.answers = false;
          await browseTo(browserUrl('home'));
          assert.html.textContent(host, 'about');
          assert.deepStrictEqual(log, [homeAtRoot, homeFromTheUrl]);

          await au.stop(true);
        });

        it('LegacyUrlSyntax reads a route id in a URL, and nothing is said', async function () {
          const { au, host, log, current } = await open(createSite({ fallback: true }), { url: browserUrl('home'), registrations: [LegacyUrlSyntax] });

          assert.html.textContent(host, 'welcome');
          assert.strictEqual(current.url, urlOf('welcome'), 'the URL is written again with the path of the route');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('AUR3413 is not written again by a navigation that keeps the page which a fallback shows for the URL', async function () {
          const { au, host, router, log, current } = await open(createSite({ fallback: true }), { url: browserUrl('home') });
          assert.deepStrictEqual(log, [homeFromTheUrl], 'when the page is opened');

          assert.strictEqual(await router.load('?page=2'), true);
          assert.strictEqual(current.url, urlOf('home?page=2'));
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [homeFromTheUrl]);

          await au.stop(true);
        });
      });

      // What the warning says, text by text, and what the error of the navigation says after it. Each spelling that a
      // text gives is navigated with as well: the form for code in a call, and the form for a template as a link.
      describe('what the warning says', function () {
        const about = (path: string, at: string, what: string) => `AUR3413: The path '${path}' matches no route path in '${at}': ${what}`;
        // The error of the navigation. Its hint has what the warning said of the path, and names the warning.
        const unknown = (name: string, at: string, hint: string) =>
          `AUR3401: Neither the route '${name}' matched any configured route at '${at}' nor a fallback is configured for the viewport 'default' - ${hint} The warning AUR3413, logged before this error, has the details.`;
        const fromTheUrl = 'The path comes from the URL that the browser opened.';
        const registerLegacyUrlSyntax = `If an earlier version of the router wrote this URL, register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to have URLs read in the legacy URL syntax`;

        const accountPath = 'shop-root/account-layout';

        type Asking = { readonly router: IRouter; readonly contextRouter: IContextRouter };

        // A shop. The route id of a page is another text than its route path, and the account has pages of its own:
        //
        //     shop-root          welcome (id home, with a page details) | users/:id (id user) | docs/*rest (id doc)
        //                        list/:page? (id list-id) | orders/:no, digits only (id order)
        //                        posts/:year?/:slug (id post) | about (id about) | account
        //       account-layout   profile | settings (id prefs) | invoices/:no (id invoice) | billing
        //
        // The billing page has no routes. `links`, `accountLinks` and `billingLinks` are markup with links for one of
        // the components, and `fallback` gives the root a fallback.
        function createShop({ fallback = false, links = '', accountLinks = '', billingLinks = '' }: {
          fallback?: boolean;
          links?: string;
          accountLinks?: string;
          billingLinks?: string;
        } = {}) {
          @customElement({ name: 'start-page', template: 'start' })
          class Start { }
          @customElement({ name: 'details-page', template: 'details' })
          class Details { }
          @route({ routes: [{ path: 'details', component: Details }] })
          @customElement({ name: 'welcome-page', template: 'welcome <au-viewport></au-viewport>' })
          class Welcome { }
          @customElement({ name: 'user-page', template: 'user ${id}' })
          class User {
            public id: string = '';
            public loading(params: Params): void { this.id = params.id!; }
          }
          @customElement({ name: 'doc-page', template: 'doc ${rest}' })
          class Doc {
            public rest: string = '';
            public loading(params: Params): void { this.rest = params.rest!; }
          }
          @customElement({ name: 'list-page', template: 'list ${page}' })
          class List {
            public page: string = '';
            public loading(params: Params): void { this.page = params.page ?? ''; }
          }
          @customElement({ name: 'order-page', template: 'order ${no}' })
          class Order {
            public no: string = '';
            public loading(params: Params): void { this.no = params.no!; }
          }
          @customElement({ name: 'post-page', template: 'post ${year} ${slug}' })
          class Post {
            public year: string = '';
            public slug: string = '';
            public loading(params: Params): void {
              this.year = params.year ?? '';
              this.slug = params.slug!;
            }
          }
          @customElement({ name: 'about-page', template: 'about' })
          class About { }
          @customElement({ name: 'not-found', template: 'not found' })
          class NotFound { }

          @customElement({ name: 'profile-page', template: 'profile' })
          class Profile { }
          @customElement({ name: 'settings-page', template: 'settings' })
          class Settings { }
          @customElement({ name: 'invoice-page', template: 'invoice ${no}' })
          class Invoice {
            public no: string = '';
            public loading(params: Params): void { this.no = params.no!; }
          }
          @customElement({ name: 'billing-page', template: `billing${billingLinks}` })
          class Billing {
            public readonly router: IRouter = resolve(IRouter);
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({
            routes: [
              { path: 'profile', component: Profile },
              { id: 'prefs', path: 'settings', component: Settings },
              { id: 'invoice', path: 'invoices/:no', component: Invoice },
              { path: 'billing', component: Billing },
            ],
          })
          @customElement({ name: 'account-layout', template: `account${accountLinks} <au-viewport></au-viewport>` })
          class Account {
            public readonly router: IRouter = resolve(IRouter);
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }

          @route({
            routes: [
              { path: ['', 'start'], component: Start },
              { id: 'home', path: 'welcome', component: Welcome },
              { id: 'user', path: 'users/:id', component: User },
              { id: 'doc', path: 'docs/*rest', component: Doc },
              { id: 'list-id', path: 'list/:page?', component: List },
              { id: 'order', path: 'orders/:no{{^\\d+$}}', component: Order },
              { id: 'post', path: 'posts/:year?/:slug', component: Post },
              { id: 'about', path: 'about', component: About },
              { path: 'account', component: Account },
              { path: 'not-found', component: NotFound },
            ],
            ...(fallback ? { fallback: 'not-found' } : {}),
          })
          @customElement({ name: 'shop-root', template: `${links}<au-viewport></au-viewport>` })
          class Shop { }

          return Shop;
        }

        type ShopApp = Awaited<ReturnType<typeof open>>;

        /**
         * Navigates with each spelling from the about page, and says what the page shows then. A spelling is a call,
         * or the id of a link that has the spelling in its template.
         */
        async function assertOpens(app: ShopApp, spellings: (string | Record<string, unknown> | (() => unknown))[], shows: string): Promise<void> {
          for (const spelling of spellings) {
            assert.strictEqual(await app.router.load('/about'), true);
            if (typeof spelling === 'function') await spelling();
            else assert.strictEqual(await app.router.load(spelling as NavigationInstruction), true);
            assert.html.textContent(app.host, shows);
          }
        }

        const userAlone = `Use the route id in 'route', with the values in 'params' (load="route: user; params.bind: { id: ... }" in a template, { route: 'user', params: { id: ... } } in code). Or write the path to that route, with the values in 'params' (load="path: /users/:id; params.bind: { id: ... }" in a template, { path: '/users/:id', params: { id: ... } } in code).`;

        it('a path that is a route id: the path to that route, or the route id in route', async function () {
          const app = await open(createShop({ links: '<a id="path" load="/welcome"></a><a id="id" load="route: home"></a>' }));
          const { au, host, router, click, log } = app;

          assert.strictEqual(
            firstLine(await rejection(() => router.load('home'))),
            unknown('home', 'shop-root', `'home' is the route id of a route in 'shop-root'. In its place, write '/welcome' or { route: 'home' }.`),
          );
          assert.html.textContent(host, 'start');
          assert.deepStrictEqual(log, [
            `AUR3413: The path 'home' matches no route path in 'shop-root': it is the route id of a route in 'shop-root', and that route has the route path 'welcome'. Write the path to that route (load="/welcome" in a template, '/welcome' in code). Or use the route id in 'route' (load="route: home" in a template, { route: 'home' } in code).`,
          ]);

          await assertOpens(app, ['/welcome', { route: 'home' }, () => click('#path'), () => click('#id')], 'welcome');
          assert.strictEqual(log.length, 1, 'nothing is said about a spelling of the warning');

          await au.stop(true);
        });

        it('a route id whose route takes values: the route id first, and each spelling with the values in params', async function () {
          const app = await open(createShop({
            links: `<a id="id" load="route: user; params.bind: { id: '7' }"></a><a id="path" load="path: /users/:id; params.bind: { id: '8' }"></a>`,
          }));
          const { au, host, router, click, log } = app;

          assert.strictEqual(
            firstLine(await rejection(() => router.load('user'))),
            unknown('user', 'shop-root', `'user' is the route id of a route in 'shop-root'. In its place, write { route: 'user', params: { id: ... } } or { path: '/users/:id', params: { id: ... } }.`),
          );
          assert.deepStrictEqual(log, [
            about('user', 'shop-root', `it is the route id of a route in 'shop-root', and that route has the route path 'users/:id'. ${userAlone}`),
          ]);

          // The spellings, with a value where the text has its dots.
          await assertOpens(app, [{ route: 'user', params: { id: '5' } }], 'user 5');
          await assertOpens(app, [{ path: '/users/:id', params: { id: '6' } }], 'user 6');
          await assertOpens(app, [() => click('#id')], 'user 7');
          await assertOpens(app, [() => click('#path')], 'user 8');
          assert.html.textContent(host, 'user 8');
          assert.strictEqual(log.length, 1);

          await au.stop(true);
        });

        it('a route id and a rest, for a route that takes no value: the path to that route in place of the route id', async function () {
          const app = await open(createShop({ links: '<a load="/welcome/details"></a>' }));
          const { au, router, click, log } = app;

          assert.strictEqual(
            firstLine(await rejection(() => router.load('home/details'))),
            unknown('home/details', 'shop-root', `The first segment of 'home/details', 'home', is the route id of a route in 'shop-root'. In its place, write '/welcome/details'.`),
          );
          assert.deepStrictEqual(log, [
            `AUR3413: The path 'home/details' matches no route path in 'shop-root': its first segment, 'home', is the route id of a route in 'shop-root', and that route has the route path 'welcome'. Write the path to that route in place of 'home' (load="/welcome/details" in a template, '/welcome/details' in code).`,
          ]);

          await assertOpens(app, ['/welcome/details', () => click('a')], 'welcome details');

          await au.stop(true);
        });

        it('a route id and a rest that fits the parameters of its route: the path with each value in its place, or the route id with the values', async function () {
          const app = await open(createShop({ links: `<a id="path" load="/users/7"></a><a id="id" load="route: user; params.bind: { id: '7' }"></a>` }));
          const { au, router, click, log } = app;

          assert.strictEqual(
            firstLine(await rejection(() => router.load('user/7'))),
            unknown('user/7', 'shop-root', `The first segment of 'user/7', 'user', is the route id of a route in 'shop-root'. In its place, write '/users/7' or { route: 'user', params: { id: '7' } }.`),
          );
          assert.deepStrictEqual(log, [
            `AUR3413: The path 'user/7' matches no route path in 'shop-root': its first segment, 'user', is the route id of a route in 'shop-root', and that route has the route path 'users/:id'. Write the path to that route with each value in place of its parameter (load="/users/7" in a template, '/users/7' in code). Or use the route id in 'route', with the values in 'params' (load="route: user; params.bind: { id: '7' }" in a template, { route: 'user', params: { id: '7' } } in code).`,
          ]);

          await assertOpens(app, ['/users/7', { route: 'user', params: { id: '7' } }, () => click('#path'), () => click('#id')], 'user 7');

          await au.stop(true);
        });

        it('a route id and a rest that does not fit the parameters of its route: the spellings for the route id alone, which leave the rest out', async function () {
          const app = await open(createShop());
          const { au, router, log } = app;

          assert.strictEqual(
            firstLine(await rejection(() => router.load('user/7/x'))),
            unknown('user/7/x', 'shop-root', `The first segment of 'user/7/x', 'user', is the route id of a route in 'shop-root'. In its place, write { route: 'user', params: { id: ... } } or { path: '/users/:id', params: { id: ... } }.`),
          );
          assert.deepStrictEqual(log, [
            about('user/7/x', 'shop-root', `its first segment, 'user', is the route id of a route in 'shop-root', and that route has the route path 'users/:id'. ${userAlone} These spellings leave out what follows 'user' in the path.`),
          ]);

          await assertOpens(app, [{ route: 'user', params: { id: '7' } }, { path: '/users/:id', params: { id: '7' } }], 'user 7');

          await au.stop(true);
        });

        it('a rest that the rest of a route path takes with a slash in it: the path alone, because a value from params is written with its slash escaped', async function () {
          const app = await open(createShop({ links: `<a id="long" load="/docs/a/b"></a><a id="path" load="/docs/a"></a><a id="id" load="route: doc; params.bind: { rest: 'a' }"></a>` }));
          const { au, router, click, log, current } = app;

          assert.match(await rejection(() => router.load('doc/a/b')), /^AUR3401:/);
          assert.match(await rejection(() => router.load('doc/a')), /^AUR3401:/);
          assert.deepStrictEqual(log, [
            `AUR3413: The path 'doc/a/b' matches no route path in 'shop-root': its first segment, 'doc', is the route id of a route in 'shop-root', and that route has the route path 'docs/*rest'. Write the path to that route with each value in place of its parameter (load="/docs/a/b" in a template, '/docs/a/b' in code).`,
            // One segment is a value that params writes as it is.
            `AUR3413: The path 'doc/a' matches no route path in 'shop-root': its first segment, 'doc', is the route id of a route in 'shop-root', and that route has the route path 'docs/*rest'. Write the path to that route with each value in place of its parameter (load="/docs/a" in a template, '/docs/a' in code). Or use the route id in 'route', with the values in 'params' (load="route: doc; params.bind: { rest: 'a' }" in a template, { route: 'doc', params: { rest: 'a' } } in code).`,
          ]);

          await assertOpens(app, ['/docs/a/b', () => click('#long')], 'doc a/b');
          await assertOpens(app, ['/docs/a', { route: 'doc', params: { rest: 'a' } }, () => click('#path'), () => click('#id')], 'doc a');
          // What keeps the route id out of the first text: from params, the slash of a value is escaped.
          assert.strictEqual(await router.load({ route: 'doc', params: { rest: 'a/b' } }), true);
          assert.strictEqual(current.url, urlOf('docs/a%2Fb'));

          await au.stop(true);
        });

        it('a route id whose route has an optional parameter takes no value: the path without the parameter, and the rest behind it', async function () {
          const app = await open(createShop({ links: '<a id="rest" load="/list/2"></a><a id="path" load="/list"></a><a id="id" load="route: list-id"></a>' }));
          const { au, router, click, log } = app;

          assert.match(await rejection(() => router.load('list-id/2')), /^AUR3401:/);
          assert.match(await rejection(() => router.load('list-id')), /^AUR3401:/);
          assert.deepStrictEqual(log, [
            `AUR3413: The path 'list-id/2' matches no route path in 'shop-root': its first segment, 'list-id', is the route id of a route in 'shop-root', and that route has the route path 'list/:page?'. Write the path to that route in place of 'list-id' (load="/list/2" in a template, '/list/2' in code).`,
            `AUR3413: The path 'list-id' matches no route path in 'shop-root': it is the route id of a route in 'shop-root', and that route has the route path 'list/:page?'. Write the path to that route (load="/list" in a template, '/list' in code). Or use the route id in 'route' (load="route: list-id" in a template, { route: 'list-id' } in code).`,
          ]);

          await assertOpens(app, ['/list/2', () => click('#rest')], 'list 2');
          await assertOpens(app, ['/list', { route: 'list-id' }, () => click('#path'), () => click('#id')], 'list');

          await au.stop(true);
        });

        it('a rest fits only where it satisfies the constraint of its parameter, and a route path with a constraint is written for code as source writes it', async function () {
          const app = await open(createShop({
            links: `<a id="filled" load="/orders/7"></a><a id="id" load="route: order; params.bind: { no: '7' }"></a><a id="path" load="path: /orders/:no{{^\\d+$}}; params.bind: { no: '8' }"></a>`,
          }));
          const { au, router, click, log } = app;

          assert.match(await rejection(() => router.load('order/7')), /^AUR3401:/);
          assert.match(await rejection(() => router.load('order/seven')), /^AUR3401:/);
          assert.deepStrictEqual(log, [
            `AUR3413: The path 'order/7' matches no route path in 'shop-root': its first segment, 'order', is the route id of a route in 'shop-root', and that route has the route path 'orders/:no{{^\\d+$}}'. Write the path to that route with each value in place of its parameter (load="/orders/7" in a template, '/orders/7' in code). Or use the route id in 'route', with the values in 'params' (load="route: order; params.bind: { no: '7' }" in a template, { route: 'order', params: { no: '7' } } in code).`,
            // 'seven' is no value for the parameter. In code the backslash of the constraint is doubled, as source has it.
            `AUR3413: The path 'order/seven' matches no route path in 'shop-root': its first segment, 'order', is the route id of a route in 'shop-root', and that route has the route path 'orders/:no{{^\\d+$}}'. Use the route id in 'route', with the values in 'params' (load="route: order; params.bind: { no: ... }" in a template, { route: 'order', params: { no: ... } } in code). Or write the path to that route, with the values in 'params' (load="path: /orders/:no{{^\\d+$}}; params.bind: { no: ... }" in a template, { path: '/orders/:no{{^\\\\d+$}}', params: { no: ... } } in code). These spellings leave out what follows 'order' in the path.`,
          ]);

          await assertOpens(app, ['/orders/7', { route: 'order', params: { no: '7' } }, () => click('#filled'), () => click('#id')], 'order 7');
          await assertOpens(app, [{ path: '/orders/:no{{^\\d+$}}', params: { no: '8' } }, () => click('#path')], 'order 8');

          await au.stop(true);
        });

        it('a rest fits only where every parameter that needs a value gets one in its place, and a value is given to params as it reads without its escapes', async function () {
          const app = await open(createShop());
          const { au, router, log, current } = app;

          for (const path of ['post/2024/intro', 'post/intro', 'user/a%20b']) {
            assert.match(await rejection(() => router.load(path)), /^AUR3401:/, path);
          }
          assert.deepStrictEqual(log, [
            `AUR3413: The path 'post/2024/intro' matches no route path in 'shop-root': its first segment, 'post', is the route id of a route in 'shop-root', and that route has the route path 'posts/:year?/:slug'. Write the path to that route with each value in place of its parameter (load="/posts/2024/intro" in a template, '/posts/2024/intro' in code). Or use the route id in 'route', with the values in 'params' (load="route: post; params.bind: { year: '2024', slug: 'intro' }" in a template, { route: 'post', params: { year: '2024', slug: 'intro' } } in code).`,
            // The one segment stands in the place of the optional parameter, and the parameter behind it needs a value.
            `AUR3413: The path 'post/intro' matches no route path in 'shop-root': its first segment, 'post', is the route id of a route in 'shop-root', and that route has the route path 'posts/:year?/:slug'. Use the route id in 'route', with the values in 'params' (load="route: post; params.bind: { slug: ... }" in a template, { route: 'post', params: { slug: ... } } in code). Or write the path to that route, with the values in 'params' (load="path: /posts/:year?/:slug; params.bind: { slug: ... }" in a template, { path: '/posts/:year?/:slug', params: { slug: ... } } in code). These spellings leave out what follows 'post' in the path.`,
            `AUR3413: The path 'user/a%20b' matches no route path in 'shop-root': its first segment, 'user', is the route id of a route in 'shop-root', and that route has the route path 'users/:id'. Write the path to that route with each value in place of its parameter (load="/users/a%20b" in a template, '/users/a%20b' in code). Or use the route id in 'route', with the values in 'params' (load="route: user; params.bind: { id: 'a b' }" in a template, { route: 'user', params: { id: 'a b' } } in code).`,
          ]);

          await assertOpens(app, ['/posts/2024/intro', { route: 'post', params: { year: '2024', slug: 'intro' } }], 'post 2024 intro');
          await assertOpens(app, [{ route: 'post', params: { slug: 'intro' } }, { path: '/posts/:year?/:slug', params: { slug: 'intro' } }], 'post intro');
          // Both spellings for the user write the same URL.
          for (const spelling of ['/users/a%20b', { route: 'user', params: { id: 'a b' } }]) {
            await assertOpens(app, [spelling], 'user a b');
            assert.strictEqual(current.url, urlOf('users/a%20b'));
          }

          await au.stop(true);
        });

        it('a spelling that is a path has the ../ that the author of the path wrote: a link two levels below the root', async function () {
          const app = await open(createShop({
            billingLinks: '<a id="written" load="../home"></a><a id="path" load="../../welcome"></a><a id="id" load="route: home"></a>',
          }));
          const { au, host, router, vm, click, log } = app;
          const openBilling = async () => {
            assert.strictEqual(await router.load('/account/billing'), true);
            return vm<Asking>('billing-page');
          };
          await openBilling();
          assert.deepStrictEqual(log, [], 'when the links are bound: the account, where ../home starts, has no route with that route id');

          // The path of the link starts at the account, one level up, and the route with the route id is one more up.
          await click('#written');
          assert.html.textContent(host, 'account billing');
          const expected = `AUR3413: The path 'home' matches no route path in 'shop-root/account-layout': it is the route id of a route in 'shop-root', and that route has the route path 'welcome'. Write the path to that route (load="../../welcome" in a template, '../../welcome' in code). Or use the route id in 'route' (load="route: home" in a template, { route: 'home' } in code).`;
          assert.deepStrictEqual(log, [expected]);

          // The same call from the page gets the same text, whether the path is a string or the path of an object.
          for (const instruction of ['../home', { path: '../home' }]) {
            assert.strictEqual(
              firstLine(await rejection(() => vm<Asking>('billing-page').contextRouter.load(instruction))),
              unknown('home', accountPath, `'home' is the route id of a route in 'shop-root'. In its place, write '../../welcome' or { route: 'home' }.`),
            );
          }
          assert.deepStrictEqual(log, [expected, expected, expected]);

          const spellings: ((billing: Asking) => unknown)[] = [
            billing => billing.contextRouter.load('../../welcome'),
            billing => billing.contextRouter.load({ route: 'home' }),
            () => click('#path'),
            () => click('#id'),
          ];
          for (const navigate of spellings) {
            await navigate(await openBilling());
            assert.html.textContent(host, 'welcome');
          }
          assert.strictEqual(log.length, 3);

          await au.stop(true);
        });

        it('a spelling that is a path has that ../ for a link and for a generated path as well, and a path from the root has none', async function () {
          const app = await open(createShop({ billingLinks: '<a id="written" load="../prefs"></a><a id="path" load="../settings"></a><a id="id" load="route: prefs"></a>' }));
          const { au, host, router, vm, click, log } = app;
          assert.strictEqual(await router.load('/account/billing'), true);

          // The account, where the path of the link starts, has the route with that route id.
          const prefs = `AUR3413: The path 'prefs' matches no route path in 'shop-root/account-layout': it is the route id of a route in 'shop-root/account-layout', and that route has the route path 'settings'. Write the path to that route (load="../settings" in a template, '../settings' in code). Or use the route id in 'route' (load="route: prefs" in a template, { route: 'prefs' } in code).`;
          assert.deepStrictEqual(log, [prefs], 'when the link is bound');
          assert.strictEqual(await vm<Asking>('billing-page').contextRouter.generatePath('../prefs'), 'prefs');
          assert.deepStrictEqual(log, [prefs], 'once for a text');

          for (const id of ['path', 'id']) {
            assert.strictEqual(await router.load('/account/billing'), true);
            await click(`#${id}`);
            assert.html.textContent(host, 'account settings');
          }

          // A path that its author starts at the root is spelled from the root, wherever it was written.
          assert.strictEqual(await router.load('/account/billing'), true);
          log.length = 0;
          assert.match(await rejection(() => vm<Asking>('billing-page').contextRouter.load('/home')), /^AUR3401:/);
          assert.deepStrictEqual(log, [
            `AUR3413: The path 'home' matches no route path in 'shop-root': it is the route id of a route in 'shop-root', and that route has the route path 'welcome'. Write the path to that route (load="/welcome" in a template, '/welcome' in code). Or use the route id in 'route' (load="route: home" in a template, { route: 'home' } in code).`,
          ]);

          await au.stop(true);
        });

        it('a route id that a lookup from the place of the path does not find: the path alone, for each kind of route and rest', async function () {
          const app = await open(createShop({ links: `<a id="plain" load="/account/settings"></a><a id="values" load="path: /account/invoices/:no; params.bind: { no: '5' }"></a><a id="filled" load="/account/invoices/7"></a>` }));
          const { au, router, click, log } = app;

          // The route ids are those of routes of the account, and the path was written for the root. The error quotes
          // the part of the path that matches no route: a spelling for the whole path is left to the warning.
          assert.strictEqual(
            firstLine(await rejection(() => router.load('account/prefs'))),
            unknown('prefs', accountPath, `'prefs' is the route id of a route in 'shop-root/account-layout'.`),
          );
          for (const path of ['account/invoice', 'account/invoice/7', 'account/invoice/7/x']) {
            assert.match(await rejection(() => router.load(path)), /^AUR3401:/, path);
          }
          assert.deepStrictEqual(log, [
            `AUR3413: The path 'prefs' matches no route path in 'shop-root/account-layout': it is the route id of a route in 'shop-root/account-layout', and that route has the route path 'settings'. Write the path to that route (load="/account/settings" in a template, '/account/settings' in code).`,
            `AUR3413: The path 'invoice' matches no route path in 'shop-root/account-layout': it is the route id of a route in 'shop-root/account-layout', and that route has the route path 'invoices/:no'. Write the path to that route, with the values in 'params' (load="path: /account/invoices/:no; params.bind: { no: ... }" in a template, { path: '/account/invoices/:no', params: { no: ... } } in code).`,
            `AUR3413: The path 'invoice/7' matches no route path in 'shop-root/account-layout': its first segment, 'invoice', is the route id of a route in 'shop-root/account-layout', and that route has the route path 'invoices/:no'. Write the path to that route with each value in place of its parameter (load="/account/invoices/7" in a template, '/account/invoices/7' in code).`,
            `AUR3413: The path 'invoice/7/x' matches no route path in 'shop-root/account-layout': its first segment, 'invoice', is the route id of a route in 'shop-root/account-layout', and that route has the route path 'invoices/:no'. Write the path to that route, with the values in 'params' (load="path: /account/invoices/:no; params.bind: { no: ... }" in a template, { path: '/account/invoices/:no', params: { no: ... } } in code). This spelling leaves out what follows 'invoice' in the path.`,
          ]);
          // The route id, written at the root, names no route there.
          assert.match(await rejection(() => router.load({ route: 'prefs' })), /^AUR3405:/);

          await assertOpens(app, ['/account/settings', () => click('#plain')], 'account settings');
          await assertOpens(app, [{ path: '/account/invoices/:no', params: { no: '5' } }, () => click('#values')], 'account invoice 5');
          await assertOpens(app, ['/account/invoices/7', () => click('#filled')], 'account invoice 7');

          await au.stop(true);
        });

        it('a route id that a routing context between the author and the route has as well: the path alone, because the route id would name the nearer route', async function () {
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @customElement({ name: 'local-page', template: 'local' })
          class Local { }
          @customElement({ name: 'detail-page', template: 'detail<a load="../../home"></a>' })
          class Detail {
            public readonly router: IRouter = resolve(IRouter);
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          // The area has a route with the route id of a route of the root.
          @route({ routes: [{ path: 'detail', component: Detail }, { id: 'home', path: 'own-home', component: Local }] })
          @customElement({ name: 'area-layout', template: 'area <au-viewport></au-viewport>' })
          class Area { }
          @route({ routes: [{ id: 'home', path: 'welcome', component: Welcome }, { path: 'area', component: Area }] })
          @customElement({ name: 'shop-root', template: '<au-viewport></au-viewport>' })
          class Shop { }

          const { au, host, router, vm, log } = await open(Shop);
          assert.strictEqual(await router.load('area/detail'), true);

          // The path of the page starts at the root, two levels up, where 'home' is a route id. The link of the page is
          // told so when it is bound, and the call when it navigates.
          const expected = `AUR3413: The path 'home' matches no route path in 'shop-root': it is the route id of a route in 'shop-root', and that route has the route path 'welcome'. Write the path to that route (load="/welcome" in a template, '/welcome' in code).`;
          assert.deepStrictEqual(log, [expected], 'when the link is bound');
          assert.match(await rejection(() => vm<Asking>('detail-page').contextRouter.load('../../home')), /^AUR3401:/);
          assert.deepStrictEqual(log, [expected, expected]);

          // From the page, the route id names the route of the area, and the path leads to the route of the root.
          assert.strictEqual(await vm<Asking>('detail-page').contextRouter.load({ route: 'home' }), true);
          assert.html.textContent(host, 'area local');
          assert.strictEqual(await router.load('area/detail'), true);
          assert.strictEqual(await vm<Asking>('detail-page').contextRouter.load('/welcome'), true);
          assert.html.textContent(host, 'welcome');

          await au.stop(true);
        });

        it('AUR3413 is not written for a route id that is a route path of its own route: from a component below, the error names the path with ../', async function () {
          const app = await open(createShop());
          const { au, host, router, vm, log } = app;
          assert.strictEqual(await router.load('account/profile'), true);

          // 'about' is the route id and the route path of one route of the root.
          assert.strictEqual(
            firstLine(await rejection(() => vm<Asking>('account-layout').contextRouter.load('about'))),
            `AUR3401: Neither the route 'about' matched any configured route at '${accountPath}' nor a fallback is configured for the viewport 'default' - 'about' matches a route in the routes list of 'shop-root'; from 'account-layout' that route is '../about'.`,
          );
          assert.html.textContent(host, 'account profile');
          assert.deepStrictEqual(log, []);

          assert.strictEqual(await vm<Asking>('account-layout').contextRouter.load('../about'), true);
          assert.html.textContent(host, 'about');

          // Where a fallback answers, the router names that route in a warning of its own, and writes no other.
          const withFallback = await open(createShop({ fallback: true }));
          assert.strictEqual(await withFallback.router.load('account/profile'), true);
          assert.strictEqual(await withFallback.vm<Asking>('account-layout').contextRouter.load('about'), true);
          assert.html.textContent(withFallback.host, 'account not found');
          assert.deepStrictEqual(withFallback.log.map(line => line.slice(0, 8)), ['AUR3410:']);

          await withFallback.au.stop(true);
          await au.stop(true);
        });

        it('a path that comes with params is told what the path alone is told, once for a link or a generated path', async function () {
          const { au, host, router, log, current } = await open(createShop({ fallback: true, links: `<a load="path: user; params.bind: { id: 7 }"></a>` }));
          const expected = about('user', 'shop-root', `it is the route id of a route in 'shop-root', and that route has the route path 'users/:id'. ${userAlone}`);
          assert.deepStrictEqual(log, [expected], 'when the link is bound');

          assert.strictEqual(await router.generatePath('user'), urlOf('user'));
          assert.strictEqual(await router.generatePath({ path: 'user', params: { id: '7' } }), urlOf('user?id=7'));
          assert.deepStrictEqual(log, [expected], 'the text is the same with and without params');

          // A navigation is told each time.
          assert.strictEqual(await router.load({ path: 'user', params: { id: '7' } }), true);
          assert.html.textContent(host, 'not found');
          assert.strictEqual(current.url, urlOf('user?id=7'));
          assert.deepStrictEqual(log, [expected, expected]);

          await au.stop(true);
        });

        it('where the path is written in the legacy URL syntax as well, the text says what the path is, and the other warning has what to write', async function () {
          const { au, host, router, log } = await open(createShop());

          // The legacy URL syntax reads a viewport of the welcome page in this path, which no single instruction names.
          assert.strictEqual(
            firstLine(await rejection(() => router.load('home/details@side'))),
            `AUR3401: Neither the route 'home/details@side' matched any configured route at 'shop-root' nor a fallback is configured for the viewport 'default' - The first segment of 'home/details@side', 'home', is the route id of a route in 'shop-root'. 'home/details@side' is written in the legacy URL syntax (it has '@side'). The warnings AUR3413 and AUR3414, logged before this error, have the details.`,
          );
          assert.html.textContent(host, 'start');
          assert.deepStrictEqual(log, [
            `AUR3413: The path 'home/details@side' matches no route path in 'shop-root': its first segment, 'home', is the route id of a route in 'shop-root', and that route has the route path 'welcome'.`,
            `AUR3414: The path 'home/details@side' matches no route path in 'shop-root': in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route that 'details' opens (viewport: 'side'), and write the path without '@side'.`,
          ]);

          await au.stop(true);
        });

        describe('for a URL from the browser', function () {
          it('a URL that is a route id: the path to that route, where the path comes from, and what reads a route id in a URL', async function () {
            const { au, host, log } = await open(createShop({ fallback: true }), { url: browserUrl('home') });

            assert.html.textContent(host, 'not found');
            assert.deepStrictEqual(log, [
              `AUR3413: The path 'home' matches no route path in 'shop-root': it is the route id of a route in 'shop-root', and that route has the route path 'welcome'; the path to that route is '/welcome'. The path comes from the URL that the browser opened. If an earlier version of the router wrote this URL, register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to have URLs read in the legacy URL syntax, in which a route id can take the place of a path.`,
            ]);
            await au.stop(true);

            // The path that the text names opens the page as a URL, and so does the URL itself with LegacyUrlSyntax.
            const byPath = await open(createShop({ fallback: true }), { url: browserUrl('welcome') });
            assert.html.textContent(byPath.host, 'welcome');
            await byPath.au.stop(true);
            const registered = await open(createShop({ fallback: true }), { url: browserUrl('home'), registrations: [LegacyUrlSyntax] });
            assert.html.textContent(registered.host, 'welcome');
            assert.deepStrictEqual(registered.log, []);
            await registered.au.stop(true);
          });

          it('the path to the route is named where it can be written, and LegacyUrlSyntax only for a route that takes no value', async function () {
            const { au, host, browseTo, log } = await open(createShop({ fallback: true }));

            for (const path of ['user', 'home/details', 'user/7', 'user/7/x']) {
              await browseTo(browserUrl(path));
              assert.html.textContent(host, 'not found', path);
            }
            assert.deepStrictEqual(log, [
              about('user', 'shop-root', `it is the route id of a route in 'shop-root', and that route has the route path 'users/:id'. ${fromTheUrl}`),
              about('home/details', 'shop-root', `its first segment, 'home', is the route id of a route in 'shop-root', and that route has the route path 'welcome'; the path to that route is '/welcome/details'. ${fromTheUrl} ${registerLegacyUrlSyntax}, in which a route id can take the place of a path.`),
              about('user/7', 'shop-root', `its first segment, 'user', is the route id of a route in 'shop-root', and that route has the route path 'users/:id'; the path to that route is '/users/7'. ${fromTheUrl}`),
              about('user/7/x', 'shop-root', `its first segment, 'user', is the route id of a route in 'shop-root', and that route has the route path 'users/:id'. ${fromTheUrl}`),
            ]);

            // Each path that a text names opens its page as a URL.
            await browseTo(browserUrl('welcome/details'));
            assert.html.textContent(host, 'welcome details');
            await browseTo(browserUrl('users/7'));
            assert.html.textContent(host, 'user 7');

            await au.stop(true);
          });

          it('where no fallback answers, the error has what the warning said: the path to the route, and what reads a route id in a URL', async function () {
            const { started, log } = await start(createShop(), { url: browserUrl('home') });

            assert.strictEqual(
              firstLine(await rejection(() => started)),
              unknown('home', 'shop-root', `'home' is the route id of a route in 'shop-root'; the path to that route is '/welcome'. ${registerLegacyUrlSyntax}, in which a route id can take the place of a path.`),
            );
            assert.strictEqual(log.length, 1);
            assert.strictEqual(log[0].startsWith(about('home', 'shop-root', 'it is the route id of a route')), true, log[0]);

            // A route that takes values: the error has what the path is, and nothing to register.
            const user = await start(createShop(), { url: browserUrl('user') });
            assert.strictEqual(
              firstLine(await rejection(() => user.started)),
              unknown('user', 'shop-root', `'user' is the route id of a route in 'shop-root'.`),
            );
          });

          it('where the URL is written in the legacy URL syntax as well, the text says what the path is, and the other warning names LegacyUrlSyntax', async function () {
            const { au, host, log } = await open(createShop({ fallback: true }), { url: browserUrl('home/details@side') });

            assert.html.textContent(host, 'not found');
            assert.deepStrictEqual(log, [
              about('home/details@side', 'shop-root', `its first segment, 'home', is the route id of a route in 'shop-root', and that route has the route path 'welcome'. ${fromTheUrl}`),
              `AUR3414: The path 'home/details@side' matches no route path in 'shop-root': in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. ${fromTheUrl} ${registerLegacyUrlSyntax}.`,
            ]);

            await au.stop(true);
          });
        });
      });
    });
  }
});
