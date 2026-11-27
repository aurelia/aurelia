import { ILogEvent, ISink, LogLevel, resolve } from '@aurelia/kernel';
import { IContextRouter, ICurrentRoute, IRouteContext, IRouter, NavigationInstruction, route, RouterConfiguration, RouteType } from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, IHistory, ILocation } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from './_shared/configuration.js';
import { start } from './_shared/create-fixture.js';

// The route tree of the extended tutorial (docs/user-docs/getting-started/extended-tutorial): a `projects` layout
// whose pages navigate to each other from code. These tests pin the calls that the tutorial shows, so that a change
// to how a page reaches a sibling page is noticed here before it is noticed by a reader of the tutorial.
describe('router/page-sibling-navigation.spec.ts', function () {
  for (const useHash of [false, true]) {
    describe(`useHash: ${useHash}`, function () {

      @customElement({ name: 'projects-overview', template: 'overview' })
      class ProjectsOverview {
        public readonly router = resolve(IRouter);
        public readonly contextRouter = resolve(IContextRouter);
      }

      @customElement({ name: 'project-form', template: 'form' })
      class ProjectForm {
        public readonly router = resolve(IRouter);
        public readonly contextRouter = resolve(IContextRouter);
      }

      @customElement({ name: 'projects-activity', template: 'activity' })
      class ProjectsActivity { }

      @route({
        routes: [
          { path: ['', 'overview'], component: ProjectsOverview },
          { path: 'activity', component: ProjectsActivity },
          { path: 'new', component: ProjectForm },
        ],
      })
      @customElement({ name: 'projects-page', template: '<nav><a load="overview"></a><a load="activity"></a></nav>projects <au-viewport></au-viewport>' })
      class ProjectsPage { }

      @customElement({ name: 'dashboard-page', template: 'dashboard' })
      class DashboardPage { }

      @route({
        routes: [
          { path: ['', 'dashboard'], component: DashboardPage },
          { path: 'projects', component: ProjectsPage },
        ],
      })
      @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
      class Root { }

      async function $start() {
        const fixture = await start({ appRoot: Root, useHash });
        const router = fixture.container.get(IRouter);
        const vm = <T>(name: string) => CustomElement.for<T>(fixture.host.querySelector(name)!).viewModel;
        // The test double keeps the address exactly as the router published it.
        const location = fixture.container.get(ILocation) as unknown as { path: string };
        const assertAddress = (expected: string, message: string) => {
          const address = location.path;
          assert.strictEqual(address.endsWith(useHash ? `/#${expected}` : expected), true, `${message}: ${address}`);
        };
        return { ...fixture, router, vm, assertAddress };
      }

      it('the layout\'s tabs link to its child pages by name', async function () {
        const { au, host, router, assertAddress } = await $start();
        await router.load('projects');
        assert.html.textContent(host, 'projects overview', 'the layout shows its default page');

        const [overviewTab, activityTab] = Array.from(host.querySelectorAll<HTMLAnchorElement>('nav a'));
        assert.match(activityTab.getAttribute('href')!, useHash ? /\/#\/projects\/activity$/ : /\/projects\/activity$/, 'href of the activity tab');
        assert.match(overviewTab.getAttribute('href')!, useHash ? /\/#\/projects\/overview$/ : /\/projects\/overview$/, 'href of the overview tab');

        activityTab.click();
        await router.currentTr.promise;
        assert.html.textContent(host, 'projects activity', 'activity shown');
        assertAddress('/projects/activity', 'the address is the activity page');

        overviewTab.click();
        await router.currentTr.promise;
        assert.html.textContent(host, 'projects overview', 'overview shown');
        assertAddress('/projects/overview', 'the address is the overview page');

        await au.stop(true);
      });

      it('a page puts its filter into the query through the application-level router, with itself as the context', async function () {
        const { au, host, router, vm, assertAddress } = await $start();
        await router.load('projects/overview');
        assert.html.textContent(host, 'projects overview', 'start');

        const overview = vm<ProjectsOverview>('projects-overview');
        assert.strictEqual(await overview.router.load('../overview', { context: overview, queryParams: { q: 'alpha' } }), true, 'navigated');
        assertAddress('/projects/overview?q=alpha', 'the address carries the query');
        assert.strictEqual(vm<ProjectsOverview>('projects-overview'), overview, 'the page is kept');

        await au.stop(true);
      });

      it('a page puts its filter into the query through its own router', async function () {
        const { au, router, vm, assertAddress } = await $start();
        await router.load('projects/overview');

        const overview = vm<ProjectsOverview>('projects-overview');
        assert.strictEqual(await overview.contextRouter.load('../overview', { queryParams: { q: 'beta' } }), true, 'navigated');
        assertAddress('/projects/overview?q=beta', 'the address carries the query');
        assert.strictEqual(vm<ProjectsOverview>('projects-overview'), overview, 'the page is kept');

        await au.stop(true);
      });

      it('a page returns to a sibling page through the application-level router, with itself as the context', async function () {
        const { au, host, router, vm, assertAddress } = await $start();
        await router.load('projects/new');
        assert.html.textContent(host, 'projects form', 'start');

        const form = vm<ProjectForm>('project-form');
        assert.strictEqual(await form.router.load('../overview', { context: form }), true, 'navigated');
        assert.html.textContent(host, 'projects overview', 'sibling shown');
        assertAddress('/projects/overview', 'the address is the sibling');

        await au.stop(true);
      });

      it('a page returns to a sibling page through its own router', async function () {
        const { au, host, router, vm, assertAddress } = await $start();
        await router.load('projects/new');

        const form = vm<ProjectForm>('project-form');
        assert.strictEqual(await form.contextRouter.load('../overview'), true, 'navigated');
        assert.html.textContent(host, 'projects overview', 'sibling shown');
        assertAddress('/projects/overview', 'the address is the sibling');

        await au.stop(true);
      });

      // The two spellings the tutorial used before. The application-level router resolves a relative string from the
      // root unless a context is given. A bare name written in a page without child routes is resolved from the
      // component that hosts the page.
      it('the application-level router without a context resolves "../overview" from the root, where no such route exists', async function () {
        const { au, host, router, vm } = await $start();
        await router.load('projects/new');

        const form = vm<ProjectForm>('project-form');
        await assert.rejects(() => form.router.load('../overview') as Promise<boolean>, /AUR3401/);
        assert.html.textContent(host, 'projects form', 'still on the form');

        await au.stop(true);
      });

      it('a bare name with the page as the context is the sibling page, because the page has no child routes', async function () {
        const { au, host, router, vm, assertAddress } = await $start();
        await router.load('projects/overview');

        const overview = vm<ProjectsOverview>('projects-overview');
        assert.strictEqual(await overview.router.load('overview', { context: overview, queryParams: { q: 'gamma' } }), true, 'navigated');
        assert.html.textContent(host, 'projects overview', 'still on the overview');
        assertAddress('/projects/overview?q=gamma', 'the address carries the query');

        await au.stop(true);
      });

      // The page has no routes of its own, so a name without ../ is resolved from the layout that hosts the page: it is
      // the route that shows the page, as it is with ../.
      it('isActive in a page without child routes answers true for the name of the page itself, which is a route of its layout, as it does with ../', async function () {
        const { au, router, vm } = await $start();
        await router.load('projects/overview');

        const overview = vm<ProjectsOverview>('projects-overview');
        assert.deepStrictEqual(
          [overview.contextRouter.isActive('overview'), overview.contextRouter.isActive('./overview'), overview.contextRouter.isActive(['overview'])],
          [true, true, true],
        );
        assert.strictEqual(overview.router.isActive('overview', overview), true, 'IRouter.isActive with the page as its context');
        assert.strictEqual(overview.contextRouter.isActive('../overview'), true);
        assert.strictEqual(overview.router.isActive('../overview', overview), true);

        await au.stop(true);
      });

      // A path that starts with ../ leads to a route next to the component that it starts at, or further up. The
      // application-level router starts at the root unless it is given a context, and nothing is above the root: there
      // the ../ has no effect, and the call fails or opens another page. A development build says so.
      describe('a development build warns where a path with ../ is given to the application-level router without a context', function () {
        // What a developer reads in the console: the first line of each warning. One warning is left out, which every
        // application with a start page gets for its empty route path.
        class WarningLog implements ISink {
          public readonly lines: string[] = [];
          public handleEvent(event: ILogEvent): void {
            const message = String(event.message);
            if (event.severity === LogLevel.warn && !message.startsWith('AUR3176:')) this.lines.push(message.split('\n')[0]);
          }
        }

        // The warning names the path as it was written, what the path is read as, and how the call at hand passes the
        // component that the path is meant to start at. `rest` is what is left of the path without its run of ./ and
        // ../, and empty where no path is left.
        const warning = (path: string, rest: string, howToPass: string) =>
          `AUR3415: The '..' at the start of the path '${path}' has no effect, and the path is read as ${rest === '' ? 'the empty path' : `'${rest}'`}: it starts at the application root, which has no parent. To start it at a component, use resolve(IContextRouter) in that component, or pass the component ${howToPass}. Otherwise, write the path from the application root.`;
        /** The warning for a call of load with that one string. */
        const loadOf = (path: string, rest: string) => warning(path, rest, `as the 'context' option (load('${path}', { context: this }))`);
        /** The warning for a call of load with an object or an array. */
        const loadWith = (path: string, rest: string) => warning(path, rest, `as the 'context' option (load(..., { context: this }))`);
        /** The warning for the path generator with that one string. */
        const generatePathOf = (path: string, rest: string) => warning(path, rest, `as the context (generatePath('${path}', this))`);
        /** The warning for the path generator with an object or an array. */
        const generatePathWith = (path: string, rest: string) => warning(path, rest, `as the context (generatePath(..., this))`);

        @customElement({ name: 'help-panel', template: 'help' })
        class HelpPanel { }

        // The pages of the application below a shell that has a link of its own, and a second viewport for a call that
        // names two pages. That viewport shows nothing by itself.
        @route({
          routes: [
            { path: ['', 'dashboard'], component: DashboardPage },
            { path: 'projects', component: ProjectsPage },
            // stand-in for `component: () => import('./help-panel')`
            { path: 'help', component: (() => Promise.resolve({ default: HelpPanel })) as unknown as RouteType },
          ],
        })
        @customElement({ name: 'app-shell', template: '<a id="home" load="../dashboard"></a><au-viewport></au-viewport> <au-viewport name="side" default.bind="null"></au-viewport>' })
        class Shell { }

        /** The URL of a path of the application, as the router writes it. */
        const urlOf = (path: string) => `${useHash ? '/#/' : ''}${path}`;

        /** Starts the application, at `url` where the browser opens it with one. */
        async function $startShell(url?: string) {
          const ctx = TestContext.create();
          const { container } = ctx;
          container.register(
            TestRouterConfiguration.for(LogLevel.warn, [WarningLog]),
            RouterConfiguration.customize({ useUrlFragmentHash: useHash }),
          );
          const location = container.get<MockBrowserHistoryLocation>(IHistory);
          if (url !== void 0) location.replaceState({}, '', url);

          const au = new Aurelia(container);
          const host = ctx.createElement('div');
          await au.app({ component: Shell, host }).start();
          const router = container.get(IRouter);
          return {
            au,
            host,
            router,
            /** Has the browser go to `url`, as it does for Back and Forward: the location changes, and the event follows. */
            browseTo(url: string): void {
              location.pushState({}, '', url);
              ctx.wnd.dispatchEvent(useHash ? new ctx.wnd.HashChangeEvent('hashchange') : new ctx.wnd.PopStateEvent('popstate'));
            },
            /** The routing context of the shell, which is the root. */
            root: container.get(IRouteContext),
            /** The page that is shown, from the navigation after this one on. */
            current: container.get(ICurrentRoute),
            log: (container.getAll(ISink).find(sink => sink instanceof WarningLog) as WarningLog).lines,
            vm: <T>(name: string) => CustomElement.for<T>(host.querySelector(name)!).viewModel,
            /** Waits until the router has finished what it is doing. */
            async settled(): Promise<void> {
              await tasksSettled();
              for (let i = 0; router.isNavigating && i < 100; ++i) await new Promise(resolve => setTimeout(resolve));
              await tasksSettled();
            },
          };
        }

        /** Starts the application and opens the form, a page of the projects layout: two routing contexts below the root. */
        async function $startAtForm() {
          const app = await $startShell();
          assert.strictEqual(await app.router.load('projects/new'), true);
          assert.html.textContent(app.host, 'projects form', 'start');
          assert.deepStrictEqual(app.log, [], 'nothing is said before the call');
          return { ...app, form: app.vm<ProjectForm>('project-form') };
        }
        type FormApp = Awaited<ReturnType<typeof $startAtForm>>;

        it('AUR3415: IRouter.load without a context says that the ../ of a path has no effect, and the path fails at the root, which has no such route', async function () {
          const { au, host, form, log } = await $startAtForm();

          await assert.rejects(
            () => form.router.load('../overview') as Promise<boolean>,
            /AUR3401: Neither the route 'overview' matched any configured route at 'app-shell'/,
          );
          assert.html.textContent(host, 'projects form', 'the form stays');
          assert.deepStrictEqual(log, [loadOf('../overview', 'overview')]);

          await au.stop(true);
        });

        it('AUR3415: IRouter.load without a context says the same where the root has a route for the rest of the path, and that route opens', async function () {
          const { au, host, form, log, current } = await $startAtForm();

          assert.strictEqual(await form.router.load('../dashboard'), true);
          assert.html.textContent(host, 'dashboard', 'the route of the root');
          assert.strictEqual(current.url, urlOf('dashboard'));
          assert.deepStrictEqual(log, [loadOf('../dashboard', 'dashboard')]);

          await au.stop(true);
        });

        // Every form of the prefix that the router takes off a path. From the root each of them leads to the root.
        // `rest` is what the warning says the path is read as: what is left of the path without its run of ./ and ../,
        // with its query and its fragment. Where no path is left, the warning names the empty path, also before a
        // query or a fragment: by itself, such a text keeps the page, and is not what the path is read as.
        for (const { path, rest, shows, url } of [
          { path: '..', rest: '', shows: 'dashboard', url: '' },
          { path: '../', rest: '', shows: 'dashboard', url: '' },
          { path: './..', rest: '', shows: 'dashboard', url: '' },
          { path: './../dashboard', rest: 'dashboard', shows: 'dashboard', url: 'dashboard' },
          { path: '../../projects/activity', rest: 'projects/activity', shows: 'projects activity', url: 'projects/activity' },
          { path: '..?q=1', rest: '', shows: 'dashboard', url: '?q=1' },
          { path: '../?q=1', rest: '', shows: 'dashboard', url: '?q=1' },
          { path: '../dashboard?q=1', rest: 'dashboard?q=1', shows: 'dashboard', url: 'dashboard?q=1' },
          // In hash mode the text behind a # is the route, so only history mode writes a fragment like this.
          ...(useHash ? [] : [
            { path: '..#top', rest: '', shows: 'dashboard', url: '#top' },
            { path: '../dashboard#top', rest: 'dashboard#top', shows: 'dashboard', url: 'dashboard#top' },
          ]),
        ]) {
          it(`AUR3415 is written for every form of the prefix that is taken off a path - ${path}`, async function () {
            const { au, host, form, log, current } = await $startAtForm();

            assert.strictEqual(await form.router.load(path), true);
            assert.html.textContent(host, shows);
            assert.strictEqual(current.url, urlOf(url));
            assert.deepStrictEqual(log, [loadOf(path, rest)]);

            await au.stop(true);
          });
        }

        if (useHash) {
          it('AUR3415 is not written for ..#dashboard in hash mode, where the text behind the # is the route and nothing is taken off', async function () {
            const { au, host, form, log, current } = await $startAtForm();

            assert.strictEqual(await form.router.load('..#dashboard'), true);
            assert.html.textContent(host, 'dashboard');
            assert.strictEqual(current.url, urlOf('dashboard'));
            assert.deepStrictEqual(log, []);

            await au.stop(true);
          });
        }

        for (const { instruction, rest, shows, url } of [
          { instruction: { path: '../dashboard' }, rest: 'dashboard', shows: 'dashboard', url: 'dashboard' },
          { instruction: { path: '..?q=1' }, rest: '', shows: 'dashboard', url: '?q=1' },
          { instruction: { path: '../projects/:page', params: { page: 'activity' } }, rest: 'projects/:page', shows: 'projects activity', url: 'projects/activity' },
        ]) {
          it(`AUR3415 names the path of an object that holds one - ${JSON.stringify(instruction)}`, async function () {
            const { au, host, form, log, current } = await $startAtForm();

            assert.strictEqual(await form.router.load(instruction), true);
            assert.html.textContent(host, shows);
            assert.strictEqual(current.url, urlOf(url));
            assert.deepStrictEqual(log, [loadWith(instruction.path, rest)]);

            await au.stop(true);
          });
        }

        // The paths of an array share the routing context that the first prefix among them selects. A navigation with
        // the history strategy 'none' writes no URL, so nothing is said here about a second viewport that a URL
        // leaves out.
        for (const { instructions, shows, names } of [
          { instructions: ['../dashboard'], shows: 'dashboard', names: '../dashboard' },
          { instructions: [{ path: '../dashboard' }], shows: 'dashboard', names: '../dashboard' },
          { instructions: ['../dashboard', 'projects'], shows: 'dashboard projects overview', names: '../dashboard' },
          // The prefix of a later path is the one that the router follows where no path in front of it has one.
          { instructions: ['projects', '../dashboard'], shows: 'projects overview dashboard', names: '../dashboard' },
          // It follows one prefix, and takes the others off.
          { instructions: ['../dashboard', '../projects'], shows: 'dashboard projects overview', names: '../dashboard' },
        ] as { instructions: NavigationInstruction[]; shows: string; names: string }[]) {
          it(`AUR3415 names the path of an array whose ../ selects nothing at the root, once for the call - ${JSON.stringify(instructions)}`, async function () {
            const { au, host, form, log } = await $startAtForm();

            assert.strictEqual(await form.router.load(instructions, { historyStrategy: 'none' }), true);
            assert.html.textContent(host, shows);
            assert.deepStrictEqual(log, [loadWith(names, 'dashboard')]);

            await au.stop(true);
          });
        }

        it('AUR3415 is not written for a ../ behind a path that starts with /, which is taken off with or without a context', async function () {
          const { au, host, form, log } = await $startAtForm();

          assert.strictEqual(await form.router.load(['/projects', '../dashboard'], { historyStrategy: 'none' }), true);
          assert.html.textContent(host, 'projects overview dashboard');
          assert.strictEqual(await form.contextRouter.load(['/projects/activity', '../dashboard'], { historyStrategy: 'none' }), true);
          assert.html.textContent(host, 'projects activity dashboard');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('AUR3415 is written as well where the call has to wait for the route of another target', async function () {
          const { au, host, form, log } = await $startAtForm();

          // The route of the panel is only known when its module is loaded.
          const navigated = form.router.load(['../dashboard', { route: HelpPanel }], { historyStrategy: 'none' });
          assert.deepStrictEqual(log, [], 'while the call waits');
          assert.strictEqual(await navigated, true);
          assert.html.textContent(host, 'dashboard help');
          assert.deepStrictEqual(log, [loadWith('../dashboard', 'dashboard')]);

          await au.stop(true);
        });

        it('AUR3415 is written for each call, also for a path that it was written for before', async function () {
          const { au, host, form, router, log } = await $startAtForm();

          assert.strictEqual(await form.router.load('../dashboard'), true);
          assert.strictEqual(await router.load('../projects/new'), true);
          assert.strictEqual(await router.load('../dashboard'), true);
          assert.html.textContent(host, 'dashboard');
          assert.deepStrictEqual(log, [loadOf('../dashboard', 'dashboard'), loadOf('../projects/new', 'projects/new'), loadOf('../dashboard', 'dashboard')]);

          await au.stop(true);
        });

        it('AUR3415 is written where the options of a call name no context', async function () {
          const { au, host, form, log, current } = await $startAtForm();

          assert.strictEqual(await form.router.load('../dashboard', { queryParams: { q: '1' } }), true);
          assert.strictEqual(current.url, urlOf('dashboard?q=1'));
          assert.strictEqual(await form.router.load('../projects/activity', { context: void 0 }), true);
          assert.html.textContent(host, 'projects activity');
          assert.deepStrictEqual(log, [loadOf('../dashboard', 'dashboard'), loadOf('../projects/activity', 'projects/activity')]);

          await au.stop(true);
        });

        for (const [how, load, shows] of [
          ['the context option names the component', ({ form }) => form.router.load('../overview', { context: form }), 'projects overview'],
          ['IContextRouter', ({ form }) => form.contextRouter.load('../overview'), 'projects overview'],
          ['the context option is null, which says that the root is meant', ({ form }) => form.router.load('../dashboard', { context: null }), 'dashboard'],
          ['the context option names the routing context of the root', ({ form, root }) => form.router.load('../dashboard', { context: root }), 'dashboard'],
        ] as [how: string, load: (app: FormApp) => boolean | Promise<boolean>, shows: string][]) {
          it(`AUR3415 is not written for a call that says where its path starts - ${how}`, async function () {
            const app = await $startAtForm();

            assert.strictEqual(await load(app), true);
            assert.html.textContent(app.host, shows);
            assert.deepStrictEqual(app.log, []);

            await app.au.stop(true);
          });
        }

        for (const path of ['dashboard', '/dashboard', './dashboard', '/../dashboard', 'projects/../dashboard']) {
          it(`AUR3415 is not written for a path that does not start with a ../ - ${path}`, async function () {
            const { au, host, form, log } = await $startAtForm();

            assert.strictEqual(await form.router.load(path), true);
            assert.html.textContent(host, 'dashboard');
            assert.deepStrictEqual(log, []);

            await au.stop(true);
          });
        }

        it('AUR3415 is not written by isActive', async function () {
          const { au, form, root, log } = await $startAtForm();

          assert.strictEqual(form.router.isActive('../projects', root), true);
          assert.strictEqual(form.router.isActive('../dashboard', root), false);
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('AUR3415 is not written where instructions are created, nor by the call that is given those instructions', async function () {
          const { au, host, form, log } = await $startAtForm();

          const fromTheRoot = form.router.createViewportInstructions('../dashboard', null, null);
          // These start at the form, and stay what they are whoever loads them.
          const fromTheForm = form.contextRouter.createViewportInstructions('../overview', null, null);
          assert.deepStrictEqual(log, [], 'created');

          assert.strictEqual(await form.router.load(fromTheForm), true);
          assert.html.textContent(host, 'projects overview');
          assert.strictEqual(await form.router.load(fromTheRoot), true);
          assert.html.textContent(host, 'dashboard');
          assert.deepStrictEqual(log, [], 'loaded');

          await au.stop(true);
        });

        it('AUR3415 is not written for a link, which starts at the component that owns it', async function () {
          const { au, host, router, log } = await $startAtForm();

          host.querySelector<HTMLAnchorElement>('#home')!.click();
          await router.currentTr.promise;
          assert.html.textContent(host, 'dashboard');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        // In hash mode the browser leaves a ../ in the fragment as it is.
        const browserUrl = (path: string) => useHash ? `#${path}` : `/${path}`;

        it('AUR3415 is not written for a URL that the browser opens the application with', async function () {
          const { au, host, log } = await $startShell(browserUrl('../projects/activity'));

          assert.html.textContent(host, 'projects activity');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('AUR3415 is not written for a URL that the browser goes to', async function () {
          const { au, host, browseTo, log, settled } = await $startShell();

          browseTo(browserUrl('../projects/activity'));
          await settled();

          assert.html.textContent(host, 'projects activity');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('AUR3415: IRouter.generatePath without a context says that the ../ of a path has no effect, and the path is written from the root', async function () {
          const { au, form, log } = await $startAtForm();

          assert.strictEqual(await form.router.generatePath('../overview'), urlOf('overview'));
          assert.deepStrictEqual(log, [generatePathOf('../overview', 'overview')]);

          await au.stop(true);
        });

        it('AUR3415 is written once for a path that is generated again and again, in whichever form', async function () {
          const { au, form, log } = await $startAtForm();
          const router = form.router;

          for (let i = 0; i < 3; ++i) assert.strictEqual(await router.generatePath('../dashboard'), urlOf('dashboard'));
          assert.strictEqual(await router.generatePath({ path: '../dashboard' }), urlOf('dashboard'));
          assert.strictEqual(await router.generatePath(['../dashboard']), urlOf('dashboard'));
          assert.deepStrictEqual(log, [generatePathOf('../dashboard', 'dashboard')], 'one path');

          assert.strictEqual(await router.generatePath({ path: '../projects/:page', params: { page: 'activity' } }), urlOf('projects/activity'));
          assert.strictEqual(await router.generatePath('../dashboard?q=1'), urlOf('dashboard?q=1'));
          assert.strictEqual(await router.generatePath('../dashboard'), urlOf('dashboard'));
          assert.deepStrictEqual(log, [generatePathOf('../dashboard', 'dashboard'), generatePathWith('../projects/:page', 'projects/:page'), generatePathOf('../dashboard?q=1', 'dashboard?q=1')], 'three paths');

          await au.stop(true);
        });

        for (const [who, generate, path] of [
          ['generatePath where the context argument names the component', ({ form }) => form.router.generatePath('../overview', form), 'overview'],
          ['IContextRouter.generatePath', ({ form }) => form.contextRouter.generatePath('../overview'), 'overview'],
          ['generatePath where the context argument is null, which says that the root is meant', ({ form }) => form.router.generatePath('../dashboard', null!), urlOf('dashboard')],
          ['generatePath where the context argument names the routing context of the root', ({ form, root }) => form.router.generatePath('../dashboard', root), urlOf('dashboard')],
          ['the path generators of the routing context of the root', async ({ root }) => [await root.generateRelativePath('../dashboard'), await root.generateRootedPath('../dashboard')].join(' '), `${urlOf('dashboard')} ${urlOf('dashboard')}`],
          ['generatePath for a path that does not start with a ../', async ({ form }) => [await form.router.generatePath('dashboard'), await form.router.generatePath('/../dashboard')].join(' '), `${urlOf('dashboard')} ${urlOf('dashboard')}`],
        ] as [who: string, generate: (app: FormApp) => string | Promise<string>, path: string][]) {
          it(`AUR3415 is not written by ${who}`, async function () {
            const app = await $startAtForm();

            assert.strictEqual(await generate(app), path);
            assert.deepStrictEqual(app.log, []);

            await app.au.stop(true);
          });
        }

        it('AUR3415 is written by load for each call, whatever generatePath has said about the path', async function () {
          const { au, host, form, log } = await $startAtForm();
          const router = form.router;

          assert.strictEqual(await router.generatePath('../dashboard'), urlOf('dashboard'));
          assert.strictEqual(await router.load('../dashboard'), true);
          assert.strictEqual(await router.generatePath('../dashboard'), urlOf('dashboard'));
          assert.strictEqual(await router.load('../dashboard', { queryParams: { q: '1' } }), true);
          assert.html.textContent(host, 'dashboard');
          assert.deepStrictEqual(log, [generatePathOf('../dashboard', 'dashboard'), loadOf('../dashboard', 'dashboard'), loadOf('../dashboard', 'dashboard')]);

          await au.stop(true);
        });

        // What the warning says: what the path is read as, and how the call at hand passes the component that the
        // path is meant to start at.
        describe('what the warning says', function () {
          const said = (path: string, readAs: string, howToPass: string) =>
            `AUR3415: The '..' at the start of the path '${path}' has no effect, and the path is read as ${readAs}: it starts at the application root, which has no parent. To start it at a component, use resolve(IContextRouter) in that component, or pass the component ${howToPass}. Otherwise, write the path from the application root.`;

          it('a call of load with one string: what the path is read as, and the call with the context option; each way to start the path at the component opens the page', async function () {
            const { au, host, form, router, vm, log } = await $startAtForm();

            await assert.rejects(() => form.router.load('../overview') as Promise<boolean>, /AUR3401/);
            assert.deepStrictEqual(log, [
              `AUR3415: The '..' at the start of the path '../overview' has no effect, and the path is read as 'overview': it starts at the application root, which has no parent. To start it at a component, use resolve(IContextRouter) in that component, or pass the component as the 'context' option (load('../overview', { context: this })). Otherwise, write the path from the application root.`,
            ]);

            const ways: ((component: ProjectForm) => boolean | Promise<boolean>)[] = [
              component => component.router.load('../overview', { context: component }),
              component => component.contextRouter.load('../overview'),
              component => component.router.load('/projects/overview'),
            ];
            for (const navigate of ways) {
              assert.strictEqual(await router.load('projects/new'), true);
              assert.strictEqual(await navigate(vm<ProjectForm>('project-form')), true);
              assert.html.textContent(host, 'projects overview');
            }
            assert.strictEqual(log.length, 1);

            await au.stop(true);
          });

          it('a path of which only the prefix is there is read as the empty path', async function () {
            const { au, host, form, router, log } = await $startAtForm();

            assert.strictEqual(await form.router.load('..'), true);
            assert.html.textContent(host, 'dashboard');
            assert.strictEqual(await router.load('projects/new'), true);
            assert.strictEqual(await router.load('..?q=1'), true);
            assert.html.textContent(host, 'dashboard');
            assert.deepStrictEqual(log, [
              said('..', 'the empty path', `as the 'context' option (load('..', { context: this }))`),
              said('..?q=1', 'the empty path', `as the 'context' option (load('..?q=1', { context: this }))`),
            ]);

            await au.stop(true);
          });

          // The text that the warning quotes can be written in the place of the path, and is then read as the path
          // was. A query or a fragment by itself is not read like that: it keeps the page that is shown.
          it('what is left of a path is quoted with its query, and a query or a fragment alone is not quoted: by itself it would keep the page', async function () {
            const { au, host, router, vm, log, current } = await $startAtForm();
            const backToTheForm = async () => {
              assert.strictEqual(await router.load('projects/new'), true);
              assert.html.textContent(host, 'projects form');
              return vm<ProjectForm>('project-form');
            };

            assert.strictEqual(await router.load('../dashboard?q=1'), true);
            assert.html.textContent(host, 'dashboard');
            assert.strictEqual(current.url, urlOf('dashboard?q=1'));
            await backToTheForm();
            assert.strictEqual(await router.load('dashboard?q=1'), true, 'the text that the warning quotes');
            assert.html.textContent(host, 'dashboard');
            assert.strictEqual(current.url, urlOf('dashboard?q=1'));

            // With only a query after the prefix, the path is the empty one: the start page of the root, with the
            // query. In history mode a fragment is the same. Alone, each of the two keeps the page and changes its URL.
            const alone = useHash ? ['?q=1'] : ['?q=1', '#top'];
            for (const text of alone) {
              await backToTheForm();
              assert.strictEqual(await router.load(`..${text}`), true);
              assert.html.textContent(host, 'dashboard', `..${text}`);
              assert.strictEqual(current.url, urlOf(text));
              const form = await backToTheForm();
              assert.strictEqual(await router.load(text), true);
              assert.strictEqual(vm<ProjectForm>('project-form') === form, true, `${text} keeps the page`);
              assert.strictEqual(current.url, urlOf(`projects/new${text}`));
            }

            assert.deepStrictEqual(log, [
              said('../dashboard?q=1', `'dashboard?q=1'`, `as the 'context' option (load('../dashboard?q=1', { context: this }))`),
              ...alone.map(text => said(`..${text}`, 'the empty path', `as the 'context' option (load('..${text}', { context: this }))`)),
            ]);

            await au.stop(true);
          });

          it('a call of load with an object or an array: the call is named without its instructions', async function () {
            const { au, host, form, router, log } = await $startAtForm();

            assert.strictEqual(await form.router.load({ path: '../dashboard' }), true);
            assert.html.textContent(host, 'dashboard');
            assert.strictEqual(await router.load('projects/new'), true);
            assert.strictEqual(await router.load(['../dashboard'], { historyStrategy: 'none' }), true);
            assert.strictEqual(await router.load({ path: '../projects/:page', params: { page: 'activity' } }), true);
            assert.html.textContent(host, 'projects activity');
            const inAnyOtherCall = `as the 'context' option (load(..., { context: this }))`;
            assert.deepStrictEqual(log, [
              said('../dashboard', `'dashboard'`, inAnyOtherCall),
              said('../dashboard', `'dashboard'`, inAnyOtherCall),
              said('../projects/:page', `'projects/:page'`, inAnyOtherCall),
            ]);

            await au.stop(true);
          });

          it('a path generator: the call with the component as its context, which gives the path from that component', async function () {
            const { au, form, log } = await $startAtForm();

            assert.strictEqual(await form.router.generatePath('../overview'), urlOf('overview'));
            assert.strictEqual(await form.router.generatePath({ path: '../projects/:page', params: { page: 'activity' } }), urlOf('projects/activity'));
            assert.deepStrictEqual(log, [
              `AUR3415: The '..' at the start of the path '../overview' has no effect, and the path is read as 'overview': it starts at the application root, which has no parent. To start it at a component, use resolve(IContextRouter) in that component, or pass the component as the context (generatePath('../overview', this)). Otherwise, write the path from the application root.`,
              said('../projects/:page', `'projects/:page'`, 'as the context (generatePath(..., this))'),
            ]);

            assert.strictEqual(await form.router.generatePath('../overview', form), 'overview');
            assert.strictEqual(await form.contextRouter.generatePath('../overview'), 'overview');
            assert.strictEqual(log.length, 2);

            await au.stop(true);
          });

          it('a path generator is told once for a path, in the words for the call that asked first', async function () {
            const { au, form, log } = await $startAtForm();
            const router = form.router;

            assert.strictEqual(await router.generatePath('../dashboard'), urlOf('dashboard'));
            assert.strictEqual(await router.generatePath({ path: '../dashboard' }), urlOf('dashboard'));
            assert.strictEqual(await router.generatePath(['../dashboard']), urlOf('dashboard'));
            assert.deepStrictEqual(log, [said('../dashboard', `'dashboard'`, `as the context (generatePath('../dashboard', this))`)]);

            await au.stop(true);
          });
        });
      });
    });
  }
});
