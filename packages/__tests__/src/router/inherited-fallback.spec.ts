import { IRouter, Params, route, RouteType } from '@aurelia/router';
import { AppTask, customElement, IHistory } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation } from '@aurelia/testing';
import { start } from './_shared/create-fixture.js';

describe('router/inherited-fallback.spec.ts', function () {
  @customElement({ name: 'start-page', template: 'start' })
  class Start { }

  @customElement({ name: 'missing-page', template: 'not found' })
  class Missing { }

  @route({ path: 'shop', routes: [{ path: '', component: Start }] })
  @customElement({ name: 'shop-layout', template: 'shop <au-viewport></au-viewport>' })
  class Shop { }

  @route({ path: 'shop', routes: [{ path: 'start', component: Start }] })
  @customElement({ name: 'indexed-shop', template: 'shop <au-viewport></au-viewport>' })
  class IndexedShop { }

  @route({ path: 'area', routes: [Shop] })
  @customElement({ name: 'area-layout', template: 'area <au-viewport></au-viewport>' })
  class Area { }

  function at(path: string) {
    return AppTask.creating(IHistory, history => history.replaceState({}, '', path));
  }

  for (const [kind, fallback, path, id] of [
    ['route ID', 'missing-id', 'missing', 'missing-id'],
    ['path', 'missing', 'missing', undefined],
    ['second path (case-insensitive)', 'missing', ['first', 'Missing'], undefined],
    ['path with another ID', 'missing', 'missing', 'missing-id'],
  ] as const) {
    for (const nested of [false, true]) {
      it(`inherits a fallback by ${kind} below ${nested ? 'two layouts listed as classes' : 'a layout listed with component'}`, async function () {
        @route({
          routes: [
            nested ? Area : { component: Shop },
            { path: typeof path === 'string' ? path : [...path], ...(id === undefined ? {} : { id }), component: Missing },
          ],
          fallback,
        })
        @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const base = nested ? '/area/shop' : '/shop';
        const content = nested ? 'area shop' : 'shop';
        const { au, container, host } = await start({ appRoot: Root, registrations: [at(`${base}/unknown`)] });
        const router = container.get(IRouter);
        const history = container.get<MockBrowserHistoryLocation>(IHistory);
        try {
          assert.html.textContent(host, `${content} not found`, 'startup');
          assert.ok(history.path.endsWith(`${base}/unknown`), history.path);
          assert.strictEqual(await router.load(base), true);
          assert.html.textContent(host, `${content} start`);
          assert.strictEqual(await router.load(`${base}/absent`), true);
          assert.html.textContent(host, `${content} not found`, 'load');
          assert.ok(history.path.endsWith(`${base}/absent`), history.path);
        } finally {
          await au.stop(true);
        }
      });
    }
  }

  for (const [pathFirst, useEagerLoading, implicitId] of [
    [true, false, false],
    [false, false, false],
    [true, true, false],
    [true, false, true],
    [false, false, true],
  ] as const) {
    it(`uses the written fallback ID before a matching path (path first: ${pathFirst}, implicit ID: ${implicitId}, eager: ${useEagerLoading})`, async function () {
      const byId = { path: 'missing', id: 'reports', component: Missing };
      const byPath = { path: 'reports', ...(implicitId ? {} : { id: 'report-list' }), component: Start };
      @route({
        routes: [
          { component: useEagerLoading ? IndexedShop : Shop }, ...(pathFirst ? [byPath, byId] : [byId, byPath]),
        ],
        fallback: 'reports',
      })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { au, container, host } = await start({ appRoot: Root, useEagerLoading, registrations: [at('/unknown')] });
      try {
        assert.html.textContent(host, 'not found');
        assert.strictEqual(await container.get(IRouter).load('/shop/unknown'), true);
        assert.html.textContent(host, 'shop not found');
      } finally {
        await au.stop(true);
      }
    });
  }

  it('uses the parent fallback of each mount of the same layout class', async function () {
    @customElement({ name: 'private-page', template: 'private' })
    class Private { }

    @route({ routes: [Shop, { path: 'missing', component: Missing }], fallback: 'missing' })
    @customElement({ name: 'public-area', template: '<au-viewport></au-viewport>' })
    class PublicArea { }

    @route({ routes: [Shop, { path: 'missing', component: Private }], fallback: 'missing' })
    @customElement({ name: 'private-area', template: '<au-viewport></au-viewport>' })
    class PrivateArea { }

    @route({ routes: [{ path: 'public', component: PublicArea }, { path: 'private', component: PrivateArea }] })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host, container } = await start({ appRoot: Root, registrations: [at('/public/shop/unknown')] });
    try {
      assert.html.textContent(host, 'shop not found');
      assert.strictEqual(await container.get(IRouter).load('/private/shop/unknown'), true);
      assert.html.textContent(host, 'shop private');
    } finally {
      await au.stop(true);
    }
  });

  for (const fallback of [undefined, 'list']) {
    it(`keeps the viewport fallback local (root fallback: ${String(fallback)})`, async function () {
      @route({ path: 'list', routes: [{ path: ['', 'list'], component: Start }] })
      @customElement({ name: 'list-layout', template: 'list <au-viewport fallback="list"></au-viewport>' })
      class List { }

      @route({ routes: [List, { path: 'missing', id: 'list', component: Missing }], ...(fallback === undefined ? {} : { fallback }) })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { au, host } = await start({ appRoot: Root, registrations: [at('/list/unknown')] });
      try {
        assert.html.textContent(host, 'list start');
      } finally {
        await au.stop(true);
      }
    });
  }

  it('looks for a viewport fallback path in the layout when the eager recognizer is shared', async function () {
    @route({ path: ['shop', 'store'], routes: [{ path: 'list', id: 'list-id', component: Start }] })
    @customElement({ name: 'local-shop', template: 'shop <au-viewport fallback="list"></au-viewport>' })
    class LocalShop { }

    @route({ routes: [{ component: LocalShop }, { path: 'list', component: Missing }], fallback: 'list' })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, useEagerLoading: true, registrations: [at('/store/unknown')] });
    try {
      assert.html.textContent(host, 'shop start');
    } finally {
      await au.stop(true);
    }
  });

  for (const source of ['class', 'child config', 'callback', 'inherited'] as const) {
    it(`uses a fallback in the layout when the text also names a parent route (${source})`, async function () {
      @customElement({ name: 'home-page', template: 'local home' })
      class Home { }

      @route({
        path: 'shop',
        routes: [{ path: '', component: Start }, { path: 'home-page', component: Home }],
        ...(source === 'class' ? { fallback: 'home-page' } : source === 'callback' ? { fallback: () => 'home-page' } : {}),
      })
      @customElement({ name: 'local-shop', template: 'shop <au-viewport></au-viewport>' })
      class LocalShop { }

      @route({
        routes: [
          source === 'class' ? LocalShop : source === 'child config' ? { component: LocalShop, fallback: 'home-page' } : { component: LocalShop },
          { path: 'missing', id: 'home-page', component: Missing },
        ],
        fallback: 'home-page',
      })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { au, host } = await start({ appRoot: Root, registrations: [at('/shop/unknown')] });
      try {
        assert.html.textContent(host, 'shop local home');
      } finally {
        await au.stop(true);
      }
    });
  }

  it('does not treat an explicitly repeated fallback as inherited', async function () {
    @customElement({ name: 'home-page', template: 'local home' })
    class Home { }

    @route({ path: 'shop', routes: [{ path: '', component: Start }], fallback: 'home-page' })
    @customElement({ name: 'local-shop', template: 'shop <au-viewport></au-viewport>' })
    class LocalShop { }

    @route({
      routes: [{ component: LocalShop }, { path: 'missing', id: 'home-page', component: Missing }],
      fallback: 'home-page',
    })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [Home, at('/shop/unknown')] });
    try {
      assert.html.textContent(host, 'shop local home');
    } finally {
      await au.stop(true);
    }
  });

  it('preserves a fallback path that supplies a route parameter', async function () {
    @customElement({ name: 'error-page', template: 'error ${code}' })
    class ErrorPage {
      public code: string;
      public loading(params: Params) {
        this.code = params.code;
      }
    }

    @route({
      routes: [{ component: IndexedShop }, { path: 'errors/:code', component: ErrorPage }],
      fallback: 'errors/404',
    })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [at('/shop/unknown')] });
    try {
      assert.html.textContent(host, 'shop error 404');
    } finally {
      await au.stop(true);
    }
  });

  it('does not let an ancestor parameter route take a custom-element fallback', async function () {
    @route({
      routes: [{ component: Shop }, { path: ':slug', component: Start }],
      fallback: 'missing-page',
    })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [Missing, at('/shop/unknown')] });
    try {
      assert.html.textContent(host, 'shop not found');
    } finally {
      await au.stop(true);
    }
  });

  it('finds an inherited ID in the routes supplied by getRouteConfig', async function () {
    @customElement({ name: 'section-layout', template: 'section <au-viewport></au-viewport>' })
    class Section {
      public getRouteConfig() {
        return {
          routes: [Shop, { path: 'help', id: 'missing', component: Missing }],
          fallback: 'missing',
        };
      }
    }

    @route({ routes: [{ path: 'section', component: Section }] })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [at('/section/shop/unknown')] });
    try {
      assert.html.textContent(host, 'section shop not found');
    } finally {
      await au.stop(true);
    }
  });

  for (const useEagerLoading of [false, true]) {
    it(`keeps an explicit fallback from getRouteConfig local (eager: ${useEagerLoading})`, async function () {
      @customElement({ name: 'hook-shop', template: 'shop <au-viewport></au-viewport>' })
      class HookShop {
        public getRouteConfig() {
          return {
            routes: [{ path: useEagerLoading ? 'start' : '', component: Start }],
            fallback: 'missing-page',
          };
        }
      }

      @route({
        routes: [{ path: 'shop', component: HookShop }, { path: 'other', id: 'missing-page', component: Start }],
        fallback: 'missing-page',
      })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { au, host } = await start({ appRoot: Root, useEagerLoading, registrations: [Missing, at('/shop/unknown')] });
      try {
        assert.html.textContent(host, 'shop not found');
      } finally {
        await au.stop(true);
      }
    });

    it(`finds an inherited fallback in an imported route (eager: ${useEagerLoading})`, async function () {
      @route({
        routes: [
          { path: 'shop', component: (() => Promise.resolve({ default: useEagerLoading ? IndexedShop : Shop })) as unknown as RouteType },
          { path: ['first', 'missing'], component: (() => import('./_shared/inherited-fallback-page.js')) as unknown as RouteType },
          { path: ':slug', component: Start },
        ],
        fallback: 'missing',
      })
      @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { au, host } = await start({ appRoot: Root, useEagerLoading, registrations: [at('/shop/unknown')] });
      try {
        assert.html.textContent(host, 'shop not found');
      } finally {
        await au.stop(true);
      }
    });
  }
});
