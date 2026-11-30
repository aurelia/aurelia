import { IRouteContext, IRouter, IRouterEvents, IRouteViewModel, LegacyUrlSyntax, LoadCustomAttribute, NavigationInstruction, Params, route, RouteNode, RouterConfiguration, RouteType } from '@aurelia/router';
import { Aurelia, CustomAttribute, CustomElement, customElement, ILocation, INode, IWindow } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { start } from '../_shared/create-fixture.js';
import { ILogEvent, ISink, LogLevel, Registration, resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { TestRouterConfiguration } from '../_shared/configuration.js';

describe('router/resources/load.spec.ts', function () {

  describe('lazy component links', function () {
    function deferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (reason: unknown) => void;
      const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
      return { promise, resolve, reject };
    }

    function createApp({ synchronous = false, initialType = false } = {}) {
      @customElement({ name: 'link-home', template: 'home' })
      class Home { }
      @customElement({ name: 'report-page', template: 'reports' })
      class Reports { }

      const entered = deferred<void>();
      const chunk = deferred<{ default: typeof Reports }>();
      const calls = { reports: 0 };
      @route({ routes: [
        { path: '', redirectTo: 'home' },
        { id: 'home', path: 'home', component: Home },
        { id: 'reports-id', path: 'reports', component: (() => {
          ++calls.reports;
          entered.resolve();
          return synchronous ? Reports : chunk.promise;
        }) as unknown as RouteType },
      ] })
      @customElement({
        name: 'lazy-link-root',
        template: '<a if.bind="show" load.bind="target"></a><au-viewport></au-viewport>',
      })
      class Root {
        public show = true;
        public target: NavigationInstruction = initialType ? Reports : 'home';
      }

      const ctx = TestContext.create();
      ctx.container.register(TestRouterConfiguration.for(LogLevel.fatal), RouterConfiguration.customize({ activeClass: 'selected' }));
      const au = new Aurelia(ctx.container);
      const host = ctx.createElement('div');
      const root = new Root();
      au.app({ component: root, host });
      return { au, host, root, Reports, calls, chunk, entered };
    }

    it('keeps path, route-id and structured child links synchronous without importing their component', async function () {
      const app = createApp();
      await app.au.start();
      const anchor = app.host.querySelector('a')!;
      const load = CustomAttribute.for(anchor, 'load').viewModel as LoadCustomAttribute;
      try {
        for (const [target, suffix] of [
          ['reports', '/reports'],
          [{ component: 'reports-id' }, '/reports'],
          [{ component: 'reports-id', children: ['details'] }, '/reports/details'],
        ] as const) {
          app.root.target = target;
          await tasksSettled();
          assert.strictEqual(load.attaching(), void 0, 'known paths do not create a pending link operation');
          assert.strictEqual(anchor.getAttribute('href')!.endsWith(suffix), true, suffix);
          assert.strictEqual(app.calls.reports, 0, 'formatting the child instruction does not load its parent');
        }
      } finally {
        await app.au.stop(true);
      }
    });

    it('publishes a synchronous factory and its cached type without a pending operation', async function () {
      const app = createApp({ synchronous: true });
      await app.au.start();
      const anchor = app.host.querySelector('a')!;
      const load = CustomAttribute.for(anchor, 'load').viewModel as LoadCustomAttribute;
      try {
        for (const target of [app.Reports, 'home', app.Reports]) {
          app.root.target = target;
          await tasksSettled();
          assert.strictEqual(load.attaching(), void 0);
          assert.strictEqual(anchor.getAttribute('href')!.endsWith(target === 'home' ? '/home' : '/reports'), true);
        }
        assert.strictEqual(app.calls.reports, 1, 'later type links reuse the resolved configuration');
      } finally {
        await app.au.stop(true);
      }
    });

    it('resolves component arrays for multiple viewports and preserves string-array serialization', async function () {
      @customElement({ name: 'report-page', template: 'reports' })
      class Reports { }
      @customElement({ name: 'summary-page', template: 'summary' })
      class Summary { }
      let calls = 0;
      @route({ routes: [
        { path: 'reports', component: (() => { ++calls; return Promise.resolve({ default: Reports }); }) as unknown as RouteType },
        { path: 'summary', component: Summary },
      ] })
      @customElement({
        name: 'multi-link-root',
        template: '<a load.bind="target"></a><au-viewport default.bind="null"></au-viewport><au-viewport default.bind="null"></au-viewport>',
      })
      class Root { public target: readonly NavigationInstruction[] = [Reports, Summary]; }

      const { au, host, container, rootVm } = await start({ appRoot: Root });
      const anchor = host.querySelector('a')!;
      const load = CustomAttribute.for(anchor, 'load').viewModel as LoadCustomAttribute;
      try {
        assert.strictEqual(anchor.getAttribute('href')!.endsWith('/reports'), true);
        assert.strictEqual(calls, 1);
        const navigated = new Promise<void>(resolve => {
          const sub = container.get(IRouterEvents).subscribe('au:router:navigation-end', () => { sub.dispose(); resolve(); });
        });
        anchor.click();
        await navigated;
        assert.deepStrictEqual(Array.from(host.querySelectorAll('au-viewport'), viewport => viewport.textContent), ['reports', 'summary']);

        // String members are paths and are written as authored, the first of them as the
        // href; only component mappings need the new asynchronous discovery path.
        for (const [target, suffix] of [
          [['reports', 'summary'], '/reports'],
          [['reports@main', 'summary@side'], '/reports@main'],
        ] as const) {
          rootVm.target = target;
          await tasksSettled();
          assert.strictEqual(load.attaching(), void 0);
          assert.strictEqual(anchor.getAttribute('href')!.endsWith(suffix), true, suffix);
          assert.strictEqual(calls, 1);
        }
      } finally {
        await au.stop(true);
      }
    });

    for (const completion of ['resolve', 'reject'] as const) {
      it(`keeps the newer route-id link when a pending type mapping later ${completion}s`, async function () {
        const app = createApp();
        await app.au.start();
        const anchor = app.host.querySelector('a')!;
        const load = CustomAttribute.for(anchor, 'load').viewModel as LoadCustomAttribute;
        try {
          app.root.target = app.Reports;
          await tasksSettled();
          // The module promise is outside the scheduler. Observe the resource's
          // lifecycle boundary explicitly rather than treating tasksSettled as an import barrier.
          const pending = load.attaching();
          assert.instanceOf(pending, Promise);
          const outcome = Promise.resolve(pending).then(() => void 0, error => error);
          assert.strictEqual(anchor.hasAttribute('href'), false, 'an unknown mapping must not publish the element name');

          app.root.target = { component: 'home' };
          await tasksSettled();
          const href = anchor.getAttribute('href');
          assert.strictEqual(href!.endsWith('/home'), true);
          if (completion === 'resolve') app.chunk.resolve({ default: app.Reports });
          else app.chunk.reject(new Error('superseded report chunk failed'));
          assert.strictEqual(await outcome, void 0, 'the superseded operation no longer owns a visible link');
          assert.strictEqual(anchor.getAttribute('href'), href);
        } finally {
          app.chunk.resolve({ default: app.Reports });
          await app.au.stop(true);
        }
      });
    }

    it('does not publish into a removed link when its component mapping resolves', async function () {
      const app = createApp();
      await app.au.start();
      const anchor = app.host.querySelector('a')!;
      const load = CustomAttribute.for(anchor, 'load').viewModel as LoadCustomAttribute;
      try {
        app.root.target = app.Reports;
        await tasksSettled();
        const pending = load.attaching();
        assert.instanceOf(pending, Promise);
        app.root.show = false;
        await tasksSettled();
        assert.strictEqual(app.host.querySelector('a'), null);

        app.chunk.resolve({ default: app.Reports });
        await pending;
        assert.strictEqual(anchor.hasAttribute('href'), false, 'unbinding retired publication to the old element');

        app.root.target = 'home';
        app.root.show = true;
        await tasksSettled();
        assert.strictEqual(app.host.querySelector('a')!.getAttribute('href')!.endsWith('/home'), true);
      } finally {
        app.chunk.resolve({ default: app.Reports });
        await app.au.stop(true);
      }
    });

    it('handles a component mapping failure after a bound link changes', async function () {
      const app = createApp();
      await app.au.start();
      const anchor = app.host.querySelector('a')!;
      const unhandled: unknown[] = [];
      const onNode = (reason: unknown): void => { unhandled.push(reason); };
      const onBrowser = (event: PromiseRejectionEvent): void => { unhandled.push(event.reason); event.preventDefault(); };
      const isNode = typeof process !== 'undefined' && typeof process.on === 'function';
      if (isNode) process.on('unhandledRejection', onNode);
      else addEventListener('unhandledrejection', onBrowser);
      try {
        // No lifecycle awaits a change made after binding, so the link must own the failed import.
        app.root.target = app.Reports;
        await tasksSettled();
        app.chunk.reject(new Error('changed report chunk failed'));
        // Unhandled rejections are reported on a later host turn.
        await new Promise(resolve => setTimeout(resolve, 50));
        assert.deepStrictEqual(unhandled, []);
        assert.strictEqual(anchor.hasAttribute('href'), false, 'a failed mapping publishes no URL');

        app.root.target = 'home';
        await tasksSettled();
        assert.strictEqual(anchor.getAttribute('href')!.endsWith('/home'), true, 'the link remains usable');
      } finally {
        if (isNode) process.off('unhandledRejection', onNode);
        else removeEventListener('unhandledrejection', onBrowser);
        await app.au.stop(true);
      }
    });

    it('reports an initial component mapping failure through application startup', async function () {
      const app = createApp({ initialType: true });
      const failure = new Error('initial report chunk failed');
      const outcome = Promise.resolve(app.au.start()).then(() => void 0, error => error);
      await app.entered.promise;
      app.chunk.reject(failure);
      assert.strictEqual(await outcome, failure, 'the lifecycle owner receives the failed mapping');
      assert.strictEqual(app.host.querySelector('a')?.hasAttribute('href') ?? false, false);
      // A failed root activation is terminal. Teardown must retain that error,
      // rather than inventing recovery solely for this fixture.
      await assert.rejects(async () => { await app.au.stop(true); }, error => error === failure);
    });

    it('waits for type-link discovery after a direct route import finishes', async function () {
      @customElement({ name: 'link-home', template: 'home' })
      class Home { }
      @customElement({ name: 'settings-page', template: 'settings' })
      class Settings { }
      @customElement({ name: 'report-page', template: 'reports' })
      class Reports { }
      const settings = deferred<{ default: typeof Settings }>();
      const reports = deferred<{ default: typeof Reports }>();
      const reportRequested = deferred<void>();
      let reportCalls = 0;
      @route({ routes: [
        { path: '', component: Home },
        // Existing applications can mix direct imports with deferred factories.
        { path: 'settings', component: settings.promise },
        { path: 'reports', component: (() => {
          ++reportCalls;
          reportRequested.resolve();
          return reports.promise;
        }) as unknown as RouteType },
      ] })
      @customElement({ name: 'mixed-import-link-root', template: '<a ref="link" load.bind="target"></a><au-viewport></au-viewport>' })
      class Root {
        public readonly target = Reports;
        public link!: HTMLAnchorElement;
      }
      const ctx = TestContext.create();
      ctx.container.register(TestRouterConfiguration.for(LogLevel.fatal), RouterConfiguration);
      const au = new Aurelia(ctx.container);
      const root = new Root();
      const host = ctx.createElement('div');
      au.app({ component: root, host });
      let started = false;
      const startup = Promise.resolve(au.start()).then(() => { started = true; });
      try {
        assert.strictEqual(reportCalls, 0, 'binding waits for the existing direct import');
        assert.strictEqual(root.link.hasAttribute('href'), false);
        settings.resolve({ default: Settings });
        await reportRequested.promise;
        // Let unrelated startup work drain. The lazy factory is the only work
        // still held, and attaching must return that second asynchronous step.
        await new Promise(resolve => setTimeout(resolve, 0));
        assert.strictEqual(started, false);
        assert.strictEqual(root.link.hasAttribute('href'), false);

        reports.resolve({ default: Reports });
        await startup;
        assert.strictEqual(root.link.getAttribute('href')!.endsWith('/reports'), true);
        assert.html.textContent(host, 'home');
      } finally {
        settings.resolve({ default: Settings });
        reports.resolve({ default: Reports });
        await startup;
        await au.stop(true);
      }
    });
  });

  function assertAnchors(anchors: HTMLAnchorElement[] | NodeListOf<HTMLAnchorElement>, expected: { href: string; active?: boolean }[], message: string = '', assertActive: boolean = true): void {
    const len = anchors.length;
    assert.strictEqual(len, expected.length, `${message} length`);
    for (let i = 0; i < len; i++) {
      const anchor = anchors[i];
      const item = expected[i];
      assert.strictEqual(anchor.href.endsWith(item.href), true, `${message} - #${i} href - actual: ${anchor.href} - expected: ${item.href}`);
      if (!assertActive) continue;
      assert.strictEqual(anchor.classList.contains('active'), !!item.active, `${message} - #${i} active`);
    }
  }

  it('active status works correctly', async function () {
    @customElement({ name: 'fo-o', template: '' })
    class Foo { }

    @route({
      routes: [
        { id: 'foo', path: 'foo/:id', component: Foo }
      ]
    })
    @customElement({
      name: 'ro-ot',
      template: `
    <a load="route:foo; params.bind:{id: 1}; active.bind:active1" active.class="active1"></a>
    <a load="path:foo/2; active.bind:active2" active.class="active2"></a>
    <au-viewport></au-viewport>`
    })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [Foo] });
    await tasksSettled();

    const anchors = host.querySelectorAll('a');
    const a1 = { href: 'foo/1', active: false };
    const a2 = { href: 'foo/2', active: false };
    assertAnchors(anchors, [a1, a2], 'round#1');

    anchors[1].click();
    await tasksSettled();
    a2.active = true;
    assertAnchors(anchors, [a1, a2], 'round#2');

    anchors[0].click();
    await tasksSettled();
    a1.active = true;
    a2.active = false;
    assertAnchors(anchors, [a1, a2], 'round#3');

    await au.stop(true);
  });

  it('adds activeClass when configured', async function () {
    @customElement({ name: 'fo-o', template: '${instanceId} ${id}' })
    class Foo {
      private static instanceId: number = 0;
      private readonly instanceId = ++Foo.instanceId;
      private id: string;
      public loading(params: Params) {
        this.id = params.id;
      }
    }

    @route({
      transitionPlan: 'replace',
      routes: [
        { id: 'foo', path: 'foo/:id', component: Foo }
      ]
    })
    @customElement({
      name: 'ro-ot',
      template: `
    <a load="route:foo; params.bind:{id: 1}"></a>
    <a load="path:foo/2"></a>
    <au-viewport></au-viewport>`
    })
    class Root { }

    const activeClass = 'au-rl-active';
    const { au, host } = await start({ appRoot: Root, registrations: [Foo], activeClass });
    await tasksSettled();

    const anchors = host.querySelectorAll('a');
    const a1 = { href: 'foo/1', active: false };
    const a2 = { href: 'foo/2', active: false };
    assertAnchorsWithClass(anchors, [a1, a2], activeClass, 'round#1');

    anchors[1].click();
    await tasksSettled();
    a2.active = true;
    assertAnchorsWithClass(anchors, [a1, a2], activeClass, 'round#2');
    assert.html.textContent(host, '1 2', 'round#2 - text');

    anchors[1].click();
    await tasksSettled();
    assertAnchorsWithClass(anchors, [a1, a2], activeClass, 'round#3');
    assert.html.textContent(host, '1 2', 'round#3 - text');

    anchors[0].click();
    await tasksSettled();
    a1.active = true;
    a2.active = false;
    assertAnchorsWithClass(anchors, [a1, a2], activeClass, 'round#4');
    assert.html.textContent(host, '2 1', 'round#4 - text');

    anchors[0].click();
    await tasksSettled();
    assertAnchorsWithClass(anchors, [a1, a2], activeClass, 'round#5');
    assert.html.textContent(host, '2 1', 'round#5 - text');

    await au.stop(true);

    function assertAnchorsWithClass(anchors: HTMLAnchorElement[] | NodeListOf<HTMLAnchorElement>, expected: { href: string; active?: boolean }[], activeClass: string | null = null, message: string = ''): void {
      const len = anchors.length;
      assert.strictEqual(len, expected.length, `${message} length`);
      for (let i = 0; i < len; i++) {
        const anchor = anchors[i];
        const item = expected[i];
        assert.strictEqual(anchor.href.endsWith(item.href), true, `${message} - #${i} href - actual: ${anchor.href} - expected: ${item.href}`);
        assert.strictEqual(anchor.classList.contains(activeClass), !!item.active, `${message} - #${i} active`);
      }
    }
  });

  it('does not add activeClass when not configured', async function () {
    @customElement({ name: 'fo-o', template: '' })
    class Foo { }

    @route({
      routes: [
        { id: 'foo', path: 'foo/:id', component: Foo }
      ]
    })
    @customElement({
      name: 'ro-ot',
      template: `
    <a load="route:foo; params.bind:{id: 1}"></a>
    <a load="path:foo/2"></a>
    <au-viewport></au-viewport>`
    })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [Foo] });
    await tasksSettled();

    const anchors = host.querySelectorAll('a');
    const a1 = { href: 'foo/1', active: false };
    const a2 = { href: 'foo/2', active: false };
    assertAnchorsWithoutClass(anchors, [a1, a2], 'round#1');

    anchors[1].click();
    await tasksSettled();
    a2.active = true;
    assertAnchorsWithoutClass(anchors, [a1, a2], 'round#2');

    anchors[0].click();
    await tasksSettled();
    a1.active = true;
    a2.active = false;
    assertAnchorsWithoutClass(anchors, [a1, a2], 'round#3');

    await au.stop(true);

    function assertAnchorsWithoutClass(anchors: HTMLAnchorElement[] | NodeListOf<HTMLAnchorElement>, expected: { href: string; active?: boolean }[], message: string = ''): void {
      const len = anchors.length;
      assert.strictEqual(len, expected.length, `${message} length`);
      for (let i = 0; i < len; i++) {
        const anchor = anchors[i];
        const item = expected[i];
        assert.strictEqual(anchor.href.endsWith(item.href), true, `${message} - #${i} href - actual: ${anchor.href} - expected: ${item.href}`);
      }
    }
  });

  it('un-configured parameters are added to the querystring', async function () {
    @customElement({ name: 'fo-o', template: '' })
    class Foo { }

    @route({
      routes: [
        { id: 'foo', path: 'foo/:id', component: Foo }
      ]
    })
    @customElement({
      name: 'ro-ot',
      template: `<a load="route:foo; params.bind:{id: 3, a: 2};"></a><au-viewport></au-viewport>`
    })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [Foo] });
    await tasksSettled();

    const anchor = host.querySelector('a');
    assert.match(anchor.href, /foo\/3\?a=2/);
    await au.stop(true);
  });

  it('the most matched path is generated', async function () {
    @customElement({ name: 'fo-o', template: 'foo' })
    class Foo { }

    @route({
      routes: [
        { id: 'foo', path: ['foo/:id', 'foo/:id/bar/:a', 'bar/fizz'], component: Foo }
      ]
    })
    @customElement({
      name: 'ro-ot',
      template: `<a load="route:foo; params.bind:{id: 3, a: 2};"></a><a load="route:foo; params.bind:{id: 3, b: 2};"></a><a load="bar/fizz"></a><au-viewport></au-viewport>`
    })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [Foo] });
    await tasksSettled();

    const anchors = Array.from(host.querySelectorAll('a'));
    const hrefs = anchors.map(a => a.href);
    assert.match(hrefs[0], /foo\/3\/bar\/2/);
    assert.match(hrefs[1], /foo\/3\?b=2/); // this one ensures the rejection of non-monotonically increment in the parameter consumption
    assert.match(hrefs[2], /bar\/fizz/);

    anchors[2].click();
    await tasksSettled();
    assert.html.textContent(host, 'foo');

    await au.stop(true);
  });

  it('allow navigating to route defined in parent context using ../ prefix', async function () {
    @customElement({ name: 'pro-duct', template: `product \${id} <a load="../products"></a>` })
    class Product {
      id: unknown;
      public canLoad(params: Params, _next: RouteNode, _current: RouteNode): boolean {
        this.id = params.id;
        return true;
      }
    }

    @customElement({ name: 'pro-ducts', template: `<a load="../product/1"></a><a load="../product/2"></a> products` })
    class Products { }

    @route({
      routes: [
        { id: 'products', path: ['', 'products'], component: Products },
        { id: 'product', path: 'product/:id', component: Product },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [Products, Product] });
    await tasksSettled();

    assert.html.textContent(host, 'products');
    const anchors = Array.from(host.querySelectorAll('a'));
    const hrefs = anchors.map(a => a.href);
    assert.match(hrefs[0], /product\/1$/);
    assert.match(hrefs[1], /product\/2$/);

    anchors[0].click();
    await tasksSettled();
    assert.html.textContent(host, 'product 1');
    // go back
    const back = host.querySelector<HTMLAnchorElement>('a');
    assert.match(back.href, /products$/);
    back.click();
    await tasksSettled();
    assert.html.textContent(host, 'products');

    // 2nd round
    host.querySelector<HTMLAnchorElement>('a:nth-of-type(2)').click();
    await tasksSettled();
    assert.html.textContent(host, 'product 2');
    // go back
    host.querySelector<HTMLAnchorElement>('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'products');

    await au.stop(true);
  });

  it('allow navigating to route defined in parent context using ../ prefix - with parameters', async function () {
    @customElement({ name: 'pro-duct', template: `product \${id} <a load="../products"></a>` })
    class Product {
      id: unknown;
      public canLoad(params: Params, _next: RouteNode, _current: RouteNode): boolean {
        this.id = params.id;
        return true;
      }
    }

    // A prefix belongs to a path: the path names the parameter of the route, and params gives its value.
    @customElement({ name: 'pro-ducts', template: `<a load="path:../product/:id; params.bind:{id:'1'}"></a><a load="path:../product/:id; params.bind:{id:'2'}"></a> products` })
    class Products { }

    @route({
      routes: [
        { id: 'products', path: ['', 'products'], component: Products },
        { id: 'product', path: 'product/:id', component: Product },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [Products, Product] });
    await tasksSettled();

    assert.html.textContent(host, 'products');
    const anchors = Array.from(host.querySelectorAll('a'));
    const hrefs = anchors.map(a => a.href);
    assert.match(hrefs[0], /product\/1$/);
    assert.match(hrefs[1], /product\/2$/);

    anchors[0].click();
    await tasksSettled();
    assert.html.textContent(host, 'product 1');
    // go back
    const back = host.querySelector<HTMLAnchorElement>('a');
    assert.match(back.href, /products$/);
    back.click();
    await tasksSettled();
    assert.html.textContent(host, 'products');

    // 2nd round
    host.querySelector<HTMLAnchorElement>('a:nth-of-type(2)').click();
    await tasksSettled();
    assert.html.textContent(host, 'product 2');
    // go back
    host.querySelector<HTMLAnchorElement>('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'products');

    await au.stop(true);
  });

  it('allow navigating to route defined in parent context using explicit routing context', async function () {
    @customElement({ name: 'pro-duct', template: `product \${id} <a load="path:products; context.bind:rtCtx.parent"></a>` })
    class Product {
      id: unknown;
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.id = params.id;
        this.rtCtx = next.context;
        return true;
      }
    }

    @customElement({ name: 'pro-ducts', template: `<a load="path:product/1; context.bind:rtCtx.parent"></a><a load="route:product; params.bind:{id: 2}; context.bind:rtCtx.parent"></a> products` })
    class Products {
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.rtCtx = next.context;
        return true;
      }
    }

    @route({
      routes: [
        { id: 'products', path: ['', 'products'], component: Products },
        { id: 'product', path: 'product/:id', component: Product },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [Products, Product] });
    await tasksSettled();

    assert.html.textContent(host, 'products');
    const anchors = Array.from(host.querySelectorAll('a'));
    const hrefs = anchors.map(a => a.href);
    assert.match(hrefs[0], /product\/1$/);
    assert.match(hrefs[1], /product\/2$/);

    anchors[0].click();
    await tasksSettled();
    assert.html.textContent(host, 'product 1');
    // go back
    const back = host.querySelector<HTMLAnchorElement>('a');
    assert.match(back.href, /products$/);
    back.click();
    await tasksSettled();
    assert.html.textContent(host, 'products');

    // 2nd round
    host.querySelector<HTMLAnchorElement>('a:nth-of-type(2)').click();
    await tasksSettled();
    assert.html.textContent(host, 'product 2');
    // go back
    host.querySelector<HTMLAnchorElement>('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'products');

    await au.stop(true);
  });

  it('allow navigating to route defined in grand-parent context using ../../ prefix', async function () {
    @customElement({ name: 'l-21', template: `l21 <a load="../../l12"></a>` })
    class L21 { }
    @customElement({ name: 'l-22', template: `l22 <a load="/l11"></a>` })
    class L22 { }

    @route({
      routes: [
        { id: 'l21', path: ['', 'l21'], component: L21 },
      ]
    })
    @customElement({ name: 'l-11', template: `l11 <au-viewport></au-viewport>` })
    class L11 { }

    @route({
      routes: [
        { id: 'l22', path: ['', 'l22'], component: L22 },
      ]
    })
    @customElement({ name: 'l-12', template: `l12 <au-viewport></au-viewport>` })
    class L12 { }

    @route({
      routes: [
        { id: 'l11', path: ['', 'l11'], component: L11 },
        { id: 'l12', path: 'l12', component: L12 },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [L11, L12, L21, L22] });
    await tasksSettled();
    assert.html.textContent(host, 'l11 l21');

    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'l12 l22');

    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'l11 l21');

    await au.stop(true);
  });

  it('allow navigating to route defined in grand-parent context using ../../ prefix - with parameters', async function () {
    // A prefix belongs to a path: the path names the parameter of the route, and params gives its value.
    @customElement({ name: 'l-21', template: `l21 <a load="path:../../l12/:id; params.bind:{id: '42'}"></a>` })
    class L21 { }
    @customElement({ name: 'l-22', template: `l22 <a load="path:../../l11/:id; params.bind:{id: '42'}"></a>` })
    class L22 { }

    @route({
      routes: [
        { id: 'l21', path: ['', 'l21'], component: L21 },
      ]
    })
    @customElement({ name: 'l-11', template: `l11 <au-viewport></au-viewport>` })
    class L11 { }

    @route({
      routes: [
        { id: 'l22', path: ['', 'l22'], component: L22 },
      ]
    })
    @customElement({ name: 'l-12', template: `l12 <au-viewport></au-viewport>` })
    class L12 { }

    @route({
      routes: [
        { path: '', redirectTo: 'l11/42' },
        { id: 'l11', path: 'l11/:id', component: L11 },
        { id: 'l12', path: 'l12/:id', component: L12 },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [L11, L12, L21, L22] });
    await tasksSettled();
    assert.html.textContent(host, 'l11 l21');

    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'l12 l22');

    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'l11 l21');

    await au.stop(true);
  });

  it('allow navigating to route defined in grand-parent context using explicit routing context', async function () {
    @customElement({ name: 'l-21', template: `l21 <a load="route:l12; context.bind:rtCtx.parent.parent"></a>` })
    class L21 {
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.rtCtx = next.context;
        return true;
      }
    }
    @customElement({ name: 'l-22', template: `l22 <a load="route:l11; context.bind:rtCtx.parent.parent"></a>` })
    class L22 {
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.rtCtx = next.context;
        return true;
      }
    }

    @route({
      routes: [
        { id: 'l21', path: ['', 'l21'], component: L21 },
      ]
    })
    @customElement({ name: 'l-11', template: `l11 <au-viewport></au-viewport>` })
    class L11 { }

    @route({
      routes: [
        { id: 'l22', path: ['', 'l22'], component: L22 },
      ]
    })
    @customElement({ name: 'l-12', template: `l12 <au-viewport></au-viewport>` })
    class L12 { }

    @route({
      routes: [
        { id: 'l11', path: ['', 'l11'], component: L11 },
        { id: 'l12', path: 'l12', component: L12 },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [L11, L12, L21, L22] });
    await tasksSettled();
    assert.html.textContent(host, 'l11 l21');

    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'l12 l22');

    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'l11 l21');

    await au.stop(true);
  });

  it('allow explicitly binding the routing context to null to perform navigation from root', async function () {
    @customElement({ name: 'l-21', template: `l21 <a load="route:l22; context.bind:rtCtx.parent"></a>` })
    class L21 {
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.rtCtx = next.context;
        return true;
      }
    }
    @customElement({ name: 'l-22', template: `l22 <a load="route:l12; context.bind:null"></a>` })
    class L22 {
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.rtCtx = next.context;
        return true;
      }
    }
    @customElement({ name: 'l-23', template: `l23 <a load="route:l24; context.bind:rtCtx.parent"></a>` })
    class L23 {
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.rtCtx = next.context;
        return true;
      }
    }
    @customElement({ name: 'l-24', template: `l24 <a load="route:l11; context.bind:null"></a>` })
    class L24 {
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.rtCtx = next.context;
        return true;
      }
    }

    @route({
      routes: [
        { id: 'l21', path: ['', 'l21'], component: L21 },
        { id: 'l22', path: 'l22', component: L22 },
      ]
    })
    @customElement({ name: 'l-11', template: `l11 <au-viewport></au-viewport>` })
    class L11 { }

    @route({
      routes: [
        { id: 'l23', path: ['', 'l23'], component: L23 },
        { id: 'l24', path: 'l24', component: L24 },
      ]
    })
    @customElement({ name: 'l-12', template: `l12 <au-viewport></au-viewport>` })
    class L12 { }

    @route({
      routes: [
        { id: 'l11', path: ['', 'l11'], component: L11 },
        { id: 'l12', path: 'l12', component: L12 },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [L11, L12, L21, L22, L23, L24] });
    await tasksSettled();
    assert.html.textContent(host, 'l11 l21', 'init');

    // l21 -> l22
    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'l11 l22', '#2 l21 -> l22');

    // l22 -> l12
    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'l12 l23', '#3 l22 -> l12');

    // l23 -> l24
    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'l12 l24', '#4 l23 -> l24');

    // l24 -> l11
    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'l11 l21', '#5 l24 -> l11');

    await au.stop(true);
  });

  it('adds hash correctly to the href when useUrlFragmentHash is set', async function () {
    @customElement({ name: 'ce-one', template: `ce1` })
    class CeOne { }

    @customElement({ name: 'ce-two', template: `ce2` })
    class CeTwo { }

    @customElement({
      name: 'ro-ot',
      template: `
      <a load="#ce-one"></a>
      <a load="#ce-two"></a>
      <a load="ce-two"></a>
      <au-viewport></au-viewport>
      `
    })
    @route({
      routes: [
        {
          path: 'ce-one',
          component: CeOne,
        },
        {
          path: 'ce-two',
          component: CeTwo,
        },
      ]
    })
    class Root { }

    const { au, host } = await start({
      appRoot: Root,
      useHash: true,
      registrations: [
        CeOne,
        CeTwo,
        Registration.instance(IWindow, {
          document: {
            baseURI: 'https://portal.example.com/app/',
          },
          removeEventListener() { /** noop */ },
          addEventListener() { /** noop */ },
        }),
      ],
    });
    await tasksSettled();

    const anchors = Array.from(host.querySelectorAll('a'));
    assert.deepStrictEqual(
      anchors.map(a => a.href),
      [
        'https://portal.example.com/app/#/ce-one',
        'https://portal.example.com/app/#/ce-two',
        'https://portal.example.com/app/#/ce-two',
      ],
    );

    anchors[1].click();
    await tasksSettled();
    assert.html.textContent(host, 'ce2');

    anchors[0].click();
    await tasksSettled();
    assert.html.textContent(host, 'ce1');

    anchors[2].click();
    await tasksSettled();
    assert.html.textContent(host, 'ce2');

    await au.stop(true);
  });

  class HrefGenerationForChildComponentTestData {
    public constructor(
      public readonly name: string,
      public readonly templates: [root: string, c1: string, c2: string],
      public readonly expectedHrefs: [expectations1: { href: string }[], expectations2: { href: string }[]],
    ) { }
  }
  function* getHrefGenerationForChildComponentTestData() {
    yield new HrefGenerationForChildComponentTestData(
      'using path',
      [
        `
    <a load="c1">C1</a>
    <a load="c2">C2</a>
    <au-viewport></au-viewport>`,
        `c1
    <a load="gc11">gc11</a>
    <a load="gc12">gc12</a>
    <a load="path: c2; context.bind: parentCtx">c2</a>
    <au-viewport></au-viewport>`,
        `c2
    <a load="gc21">gc21</a>
    <a load="gc22">gc22</a>
    <a load="path: c1; context.bind: parentCtx">c1</a>
    <au-viewport></au-viewport>`
      ],
      [
        [
          { href: 'c1' },
          { href: 'c2' },
          { href: 'c1/gc11' },
          { href: 'c1/gc12' },
          { href: 'c2' },
        ],
        [
          { href: 'c1' },
          { href: 'c2' },
          { href: 'c2/gc21' },
          { href: 'c2/gc22' },
          { href: 'c1' },
        ]
      ]
    );
    yield new HrefGenerationForChildComponentTestData(
      'using route-id',
      [
        `
    <a load.bind="{ component: 'r1' }">C1</a>
    <a load.bind="{ component: 'r2' }">C2</a>
    <au-viewport></au-viewport>`,
        `c1
    <a load.bind="{ component: 'r1' }">gc11</a>
    <a load.bind="{ component: 'r2' }">gc12</a>
    <a load="route: r2; context.bind: parentCtx">c2</a>
    <au-viewport></au-viewport>`,
        `c2
    <a load.bind="{ component: 'r1' }">gc21</a>
    <a load.bind="{ component: 'r2' }">gc22</a>
    <a load="route: r1; context.bind: parentCtx">c1</a>
    <au-viewport></au-viewport>`
      ],
      [
        [
          { href: 'c1' },
          { href: 'c2' },
          { href: 'c1/gc11' },
          { href: 'c1/gc12' },
          { href: 'c2' },
        ],
        [
          { href: 'c1' },
          { href: 'c2' },
          { href: 'c2/gc21' },
          { href: 'c2/gc22' },
          { href: 'c1' },
        ]
      ]
    );
  }
  for (const {
    name,
    templates: [rt, t1, t2],
    expectedHrefs: [expectations1, expectations2]
  } of getHrefGenerationForChildComponentTestData()) {
    it(`href attribute value is correctly generated for child components - ${name}`, async function () {

      @customElement({ name: 'gc-11', template: 'gc11' })
      class GrandChildOneOne { }

      @customElement({ name: 'gc-12', template: 'gc12' })
      class GrandChildOneTwo { }

      @route({
        routes: [
          { path: '', redirectTo: 'gc11' },
          { id: 'r1', path: 'gc11', component: GrandChildOneOne },
          { id: 'r2', path: 'gc12', component: GrandChildOneTwo },
        ],
      })
      @customElement({ name: 'c-one', template: t1 })
      class ChildOne {
        private readonly parentCtx: IRouteContext;
        public constructor() {
          this.parentCtx = resolve(IRouteContext).parent;
        }
      }

      @customElement({ name: 'gc-21', template: 'gc21' })
      class GrandChildTwoOne { }

      @customElement({ name: 'gc-22', template: 'gc22' })
      class GrandChildTwoTwo { }

      @route({
        routes: [
          { path: '', redirectTo: 'gc21' },
          { id: 'r1', path: 'gc21', component: GrandChildTwoOne },
          { id: 'r2', path: 'gc22', component: GrandChildTwoTwo },
        ],
      })
      @customElement({ name: 'c-two', template: t2 })
      class ChildTwo {
        private readonly parentCtx: IRouteContext;
        public constructor() {
          this.parentCtx = resolve(IRouteContext).parent;
        }
      }

      @route({
        routes: [
          {
            path: '',
            redirectTo: 'c1',
          },
          {
            id: 'r1',
            path: 'c1',
            component: ChildOne,
          },
          {
            id: 'r2',
            path: 'c2',
            component: ChildTwo,
          },
        ],
      })
      @customElement({ name: 'my-app', template: rt })
      class Root { }

      const { au, host, container } = await start({ appRoot: Root });
      const location = container.get<MockBrowserHistoryLocation>(ILocation);
      await tasksSettled();

      let anchors = host.querySelectorAll('a');
      assertAnchors(anchors, expectations1, 'round#1 - anchors', false);
      assert.match(location.path, /c1\/gc11$/, 'round#1 - location.path');

      anchors[3].click();
      await tasksSettled();
      assertAnchors(anchors, expectations1, 'round#2 - anchors', false);
      assert.match(location.path, /c1\/gc12$/, 'round#2 - location.path');

      anchors[2].click();
      await tasksSettled();
      assertAnchors(anchors, expectations1, 'round#3 - anchors', false);
      assert.match(location.path, /c1\/gc11$/, 'round#3 - location.path');

      anchors[1].click();
      await tasksSettled();
      anchors = host.querySelectorAll('a');
      assertAnchors(anchors, expectations2, 'round#4', false);
      assert.match(location.path, /c2\/gc21$/, 'round#4 - location.path');

      anchors[3].click();
      await tasksSettled();
      assertAnchors(anchors, expectations2, 'round#5 - anchors', false);
      assert.match(location.path, /c2\/gc22$/, 'round#5 - location.path');

      anchors[2].click();
      await tasksSettled();
      assertAnchors(anchors, expectations2, 'round#6 - anchors', false);
      assert.match(location.path, /c2\/gc21$/, 'round#6 - location.path');

      anchors[4].click();
      await tasksSettled();
      anchors = host.querySelectorAll('a');
      assertAnchors(anchors, expectations1, 'round#7', false);
      assert.match(location.path, /c1\/gc11$/, 'round#7 - location.path');

      await au.stop(true);
    });
  }

  class HrefGenerationForChildComponentSiblingTestData {
    public constructor(
      public readonly name: string,
      public readonly templates: [root: string, c1: string, c2: string],
      public readonly expectedHrefs: [expectations1: { href: string }[], expectations2: { href: string }[]],
    ) { }
  }
  function* getHrefGenerationForChildComponentSiblingTestData() {
    yield new HrefGenerationForChildComponentSiblingTestData(
      'using path',
      [
        `
    <a load="c1">C1</a>
    <a load="c2">C2</a>
    <au-viewport></au-viewport>`,
        `c1
    <a load.bind="['gc11', 'gc12']">gc11+gc12</a>
    <a load.bind="['gc12', 'gc13']">gc12+gc13</a>
    <a load.bind="['gc13', 'gc11']">gc13+gc11</a>
    <au-viewport default.bind="null"></au-viewport><au-viewport default.bind="null"></au-viewport>`,
        `c2
    <a load.bind="['gc21', 'gc22']">gc21+gc22</a>
    <a load.bind="['gc22', 'gc23']">gc22+gc23</a>
    <a load.bind="['gc23', 'gc21']">gc23+gc21</a>
    <au-viewport default.bind="null"></au-viewport><au-viewport default.bind="null"></au-viewport>`
      ],
      [
        [
          { href: 'c1' },
          { href: 'c2' },
          { href: 'c1/(gc11+gc12)' },
          { href: 'c1/(gc12+gc13)' },
          { href: 'c1/(gc13+gc11)' },
        ],
        [
          { href: 'c1' },
          { href: 'c2' },
          { href: 'c2/(gc21+gc22)' },
          { href: 'c2/(gc22+gc23)' },
          { href: 'c2/(gc23+gc21)' },
        ]
      ]
    );
    yield new HrefGenerationForChildComponentSiblingTestData(
      'using route-id',
      [
        `
    <a load.bind="{ component: 'r1' }">C1</a>
    <a load.bind="{ component: 'r2' }">C2</a>
    <au-viewport></au-viewport>`,
        `c1
    <a load.bind="[{ component: 'r1' }, { component: 'r2' }]">gc11+gc12</a>
    <a load.bind="[{ component: 'r2' }, { component: 'r3' }]">gc12+gc13</a>
    <a load.bind="[{ component: 'r3' }, { component: 'r1' }]">gc13+gc11</a>
    <au-viewport default.bind="null"></au-viewport><au-viewport default.bind="null"></au-viewport>`,
        `c2
    <a load.bind="[{ component: 'r1' }, { component: 'r2' }]">gc21+gc22</a>
    <a load.bind="[{ component: 'r2' }, { component: 'r3' }]">gc22+gc23</a>
    <a load.bind="[{ component: 'r3' }, { component: 'r1' }]">gc23+gc21</a>
    <au-viewport default.bind="null"></au-viewport><au-viewport default.bind="null"></au-viewport>`
      ],
      [
        [
          { href: 'c1' },
          { href: 'c2' },
          { href: 'c1/(gc11+gc12)' },
          { href: 'c1/(gc12+gc13)' },
          { href: 'c1/(gc13+gc11)' },
        ],
        [
          { href: 'c1' },
          { href: 'c2' },
          { href: 'c2/(gc21+gc22)' },
          { href: 'c2/(gc22+gc23)' },
          { href: 'c2/(gc23+gc21)' },
        ]
      ]
    );
  }
  for (const {
    name,
    templates: [rt, t1, t2],
    expectedHrefs: [expectations1, expectations2]
  } of getHrefGenerationForChildComponentSiblingTestData()) {
    it(`href attribute value is correctly generated for child components - sibling instructions - ${name}`, async function () {

      @customElement({ name: 'gc-11', template: 'gc11' })
      class GrandChildOneOne { }

      @customElement({ name: 'gc-12', template: 'gc12' })
      class GrandChildOneTwo { }

      @customElement({ name: 'gc-13', template: 'gc13' })
      class GrandChildOneThree { }

      @route({
        routes: [
          { id: 'r1', path: 'gc11', component: GrandChildOneOne },
          { id: 'r2', path: 'gc12', component: GrandChildOneTwo },
          { id: 'r3', path: 'gc13', component: GrandChildOneThree },
        ],
      })
      @customElement({ name: 'c-one', template: t1 })
      class ChildOne {
        private readonly parentCtx: IRouteContext;
        public constructor() {
          this.parentCtx = resolve(IRouteContext).parent;
        }
      }

      @customElement({ name: 'gc-21', template: 'gc21' })
      class GrandChildTwoOne { }

      @customElement({ name: 'gc-22', template: 'gc22' })
      class GrandChildTwoTwo { }

      @customElement({ name: 'gc-23', template: 'gc23' })
      class GrandChildTwoThree { }

      @route({
        routes: [
          { id: 'r1', path: 'gc21', component: GrandChildTwoOne },
          { id: 'r2', path: 'gc22', component: GrandChildTwoTwo },
          { id: 'r3', path: 'gc23', component: GrandChildTwoThree },
        ],
      })
      @customElement({ name: 'c-two', template: t2 })
      class ChildTwo {
        private readonly parentCtx: IRouteContext;
        public constructor() {
          this.parentCtx = resolve(IRouteContext).parent;
        }
      }

      @route({
        routes: [
          {
            path: '',
            redirectTo: 'c1',
          },
          {
            id: 'r1',
            path: 'c1',
            component: ChildOne,
          },
          {
            id: 'r2',
            path: 'c2',
            component: ChildTwo,
          },
        ],
      })
      @customElement({ name: 'my-app', template: rt })
      class Root { }

      // A link and an address have both routes of a page only in the syntax of LegacyUrlSyntax. Two routes below one
      // route are grouped there: 'c1/(gc11+gc12)', as 'c1/gc11+gc12' would put 'gc12' next to 'c1'.
      const { au, host, container } = await start({ appRoot: Root, registrations: [LegacyUrlSyntax] });
      const location = container.get<MockBrowserHistoryLocation>(ILocation);
      await tasksSettled();

      let anchors = host.querySelectorAll('a');
      assertAnchors(anchors, expectations1, 'round#1 - anchors', false);
      assert.match(location.path, /c1$/, 'round#1 - location.path');

      anchors[2].click();
      await tasksSettled();
      assert.match(location.path, /c1\/\(gc11\+gc12\)$/, 'round#2 - location.path');

      anchors[3].click();
      await tasksSettled();
      assert.match(location.path, /c1\/\(gc12\+gc13\)$/, 'round#3 - location.path');

      anchors[4].click();
      await tasksSettled();
      assert.match(location.path, /c1\/\(gc13\+gc11\)$/, 'round#4 - location.path');

      anchors[1].click();
      await tasksSettled();
      anchors = host.querySelectorAll('a');
      assertAnchors(anchors, expectations2, 'round#5 - anchors', false);
      assert.match(location.path, /c2$/, 'round#5 - location.path');

      anchors[2].click();
      await tasksSettled();
      assert.match(location.path, /c2\/\(gc21\+gc22\)$/, 'round#6 - location.path');

      anchors[3].click();
      await tasksSettled();
      assert.match(location.path, /c2\/\(gc22\+gc23\)$/, 'round#7 - location.path');

      anchors[4].click();
      await tasksSettled();
      assert.match(location.path, /c2\/\(gc23\+gc21\)$/, 'round#8 - location.path');

      anchors[0].click();
      await tasksSettled();
      anchors = host.querySelectorAll('a');
      assertAnchors(anchors, expectations1, 'round#9 - anchors', false);
      assert.match(location.path, /c1$/, 'round#9 - location.path');

      await au.stop(true);
    });
  }

  it('supports routing instruction with parenthesized parameters', async function () {
    @route('c1/:id1/:id2?')
    @customElement({ name: 'c-1', template: 'c1 ${id1} ${id2}' })
    class C1 implements IRouteViewModel {
      private id1: string;
      private id2: string;
      public loading(params: Params, _next: RouteNode, _current: RouteNode): void | Promise<void> {
        this.id1 = params.id1;
        this.id2 = params.id2;
      }
    }

    @route({ routes: [{ id: 'c1', component: C1 }] })
    @customElement({ name: 'ro-ot', template: `<a load.bind="{ component: 'c1', params: { id1: '1' } }"></a> <a load.bind="{ component: 'c1', params: { id1: '2', id2: '3' } }"></a> <au-viewport></au-viewport>` })
    class Root { }

    const { au, host } = await start({ appRoot: Root });

    assert.html.textContent(host, '', 'init');

    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'c1 1', 'round#1');

    host.querySelector<HTMLAnchorElement>('a:nth-of-type(2)').click();
    await tasksSettled();
    assert.html.textContent(host, 'c1 2 3', 'round#2');

    await au.stop(true);
  });

  it('allow navigating to route defined in parent context using ../ prefix with replace transitionPlan and child viewport', async function () {
    @customElement({ name: 'product-details', template: `product \${id} <a load="../../products"></a>` })
    class Product {
      id: unknown;
      public canLoad(params: Params, _next: RouteNode, _current: RouteNode): boolean {
        this.id = params.id;
        return true;
      }
    }
    @customElement({ name: 'product-init', template: `product init <a load="../product/1"></a><a load="../product/2"></a>` })
    class ProductInit { }

    @route({
      routes: [
        { path: '', component: ProductInit },
        { path: 'product/:id', component: Product },
      ]
    })
    @customElement({ name: 'pro-ducts', template: `<au-viewport name="products"></au-viewport>` })
    class Products { }

    @route({
      routes: [
        { id: 'products', path: ['', 'products'], component: Products },
      ],
      transitionPlan: 'replace',
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport name="root"></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root, registrations: [Products, Product] });
    await tasksSettled();

    assert.html.textContent(host, 'product init');
    const anchors = Array.from(host.querySelectorAll('a'));
    const hrefs = anchors.map(a => a.href);
    assert.match(hrefs[0], /product\/1$/);
    assert.match(hrefs[1], /product\/2$/);

    anchors[0].click();
    await tasksSettled();
    assert.html.textContent(host, 'product 1', 'round#1');
    // go back
    const back = host.querySelector<HTMLAnchorElement>('a');
    assert.match(back.href, /products$/, 'round#1 - back - href');
    back.click();
    await tasksSettled();
    assert.html.textContent(host, 'product init', 'round#1 - back - text');

    // 2nd round
    host.querySelector<HTMLAnchorElement>('a:nth-of-type(2)').click();
    await tasksSettled();
    assert.html.textContent(host, 'product 2', 'round#2');
    // go back
    host.querySelector<HTMLAnchorElement>('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'product init', 'round#2 - back - text');

    await au.stop(true);
  });

  for (const value of [null, undefined]) {
    it(`${value} value for a query-string param is ignored`, async function () {
      @route('product')
      @customElement({ name: 'pro-duct', template: `product` })
      class Product {
        public query: Readonly<URLSearchParams>;
        public canLoad(_params: Params, _next: RouteNode, _current: RouteNode): boolean {
          this.query = _next.queryParams;
          return true;
        }
      }

      @route({
        routes: [
          Product,
        ]
      })
      @customElement({ name: 'ro-ot', template: '<a load="route:product; params.bind: {id: value}"></a><au-viewport></au-viewport>' })
      class Root {
        private readonly value = value;
      }

      const { au, host } = await start({ appRoot: Root, registrations: [Product] });
      await tasksSettled();

      host.querySelector('a').click();
      await tasksSettled();

      const product = CustomElement.for<Product>(host.querySelector('pro-duct')).viewModel;
      const query = product.query;
      assert.strictEqual(query.get('id'), null);
      assert.deepStrictEqual(Array.from(query.keys()), []);

      await au.stop(true);
    });
  }

  it('respects constrained routes', async function () {
    @route('nf')
    @customElement({ name: 'not-found', template: `nf` })
    class NotFound { }

    @route({ id: 'product', path: 'product/:id{{^\\d+$}}' })
    @customElement({ name: 'pro-duct', template: `product \${id}` })
    class Product {
      public id: unknown;
      public canLoad(params: Params, _next: RouteNode, _current: RouteNode): boolean {
        this.id = params.id;
        return true;
      }
    }

    @route({ routes: [Product, NotFound], fallback: 'nf' })
    @customElement({
      name: 'ro-ot',
      template: `
        <a load="route:product; params.bind:{id: 42}"></a>
        <a load="route:product; params.bind:{id: foo}"></a>
        <a load="product/bar"></a>
        <au-viewport></au-viewport>
      `
    })
    class Root { }

    const { au, host } = await start({ appRoot: Root });

    await tasksSettled();

    const anchors = Array.from(host.querySelectorAll('a'));

    anchors[0].click();
    await tasksSettled();
    assert.html.textContent(host, 'product 42');

    // The second link names its route, and has no value for the parameter of that route. A target that names a route
    // is never answered by a fallback: the link has no href, and its click opens nothing.
    assert.strictEqual(anchors[1].hasAttribute('href'), false, 'href of a link without a value');
    anchors[1].click();
    await tasksSettled();
    assert.html.textContent(host, 'product 42');

    anchors[0].click();
    await tasksSettled();
    assert.html.textContent(host, 'product 42');

    anchors[2].click();
    await tasksSettled();
    assert.html.textContent(host, 'nf');

    await au.stop(true);
  });

  {
    class TestData {
      public readonly encodedRouteParam: string;
      public constructor(
        public readonly name: string,
        public readonly routeParam: string,
      ) {
        this.encodedRouteParam = encodeURIComponent(routeParam);
      }
    }
    const testData = [
      new TestData('with /', 'foo/bar'),
      new TestData('with %', 'foo%bar'),
      new TestData('with ?', 'foo?bar'),
      new TestData('with #', 'foo#bar'),
      new TestData('with &', 'foo&bar'),
      new TestData('with emoji', 'foo😀bar'),
    ] as const;
    const numTestData = testData.length;
    for (const useHash of [true, false]) {
      for (let i = 0; i < numTestData; ++i) {
        const { name, routeParam, encodedRouteParam } = testData[i];
        it(`decodes route parameters correctly - ${name} - with hash: ${useHash}`, async function () {
          @route('p1/*rest')
          @customElement({ name: 'p-1', template: `p1 \${rest}` })
          class P1 {
            public rest: string;
            public loading(params: Params, _next: RouteNode, _current: RouteNode): void {
              this.rest = params.rest;
            }
          }

          @route({ routes: [P1] })
          @customElement({ name: 'ro-ot', template: '<a load.bind="route"></a><au-viewport></au-viewport>' })
          class Root {
            public route: string = `p1/${encodedRouteParam}`;
          }

          const { au, host, rootVm } = await start({ appRoot: Root, registrations: [P1], useHash });

          const anchor = host.querySelector('a');

          anchor.click();
          await tasksSettled();
          assert.html.textContent(host, `p1 ${routeParam}`, 'round#1');

          // change route
          const { routeParam: nextRouteParam, encodedRouteParam: nextEncodedRouteParam } = testData[(i + 1) % numTestData];
          const nextRoute = rootVm.route = `p1/${nextEncodedRouteParam}`;
          await tasksSettled();
          assert.strictEqual(anchor.getAttribute('href').endsWith(nextRoute), true, 'round#2 - href');
          anchor.click();
          await tasksSettled();
          assert.html.textContent(host, `p1 ${nextRouteParam}`, 'round#2');

          await au.stop(true);
        });
      }
    }
  }

  /**
   * A link says where it goes in one of two properties. `path`, the default property, has a path. When it is bound it
   * takes whatever else can be navigated to as well: an object, an array of targets, a component. `route` names one
   * route, by its id or by its component, as an object does under `route`, and takes nothing else.
   *
   * A route is looked up when the link is bound, and again whenever a value of the link changes. What is wrong with
   * such a target is for the link to report: the error is logged once, as the error that it is, the link has no href,
   * and the page that has the link is none the worse for it.
   */
  describe('the path and the route of a link', function () {
    /** What the router logs as an error: an error that was raised, or the text of a message. */
    class ErrorLog implements ISink {
      public readonly entries: (string | Error)[] = [];
      public handleEvent(event: ILogEvent): void {
        if (event.severity >= LogLevel.error) this.entries.push(event.message);
      }
    }

    @customElement({ name: 'home-page', template: 'home' })
    class Home { }

    @customElement({ name: 'about-page', template: 'about' })
    class About { }

    @customElement({ name: 'members-page', template: 'members' })
    class Members { }

    @customElement({ name: 'admins-page', template: 'admins' })
    class Admins { }

    @customElement({ name: 'order-page', template: 'order ${no}' })
    class Order {
      public no: string = '';
      public loading(params: Params): void { this.no = params.no!; }
    }

    @customElement({ name: 'summary-page', template: 'summary' })
    class Summary { }

    @customElement({ name: 'profile-page', template: 'profile' })
    class Profile { }

    // No route has this page.
    @customElement({ name: 'missing-page', template: 'missing' })
    class Missing { }

    @route({ routes: [{ id: 'summary', path: 'overview', component: Summary }] })
    @customElement({ name: 'reports-page', template: 'reports <au-viewport></au-viewport>' })
    class Reports { }

    for (const useHash of [false, true]) {
      describe(useHash ? 'hash mode' : 'history mode', function () {
        /** How an href ends that leads to an application path. */
        const to = (path: string) => `${useHash ? '/#/' : '/'}${path}`;

        const apps: (() => Promise<void>)[] = [];
        afterEach(async function () {
          for (const stop of apps.splice(0)) await stop();
        });

        // An application with a few pages. A route with an `id` is named by it; any other route has its first path
        // as its id. The reports page and the profile page are loaded on demand, and two routes have the same id by
        // mistake.
        //
        //     app-root        '' (home) | about (path about-us) | users | order (path orders/:no) | reports | same, twice
        //       users-page    members | managers (path admins) | profile
        //       reports-page  summary (path overview)
        //
        // `template` is that of the root, with the links of a test, and `state` is what they are bound to. `users` has
        // the links of a test that belong to a component below the root: they are in the users page.
        async function open(template: string, state: Record<string, unknown> = {}, users: string = '') {
          const imports = { reports: 0, profile: 0 };

          @route({
            routes: [
              { path: 'members', component: Members },
              { id: 'managers', path: 'admins', component: Admins },
              // stand-in for `component: () => import('./profile-page')`
              { path: 'profile', component: (() => { ++imports.profile; return Promise.resolve({ default: Profile }); }) as unknown as RouteType },
            ],
          })
          @customElement({ name: 'users-page', template: `users ${users}<au-viewport></au-viewport>` })
          class Users {
            /** The routing context of the root, for a link that is to start there. */
            public readonly parent: IRouteContext | null = resolve(IRouteContext).parent;
          }

          @route({
            routes: [
              { path: '', component: Home },
              { id: 'about', path: 'about-us', component: About },
              { path: 'users', component: Users },
              { id: 'order', path: 'orders/:no{{^\\d+$}}', component: Order },
              // stand-in for `component: () => import('./reports-page')`
              { path: 'reports', component: (() => { ++imports.reports; return Promise.resolve({ default: Reports }); }) as unknown as RouteType },
              { id: 'same', path: 'first', component: About },
              { id: 'same', path: 'second', component: About },
            ],
          })
          @customElement({ name: 'app-root', template })
          class Root {
            public constructor() { Object.assign(this, state); }
          }

          const ctx = TestContext.create();
          const { container } = ctx;
          container.register(
            TestRouterConfiguration.for(LogLevel.warn, [ErrorLog]),
            RouterConfiguration.customize({ useUrlFragmentHash: useHash, activeClass: 'active' }),
          );
          const router = container.get(IRouter);
          const navigations: string[] = [];
          const events = container.get(IRouterEvents);
          for (const type of ['start', 'end', 'cancel', 'error'] as const) {
            events.subscribe(`au:router:navigation-${type}`, () => { navigations.push(type); });
          }
          // A navigation that fails is for whoever started it to handle. A click has nobody, so what it leaves
          // unhandled ends up here.
          const unhandled: unknown[] = [];
          const onNode = (reason: unknown): void => { unhandled.push(reason); };
          const onBrowser = (event: PromiseRejectionEvent): void => { unhandled.push(event.reason); event.preventDefault(); };
          const inNode = typeof process !== 'undefined' && typeof process.on === 'function';
          if (inNode) process.on('unhandledRejection', onNode);
          else addEventListener('unhandledrejection', onBrowser);

          const au = new Aurelia(container);
          const host = ctx.createElement('div');
          let started = false;
          apps.push(async () => {
            if (inNode) process.off('unhandledRejection', onNode);
            else removeEventListener('unhandledrejection', onBrowser);
            // An application that did not start has nothing to stop: it would report its failure once more.
            if (started) await au.stop(true);
          });
          // Whatever a link of the root does while it is bound, the application starts.
          await au.app({ component: Root, host }).start();
          started = true;
          navigations.length = 0;

          return {
            host,
            root: au.root.controller.viewModel as Record<string, unknown>,
            imports,
            /** The events of every navigation since the application started. */
            navigations,
            unhandled,
            /** What was logged as an error since the application was created. */
            errors: (container.getAll(ISink).find(sink => sink instanceof ErrorLog) as ErrorLog).entries,
            /** The rendered page, as the user reads it. */
            get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
            link(selector: string = 'a'): HTMLAnchorElement { return host.querySelector<HTMLAnchorElement>(selector)!; },
            /** Waits until the router has finished what it is doing, and until an unhandled rejection would have been reported. */
            async settled(): Promise<void> {
              await tasksSettled();
              for (let i = 0; i < 5 || router.isNavigating && i < 100; ++i) await new Promise(resolve => setTimeout(resolve));
              await tasksSettled();
            },
          };
        }

        /** Asserts that the log has exactly these errors, each logged as the error that was raised. */
        function assertLogged(errors: readonly (string | Error)[], ...expected: [code: string, text: string][]): void {
          assert.strictEqual(errors.length, expected.length, `the number of errors in the log: ${errors.map(String).join(' | ')}`);
          expected.forEach(([code, text], i) => {
            const error = errors[i];
            assert.instanceOf(error, Error, `log entry ${i} is the error that was raised`);
            assert.strictEqual((error as Error).message.startsWith(`${code}:`), true, `expected ${code}, got: ${(error as Error).message}`);
            assert.strictEqual((error as Error).message.includes(text), true, `expected '${text}' in: ${(error as Error).message}`);
          });
        }

        function assertHref(link: HTMLAnchorElement, path: string | null, message?: string): void {
          const href = link.getAttribute('href');
          if (path === null) assert.strictEqual(href, null, message);
          else assert.strictEqual(href?.endsWith(to(path)), true, `${message ?? 'href'}: expected ${to(path)}, got ${href}`);
        }

        it('a string alone is a path, and under route the same text is the id of a route', async function () {
          const app = await open(`
            <a id="alone" load="about"></a>
            <a id="with-params" load="route: about; params.bind: { tab: 'notes' }"></a>
            <a id="order" load="route: order; params.bind: { no: 7 }"></a>
            <a id="object" load.bind="{ route: 'users', children: [{ route: 'managers' }] }"></a>
            <au-viewport></au-viewport>`);

          // `about` is the id of the route with the path `about-us`. Alone it is a path, which a link writes as it
          // stands. Under `route` it names the route.
          assertHref(app.link('#alone'), 'about');
          assertHref(app.link('#with-params'), 'about-us?tab=notes');
          assertHref(app.link('#order'), 'orders/7');
          assertHref(app.link('#object'), 'users/admins');
          assert.deepStrictEqual(app.errors, []);

          app.link('#order').click();
          await app.settled();
          assert.strictEqual(app.page, 'order 7');
          assert.strictEqual(app.link('#order').classList.contains('active'), true);
        });

        it('a string is a path: as the text of the attribute, from a binding, and under the name of the property', async function () {
          const app = await open(`
            <a id="text" load="about-us"></a>
            <a id="bound" load.bind="path"></a>
            <a id="named" load="path: about-us"></a>
            <a id="named-bound" load="path.bind: path"></a>
            <a id="id" load.bind="id"></a>
            <au-viewport></au-viewport>`, { path: 'about-us', id: 'about' });

          for (const id of ['text', 'bound', 'named', 'named-bound']) assertHref(app.link(`#${id}`), 'about-us', id);
          // A string that is bound is a path as well, also where it is the id of a route.
          assertHref(app.link('#id'), 'about');
          assert.deepStrictEqual(app.errors, []);

          app.link('#named').click();
          await app.settled();
          assert.strictEqual(app.page, 'about');

          app.root.path = 'users/members';
          await app.settled();
          assertHref(app.link('#bound'), 'users/members');
          assertHref(app.link('#named-bound'), 'users/members');

          app.link('#named-bound').click();
          await app.settled();
          assert.strictEqual(app.page, 'users members');
        });

        it('an object, an array and a component that are bound to the attribute are the instruction that they are', async function () {
          const app = await open(`
            <a id="route" load.bind="{ route: 'order', params: { no: 7 } }"></a>
            <a id="path" load.bind="{ path: 'orders/:no', params: { no: 8 } }"></a>
            <a id="array" load.bind="[{ route: 'about' }]"></a>
            <a id="component" load.bind="About"></a>
            <a id="named" load="path.bind: target"></a>
            <a id="without-values" load="path.bind: target; params.bind: nothing"></a>
            <au-viewport></au-viewport>`, { About, target: { route: 'users', children: [{ route: 'managers' }] }, nothing: void 0 });

          assertHref(app.link('#route'), 'orders/7');
          assertHref(app.link('#path'), 'orders/8');
          assertHref(app.link('#array'), 'about-us');
          assertHref(app.link('#component'), 'about-us');
          assertHref(app.link('#named'), 'users/admins');
          // Such a target names no parameters, so a params that has no values says nothing next to it.
          assertHref(app.link('#without-values'), 'users/admins');
          assert.deepStrictEqual(app.errors, []);

          app.root.target = [About];
          await app.settled();
          for (const id of ['named', 'without-values']) assertHref(app.link(`#${id}`), 'about-us', `an array: ${id}`);

          app.root.target = About;
          await app.settled();
          for (const id of ['named', 'without-values']) assertHref(app.link(`#${id}`), 'about-us', `a component: ${id}`);
          assert.deepStrictEqual(app.errors, []);
        });

        it('a path next to params takes the values for the parameters that it names', async function () {
          const app = await open(`
            <a id="filled" load="path: orders/:no; params.bind: { no: 7 }"></a>
            <a id="rest" load="path: orders/:no; params.bind: { no: 7, tab: 'notes' }"></a>
            <a id="alone" load="path: orders/:no"></a>
            <a id="bound" load="path.bind: path; params.bind: params"></a>
            <au-viewport></au-viewport>`, { path: 'orders/:no', params: { no: '8' } });

          assertHref(app.link('#filled'), 'orders/7');
          // What the path does not take goes to the query.
          assertHref(app.link('#rest'), 'orders/7?tab=notes');
          // Without params the path is as literal as it is in a string.
          assertHref(app.link('#alone'), 'orders/:no');
          assertHref(app.link('#bound'), 'orders/8');
          assert.deepStrictEqual(app.errors, []);

          app.link('#filled').click();
          await app.settled();
          assert.strictEqual(app.page, 'order 7');
          assert.strictEqual(app.link('#filled').classList.contains('active'), true);

          app.root.params = { no: '9' };
          await app.settled();
          assertHref(app.link('#bound'), 'orders/9', 'other values');

          app.root.path = 'users/members';
          await app.settled();
          assertHref(app.link('#bound'), 'users/members?no=9', 'another path');

          // A value that no address can carry is a mistake of this link, as it is for a route.
          app.root.path = 'orders/:no';
          app.root.params = { no: '..' };
          await app.settled();
          assertHref(app.link('#bound'), null, 'a value that cannot be written');
          assertLogged(app.errors, ['AUR3166', 'The value \'..\' for the parameter \'no\' of the path \'orders/:no\' cannot stand in an address']);
        });

        it('params that is bound counts while it has no value yet: the parameters of the path wait for it', async function () {
          const app = await open(`
            <a id="optional" load="path: orders/:no?; params.bind: order"></a>
            <a id="required" load="path: orders/:no; params.bind: order"></a>
            <a id="alone" load="path: orders/:no?"></a>
            <au-viewport></au-viewport>`, { order: void 0 });

          // An optional parameter without a value is left out. A required one has nothing to stand in its place: the
          // link has no href, and none that leads to the text of the parameter.
          assertHref(app.link('#optional'), 'orders');
          assertHref(app.link('#required'), null);
          // No params is bound here. The path is taken as it is written, and its `?` starts a query, which is empty.
          assertHref(app.link('#alone'), 'orders/:no');

          app.root.order = { no: '7' };
          await app.settled();
          assertHref(app.link('#optional'), 'orders/7');
          assertHref(app.link('#required'), 'orders/7');
          assertHref(app.link('#alone'), 'orders/:no');
        });

        it('route names a route by its id, with params or without, as an object does under route', async function () {
          const app = await open(`
            <a id="alone" load="route: about"></a>
            <a id="object" load.bind="{ route: 'about' }"></a>
            <a id="with-params" load="route: order; params.bind: { no: 7 }"></a>
            <a id="without-values" load="route: about; params.bind: nothing"></a>
            <a id="bound" load="route.bind: id"></a>
            <au-viewport></au-viewport>`, { id: 'users', nothing: void 0 }, `
            <a id="own" load="route: managers"></a>
            <a id="above" load="route: about"></a>`);

          assertHref(app.link('#alone'), 'about-us');
          assertHref(app.link('#object'), 'about-us');
          assertHref(app.link('#with-params'), 'orders/7');
          assertHref(app.link('#without-values'), 'about-us');
          assertHref(app.link('#bound'), 'users');

          app.link('#alone').click();
          await app.settled();
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.link('#alone').classList.contains('active'), true);

          // In the users page, an id is looked up among the routes of that page first, then among those of the root.
          app.link('#bound').click();
          await app.settled();
          assert.strictEqual(app.page, 'users');
          assertHref(app.link('#own'), 'users/admins');
          assertHref(app.link('#above'), 'about-us');
          assert.strictEqual(app.link('#above').getAttribute('href')!.includes('users'), false, 'the route of the root is not below the users page');

          app.link('#own').click();
          await app.settled();
          assert.strictEqual(app.page, 'users admins');

          app.link('#above').click();
          await app.settled();
          assert.strictEqual(app.page, 'about');
          assert.deepStrictEqual(app.errors, []);
        });

        it('route takes a component in every form that an object takes under route', async function () {
          // A class, its definition, an instance, a function that returns the class, and a module that is to be imported:
          // as a function that starts the import, and as its promise.
          const formsOf = (Type: RouteType): unknown[] => [
            Type,
            CustomElement.getDefinition(Type),
            new Type(),
            () => Type,
            () => Promise.resolve({ default: Type }),
            Promise.resolve({ default: Type }),
          ];
          const app = await open(`
            <a repeat.for="component of abouts" class="about" load="route.bind: component"></a>
            <a repeat.for="component of orders" class="order" load="route.bind: component; params.bind: { no: 7 }"></a>
            <au-viewport></au-viewport>`, { abouts: formsOf(About), orders: formsOf(Order) });

          const abouts = Array.from(app.host.querySelectorAll<HTMLAnchorElement>('a.about'));
          const orders = Array.from(app.host.querySelectorAll<HTMLAnchorElement>('a.order'));
          assert.strictEqual(abouts.length, 6);
          assert.strictEqual(orders.length, 6);
          abouts.forEach((link, i) => assertHref(link, 'about-us', `form ${i}`));
          orders.forEach((link, i) => assertHref(link, 'orders/7', `form ${i} with params`));
          assert.deepStrictEqual(app.errors, []);

          orders[5].click();
          await app.settled();
          assert.strictEqual(app.page, 'order 7');
        });

        it('attribute and active work with a path as they do with a route', async function () {
          const app = await open(`
            <a id="by-path" load="path: about-us; attribute: data-to; active.bind: pathIsActive"></a>
            <a id="by-route" load="route: about; attribute: data-to; active.bind: routeIsActive"></a>
            <au-viewport></au-viewport>`);

          for (const id of ['by-path', 'by-route']) {
            const link = app.link(`#${id}`);
            assert.strictEqual(link.getAttribute('data-to')?.endsWith(to('about-us')), true, `${id}: ${link.getAttribute('data-to')}`);
            assert.strictEqual(link.hasAttribute('href'), false, id);
            assert.strictEqual(link.classList.contains('active'), false, id);
          }

          app.link('#by-path').click();
          await app.settled();
          assert.strictEqual(app.page, 'about');
          assert.deepStrictEqual([app.root.pathIsActive, app.root.routeIsActive], [true, true]);
          for (const id of ['by-path', 'by-route']) assert.strictEqual(app.link(`#${id}`).classList.contains('active'), true, id);
        });

        it('context is where the path of a link starts, and where the lookup of its route starts', async function () {
          const app = await open('<a id="users" load="users"></a><au-viewport></au-viewport>', {}, `
            <a id="path" load="path: admins"></a>
            <a id="path-from-parent" load="path: about-us; context.bind: parent"></a>
            <a id="path-from-root" load="path: about-us; context.bind: null"></a>
            <a id="route" load="route: managers"></a>
            <a id="route-from-parent" load="route: users; context.bind: parent"></a>
            <a id="route-from-root" load="route: managers; context.bind: null"></a>`);
          app.link('#users').click();
          await app.settled();
          assert.strictEqual(app.page, 'users');

          assertHref(app.link('#path'), 'users/admins');
          for (const id of ['path-from-parent', 'path-from-root']) {
            assertHref(app.link(`#${id}`), 'about-us', id);
            assert.strictEqual(app.link(`#${id}`).getAttribute('href')!.includes('users'), false, `${id} does not start at the users page`);
          }
          assertHref(app.link('#route'), 'users/admins');
          assertHref(app.link('#route-from-parent'), 'users');
          // The lookup goes upward only, and the root has no route with this id.
          assertHref(app.link('#route-from-root'), null);
          assertLogged(app.errors, ['AUR3405', 'No route has the id \'managers\'. Searched: \'app-root\' (route ids: ']);

          app.link('#path-from-parent').click();
          await app.settled();
          assert.strictEqual(app.page, 'about');
        });

        it('a link without a path and without a route has no href, and nothing to report', async function () {
          const app = await open(`
            <a id="attribute" load.bind="nothing"></a>
            <a id="path" load="path.bind: later; params.bind: { no: 7 }"></a>
            <a id="route" load="route.bind: nothing; params.bind: { no: 7 }"></a>
            <au-viewport></au-viewport>`, { nothing: null, later: void 0 });

          for (const id of ['attribute', 'path', 'route']) {
            assertHref(app.link(`#${id}`), null, id);
            app.link(`#${id}`).click();
          }
          await app.settled();
          assert.deepStrictEqual(app.navigations, []);

          app.root.later = 'orders/:no';
          await app.settled();
          assertHref(app.link('#path'), 'orders/7');
          assert.deepStrictEqual(app.errors, []);
        });

        const mistakes: [what: string, attribute: string, code: string, text: string][] = [
          ['an id that no route has', `load="route: nowhere; params.bind: { tab: 'notes' }"`, 'AUR3405', 'No route has the id \'nowhere\'.'],
          ['an object with an id that no route has', `load.bind="{ route: 'nowhere' }"`, 'AUR3405', 'No route has the id \'nowhere\'.'],
          ['a path where the id of a route belongs', `load="route: users/admins; params.bind: { tab: 'notes' }"`, 'AUR3405', '\'users/admins\' looks like a path, and a route id is never read as a path. Write a path as a path: load="/users/admins" in a template'],
          ['a child that its parent has no route for', `load.bind="{ route: 'users', children: [{ route: 'nowhere' }] }"`, 'AUR3405', 'No route has the id \'nowhere\'. Searched: \'app-root/users-page\' (route ids: \'members\', \'managers\', \'profile\'; 1 not loaded yet). A child is looked up among the routes of the route above it only.'],
          ['a value that the constraint of its parameter rejects', `load="route: order; params.bind: { no: 'seven' }"`, 'AUR3166', 'The value \'seven\' for the parameter \'no\' of the path \'orders/:no{{^\\d+$}}\' does not satisfy the pattern'],
          ['an id that is written for two routes', `load.bind="{ route: 'same' }"`, 'AUR3406', 'The id \'same\' is written for more than one route of \'app-root\''],
        ];
        for (const [what, attribute, code, text] of mistakes) {
          it(`${what} is logged once, and the link has no href`, async function () {
            const app = await open(`<a id="mistake" ${attribute}></a><a id="other" load="about-us"></a><au-viewport></au-viewport>`);

            // Nothing was thrown: the page is there, with its other link.
            assert.strictEqual(app.page, 'home');
            assertHref(app.link('#other'), 'about-us');
            assertHref(app.link('#mistake'), null);
            assertLogged(app.errors, [code, text]);

            // A click on a link without a target opens nothing.
            app.link('#mistake').click();
            await app.settled();
            assert.deepStrictEqual(app.navigations, []);
            assert.strictEqual(app.page, 'home');
            assert.strictEqual(app.link('#mistake').classList.contains('active'), false);
            assert.deepStrictEqual(app.unhandled, []);
            assert.strictEqual(app.errors.length, 1, 'nothing more was logged');
          });
        }

        it('a path under route is the id of no route, and for a link of the root the message names the path from the root', async function () {
          const app = await open('<a id="mistake" load="route: users/admins"></a><a id="path" load="/users/admins"></a><au-viewport></au-viewport>');

          assertHref(app.link('#mistake'), null);
          assertLogged(app.errors, ['AUR3405', 'No route has the id \'users/admins\'.']);
          assertLogged(app.errors, ['AUR3405', '\'users/admins\' looks like a path, and a route id is never read as a path. Write a path as a path: load="/users/admins" in a template (path: /users/admins next to other options), { path: \'/users/admins\' } in code.']);

          app.link('#mistake').click();
          await app.settled();
          assert.deepStrictEqual(app.navigations, []);
          assert.strictEqual(app.page, 'home');

          // Written as the message says, the link is the path that it was meant to be.
          assertHref(app.link('#path'), 'users/admins');
          app.link('#path').click();
          await app.settled();
          assert.strictEqual(app.page, 'users admins');
          assert.strictEqual(app.errors.length, 1, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a path under route is the id of no route, and for a link below the root the message names the path as it is written', async function () {
          const app = await open('<a id="users" load="users"></a><au-viewport></au-viewport>', {}, `
            <a id="mistake" load="route: members/all"></a>
            <a id="up" load="route: ../about-us"></a>
            <a id="from-root" load="route: users/admins; context.bind: null"></a>
            <a id="path" load="../about-us"></a>`);
          app.link('#users').click();
          await app.settled();
          assert.strictEqual(app.page, 'users');

          for (const id of ['mistake', 'up', 'from-root']) assertHref(app.link(`#${id}`), null, id);
          assertLogged(
            app.errors,
            // The lookup started at the users page, and so does a path of this link.
            ['AUR3405', '\'members/all\' looks like a path, and a route id is never read as a path. Write a path as a path: load="members/all" in a template (path: members/all next to other options), { path: \'members/all\' } in code.'],
            ['AUR3405', '\'../about-us\' looks like a path, and a route id is never read as a path. Write a path as a path: load="../about-us" in a template (path: ../about-us next to other options), { path: \'../about-us\' } in code.'],
            // With the root for its context, the link is one of the root.
            ['AUR3405', '\'users/admins\' looks like a path, and a route id is never read as a path. Write a path as a path: load="/users/admins" in a template (path: /users/admins next to other options), { path: \'/users/admins\' } in code.'],
          );

          // Written as the message says, the link is the path that it was meant to be.
          assertHref(app.link('#path'), 'about-us');
          app.link('#path').click();
          await app.settled();
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.errors.length, 3, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        // What `route` does not take, with what the message says that the link has.
        const misplaced: [what: string, attribute: string, has: string][] = [
          ['an instruction object', `load="route.bind: { route: 'about' }"`, 'an instruction object under \'route\': {"route":"about"}'],
          ['an instruction object next to params', `load="route.bind: { component: 'order' }; params.bind: { no: 7 }"`, 'an instruction object under \'route\': {"component":"order"}'],
          ['an instruction object that holds a path', `load="route.bind: { path: 'about-us' }"`, 'an instruction object under \'route\': {"path":"about-us"}'],
          ['an array', `load="route.bind: ['about-us']"`, 'an array under \'route\': ["about-us"]'],
          ['a path next to it', `load="path: about-us; route: about"`, 'both a path and a route'],
        ];
        for (const [what, attribute, has] of misplaced) {
          it(`route with ${what} is logged once, and the link has no href`, async function () {
            const app = await open(`<a id="mistake" ${attribute}></a><a id="other" load="about-us"></a><au-viewport></au-viewport>`);

            // Nothing was thrown: the page is there, with its other link.
            assert.strictEqual(app.page, 'home');
            assertHref(app.link('#other'), 'about-us');
            assertHref(app.link('#mistake'), null);
            assertLogged(app.errors, ['AUR3412', `The load attribute of a link has ${has}.`]);
            // The message says where such a target belongs.
            assert.strictEqual(String(app.errors[0]).includes('load.bind="..."'), true, String(app.errors[0]));

            // A click on a link without a target opens nothing.
            app.link('#mistake').click();
            await app.settled();
            assert.deepStrictEqual(app.navigations, []);
            assert.strictEqual(app.page, 'home');
            assert.deepStrictEqual(app.unhandled, []);
            assert.strictEqual(app.errors.length, 1, 'nothing more was logged');
          });
        }

        it('a link that a binding gives a path and a route says so, and goes by the one that is left', async function () {
          const app = await open('<a load="path.bind: path; route.bind: id"></a><au-viewport></au-viewport>', { path: 'users/members', id: null });
          assertHref(app.link(), 'users/members');

          app.root.id = 'about';
          await app.settled();
          assertHref(app.link(), null, 'a path and a route');
          assertLogged(app.errors, ['AUR3412', 'The load attribute of a link has both a path and a route.']);

          app.root.path = null;
          await app.settled();
          assertHref(app.link(), 'about-us', 'the route alone');
          assert.strictEqual(app.errors.length, 1, 'nothing more was logged');

          app.link().click();
          await app.settled();
          assert.strictEqual(app.page, 'about');
        });

        it('every later change of a value is covered: one log entry for each value that names no route', async function () {
          const app = await open(
            '<a id="target" load.bind="target"></a><a id="order" load="route.bind: id; params.bind: params"></a><au-viewport></au-viewport>',
            { target: { route: 'about' }, id: 'order', params: { no: '7' } },
          );
          const target = app.link('#target');
          const order = app.link('#order');
          assertHref(target, 'about-us');
          assertHref(order, 'orders/7');

          target.click();
          await app.settled();
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(target.classList.contains('active'), true);

          app.root.target = { route: 'nowhere' };
          await app.settled();
          assertHref(target, null, 'a target that names no route');
          assert.strictEqual(target.classList.contains('active'), false);
          assertLogged(app.errors, ['AUR3405', 'No route has the id \'nowhere\'.']);

          app.root.target = { route: 'elsewhere' };
          await app.settled();
          assertHref(target, null, 'another target that names no route');
          assertLogged(app.errors, ['AUR3405', '\'nowhere\''], ['AUR3405', 'No route has the id \'elsewhere\'.']);

          app.root.target = { route: 'users', children: [{ route: 'managers' }] };
          await app.settled();
          assertHref(target, 'users/admins', 'a target that names a route again');
          assert.strictEqual(app.errors.length, 2);

          app.root.params = { no: 'seven' };
          await app.settled();
          assertHref(order, null, 'a value that the route does not take');
          assertLogged(app.errors, ['AUR3405', '\'nowhere\''], ['AUR3405', '\'elsewhere\''], ['AUR3166', 'The value \'seven\' for the parameter \'no\'']);

          app.root.params = { no: '8' };
          await app.settled();
          assertHref(order, 'orders/8', 'a value that the route takes');

          app.root.id = 'nowhere';
          await app.settled();
          assertHref(order, null, 'an id that no route has');
          assert.strictEqual(app.errors.length, 4);
          assert.strictEqual(String(app.errors[3]).includes('AUR3405: No route has the id \'nowhere\'.'), true);
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link that has to wait for its route logs the error when it is there', async function () {
          // A component can be behind a route that is loaded on demand, so the reports page is loaded before the link
          // can tell that no route has this one.
          const app = await open('<a load.bind="target"></a><au-viewport></au-viewport>', { target: Missing });

          assert.strictEqual(app.page, 'home');
          assertHref(app.link(), null);
          assertLogged(app.errors, ['AUR3405', 'No route has the component \'missing-page\'.']);
          assert.strictEqual(app.imports.reports, 1);

          app.root.target = Reports;
          await app.settled();
          assertHref(app.link(), 'reports');

          app.root.target = { route: Missing, params: { tab: 'notes' } };
          await app.settled();
          assertHref(app.link(), null);
          assert.strictEqual(app.errors.length, 2);
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a child is looked up where the component of its parent is there, and nothing is imported for that', async function () {
          const app = await open(`<a load.bind="{ route: 'users', children: [{ route: 'profile' }] }"></a><au-viewport></au-viewport>`);

          // The users layout has the route, and the id of a route is part of its configuration: the page behind it
          // stays where it is.
          assertHref(app.link(), 'users/profile');
          assert.deepStrictEqual(app.imports, { reports: 0, profile: 0 });
          assert.deepStrictEqual(app.errors, []);

          app.link().click();
          await app.settled();
          assert.strictEqual(app.page, 'users profile');
          assert.deepStrictEqual(app.imports, { reports: 0, profile: 1 });
        });

        it('below a route that is loaded on demand, a child is not looked up for the href and nothing is imported: the click looks it up', async function () {
          const app = await open(`
            <a id="known" load.bind="{ route: 'reports', children: [{ route: 'summary' }] }"></a>
            <a id="unknown" load.bind="{ route: 'reports', children: [{ route: 'nowhere' }] }"></a>
            <au-viewport></au-viewport>`);

          // The routes of the reports page are not known before the page is loaded, and a link does not load it. Its
          // href has the ids as they are written: the path of the summary is `overview`.
          assertHref(app.link('#known'), 'reports/summary');
          assertHref(app.link('#unknown'), 'reports/nowhere');
          assert.strictEqual(app.imports.reports, 0, 'no link has loaded the page');
          assert.deepStrictEqual(app.errors, []);

          // The navigation of the click loads the page and looks the child up. What it does not find is an unknown
          // route: the navigation is cancelled, the previous page is restored, and the router logs why.
          app.link('#unknown').click();
          await app.settled();
          assert.strictEqual(app.imports.reports, 1);
          assert.deepStrictEqual(app.navigations, ['start', 'cancel', 'start', 'end']);
          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.errors.length, 1);
          assert.strictEqual(String(app.errors[0]).startsWith('AUR3271:'), true, 'the router has logged the failed navigation');
          assert.deepStrictEqual(app.unhandled, [], 'the click leaves nothing unhandled');

          app.link('#known').click();
          await app.settled();
          assert.strictEqual(app.page, 'reports summary');
          assert.strictEqual(app.imports.reports, 1);
        });

        it('the click of a link never leaves a rejected promise unhandled', async function () {
          // A path that names no route.
          const app = await open('<a load="nowhere"></a><au-viewport></au-viewport>');
          assertHref(app.link(), 'nowhere');

          app.link().click();
          await app.settled();

          assert.deepStrictEqual(app.navigations, ['start', 'cancel', 'start', 'end']);
          assert.strictEqual(app.page, 'home');
          assert.strictEqual(String(app.errors[0]).startsWith('AUR3271:'), true, 'the router has logged the failed navigation');
          assert.deepStrictEqual(app.unhandled, []);
        });
      });
    }
  });

  /**
   * A link is brought up to date when a navigation has ended. Its href is written again from the instructions that the
   * link has, so that it follows the pages above the link, and a link to a query or to a fragment alone gets the
   * address of the page that is shown by then. Nothing is looked up for that, nothing is loaded, and nothing is
   * reported a second time. Only a link whose target named no route is looked up again, among the routes that are
   * known by then. Whatever goes wrong while a link is brought up to date stays with that link: the navigation has
   * ended.
   */
  describe('a link after a navigation', function () {
    const origin = 'https://example.test';

    /** What the router logs: an error as it was raised, or the text of its message, and the text of a warning. */
    class RouterLog implements ISink {
      public readonly errors: (string | Error)[] = [];
      public readonly warnings: string[] = [];
      public handleEvent(event: ILogEvent): void {
        if (event.severity >= LogLevel.error) this.errors.push(event.message);
        else if (event.severity === LogLevel.warn) this.warnings.push(String(event.message));
      }
    }

    /** A component that is a link: it takes the href that the load attribute gives it, and counts how often. */
    @customElement({ name: 'nav-item', template: '<au-slot></au-slot>' })
    class NavItem {
      public writes: number = 0;
      private value: string | null = null;
      public get href(): string | null { return this.value; }
      public set href(value: string | null) {
        ++this.writes;
        this.value = value;
      }
    }

    /** What the tests reach of the members page. */
    interface IMembers {
      readonly context: IRouteContext;
      /** The href of the first link of the page, read when the page was attached. */
      readonly hrefWhenAttached: string | null;
    }

    interface IAppOptions {
      /** Markup of the root component, in front of its viewports. */
      root?: string;
      /** What the markup of the root component is bound to. */
      state?: Record<string, unknown>;
      /** Markup of the page of a project, in front of the viewport for its tabs. */
      project?: string;
      /** Markup of the overview tab of a project. */
      overview?: string;
      /** Markup of the members page. */
      members?: string;
      /** The viewports of the root component. */
      viewports?: string;
      /** The application path that is open when the test begins. */
      at?: string;
      /** The router option `useEagerLoading`: every route configuration is read when the application starts. */
      eager?: boolean;
      /** The router option `restorePreviousRouteTreeOnError`: a navigation that failed is followed by one that restores the page. */
      restore?: boolean;
      /** What is registered next to the router. */
      registrations?: unknown[];
    }

    /** Counts how often the href of `link` is written from now on, whatever is written. */
    function countWrites(link: HTMLElement): { count: number } {
      const writes = { count: 0 };
      const { setAttribute, removeAttribute } = link;
      link.setAttribute = function (name: string, value: string): void {
        if (name === 'href') ++writes.count;
        setAttribute.call(this, name, value);
      };
      link.removeAttribute = function (name: string): void {
        if (name === 'href' && this.hasAttribute(name)) ++writes.count;
        removeAttribute.call(this, name);
      };
      return writes;
    }

    /**
     * What a navigation ends with: what its promise resolves to, or `'pending'` where it has not ended after two
     * seconds. The navigations of these tests take some twenty milliseconds, also on a machine that is busy.
     */
    function outcomeOf(navigation: boolean | Promise<boolean>): Promise<boolean | 'pending'> {
      return Promise.race([navigation, new Promise<'pending'>(resolve => setTimeout(() => resolve('pending'), 2000))]);
    }

    /** Asserts that the log has exactly these errors, each logged as the error that was raised. */
    function assertLogged(errors: readonly (string | Error)[], ...expected: [code: string, text: string][]): void {
      assert.strictEqual(errors.length, expected.length, `the number of errors in the log: ${errors.map(String).join(' | ')}`);
      expected.forEach(([code, text], i) => {
        const error = errors[i];
        assert.instanceOf(error, Error, `log entry ${i} is the error that was raised`);
        assert.strictEqual((error as Error).message.startsWith(`${code}:`), true, `expected ${code}, got: ${(error as Error).message}`);
        assert.strictEqual((error as Error).message.includes(text), true, `expected '${text}' in: ${(error as Error).message}`);
      });
    }

    for (const useHash of [false, true]) {
      describe(useHash ? 'hash mode' : 'history mode', function () {
        /** The address of an application path, as a link renders it and as the router writes it to the history. */
        const address = (path: string) => `${origin}/${useHash ? '#/' : ''}${path}`;

        const apps: (() => Promise<void>)[] = [];
        afterEach(async function () {
          for (const stop of apps.splice(0)) await stop();
        });

        // An application with a few pages. Route configuration is cached per component class, so every application
        // gets classes of its own.
        //
        //     app-root          '' (home) | about | projects/:id | users | reports | archive/:year
        //       project-page    overview | tasks
        //       users-page      members | admins
        //         members-page  details
        //
        // The page of a project stays when another project is opened: it is told of the other project, and its links
        // are the elements that they were. The reports page is loaded on demand, and only its module says that its
        // route has the id `reports-home`. The archive page is loaded on demand as well, and its module says that
        // its route has the id `archive-year`.
        async function open({ root = '', state = {}, project = '', overview = '', members = '', viewports = '<au-viewport></au-viewport>', at = '', eager = false, restore = true, registrations = [] }: IAppOptions = {}) {
          /** The pages of a project that were created, in that order. */
          const created: string[] = [];
          const imports = { reports: 0 };
          /** What a test changes about the pages while the application runs. */
          const pages = {
            /** Whether the reports page refuses to be loaded. */
            reportsRefuse: false,
            /** Whether the reports page fails while it is loaded. */
            reportsFail: false,
            /** Whether the members page takes a while to be unloaded. */
            membersLinger: false,
            /** The project that refuses to be shown, after a while. */
            projectRefused: '',
          };

          @customElement({ name: 'home-page', template: 'home' })
          class Home { }

          @customElement({ name: 'about-page', template: 'about' })
          class About { }

          @customElement({ name: 'overview-page', template: `overview${overview}` })
          class Overview {
            public constructor() { created.push('overview'); }
          }

          @customElement({ name: 'tasks-page', template: 'tasks' })
          class Tasks { }

          @route({ routes: [{ path: 'overview', component: Overview }, { path: 'tasks', component: Tasks }] })
          @customElement({ name: 'project-page', template: `project \${id}${project} <au-viewport></au-viewport>` })
          class Project {
            public id: string = '';
            public constructor() { created.push('project'); }
            public canLoad(params: Params): boolean | Promise<boolean> {
              return params.id !== pages.projectRefused || new Promise(resolve => setTimeout(() => resolve(false), 20));
            }
            public loading(params: Params): void { this.id = params.id!; }
          }

          @customElement({ name: 'details-page', template: 'details' })
          class Details { }

          @route({ routes: [{ path: 'details', component: Details }] })
          @customElement({ name: 'members-page', template: `members${members} <au-viewport></au-viewport>` })
          class Members implements IMembers {
            public readonly context: IRouteContext = resolve(IRouteContext);
            public hrefWhenAttached: string | null = null;
            private readonly host: HTMLElement = resolve(INode) as HTMLElement;

            public attached(): void {
              this.hrefWhenAttached = this.host.querySelector('a')?.getAttribute('href') ?? null;
            }

            public unloading(): void | Promise<void> {
              if (pages.membersLinger) return new Promise(resolve => setTimeout(resolve, 20));
            }
          }

          @customElement({ name: 'admins-page', template: 'admins' })
          class Admins { }

          @route({ routes: [{ path: 'members', component: Members }, { path: 'admins', component: Admins }] })
          @customElement({ name: 'users-page', template: 'users <au-viewport></au-viewport>' })
          class Users { }

          @route({ id: 'reports-home' })
          @customElement({ name: 'reports-page', template: 'reports' })
          class Reports {
            public canLoad(): boolean { return !pages.reportsRefuse; }
            public loading(): void {
              if (pages.reportsFail) throw new Error('the reports are not there');
            }
          }

          @route({ id: 'archive-year' })
          @customElement({ name: 'archive-page', template: 'archive' })
          class Archive { }

          @route({
            routes: [
              { path: '', component: Home },
              { path: 'about', component: About },
              { path: 'projects/:id', component: Project, transitionPlan: 'invoke-lifecycles' },
              { path: 'users', component: Users },
              // stand-in for `component: () => import('./reports-page')`
              { path: 'reports', component: (() => { ++imports.reports; return Promise.resolve({ default: Reports }); }) as unknown as RouteType },
              // stand-in for `component: () => import('./archive-page')`
              { path: 'archive/:year', component: (() => Promise.resolve({ default: Archive })) as unknown as RouteType },
            ],
          })
          @customElement({ name: 'app-root', template: `${root}${viewports}` })
          class Root {
            public constructor() { Object.assign(this, state); }
          }

          const ctx = TestContext.create();
          const { container } = ctx;
          container.register(
            // `window`, as far as the router uses it: the links of these tests are rendered for a site at `origin`.
            Registration.instance(IWindow, {
              name: '',
              document: { baseURI: `${origin}/` },
              addEventListener() { /* noop */ },
              removeEventListener() { /* noop */ },
            }),
            TestRouterConfiguration.for(LogLevel.warn, [RouterLog]),
            RouterConfiguration.customize({ useUrlFragmentHash: useHash, useEagerLoading: eager, restorePreviousRouteTreeOnError: restore }),
            ...registrations,
          );
          const router = container.get(IRouter);
          // A navigation that fails is for whoever started it to handle. What nobody handles ends up here.
          const unhandled: unknown[] = [];
          const onNode = (reason: unknown): void => { unhandled.push(reason); };
          const onBrowser = (event: PromiseRejectionEvent): void => { unhandled.push(event.reason); event.preventDefault(); };
          const inNode = typeof process !== 'undefined' && typeof process.on === 'function';
          if (inNode) process.on('unhandledRejection', onNode);
          else addEventListener('unhandledrejection', onBrowser);

          const au = new Aurelia(container);
          const host = ctx.createElement('div');
          let started = false;
          apps.push(async () => {
            if (inNode) process.off('unhandledRejection', onNode);
            else removeEventListener('unhandledrejection', onBrowser);
            // An application that did not start has nothing to stop: it would report its failure once more.
            if (!started) return;
            // A test that fails can leave a navigation under way. It is let finish, or the stop fails as well.
            for (let i = 0; router.isNavigating && i < 100; ++i) await new Promise(resolve => setTimeout(resolve));
            await au.stop(true);
          });
          await au.app({ component: Root, host }).start();
          started = true;
          if (at !== '') assert.strictEqual(await router.load(at), true, `opening ${at}`);
          const location = container.get<MockBrowserHistoryLocation>(ILocation);

          return {
            host,
            router,
            events: container.get(IRouterEvents),
            root: au.root.controller.viewModel as Record<string, unknown>,
            About,
            pages,
            created,
            imports,
            log: container.getAll(ISink).find(sink => sink instanceof RouterLog) as RouterLog,
            unhandled,
            /** The rendered page, as the user reads it. */
            get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
            /** The address that the application last wrote to the history. */
            get address(): string { return location.path; },
            link(selector: string = 'a'): HTMLAnchorElement { return host.querySelector<HTMLAnchorElement>(selector)!; },
            /** A component that is on the page. */
            component<T extends object>(name: string): T { return CustomElement.for<T>(host.querySelector(name)!).viewModel; },
            /** Waits until the router has finished what it is doing, and until an unhandled rejection would have been reported. */
            async settled(): Promise<void> {
              await tasksSettled();
              for (let i = 0; i < 5 || router.isNavigating && i < 100; ++i) await new Promise(resolve => setTimeout(resolve));
              await tasksSettled();
            },
          };
        }

        for (const eager of [false, true]) {
          it(`the href follows the parameters of the pages above the link, where a navigation keeps those pages${eager ? ' - with useEagerLoading' : ''}`, async function () {
            const app = await open({
              project: '<a id="path" load="tasks"></a><a id="route" load="route: tasks"></a>',
              overview: '<a id="up" load="../tasks"></a>',
              at: 'projects/1/overview',
              eager,
            });
            assert.strictEqual(app.page, 'project 1 overview');
            const links = ['path', 'route', 'up'].map(id => app.link(`#${id}`));
            for (const link of links) assert.strictEqual(link.getAttribute('href'), address('projects/1/tasks'), `${link.id} at project 1`);

            assert.strictEqual(await app.router.load('projects/2/overview'), true);

            // The pages are the ones that they were, with the links that they had.
            assert.strictEqual(app.page, 'project 2 overview');
            assert.deepStrictEqual(app.created, ['project', 'overview']);
            for (const link of links) assert.strictEqual(link.getAttribute('href'), address('projects/2/tasks'), `${link.id} at project 2`);

            // Which is where a click leads.
            links[0].click();
            await app.settled();
            assert.strictEqual(app.page, 'project 2 tasks');
            assert.strictEqual(app.address, address('projects/2/tasks'));
          });
        }

        it('a link to a query or to a fragment alone has the address of the page that is shown, after every navigation', async function () {
          // In hash mode the text behind a `#` is the route, so only a query is written like this there.
          const app = await open({ root: `<a id="query" load="?page=2"></a>${useHash ? '' : '<a id="fragment" load="#top"></a>'}` });
          const query = app.link('#query');
          assert.strictEqual(query.getAttribute('href'), address('?page=2'), 'at the start page');

          assert.strictEqual(await app.router.load('users/members'), true);
          assert.strictEqual(query.getAttribute('href'), address('users/members?page=2'), 'at the members page');

          assert.strictEqual(await app.router.load('about'), true);
          assert.strictEqual(query.getAttribute('href'), address('about?page=2'), 'at the about page');

          if (!useHash) {
            const fragment = app.link('#fragment');
            assert.strictEqual(fragment.getAttribute('href'), address('about#top'), 'the fragment at the about page');

            // The fragment keeps the query that the page has by now. The query of the other link is its own.
            assert.strictEqual(await app.router.load('?page=3'), true);
            assert.strictEqual(fragment.getAttribute('href'), address('about?page=3#top'), 'the fragment behind the query of the page');
            assert.strictEqual(query.getAttribute('href'), address('about?page=2'), 'the query of the link');
          }

          // The href is what a click writes to the history.
          query.click();
          await app.settled();
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.address, address('about?page=2'));
        });

        it('a link in a page that is being loaded has the address of the page before it, until the navigation ends', async function () {
          const app = await open({ members: '<a load="?page=2"></a>', at: 'about' });

          assert.strictEqual(await app.router.load('users/members'), true);

          assert.strictEqual(app.component<IMembers>('members-page').hrefWhenAttached, address('about?page=2'), 'while the page is loaded');
          assert.strictEqual(app.link().getAttribute('href'), address('users/members?page=2'), 'when the navigation has ended');
        });

        it('with LegacyUrlSyntax a link to a query has the address as that syntax writes it', async function () {
          const app = await open({
            root: '<a load="?page=2"></a>',
            viewports: 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right"></au-viewport>]',
            registrations: [LegacyUrlSyntax],
          });

          assert.strictEqual(await app.router.load([{ route: 'about', viewport: 'left' }, { route: 'reports', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[about] right[reports]');
          assert.strictEqual(app.link().getAttribute('href'), address('about+reports?page=2'));

          app.link().click();
          await app.settled();
          assert.strictEqual(app.page, 'left[about] right[reports]');
          assert.strictEqual(app.address, address('about+reports?page=2'));
        });

        it('an href that did not change is not written again', async function () {
          const app = await open({
            root: '<a id="fixed" load="about"></a><a id="query" load="?page=2"></a>',
            project: '<a id="tab" load="tasks"></a>',
            at: 'projects/1/overview',
          });
          const fixed = countWrites(app.link('#fixed'));
          const query = countWrites(app.link('#query'));
          const tab = countWrites(app.link('#tab'));
          const writes = () => ({ fixed: fixed.count, query: query.count, tab: tab.count });

          // Another tab of the same project: only the address of the page is another one.
          assert.strictEqual(await app.router.load('projects/1/tasks'), true);
          assert.deepStrictEqual(writes(), { fixed: 0, query: 1, tab: 0 }, 'another tab');
          assert.strictEqual(app.link('#query').getAttribute('href'), address('projects/1/tasks?page=2'));

          // The page gets the query that the link leads to: nothing is another href for it.
          assert.strictEqual(await app.router.load('?page=2'), true);
          assert.deepStrictEqual(writes(), { fixed: 0, query: 1, tab: 0 }, 'the query of the link');

          assert.strictEqual(await app.router.load('projects/2/tasks'), true);
          assert.deepStrictEqual(writes(), { fixed: 0, query: 2, tab: 1 }, 'another project');
          assert.strictEqual(app.link('#fixed').getAttribute('href'), address('about'));
          assert.strictEqual(app.link('#query').getAttribute('href'), address('projects/2/tasks?page=2'));
          assert.strictEqual(app.link('#tab').getAttribute('href'), address('projects/2/tasks'));
        });

        it('a link on a component gets its href as a property of that component, and only where it changed', async function () {
          const app = await open({ project: '<nav-item load="tasks"></nav-item>', at: 'projects/1/overview', registrations: [NavItem] });
          const item = app.component<NavItem>('nav-item');
          assert.strictEqual(item.href, address('projects/1/tasks'));
          const writes = item.writes;

          assert.strictEqual(await app.router.load('projects/1/tasks'), true);
          assert.strictEqual(item.writes, writes, 'another tab of the same project');

          assert.strictEqual(await app.router.load('projects/2/tasks'), true);
          assert.strictEqual(item.href, address('projects/2/tasks'));
          assert.strictEqual(item.writes, writes + 1, 'another project');
        });

        it('what a link has said is not said again after a navigation, and is said again when a value changes', async function () {
          const app = await open({
            root: '<a id="unknown" load="route.bind: id"></a><a id="both" load.bind="targets"></a>',
            state: { id: 'nowhere', targets: ['about', 'users'] },
          });
          // AUR3411: a path has room for one of two targets, and a development build says which one it leaves out.
          const leftOut = () => app.log.warnings.filter(text => text.startsWith('AUR3411:'));
          assertLogged(app.log.errors, ['AUR3405', 'No route has the id \'nowhere\'.']);
          assert.strictEqual(leftOut().length, 1, `the warnings when the link is bound: ${leftOut().join(' | ')}`);
          assert.strictEqual(leftOut()[0].startsWith('AUR3411: The path \'about\' leaves out \'users\''), true, leftOut()[0]);

          for (const path of ['about', 'users/members', 'projects/1/tasks']) assert.strictEqual(await app.router.load(path), true, path);

          assert.strictEqual(app.link('#unknown').getAttribute('href'), null);
          assert.strictEqual(app.link('#both').getAttribute('href'), address('about'));
          assert.strictEqual(app.log.errors.length, 1, 'the errors after three navigations');
          assert.strictEqual(leftOut().length, 1, 'the warnings after three navigations');

          app.root.id = 'elsewhere';
          app.root.targets = ['users', 'about'];
          await app.settled();
          assertLogged(app.log.errors, ['AUR3405', '\'nowhere\''], ['AUR3405', 'No route has the id \'elsewhere\'.']);
          assert.strictEqual(leftOut().length, 2, 'the warnings for the other value');
          assert.strictEqual(leftOut()[1].startsWith('AUR3411: The path \'users\' leaves out \'about\''), true, leftOut()[1]);

          assert.strictEqual(await app.router.load('about'), true);
          assert.strictEqual(app.log.errors.length, 2, 'the errors after one more navigation');
          assert.strictEqual(leftOut().length, 2, 'the warnings after one more navigation');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('the instructions of a link are not created again: a function that gives its component is called once', async function () {
          const app = await open({ root: '<a load="route.bind: component"></a>' });
          let calls = 0;
          app.root.component = () => { ++calls; return app.About; };
          await app.settled();
          assert.strictEqual(app.link().getAttribute('href'), address('about'));
          assert.strictEqual(calls, 1, 'when the link got its value');

          for (const path of ['users/members', 'projects/1/tasks', 'about']) assert.strictEqual(await app.router.load(path), true, path);

          assert.strictEqual(calls, 1, 'after three navigations');
          assert.strictEqual(app.link().getAttribute('href'), address('about'));
        });

        it('a link that still waits for its route is left as it is', async function () {
          const app = await open({ root: '<a load.bind="target"></a>' });
          // A module that is on its way: there is no href before its component can be looked up.
          let arrive!: (module: { default: unknown }) => void;
          app.root.target = new Promise(resolve => { arrive = resolve; });
          await app.settled();

          assert.strictEqual(await app.router.load('users/members'), true);
          assert.strictEqual(app.link().getAttribute('href'), null, 'while the module is on its way');

          arrive({ default: app.About });
          await app.settled();
          assert.strictEqual(app.link().getAttribute('href'), address('about'), 'when the module has arrived');
          assert.deepStrictEqual(app.log.errors, []);
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link whose module did not load is left as it is: nothing is imported for it after a navigation', async function () {
          const app = await open({ root: '<a load.bind="target"></a>' });
          // stand-in for `() => import('./some-page')`, where the module does not arrive
          let imports = 0;
          app.root.target = () => { ++imports; return Promise.reject(new Error('the module did not load')); };
          await app.settled();
          assert.strictEqual(app.link().getAttribute('href'), null);
          assert.strictEqual(imports, 1, 'when the link got its value');
          assert.strictEqual(app.log.errors.length, 1, `the errors in the log: ${app.log.errors.map(String).join(' | ')}`);

          for (const path of ['about', 'users/members']) assert.strictEqual(await app.router.load(path), true, path);
          await app.settled();

          assert.strictEqual(imports, 1, 'after two navigations');
          assert.strictEqual(app.link().getAttribute('href'), null);
          assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        // Only a link that names its route by an id is looked up again: a navigation can have brought that id. A
        // function is called where it is looked up, and a module that it imports is the same one after any navigation.
        it('a link to a component that no route has is left as it is: the function that gives the component is called once', async function () {
          @customElement({ name: 'orphan-page', template: 'orphan' })
          class Orphan { }

          const app = await open({ root: '<a id="path" load.bind="target"></a><a id="route" load="route.bind: target"></a>' });
          // stand-in for `() => import('./orphan-page')`
          let imports = 0;
          app.root.target = () => { ++imports; return Promise.resolve({ default: Orphan }); };
          await app.settled();
          assert.deepStrictEqual([app.link('#path').getAttribute('href'), app.link('#route').getAttribute('href')], [null, null]);
          assert.strictEqual(imports, 2, 'once for each link, when it got its value');
          assertLogged(app.log.errors, ['AUR3405', 'No route has the component \'orphan-page\'.'], ['AUR3405', 'No route has the component \'orphan-page\'.']);

          for (const path of ['about', 'users/members', 'reports']) assert.strictEqual(await app.router.load(path), true, path);
          await app.settled();

          assert.strictEqual(imports, 2, 'after three navigations');
          assert.deepStrictEqual([app.link('#path').getAttribute('href'), app.link('#route').getAttribute('href')], [null, null]);
          assert.strictEqual(app.log.errors.length, 2, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link by an id that only a module declares has its href when a navigation has loaded that module', async function () {
          const app = await open({ root: '<a id="by-id" load="route: reports-home"></a><a id="by-path" load="reports"></a>' });
          const link = app.link('#by-id');
          assert.strictEqual(link.getAttribute('href'), null, 'before the module is loaded');
          assertLogged(app.log.errors, ['AUR3405', 'No route has the id \'reports-home\'.']);

          // The link is looked up again after a navigation, among the routes that are known. Nothing is loaded for it.
          assert.strictEqual(await app.router.load('about'), true);
          assert.strictEqual(link.getAttribute('href'), null, 'after a navigation that loads nothing');
          assert.strictEqual(app.imports.reports, 0);

          // Another link leads to the page, and the navigation of its click loads the module.
          app.link('#by-path').click();
          await app.settled();
          assert.strictEqual(app.page, 'reports');
          assert.strictEqual(app.imports.reports, 1);
          assert.strictEqual(link.getAttribute('href'), address('reports'), 'when the module is loaded');
          assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');

          assert.strictEqual(await app.router.load('about'), true);
          link.click();
          await app.settled();
          assert.strictEqual(app.page, 'reports', 'the page after a click on the link');
          assert.deepStrictEqual(app.unhandled, []);
        });

        // What a link says is what is wrong with it. Where a navigation has brought the route that it names, and
        // that route cannot be shown with what the link has, that is another thing to say.
        it('a link whose id a navigation has brought says once what keeps its route from being shown', async function () {
          const app = await open({ root: '<a load="route: archive-year"></a>' });
          assertLogged(app.log.errors, ['AUR3405', 'No route has the id \'archive-year\'.']);

          // The module of the route declares the id. Its path has a parameter, and the link has no value for it.
          assert.strictEqual(await app.router.load('archive/2020'), true);
          assert.strictEqual(app.page, 'archive');
          assert.strictEqual(app.link().getAttribute('href'), null);
          assertLogged(app.log.errors, ['AUR3405', '\'archive-year\''], ['AUR3166', 'No value for the required parameter \'year\'']);

          for (const path of ['about', 'archive/2021', 'users/members']) assert.strictEqual(await app.router.load(path), true, path);
          assert.strictEqual(app.link().getAttribute('href'), null);
          assert.strictEqual(app.log.errors.length, 2, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('nothing is brought up to date after a navigation that a page refused', async function () {
          const app = await open({ root: '<a load="route: reports-home"></a>' });
          assert.strictEqual(app.link().getAttribute('href'), null);

          // The module is loaded for the navigation, and the page that it brings refuses to be loaded.
          app.pages.reportsRefuse = true;
          assert.strictEqual(await app.router.load('reports'), false);
          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.imports.reports, 1);
          assert.strictEqual(app.link().getAttribute('href'), null, 'after the navigation that was refused');

          assert.strictEqual(await app.router.load('about'), true);
          assert.strictEqual(app.link().getAttribute('href'), address('reports'), 'after a navigation that ended');
          assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
        });

        it('nothing is brought up to date after a navigation that failed', async function () {
          // The router is told not to restore the page: no navigation follows the one that failed.
          const app = await open({ root: '<a load="route: reports-home"></a>', restore: false });

          app.pages.reportsFail = true;
          await assert.rejects(async () => app.router.load('reports'), /the reports are not there/);
          await app.settled();
          assert.strictEqual(app.imports.reports, 1);
          assert.strictEqual(app.link().getAttribute('href'), null, 'after the navigation that failed');

          assert.strictEqual(await app.router.load('about'), true);
          assert.strictEqual(app.link().getAttribute('href'), address('reports'), 'after a navigation that ended');
        });

        // Something that listens for the end of a navigation can answer it with the next navigation. Where it was there
        // before the page with the link, it is told first, and the link is told of the end of the one navigation while
        // the other one is under way. The link is brought up to date for the page that the first one ended with.
        it('a link is brought up to date for the navigation that ended, also where the next one is under way and is then refused', async function () {
          const app = await open({ project: '<a load="tasks"></a>' });
          app.pages.projectRefused = '3';
          let answer = false;
          app.events.subscribe('au:router:navigation-end', () => {
            if (!answer) return;
            answer = false;
            void app.router.load('projects/3/overview');
          });
          assert.strictEqual(await app.router.load('projects/1/overview'), true);
          assert.strictEqual(app.link().getAttribute('href'), address('projects/1/tasks'));

          answer = true;
          assert.strictEqual(await app.router.load('projects/2/overview'), true);
          assert.strictEqual(app.router.isNavigating, true, 'the navigation to the third project is under way');
          assert.strictEqual(app.link().getAttribute('href'), address('projects/2/tasks'), 'while the next navigation is under way');

          await app.settled();
          assert.strictEqual(app.page, 'project 2 overview');
          assert.strictEqual(app.link().getAttribute('href'), address('projects/2/tasks'), 'when the next navigation was refused');
          assert.deepStrictEqual(app.log.errors, []);
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link has nothing to report where the next navigation is taking its page away already', async function () {
          const app = await open({ members: '<a load="details"></a>' });
          // The navigation that answers the one to the members page takes that page away, and takes a while to do so.
          app.pages.membersLinger = true;
          let answered = false;
          app.events.subscribe('au:router:navigation-end', () => {
            if (answered) return;
            answered = true;
            void app.router.load('users');
          });

          assert.strictEqual(await app.router.load('users/members'), true);
          assert.strictEqual(app.router.isNavigating, true, 'the navigation that takes the page away is under way');
          await app.settled();

          assert.strictEqual(app.page, 'users');
          assert.deepStrictEqual(app.log.errors, []);
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link whose routing context is not on the page any more has no href, says so once, and leaves the navigation as it is', async function () {
          // The link is one of the root component, and starts at the members page.
          const app = await open({ root: '<a load="path: details; context.bind: membersContext"></a>', at: 'users/members' });
          const link = app.link();
          app.root.membersContext = app.component<IMembers>('members-page').context;
          await app.settled();
          assert.strictEqual(link.getAttribute('href'), address('users/members/details'));

          // The members page goes, and nothing takes its place: there is no path to it that the link could start from.
          assert.strictEqual(await outcomeOf(app.router.load('users')), true, 'the navigation that the page goes with');
          assert.strictEqual(app.page, 'users');
          assert.strictEqual(link.getAttribute('href'), null, 'the href without the page');
          assert.strictEqual(app.log.errors.length, 1, `the errors in the log: ${app.log.errors.map(String).join(' | ')}`);
          assert.instanceOf(app.log.errors[0], Error, 'logged as the error that was raised');

          // The page is back in its viewport, and the link is what it was.
          assert.strictEqual(await outcomeOf(app.router.load('users/members')), true, 'the navigation that the page comes back with');
          assert.strictEqual(link.getAttribute('href'), address('users/members/details'), 'the href with the page');

          // A navigation that waits behind the one that the page goes with runs as well.
          app.pages.membersLinger = true;
          const going = outcomeOf(app.router.load('users'));
          const waiting = outcomeOf(app.router.load('about'));
          assert.deepStrictEqual(await Promise.all([going, waiting]), [true, true]);
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(link.getAttribute('href'), null, 'the href without the page, once more');
          assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        // A link on a component gives its href to that component, which is code of the application and can throw
        // for a value: here for the `null` that takes the href away. That is no reason to undo a navigation either.
        it('a link on a component that refuses to be left without an href leaves the navigation as it is as well', async function () {
          /** A component that is a link, and that takes a text for its href and nothing else. */
          @customElement({ name: 'strict-item', template: '<au-slot></au-slot>' })
          class StrictItem {
            private value: string = '';
            public get href(): string { return this.value; }
            public set href(value: string) { this.value = value.trim(); }
          }

          // The link is one of the root component, and starts at the members page.
          const app = await open({
            root: '<strict-item load="path: details; context.bind: membersContext; active.bind: isActive"></strict-item>',
            at: 'users/members/details',
            registrations: [StrictItem],
          });
          const item = app.component<StrictItem>('strict-item');
          app.root.membersContext = app.component<IMembers>('members-page').context;
          await app.settled();
          assert.strictEqual(item.href, address('users/members/details'));
          assert.strictEqual(app.root.isActive, true, 'active while its page is shown');

          // The members page goes. The link cannot be brought up to date, and the component throws for having no href.
          assert.strictEqual(await outcomeOf(app.router.load('users')), true, 'the navigation that the page goes with');
          assert.strictEqual(app.page, 'users');
          assert.strictEqual(item.href, address('users/members/details'), 'the component keeps the href that it has');
          assert.strictEqual(app.root.isActive, false, 'active without the page that it starts at');
          assert.strictEqual(app.log.errors.length, 2, `the errors in the log: ${app.log.errors.map(String).join(' | ')}`);
          assert.instanceOf(app.log.errors[0], Error, 'why the link has no href, logged as the error that was raised');
          assert.instanceOf(app.log.errors[1], TypeError, 'what the component threw, logged as the error that was raised');

          // The page is back in its viewport, and the link is what it was.
          assert.strictEqual(await outcomeOf(app.router.load('users/members/details')), true, 'the navigation that the page comes back with');
          assert.strictEqual(item.href, address('users/members/details'), 'the href with the page');
          assert.strictEqual(app.root.isActive, true, 'active when its page is shown again');

          // The page goes once more, with the same two things going wrong. Neither is said a second time.
          assert.strictEqual(await outcomeOf(app.router.load('users')), true, 'the navigation that the page goes with, once more');
          assert.strictEqual(app.page, 'users');
          assert.strictEqual(app.root.isActive, false, 'active without the page, once more');
          assert.strictEqual(app.log.errors.length, 2, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link that could not be brought up to date is not active either', async function () {
          const app = await open({ root: '<a load="path: details; context.bind: membersContext; active.bind: isActive"></a>', at: 'users/members/details' });
          const link = app.link();
          app.root.membersContext = app.component<IMembers>('members-page').context;
          await app.settled();
          assert.strictEqual(link.getAttribute('href'), address('users/members/details'));
          assert.strictEqual(app.root.isActive, true, 'active while its page is shown');

          assert.strictEqual(await app.router.load('users'), true);
          assert.strictEqual(link.getAttribute('href'), null);
          assert.strictEqual(app.root.isActive, false, 'active without the page that it starts at');

          assert.strictEqual(await app.router.load('users/members/details'), true);
          assert.strictEqual(link.getAttribute('href'), address('users/members/details'));
          assert.strictEqual(app.root.isActive, true, 'active when its page is shown again');
        });
      });
    }
  });
});
