import { Class, ILogEvent, ISink, LogLevel, resolve } from '@aurelia/kernel';
import { IContextRouter, IRouter, Params, route, RouterConfiguration, RouteType } from '@aurelia/router';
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
  const firstLine = (message: string) => message.split('\n')[0];

  const itemsPath = 'app-root/workspace-layout/items-page';

  // A root with a few pages and a section, and a section with pages of its own.
  // The items page has no child routes. Everything that it can link to is a route of one of its ancestors.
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

    @customElement({
      name: 'items-page',
      template: `items${['load', 'href'].map(attr => ['settings', '../settings'].map(path => `<a data-link="${attr}:${path}" ${attr}="${path}"></a>`).join('')).join('')}`,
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

  async function start(appRoot: Class<object>, useEagerLoading: boolean = false) {
    const ctx = TestContext.create();
    const { container } = ctx;
    container.register(
      TestRouterConfiguration.for(LogLevel.error, [ErrorLog]),
      RouterConfiguration.customize({ useEagerLoading }),
    );
    const au = new Aurelia(container);
    const host = ctx.createElement('div');
    await au.app({ component: appRoot, host }).start();
    return {
      au,
      host,
      router: container.get(IRouter),
      location: container.get(ILocation) as unknown as MockBrowserHistoryLocation,
      log: container.getAll(ISink).find(x => x instanceof ErrorLog) as ErrorLog,
    };
  }

  async function startAtItems() {
    const { App, Items, imports } = createApp();
    const app = await start(App);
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
      @customElement({ name: 'items-page', template: 'items' })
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

      assert.strictEqual(
        firstLine(message),
        notFound('reports', 'app-root/workspace-layout') + routeOfAncestor('reports', 'app-root', 'workspace-layout', '../reports'),
      );
      assert.html.textContent(host, 'workspace items');

      // the spelling counts from the workspace, so the page needs the ../ that it already had on top of it
      assert.strictEqual(await items.contextRouter.load(`../${spellingIn(message)!}`), true);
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

    it('AUR3401 asks about the routes list of the page when the router loads eagerly', async function () {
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

      // With eager loading all components share one route table. A path that is looked up in it is remembered for
      // later navigations, so the routes of the ancestors are not searched for the sake of a message.
      const { au, host, router } = await start(App, true);
      assert.strictEqual(await router.load('workspace/items'), true);
      const items = CustomElement.for<Items>(host.querySelector('items-page')!).viewModel;

      const message = await rejection(() => items.contextRouter.load('reports'));

      assert.strictEqual(firstLine(message), notFound('reports', itemsPath) + addToRoutesList('reports', 'items-page'));
      assert.html.textContent(host, 'workspace items');

      await au.stop(true);
    });

    it('AUR3401 asks about the routes list of the page that a longer path leads into', async function () {
      const { au, host, location, router } = await startAtItems();

      // written against the root: 'settings' is addressed as a child of the items page, and '../' is not the answer
      const message = await rejection(() => router.load('workspace/items/settings'));

      assert.strictEqual(firstLine(message), notFound('settings', itemsPath) + addToRoutesList('settings', 'items-page'));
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
});
