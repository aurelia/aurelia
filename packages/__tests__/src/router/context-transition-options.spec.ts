import { resolve } from '@aurelia/kernel';
import { IContextRouter, ICurrentRoute, IRouteViewModel, IRouter, IRouterEvents, NavigationInstruction, Params, RouteNode, route } from '@aurelia/router';
import { CustomElement, IHistory, customElement } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation } from '@aurelia/testing';
import { start } from './_shared/create-fixture.js';

describe('router/context-transition-options.spec.ts', function () {
  // What a navigation can ask for. Without a plan the route configuration decides.
  const plans = [void 0, 'none', 'invoke-lifecycles', 'replace'] as const;
  // A navigation from the workspace context names the item only; a navigation from the root names every component.
  const origins = ['context', 'root'] as const;

  /**
   * Starts an application whose root shows a workspace next to a side panel. The workspace hosts the child route
   * `item/:id`, which is configured to keep its component and re-run the hooks when only the parameter changes
   * (`itemPlan: null` leaves the plan unconfigured, so a changed parameter replaces the item). An item can show a
   * detail. Every routed component records its router hooks in `calls`, under a label that tells the instances apart:
   * `item#2` is the second item that was created. `links` is markup for the workspace template.
   */
  async function startApp({ useHash = false, links = '', itemPlan = 'invoke-lifecycles' }: { useHash?: boolean; links?: string; itemPlan?: 'invoke-lifecycles' | null } = {}) {
    const calls: string[] = [];
    const created: Record<string, number> = {};
    const guard = { allowItem: true };

    abstract class Page implements IRouteViewModel {
      public readonly label: string;
      public constructor(name: string) {
        created[name] = (created[name] ?? 0) + 1;
        this.label = `${name}#${created[name]}`;
      }
      public canLoad(_params: Params, _next: RouteNode): boolean { calls.push(`${this.label}.canLoad`); return true; }
      public loading(_params: Params, _next: RouteNode): void { calls.push(`${this.label}.loading`); }
      public loaded(): void { calls.push(`${this.label}.loaded`); }
      public canUnload(): boolean { calls.push(`${this.label}.canUnload`); return true; }
      public unloading(): void { calls.push(`${this.label}.unloading`); }
    }

    @customElement({ name: 'detail-page', template: 'detail' })
    class Detail extends Page {
      public constructor() { super('detail'); }
    }

    @route({ routes: [{ path: 'detail', component: Detail }] })
    @customElement({ name: 'item-page', template: 'item ${id} <au-viewport></au-viewport>' })
    class Item extends Page {
      public readonly router: IContextRouter = resolve(IContextRouter);
      public id: string = '';
      /** The route node most recently handed to `loading`. */
      public node: RouteNode = null!;
      public constructor() { super('item'); }
      public canLoad(params: Params, next: RouteNode): boolean { return super.canLoad(params, next) && guard.allowItem; }
      public loading(params: Params, next: RouteNode): void {
        super.loading(params, next);
        this.id = params.id!;
        this.node = next;
      }
    }

    @route({ routes: [{ id: 'item', path: 'item/:id', component: Item, ...(itemPlan === null ? {} : { transitionPlan: itemPlan }) }] })
    @customElement({ name: 'workspace-page', template: `workspace ${links}<au-viewport></au-viewport>` })
    class Workspace extends Page {
      public readonly router: IContextRouter = resolve(IContextRouter);
      public constructor() { super('workspace'); }
    }

    @customElement({ name: 'side-panel', template: 'panel' })
    class Panel extends Page {
      public constructor() { super('panel'); }
    }

    @route({
      routes: [
        { path: 'workspace', component: Workspace },
        { path: 'panel', component: Panel, viewport: 'side' },
      ],
    })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport> <au-viewport name="side"></au-viewport>' })
    class App { }

    const { au, host, container } = await start({ appRoot: App, useHash });
    return {
      au,
      host,
      calls,
      guard,
      router: container.get(IRouter),
      events: container.get(IRouterEvents),
      current: container.get(ICurrentRoute),
      history: container.get<MockBrowserHistoryLocation>(IHistory),
      get item() { return CustomElement.for<Item>(host.querySelector('item-page')!).viewModel; },
      get workspace() { return CustomElement.for<Workspace>(host.querySelector('workspace-page')!).viewModel; },
      get panel() { return CustomElement.for<Panel>(host.querySelector('side-panel')!).viewModel; },
      /** The `loading` hooks that ran below the workspace since `calls` was last cleared. */
      get loadsInContext() { return calls.filter(call => /^(item|detail)#\d\.loading$/.test(call)); },
      /** The hooks that ran on the workspace and the panel since `calls` was last cleared. */
      get callsOutsideContext() { return calls.filter(call => /^(workspace|panel)#/.test(call)); },
    };
  }

  describe('transition plan', function () {
    for (const origin of origins) {
      for (const previousPlan of plans) {
        for (const plan of plans) {
          it(`a navigation from the ${origin} with ${plan ?? 'no plan'} is not affected by an earlier navigation with ${previousPlan ?? 'no plan'}`, async function () {
            const app = await startApp();
            await app.router.load(['workspace/item/1', { component: 'panel', viewport: 'side' }], { transitionPlan: previousPlan });
            app.calls.length = 0;

            assert.strictEqual(
              await (origin === 'context'
                ? app.workspace.router.load('item/2', { transitionPlan: plan })
                : app.router.load(['workspace/item/2', { component: 'panel', viewport: 'side' }], { transitionPlan: plan })),
              true,
            );

            // 'replace' creates a second item. 'invoke-lifecycles', which is also what the route is configured with,
            // re-runs the hooks of the first one. 'none' leaves the first one as it is, still rendering 1.
            const item = plan === 'replace' ? 'item#2' : 'item#1';
            assert.strictEqual(app.item.label, item, 'shown item');
            assert.deepStrictEqual(app.loadsInContext, plan === 'none' ? [] : [`${item}.loading`], 'loading hooks');
            assert.html.textContent(app.host, `workspace item ${plan === 'none' ? 1 : 2} panel`);

            await app.au.stop(true);
          });
        }
      }

      for (const plan of ['invoke-lifecycles', 'replace'] as const) {
        it(`a navigation from the ${origin} to the page that is already shown reloads it when asked with ${plan}`, async function () {
          const app = await startApp();
          await app.router.load(['workspace/item/1/detail', { component: 'panel', viewport: 'side' }]);
          app.calls.length = 0;

          assert.strictEqual(
            await (origin === 'context'
              ? app.workspace.router.load('item/1/detail', { transitionPlan: plan })
              : app.router.load(['workspace/item/1/detail', { component: 'panel', viewport: 'side' }], { transitionPlan: plan })),
            true,
          );

          // The detail is resolved only after its item has been loaded, and is reloaded the same way.
          assert.deepStrictEqual(
            app.loadsInContext,
            plan === 'replace' ? ['item#2.loading', 'detail#2.loading'] : ['item#1.loading', 'detail#1.loading'],
            'loading hooks',
          );
          assert.html.textContent(app.host, 'workspace item 1 detail panel');

          await app.au.stop(true);
        });
      }
    }

    for (const useHash of [false, true]) {
      it(`a navigation from the context with none moves the address to the named page and runs no hook - useHash: ${useHash}`, async function () {
        const app = await startApp({ useHash });
        await app.router.load('workspace/item/1');
        app.calls.length = 0;

        assert.strictEqual(await app.workspace.router.load('item/2', { transitionPlan: 'none' }), true);

        // The neighbouring tests show that 'none' runs no hook and keeps the item that is shown, still rendering 1.
        // This one adds where the address and the current route go: to the page that the navigation names.
        const url = `${useHash ? '/#/' : ''}workspace/item/2`;
        assert.deepStrictEqual(app.calls, [], 'hooks');
        assert.strictEqual(app.current.url, url, 'current route');
        assert.strictEqual(app.history.path.endsWith(url), true, `the address ${app.history.path} ends with ${url}`);
        assert.html.textContent(app.host, 'workspace item 1');

        await app.au.stop(true);
      });
    }
  });

  describe('components outside the navigation context', function () {
    for (const previous of origins) {
      for (const previousPlan of ['invoke-lifecycles', 'replace'] as const) {
        it(`are left alone after a navigation from the ${previous} with ${previousPlan}`, async function () {
          const app = await startApp();
          await app.router.load(['workspace/item/1', { component: 'panel', viewport: 'side' }], previous === 'root' ? { transitionPlan: previousPlan } : void 0);
          if (previous === 'context') {
            await app.workspace.router.load('item/1', { transitionPlan: previousPlan });
          }
          app.calls.length = 0;

          assert.strictEqual(await app.router.load('item/2', { context: app.workspace }), true);

          assert.deepStrictEqual([app.workspace.label, app.panel.label], ['workspace#1', 'panel#1'], 'shown components');
          assert.deepStrictEqual(app.callsOutsideContext, [], 'hooks of the workspace and the panel');
          assert.html.textContent(app.host, 'workspace item 2 panel');

          await app.au.stop(true);
        });
      }
    }

    for (const plan of ['invoke-lifecycles', 'replace'] as const) {
      it(`are left alone when the contextual navigation itself asks for ${plan}`, async function () {
        const app = await startApp();
        await app.router.load(['workspace/item/1', { component: 'panel', viewport: 'side' }]);
        app.calls.length = 0;

        assert.strictEqual(await app.router.load('item/2', { context: app.workspace, transitionPlan: plan }), true);

        assert.deepStrictEqual([app.workspace.label, app.panel.label], ['workspace#1', 'panel#1'], 'shown components');
        assert.deepStrictEqual(app.callsOutsideContext, [], 'hooks of the workspace and the panel');
        assert.html.textContent(app.host, 'workspace item 2 panel');

        await app.au.stop(true);
      });
    }

    for (const attr of ['load', 'href'] as const) {
      it(`are left alone by a ${attr} link in the workspace after a navigation with replace`, async function () {
        const app = await startApp({ links: `<a ${attr}="item/2"></a>` });
        await app.router.load(['workspace/item/1', { component: 'panel', viewport: 'side' }], { transitionPlan: 'replace' });
        app.calls.length = 0;

        // A link keeps the promise of its navigation to itself. The router restores the previous page after a failed
        // navigation, so the next navigation-end tells that it has settled whether the link worked or not.
        const errors: string[] = [];
        app.events.subscribe('au:router:navigation-error', event => { errors.push(String(event.error)); });
        const settled = new Promise<void>(done => { app.events.subscribe('au:router:navigation-end', () => { done(); }); });
        app.host.querySelector('a')!.click();
        await settled;

        assert.deepStrictEqual(errors, [], 'navigation errors');
        assert.deepStrictEqual([app.workspace.label, app.panel.label], ['workspace#1', 'panel#1'], 'shown components');
        assert.deepStrictEqual(app.callsOutsideContext, [], 'hooks of the workspace and the panel');
        assert.html.textContent(app.host, 'workspace item 2 panel');

        await app.au.stop(true);
      });
    }

    for (const itemPlan of [null, 'invoke-lifecycles'] as const) {
      it(`are left alone by a navigation from inside the item after a navigation from the workspace with none - item route plan: ${itemPlan ?? 'not configured'}`, async function () {
        const app = await startApp({ itemPlan });
        await app.router.load(['workspace/item/1', { component: 'panel', viewport: 'side' }]);
        app.calls.length = 0;

        // 'none' keeps the item that is shown, still rendering 1, while the address moves to item/2.
        assert.strictEqual(await app.workspace.router.load('item/2', { transitionPlan: 'none' }), true, 'navigation with none');
        assert.deepStrictEqual(app.calls, [], 'hooks of the navigation with none');
        assert.html.textContent(app.host, 'workspace item 1 panel', 'after the navigation with none');
        app.calls.length = 0;

        // The item is outside what this navigation names. Compared with the item/2 of the address, an unconfigured
        // route would be replaced under its own new child (AUR3352), and an 'invoke-lifecycles' route would re-run.
        assert.strictEqual(await app.item.router.load('detail'), true, 'navigation from inside the item');
        assert.strictEqual(app.item.label, 'item#1', 'shown item');
        assert.deepStrictEqual(app.calls, ['detail#1.canLoad', 'detail#1.loading', 'detail#1.loaded'], 'hooks of the navigation from inside the item');
        assert.html.textContent(app.host, 'workspace item 1 detail panel', 'after the navigation from inside the item');

        await app.au.stop(true);
      });
    }
  });

  /** `covered` names a combination that another test of this file already makes, so that it is not made twice. */
  function publishesQueryAndFragment(
    source: string,
    fromContext: NavigationInstruction,
    fromRoot: readonly NavigationInstruction[],
    query: string,
    covered: (origin: typeof origins[number], useHash: boolean) => boolean = () => false,
  ) {
    for (const origin of origins) {
      for (const useHash of [false, true]) {
        if (covered(origin, useHash)) continue;
        it(`a navigation from the ${origin} publishes the query ${source} and the fragment - useHash: ${useHash}`, async function () {
          const app = await startApp({ useHash });
          await app.router.load(['workspace/item/1', { component: 'panel', viewport: 'side' }], { queryParams: { q: '1' }, fragment: 'before' });

          const options = { queryParams: { q: '2' }, fragment: 'after' };
          assert.strictEqual(
            await (origin === 'context' ? app.workspace.router.load(fromContext, options) : app.router.load(fromRoot, options)),
            true,
          );

          const url = `${useHash ? '/#/' : ''}workspace/item/2+panel@side?${query}#after`;
          const node = app.item.node;
          assert.deepStrictEqual([node.queryParams.toString(), node.fragment], [query, 'after'], 'query and fragment handed to the item');
          assert.strictEqual(app.current.url, url, 'current route');
          assert.strictEqual(app.history.path.endsWith(url), true, `the address ${app.history.path} ends with ${url}`);

          await app.au.stop(true);
        });
      }
    }
  }

  describe('query and fragment given in the options are published (unchanged)', function () {
    publishesQueryAndFragment('given in the options', 'item/2', ['workspace/item/2', { component: 'panel', viewport: 'side' }], 'q=2');

    it('an object instruction from the context publishes the query generated from its parameters (unchanged)', async function () {
      const app = await startApp();
      await app.router.load(['workspace/item/1', { component: 'panel', viewport: 'side' }], { queryParams: { q: '1' }, fragment: 'before' });

      const options = { queryParams: { q: '2' }, fragment: 'after' };
      assert.strictEqual(await app.workspace.router.load({ component: 'item', params: { id: '2', sort: 'name' } }, options), true);

      const url = 'workspace/item/2+panel@side?q=2&sort=name#after';
      const node = app.item.node;
      assert.deepStrictEqual([node.queryParams.toString(), node.fragment], ['q=2&sort=name', 'after'], 'query and fragment handed to the item');
      assert.strictEqual(app.current.url, url, 'current route');
      assert.strictEqual(app.history.path.endsWith(url), true, `the address ${app.history.path} ends with ${url}`);

      await app.au.stop(true);
    });
  });

  describe('query generated from unconsumed parameters', function () {
    // `sort` is not a parameter of `item/:id`, so it belongs in the query string, next to the query from the options.
    // Only an object hands over such a parameter; a string is a path. From the context without useHash that is the
    // object instruction of the test above.
    publishesQueryAndFragment(
      'generated from unconsumed parameters',
      { component: 'item', params: { id: '2', sort: 'name' } },
      [{ component: 'workspace', children: [{ component: 'item', params: { id: '2', sort: 'name' } }] }, { component: 'panel', viewport: 'side' }],
      'q=2&sort=name',
      (origin, useHash) => origin === 'context' && !useHash,
    );

    for (const useHash of [false, true]) {
      it(`a navigation from the context publishes the query generated from the parameters of a child object and the fragment - useHash: ${useHash}`, async function () {
        const app = await startApp({ useHash });
        await app.router.load('workspace/item/1', { queryParams: { q: '1' }, fragment: 'before' });

        // `sort` is not a parameter of the path `detail` either. The route of a child object is resolved later than
        // that of the object itself, while the route tree is built, and its query is generated then.
        const options = { queryParams: { q: '2' }, fragment: 'after' };
        assert.strictEqual(
          await app.workspace.router.load({ component: 'item', params: { id: '2' }, children: [{ component: 'detail', params: { sort: 'name' } }] }, options),
          true,
        );

        const url = `${useHash ? '/#/' : ''}workspace/item/2/detail?q=2&sort=name#after`;
        assert.strictEqual(app.current.url, url, 'current route');
        assert.strictEqual(app.history.path.endsWith(url), true, `the address ${app.history.path} ends with ${url}`);
        assert.html.textContent(app.host, 'workspace item 2 detail');

        await app.au.stop(true);
      });
    }
  });

  describe('route tree', function () {
    for (const origin of origins) {
      it(`a navigation from the ${origin} hands the hooks a node of the route tree that becomes active`, async function () {
        const app = await startApp();
        await app.router.load(['workspace/item/1', { component: 'panel', viewport: 'side' }]);

        await (origin === 'context' ? app.workspace.router.load('item/2') : app.router.load(['workspace/item/2', { component: 'panel', viewport: 'side' }]));

        assert.strictEqual(app.item.node.root === app.router.routeTree.root, true, 'the root of the node is the root of router.routeTree');

        await app.au.stop(true);
      });

      it(`a rejected navigation from the ${origin} does not leave its query and fragment on the active route tree`, async function () {
        const app = await startApp();
        await app.router.load(['workspace/item/1', { component: 'panel', viewport: 'side' }], { queryParams: { q: '1' }, fragment: 'before' });
        app.guard.allowItem = false;

        const options = { queryParams: { q: '2' }, fragment: 'after' };
        assert.strictEqual(
          await (origin === 'context' ? app.workspace.router.load('item/2', options) : app.router.load(['workspace/item/2', { component: 'panel', viewport: 'side' }], options)),
          false,
        );

        const tree = app.router.routeTree;
        assert.deepStrictEqual([tree.queryParams.toString(), tree.fragment], ['q=1', 'before'], 'query and fragment of router.routeTree');
        assert.html.textContent(app.host, 'workspace item 1 panel');

        await app.au.stop(true);
      });
    }
  });
});
