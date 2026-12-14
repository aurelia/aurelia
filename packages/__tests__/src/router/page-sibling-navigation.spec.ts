import { resolve } from '@aurelia/kernel';
import { IContextRouter, IRouter, route } from '@aurelia/router';
import { CustomElement, customElement, ILocation } from '@aurelia/runtime-html';
import { assert } from '@aurelia/testing';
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

      // The two spellings the tutorial used before. They are kept as a record of why the tutorial changed: the
      // application-level router resolves a relative string from the root unless a context is given, and a bare
      // name written in a page is looked up among that page's own child routes.
      it('the application-level router without a context resolves "../overview" from the root, where no such route exists', async function () {
        const { au, host, router, vm } = await $start();
        await router.load('projects/new');

        const form = vm<ProjectForm>('project-form');
        await assert.rejects(() => form.router.load('../overview') as Promise<boolean>, /AUR3401/);
        assert.html.textContent(host, 'projects form', 'still on the form');

        await au.stop(true);
      });

      it('a bare name with the page as the context is looked up among the page\'s own child routes', async function () {
        const { au, host, router, vm } = await $start();
        await router.load('projects/overview');

        const overview = vm<ProjectsOverview>('projects-overview');
        await assert.rejects(() => overview.router.load('overview', { context: overview, queryParams: { q: 'gamma' } }) as Promise<boolean>, /AUR3401/);
        assert.html.textContent(host, 'projects overview', 'still on the overview');

        await au.stop(true);
      });
    });
  }
});
