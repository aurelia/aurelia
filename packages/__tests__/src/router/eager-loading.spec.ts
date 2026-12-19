import { resolve } from '@aurelia/kernel';
import { IChildRouteConfig, IContextRouter, IRouter, IRouteViewModel, Params, route, RouteNode, RouteType } from '@aurelia/router';
import { CustomElement, customElement, ILocation } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation } from '@aurelia/testing';
import { start } from './_shared/create-fixture.js';
import { tasksSettled } from '@aurelia/runtime';

/**
 * These tests assert the specific utilities satisfied by the eager loading in the router.
 */
describe('router/eager-loading.spec.ts', function () {
  const useEagerLoading = true;

  // issue #2273
  it('enables navigating to parent/child route when parent is configured with paths: ["parent", "parent/:id"]', async function () {

    @route('child/:id')
    @customElement({ name: 'chi-ld', template: 'child ${id}' })
    class Child implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route({ id: 'parent', path: ['parent', 'parent/:id'], routes: [Child] })
    @customElement({ name: 'par-ent', template: 'parent ${id} <au-viewport></au-viewport>' })
    class Parent implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route({ routes: [Parent] })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, container, host } = await start({ appRoot: Root, useEagerLoading });
    const router = container.get(IRouter);

    assert.html.textContent(host, '', 'init');

    await router.load('parent/child/123');
    assert.html.textContent(host, 'parent child 123', 'after navigation to parent/child route');

    await router.load('parent/456/child/789');
    assert.html.textContent(host, 'parent 456 child 789', 'after navigation to parent/456/child/789 route');

    await au.stop(true);
  });

  // issue #2273
  it('enables navigating to parent/child route when parent is configured with paths: ["parent/:id?"]', async function () {

    @route('child/:id')
    @customElement({ name: 'chi-ld', template: 'child ${id}' })
    class Child implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route({ id: 'parent', path: ['parent/:id?'], routes: [Child] })
    @customElement({ name: 'par-ent', template: 'parent ${id} <au-viewport></au-viewport>' })
    class Parent implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route({ routes: [Parent] })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, container, host } = await start({ appRoot: Root, useEagerLoading });
    const router = container.get(IRouter);

    assert.html.textContent(host, '', 'init');

    await router.load('parent/child/123');
    assert.html.textContent(host, 'parent child 123', 'after navigation to parent/child route');

    await router.load('parent/456/child/789');
    assert.html.textContent(host, 'parent 456 child 789', 'after navigation to parent/456/child/789 route');

    await au.stop(true);
  });

  it('enables navigating to parent/child1@vp1+child2@vp2 route when parent is configured with multiple viewports', async function () {

    @route('child1/:id')
    @customElement({ name: 'chi-ld-one', template: 'child1 ${id}' })
    class Child1 implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route('child2/:id')
    @customElement({ name: 'chi-ld-two', template: 'child2 ${id}' })
    class Child2 implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route({
      id: 'parent', path: 'parent/:id?',
      routes: [Child1, Child2],
    })
    @customElement({ name: 'par-ent', template: 'parent ${id} <au-viewport name="vp1"></au-viewport> <au-viewport name="vp2"></au-viewport>' })
    class Parent implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route({ routes: [Parent] })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, container, host } = await start({ appRoot: Root, useEagerLoading });
    const router = container.get(IRouter);

    assert.html.textContent(host, '', 'init');

    // An object names its routes by their ids; a route without an id of its own has its first path as its id.
    await router.load({ component: 'parent', children: [{ component: 'child1/:id', params: { id: '123' } }, { component: 'child2/:id', params: { id: '456' } }] });
    assert.html.textContent(host, 'parent child1 123 child2 456', 'round#1');

    await router.load({ component: 'parent', params: { id: '789' }, children: [{ component: 'child1/:id', params: { id: '321' }, viewport: 'vp2' }, { component: 'child2/:id', params: { id: '654' }, viewport: 'vp1' }] });
    assert.html.textContent(host, 'parent 789 child2 654 child1 321', 'round#2');

    await au.stop(true);
  });

  it('enables navigating to parent/child/grandchild route when ancestors are configured with paths: ["ancestor/:id?"]', async function () {
    @route('grandchild/:id?')
    @customElement({ name: 'grand-child', template: 'grandchild ${id}' })
    class GrandChild implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route({ path: 'child/:id?', routes: [GrandChild] })
    @customElement({ name: 'chi-ld', template: 'child ${id} <au-viewport></au-viewport>' })
    class Child implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route({ id: 'parent', path: 'parent/:id?', routes: [Child] })
    @customElement({ name: 'par-ent', template: 'parent ${id} <au-viewport></au-viewport>' })
    class Parent implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route({ routes: [Parent] })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, container, host } = await start({ appRoot: Root, useEagerLoading });
    const router = container.get(IRouter);

    assert.html.textContent(host, '', 'init');

    await router.load('parent/child/grandchild');
    assert.html.textContent(host, 'parent child grandchild', 'after navigation to parent/child/grandchild route');

    await router.load('parent/child/grandchild/789');
    assert.html.textContent(host, 'parent child grandchild 789', 'after navigation to parent/child/grandchild/789 route');

    await router.load('parent/child/456/grandchild');
    assert.html.textContent(host, 'parent child 456 grandchild', 'after navigation to parent/child/456/grandchild route');

    await router.load('parent/child/456/grandchild/789');
    assert.html.textContent(host, 'parent child 456 grandchild 789', 'after navigation to parent/child/456/grandchild/789 route');

    await router.load('parent/123/child/grandchild');
    assert.html.textContent(host, 'parent 123 child grandchild', 'after navigation to parent/123/child/grandchild route');

    await router.load('parent/123/child/grandchild/789');
    assert.html.textContent(host, 'parent 123 child grandchild 789', 'after navigation to parent/123/child/grandchild/789 route');

    await router.load('parent/123/child/456/grandchild');
    assert.html.textContent(host, 'parent 123 child 456 grandchild', 'after navigation to parent/123/child/456/grandchild route');

    await router.load('parent/123/child/456/grandchild/789');
    assert.html.textContent(host, 'parent 123 child 456 grandchild 789', 'after navigation to parent/123/child/456/grandchild/789 route');

    await au.stop(true);
  });

  it('enables multi-level navigation with sibling viewports', async function () {

    @route('grandchild-one/:id?')
    @customElement({ name: 'grandchild-one', template: 'grandchild-one ${id}' })
    class GrandchildOne implements IRouteViewModel {
      public id: string = '';
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id ?? '';
      }
    }

    @route('grandchild-two/:id?')
    @customElement({ name: 'grandchild-two', template: 'grandchild-two ${id}' })
    class GrandchildTwo implements IRouteViewModel {
      public id: string = '';
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id ?? '';
      }
    }

    @route({ path: 'child-one/:id?', routes: [GrandchildOne, GrandchildTwo] })
    @customElement({ name: 'child-one', template: 'child-one ${id} <au-viewport name="vp1"></au-viewport> <au-viewport name="vp2"></au-viewport>' })
    class ChildOne implements IRouteViewModel {
      public id: string = '';
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id ?? '';
      }
    }

    @route({ path: 'child-two/:id?', routes: [GrandchildOne, GrandchildTwo] })
    @customElement({ name: 'child-two', template: 'child-two ${id} <au-viewport name="vp1"></au-viewport> <au-viewport name="vp2"></au-viewport>' })
    class ChildTwo implements IRouteViewModel {
      public id: string = '';
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id ?? '';
      }
    }

    @route({ id: 'parent', path: 'parent/:id?', routes: [ChildOne, ChildTwo] })
    @customElement({ name: 'parent-host', template: 'parent ${id} <au-viewport name="vp1"></au-viewport> <au-viewport name="vp2"></au-viewport>' })
    class Parent implements IRouteViewModel {
      public id: string = '';
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id ?? '';
      }
    }

    @route({ routes: [Parent] })
    @customElement({ name: 'root-host', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, container, host } = await start({ appRoot: Root, useEagerLoading });
    const router = container.get(IRouter);

    assert.html.textContent(host, '', 'init');

    // An object names its routes by their ids. A route without an id of its own has its first path as its id, and
    // params gives the values of its parameters.
    await router.load({ component: 'parent', children: [{ component: 'child-one/:id?', children: ['grandchild-one/:id?', 'grandchild-two/:id?'] }, { component: 'child-two/:id?', children: ['grandchild-one/:id?', 'grandchild-two/:id?'] }] });
    assert.html.textContent(host, 'parent child-one grandchild-one grandchild-two child-two grandchild-one grandchild-two', 'round#1 optional parameters omitted');

    await router.load({ component: 'parent', params: { id: 'alpha' }, children: [{ component: 'child-two/:id?', params: { id: 'beta' }, viewport: 'vp1', children: [{ component: 'grandchild-one/:id?', params: { id: '111' }, viewport: 'vp2' }, { component: 'grandchild-two/:id?', params: { id: '222' }, viewport: 'vp1' }] }, { component: 'child-one/:id?', params: { id: 'gamma' }, viewport: 'vp2', children: [{ component: 'grandchild-one/:id?', params: { id: '333' }, viewport: 'vp2' }, { component: 'grandchild-two/:id?', params: { id: '444' }, viewport: 'vp1' }] }] });
    assert.html.textContent(host, 'parent alpha child-two beta grandchild-two 222 grandchild-one 111 child-one gamma grandchild-two 444 grandchild-one 333', 'round#2 children swapped between viewports');

    await router.load({ component: 'parent', children: [{ component: 'child-two/:id?', children: [{ component: 'grandchild-one/:id?', params: { id: '777' } }, 'grandchild-two/:id?'] }, { component: 'child-one/:id?', params: { id: 'delta' }, children: ['grandchild-two/:id?', { component: 'grandchild-one/:id?', params: { id: '888' } }] }] });
    assert.html.textContent(host, 'parent child-two grandchild-one 777 grandchild-two child-one delta grandchild-two grandchild-one 888', 'round#3 mixed optional params');

    await au.stop(true);
  });

  describe('default viewport content', function () {
    it('renders default component immediately when using default attribute on viewport', async function () {
      @customElement({ name: 'ce-one', template: 'ce1' })
      class CeOne { }

      @customElement({ name: 'ce-two', template: 'ce2' })
      class CeTwo { }

      @route({
        routes: [
          { path: 'ce-one', component: CeOne },
          { path: 'ce-two', component: CeTwo },
        ]
      })
      @customElement({
        name: 'ro-ot',
        template: '<au-viewport default="ce-one"></au-viewport>'
      })
      class Root { }

      const { au, container, host } = await start({ appRoot: Root, useEagerLoading });
      const router = container.get(IRouter);

      await tasksSettled();
      assert.html.textContent(host, 'ce1', 'initial - default component loaded');

      await router.load('ce-two');
      await tasksSettled();
      assert.html.textContent(host, 'ce2', 'after navigation to ce-two');

      await router.load('ce-one');
      await tasksSettled();
      assert.html.textContent(host, 'ce1', 'after navigation back to ce-one');

      await au.stop(true);
    });

    it('renders nested default components in hierarchical routing', async function () {
      @customElement({ name: 'gc-1', template: 'gc1' })
      class GC1 { }

      @route({
        routes: [
          { path: 'gc-1', component: GC1 },
        ]
      })
      @customElement({ name: 'c-1', template: 'c1 <au-viewport default="gc-1"></au-viewport>' })
      class C1 { }

      @route({
        routes: [
          { path: 'c1', component: C1 },
        ]
      })
      @customElement({ name: 'ro-ot', template: '<au-viewport default="c1"></au-viewport>' })
      class Root { }

      const { au, host } = await start({ appRoot: Root, useEagerLoading });

      await tasksSettled();
      assert.html.textContent(host, 'c1 gc1', 'initial - nested defaults loaded');

      await au.stop(true);
    });

    it('renders default components in sibling viewports', async function () {
      @customElement({ name: 'ce-one', template: 'ce1' })
      class CeOne { }

      @customElement({ name: 'ce-two', template: 'ce2' })
      class CeTwo { }

      @route({
        routes: [
          { path: 'ce-one', component: CeOne },
          { path: 'ce-two', component: CeTwo },
        ]
      })
      @customElement({
        name: 'ro-ot',
        template: '<au-viewport name="vp1" default="ce-one"></au-viewport> <au-viewport name="vp2" default="ce-two"></au-viewport>'
      })
      class Root { }

      const { au, host } = await start({ appRoot: Root, useEagerLoading });

      await tasksSettled();
      assert.html.textContent(host, 'ce1 ce2', 'initial - both defaults loaded');

      await au.stop(true);
    });
  });

  it('href navigation works with ancestor paths using ../ prefix', async function () {
    @customElement({ name: 'l-21', template: 'l21 <a href="../../l12"></a>' })
    class L21 { }

    @customElement({ name: 'l-22', template: 'l22 <a href="../../l11"></a>' })
    class L22 { }

    @route({
      routes: [
        { path: 'l21', component: L21 },
      ]
    })
    @customElement({ name: 'l-11', template: 'l11 <au-viewport default="l21"></au-viewport>' })
    class L11 { }

    @route({
      routes: [
        { path: 'l22', component: L22 },
      ]
    })
    @customElement({ name: 'l-12', template: 'l12 <au-viewport default="l22"></au-viewport>' })
    class L12 { }

    @route({
      routes: [
        { path: 'l11', component: L11 },
        { path: 'l12', component: L12 },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport default="l11"></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, useEagerLoading });
    await tasksSettled();

    assert.html.textContent(host, 'l11 l21', 'initial - eager loaded with defaults');

    host.querySelector('a')!.click();
    await tasksSettled();
    assert.html.textContent(host, 'l12 l22', 'after clicking link to l12');

    host.querySelector('a')!.click();
    await tasksSettled();
    assert.html.textContent(host, 'l11 l21', 'after clicking link back to l11');

    await au.stop(true);
  });

  it('opens a route that has a parameter and child routes on its own', async function () {
    @customElement({ name: 'tasks-page', template: 'tasks' })
    class Tasks { }

    @route({ routes: [{ path: 'tasks', component: Tasks }] })
    @customElement({ name: 'project-layout', template: 'project ${id} <au-viewport></au-viewport>' })
    class Project implements IRouteViewModel {
      public id: string | undefined;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id = params.id;
      }
    }

    @route({ routes: [{ path: 'project/:id', component: Project }] })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class App { }

    const { au, container, host } = await start({ appRoot: App, useEagerLoading });
    const router = container.get(IRouter);

    // the address ends at the project: the lookup of the empty path below it finds nothing, and its viewport
    // stays empty
    assert.strictEqual(await router.load('project/7'), true);
    assert.html.textContent(host, 'project 7', 'project on its own');

    assert.strictEqual(await router.load('project/7/tasks'), true);
    assert.html.textContent(host, 'project 7 tasks', 'project with a page');

    assert.strictEqual(await router.load('project/8'), true);
    assert.html.textContent(host, 'project 8', 'another project on its own');

    await au.stop(true);
  });

  // A section of an app with pages of its own. With eager loading all routes share one route table, in which a name
  // that is resolved below the section is looked up starting from the section itself.
  describe('name that the parent route does not have', function () {
    const notFoundAtWorkspace = (name: string) =>
      new RegExp(`AUR3401: Neither the route '${name}' matched any configured route at 'app-root/workspace-layout'`);

    type Setup = {
      /** Added to the route configuration of the root. */
      root?: { fallback: string };
      /** Added to the route configuration of the workspace. */
      workspace?: { fallback: string };
      /** The route of the workspace, as the root configures it. */
      workspaceRoute?: (component: RouteType) => IChildRouteConfig;
    };

    async function startAtItems({ root, workspace, workspaceRoute = component => ({ path: 'workspace', component }) }: Setup = {}) {
      @customElement({ name: 'home-page', template: 'home' })
      class Home { }
      @customElement({ name: 'reports-page', template: 'reports' })
      class Reports { }
      @customElement({ name: 'not-found-page', template: 'not found' })
      class NotFound { }
      @customElement({ name: 'items-page', template: 'items' })
      class Items {
        public readonly contextRouter: IContextRouter = resolve(IContextRouter);
      }
      @customElement({ name: 'settings-page', template: 'settings' })
      class Settings { }
      @customElement({ name: 'missing-page', template: 'missing' })
      class Missing { }

      @route({
        routes: [
          { path: 'items', component: Items },
          { path: 'settings', component: Settings },
          { path: 'missing', component: Missing },
        ],
        ...workspace,
      })
      @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
      class Workspace { }

      @route({
        routes: [
          { path: 'home', component: Home },
          { path: 'reports', component: Reports },
          workspaceRoute(Workspace),
          { path: 'not-found', component: NotFound },
        ],
        ...root,
      })
      @customElement({ name: 'app-root', template: '<au-viewport default="home"></au-viewport>' })
      class App { }

      const { au, container, host } = await start({ appRoot: App, useEagerLoading });
      const router = container.get(IRouter);
      const location = container.get(ILocation) as unknown as MockBrowserHistoryLocation;

      assert.strictEqual(await router.load('workspace/items'), true);
      const items = CustomElement.for<Items>(host.querySelector('items-page')!).viewModel;
      const assertAtItems = (message: string) => {
        assert.html.textContent(host, 'workspace items', `${message} - page`);
        assert.match(location.path, /\/workspace\/items$/, `${message} - address`);
      };
      assertAtItems('start');

      return { au, host, router, location, items, assertAtItems };
    }

    for (const name of ['nowhere', 'reports']) {
      const owner = name === 'reports' ? 'only the root has' : 'no route has';

      it(`rejects a name that ${owner}, written as '../${name}' in a page, and stays on the page`, async function () {
        const { au, host, items, assertAtItems } = await startAtItems();

        await assert.rejects(() => items.contextRouter.load(`../${name}`), notFoundAtWorkspace(name));
        assertAtItems('first attempt');

        await assert.rejects(() => items.contextRouter.load(`../${name}`), notFoundAtWorkspace(name));
        assertAtItems('second attempt');

        assert.strictEqual(await items.contextRouter.load('../settings'), true);
        assert.html.textContent(host, 'workspace settings', 'a sibling page still opens');

        await au.stop(true);
      });

      it(`rejects an address that ends with a name that ${owner}, 'workspace/${name}', and stays on the page`, async function () {
        const { au, host, router, items, assertAtItems } = await startAtItems();

        await assert.rejects(() => router.load(`workspace/${name}`), notFoundAtWorkspace(name));
        assertAtItems('address');

        // the route table remembers the routes of an address that it has looked up; the answer for the name below
        // the workspace must not depend on that
        await assert.rejects(() => items.contextRouter.load(`../${name}`), notFoundAtWorkspace(name));
        assertAtItems('page');

        assert.strictEqual(await router.load('workspace/settings'), true);
        assert.html.textContent(host, 'workspace settings', 'a sibling page still opens');

        await au.stop(true);
      });
    }

    it('rejects a name that no route has when more of a path follows it', async function () {
      const { au, router, items, assertAtItems } = await startAtItems();

      await assert.rejects(() => items.contextRouter.load('../nowhere/settings'), notFoundAtWorkspace('nowhere/settings'));
      assertAtItems('page');

      await assert.rejects(() => router.load('workspace/nowhere/settings'), notFoundAtWorkspace('nowhere/settings'));
      assertAtItems('address');

      await au.stop(true);
    });

    for (const [owner, setup, page] of [
      ['the parent', { workspace: { fallback: 'missing' } }, 'workspace missing'],
      ['the root, inherited by the parent', { root: { fallback: 'not-found' } }, 'workspace not found'],
    ] as const) {
      it(`shows the fallback of ${owner} for a name that no route has`, async function () {
        const { au, host, router, location, items } = await startAtItems(setup);

        assert.strictEqual(await items.contextRouter.load('../nowhere'), true);
        assert.html.textContent(host, page, 'written in a page - page');
        assert.match(location.path, /\/workspace\/nowhere$/, 'written in a page - address');

        assert.strictEqual(await router.load('workspace/items'), true);
        assert.html.textContent(host, 'workspace items', 'back at the items page');

        assert.strictEqual(await router.load('workspace/elsewhere'), true);
        assert.html.textContent(host, page, 'address - page');
        assert.match(location.path, /\/workspace\/elsewhere$/, 'address - address');

        await au.stop(true);
      });
    }

    // The fallback page shows where the name was looked up: directly in the one workspace, in each of these shapes.
    for (const [shape, workspaceRoute] of [
      [
        // stand-in for `component: () => import('./workspace-layout')`
        'is imported lazily',
        (component: RouteType): IChildRouteConfig => ({ path: 'workspace', component: (() => Promise.resolve({ default: component })) as unknown as RouteType }),
      ],
      [
        // the name fits the parameter of the second path, but that path is the workspace itself and not a page of it
        'has a second path with a parameter',
        (component: RouteType): IChildRouteConfig => ({ path: ['workspace', 'workspace/:id'], component }),
      ],
    ] as const) {
      it(`shows the fallback of a parent that ${shape} for a name that no route has`, async function () {
        const { au, host, location, items } = await startAtItems({ workspace: { fallback: 'missing' }, workspaceRoute });

        assert.strictEqual(await items.contextRouter.load('../nowhere'), true);
        assert.html.textContent(host, 'workspace missing', 'page');
        assert.match(location.path, /\/workspace\/nowhere$/, 'address');

        await au.stop(true);
      });
    }
  });

});
