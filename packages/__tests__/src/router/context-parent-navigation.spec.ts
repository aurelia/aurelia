import { Registration, resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { IChildRouteConfig, IContextRouter, ICurrentRoute, IRouteContext, IRouter, route } from '@aurelia/router';
import { AppTask, CustomElement, customElement, IHistory, IWindow } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation } from '@aurelia/testing';
import { start } from './_shared/create-fixture.js';

describe('router/context-parent-navigation.spec.ts', function () {
  // A page asks for the parent of its route context with `..`, `../` or `./..`, optionally followed by a query or a fragment.
  // The prefix selects a route context, not a URL segment: the page and its parent can each span several segments.
  for (const useHash of [false, true]) {
    describe(useHash ? 'hash URLs' : 'history URLs', function () {
      const origin = 'https://example.test/';
      /** The address of an application route, as it is written to the history and rendered in links. */
      const address = (appRoute: string) => `${origin}${useHash ? '#/' : ''}${appRoute}`;
      // A fixed document base makes addresses and rendered links identical in Node and in the browser.
      const windowRegistration = Registration.instance(IWindow, {
        document: { baseURI: origin },
        addEventListener() { /* Navigation is driven through the router API and through links. */ },
        removeEventListener() { /* No listener was added. */ },
      });

      type FixtureOptions = {
        /** The route path of every route context below the application root. The last one is the page. */
        from?: readonly string[];
        /** Markup rendered in the page, such as a link. */
        link?: string;
        /** What the parent of the page shows when no child is requested: an empty-path route or a viewport default. */
        parentDefault?: 'route' | 'viewport';
        /** Lets the page show an empty-path child route of its own. */
        pageDefault?: boolean;
        /** Starts the application at this address, the way a new tab does, instead of opening the page afterwards. */
        startAt?: string;
      };

      /**
       * Starts an application with one routed component per entry of `from` and opens the page.
       * Every route context, the page included, also has a `reports` route,
       * so that the address and the rendered text show which context an instruction selected.
       */
      async function createFixture({ from = ['workspace', 'items'], link = '', parentDefault, pageDefault = false, startAt }: FixtureOptions = {}) {
        const calls: string[] = [];
        let allowed = true;

        function view(name: string, template: string = name, routes: IChildRouteConfig[] = []) {
          @route({ routes })
          @customElement({ name: `${name.replace('/', '-')}-view`, template })
          class View {
            public canUnload(): boolean { calls.push(`${name}.canUnload`); return true; }
            public unloading(): void { calls.push(`${name}.unloading`); }
            public detaching(): void { calls.push(`${name}.detaching`); }
          }
          return View;
        }
        const Reports = view('reports');
        const Overview = view('overview');

        @route({ routes: [{ path: 'reports', component: Reports }, ...(pageDefault ? [{ path: '', component: view('list') }] : [])] })
        @customElement({ name: 'items-view', template: `items${link} <au-viewport></au-viewport>` })
        class Items {
          public readonly contextRouter = resolve(IContextRouter);
          public readonly router = resolve(IRouter);
          public readonly routeContext = resolve(IRouteContext);
          public canUnload(): boolean { calls.push('items.canUnload'); return allowed; }
          public unloading(): void { calls.push('items.unloading'); }
          public detaching(): void { calls.push('items.detaching'); }
        }

        // Build the route contexts bottom-up, starting with the routes and the viewport of the parent of the page.
        let routes: IChildRouteConfig[] = [{ path: from[from.length - 1], component: Items }, { path: 'reports', component: Reports }];
        let viewport = '<au-viewport></au-viewport>';
        if (parentDefault === 'route') {
          routes.push({ path: '', component: Overview });
        } else if (parentDefault === 'viewport') {
          routes.push({ path: 'overview', component: Overview });
          viewport = '<au-viewport default="overview"></au-viewport>';
        }
        for (let i = from.length - 2; i >= 0; --i) {
          routes = [{ path: from[i], component: view(from[i], `${from[i]} ${viewport}`, routes) }, { path: 'reports', component: Reports }];
          viewport = '<au-viewport></au-viewport>';
        }

        const { au, host, container } = await start({
          appRoot: view('root', `root ${viewport}`, routes),
          useHash,
          registrations: [
            windowRegistration,
            // The router reads the address of its first navigation when the application starts.
            ...(startAt === void 0 ? [] : [AppTask.creating(IHistory, history => history.replaceState({}, '', startAt))]),
          ],
        });
        const router = container.get(IRouter);
        // The current route is tracked from here on: it does not reflect the first navigation of an application that starts at an address.
        const current = container.get(ICurrentRoute);
        const history = container.get<MockBrowserHistoryLocation>(IHistory);
        if (startAt === void 0) await router.load(from.join('/'));
        calls.length = 0;

        return {
          au, host, router, current, history,
          get page() { return CustomElement.for<Items>(host.querySelector('items-view')!).viewModel; },
          /** Returns and forgets the unload hooks that ran so far. */
          hooks: () => calls.splice(0),
          /** Sets what the canUnload hook of the page answers. */
          allowUnload(value: boolean) { allowed = value; },
        };
      }

      const apis = ['IContextRouter.load', 'IRouter.load with a context', 'load attribute', 'href attribute'] as const;

      /** Opens the page and follows the instruction from there, the way the given API does it. */
      async function follow(api: typeof apis[number], instruction: string, options: FixtureOptions) {
        const attr = api.endsWith('attribute') ? api.split(' ')[0] : null;
        const fixture = await createFixture({ ...options, link: attr === null ? '' : `<a ${attr}="${instruction}"></a>` });
        const page = fixture.page;
        switch (api) {
          case 'IContextRouter.load':
            assert.strictEqual(await page.contextRouter.load(instruction), true);
            break;
          case 'IRouter.load with a context':
            assert.strictEqual(await page.router.load(instruction, { context: page.routeContext }), true);
            break;
          default:
            fixture.host.querySelector('a')!.click();
            await tasksSettled();
        }
        return fixture;
      }

      /**
       * Asserts that `call` fails because its object names a route by the text `id`, which no route has as its route
       * id. A prefix that selects a context is part of a path, so the text is looked up as a route id, and the error
       * says how the same text is written as a path, with the values of the object where it has `params`.
       */
      async function assertNoRouteNamed(call: () => unknown, id: string, params: string | null = null): Promise<Error> {
        let error: Error | null = null;
        try {
          await call();
        } catch (e) {
          error = e as Error;
        }
        const message = String(error?.message);
        assert.strictEqual(message.startsWith(`AUR3405: No route has the route id '${id}'.`), true, message);
        const usePath = params === null
          ? `Use a path (load="${id}" in a template, '${id}' in code).`
          : `Use a path with its 'params' (load="path: ${id}; params.bind: ${params}" in a template, { path: '${id}', params: ${params} } in code).`;
        assert.strictEqual(message.includes(`'${id}' looks like a path, and 'route' takes a route id or a component. ${usePath}`), true, message);
        assert.strictEqual(message.includes('A path names its parameters as segments'), false, message);
        return error!;
      }

      const unloadPage = ['items.canUnload', 'items.unloading', 'items.detaching'];
      const unloadPageAnd = (parent: string) => [
        'items.canUnload', `${parent}.canUnload`, 'items.unloading', `${parent}.unloading`, 'items.detaching', `${parent}.detaching`,
      ];
      // In hash mode a `#` after a bare parent prefix is read as before; the group 'unchanged: a # after a parent prefix in hash mode'
      // at the end shows it.
      const toParent = ['..', '../', './..', '..?q=2', '../?q=2', ...(useHash ? [] : ['..#section', '..?q=2#section'])];

      for (const { from, instructions, shows, appRoute, hooks: expectedHooks } of [
        // One route context up, however many URL segments the page or its parent has.
        { from: ['workspace', 'items'], instructions: toParent, shows: 'root workspace', appRoute: 'workspace', hooks: unloadPage },
        { from: ['workspace/panel', 'items'], instructions: toParent, shows: 'root workspace/panel', appRoute: 'workspace/panel', hooks: unloadPage },
        { from: ['items/detail'], instructions: ['..', '../'], shows: 'root', appRoute: '', hooks: unloadPage },
        // Two route contexts up.
        { from: ['workspace', 'panel', 'items'], instructions: ['../..', '../../'], shows: 'root workspace', appRoute: 'workspace', hooks: unloadPageAnd('panel') },
        { from: ['workspace/panel', 'items'], instructions: ['../..', '../../'], shows: 'root', appRoute: '', hooks: unloadPageAnd('workspace/panel') },
        // More prefixes than route contexts stop at the application root.
        { from: ['workspace', 'items'], instructions: ['../../..', '../../../'], shows: 'root', appRoute: '', hooks: unloadPageAnd('workspace') },
        // A route of the selected context can follow the prefixes. A `./` in front of them changes nothing.
        {
          from: ['workspace', 'items'],
          instructions: ['../reports', './../reports', `../reports?q=2${useHash ? '' : '#section'}`],
          shows: 'root workspace reports', appRoute: 'workspace/reports', hooks: unloadPage,
        },
        {
          from: ['workspace', 'items'],
          instructions: ['../../reports', './../../reports', '../../../reports'],
          shows: 'root reports', appRoute: 'reports', hooks: unloadPageAnd('workspace'),
        },
      ]) {
        for (const instruction of instructions) {
          const suffix = instruction.replace(/^[^?#]*/, '');

          for (const api of apis) {
            it(`shows "${shows}" after ${instruction} from ${from.join(' > ')} - ${api}`, async function () {
              const { au, host, current, history, hooks } = await follow(api, instruction, { from });

              assert.html.textContent(host, shows);
              assert.deepStrictEqual(hooks(), expectedHooks);
              assert.strictEqual(current.path, appRoute);
              assert.strictEqual(history.path, address(`${appRoute}${suffix}`));

              await au.stop(true);
            });
          }

          for (const attr of ['load', 'href']) {
            it(`opens "${shows}" at the address that ${attr}="${instruction}" renders in ${from.join(' > ')}`, async function () {
              const rendered = await createFixture({ from, link: `<a ${attr}="${instruction}"></a>` });
              // What a new tab requests. A browser resolves `..` per URL segment in the path of an address and not at all in its fragment,
              // while the instruction means route contexts: the rendered address must not leave that difference to the browser.
              const target = rendered.host.querySelector('a')!.href;
              await rendered.au.stop(true);

              const { au, host, history } = await createFixture({ from, startAt: target });
              assert.html.textContent(host, shows);
              assert.strictEqual(history.path, address(`${appRoute}${suffix}`));

              await au.stop(true);
            });
          }
        }
      }

      // The rendered address is also what "copy link address" and a crawler read, so it is asserted as text: it names the
      // selected context, and no `..` is left in it for a browser to resolve. A link to the parent itself has the
      // address of the parent, which has no slash behind its route.
      for (const { instruction, appRoute } of [
        { instruction: '../', appRoute: 'workspace' },
        { instruction: './../reports', appRoute: 'workspace/reports' },
      ]) {
        for (const attr of ['load', 'href']) {
          it(`renders ${address(appRoute)} for ${attr}="${instruction}" in workspace > items`, async function () {
            const { au, host } = await createFixture({ link: `<a ${attr}="${instruction}"></a>` });

            assert.strictEqual(host.querySelector('a')!.getAttribute('href'), address(appRoute));

            await au.stop(true);
          });
        }
      }

      for (const instruction of [
        Object.freeze({ component: '..', recognizedRoute: null }),
        Object.freeze({ component: './..', recognizedRoute: null }),
        Object.freeze({ component: '../', recognizedRoute: null }),
        Object.freeze(['..']),
        Object.freeze(['../']),
      ]) {
        const snapshot = JSON.stringify(instruction);
        if (Array.isArray(instruction)) {
          it(`shows "root workspace" after ${snapshot} and leaves the frozen instruction unchanged`, async function () {
            const { au, host, current, history, page, hooks } = await createFixture();

            assert.strictEqual(await page.contextRouter.load(instruction), true);
            assert.html.textContent(host, 'root workspace');
            assert.deepStrictEqual(hooks(), unloadPage);
            assert.strictEqual(current.path, 'workspace');
            assert.strictEqual(history.path, address('workspace'));
            assert.strictEqual(JSON.stringify(instruction), snapshot);

            await au.stop(true);
          });
        } else {
          // An object names a route. What it has under `component` is an id, and a parent prefix is no id of any route:
          // the call fails before a navigation starts, and the page stays.
          it(`keeps the page after ${snapshot}, which names no route, and leaves the frozen instruction unchanged`, async function () {
            const { au, host, current, history, page, hooks } = await createFixture();

            await assertNoRouteNamed(() => page.contextRouter.load(instruction), (instruction as { component: string }).component);
            assert.html.textContent(host, 'root workspace items');
            assert.deepStrictEqual(hooks(), []);
            assert.strictEqual(current.path, 'workspace/items');
            assert.strictEqual(history.path, address('workspace/items'));
            assert.strictEqual(JSON.stringify(instruction), snapshot);

            await au.stop(true);
          });
        }
      }

      it('keeps a query and a fragment that are passed as navigation options', async function () {
        const { au, host, history, page, hooks } = await createFixture();

        assert.strictEqual(await page.contextRouter.load('..', { queryParams: { q: '2' }, fragment: 'section' }), true);
        assert.html.textContent(host, 'root workspace');
        assert.deepStrictEqual(hooks(), unloadPage);
        assert.strictEqual(history.path, address('workspace?q=2#section'));

        await au.stop(true);
      });

      it('stays in the application root for .. without a context', async function () {
        const { au, host, router, current, history, hooks } = await createFixture();

        assert.strictEqual(await router.load('..'), true);
        assert.html.textContent(host, 'root');
        assert.deepStrictEqual(hooks(), unloadPageAnd('workspace'));
        assert.strictEqual(current.path, '');
        assert.strictEqual(history.path, address(''));

        await au.stop(true);
      });

      // Only '..' followed by '/', '?', '#' or the end is a parent prefix. '..reports' would open the parent's reports page if it were read as one.
      for (const instruction of ['..reports', '...']) {
        it(`looks up ${instruction} in the page and not in its parent`, async function () {
          const { au, host, current, page, hooks } = await createFixture();

          let error: unknown = null;
          try {
            await page.contextRouter.load(instruction);
          } catch (e) {
            error = e;
          }
          assert.strictEqual(String((error as Error | null)?.message).includes('AUR3401'), true, String(error));
          assert.html.textContent(host, 'root workspace items');
          assert.deepStrictEqual(hooks(), []);
          assert.strictEqual(current.path, 'workspace/items');

          await au.stop(true);
        });
      }

      // The parent is a routed component, or the application root: a first-level page that links back to the page at the empty path.
      for (const from of [['workspace', 'items'], ['items']]) {
        const parentRoute = from.slice(0, -1);
        for (const [parentDefault, defaultRoute] of [['route', ''], ['viewport', 'overview']] as const) {
          const appRoute = [...parentRoute, defaultRoute].filter(path => path !== '').join('/');
          for (const instruction of ['..', '../', './..']) {
            it(`shows the default child of the ${from.length === 1 ? 'application root' : 'parent'} (${parentDefault}) after ${instruction}`, async function () {
              const { au, host, current, history, page, hooks } = await createFixture({ from, parentDefault });

              assert.strictEqual(await page.contextRouter.load(instruction), true);
              assert.html.textContent(host, ['root', ...parentRoute, 'overview'].join(' '));
              assert.deepStrictEqual(hooks(), unloadPage);
              assert.strictEqual(current.path, appRoute);
              assert.strictEqual(history.path, address(appRoute));

              await au.stop(true);
            });
          }
        }
      }

      for (const parentDefault of [void 0, 'route'] as const) {
        for (const instruction of ['..', '../', './..', Object.freeze({ component: '../', recognizedRoute: null })]) {
          if (typeof instruction !== 'string') {
            // The object names a route, and no route has the id '../': the call fails before any hook is asked, whatever
            // the hook would answer.
            it(`keeps the page without asking its canUnload hook for ${JSON.stringify(instruction)}, which names no route${parentDefault === void 0 ? '' : ', also when the parent has a default child'}`, async function () {
              const { au, host, current, history, page, hooks, allowUnload } = await createFixture({ parentDefault });

              allowUnload(false);
              await assertNoRouteNamed(() => page.contextRouter.load(instruction), '../');
              assert.html.textContent(host, 'root workspace items');
              assert.deepStrictEqual(hooks(), []);
              assert.strictEqual(current.path, 'workspace/items');
              assert.strictEqual(history.path, address('workspace/items'));

              allowUnload(true);
              await assertNoRouteNamed(() => page.contextRouter.load(instruction), '../');
              assert.html.textContent(host, 'root workspace items');
              assert.deepStrictEqual(hooks(), []);
              assert.strictEqual(history.path, address('workspace/items'));

              await au.stop(true);
            });
            continue;
          }
          it(`keeps the page when its canUnload hook refuses ${JSON.stringify(instruction)}${parentDefault === void 0 ? '' : ' and the parent has a default child'}`, async function () {
            const { au, host, current, history, page, hooks, allowUnload } = await createFixture({ parentDefault });

            allowUnload(false);
            assert.strictEqual(await page.contextRouter.load(instruction), false);
            assert.html.textContent(host, 'root workspace items');
            assert.deepStrictEqual(hooks(), ['items.canUnload']);
            assert.strictEqual(current.path, 'workspace/items');
            assert.strictEqual(history.path, address('workspace/items'));

            allowUnload(true);
            assert.strictEqual(await page.contextRouter.load(instruction), true);
            assert.html.textContent(host, parentDefault === void 0 ? 'root workspace' : 'root workspace overview');
            assert.deepStrictEqual(hooks(), unloadPage);
            assert.strictEqual(history.path, address('workspace'));

            await au.stop(true);
          });
        }
      }

      for (const instruction of ['..', '../']) {
        it(`unloads the page together with its own default child for ${instruction}`, async function () {
          const { au, host, current, history, page, hooks } = await createFixture({ pageDefault: true });
          assert.html.textContent(host, 'root workspace items list');

          assert.strictEqual(await page.contextRouter.load(instruction), true);
          assert.html.textContent(host, 'root workspace');
          assert.deepStrictEqual(hooks(), ['list.canUnload', 'items.canUnload', 'list.unloading', 'items.unloading', 'list.detaching', 'items.detaching']);
          assert.strictEqual(current.path, 'workspace');
          assert.strictEqual(history.path, address('workspace'));

          await au.stop(true);
        });
      }

      it('shows the page once when it is opened again after ..', async function () {
        const { au, host, router, page } = await createFixture();

        assert.strictEqual(await page.contextRouter.load('..'), true);
        assert.strictEqual(await router.load('workspace/items'), true);
        assert.html.textContent(host, 'root workspace items');
        assert.strictEqual(host.querySelectorAll('items-view').length, 1);

        await au.stop(true);
      });

      // A generated path is text that the application loads later.
      for (const instruction of ['../', { component: '../', recognizedRoute: null }]) {
        if (typeof instruction !== 'string') {
          // An object names a route, also for a path generator, and no route has the id '../': no path is generated.
          it(`generates no rooted path for ${JSON.stringify(instruction)}, which names no route, and the page stays`, async function () {
            const { au, host, page, hooks } = await createFixture();

            await assertNoRouteNamed(() => page.routeContext.generateRootedPath(instruction), '../');
            assert.html.textContent(host, 'root workspace items');
            assert.deepStrictEqual(hooks(), []);

            await au.stop(true);
          });

          it(`generates no relative path for ${JSON.stringify(instruction)}, which names no route, and the page stays`, async function () {
            const { au, host, page, hooks } = await createFixture();
            const { router, routeContext } = page;

            await assertNoRouteNamed(() => routeContext.generateRelativePath(instruction), '../');
            await assertNoRouteNamed(() => router.generatePath(instruction, routeContext), '../');
            assert.html.textContent(host, 'root workspace items');
            assert.deepStrictEqual(hooks(), []);

            await au.stop(true);
          });
          continue;
        }
        it(`loads the parent from the rooted path that is generated for ${JSON.stringify(instruction)}`, async function () {
          const { au, host, router, page, hooks } = await createFixture();

          assert.strictEqual(await router.load(await page.routeContext.generateRootedPath(instruction)), true);
          assert.html.textContent(host, 'root workspace');
          assert.deepStrictEqual(hooks(), unloadPage);

          await au.stop(true);
        });

        it(`loads the parent from the relative path that is generated for ${JSON.stringify(instruction)}`, async function () {
          const { au, host, page, hooks } = await createFixture();
          const { router, routeContext } = page;

          // Path generation consumes the prefixes while it selects the context, as it does for `../reports`:
          // the relative path starts at the selected context, here the parent.
          const path = await routeContext.generateRelativePath(instruction);
          assert.strictEqual(await router.generatePath(instruction, routeContext), path);
          assert.strictEqual(await router.load(path, { context: routeContext.parent }), true);
          assert.html.textContent(host, 'root workspace');
          assert.deepStrictEqual(hooks(), unloadPage);

          await au.stop(true);
        });
      }

      // A path generator reads a string as a call reads it: its prefixes select the context, and the generated path is
      // written from that context, relative to it or from the root. It is written as it is for the same prefixes with
      // a slash behind them ('../', '../../'): a rooted path to the parent itself is the path of the route of the
      // parent, as the address has it and as the href of a link to '../' does, and a path that is relative to the
      // root is written like a rooted one.
      // `isRouteId` says that what follows the prefixes is the route id of a route where the prefixes lead.
      for (const { instruction, relative, rooted, selectsRoot, isRouteId } of [
        { instruction: '..', relative: '', rooted: 'workspace', selectsRoot: false, isRouteId: false },
        { instruction: './..', relative: '', rooted: 'workspace', selectsRoot: false, isRouteId: false },
        { instruction: './../reports', relative: 'reports', rooted: 'workspace/reports', selectsRoot: false, isRouteId: true },
        { instruction: '../..', relative: '', rooted: '', selectsRoot: true, isRouteId: false },
      ]) {
        for (const form of [instruction, { component: instruction, recognizedRoute: null }]) {
          // An object names a route. A route id with prefixes before it is still read, in a form that is deprecated:
          // the prefixes say where the lookup of the route id starts. Here every component has a route `reports`,
          // and the one that is found is the route of the parent, so the paths are those of the string.
          if (typeof form === 'string' || isRouteId) {
            it(`path generation reads ${JSON.stringify(form)} as a call reads it`, async function () {
              const { au, router, page } = await createFixture();
              const fromRoot = (path: string) => `${useHash ? '/#/' : ''}${path}`;
              const relativePath = selectsRoot ? fromRoot(relative) : relative;

              assert.strictEqual(await page.routeContext.generateRelativePath(form), relativePath);
              assert.strictEqual(await router.generatePath(form, page.routeContext), relativePath);
              assert.strictEqual(await page.contextRouter.generatePath(form), relativePath);
              assert.strictEqual(await page.routeContext.generateRootedPath(form), fromRoot(rooted));

              await au.stop(true);
            });
          } else {
            // Prefixes with no route id after them are the id of no route.
            it(`path generation fails for ${JSON.stringify(form)}, which names no route`, async function () {
              const { au, router, page } = await createFixture();

              await assertNoRouteNamed(() => page.routeContext.generateRelativePath(form), instruction);
              await assertNoRouteNamed(() => router.generatePath(form, page.routeContext), instruction);
              await assertNoRouteNamed(() => page.contextRouter.generatePath(form), instruction);
              await assertNoRouteNamed(() => page.routeContext.generateRootedPath(form), instruction);

              await au.stop(true);
            });
          }
        }
      }

      // root:      [ workspace ]         [ other: summary ]
      // workspace: [ items or reports ]  [ side: panel ]
      async function createSiblingFixture() {
        const unloaded: string[] = [];

        @customElement({ name: 'items-view', template: 'items' })
        class Items {
          public readonly contextRouter = resolve(IContextRouter);
          public unloading(): void { unloaded.push('items'); }
        }

        @customElement({ name: 'reports-view', template: 'reports' })
        class Reports { }

        @customElement({ name: 'panel-view', template: 'panel' })
        class Panel {
          public unloading(): void { unloaded.push('panel'); }
        }

        @customElement({ name: 'summary-view', template: 'summary' })
        class Summary {
          public unloading(): void { unloaded.push('summary'); }
        }

        @route({ routes: [
          { path: 'items', component: Items },
          { path: 'reports', component: Reports },
          { path: 'panel', component: Panel, viewport: 'side' },
        ] })
        @customElement({ name: 'workspace-view', template: 'workspace <au-viewport></au-viewport><au-viewport name="side"></au-viewport>' })
        class Workspace { }

        @route({ routes: [
          { path: 'workspace', component: Workspace },
          { path: 'summary', component: Summary, viewport: 'other' },
        ] })
        @customElement({ name: 'root-view', template: 'root <au-viewport></au-viewport><au-viewport name="other"></au-viewport>' })
        class App { }

        const { au, host, container } = await start({ appRoot: App, useHash, registrations: [windowRegistration] });
        const current = container.get(ICurrentRoute);
        const history = container.get<MockBrowserHistoryLocation>(IHistory);
        await container.get(IRouter).load([
          { component: 'workspace', children: ['items', { component: 'panel', viewport: 'side' }] },
          { component: 'summary', viewport: 'other' },
        ]);
        assert.html.textContent(host, 'root workspace itemspanelsummary');

        return { au, host, current, history, unloaded, page: CustomElement.for<Items>(host.querySelector('items-view')!).viewModel };
      }

      for (const instruction of ['..', '../', Object.freeze({ component: '../', recognizedRoute: null })]) {
        if (typeof instruction !== 'string') {
          // An object names a route, and no route has the id '../': no viewport is cleared.
          it(`clears no viewport for ${JSON.stringify(instruction)}, which names no route`, async function () {
            const { au, host, current, history, unloaded, page } = await createSiblingFixture();
            const workspace = host.querySelector('workspace-view');
            const summary = host.querySelector('summary-view');
            const pathBefore = current.path;
            const addressBefore = history.path;

            await assertNoRouteNamed(() => page.contextRouter.load(instruction), '../');
            assert.html.textContent(host, 'root workspace itemspanelsummary');
            assert.deepStrictEqual(unloaded, []);
            assert.strictEqual(host.querySelector('workspace-view'), workspace);
            assert.strictEqual(host.querySelector('summary-view'), summary);
            assert.strictEqual(current.path, pathBefore);
            assert.strictEqual(history.path, addressBefore);

            await au.stop(true);
          });
          continue;
        }
        it(`clears the named viewports of the parent but not those of its sibling for ${JSON.stringify(instruction)}`, async function () {
          const { au, host, current, history, unloaded, page } = await createSiblingFixture();
          const workspace = host.querySelector('workspace-view');
          const summary = host.querySelector('summary-view');

          assert.strictEqual(await page.contextRouter.load(instruction), true);
          assert.html.textContent(host, 'root workspace summary');
          assert.deepStrictEqual(unloaded.sort(), ['items', 'panel']);
          assert.strictEqual(host.querySelector('workspace-view'), workspace);
          assert.strictEqual(host.querySelector('summary-view'), summary);
          assert.strictEqual(current.path, 'workspace');
          assert.strictEqual(history.path, address('workspace'));

          await au.stop(true);
        });
      }

      it('resolves every entry of an instruction array in the context that its first prefix run selects', async function () {
        const { au, host, unloaded, page } = await createSiblingFixture();
        const instructions = Object.freeze(['../reports', '../../panel']);

        // Resolved on its own, the second entry would look for `panel` in the application root, which has no such route.
        assert.strictEqual(await page.contextRouter.load(instructions), true);
        assert.html.textContent(host, 'root workspace reportspanelsummary');
        assert.deepStrictEqual(unloaded, ['items']);
        assert.deepStrictEqual(instructions, ['../reports', '../../panel']);

        await au.stop(true);
      });

      for (const first of ['..', '../']) {
        it(`resolves the entries of an instruction array that starts with ${first} in the parent`, async function () {
          const { au, host, unloaded, page } = await createSiblingFixture();

          assert.strictEqual(await page.contextRouter.load([first, 'panel']), true);
          assert.html.textContent(host, 'root workspace panelsummary');
          assert.deepStrictEqual(unloaded, ['items']);

          await au.stop(true);
        });
      }

      // Params do not make an object a path: what `component` holds is a route id, with or without params, and a parent
      // prefix is the route id of no route. The error spells the text as a path with those params.
      for (const parentDefault of [void 0, 'route'] as const) {
        const below = parentDefault === void 0 ? '' : ' below a parent with a default child';
        for (const component of ['../', '..', './..']) {
          const withParams = Object.freeze({ component, params: { a: '1' }, recognizedRoute: null });
          it(`keeps the page for ${JSON.stringify(withParams)}, which names no route${below}`, async function () {
            const { au, host, current, page, hooks } = await createFixture({ parentDefault });

            await assertNoRouteNamed(() => page.contextRouter.load(withParams), component, '{ a: \'1\' }');
            assert.html.textContent(host, 'root workspace items');
            assert.deepStrictEqual(hooks(), []);
            assert.strictEqual(current.path, 'workspace/items');

            await au.stop(true);
          });
        }
      }

      it('reads an object with empty children like one without them', async function () {
        const { au, host, current, history, page, hooks } = await createFixture();

        const withoutChildren = await assertNoRouteNamed(() => page.contextRouter.load({ component: '..', recognizedRoute: null }), '..');
        const withEmptyChildren = await assertNoRouteNamed(() => page.contextRouter.load({ component: '..', children: [], recognizedRoute: null }), '..');
        assert.strictEqual(withEmptyChildren.message, withoutChildren.message);
        assert.html.textContent(host, 'root workspace items');
        assert.deepStrictEqual(hooks(), []);
        assert.strictEqual(current.path, 'workspace/items');
        assert.strictEqual(history.path, address('workspace/items'));

        await au.stop(true);
      });

      // An object instruction names a route, also when it carries children. A parent prefix under `component` is the id
      // of no route, so its children are never looked up, and nothing is opened.
      describe('an object instruction with a parent prefix that carries children', function () {
        for (const parentDefault of [void 0, 'route'] as const) {
          const below = parentDefault === void 0 ? '' : ' below a parent with a default child';
          for (const component of ['..', './..']) {
            const withChildren = Object.freeze({ component, children: ['reports'], recognizedRoute: null });
            it(`${JSON.stringify(withChildren)} names no route and opens nothing${below}`, async function () {
              const { au, host, current, history, page, hooks } = await createFixture({ parentDefault });

              await assertNoRouteNamed(() => page.contextRouter.load(withChildren), component);
              assert.html.textContent(host, 'root workspace items');
              assert.deepStrictEqual(hooks(), []);
              assert.strictEqual(current.path, 'workspace/items');
              assert.strictEqual(history.path, address('workspace/items'));

              await au.stop(true);
            });
          }
        }
      });

      if (useHash) {
        // Unchanged. In hash mode this change does not consume a bare parent prefix in front of a `#`
        // in a scalar string (`../#reports` is `..#reports` after normalization). How a hash-mode instruction
        // with a `#` is read is left to the hash-intake work; these tests only show that it is read as before.
        describe('unchanged: a # after a parent prefix in hash mode', function () {
          for (const { instruction, shows, appRoute, hooks: expectedHooks } of [
            { instruction: '..#reports', shows: 'root workspace items reports', appRoute: 'workspace/items/reports', hooks: [] },
            { instruction: '../#reports', shows: 'root workspace items reports', appRoute: 'workspace/items/reports', hooks: [] },
            { instruction: '..?q=2#reports', shows: 'root workspace items reports', appRoute: 'workspace/items/reports', hooks: [] },
            { instruction: '../ignored#reports', shows: 'root workspace reports', appRoute: 'workspace/reports', hooks: unloadPage },
          ]) {
            it(`${instruction} opens ${appRoute}`, async function () {
              const { au, host, current, history, hooks } = await follow('IContextRouter.load', instruction, {});

              assert.html.textContent(host, shows);
              assert.deepStrictEqual(hooks(), expectedHooks);
              assert.strictEqual(current.path, appRoute);
              assert.strictEqual(current.query.toString(), '');
              assert.strictEqual(history.path, address(appRoute));

              await au.stop(true);
            });
          }
        });
      }
    });
  }
});
