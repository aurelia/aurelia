import { Class, ILogEvent, ISink, LogLevel, resolve } from '@aurelia/kernel';
import { RouteRecognizer } from '@aurelia/route-recognizer';
import { IContextRouter, INavigationOptions, IRouteContext, IRouter, LegacyUrlSyntax, NavigationInstruction, Params, route, RouterConfiguration, RouteType } from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, ILocation } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from './_shared/configuration.js';

describe('router/unknown-route-hint.spec.ts', function () {
  // What a developer reads in the console: the error lines, formatted the way the console sink prints them.
  class ErrorLog implements ISink {
    public readonly lines: string[] = [];
    public handleEvent(event: ILogEvent): void {
      if (event.severity >= LogLevel.error) this.lines.push(event.getFormattedLogInfo(true)[0]);
    }
  }

  // The first clause says where the router looked. The hint follows it.
  const notFound = (name: string, at: string, viewport: string = 'default') =>
    `AUR3401: Neither the route '${name}' matched any configured route at '${at}' nor a fallback is configured for the viewport '${viewport}' - `;
  const addToRoutesList = (name: string, component: string) =>
    `did you forget to add '${name}' to the routes list of the route decorator of '${component}'?`;
  const routeOfAncestor = (path: string, ancestor: string, component: string, spelling: string) =>
    `'${path}' matches a route in the routes list of '${ancestor}'; from '${component}' that route is '${spelling}'.`;
  const spellingIn = (message: string) => /that route is '([^']+)'/.exec(message)?.[1];
  // Where the hint has no spelling with '../' to give, it has the absolute path of the route.
  const routeOfAncestorAt = (path: string, ancestor: string, absolutePath: string) =>
    `'${path}' matches a route in the routes list of '${ancestor}'; its absolute path is '${absolutePath}'.`;
  const absolutePathIn = (message: string) => /its absolute path is '([^']+)'/.exec(message)?.[1];
  // Added to it where the absolute path cannot take the place of the path that was written.
  const inACallOfItsOwn = ` After a route or a component in the same call, or below one, a path cannot start with '/'. Navigate to that path in a call of its own.`;
  const firstLine = (message: string) => message.split('\n')[0];

  const itemsPath = 'app-root/workspace-layout/items-page';

  // A root with a few pages and a section, and a section with pages of its own.
  // The items page has one child route. Everything else that it can link to is a route of one of its ancestors.
  // (A page without child routes resolves a path that starts with a name from the component that hosts it: that is
  // page-without-child-routes.spec.ts.)
  function createApp() {
    @customElement({ name: 'home-page', template: 'home' })
    class Home { }
    @customElement({ name: 'reports-page', template: 'reports' })
    class Reports { }
    @customElement({ name: 'settings-page', template: 'settings' })
    class Settings { }
    @customElement({ name: 'archive-page', template: 'archive' })
    class Archive { }
    @customElement({ name: 'detail-page', template: 'detail ${id}' })
    class Detail {
      public id: string = '';
      public loading(params: Params): void { this.id = params.id!; }
    }
    @customElement({ name: 'entry-page', template: 'entry ${key}' })
    class Entry {
      public key: string = '';
      public loading(params: Params): void { this.key = params.key!; }
    }

    @customElement({ name: 'notes-page', template: 'notes' })
    class Notes { }

    @route({ routes: [{ path: 'notes', component: Notes }] })
    @customElement({
      name: 'items-page',
      template: `items${['load', 'href'].map(attr => ['settings', '../settings'].map(path => `<a data-link="${attr}:${path}" ${attr}="${path}"></a>`).join('')).join('')}<au-viewport></au-viewport>`,
    })
    class Items {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      public readonly router: IRouter = resolve(IRouter);
    }

    const imports = { archive: 0 };
    @route({
      routes: [
        { path: 'items', component: Items },
        { path: 'settings', component: Settings },
        { path: 'detail/:id', component: Detail },
        // stand-in for `component: () => import('./archive-page')`
        { path: 'archive', component: (() => { ++imports.archive; return Promise.resolve({ default: Archive }); }) as unknown as RouteType },
        { path: ':key', component: Entry },
      ],
    })
    @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
    class Workspace { }

    @route({
      routes: [
        { path: ['', 'home'], component: Home },
        { path: 'reports', component: Reports },
        { path: 'workspace', component: Workspace },
      ],
    })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class App { }

    return { App, Items, imports };
  }

  /** Starts an application, at `url` where the browser opens it with one. */
  async function start(appRoot: Class<object>, useEagerLoading: boolean = false, withLegacyUrlSyntax: boolean = false, useHash: boolean = false, url: string | null = null) {
    const ctx = TestContext.create();
    const { container } = ctx;
    container.register(
      TestRouterConfiguration.for(LogLevel.error, [ErrorLog]),
      RouterConfiguration.customize({ useEagerLoading, useUrlFragmentHash: useHash }),
    );
    if (withLegacyUrlSyntax) container.register(LegacyUrlSyntax);
    const location = container.get(ILocation) as unknown as MockBrowserHistoryLocation;
    if (url !== null) location.replaceState({}, '', url);
    const au = new Aurelia(container);
    const host = ctx.createElement('div');
    await au.app({ component: appRoot, host }).start();
    const router = container.get(IRouter);
    return {
      au,
      host,
      router,
      location,
      log: container.getAll(ISink).find(x => x instanceof ErrorLog) as ErrorLog,
      /** Has the browser go to `url`, as it does for Back and Forward: the location changes, and the event follows. */
      async browseTo(to: string): Promise<void> {
        location.pushState({}, '', to);
        ctx.wnd.dispatchEvent(useHash ? new ctx.wnd.HashChangeEvent('hashchange') : new ctx.wnd.PopStateEvent('popstate'));
        // Nobody has the promise of that navigation, so wait for the router instead.
        do {
          await new Promise(res => setTimeout(res));
          await tasksSettled();
        } while (router.isNavigating);
      },
    };
  }

  async function startAtItems(useHash: boolean = false) {
    const { App, Items, imports } = createApp();
    const app = await start(App, false, false, useHash);
    assert.strictEqual(await app.router.load('workspace/items'), true);
    assert.html.textContent(app.host, 'workspace items');
    const items = CustomElement.for<InstanceType<typeof Items>>(app.host.querySelector('items-page')!).viewModel;
    return { ...app, items, imports };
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

  describe('a page names a route of an ancestor without the leading ../', function () {
    const fromThePage: [how: string, load: (items: { contextRouter: IContextRouter; router: IRouter }, path: string) => unknown][] = [
      ['IContextRouter.load', (items, path) => items.contextRouter.load(path)],
      ['IRouter.load with the page as context', (items, path) => items.router.load(path, { context: items })],
    ];
    for (const [how, load] of fromThePage) {
      it(`AUR3401 names the spelling that reaches a route of the parent, and that spelling works - ${how}`, async function () {
        const { au, host, location, items } = await startAtItems();

        const message = await rejection(() => load(items, 'settings'));

        assert.strictEqual(
          firstLine(message),
          notFound('settings', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
        );
        assertStillAtItems(host, location);

        assert.strictEqual(await load(items, spellingIn(message)!), true);
        assert.html.textContent(host, 'workspace settings');
        assert.match(location.path, /\/workspace\/settings$/);

        await au.stop(true);
      });
    }

    for (const attr of ['load', 'href']) {
      it(`AUR3401 names the spelling that reaches a route of the parent, and that spelling works - <a ${attr}>`, async function () {
        const { au, host, router, location, log } = await startAtItems();
        // A link drops the promise of its navigation. Nothing awaits it, so wait for the router instead.
        const click = async (path: string) => {
          host.querySelector<HTMLElement>(`a[data-link="${attr}:${path}"]`)!.click();
          do {
            await new Promise(res => setTimeout(res));
            await tasksSettled();
          } while (router.isNavigating);
        };

        await click('settings');

        assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation');
        assert.includes(
          log.lines[0],
          notFound('settings', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
        );
        assertStillAtItems(host, location);

        await click(spellingIn(log.lines[0])!);
        assert.html.textContent(host, 'workspace settings');
        assert.match(location.path, /\/workspace\/settings$/);
        assert.strictEqual(log.lines.length, 1);

        await au.stop(true);
      });
    }

    it('AUR3401 counts one ../ for every level up to the route, and a parameter route in between is not that route', async function () {
      const { au, host, location, items } = await startAtItems();

      // ':key' of the workspace matches 'reports' as well, but '../reports' would open an entry, not the reports
      const message = await rejection(() => items.contextRouter.load('reports'));

      assert.strictEqual(
        firstLine(message),
        notFound('reports', itemsPath) + routeOfAncestor('reports', 'app-root', 'items-page', '../../reports'),
      );
      assertStillAtItems(host, location);

      assert.strictEqual(await items.contextRouter.load(spellingIn(message)!), true);
      assert.html.textContent(host, 'reports');
      assert.match(location.path, /\/reports$/);

      await au.stop(true);
    });

    it('AUR3401 names the nearest ancestor that has the route', async function () {
      @customElement({ name: 'notes-page', template: 'notes' })
      class Notes { }
      @route({ routes: [{ path: 'notes', component: Notes }] })
      @customElement({ name: 'items-page', template: 'items<au-viewport></au-viewport>' })
      class Items {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @customElement({ name: 'panel-page', template: 'panel' })
      class Panel { }
      @customElement({ name: 'settings-page', template: 'settings' })
      class Settings { }
      @route({
        routes: [
          { path: 'items', component: Items },
          { path: 'settings', component: Panel },
        ],
      })
      @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
      class Workspace { }
      @route({
        routes: [
          { path: 'settings', component: Settings },
          { path: 'workspace', component: Workspace },
        ],
      })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class App { }

      const { au, host, router } = await start(App);
      assert.strictEqual(await router.load('workspace/items'), true);
      const items = CustomElement.for<Items>(host.querySelector('items-page')!).viewModel;

      const message = await rejection(() => items.contextRouter.load('settings'));

      assert.strictEqual(
        firstLine(message),
        notFound('settings', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
      );

      assert.strictEqual(await items.contextRouter.load(spellingIn(message)!), true);
      assert.html.textContent(host, 'workspace panel');

      await au.stop(true);
    });

    it('AUR3401 counts from the component that it names when the path is one ../ short', async function () {
      @customElement({ name: 'items-page', template: 'items' })
      class Items {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @customElement({ name: 'reports-page', template: 'reports' })
      class Reports { }
      @route({ routes: [{ path: 'items', component: Items }] })
      @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
      class Workspace { }
      @route({
        routes: [
          { path: 'reports', component: Reports },
          { path: 'workspace', component: Workspace },
        ],
      })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class App { }

      const { au, host, router } = await start(App);
      assert.strictEqual(await router.load('workspace/items'), true);
      const items = CustomElement.for<Items>(host.querySelector('items-page')!).viewModel;

      // one ../ short: the ../ of the path leads to the workspace, and that is where the name is looked up
      const message = await rejection(() => items.contextRouter.load('../reports'));

      // the spelling counts from the page that made the call: it has the ../ of the path, and one more for the level up
      assert.strictEqual(
        firstLine(message),
        notFound('reports', 'app-root/workspace-layout') + routeOfAncestor('reports', 'app-root', 'items-page', '../../reports'),
      );
      assert.html.textContent(host, 'workspace items');

      assert.strictEqual(await items.contextRouter.load(spellingIn(message)!), true);
      assert.html.textContent(host, 'reports');

      await au.stop(true);
    });

    it('AUR3401 names the spelling for a path of several segments', async function () {
      const { au, host, location, items } = await startAtItems();

      const message = await rejection(() => items.contextRouter.load('detail/42'));

      assert.strictEqual(
        firstLine(message),
        notFound('detail/42', itemsPath) + routeOfAncestor('detail/42', 'workspace-layout', 'items-page', '../detail/42'),
      );
      assertStillAtItems(host, location);

      assert.strictEqual(await items.contextRouter.load(spellingIn(message)!), true);
      assert.html.textContent(host, 'workspace detail 42');
      assert.match(location.path, /\/workspace\/detail\/42$/);

      await au.stop(true);
    });

    it('AUR3401 names only the part of the path that the ancestor has a route for', async function () {
      const { au, host, location, items } = await startAtItems();

      // the settings page has no child routes, so nothing is known about 'more'
      const message = await rejection(() => items.contextRouter.load('settings/more'));

      assert.strictEqual(
        firstLine(message),
        notFound('settings/more', itemsPath) + routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings'),
      );
      assertStillAtItems(host, location);

      await au.stop(true);
    });

    it('AUR3401 finds a lazy route of the parent without loading it', async function () {
      const { au, host, location, items, imports } = await startAtItems();

      const message = await rejection(() => items.contextRouter.load('archive'));

      assert.strictEqual(
        firstLine(message),
        notFound('archive', itemsPath) + routeOfAncestor('archive', 'workspace-layout', 'items-page', '../archive'),
      );
      assert.strictEqual(imports.archive, 0, 'an error message must not import a page');
      assertStillAtItems(host, location);

      assert.strictEqual(await items.contextRouter.load(spellingIn(message)!), true);
      assert.html.textContent(host, 'workspace archive');
      assert.strictEqual(imports.archive, 1);

      await au.stop(true);
    });

  });

  // The hint has no spelling with '../' for what a route leaves of a longer path, for a path below or behind a route
  // id in the same call, and where the router loads eagerly. There it names the absolute path of the route.
  describe('a path names a route of an ancestor where the hint has no spelling with ../', function () {
    for (const useHash of [false, true]) {
      describe(`useHash: ${useHash}`, function () {
        // A section that is opened for a project, with two pages.
        function createProjectApp() {
          @customElement({ name: 'tasks-page', template: 'tasks' })
          class Tasks { }
          @customElement({ name: 'notes-page', template: 'notes' })
          class Notes { }
          @route({
            routes: [
              { path: 'tasks', component: Tasks },
              { path: 'notes', component: Notes },
            ],
          })
          @customElement({ name: 'project-layout', template: 'project ${id} <au-viewport></au-viewport>' })
          class Project {
            public id: string = '';
            public loading(params: Params): void { this.id = params.id!; }
          }
          @route({ routes: [{ path: 'projects/:id', component: Project }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          return App;
        }
        const tasksPath = 'app-root/project-layout/tasks-page';

        it('AUR3401 names the absolute path of the route for the rest of a longer path, and that path works', async function () {
          const { au, host, location, router } = await startAtItems(useHash);

          // written against the root: 'detail/42' is addressed as a child of the items page, and '../' is not the answer
          const message = await rejection(() => router.load('workspace/items/detail/42'));

          assert.strictEqual(
            firstLine(message),
            notFound('detail/42', itemsPath) + routeOfAncestorAt('detail/42', 'workspace-layout', '/workspace/detail/42'),
          );
          assertStillAtItems(host, location);

          assert.strictEqual(await router.load(absolutePathIn(message)!), true);
          assert.html.textContent(host, 'workspace detail 42');
          assert.match(location.path, /\/workspace\/detail\/42$/);

          await au.stop(true);
        });

        it('AUR3401 names the absolute path of a route of an ancestor for the page that a longer path leads into', async function () {
          const { au, host, location, router } = await startAtItems(useHash);

          // written against the root: 'settings' is addressed as a child of the items page, and '../' is not the answer
          const message = await rejection(() => router.load('workspace/items/settings'));

          assert.strictEqual(firstLine(message), notFound('settings', itemsPath) + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings'));
          assertStillAtItems(host, location);

          assert.strictEqual(await router.load(absolutePathIn(message)!), true);
          assert.html.textContent(host, 'workspace settings');

          await au.stop(true);
        });

        it('AUR3401 names the absolute path of the nearest ancestor that has the route, and a parameter route in between is not that route', async function () {
          const { au, host, location, router } = await startAtItems(useHash);

          // ':key' of the workspace matches 'reports' as well, but '/workspace/reports' would open an entry, not the reports
          const message = await rejection(() => router.load('workspace/items/reports'));

          assert.strictEqual(
            firstLine(message),
            notFound('reports', itemsPath) + routeOfAncestorAt('reports', 'app-root', '/reports'),
          );
          assertStillAtItems(host, location);

          assert.strictEqual(await router.load(absolutePathIn(message)!), true);
          assert.html.textContent(host, 'reports');
          assert.match(location.path, /\/reports$/);

          await au.stop(true);
        });

        it('AUR3401 names the absolute path of a lazy route of an ancestor without loading it', async function () {
          const { au, host, location, router, imports } = await startAtItems(useHash);

          const message = await rejection(() => router.load('workspace/items/archive'));

          assert.strictEqual(
            firstLine(message),
            notFound('archive', itemsPath) + routeOfAncestorAt('archive', 'workspace-layout', '/workspace/archive'),
          );
          assert.strictEqual(imports.archive, 0, 'an error message must not import a page');
          assertStillAtItems(host, location);

          assert.strictEqual(await router.load(absolutePathIn(message)!), true);
          assert.html.textContent(host, 'workspace archive');
          assert.strictEqual(imports.archive, 1);

          await au.stop(true);
        });

        it('AUR3401 writes the absolute path with the values that the parameters of the routes above have', async function () {
          const { au, host, location, router } = await start(createProjectApp(), false, false, useHash);

          const message = await rejection(() => router.load('projects/7/tasks/notes'));

          assert.strictEqual(
            firstLine(message),
            notFound('notes', tasksPath) + routeOfAncestorAt('notes', 'project-layout', '/projects/7/notes'),
          );

          assert.strictEqual(await router.load(absolutePathIn(message)!), true);
          assert.html.textContent(host, 'project 7 notes');
          assert.match(location.path, /\/projects\/7\/notes$/);

          await au.stop(true);
        });

        it('AUR3401 writes the absolute path as a string has it, also where LegacyUrlSyntax is registered', async function () {
          const { au, host, router } = await start(createProjectApp(), false, true, useHash);

          // the legacy URL syntax reads '(' and ')' in a URL, and writes them escaped; a string is never read with it
          const message = await rejection(() => router.load('projects/a(1)/tasks/notes'));

          assert.strictEqual(
            firstLine(message),
            notFound('notes', tasksPath) + routeOfAncestorAt('notes', 'project-layout', '/projects/a(1)/notes'),
          );

          assert.strictEqual(await router.load(absolutePathIn(message)!), true);
          assert.html.textContent(host, 'project a(1) notes');

          await au.stop(true);
        });

        it('AUR3401 writes no segment into the absolute path for a route that is shown by its empty path', async function () {
          @customElement({ name: 'notes-page', template: 'notes' })
          class Notes { }
          @customElement({ name: 'tools-page', template: 'tools' })
          class Tools { }
          @route({
            routes: [
              { path: 'notes', component: Notes },
              { path: 'tools', component: Tools },
            ],
          })
          @customElement({ name: 'section-layout', template: 'section <au-viewport></au-viewport>' })
          class Section { }
          @route({ routes: [{ path: '', component: Section }] })
          @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
          class Workspace { }
          @route({ routes: [{ path: 'workspace', component: Workspace }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const { au, host, location, router } = await start(App, false, false, useHash);

          const message = await rejection(() => router.load('workspace/notes/tools'));

          assert.strictEqual(
            firstLine(message),
            notFound('tools', 'app-root/workspace-layout/section-layout/notes-page') + routeOfAncestorAt('tools', 'section-layout', '/workspace/tools'),
          );

          assert.strictEqual(await router.load(absolutePathIn(message)!), true);
          assert.html.textContent(host, 'workspace section tools');
          assert.match(location.path, /\/workspace\/tools$/);

          await au.stop(true);
        });

        it('AUR3401 names the absolute path of a route of the layout that the empty URL shows', async function () {
          @customElement({ name: 'reports-page', template: 'reports' })
          class Reports { }
          @customElement({ name: 'settings-page', template: 'settings' })
          class Settings { }
          @route({
            routes: [
              { path: 'reports', component: Reports },
              { path: 'settings', component: Settings },
            ],
          })
          @customElement({ name: 'shell-layout', template: 'shell <au-viewport></au-viewport>' })
          class Shell {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({ routes: [{ path: '', component: Shell }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          // The URL has no text for the layout, and opening it shows the layout all the same.
          const { au, host, location, router } = await start(App, false, false, useHash);
          assert.html.textContent(host, 'shell');
          const shell = CustomElement.for<Shell>(host.querySelector('shell-layout')!).viewModel;

          const message = await rejection(() => shell.contextRouter.load('reports/settings'));

          assert.strictEqual(
            firstLine(message),
            notFound('settings', 'app-root/shell-layout/reports-page') + routeOfAncestorAt('settings', 'shell-layout', '/settings'),
          );
          assert.html.textContent(host, 'shell');

          assert.strictEqual(await router.load(absolutePathIn(message)!), true);
          assert.html.textContent(host, 'shell settings');
          assert.match(location.path, /\/settings$/);

          await au.stop(true);
        });

        it('AUR3401 names the absolute path for a path below a route id, and says that it cannot be written there', async function () {
          const { au, host, location, router } = await startAtItems(useHash);

          const message = await rejection(() => router.load({ route: 'workspace', children: [{ route: 'items', children: [{ path: 'settings' }] }] }));

          assert.strictEqual(
            firstLine(message),
            notFound('settings', itemsPath) + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings') + inACallOfItsOwn,
          );
          assertStillAtItems(host, location);

          // below a route id a path starts at the routes of that route, so the absolute path is an error there
          const absolutePath = absolutePathIn(message)!;
          assert.match(await rejection(() => router.load({ route: 'workspace', children: [{ path: absolutePath }] })), /^AUR3408:/);
          assert.strictEqual(await router.load(absolutePath), true);
          assert.html.textContent(host, 'workspace settings');

          await au.stop(true);
        });

        it('AUR3401 names the absolute path for a path behind a route id in the same call, where a path with ../ is an error', async function () {
          const { App, Board } = createSideApp();
          const { au, host, router } = await start(App, false, false, useHash);
          assert.strictEqual(await router.load('workspace/board'), true);
          assert.html.textContent(host, 'workspace board');
          const board = CustomElement.for<InstanceType<typeof Board>>(host.querySelector('board-layout')!).viewModel;

          // the route id selects the board for both targets, and 'settings' is a route of the workspace
          const message = await rejection(() => board.contextRouter.load([{ route: 'list' }, 'settings']));

          assert.strictEqual(
            firstLine(message),
            notFound('settings', 'app-root/workspace-layout/board-layout') + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings') + inACallOfItsOwn,
          );
          assert.html.textContent(host, 'workspace board');

          const absolutePath = absolutePathIn(message)!;
          for (const path of ['../settings', absolutePath]) {
            assert.match(await rejection(() => board.contextRouter.load([{ route: 'list' }, path])), /^AUR3408:/, path);
          }
          assert.strictEqual(await board.contextRouter.load(absolutePath), true);
          assert.html.textContent(host, 'workspace settings');

          await au.stop(true);
        });

        it('AUR3401 names the spelling with ../ for a path behind another path in the same call', async function () {
          const { App, Board } = createSideApp();
          const { au, host, router } = await start(App, false, false, useHash);
          assert.strictEqual(await router.load('workspace/board'), true);
          const board = CustomElement.for<InstanceType<typeof Board>>(host.querySelector('board-layout')!).viewModel;

          // no route id fixes the routing context of this call, so the hint is the one for a path of the navigation
          // itself; a prefix would move both instructions, so the hint says to navigate to that path in a call of its own
          const message = await rejection(() => board.contextRouter.load(['list', 'settings']));

          assert.strictEqual(
            firstLine(message),
            `${notFound('settings', 'app-root/workspace-layout/board-layout')}${routeOfAncestor('settings', 'workspace-layout', 'board-layout', '../settings')}`
              + ' In a call with several instructions, a \'../\' or \'/\' at the start of one of them sets the routing context for all of them, so navigate to \'../settings\' in a call of its own.',
          );
          assert.html.textContent(host, 'workspace board');

          await au.stop(true);
        });

        it('AUR3401 names the absolute path of a route of an ancestor in a second viewport when its route path leads there', async function () {
          const { App } = createSideApp('side');
          const { au, host, location, router } = await start(App, false, false, useHash);

          const message = await rejection(() => router.load('workspace/items/settings'));

          assert.strictEqual(
            firstLine(message),
            notFound('settings', itemsPath) + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings'),
          );

          assert.strictEqual(await router.load(absolutePathIn(message)!), true);
          assert.html.textContent(host, 'workspace settings');
          assert.match(location.path, /\/workspace\/settings$/);

          await au.stop(true);
        });

        it('AUR3401 names the absolute path of a route of an ancestor that is shown anew, whatever the URL had of it before', async function () {
          const { App } = createSideApp('side');
          const { au, host, router } = await start(App, false, false, useHash);
          // next to the reports the URL had no room for the workspace; then the workspace was closed
          assert.strictEqual(await router.load(['reports', 'workspace/items']), true);
          assert.strictEqual(await router.load('reports'), true);
          assert.html.textContent(host, 'reports');

          const message = await rejection(() => router.load('workspace/items/settings'));

          assert.strictEqual(
            firstLine(message),
            notFound('settings', itemsPath) + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings'),
          );
          assert.html.textContent(host, 'reports');

          assert.strictEqual(await router.load(absolutePathIn(message)!), true);
          assert.html.textContent(host, 'workspace settings');

          await au.stop(true);
        });

        describe('with useEagerLoading', function () {
          // With eager loading all components share one route table, so a name is looked up in it for a message in the
          // way that leaves nothing behind for later navigations. The items page has one child route, as the items
          // page of the tests above has.
          function createEagerApp(withStartPage: boolean) {
            @customElement({ name: 'notes-page', template: 'notes' })
            class Notes { }
            @route({ routes: [{ path: 'notes', component: Notes }] })
            @customElement({ name: 'items-page', template: 'items<au-viewport></au-viewport>' })
            class Items {
              public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            }
            @customElement({ name: 'settings-page', template: 'settings' })
            class Settings { }
            @customElement({ name: 'detail-page', template: 'detail ${id}' })
            class Detail {
              public id: string = '';
              public loading(params: Params): void { this.id = params.id!; }
            }
            @customElement({ name: 'tools-page', template: 'tools' })
            class Tools { }
            @route({
              routes: [
                { path: 'items', component: Items },
                { path: 'settings', component: Settings },
                { path: 'detail/:id', component: Detail },
              ],
            })
            @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
            class Workspace { }
            // The routes of a component that has the empty path alone have no path in front of them in the shared route
            // table, like the routes of the root. The component renders no viewport: only its routes matter here.
            @route({ routes: [{ path: 'tools', component: Tools }] })
            @customElement({ name: 'start-page', template: 'start' })
            class Start { }
            @route({
              routes: [
                ...(withStartPage ? [{ path: '', component: Start }] : []),
                { path: 'workspace', component: Workspace },
              ],
            })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class App { }

            return { App, Items };
          }

          async function startAtItemsEagerly(withStartPage: boolean = false) {
            const { App, Items } = createEagerApp(withStartPage);
            const app = await start(App, true, false, useHash);
            assert.strictEqual(await app.router.load('workspace/items'), true);
            assert.html.textContent(app.host, 'workspace items');
            const items = CustomElement.for<InstanceType<typeof Items>>(app.host.querySelector('items-page')!).viewModel;
            return { ...app, items };
          }

          for (const [path, absolutePath, page] of [
            ['settings', '/workspace/settings', 'workspace settings'],
            ['detail/42', '/workspace/detail/42', 'workspace detail 42'],
          ]) {
            it(`AUR3401 names the absolute path where it names a spelling with ../ otherwise, and that path works - ${path}`, async function () {
              const { au, host, location, items } = await startAtItemsEagerly();

              const message = await rejection(() => items.contextRouter.load(path));

              assert.strictEqual(
                firstLine(message),
                notFound(path, itemsPath) + routeOfAncestorAt(path, 'workspace-layout', absolutePath),
              );
              assertStillAtItems(host, location);

              assert.strictEqual(await items.contextRouter.load(absolutePathIn(message)!), true);
              assert.html.textContent(host, page);

              await au.stop(true);
            });
          }

          it('AUR3401 is for the component that hosts the page, and names the absolute path of a route of the root, when the router loads eagerly', async function () {
            // A page without child routes.
            @customElement({ name: 'items-page', template: 'items' })
            class Items {
              public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            }
            @customElement({ name: 'reports-page', template: 'reports' })
            class Reports { }
            @route({ routes: [{ path: 'items', component: Items }] })
            @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
            class Workspace { }
            @route({
              routes: [
                { path: 'reports', component: Reports },
                { path: 'workspace', component: Workspace },
              ],
            })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class App { }

            // With eager loading all components share one route table. The hint asks it without leaving an answer behind,
            // and names the absolute path, which is true wherever the page stands.
            const { au, host, router } = await start(App, true, false, useHash);
            assert.strictEqual(await router.load('workspace/items'), true);
            const items = CustomElement.for<Items>(host.querySelector('items-page')!).viewModel;

            // The page has no child routes, so the name is resolved from the workspace that hosts it, which has no
            // such route either.
            const message = await rejection(() => items.contextRouter.load('reports'));

            assert.strictEqual(firstLine(message), notFound('reports', 'app-root/workspace-layout') + routeOfAncestorAt('reports', 'app-root', '/reports'));
            assert.html.textContent(host, 'workspace items');

            assert.strictEqual(await items.contextRouter.load(absolutePathIn(message)!), true);
            assert.html.textContent(host, 'reports');

            await au.stop(true);
          });

          it('AUR3401 asks about the routes list of the page for a route of a component that is no ancestor of the page', async function () {
            const { au, host, location, items } = await startAtItemsEagerly(true);

            // the shared route table has 'tools' where it has the routes of the root, but it is no route of the root
            const message = await rejection(() => items.contextRouter.load('tools'));

            assert.strictEqual(firstLine(message), notFound('tools', itemsPath) + addToRoutesList('tools', 'items-page'));
            assertStillAtItems(host, location);

            await au.stop(true);
          });

          it('AUR3401 leaves no answer in the shared route table that a later navigation would read: such a navigation leads where it leads without the error', async function () {
            @customElement({ name: 'notes-page', template: 'notes' })
            class Notes { }
            @customElement({ name: 'entry-page', template: 'entry' })
            class Entry { }
            // The list has one child route, so a name that is written in it is a route of its own.
            @route({ routes: [{ path: 'entry', component: Entry }] })
            @customElement({ name: 'list-page', template: 'list<au-viewport></au-viewport>' })
            class List {
              public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            }
            @route({
              routes: [
                { path: 'notes', component: Notes },
                { path: 'list', component: List },
              ],
            })
            @customElement({ name: 'home-page', template: 'home <au-viewport></au-viewport>' })
            class Home { }
            @route({ routes: [{ path: ['', 'home'], component: Home }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class App { }

            // The home page is opened by the empty one of its two paths. The shared route table has its routes under the
            // other one, and an answer that it kept for 'home/notes' from here would be the answer for a later navigation.
            async function openNotes(failFirst: boolean) {
              const { au, host, location, router } = await start(App, true, false, useHash);
              assert.strictEqual(await router.load('list'), true);
              assert.html.textContent(host, 'home list');
              const list = CustomElement.for<List>(host.querySelector('list-page')!).viewModel;

              let absolutePath: string | undefined;
              if (failFirst) {
                const message = await rejection(() => list.contextRouter.load('notes'));
                assert.strictEqual(
                  firstLine(message),
                  notFound('notes', 'app-root/home-page/list-page') + routeOfAncestorAt('notes', 'home-page', '/notes'),
                );
                absolutePath = absolutePathIn(message);
              }

              assert.strictEqual(await router.load('home/notes'), true);
              const opened = [host.textContent, location.path];

              if (absolutePath !== void 0) {
                assert.strictEqual(await router.load('list'), true);
                assert.strictEqual(await router.load(absolutePath), true);
                assert.html.textContent(host, 'home notes');
              }
              await au.stop(true);
              return opened;
            }

            const afterTheError = await openNotes(true);
            assert.deepStrictEqual(afterTheError, await openNotes(false));
            assert.match(afterTheError[1]!, /\/home\/notes$/);
          });

          it('AUR3401 asks the shared route table without keeping an answer in it: the table keeps what the navigation itself looks up, and nothing more', async function () {
            const { au, host, location, items } = await startAtItemsEagerly();

            // What the route table is asked while the two navigations fail. `kept` has the questions whose answer the
            // table keeps, as a navigation asks, each with the number of routes that its text is looked up below.
            // `asked` has the questions that leave the table as it was.
            const kept: [text: string, below: number][] = [];
            const asked: string[] = [];
            const { recognize, recognizeUncached } = RouteRecognizer.prototype;
            RouteRecognizer.prototype.recognize = function (this: RouteRecognizer<unknown>, ...args: Parameters<typeof recognize>) {
              kept.push([args[0], args[1]?.length ?? 0]);
              return recognize.apply(this, args);
            };
            RouteRecognizer.prototype.recognizeUncached = function (this: RouteRecognizer<unknown>, text: string) {
              asked.push(text);
              return recognizeUncached.call(this, text);
            };
            let inTheWorkspace: string;
            let nowhere: string;
            try {
              inTheWorkspace = await rejection(() => items.contextRouter.load('settings'));
              nowhere = await rejection(() => items.contextRouter.load('nowhere'));
            } finally {
              Object.assign(RouteRecognizer.prototype, { recognize, recognizeUncached });
            }

            assert.strictEqual(firstLine(inTheWorkspace), notFound('settings', itemsPath) + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings'));
            assert.strictEqual(firstLine(nowhere), notFound('nowhere', itemsPath) + addToRoutesList('nowhere', 'items-page'));
            assertStillAtItems(host, location);

            // Each navigation has looked its path up among the routes of the page, below the two routes that lead to
            // the page, and the table keeps that answer as it does for any navigation. The message has asked for a
            // route of the workspace, which the table has under the path of the workspace, and for the second path
            // for a route of the root as well. None of those answers is kept.
            const aboutThePaths = (text: string) => /settings|nowhere/.test(text);
            assert.deepStrictEqual(kept.filter(([text]) => aboutThePaths(text)), [['settings', 2], ['nowhere', 2]]);
            assert.deepStrictEqual(asked.filter(aboutThePaths), ['workspace/settings', 'workspace/nowhere', 'nowhere']);

            await au.stop(true);
          });
        });

        // A URL starts at the root, so what a route leaves of it is never written in the component where it names
        // no route: a URL gets the absolute path, and no path with '../'.
        describe('a URL that the browser brings', function () {
          /** The URL that a browser has for a path of the application. */
          const browserUrl = (path: string) => useHash ? `#/${path}` : `/${path}`;

          it('AUR3401 names the absolute path for the rest of the URL that the browser opens the application with, and that path opens as a URL', async function () {
            const { App } = createApp();

            const message = await rejection(() => start(App, false, false, useHash, browserUrl('workspace/items/settings')));

            assert.strictEqual(
              firstLine(message),
              notFound('settings', itemsPath) + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings'),
            );

            const { au, host } = await start(App, false, false, useHash, browserUrl(absolutePathIn(message)!.slice(1)));
            assert.html.textContent(host, 'workspace settings');

            await au.stop(true);
          });

          it('AUR3401 names the absolute path for the rest of a URL that the browser goes to, and that path opens as a URL', async function () {
            const { au, host, location, log, browseTo } = await startAtItems(useHash);

            await browseTo(browserUrl('workspace/items/detail/42'));

            assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation');
            assert.includes(
              log.lines[0],
              notFound('detail/42', itemsPath) + routeOfAncestorAt('detail/42', 'workspace-layout', '/workspace/detail/42'),
            );
            assert.html.textContent(host, 'workspace items', 'the failed navigation leaves the page as it was');

            await browseTo(browserUrl(absolutePathIn(log.lines[0])!.slice(1)));
            assert.html.textContent(host, 'workspace detail 42');
            assert.match(location.path, /\/workspace\/detail\/42$/);
            assert.strictEqual(log.lines.length, 1);

            await au.stop(true);
          });

          it('AUR3401 names the absolute path for the rest of a URL also where LegacyUrlSyntax reads the URL first', async function () {
            const { App } = createApp();

            // The syntax finds no route for such a URL either. The URL is then read as a plain path, and the error is
            // the one of that reading.
            const message = await rejection(() => start(App, false, true, useHash, browserUrl('workspace/items/settings')));

            assert.strictEqual(
              firstLine(message),
              notFound('settings', itemsPath) + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings'),
            );

            const { au, host, log, browseTo } = await start(App, false, true, useHash, browserUrl('workspace/items'));
            assert.html.textContent(host, 'workspace items');

            await browseTo(browserUrl('workspace/items/reports'));

            assert.strictEqual(log.lines.length, 1, 'the router logs the failed navigation');
            assert.includes(log.lines[0], notFound('reports', itemsPath) + routeOfAncestorAt('reports', 'app-root', '/reports'));
            assert.html.textContent(host, 'workspace items', 'the failed navigation leaves the page as it was');

            await au.stop(true);
          });
        });
      });
    }
  });

  // A root with two viewports. The workspace has pages of its own, one of them a board with two viewports again.
  // `workspaceViewport` is the viewport that the route of the workspace configures.
  function createSideApp(workspaceViewport?: string) {
    @customElement({ name: 'reports-page', template: 'reports' })
    class Reports { }
    @customElement({ name: 'items-page', template: 'items' })
    class Items { }
    @customElement({ name: 'settings-page', template: 'settings' })
    class Settings { }
    @customElement({ name: 'list-page', template: 'list' })
    class List { }
    @customElement({ name: 'chart-page', template: 'chart' })
    class Chart { }
    @route({
      routes: [
        { path: 'list', component: List },
        { path: 'chart', component: Chart },
      ],
    })
    @customElement({ name: 'board-layout', template: 'board <au-viewport name="left"></au-viewport><au-viewport name="right"></au-viewport>' })
    class Board {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
    }
    @route({
      routes: [
        { path: 'items', component: Items },
        { path: 'settings', component: Settings },
        { path: 'board', component: Board },
      ],
    })
    @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
    class Workspace {
      public readonly contextRouter: IContextRouter = resolve(IContextRouter);
    }
    @route({
      routes: [
        { path: 'reports', component: Reports },
        { path: 'workspace', component: Workspace, ...(workspaceViewport === void 0 ? {} : { viewport: workspaceViewport }) },
      ],
    })
    @customElement({ name: 'app-root', template: '<au-viewport name="main"></au-viewport><au-viewport name="side"></au-viewport>' })
    class App { }

    return { App, Workspace, Board };
  }

  describe('the question about the routes list stays', function () {
    it('AUR3401 does not guess when the application-level IRouter is called from inside a page', async function () {
      const { au, host, location, items } = await startAtItems();

      // IRouter.load without a context starts at the root, wherever it is called
      const message = await rejection(() => items.router.load('settings'));

      assert.strictEqual(firstLine(message), notFound('settings', 'app-root') + addToRoutesList('settings', 'app-root'));
      assertStillAtItems(host, location);

      await au.stop(true);
    });

    it('AUR3401 asks about the routes list of the page when no ancestor has a route of that name', async function () {
      const { au, host, location, items } = await startAtItems();

      // ':key' of the workspace and the empty path of the root match any name, but neither is a route named 'unknown'
      const message = await rejection(() => items.contextRouter.load('unknown'));

      assert.strictEqual(firstLine(message), notFound('unknown', itemsPath) + addToRoutesList('unknown', 'items-page'));
      assertStillAtItems(host, location);

      await au.stop(true);
    });

    it('AUR3401 stays the error when a route of an ancestor cannot read the name', async function () {
      const { au, host, location, items } = await startAtItems();

      // ':key' of the workspace decodes what it matches, and '50%' does not decode
      const message = await rejection(() => items.contextRouter.load('50%'));

      assert.strictEqual(firstLine(message), notFound('50%', itemsPath) + addToRoutesList('50%', 'items-page'));
      assertStillAtItems(host, location);

      await au.stop(true);
    });

    it('AUR3401 asks about the routes list of the component whose viewport has the default', async function () {
      @customElement({ name: 'home-page', template: 'home' })
      class Home { }
      @customElement({ name: 'reports-page', template: 'reports' })
      class Reports { }
      @customElement({ name: 'items-page', template: 'items' })
      class Items { }
      @customElement({ name: 'settings-page', template: 'settings' })
      class Settings { }
      @route({
        routes: [
          { path: 'items', component: Items },
          { path: 'settings', component: Settings },
        ],
      })
      @customElement({
        name: 'workspace-layout',
        // 'reports' is a route of the root; a default is looked up among the routes of the component that has the viewport
        template: 'workspace <au-viewport name="main"></au-viewport><au-viewport name="side" default="reports"></au-viewport>',
      })
      class Workspace {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @route({
        routes: [
          { path: ['', 'home'], component: Home },
          { path: 'reports', component: Reports },
          { path: 'workspace', component: Workspace },
        ],
      })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class App { }

      const { au, host, router } = await start(App);
      const expected = notFound('reports', 'app-root/workspace-layout', 'side') + addToRoutesList('reports', 'workspace-layout');

      assert.strictEqual(firstLine(await rejection(() => router.load('workspace'))), expected);
      assert.html.textContent(host, 'home');

      // with both viewports filled the workspace opens; a navigation of the workspace itself then needs the default again
      assert.strictEqual(await router.load({ component: 'workspace', children: [{ component: 'items', viewport: 'main' }, { component: 'settings', viewport: 'side' }] }), true);
      assert.html.textContent(host, 'workspace itemssettings');
      const workspace = CustomElement.for<Workspace>(host.querySelector('workspace-layout')!).viewModel;
      assert.strictEqual(firstLine(await rejection(() => workspace.contextRouter.load({ component: 'items', viewport: 'main' }))), expected);
      assert.html.textContent(host, 'workspace itemssettings');

      await au.stop(true);
    });

    it('AUR3402 names the component whose routes list needs the target of a redirect', async function () {
      function createRedirectApp(withTarget: boolean) {
        @customElement({ name: 'settings-page', template: 'settings' })
        class Settings { }
        @customElement({ name: 'options-page', template: 'options' })
        class Options { }
        @route({
          routes: [
            { path: 'preferences', redirectTo: 'settings' },
            ...(withTarget ? [{ path: 'settings', component: Options }] : []),
          ],
        })
        @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
        class Workspace { }
        @route({
          routes: [
            // a redirect of the workspace does not reach this one
            { path: 'settings', component: Settings },
            { path: 'workspace', component: Workspace },
          ],
        })
        @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
        class App { }
        return App;
      }

      let { au, host, router } = await start(createRedirectApp(false));
      assert.strictEqual(
        firstLine(await rejection(() => router.load('workspace/preferences'))),
        `AUR3402: 'settings' did not match any configured route or registered component name at 'app-root/workspace-layout' - did you forget to add 'settings' to the routes list of the route decorator of 'workspace-layout'?`,
      );
      await au.stop(true);

      // doing what the message says is what makes the redirect work
      ({ au, host, router } = await start(createRedirectApp(true)));
      assert.strictEqual(await router.load('workspace/preferences'), true);
      assert.html.textContent(host, 'workspace options');
      await au.stop(true);
    });

    // An absolute path is the path of each route on the way, which names no viewport. It only leads to the route
    // where each of those routes is in the viewport that its route path leads to.
    it('AUR3401 asks about the routes list of the page when the URL does not carry the ancestor that has the route', async function () {
      // the route path of the workspace leads to the second viewport, where the workspace is shown
      const { App, Workspace } = createSideApp('side');
      const { au, host, location, router } = await start(App);
      // the URL has room for one route of the root, and that is the one in the first viewport
      assert.strictEqual(await router.load(['reports', 'workspace/items']), true);
      assert.html.textContent(host, 'reportsworkspace items');
      assert.match(location.path, /\/reports$/);
      const workspace = CustomElement.for<InstanceType<typeof Workspace>>(host.querySelector('workspace-layout')!).viewModel;

      // '/workspace/settings' would open the workspace without the reports next to it
      const message = await rejection(() => workspace.contextRouter.load('items/settings'));

      assert.strictEqual(firstLine(message), notFound('settings', itemsPath) + addToRoutesList('settings', 'items-page'));
      assert.html.textContent(host, 'reportsworkspace items');

      await au.stop(true);
    });

    it('AUR3401 asks about the routes list of the page when the same call has filled the viewport that the route path of the ancestor leads to', async function () {
      const { App } = createSideApp();
      const { au, host, router } = await start(App);

      // the reports take the first viewport, so the workspace is shown in the second one; its route path alone leads to the first
      const message = await rejection(() => router.load(['reports', 'workspace/items/settings']));

      assert.strictEqual(firstLine(message), notFound('settings', itemsPath) + addToRoutesList('settings', 'items-page'));
      assert.html.textContent(host, '');

      await au.stop(true);
    });

    it('AUR3401 asks about the routes list of the page when only the legacy URL syntax has the ancestor in the URL', async function () {
      const { App, Workspace } = createSideApp();
      const { au, host, location, router } = await start(App, false, true);
      assert.strictEqual(await router.load(['reports', 'workspace/items']), true);
      assert.html.textContent(host, 'reportsworkspace items');
      // LegacyUrlSyntax writes the workspace as the second of two siblings, which a path cannot say
      assert.match(location.path, /\/reports\+workspace\/items$/);
      const workspace = CustomElement.for<InstanceType<typeof Workspace>>(host.querySelector('workspace-layout')!).viewModel;

      const message = await rejection(() => workspace.contextRouter.load('items/settings'));

      assert.strictEqual(firstLine(message), notFound('settings', itemsPath) + addToRoutesList('settings', 'items-page'));
      assert.html.textContent(host, 'reportsworkspace items');

      await au.stop(true);
    });

    it('AUR3401 asks about the routes list for a path behind a route id in the same call when the URL does not carry the ancestor that has the route', async function () {
      const { App, Board } = createSideApp();
      const { au, host, router } = await start(App);
      assert.strictEqual(await router.load([{ path: 'reports', viewport: 'main' }, { path: 'workspace/board', viewport: 'side' }]), true);
      assert.html.textContent(host, 'reportsworkspace board');
      const board = CustomElement.for<InstanceType<typeof Board>>(host.querySelector('board-layout')!).viewModel;

      // 'settings' is a route of the workspace, but behind a route id a path cannot start with '../' either
      const message = await rejection(() => board.contextRouter.load([{ route: 'list' }, 'settings']));

      assert.strictEqual(
        firstLine(message),
        notFound('settings', 'app-root/workspace-layout/board-layout') + addToRoutesList('settings', 'board-layout'),
      );
      assert.html.textContent(host, 'reportsworkspace board');

      await au.stop(true);
    });

    it('AUR3401 asks about the routes list of the page below a page that a fallback shows', async function () {
      @customElement({ name: 'help-page', template: 'help' })
      class Help { }
      @customElement({ name: 'contact-page', template: 'contact' })
      class Contact { }
      @route({
        routes: [
          { path: 'help', component: Help },
          { path: 'contact', component: Contact },
        ],
      })
      @customElement({ name: 'missing-page', template: 'missing <au-viewport></au-viewport>' })
      class Missing {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @route({ routes: [{ path: 'missing', component: Missing }] })
      @customElement({ name: 'app-root', template: '<au-viewport fallback="missing"></au-viewport>' })
      class App { }

      const { au, host, location, router } = await start(App);
      assert.strictEqual(await router.load('nowhere'), true);
      assert.html.textContent(host, 'missing');
      assert.match(location.path, /\/nowhere$/);
      const missing = CustomElement.for<Missing>(host.querySelector('missing-page')!).viewModel;

      // the URL has the path that named no route in the place of the page, and that path leads to no route of the page
      const message = await rejection(() => missing.contextRouter.load('help/contact'));

      assert.strictEqual(firstLine(message), notFound('contact', 'app-root/missing-page/help-page') + addToRoutesList('contact', 'help-page'));
      assert.html.textContent(host, 'missing');

      await au.stop(true);
    });
  });

  // The message is put together with String.prototype.replace, where `$'` and `$$` in a replacement string are patterns.
  describe('a $ in the path', function () {
    for (const path of ['settings$', 'cost$$']) {
      it(`AUR3401 prints the path ${path} as it was written`, async function () {
        const { au, host, location, items } = await startAtItems();

        const message = await rejection(() => items.contextRouter.load(path));

        assert.strictEqual(firstLine(message), notFound(path, itemsPath) + addToRoutesList(path, 'items-page'));
        assertStillAtItems(host, location);

        await au.stop(true);
      });
    }
  });

  // Two mistakes that fail silently, because something else answers for the name. A development build names them.
  describe('a development build warns where a name of the parent is answered by something else', function () {
    class WarningLog implements ISink {
      public readonly lines: string[] = [];
      public handleEvent(event: ILogEvent): void {
        if (event.severity === LogLevel.warn) this.lines.push(String(event.message).split('\n')[0]);
      }
    }

    // A section whose pages are opened by a parameter, next to a page that is named like one of its values.
    function createEntriesApp(rootFallback: boolean) {
      @customElement({ name: 'entry-page', template: 'entry ${key}' })
      class Entry {
        public key: string = '';
        public loading(params: Params): void { this.key = params.key!; }
      }
      @customElement({ name: 'settings-page', template: 'settings' })
      class Settings { }
      @customElement({ name: 'missing-page', template: 'missing' })
      class Missing { }
      // Two pages without child routes. A path that starts with a name and is written in them is resolved from the
      // component that hosts them.
      @customElement({ name: 'note-page', template: 'note' })
      class Note {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @customElement({ name: 'index-page', template: 'index' })
      class Index {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }

      @route({ routes: [{ path: 'index', component: Index }, { path: ':key', component: Entry }] })
      @customElement({ name: 'entries-layout', template: 'entries <au-viewport></au-viewport>' })
      class Entries {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @route({ routes: [{ path: 'note', component: Note }] })
      @customElement({ name: 'notes-layout', template: 'notes <au-viewport></au-viewport>' })
      class Notes {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }

      @route({
        routes: [
          { path: 'entries', component: Entries },
          { path: 'notes', component: Notes },
          { path: 'settings', component: Settings },
          { id: 'missing', path: 'missing', component: Missing },
        ],
        ...(rootFallback ? { fallback: 'missing' } : {}),
      })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class App { }

      return { App, Entries, Notes, Note, Index };
    }

    async function startEntriesApp(rootFallback: boolean) {
      const { App, Entries, Notes, Note, Index } = createEntriesApp(rootFallback);
      const ctx = TestContext.create();
      const { container } = ctx;
      container.register(TestRouterConfiguration.for(LogLevel.warn, [WarningLog]), RouterConfiguration);
      const au = new Aurelia(container);
      const host = ctx.createElement('div');
      await au.app({ component: App, host }).start();
      const router = container.get(IRouter);
      const log = container.getAll(ISink).find(x => x instanceof WarningLog) as WarningLog;
      return { au, host, router, log, Entries, Notes, Note, Index };
    }

    it('AUR3409: a parameter route takes a name that is a route of the parent', async function () {
      const app = await startEntriesApp(false);
      const { au, host, router, log } = app;
      assert.strictEqual(await router.load('entries'), true);
      const entries = CustomElement.for<InstanceType<typeof app.Entries>>(host.querySelector('entries-layout')!).viewModel;
      log.lines.length = 0;

      assert.strictEqual(await entries.contextRouter.load('settings'), true);

      assert.html.textContent(host, 'entries entry settings', 'the name is shown as a parameter value');
      assert.deepStrictEqual(log.lines, [
        `AUR3409: 'settings' opens the route with the route path ':key' in 'app-root/entries-layout': that route takes it as the value of its parameter. 'settings' also matches a route in the routes list of 'app-root'; from 'entries-layout' that route is '../settings'. To keep opening the route with the route path ':key' without this warning, write the path with the value in 'params' (load="path: :key; params.bind: { key: 'settings' }" in a template, { path: ':key', params: { key: 'settings' } } in code).`,
      ]);

      await au.stop(true);
    });

    it('AUR3409 is not written for a value that is no route of an ancestor, and not for a path from the parent', async function () {
      const app = await startEntriesApp(false);
      const { au, host, router, log } = app;
      assert.strictEqual(await router.load('entries'), true);
      const entries = CustomElement.for<InstanceType<typeof app.Entries>>(host.querySelector('entries-layout')!).viewModel;
      log.lines.length = 0;

      assert.strictEqual(await entries.contextRouter.load('first'), true);
      assert.html.textContent(host, 'entries entry first');
      assert.strictEqual(await router.load('/entries/settings'), true);
      assert.html.textContent(host, 'entries entry settings');
      assert.strictEqual(await entries.contextRouter.load('../settings'), true);
      assert.html.textContent(host, 'settings');

      assert.deepStrictEqual(log.lines, []);

      await au.stop(true);
    });

    it('AUR3410: a fallback answers for a name that is a route of the parent', async function () {
      const app = await startEntriesApp(true);
      const { au, host, router, log } = app;
      assert.strictEqual(await router.load('notes'), true);
      const notes = CustomElement.for<InstanceType<typeof app.Notes>>(host.querySelector('notes-layout')!).viewModel;
      log.lines.length = 0;

      assert.strictEqual(await notes.contextRouter.load('settings'), true);

      assert.html.textContent(host, 'notes missing', 'the fallback is shown');
      assert.deepStrictEqual(log.lines, [
        `AUR3410: 'settings' matches no route path in 'app-root/notes-layout', so the fallback is shown. It matches a route in the routes list of 'app-root'; from 'notes-layout' that route is '../settings'.`,
      ]);

      await au.stop(true);
    });

    // The same two mistakes, written in a page without child routes. Its names are resolved from the component that
    // hosts it, so the warnings name that component as the place where the name was read. The paths that they give
    // are for whoever wrote the name, so they are counted from the page.
    it('AUR3409: the parameter route of the hosting component takes a name written in a page without child routes', async function () {
      const app = await startEntriesApp(false);
      const { au, host, router, log } = app;
      const index = async () => {
        assert.strictEqual(await router.load('entries/index'), true);
        assert.html.textContent(host, 'entries index');
        return CustomElement.for<InstanceType<typeof app.Index>>(host.querySelector('index-page')!).viewModel;
      };
      const page = await index();
      log.lines.length = 0;

      assert.strictEqual(await page.contextRouter.load('settings'), true);

      assert.html.textContent(host, 'entries entry settings', 'the name is shown as a parameter value');
      assert.deepStrictEqual(log.lines, [
        `AUR3409: 'settings' opens the route with the route path ':key' in 'app-root/entries-layout': that route takes it as the value of its parameter. 'settings' also matches a route in the routes list of 'app-root'; from 'index-page' that route is '../../settings'. To keep opening the route with the route path ':key' without this warning, write the path with the value in 'params' (load="path: ../:key; params.bind: { key: 'settings' }" in a template, { path: '../:key', params: { key: 'settings' } } in code).`,
      ]);

      // Written in the page, the first path opens the route of the root, and the second keeps the parameter route
      // and says that it is meant: nothing more is written.
      assert.strictEqual(await (await index()).contextRouter.load('../../settings'), true);
      assert.html.textContent(host, 'settings');
      assert.strictEqual(await (await index()).contextRouter.load({ path: '../:key', params: { key: 'settings' } }), true);
      assert.html.textContent(host, 'entries entry settings');
      assert.strictEqual(log.lines.length, 1);

      await au.stop(true);
    });

    it('AUR3410: the fallback of the hosting component answers for a name written in a page without child routes', async function () {
      const app = await startEntriesApp(true);
      const { au, host, router, log } = app;
      const note = async () => {
        assert.strictEqual(await router.load('notes/note'), true);
        assert.html.textContent(host, 'notes note');
        return CustomElement.for<InstanceType<typeof app.Note>>(host.querySelector('note-page')!).viewModel;
      };
      const page = await note();
      log.lines.length = 0;

      assert.strictEqual(await page.contextRouter.load('settings'), true);

      assert.html.textContent(host, 'notes missing', 'the fallback is shown');
      assert.deepStrictEqual(log.lines, [
        `AUR3410: 'settings' matches no route path in 'app-root/notes-layout', so the fallback is shown. It matches a route in the routes list of 'app-root'; from 'note-page' that route is '../../settings'.`,
      ]);

      // Written in the page, that path opens the route of the root.
      assert.strictEqual(await (await note()).contextRouter.load('../../settings'), true);
      assert.html.textContent(host, 'settings');

      await au.stop(true);
    });

    it('AUR3410 is not written for a name that is no route of an ancestor', async function () {
      const app = await startEntriesApp(true);
      const { au, host, router, log } = app;
      assert.strictEqual(await router.load('notes'), true);
      const notes = CustomElement.for<InstanceType<typeof app.Notes>>(host.querySelector('notes-layout')!).viewModel;
      log.lines.length = 0;

      assert.strictEqual(await notes.contextRouter.load('nowhere'), true);

      assert.html.textContent(host, 'notes missing');
      assert.deepStrictEqual(log.lines, []);

      await au.stop(true);
    });

    // A name written in a page without child routes is resolved from the component that hosts the page. A name that
    // this component does not have is unknown there, or its fallback answers for it, which is what AUR3410 names.
    it('a name that the hosting component does not have, written in a page without child routes, is AUR3401 for that component, or is answered by its fallback with AUR3410', async function () {
      async function startAtNote(rootFallback: boolean) {
        const app = await startEntriesApp(rootFallback);
        const { au, host, router, log } = app;
        assert.strictEqual(await router.load('notes/note'), true);
        assert.html.textContent(host, 'notes note');
        const note = CustomElement.for<InstanceType<typeof app.Note>>(host.querySelector('note-page')!).viewModel;
        log.lines.length = 0;
        return { au, host, log, note };
      }

      // Without a fallback the name is unknown in the hosting component, and the message names the path that reaches
      // the route of the root from the page.
      let { au, host, log, note } = await startAtNote(false);
      assert.strictEqual(
        firstLine(await rejection(() => note.contextRouter.load('settings'))),
        notFound('settings', 'app-root/notes-layout') + routeOfAncestor('settings', 'app-root', 'note-page', '../../settings'),
      );
      assert.html.textContent(host, 'notes note', 'without a fallback the page stays as it was');
      assert.deepStrictEqual(log.lines, [], 'warnings without a fallback');
      await au.stop(true);

      // The fallback of the root is inherited by the hosting component, which has a viewport to show it in. Nothing
      // fails, and the warning names the route of the root.
      ({ au, host, log, note } = await startAtNote(true));
      assert.strictEqual(await note.contextRouter.load('settings'), true, 'with an inherited fallback the navigation succeeds');
      assert.html.textContent(host, 'notes missing', 'with an inherited fallback the fallback is shown');
      assert.deepStrictEqual(log.lines, [
        `AUR3410: 'settings' matches no route path in 'app-root/notes-layout', so the fallback is shown. It matches a route in the routes list of 'app-root'; from 'note-page' that route is '../../settings'.`,
      ], 'warnings with an inherited fallback');
      await au.stop(true);
    });
  });

  // What the hint says beyond the route of an ancestor: where the path with its prefix can be written.
  describe('what the hint says for a call with several instructions, and for a path that takes no prefix', function () {
    const inACallWithSeveral = (spelled: string) =>
      ` In a call with several instructions, a '../' or '/' at the start of one of them sets the routing context for all of them, so navigate to '${spelled}' in a call of its own.`;
    const boardPath = 'app-root/workspace-layout/board-layout';

    it('behind the spelling with ../: a prefix moves the whole call, so the path is navigated to in a call of its own', async function () {
      const { App, Board } = createSideApp();
      const { au, host, router } = await start(App);
      assert.strictEqual(await router.load('workspace/board'), true);
      const board = () => CustomElement.for<InstanceType<typeof Board>>(host.querySelector('board-layout')!).viewModel;

      assert.strictEqual(
        firstLine(await rejection(() => board().contextRouter.load(['list', 'settings']))),
        `AUR3401: Neither the route 'settings' matched any configured route at 'app-root/workspace-layout/board-layout' nor a fallback is configured for the viewport 'default' - 'settings' matches a route in the routes list of 'workspace-layout'; from 'board-layout' that route is '../settings'. In a call with several instructions, a '../' or '/' at the start of one of them sets the routing context for all of them, so navigate to '../settings' in a call of its own.`,
      );
      assert.html.textContent(host, 'workspace board');

      // Written into the same call, the prefix moves the list to the workspace as well, which has no such route.
      assert.strictEqual(
        firstLine(await rejection(() => board().contextRouter.load(['list', '../settings']))),
        notFound('list', 'app-root/workspace-layout') + addToRoutesList('list', 'workspace-layout'),
      );
      // In a call of its own it opens the route of the workspace.
      assert.strictEqual(await board().contextRouter.load('../settings'), true);
      assert.html.textContent(host, 'workspace settings');

      await au.stop(true);
    });

    it('behind the absolute path: the same, where the path can start with /', async function () {
      const { App } = createSideApp();
      const { au, host, router } = await start(App);

      // The first of the two paths leads into the items page, which has no route for its last segment.
      assert.strictEqual(
        firstLine(await rejection(() => router.load(['workspace/items/settings', 'reports']))),
        notFound('settings', itemsPath) + routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings') + inACallWithSeveral('/workspace/settings'),
      );

      assert.strictEqual(await router.load('/workspace/settings'), true);
      assert.html.textContent(host, 'workspace settings');

      await au.stop(true);
    });

    it('after or below a route of the same call a path takes no prefix: the absolute path, and that it needs a call of its own', async function () {
      const { au, host, router } = await startAtItems();

      assert.strictEqual(
        firstLine(await rejection(() => router.load({ route: 'workspace', children: [{ route: 'items', children: [{ path: 'settings' }] }] }))),
        `AUR3401: Neither the route 'settings' matched any configured route at 'app-root/workspace-layout/items-page' nor a fallback is configured for the viewport 'default' - 'settings' matches a route in the routes list of 'workspace-layout'; its absolute path is '/workspace/settings'. After a route or a component in the same call, or below one, a path cannot start with '/'. Navigate to that path in a call of its own.`,
      );
      assert.strictEqual(await router.load('/workspace/settings'), true);
      assert.html.textContent(host, 'workspace settings');
      await au.stop(true);

      // After a route in a call with several instructions the hint says that once, in the words for such a path.
      const { App, Board } = createSideApp();
      const side = await start(App);
      assert.strictEqual(await side.router.load('workspace/board'), true);
      const board = CustomElement.for<InstanceType<typeof Board>>(side.host.querySelector('board-layout')!).viewModel;
      assert.strictEqual(
        firstLine(await rejection(() => board.contextRouter.load([{ route: 'list' }, 'settings']))),
        `${notFound('settings', boardPath)}${routeOfAncestorAt('settings', 'workspace-layout', '/workspace/settings')} After a route or a component in the same call, or below one, a path cannot start with '/'. Navigate to that path in a call of its own.`,
      );
      await side.au.stop(true);
    });
  });

  // Two warnings for a path that names a route of a parent and is answered by something else: what each of them
  // says, and that what it says to write does what it says.
  describe('what the warnings say where a parameter route or a fallback answers for a route of a parent', function () {
    class WarningLog implements ISink {
      public readonly lines: string[] = [];
      public handleEvent(event: ILogEvent): void {
        const message = String(event.message);
        if (event.severity === LogLevel.warn && !message.startsWith('AUR3176:')) this.lines.push(message.split('\n')[0]);
      }
    }

    type Asking = { readonly contextRouter: IContextRouter };

    // A library whose sections take a path in different ways, next to a settings page of the root:
    //
    //     app-root          settings | entries | pairs | files | sections | notes
    //       entries-layout  index | :key
    //       pairs-layout    :group/:key
    //       files-layout    *rest
    //       sections-layout :key, whose page has a page x below it
    //       notes-layout    note, and the fallback of the root for everything else
    //
    // Each layout has a second viewport, named side, which shows nothing by itself. `entriesLinks` and `indexLinks`
    // are markup with links for the entries layout and for its index page.
    function createLibrary({ entriesLinks = '', indexLinks = '' }: { entriesLinks?: string; indexLinks?: string } = {}) {
      const viewports = '[<au-viewport></au-viewport>] [<au-viewport name="side" default.bind="null"></au-viewport>]';

      @customElement({ name: 'settings-page', template: 'settings' })
      class Settings { }
      @customElement({ name: 'missing-page', template: 'missing' })
      class Missing { }
      // Shows the values that its route took.
      @customElement({ name: 'value-page', template: 'value ${values}' })
      class Value {
        public values: string = '';
        public loading(params: Params): void { this.values = Object.entries(params).map(([name, value]) => `${name}=${value}`).join(' '); }
      }
      @customElement({ name: 'x-page', template: 'x' })
      class X { }
      @route({ routes: [{ path: 'x', component: X }] })
      @customElement({ name: 'section-page', template: 'section ${key} <au-viewport></au-viewport>' })
      class Section {
        public key: string = '';
        public loading(params: Params): void { this.key = params.key!; }
      }
      @customElement({ name: 'index-page', template: `index${indexLinks}` })
      class Index {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @customElement({ name: 'note-page', template: 'note' })
      class Note { }

      @route({ routes: [{ path: 'index', component: Index }, { path: ':key', component: Value }] })
      @customElement({ name: 'entries-layout', template: `entries${entriesLinks} ${viewports}` })
      class Entries {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @route({ routes: [{ path: ':group/:key', component: Value }] })
      @customElement({ name: 'pairs-layout', template: `pairs ${viewports}` })
      class Pairs {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @route({ routes: [{ path: '*rest', component: Value }] })
      @customElement({ name: 'files-layout', template: `files ${viewports}` })
      class Files {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @route({ routes: [{ path: ':key', component: Section }] })
      @customElement({ name: 'sections-layout', template: `sections ${viewports}` })
      class Sections {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @route({ routes: [{ path: 'note', component: Note }], fallback: 'missing' })
      @customElement({ name: 'notes-layout', template: `notes ${viewports}` })
      class Notes {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }

      @route({
        routes: [
          { path: 'settings', component: Settings },
          { path: 'entries', component: Entries },
          { path: 'pairs', component: Pairs },
          { path: 'files', component: Files },
          { path: 'sections', component: Sections },
          { path: 'notes', component: Notes },
          { id: 'missing', path: 'missing', component: Missing },
        ],
      })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class App { }

      return App;
    }

    /** Opens the library at `at`. */
    async function openLibrary(at: string, options?: Parameters<typeof createLibrary>[0]) {
      const ctx = TestContext.create();
      const { container } = ctx;
      container.register(TestRouterConfiguration.for(LogLevel.warn, [WarningLog]), RouterConfiguration);
      const au = new Aurelia(container);
      const host = ctx.createElement('div');
      await au.app({ component: createLibrary(options), host }).start();
      const router = container.get(IRouter);
      assert.strictEqual(await router.load(at), true);
      const log = (container.getAll(ISink).find(x => x instanceof WarningLog) as WarningLog).lines;
      log.length = 0;
      return {
        au,
        host,
        router,
        log,
        /** The rendered page, as the user reads it. */
        get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
        vm: (name: string) => CustomElement.for<Asking>(host.querySelector(name)!).viewModel,
        /** Clicks the link, and waits for what comes of it: nobody has the promise of that navigation. */
        async click(selector: string): Promise<void> {
          host.querySelector<HTMLElement>(selector)!.click();
          do {
            await new Promise(res => setTimeout(res));
            await tasksSettled();
          } while (router.isNavigating);
        },
      };
    }

    const settingsAsAKey = `AUR3409: 'settings' opens the route with the route path ':key' in 'app-root/entries-layout': that route takes it as the value of its parameter. 'settings' also matches a route in the routes list of 'app-root'; from 'entries-layout' that route is '../settings'. To keep opening the route with the route path ':key' without this warning, write the path with the value in 'params' (load="path: :key; params.bind: { key: 'settings' }" in a template, { path: ':key', params: { key: 'settings' } } in code).`;

    it('AUR3409 says which route the path opens, which route of the parent it matches as well, and how each of the two is written', async function () {
      const app = await openLibrary('entries/index', { entriesLinks: `<a load="path: :key; params.bind: { key: 'settings' }"></a>` });
      const { au, router, log } = app;

      assert.strictEqual(await app.vm('entries-layout').contextRouter.load('settings'), true);
      assert.strictEqual(app.page, 'entries [value key=settings] []');
      assert.deepStrictEqual(log, [settingsAsAKey]);

      // The path with the value in params keeps the page of the parameter route, and says that this route is meant:
      // nothing is written for it, in a call or for a link.
      for (const navigate of [() => app.vm('entries-layout').contextRouter.load({ path: ':key', params: { key: 'settings' } }), () => app.click('a')]) {
        assert.strictEqual(await router.load('entries/index'), true);
        await navigate();
        assert.strictEqual(app.page, 'entries [value key=settings] []');
      }
      assert.deepStrictEqual(log, [settingsAsAKey]);

      // The path with ../ opens the route of the parent.
      assert.strictEqual(await router.load('entries/index'), true);
      assert.strictEqual(await app.vm('entries-layout').contextRouter.load('../settings'), true);
      assert.strictEqual(app.page, 'settings');
      assert.deepStrictEqual(log, [settingsAsAKey]);

      await au.stop(true);
    });

    it('AUR3409 is written once for a text, however often the path is navigated with', async function () {
      const app = await openLibrary('entries/index');
      const { au, router, log } = app;

      for (let i = 0; i < 3; ++i) {
        assert.strictEqual(await app.vm('entries-layout').contextRouter.load('settings'), true);
        assert.strictEqual(app.page, 'entries [value key=settings] []');
        assert.strictEqual(await router.load('entries/index'), true);
      }
      assert.deepStrictEqual(log, [settingsAsAKey]);

      await au.stop(true);
    });

    it('AUR3409 says of a route that took several values that it took them, and gives each in params', async function () {
      const app = await openLibrary('pairs');
      const { au, router, log } = app;

      assert.strictEqual(await app.vm('pairs-layout').contextRouter.load('settings/x'), true);
      assert.strictEqual(app.page, 'pairs [value group=settings key=x] []');
      assert.deepStrictEqual(log, [
        `AUR3409: 'settings/x' opens the route with the route path ':group/:key' in 'app-root/pairs-layout': that route takes it as the values of its parameters. 'settings/x' also matches a route in the routes list of 'app-root'; from 'pairs-layout' that route is '../settings'. To keep opening the route with the route path ':group/:key' without this warning, write the path with the values in 'params' (load="path: :group/:key; params.bind: { group: 'settings', key: 'x' }" in a template, { path: ':group/:key', params: { group: 'settings', key: 'x' } } in code).`,
      ]);

      assert.strictEqual(await router.load('pairs'), true);
      assert.strictEqual(await app.vm('pairs-layout').contextRouter.load({ path: ':group/:key', params: { group: 'settings', key: 'x' } }), true);
      assert.strictEqual(app.page, 'pairs [value group=settings key=x] []');
      assert.strictEqual(log.length, 1);

      await au.stop(true);
    });

    it('AUR3409 gives no path with params where a value has a slash, which params would escape, nor where a rest of the path goes below the route', async function () {
      const files = await openLibrary('files');

      assert.strictEqual(await files.vm('files-layout').contextRouter.load('settings/x'), true);
      assert.strictEqual(files.page, 'files [value rest=settings/x] []');
      assert.strictEqual(await files.router.load('files'), true);
      assert.strictEqual(await files.vm('files-layout').contextRouter.load('settings'), true);
      assert.strictEqual(files.page, 'files [value rest=settings] []');
      assert.deepStrictEqual(files.log, [
        `AUR3409: 'settings/x' opens the route with the route path '*rest' in 'app-root/files-layout': that route takes it as the value of its parameter. 'settings/x' also matches a route in the routes list of 'app-root'; from 'files-layout' that route is '../settings'. To keep opening the route with the route path '*rest', leave the path as it is: this warning appears only once for each path.`,
        // Without a slash, the value is written from params as it is.
        `AUR3409: 'settings' opens the route with the route path '*rest' in 'app-root/files-layout': that route takes it as the value of its parameter. 'settings' also matches a route in the routes list of 'app-root'; from 'files-layout' that route is '../settings'. To keep opening the route with the route path '*rest' without this warning, write the path with the value in 'params' (load="path: *rest; params.bind: { rest: 'settings' }" in a template, { path: '*rest', params: { rest: 'settings' } } in code).`,
      ]);
      assert.strictEqual(await files.router.load('files'), true);
      assert.strictEqual(await files.vm('files-layout').contextRouter.load({ path: '*rest', params: { rest: 'settings' } }), true);
      assert.strictEqual(files.page, 'files [value rest=settings] []');
      assert.strictEqual(files.log.length, 2);
      await files.au.stop(true);

      const sections = await openLibrary('sections');
      assert.strictEqual(await sections.vm('sections-layout').contextRouter.load('settings/x'), true);
      assert.strictEqual(sections.page, 'sections [section settings x] []');
      assert.deepStrictEqual(sections.log, [
        `AUR3409: 'settings/x' opens the route with the route path ':key' in 'app-root/sections-layout': that route takes it as the value of its parameter. 'settings/x' also matches a route in the routes list of 'app-root'; from 'sections-layout' that route is '../settings'. To keep opening the route with the route path ':key', leave the path as it is: this warning appears only once for each path.`,
      ]);
      await sections.au.stop(true);
    });

    it('AUR3409 says of a call with several instructions that the path with ../ needs a call of its own', async function () {
      const app = await openLibrary('entries/index');
      const { au, log } = app;

      assert.strictEqual(await app.vm('entries-layout').contextRouter.load(['settings', { path: 'index', viewport: 'side' }], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'entries [value key=settings] [index]');
      assert.deepStrictEqual(log, [
        `AUR3409: 'settings' opens the route with the route path ':key' in 'app-root/entries-layout': that route takes it as the value of its parameter. 'settings' also matches a route in the routes list of 'app-root'; from 'entries-layout' that route is '../settings'. To open that route instead, navigate to '../settings' in a call of its own: in a call with several instructions, a '../' or '/' at the start of one of them sets the routing context for all of them. To keep opening the route with the route path ':key' without this warning, write the path with the value in 'params' (load="path: :key; params.bind: { key: 'settings' }" in a template, { path: ':key', params: { key: 'settings' } } in code).`,
      ]);

      // The path with its value in params takes the place of the string in the same call.
      assert.strictEqual(await app.vm('entries-layout').contextRouter.load([{ path: ':key', params: { key: 'settings' } }, { path: 'index', viewport: 'side' }], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'entries [value key=settings] [index]');
      assert.strictEqual(log.length, 1);

      await au.stop(true);
    });

    it('AUR3409 gives the path with params with the ../ that the author of the path wrote', async function () {
      const app = await openLibrary('entries/index', { indexLinks: `<a load="path: ../:key; params.bind: { key: 'settings' }"></a>` });
      const { au, router, log } = app;

      // From the index page, the path starts at the entries, one level up. Both paths that the warning gives are
      // written in the index page, so the one to the route of the root has that level in it as well.
      assert.strictEqual(await app.vm('index-page').contextRouter.load('../settings'), true);
      assert.strictEqual(app.page, 'entries [value key=settings] []');
      assert.deepStrictEqual(log, [
        `AUR3409: 'settings' opens the route with the route path ':key' in 'app-root/entries-layout': that route takes it as the value of its parameter. 'settings' also matches a route in the routes list of 'app-root'; from 'index-page' that route is '../../settings'. To keep opening the route with the route path ':key' without this warning, write the path with the value in 'params' (load="path: ../:key; params.bind: { key: 'settings' }" in a template, { path: '../:key', params: { key: 'settings' } } in code).`,
      ]);

      for (const navigate of [() => app.vm('index-page').contextRouter.load({ path: '../:key', params: { key: 'settings' } }), () => app.click('a')]) {
        assert.strictEqual(await router.load('entries/index'), true);
        await navigate();
        assert.strictEqual(app.page, 'entries [value key=settings] []');
      }
      assert.strictEqual(log.length, 1);

      await au.stop(true);
    });

    it('AUR3410 says that the path matches no route path where the fallback is shown, and which route of the parent it matches', async function () {
      const app = await openLibrary('notes/note');
      const { au, router, log } = app;

      assert.strictEqual(await app.vm('notes-layout').contextRouter.load('settings'), true);
      assert.strictEqual(app.page, 'notes [missing] []');
      assert.deepStrictEqual(log, [
        `AUR3410: 'settings' matches no route path in 'app-root/notes-layout', so the fallback is shown. It matches a route in the routes list of 'app-root'; from 'notes-layout' that route is '../settings'.`,
      ]);

      assert.strictEqual(await router.load('notes/note'), true);
      assert.strictEqual(await app.vm('notes-layout').contextRouter.load('../settings'), true);
      assert.strictEqual(app.page, 'settings');

      await au.stop(true);
    });

    it('AUR3410 says of a call with several instructions that the path with ../ needs a call of its own', async function () {
      const app = await openLibrary('notes/note');
      const { au, log } = app;

      assert.strictEqual(await app.vm('notes-layout').contextRouter.load(['settings', { path: 'note', viewport: 'side' }], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'notes [missing] [note]');
      assert.deepStrictEqual(log, [
        `AUR3410: 'settings' matches no route path in 'app-root/notes-layout', so the fallback is shown. It matches a route in the routes list of 'app-root'; from 'notes-layout' that route is '../settings'. In a call with several instructions, a '../' or '/' at the start of one of them sets the routing context for all of them, so navigate to '../settings' in a call of its own.`,
      ]);

      await au.stop(true);
    });
  });

  // A call is read in one routing context. That is the one that it was given for, unless the call is moved up
  // first: by a path that starts with '../', or by a first instruction that names a route of a parent. The path
  // that a message gives to a route of a parent is for the author of the call, so it is counted from the component
  // that the call was given for, with one '../' more for each level that the call was moved.
  describe('the path to a route of a parent is counted from the component that the call was given for', function () {
    class WarningLog implements ISink {
      public readonly lines: string[] = [];
      public handleEvent(event: ILogEvent): void {
        const message = String(event.message);
        if (event.severity === LogLevel.warn && !message.startsWith('AUR3176:')) this.lines.push(message.split('\n')[0]);
      }
    }

    type Asking = { readonly contextRouter: IContextRouter };

    /** Starts an application with the root component `root`, and opens it at `at`. */
    async function open(root: Class<object>, at: string) {
      const ctx = TestContext.create();
      const { container } = ctx;
      container.register(TestRouterConfiguration.for(LogLevel.warn, [WarningLog]), RouterConfiguration);
      const au = new Aurelia(container);
      const host = ctx.createElement('div');
      await au.app({ component: root, host }).start();
      const router = container.get(IRouter);
      assert.strictEqual(await router.load(at), true);
      const log = (container.getAll(ISink).find(x => x instanceof WarningLog) as WarningLog).lines;
      log.length = 0;
      return {
        au,
        host,
        router,
        log,
        /** The rendered page, as the user reads it. */
        get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
        /** The component of that name which is shown now. */
        vm: (name: string) => CustomElement.for<Asking>(host.querySelector(name)!).viewModel,
        /** Clicks the link, and waits for what comes of it: nobody has the promise of that navigation. */
        async click(selector: string): Promise<void> {
          host.querySelector<HTMLElement>(selector)!.click();
          do {
            await new Promise(res => setTimeout(res));
            await tasksSettled();
          } while (router.isNavigating);
        },
      };
    }

    type App = Awaited<ReturnType<typeof open>>;

    // A root with a page about, and a section for users that opens a user by a parameter. The team layout of the
    // section, two levels below the root, is where the calls are made:
    //
    //     app             about | users
    //       users-layout  list | team | :id        (a viewport without a name, and one named side)
    //         team-layout members
    //
    // `teamLinks` is markup with links for the team layout. With `listOnDemand`, the list is loaded on demand.
    function createPeople({ teamLinks = '', listOnDemand = false }: { teamLinks?: string; listOnDemand?: boolean } = {}) {
      @customElement({ name: 'about-page', template: 'about' })
      class About { }
      @customElement({ name: 'list-page', template: 'list' })
      class List { }
      @customElement({ name: 'user-page', template: 'user ${id}' })
      class User {
        public id: string = '';
        public loading(params: Params): void { this.id = params.id!; }
      }
      @customElement({ name: 'members-page', template: 'members' })
      class Members { }

      @route({ routes: [{ path: 'members', component: Members }] })
      @customElement({ name: 'team-layout', template: `team${teamLinks}[<au-viewport></au-viewport>]` })
      class Team {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }

      const imports = { list: 0 };
      @route({
        routes: [
          // the function is a stand-in for `() => import('./list-page')`
          { path: 'list', component: listOnDemand ? (() => { ++imports.list; return Promise.resolve({ default: List }); }) as unknown as RouteType : List },
          { path: 'team', component: Team },
          { path: ':id', component: User },
        ],
      })
      @customElement({ name: 'users-layout', template: 'users [<au-viewport></au-viewport>] [<au-viewport name="side" default.bind="null"></au-viewport>]' })
      class Users {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }

      @route({ routes: [{ path: 'about', component: About }, { path: 'users', component: Users }] })
      @customElement({ name: 'app', template: '<au-viewport></au-viewport>' })
      class App { }

      return { App, List, imports };
    }

    // A root with a settings page and a workspace. The workspace has no page of that name, and its board, two levels
    // below the root, is where the calls are made:
    //
    //     app-root            settings | workspace
    //       workspace-layout  items | board | missing      (a viewport without a name, and one named side)
    //         board-layout    list
    //
    // With `fallback`, the workspace shows its missing page for a path that matches none of its route paths.
    function createWorkspace(fallback: boolean = false) {
      @customElement({ name: 'settings-page', template: 'settings' })
      class Settings { }
      @customElement({ name: 'items-page', template: 'items' })
      class Items { }
      @customElement({ name: 'missing-page', template: 'missing' })
      class Missing { }
      @customElement({ name: 'list-page', template: 'list' })
      class List { }

      @route({ routes: [{ path: 'list', component: List }] })
      @customElement({ name: 'board-layout', template: 'board[<au-viewport></au-viewport>]' })
      class Board {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }

      @route({
        routes: [
          { path: 'items', component: Items },
          { path: 'board', component: Board },
          { path: 'missing', component: Missing },
        ],
        ...(fallback ? { fallback: 'missing' } : {}),
      })
      @customElement({ name: 'workspace-layout', template: 'workspace [<au-viewport></au-viewport>] [<au-viewport name="side" default.bind="null"></au-viewport>]' })
      class Workspace {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }

      @route({ routes: [{ path: 'settings', component: Settings }, { path: 'workspace', component: Workspace }] })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class App { }

      return App;
    }

    // The team layout calls with '../about'. The path is read in the users layout, one level up, where the parameter
    // route takes it.
    const fromTheTeam: [how: string, load: (app: App, instruction: NavigationInstruction) => boolean | Promise<boolean>][] = [
      ['IContextRouter.load', (app, instruction) => app.vm('team-layout').contextRouter.load(instruction)],
      ['IRouter.load with the component as context', (app, instruction) => app.router.load(instruction, { context: app.vm('team-layout') })],
    ];
    for (const [how, load] of fromTheTeam) {
      it(`AUR3409 for a path that was written with ../: the path to the other route is counted from the component that made the call, and opens that route - ${how}`, async function () {
        const app = await open(createPeople().App, 'users/team');
        const { au, router, log } = app;
        assert.strictEqual(app.page, 'users [team[]] []');

        assert.strictEqual(await load(app, '../about'), true);
        assert.strictEqual(app.page, 'users [user about] []');
        assert.deepStrictEqual(log, [
          `AUR3409: 'about' opens the route with the route path ':id' in 'app/users-layout': that route takes it as the value of its parameter. 'about' also matches a route in the routes list of 'app'; from 'team-layout' that route is '../../about'. To keep opening the route with the route path ':id' without this warning, write the path with the value in 'params' (load="path: ../:id; params.bind: { id: 'about' }" in a template, { path: '../:id', params: { id: 'about' } } in code).`,
        ]);

        // Written in the team layout, the path that the warning gives opens the route of the root. One '../' less
        // is the path that was written, which the parameter route takes.
        assert.strictEqual(await router.load('users/team'), true);
        assert.strictEqual(await load(app, '../../about'), true);
        assert.strictEqual(app.page, 'about');

        // The path with the value in params keeps the parameter route, and nothing is written for it.
        assert.strictEqual(await router.load('users/team'), true);
        assert.strictEqual(await load(app, { path: '../:id', params: { id: 'about' } }), true);
        assert.strictEqual(app.page, 'users [user about] []');
        assert.strictEqual(log.length, 1);

        await au.stop(true);
      });
    }

    it('AUR3409 for a link whose path was written with ../: the path to the other route is counted from the component that has the link, and opens that route', async function () {
      const app = await open(createPeople({ teamLinks: '<a id="written" load="../about"></a><a id="given" load="../../about"></a>' }).App, 'users/team');
      const { au, router, log } = app;

      await app.click('#written');
      assert.strictEqual(app.page, 'users [user about] []');
      assert.deepStrictEqual(log, [
        `AUR3409: 'about' opens the route with the route path ':id' in 'app/users-layout': that route takes it as the value of its parameter. 'about' also matches a route in the routes list of 'app'; from 'team-layout' that route is '../../about'. To keep opening the route with the route path ':id' without this warning, write the path with the value in 'params' (load="path: ../:id; params.bind: { id: 'about' }" in a template, { path: '../:id', params: { id: 'about' } } in code).`,
      ]);

      // The second link of the team layout has the path that the warning gives.
      assert.strictEqual(await router.load('users/team'), true);
      await app.click('#given');
      assert.strictEqual(app.page, 'about');
      assert.strictEqual(log.length, 1);

      await au.stop(true);
    });

    it('AUR3409 for a call that is read where it was given: one ../ for each level up to the route, from the component of that routing context', async function () {
      const app = await open(createPeople().App, 'users/team');
      const { au, router, log } = app;

      assert.strictEqual(await app.vm('users-layout').contextRouter.load('about'), true);
      assert.strictEqual(app.page, 'users [user about] []');
      assert.deepStrictEqual(log, [
        `AUR3409: 'about' opens the route with the route path ':id' in 'app/users-layout': that route takes it as the value of its parameter. 'about' also matches a route in the routes list of 'app'; from 'users-layout' that route is '../about'. To keep opening the route with the route path ':id' without this warning, write the path with the value in 'params' (load="path: :id; params.bind: { id: 'about' }" in a template, { path: ':id', params: { id: 'about' } } in code).`,
      ]);

      assert.strictEqual(await router.load('users/team'), true);
      assert.strictEqual(await app.vm('users-layout').contextRouter.load('../about'), true);
      assert.strictEqual(app.page, 'about');

      await au.stop(true);
    });

    const aboutAfterTheList = `AUR3409: 'about' opens the route with the route path ':id' in 'app/users-layout': that route takes it as the value of its parameter. 'about' also matches a route in the routes list of 'app'; from 'team-layout' that route is '../../about'. To open that route instead, navigate to '../../about' in a call of its own: in a call with several instructions, a '../' or '/' at the start of one of them sets the routing context for all of them. To keep opening the route with the route path ':id' without this warning, write the path with the value in 'params' (load="path: :id; params.bind: { id: 'about' }" in a template, { path: ':id', params: { id: 'about' } } in code).`;

    // After an instruction that names a route or a component, the path needs a call of its own for another reason:
    // a path cannot have a prefix there.
    const aboutAfterARouteOfTheParent = `AUR3409: 'about' opens the route with the route path ':id' in 'app/users-layout': that route takes it as the value of its parameter. 'about' also matches a route in the routes list of 'app'; from 'team-layout' that route is '../../about'. To open that route instead, navigate to '../../about' in a call of its own: after a route or a component in the same call, a path cannot start with '/' or '../'. To keep opening the route with the route path ':id' without this warning, write the path with the value in 'params' (load="path: :id; params.bind: { id: 'about' }" in a template, { path: ':id', params: { id: 'about' } } in code).`;

    it('AUR3409 for a later path of a call whose first path was written with ../: the same path, for a call of its own', async function () {
      const app = await open(createPeople().App, 'users/team');
      const { au, router, log } = app;

      // The ../ of the first path moves both instructions to the users layout.
      assert.strictEqual(await app.vm('team-layout').contextRouter.load(['../list', 'about'], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'users [list] [user about]');
      assert.deepStrictEqual(log, [aboutAfterTheList]);

      // In a call of its own, from the team layout, that path opens the route of the root.
      assert.strictEqual(await router.load('users/team'), true);
      assert.strictEqual(await app.vm('team-layout').contextRouter.load('../../about'), true);
      assert.strictEqual(app.page, 'about');

      // The path with the value in params takes the place of the string in the same call.
      assert.strictEqual(await router.load('users/team'), true);
      assert.strictEqual(await app.vm('team-layout').contextRouter.load(['../list', { path: ':id', params: { id: 'about' } }], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'users [list] [user about]');
      assert.strictEqual(log.length, 1);

      await au.stop(true);
    });

    it('AUR3409 for a path after a component whose route is found in a parent, and is loaded on demand: the path is counted from the component that made the call', async function () {
      const { App, List, imports } = createPeople({ listOnDemand: true });
      const app = await open(App, 'users/team');
      const { au, router, log } = app;
      assert.strictEqual(imports.list, 0);

      // No route that is known has the list. The call waits until the route of the users layout that has it is
      // loaded, and the routing context of that route is the one of both instructions.
      assert.strictEqual(await app.vm('team-layout').contextRouter.load([{ route: List }, 'about'], { historyStrategy: 'none' }), true);
      assert.strictEqual(imports.list, 1);
      assert.strictEqual(app.page, 'users [list] [user about]');
      assert.deepStrictEqual(log, [aboutAfterARouteOfTheParent]);

      assert.strictEqual(await router.load('users/team'), true);
      assert.strictEqual(await app.vm('team-layout').contextRouter.load('../../about'), true);
      assert.strictEqual(app.page, 'about');

      await au.stop(true);
    });

    // AUR3408, for a path that is written with a prefix after an instruction that names a route or a component.
    const prefixAfterARoute = (path: string) =>
      `AUR3408: The path '${path}' comes after a route or a component in the same call, so it cannot start with '/' or '../': the instructions of one call share one routing context, the one in which the first of them is found. Navigate to that path in a call of its own.`;

    it('AUR3409 for a path after a route id of the same call: the path with ../ needs a call of its own, because a path cannot have a prefix there', async function () {
      const app = await open(createPeople().App, 'users/team');
      const { au, log } = app;

      // The users layout has the list itself, so both instructions are read where the call was given.
      assert.strictEqual(await app.vm('users-layout').contextRouter.load([{ route: 'list' }, 'about'], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'users [list] [user about]');
      assert.deepStrictEqual(log, [
        `AUR3409: 'about' opens the route with the route path ':id' in 'app/users-layout': that route takes it as the value of its parameter. 'about' also matches a route in the routes list of 'app'; from 'users-layout' that route is '../about'. To open that route instead, navigate to '../about' in a call of its own: after a route or a component in the same call, a path cannot start with '/' or '../'. To keep opening the route with the route path ':id' without this warning, write the path with the value in 'params' (load="path: :id; params.bind: { id: 'about' }" in a template, { path: ':id', params: { id: 'about' } } in code).`,
      ]);

      // Written into the same call, that path is an error, for the reason that the warning gives.
      assert.strictEqual(
        firstLine(await rejection(() => app.vm('users-layout').contextRouter.load([{ route: 'list' }, '../about']))),
        prefixAfterARoute('../about'),
      );
      assert.strictEqual(app.page, 'users [list] [user about]');

      // In a call of its own, it opens the route of the root.
      assert.strictEqual(await app.vm('users-layout').contextRouter.load('../about'), true);
      assert.strictEqual(app.page, 'about');

      await au.stop(true);
    });

    it('AUR3409 for a path after a route id that is found in a parent: the same reason, and the path is counted from the component that made the call', async function () {
      const app = await open(createPeople().App, 'users/team');
      const { au, router, log } = app;

      // The team layout has no route with that route id. The lookup finds it in the users layout, one level up,
      // and both instructions are read there.
      assert.strictEqual(await app.vm('team-layout').contextRouter.load([{ route: 'list' }, 'about'], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'users [list] [user about]');
      assert.deepStrictEqual(log, [aboutAfterARouteOfTheParent]);

      assert.strictEqual(await router.load('users/team'), true);
      assert.strictEqual(
        firstLine(await rejection(() => app.vm('team-layout').contextRouter.load([{ route: 'list' }, '../../about']))),
        prefixAfterARoute('../../about'),
      );
      // In a call of its own, from the team layout, that path opens the route of the root.
      assert.strictEqual(await app.vm('team-layout').contextRouter.load('../../about'), true);
      assert.strictEqual(app.page, 'about');

      // The path with the value in params takes the place of the string in the same call.
      assert.strictEqual(await router.load('users/team'), true);
      assert.strictEqual(await app.vm('team-layout').contextRouter.load([{ route: 'list' }, { path: ':id', params: { id: 'about' } }], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'users [list] [user about]');
      assert.strictEqual(log.length, 1);

      await au.stop(true);
    });

    const settingsOfTheRoot = `AUR3401: Neither the route 'settings' matched any configured route at 'app-root/workspace-layout' nor a fallback is configured for the viewport 'default' - 'settings' matches a route in the routes list of 'app-root'; from 'board-layout' that route is '../../settings'.`;

    it('AUR3401 for a path that was written with ../ and matches no route path in the parent: the path to the route above is counted from the component that made the call, and opens that route', async function () {
      const app = await open(createWorkspace(), 'workspace/board');
      const { au } = app;
      assert.strictEqual(app.page, 'workspace [board[]] []');

      const message = await rejection(() => app.vm('board-layout').contextRouter.load('../settings'));

      assert.strictEqual(firstLine(message), settingsOfTheRoot);
      assert.strictEqual(app.page, 'workspace [board[]] []');

      assert.strictEqual(await app.vm('board-layout').contextRouter.load('../../settings'), true);
      assert.strictEqual(app.page, 'settings');

      await au.stop(true);
    });

    it('AUR3401 for a later path of a call whose first path was written with ../: the same path, for a call of its own', async function () {
      const app = await open(createWorkspace(), 'workspace/board');
      const { au } = app;

      const message = await rejection(() => app.vm('board-layout').contextRouter.load(['../items', 'settings']));

      assert.strictEqual(
        firstLine(message),
        `${settingsOfTheRoot} In a call with several instructions, a '../' or '/' at the start of one of them sets the routing context for all of them, so navigate to '../../settings' in a call of its own.`,
      );
      assert.strictEqual(app.page, 'workspace [board[]] []');

      assert.strictEqual(await app.vm('board-layout').contextRouter.load('../../settings'), true);
      assert.strictEqual(app.page, 'settings');

      await au.stop(true);
    });

    const settingsWhereTheFallbackIsShown = `AUR3410: 'settings' matches no route path in 'app-root/workspace-layout', so the fallback is shown. It matches a route in the routes list of 'app-root'; from 'board-layout' that route is '../../settings'.`;

    it('AUR3410 for a path that was written with ../ where the parent shows its fallback: the path to the route above is counted from the component that made the call, and opens that route', async function () {
      const app = await open(createWorkspace(true), 'workspace/board');
      const { au, router, log } = app;

      assert.strictEqual(await app.vm('board-layout').contextRouter.load('../settings'), true);
      assert.strictEqual(app.page, 'workspace [missing] []');
      assert.deepStrictEqual(log, [settingsWhereTheFallbackIsShown]);

      assert.strictEqual(await router.load('workspace/board'), true);
      assert.strictEqual(await app.vm('board-layout').contextRouter.load('../../settings'), true);
      assert.strictEqual(app.page, 'settings');

      await au.stop(true);
    });

    it('AUR3410 for a later path of a call whose first path was written with ../: the same path, for a call of its own', async function () {
      const app = await open(createWorkspace(true), 'workspace/board');
      const { au, log } = app;

      assert.strictEqual(await app.vm('board-layout').contextRouter.load(['../items', 'settings'], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'workspace [items] [missing]');
      assert.deepStrictEqual(log, [
        `${settingsWhereTheFallbackIsShown} In a call with several instructions, a '../' or '/' at the start of one of them sets the routing context for all of them, so navigate to '../../settings' in a call of its own.`,
      ]);

      await au.stop(true);
    });

    it('AUR3410 for a path after a route id of the same call: the path with ../ needs a call of its own, because a path cannot have a prefix there', async function () {
      const app = await open(createWorkspace(true), 'workspace/board');
      const { au, log } = app;

      // The workspace has the items itself, so both instructions are read where the call was given.
      assert.strictEqual(await app.vm('workspace-layout').contextRouter.load([{ route: 'items' }, 'settings'], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'workspace [items] [missing]');
      assert.deepStrictEqual(log, [
        `AUR3410: 'settings' matches no route path in 'app-root/workspace-layout', so the fallback is shown. It matches a route in the routes list of 'app-root'; from 'workspace-layout' that route is '../settings'. After a route or a component in the same call, a path cannot start with '/' or '../', so navigate to '../settings' in a call of its own.`,
      ]);

      // Written into the same call, that path is an error, for the reason that the warning gives.
      assert.strictEqual(
        firstLine(await rejection(() => app.vm('workspace-layout').contextRouter.load([{ route: 'items' }, '../settings']))),
        prefixAfterARoute('../settings'),
      );
      assert.strictEqual(app.page, 'workspace [items] [missing]');

      // In a call of its own, it opens the route of the root.
      assert.strictEqual(await app.vm('workspace-layout').contextRouter.load('../settings'), true);
      assert.strictEqual(app.page, 'settings');

      await au.stop(true);
    });

    it('AUR3410 for a path after a route id that is found in a parent: the same reason, and the path is counted from the component that made the call', async function () {
      const app = await open(createWorkspace(true), 'workspace/board');
      const { au, router, log } = app;

      // The board has no route with that route id. The lookup finds it in the workspace, one level up, and both
      // instructions are read there.
      assert.strictEqual(await app.vm('board-layout').contextRouter.load([{ route: 'items' }, 'settings'], { historyStrategy: 'none' }), true);
      assert.strictEqual(app.page, 'workspace [items] [missing]');
      assert.deepStrictEqual(log, [
        `${settingsWhereTheFallbackIsShown} After a route or a component in the same call, a path cannot start with '/' or '../', so navigate to '../../settings' in a call of its own.`,
      ]);

      assert.strictEqual(await router.load('workspace/board'), true);
      assert.strictEqual(
        firstLine(await rejection(() => app.vm('board-layout').contextRouter.load([{ route: 'items' }, '../../settings']))),
        prefixAfterARoute('../../settings'),
      );
      // In a call of its own, from the board, that path opens the route of the root.
      assert.strictEqual(await app.vm('board-layout').contextRouter.load('../../settings'), true);
      assert.strictEqual(app.page, 'settings');

      await au.stop(true);
    });

    // A routing context can be asked for instructions itself, without a router in between. The `context` option of
    // such a call says for which component the call is made, by the routing context of that component or by
    // anything else that names it, as for every other caller. What a message says of a path is counted from that
    // routing context, whichever of them the option is.
    describe('a routing context that is asked for its instructions directly', function () {
      /** What a developer reads in the console from the router: its warnings and its errors, each on a list of its own. */
      class ConsoleLog implements ISink {
        public readonly warnings: string[] = [];
        public readonly errors: string[] = [];
        public handleEvent(event: ILogEvent): void {
          const line = String(event.message).split('\n')[0];
          if (event.severity === LogLevel.warn) this.warnings.push(line);
          else if (event.severity > LogLevel.warn) this.errors.push(line);
        }
      }

      /** A component that asks its own routing context. */
      type Asker = { readonly router: IRouter; readonly contextRouter: IContextRouter; readonly context: IRouteContext };

      // A root with a start page and a workspace. The route of the notes has a route id that is no route path. The
      // items page of the workspace has one child route, and is where the calls are made:
      //
      //     app-root            start | workspace
      //       workspace-layout  items | settings | notes (route id notes-id)
      //         items-page      detail
      //
      // The items page has two links to the notes: one with a path, and one with the route id.
      // (A page without child routes resolves a path that starts with a name from the component that hosts it: that
      // is page-without-child-routes.spec.ts, which also asks the routing context of such a page directly.)
      function createNotebook() {
        @customElement({ name: 'start-page', template: 'start' })
        class Start { }
        @customElement({ name: 'settings-page', template: 'settings' })
        class Settings { }
        @customElement({ name: 'notes-page', template: 'notes' })
        class Notes { }
        @customElement({ name: 'detail-page', template: 'detail' })
        class Detail { }
        @route({ routes: [{ path: 'detail', component: Detail }] })
        @customElement({ name: 'items-page', template: 'items<a id="path" load="../notes"></a><a id="id" load="route: notes-id"></a><au-viewport></au-viewport>' })
        class Items {
          public readonly router: IRouter = resolve(IRouter);
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          public readonly context: IRouteContext = resolve(IRouteContext);
        }

        @route({ routes: [{ path: 'items', component: Items }, { path: 'settings', component: Settings }, { id: 'notes-id', path: 'notes', component: Notes }] })
        @customElement({ name: 'workspace-layout', template: 'workspace [<au-viewport></au-viewport>]' })
        class Workspace { }

        @route({ routes: [{ path: 'start', component: Start }, { path: 'workspace', component: Workspace }] })
        @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
        class App { }

        return App;
      }

      /** Starts the application, and opens it at the items page. */
      async function openItems() {
        const ctx = TestContext.create();
        const { container } = ctx;
        container.register(TestRouterConfiguration.for(LogLevel.warn, [ConsoleLog]), RouterConfiguration);
        const au = new Aurelia(container);
        const host = ctx.createElement('div');
        await au.app({ component: createNotebook(), host }).start();
        const router = container.get(IRouter);
        assert.strictEqual(await router.load('workspace/items'), true);
        const { warnings, errors } = container.getAll(ISink).find(x => x instanceof ConsoleLog) as ConsoleLog;
        warnings.length = 0;
        errors.length = 0;
        return {
          au,
          router,
          warnings,
          errors,
          /** The rendered page, as the user reads it. */
          get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
          /** The element of the items page that is shown now. */
          get element(): HTMLElement { return host.querySelector<HTMLElement>('items-page')!; },
          /** The view model of that items page. */
          get items(): Asker { return CustomElement.for<Asker>(this.element).viewModel; },
          /** An element that is in no component of the application. */
          strayElement: ctx.createElement('div'),
          /** Clicks the link, and waits for what comes of it: nobody has the promise of that navigation. */
          async click(selector: string): Promise<void> {
            host.querySelector<HTMLElement>(selector)!.click();
            do {
              await new Promise(res => setTimeout(res));
              await tasksSettled();
            } while (router.isNavigating);
          },
        };
      }

      type Notebook = Awaited<ReturnType<typeof openItems>>;

      // What the `context` option of a call for the items page can be.
      const options: [what: string, optionOf: (app: Notebook) => INavigationOptions['context']][] = [
        ['the routing context of the component', app => app.items.context],
        ['the view model of the component', app => app.items],
        ['the element of the component', app => app.element],
        ['the controller of the component', app => CustomElement.for(app.element)],
      ];

      for (const [what, optionOf] of options) {
        it(`a path that is the route id of a route of the parent gets the warning and the error that a call from the component gets - the context option is ${what}`, async function () {
          const app = await openItems();
          const { au, router, warnings } = app;

          const instructions = app.items.context.createViewportInstructions('notes-id', { context: optionOf(app) }, null);
          const message = await rejection(() => router.load(instructions));

          assert.strictEqual(
            firstLine(message),
            `${notFound('notes-id', itemsPath)}'notes-id' is the route id of a route in 'app-root/workspace-layout'. In its place, write '../notes' or { route: 'notes-id' }. The warning AUR3413, logged before this error, has the details.`,
          );
          assert.deepStrictEqual(warnings, [
            `AUR3413: The path 'notes-id' matches no route path in 'app-root/workspace-layout/items-page': it is the route id of a route in 'app-root/workspace-layout', and that route has the route path 'notes'. Write the path to that route (load="../notes" in a template, '../notes' in code). Or use the route id in 'route' (load="route: notes-id" in a template, { route: 'notes-id' } in code).`,
          ]);
          assert.strictEqual(app.page, 'workspace [items]');

          // Written in the items page, each of the two opens the notes: in code, and in the links of the page, which
          // are written as the warning spells them for a template.
          const spellings: (() => unknown)[] = [
            () => app.items.contextRouter.load('../notes'),
            () => app.items.contextRouter.load({ route: 'notes-id' }),
            () => app.click('#path'),
            () => app.click('#id'),
          ];
          for (const navigate of spellings) {
            assert.strictEqual(await router.load('workspace/items'), true);
            await navigate();
            assert.strictEqual(app.page, 'workspace [notes]');
          }

          await au.stop(true);
        });

        it(`a path that matches a route path of the parent gets the path with ../ that a call from the component gets - the context option is ${what}`, async function () {
          const app = await openItems();
          const { au, warnings } = app;

          const instructions = app.items.context.createViewportInstructions('settings', { context: optionOf(app) }, null);
          const message = await rejection(() => app.router.load(instructions));

          assert.strictEqual(firstLine(message), `${notFound('settings', itemsPath)}${routeOfAncestor('settings', 'workspace-layout', 'items-page', '../settings')}`);
          assert.deepStrictEqual(warnings, []);
          assert.strictEqual(app.page, 'workspace [items]');

          // Written in the items page, that path opens the settings.
          assert.strictEqual(await app.items.contextRouter.load('../settings'), true);
          assert.strictEqual(app.page, 'workspace [settings]');

          await au.stop(true);
        });
      }

      it('an option that names no routing context: a call whose path starts at the application root succeeds with it, and nothing is logged', async function () {
        const app = await openItems();
        const { au, router, warnings, errors } = app;

        // A path that starts with '/' selects the application root, whatever the option is.
        for (const option of [{}, app.strayElement]) {
          const instructions = app.items.context.createViewportInstructions('/start', { context: option as INavigationOptions['context'] }, null);

          assert.strictEqual(await router.load(instructions), true);
          assert.strictEqual(app.page, 'start');
          assert.deepStrictEqual({ warnings, errors }, { warnings: [], errors: [] });

          assert.strictEqual(await router.load('workspace/items'), true);
        }

        await au.stop(true);
      });
    });
  });
});
