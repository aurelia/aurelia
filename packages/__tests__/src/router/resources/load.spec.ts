import { IRouteContext, IRouter, IRouterEvents, IRouteViewModel, LegacyUrlSyntax, LoadCustomAttribute, NavigationInstruction, NavigationStrategy, Params, route, RouteNode, RouterConfiguration, RouteType } from '@aurelia/router';
import { Aurelia, CustomAttribute, CustomElement, customElement, ILocation, INode, IWindow } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { start } from '../_shared/create-fixture.js';
import { Constructable, ILogEvent, ISink, LogLevel, Registration, resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { TestRouterConfiguration } from '../_shared/configuration.js';
import { RouteRecognizer } from '@aurelia/route-recognizer';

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
          assertLogged(app.errors, ['AUR3166', 'The value \'..\' for the parameter \'no\' of the path \'orders/:no\' cannot appear in a URL: a browser treats a segment that is \'.\' or \'..\' as a step in the path, even when it is escaped. To carry such a value, take the parameter \'no\' out of that path and pass the value in \'params\': it then goes into the query.']);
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
          assertLogged(app.errors, ['AUR3405', 'No route has the route id \'managers\'. Searched: \'app-root\' (route ids: ']);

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
          ['an id that no route has', `load="route: nowhere; params.bind: { tab: 'notes' }"`, 'AUR3405', 'No route has the route id \'nowhere\'.'],
          ['an object with an id that no route has', `load.bind="{ route: 'nowhere' }"`, 'AUR3405', 'No route has the route id \'nowhere\'.'],
          ['a path where the id of a route belongs', `load="route: users/admins; params.bind: { tab: 'notes' }"`, 'AUR3405', '\'users/admins\' looks like a path, and \'route\' takes a route id or a component. Use a path with its \'params\' (load="path: /users/admins; params.bind: { tab: \'notes\' }" in a template, { path: \'/users/admins\', params: { tab: \'notes\' } } in code).'],
          ['a child that its parent has no route for', `load.bind="{ route: 'users', children: [{ route: 'nowhere' }] }"`, 'AUR3405', 'No route has the route id \'nowhere\'. Searched: \'app-root/users-page\' (route ids: \'members\', \'managers\', \'profile\'; 1 route not loaded yet). A child is looked up only among the routes of its parent route.'],
          ['a value that the constraint of its parameter rejects', `load="route: order; params.bind: { no: 'seven' }"`, 'AUR3166', 'The value \'seven\' for the parameter \'no\' of the path \'orders/:no{{^\\d+$}}\' does not satisfy the pattern'],
          ['an id that is written for two routes', `load.bind="{ route: 'same' }"`, 'AUR3406', 'The route id \'same\' is given to more than one route in \'app-root\': the routes with the route paths \'first\' and \'second\'. A route id names one route, so give each of them a route id of its own.'],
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
          assertLogged(app.errors, ['AUR3405', 'No route has the route id \'users/admins\'.']);
          assertLogged(app.errors, ['AUR3405', '\'users/admins\' looks like a path, and \'route\' takes a route id or a component. Use a path (load="/users/admins" in a template, \'/users/admins\' in code).']);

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
            ['AUR3405', '\'members/all\' looks like a path, and \'route\' takes a route id or a component. Use a path (load="members/all" in a template, \'members/all\' in code).'],
            ['AUR3405', '\'../about-us\' looks like a path, and \'route\' takes a route id or a component. Use a path (load="../about-us" in a template, \'../about-us\' in code).'],
            // With the root for its context, the link is one of the root.
            ['AUR3405', '\'users/admins\' looks like a path, and \'route\' takes a route id or a component. Use a path (load="/users/admins" in a template, \'/users/admins\' in code).'],
          );

          // Written as the message says, the link is the path that it was meant to be.
          assertHref(app.link('#path'), 'about-us');
          app.link('#path').click();
          await app.settled();
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.errors.length, 3, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        // What `route` does not take, with what the message says that the link has, and what it says to write.
        const bindAnObject = 'The key \'route\' takes a route id or a component; bind an instruction object to the attribute itself (load.bind="{ ... }").';
        const bindAnArray = 'The key \'route\' takes a route id or a component; bind an array to the attribute itself (load.bind="[ ... ]").';
        const misplaced: [what: string, attribute: string, has: string, write: string][] = [
          ['an instruction object', `load="route.bind: { route: 'about' }"`, 'an instruction object in \'route\': { route: \'about\' }', bindAnObject],
          ['an instruction object next to params', `load="route.bind: { component: 'order' }; params.bind: { no: 7 }"`, 'an instruction object in \'route\': { component: \'order\' }', bindAnObject],
          ['an instruction object that holds a path', `load="route.bind: { path: 'about-us' }"`, 'an instruction object in \'route\': { path: \'about-us\' }', bindAnObject],
          ['an array', `load="route.bind: ['about-us']"`, 'an array in \'route\': [\'about-us\']', bindAnArray],
          ['a path next to it', `load="path: about-us; route: about"`, 'both a path and a route', 'Use only one of them (load="some/path" or load="route: some-id; params.bind: { ... }").'],
        ];
        for (const [what, attribute, has, write] of misplaced) {
          it(`route with ${what} is logged once, and the link has no href`, async function () {
            const app = await open(`<a id="mistake" ${attribute}></a><a id="other" load="about-us"></a><au-viewport></au-viewport>`);

            // Nothing was thrown: the page is there, with its other link.
            assert.strictEqual(app.page, 'home');
            assertHref(app.link('#other'), 'about-us');
            assertHref(app.link('#mistake'), null);
            assertLogged(app.errors, ['AUR3412', `The load attribute of a link has ${has}.`]);
            // The message says what to write in its place.
            assert.strictEqual(String(app.errors[0]).includes(`The load attribute of a link has ${has}. ${write}`), true, String(app.errors[0]));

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
          assertLogged(app.errors, ['AUR3405', 'No route has the route id \'nowhere\'.']);

          app.root.target = { route: 'elsewhere' };
          await app.settled();
          assertHref(target, null, 'another target that names no route');
          assertLogged(app.errors, ['AUR3405', '\'nowhere\''], ['AUR3405', 'No route has the route id \'elsewhere\'.']);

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
          assert.strictEqual(String(app.errors[3]).includes('AUR3405: No route has the route id \'nowhere\'.'), true);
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

        // What a link says where its route has something that a route does not take (AUR3412): the whole text of each
        // form, and the spellings that the text gives, as links that work.
        describe('what the error for the route of a link says', function () {
          /** The text of the one error that was logged, without the link to its page. */
          const loggedText = (errors: readonly (string | Error)[]): string => {
            assert.strictEqual(errors.length, 1, `the number of errors in the log: ${errors.map(String).join(' | ')}`);
            return (errors[0] as Error).message.split('\n\nFor more information')[0];
          };

          it('a path next to a route: use one of them, and each of the two is a link that works', async function () {
            const app = await open(`
              <a id="mistake" load="path: about-us; route: about"></a>
              <a id="path" load="about-us"></a>
              <a id="route" load="route: order; params.bind: { no: 7 }"></a>
              <au-viewport></au-viewport>`);

            assertHref(app.link('#mistake'), null);
            assert.strictEqual(
              loggedText(app.errors),
              'AUR3412: The load attribute of a link has both a path and a route. Use only one of them (load="some/path" or load="route: some-id; params.bind: { ... }").',
            );

            assertHref(app.link('#path'), 'about-us');
            assertHref(app.link('#route'), 'orders/7');
            app.link('#route').click();
            await app.settled();
            assert.strictEqual(app.page, 'order 7');
          });

          it('an instruction object in route: the object as it was written, and where such an object is bound', async function () {
            const app = await open(`
              <a id="mistake" load="route.bind: { route: 'about' }"></a>
              <a id="bound" load.bind="{ route: 'about' }"></a>
              <au-viewport></au-viewport>`);

            assertHref(app.link('#mistake'), null);
            assert.strictEqual(
              loggedText(app.errors),
              'AUR3412: The load attribute of a link has an instruction object in \'route\': { route: \'about\' }. The key \'route\' takes a route id or a component; bind an instruction object to the attribute itself (load.bind="{ ... }").',
            );

            assertHref(app.link('#bound'), 'about-us');
            app.link('#bound').click();
            await app.settled();
            assert.strictEqual(app.page, 'about');
          });

          it('an instruction object in route that has a component: the component by the name of its class', async function () {
            const app = await open('<a load="route.bind: { route: About, params: { tab: \'notes\' } }"></a><au-viewport></au-viewport>', { About });

            assert.strictEqual(
              loggedText(app.errors),
              'AUR3412: The load attribute of a link has an instruction object in \'route\': { route: About, params: { tab: \'notes\' } }. The key \'route\' takes a route id or a component; bind an instruction object to the attribute itself (load.bind="{ ... }").',
            );
          });

          it('an array in route: the array as it was written, and where an array is bound', async function () {
            const app = await open(`
              <a id="mistake" load="route.bind: ['about-us']"></a>
              <a id="bound" load.bind="['about-us']"></a>
              <au-viewport></au-viewport>`);

            assertHref(app.link('#mistake'), null);
            assert.strictEqual(
              loggedText(app.errors),
              'AUR3412: The load attribute of a link has an array in \'route\': [\'about-us\']. The key \'route\' takes a route id or a component; bind an array to the attribute itself (load.bind="[ ... ]").',
            );

            assertHref(app.link('#bound'), 'about-us');
            app.link('#bound').click();
            await app.settled();
            assert.strictEqual(app.page, 'about');
          });
        });
      });
    }
  });

  /**
   * A link whose target cannot be shown has no href, is not active, and opens nothing on a click. What keeps the
   * target from being shown is a mistake of the page, which is logged once, as the error that it is. It is never
   * thrown: neither while the link is bound, nor when one of its values changes. Only what a link cannot take for a
   * mistake of its page, such as a component that fails to load, fails the page that binds the link.
   *
   * A parameter without a value is no mistake while the link has a `params` that can still bring the value: the data
   * of a page is often not there yet when its links are bound. Such a link says nothing. A development build warns
   * where the value seems to be there under another key, and a link that has no `params` at all is an error.
   */
  describe('a link whose target cannot be shown', function () {
    /** What the router logs: an error as it was raised, or the text of its message, and the text of a warning. */
    class RouterLog implements ISink {
      public readonly errors: (string | Error)[] = [];
      public readonly warnings: string[] = [];
      public handleEvent(event: ILogEvent): void {
        if (event.severity >= LogLevel.error) this.errors.push(event.message);
        else if (event.severity === LogLevel.warn) this.warnings.push(String(event.message));
      }
    }

    @customElement({ name: 'home-page', template: 'home' })
    class Home { }

    @customElement({ name: 'user-page', template: 'user ${id}' })
    class User {
      public id: string = '';
      public loading(params: Params): void { this.id = params.id!; }
    }

    @customElement({ name: 'product-page', template: 'product' })
    class Product { }

    @customElement({ name: 'search-page', template: 'search' })
    class Search { }

    @customElement({ name: 'reports-page', template: 'reports' })
    class Reports { }

    @customElement({ name: 'account-page', template: 'account' })
    class Account { }

    @customElement({ name: 'member-page', template: 'member' })
    class Member { }

    /** A component that is a link: it takes a text for its href and nothing else. */
    @customElement({ name: 'strict-item', template: '<au-slot></au-slot>' })
    class StrictItem {
      private value: string = '';
      public get href(): string { return this.value; }
      public set href(value: string) { this.value = value.trim(); }
    }

    /** What the tests reach of the workspace page: its routing context, and what its markup is bound to. */
    interface IWorkspace extends Record<string, unknown> {
      readonly context: IRouteContext;
    }

    interface IAppOptions {
      /** Markup of the root component, in front of its viewport: the links of a test. */
      root?: string;
      /** What the markup of the root component is bound to. */
      state?: Record<string, unknown>;
      /** Markup of the workspace page, in front of its viewport: the links of a test that belong to a page below the root. */
      workspace?: string;
      /** What the markup of the workspace page is bound to. */
      workspaceState?: Record<string, unknown>;
      /** The application path that is open when the test begins. */
      at?: string;
    }

    /** What AUR3166 says of a required parameter that has no value. A link adds a sentence behind it. */
    const noValue = (target: string, parameter: string, path: string) => `AUR3166: Unable to eagerly generate path for ${target}; reasons: No value for the required parameter '${parameter}' is provided for the path: '${path}'.`;
    /** What a link adds where it has no params at all. */
    const noParams = 'The link has no \'params\', and so no value for any parameter. Add the values in \'params\' (load="route: ...; params.bind: { id: ... }" in a template, { route: ..., params: { id: ... } } in an object that is bound to load or to href).';
    /** What a link adds, in a development build, where its params have `keys` and no key `missing` for a parameter. */
    const otherKeys = (missing: string, keys: string) => `The link has no href until such a value is there. Its 'params' has no key ${missing}, but it has ${keys}, which no parameter takes. Is a key misspelled?`;
    /** What AUR3408 says of a path of the workspace page that goes above its own start. */
    const aboveItsStart = 'The path \'account/../../reports\', which starts at \'app-root/workspace-page\', goes above its own start: inside a path, \'..\' only removes the segment before it. To start at the parent route, begin the path with \'../\'; to start at the application root, begin it with \'/\'.';
    /** The warnings about a parameter without a value (AUR3166), each without the link to its page at its end. */
    const warned = (log: RouterLog) => log.warnings.filter(text => text.startsWith('AUR3166:')).map(text => text.split('\n\nFor more information')[0]);

    for (const useHash of [false, true]) {
      describe(useHash ? 'hash mode' : 'history mode', function () {
        /** How an href ends that leads to an application path. */
        const to = (path: string) => `${useHash ? '/#/' : '/'}${path}`;

        const apps: (() => Promise<void>)[] = [];
        afterEach(async function () {
          for (const stop of apps.splice(0)) await stop();
        });

        // An application with a few pages. A route with an `id` is named by it.
        //
        //     app-root          '' (home) | user (path users/:id) | product (paths products/:id and skus/:sku) | search | workspace | reports
        //       workspace-page  account | member (path members/:id)
        //
        // The first path of the product takes digits only. The workspace page is a page below the root: it has the
        // links of a test whose paths start there. A link can be on the component `strict-item`.
        async function open({ root = '', state = {}, workspace = '', workspaceState = {}, at = '' }: IAppOptions = {}) {
          @route({ routes: [{ path: 'account', component: Account }, { id: 'member', path: 'members/:id', component: Member }] })
          @customElement({ name: 'workspace-page', template: `workspace ${workspace}<au-viewport></au-viewport>` })
          class Workspace {
            public readonly context: IRouteContext = resolve(IRouteContext);
            public constructor() { Object.assign(this, workspaceState); }
          }

          @route({
            routes: [
              { path: '', component: Home },
              { id: 'user', path: 'users/:id', component: User },
              { id: 'product', path: ['products/:id{{^\\d+$}}', 'skus/:sku'], component: Product },
              { id: 'search', path: 'search', component: Search },
              { path: 'workspace', component: Workspace },
              { path: 'reports', component: Reports },
            ],
          })
          @customElement({ name: 'app-root', template: `${root}<au-viewport></au-viewport>` })
          class Root {
            public constructor() { Object.assign(this, state); }
          }

          const ctx = TestContext.create();
          const { container } = ctx;
          container.register(
            TestRouterConfiguration.for(LogLevel.warn, [RouterLog]),
            RouterConfiguration.customize({ useUrlFragmentHash: useHash, activeClass: 'active' }),
            StrictItem,
          );
          const router = container.get(IRouter);
          const navigations: string[] = [];
          const events = container.get(IRouterEvents);
          for (const type of ['start', 'end', 'cancel', 'error'] as const) {
            events.subscribe(`au:router:navigation-${type}`, () => { navigations.push(type); });
          }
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
          navigations.length = 0;

          return {
            host,
            router,
            root: au.root.controller.viewModel as Record<string, unknown>,
            /** The events of every navigation since the test began. */
            navigations,
            log: container.getAll(ISink).find(sink => sink instanceof RouterLog) as RouterLog,
            unhandled,
            /** The rendered page, as the user reads it. */
            get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
            /** The workspace page, while it is shown. */
            get workspace(): IWorkspace { return CustomElement.for<IWorkspace>(host.querySelector('workspace-page')!).viewModel; },
            link(selector: string = 'a'): HTMLAnchorElement { return host.querySelector<HTMLAnchorElement>(selector)!; },
            /** The link of a test that is on a component. */
            get item(): StrictItem { return CustomElement.for<StrictItem>(host.querySelector('strict-item')!).viewModel; },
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

        // The ways in which a link has the values for the parameters of its target next to that target. `attribute`
        // writes the link for the property that its params are bound to, and `target` is how AUR3166 names the target.
        const forms: [what: string, attribute: (values: string) => string, target: string][] = [
          ['a link by its route', values => `load="route: user; params.bind: ${values}"`, 'the route \'user\''],
          ['a link by a path with params', values => `load="path: users/:id; params.bind: ${values}"`, 'the path \'users/:id\''],
          ['a link by an object that names a route', values => `load.bind="{ route: 'user', params: ${values} }"`, 'the route \'user\''],
          ['a link by an object that holds a path', values => `load.bind="{ path: 'users/:id', params: ${values} }"`, 'the path \'users/:id\''],
        ];

        // What a page has for the parameter of a link while its data is not there yet.
        const notReady: Record<string, unknown> = {
          undefinedValue: { id: void 0 },
          nullValue: { id: null },
          emptyText: { id: '' },
          noObject: void 0,
          noKeys: {},
          // A value under a key that no parameter takes says nothing while the key of the parameter is there.
          anotherKey: { id: void 0, tab: 'notes' },
          // Neither does a key that no parameter takes while it has no value itself.
          anotherKeyWithoutValue: { userId: void 0 },
        };

        for (const [what, attribute] of forms) {
          it(`${what} has no href and says nothing while a required parameter has no value`, async function () {
            const names = Object.keys(notReady);
            const app = await open({ root: names.map(name => `<a id="${name}" ${attribute(name)}></a>`).join(''), state: { ...notReady } });

            for (const name of names) {
              assertHref(app.link(`#${name}`), null, name);
              app.link(`#${name}`).click();
            }
            await app.settled();
            assert.deepStrictEqual(app.navigations, [], 'a click on such a link opens nothing');
            assert.deepStrictEqual(app.log.errors, []);
            assert.deepStrictEqual(warned(app.log), []);

            // The values arrive, each through its binding.
            for (const name of names) app.root[name] = { id: '7' };
            await app.settled();
            for (const name of names) assertHref(app.link(`#${name}`), 'users/7', name);

            app.link().click();
            await app.settled();
            assert.strictEqual(app.page, 'user 7');
            assert.deepStrictEqual(app.log.errors, []);
            assert.deepStrictEqual(app.unhandled, []);
          });
        }

        for (const [what, attribute, target] of forms) {
          it(`${what} warns once where its params have a value under a key that no parameter takes, and no key for the parameter`, async function () {
            const app = await open({ root: `<a ${attribute('values')}></a>`, state: { values: { userId: 42 } } });
            const link = app.link();

            assertHref(link, null);
            assert.deepStrictEqual(warned(app.log), [`${noValue(target, 'id', 'users/:id')} ${otherKeys('\'id\'', '\'userId\'')}`]);
            assert.deepStrictEqual(app.log.errors, [], 'a warning, and no error');

            link.click();
            await app.settled();
            assert.deepStrictEqual(app.navigations, [], 'a click on the link opens nothing');

            // The link says it once for the value that it has, whatever is navigated to.
            for (const path of ['reports', 'workspace/account']) assert.strictEqual(await app.router.load(path), true, path);
            assert.strictEqual(warned(app.log).length, 1, 'the warnings after two navigations');

            // Another value with such keys is another thing to say.
            app.root.values = { userId: 42, tab: 'notes' };
            await app.settled();
            assert.deepStrictEqual(warned(app.log).slice(1), [`${noValue(target, 'id', 'users/:id')} ${otherKeys('\'id\'', '\'userId\' and \'tab\'')}`]);

            app.root.values = { id: 42 };
            await app.settled();
            assertHref(link, 'users/42');
            assert.strictEqual(warned(app.log).length, 2, 'nothing more was said');
            assert.deepStrictEqual(app.log.errors, []);
          });
        }

        // A link that names a route, and has nothing at all to take the values for the parameters of that route from.
        const withoutParams: [what: string, attribute: string, target: string][] = [
          ['a link by its route', 'load="route: user"', 'the route \'user\''],
          ['a link by an object that names a route', 'load.bind="{ route: \'user\' }"', 'the route \'user\''],
          ['a link by a component', 'load.bind="User"', 'the route of \'user-page\''],
        ];
        for (const [what, attribute, target] of withoutParams) {
          it(`${what} that has no params for a required parameter is logged once, with how a link gets its values, and has no href`, async function () {
            const app = await open({ root: `<a id="mistake" ${attribute}></a><a id="other" load="reports"></a>`, state: { User } });

            // Nothing was thrown: the page is there, with its other link.
            assert.strictEqual(app.page, 'home');
            assertHref(app.link('#other'), 'reports');
            assertHref(app.link('#mistake'), null);
            assertLogged(app.log.errors, ['AUR3166', `${noValue(target, 'id', 'users/:id')} ${noParams}`]);
            assert.deepStrictEqual(warned(app.log), []);

            app.link('#mistake').click();
            await app.settled();
            assert.deepStrictEqual(app.navigations, [], 'a click on the link opens nothing');

            for (const path of ['reports', 'workspace/account']) assert.strictEqual(await app.router.load(path), true, path);
            assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
            assert.deepStrictEqual(app.unhandled, []);
          });
        }

        it('an object that holds a path and has no params is the path as it is written, and nothing is missing', async function () {
          const app = await open({ root: '<a load.bind="{ path: \'users/:id\' }"></a>' });

          assertHref(app.link(), 'users/:id');
          assert.deepStrictEqual(app.log.errors, []);
          assert.deepStrictEqual(warned(app.log), []);
        });

        it('a value that a parameter takes is no key to wonder about while another parameter has no value', async function () {
          const app = await open({ root: '<a load="path: users/:id/posts/:post; params.bind: values"></a>', state: { values: { id: '7' } } });
          const link = app.link();

          assertHref(link, null);
          assert.deepStrictEqual(app.log.errors, []);
          assert.deepStrictEqual(warned(app.log), []);

          app.root.values = { id: '7', post: '3' };
          await app.settled();
          assertHref(link, 'users/7/posts/3');
        });

        it('the object whose route lacks the value is the one that counts: its params, and not the params of an object above it', async function () {
          const app = await open({
            root: `
              <a id="child" load.bind="{ route: 'workspace', children: [{ route: 'member', params: values }] }"></a>
              <a id="element" load.bind="[{ route: 'user', params: values }]"></a>
              <a id="mistake" load.bind="{ route: 'workspace', params: { tab: 'notes' }, children: [{ route: 'member' }] }"></a>`,
            state: { values: void 0 },
          });

          // A child, and an element of an array, whose params has no value yet is waited for like any link.
          for (const id of ['child', 'element', 'mistake']) assertHref(app.link(`#${id}`), null, id);
          // The child of the third link has no params at all, whatever the object above it has.
          assertLogged(app.log.errors, ['AUR3166', `${noValue('the route \'member\'', 'id', 'members/:id')} ${noParams}`]);
          assert.deepStrictEqual(warned(app.log), []);

          app.root.values = { id: '7' };
          await app.settled();
          assertHref(app.link('#child'), 'workspace/members/7');
          assertHref(app.link('#element'), 'users/7');
          assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
        });

        it('a link to a route with two paths says nothing only where each of the paths lacks a value', async function () {
          const app = await open({ root: '<a load="route: product; params.bind: values"></a>', state: { values: {} } });
          const link = app.link();
          assertHref(link, null);
          assert.deepStrictEqual(app.log.errors, []);

          // The first path has a value that it does not take. That is a mistake, whatever the second path lacks.
          app.root.values = { id: 'seven' };
          await app.settled();
          assertHref(link, null);
          assertLogged(app.log.errors, ['AUR3166', 'The value \'seven\' for the parameter \'id\' of the path \'products/:id{{^\\d+$}}\' does not satisfy the pattern \'/^\\d+$/\'.,No value for the required parameter \'sku\' is provided for the path: \'skus/:sku\'.']);
          assert.strictEqual(String(app.log.errors[0]).includes('The link has'), false, 'nothing of what a link adds where only a value is missing');

          app.root.values = { sku: 'x1' };
          await app.settled();
          assertHref(link, 'skus/x1');

          app.root.values = { id: '7' };
          await app.settled();
          assertHref(link, 'products/7');
          assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
          assert.deepStrictEqual(warned(app.log), []);

          // A key that no parameter of either path takes, where neither path has a key for its parameter.
          app.root.values = { skuu: 'x1' };
          await app.settled();
          assertHref(link, null);
          assert.deepStrictEqual(warned(app.log), [
            'AUR3166: Unable to eagerly generate path for the route \'product\'; reasons: '
            + 'No value for the required parameter \'id\' is provided for the path: \'products/:id{{^\\d+$}}\'.,'
            + `No value for the required parameter 'sku' is provided for the path: 'skus/:sku'. ${otherKeys('\'id\'', '\'skuu\'')}`,
          ]);
          assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
        });

        it('a key that no parameter takes and that has no value is left out, and is nothing to report', async function () {
          const app = await open({
            root: '<a id="null" load="route: search; params.bind: { q: nothing }"></a><a id="undefined" load="route: search; params.bind: { q: later }"></a>',
            state: { nothing: null, later: void 0 },
          });

          for (const id of ['null', 'undefined']) assertHref(app.link(`#${id}`), 'search', id);
          assert.deepStrictEqual(app.log.errors, []);
          assert.deepStrictEqual(warned(app.log), []);
        });

        it('a link whose value goes is left without its href, its active state and its target', async function () {
          const app = await open({ root: '<a load="route: user; params.bind: values; active.bind: isActive"></a>', state: { values: { id: '7' } } });
          const link = app.link();
          assertHref(link, 'users/7');

          link.click();
          await app.settled();
          assert.strictEqual(app.page, 'user 7');
          assert.deepStrictEqual([app.root.isActive, link.classList.contains('active')], [true, true], 'active while its page is shown');

          // The value goes, as it does while a page loads other data.
          app.root.values = { id: void 0 };
          await app.settled();
          assertHref(link, null);
          assert.deepStrictEqual([app.root.isActive, link.classList.contains('active')], [false, false], 'active without a value');

          // A click opens nothing: also not the page of the value before.
          assert.strictEqual(await app.router.load('reports'), true);
          app.navigations.length = 0;
          link.click();
          await app.settled();
          assert.deepStrictEqual(app.navigations, []);
          assert.strictEqual(app.page, 'reports');

          // A value arrives again, and the link is what it is with that value.
          app.root.values = { id: '8' };
          await app.settled();
          assertHref(link, 'users/8');
          link.click();
          await app.settled();
          assert.strictEqual(app.page, 'user 8');
          assert.strictEqual(app.root.isActive, true, 'active with the page of the new value');
          assert.deepStrictEqual(app.log.errors, []);
          assert.deepStrictEqual(warned(app.log), []);
        });

        it('a value that is written into the object of params does not reach the link until a binding changes', async function () {
          const values: Params = {};
          const app = await open({ root: '<a load="route: user; params.bind: values"></a>', state: { values } });
          const link = app.link();
          assertHref(link, null);

          // The object is the one that it was, so no binding of the link changes. A navigation does not look the link up
          // again either: a link is brought up to date from its instructions, and this one has none.
          values.id = '7';
          await app.settled();
          assert.strictEqual(await app.router.load('reports'), true);
          assertHref(link, null, 'after a value in place, and a navigation');

          app.root.values = { ...values };
          await app.settled();
          assertHref(link, 'users/7', 'after a change of the binding');
          assert.deepStrictEqual(app.log.errors, []);
        });

        it('a path that leaves its start above is logged once while the link is bound, and the link has no href', async function () {
          const app = await open({
            workspace: '<a id="text" load="account/../../reports"></a><a id="bound" load.bind="target"></a><a id="other" load="account"></a>',
            workspaceState: { target: 'account/../../reports' },
            at: 'workspace',
          });

          // Nothing was thrown: the page is there, with its other link.
          assert.strictEqual(app.page, 'workspace');
          assertHref(app.link('#other'), 'workspace/account');
          for (const id of ['text', 'bound']) assertHref(app.link(`#${id}`), null, id);
          const cannotBeResolved: [code: string, text: string] = ['AUR3408', aboveItsStart];
          assertLogged(app.log.errors, cannotBeResolved, cannotBeResolved);

          for (const id of ['text', 'bound']) app.link(`#${id}`).click();
          await app.settled();
          assert.deepStrictEqual(app.navigations, [], 'a click on such a link opens nothing');

          // Each link has said it once, whatever is navigated to while the page stays.
          for (const path of ['workspace/account', 'workspace']) assert.strictEqual(await app.router.load(path), true, path);
          assert.strictEqual(app.log.errors.length, 2, 'nothing more was logged');

          // A path that can be resolved gives the link its href.
          app.workspace.target = '../reports';
          await app.settled();
          assertHref(app.link('#bound'), 'reports');
          app.link('#bound').click();
          await app.settled();
          assert.strictEqual(app.page, 'reports');
          assert.strictEqual(app.log.errors.length, 2, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('load() rejects for a path that leaves its start above', async function () {
          const app = await open({ at: 'workspace' });

          await assert.rejects(
            async () => app.router.load('account/../../reports', { context: app.workspace.context }),
            /AUR3408: The path 'account\/\.\.\/\.\.\/reports', which starts at 'app-root\/workspace-page', goes above its own start: inside a path, '\.\.' only removes the segment before it\. To start at the parent route, begin the path with '\.\.\/'; to start at the application root, begin it with '\/'\./,
          );
          assert.strictEqual(app.page, 'workspace');
          assert.deepStrictEqual(app.navigations, []);
        });

        it('an object that is no instruction is logged once while the link is bound, and the link has no href', async function () {
          const app = await open({
            root: `
              <a id="both" load.bind="{ route: 'user', path: 'users/7' }"></a>
              <a id="neither" load.bind="{ params: { id: '7' } }"></a>
              <a id="other" load="reports"></a>`,
          });

          // Nothing was thrown: the page is there, with its other link.
          assert.strictEqual(app.page, 'home');
          assertHref(app.link('#other'), 'reports');
          for (const id of ['both', 'neither']) assertHref(app.link(`#${id}`), null, id);
          assertLogged(
            app.log.errors,
            ['AUR3400', 'Invalid instruction { route: \'user\', path: \'users/7\' }: it has \'path\' along with \'route\'.'],
            ['AUR3400', 'Invalid instruction { params: { id: \'7\' } }: it has no value in any of \'route\', \'component\', and \'path\'.'],
          );

          for (const id of ['both', 'neither']) app.link(`#${id}`).click();
          await app.settled();
          assert.deepStrictEqual(app.navigations, [], 'a click on such a link opens nothing');

          for (const path of ['reports', 'workspace']) assert.strictEqual(await app.router.load(path), true, path);
          assert.strictEqual(app.log.errors.length, 2, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        // The other ways in which a path cannot be resolved where it stands, and the other things that are no instruction.
        const untakable: [what: string, attribute: string, code: string, text: string][] = [
          ['a path below a route that starts at the root', 'load.bind="{ route: \'workspace\', children: [{ path: \'/reports\' }] }"', 'AUR3408', 'The path \'/reports\' is below a route or a component, where a path cannot start with \'/\' or go above its own start with \'..\': it starts at the routes of that route or component. Navigate to that path in a call of its own.'],
          ['a path behind a route that starts at the parent', 'load.bind="[{ route: \'user\', params: { id: \'7\' } }, \'../reports\']"', 'AUR3408', 'The path \'../reports\' comes after a route or a component in the same call, so it cannot start with \'/\' or \'../\': the instructions of one call share one routing context, the one in which the first of them is found. Navigate to that path in a call of its own.'],
          ['an object that has no name of an instruction', 'load.bind="{ page: \'reports\' }"', 'AUR3400', 'Invalid instruction { page: \'reports\' }: it has no value in any of \'route\', \'component\', and \'path\'.'],
          ['a path that is only a query next to a viewport', 'load.bind="{ path: \'?page=2\', viewport: \'side\' }"', 'AUR3400', 'Invalid instruction { path: \'?page=2\', viewport: \'side\' }: a query-only or fragment-only path keeps the page that is shown, so an object with one cannot name a viewport.'],
          ['a navigation strategy', 'load.bind="strategy"', 'AUR3400', 'Invalid instruction (an instance of NavigationStrategy): a navigation strategy is not an instruction; it goes in the \'component\' of a route configuration.'],
        ];
        for (const [what, attribute, code, text] of untakable) {
          it(`${what} is logged once while the link is bound, and the link has no href`, async function () {
            const app = await open({
              root: `<a id="mistake" ${attribute}></a><a id="other" load="reports"></a>`,
              state: { strategy: new NavigationStrategy(() => User) },
            });

            // Nothing was thrown: the page is there, with its other link.
            assert.strictEqual(app.page, 'home');
            assertHref(app.link('#other'), 'reports');
            assertHref(app.link('#mistake'), null);
            assertLogged(app.log.errors, [code, text]);

            app.link('#mistake').click();
            await app.settled();
            assert.deepStrictEqual(app.navigations, [], 'a click on the link opens nothing');
            assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
            assert.deepStrictEqual(app.unhandled, []);
          });
        }

        it('isActive throws for a path that leaves its start above, and for an object that is no instruction', async function () {
          const app = await open({ at: 'workspace' });
          const { context } = app.workspace;

          assert.throws(() => app.router.isActive('account/../../reports', context), /AUR3408:/);
          assert.throws(() => app.router.isActive({ route: 'user', path: 'users/7' }, context), /AUR3400:/);
          // What names a route that cannot be shown is not active, and is nothing to throw for: here the route lacks a value.
          assert.strictEqual(app.router.isActive({ route: 'user' }, context), false);
          assert.deepStrictEqual(app.log.errors, []);
        });

        it('what the lookup of a new value throws at once is logged as the error that it is, and the link has neither the href nor the target of its value before', async function () {
          const failure = new Error('the page is not there');
          const app = await open({ root: '<a load.bind="target"></a>', state: { target: 'reports' } });
          const link = app.link();
          assertHref(link, 'reports');

          // stand-in for a function that is to give the component of a page, and fails
          app.root.target = () => { throw failure; };
          await app.settled();
          assertHref(link, null);
          assert.strictEqual(app.log.errors.length, 1, `the number of errors in the log: ${app.log.errors.map(String).join(' | ')}`);
          assert.strictEqual(app.log.errors[0] === failure, true, 'logged as the error that it is');

          // A click opens nothing: also not the page of the value before.
          link.click();
          await app.settled();
          assert.deepStrictEqual(app.navigations, []);
          assert.strictEqual(app.page, 'home');
          assert.deepStrictEqual(app.unhandled, []);

          // The link is none the worse for it.
          app.root.target = 'reports';
          await app.settled();
          assertHref(link, 'reports');
          assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
        });

        it('a module that does not load for a new value is logged as the error that it is, with nothing around it', async function () {
          const failure = new Error('the module did not load');
          const app = await open({
            root: '<a id="path" load.bind="target"></a><a id="route" load="route.bind: target"></a>',
            state: { target: 'reports' },
          });
          for (const id of ['path', 'route']) assertHref(app.link(`#${id}`), 'reports', id);

          // stand-in for `() => import('./some-page')`, where the module does not arrive
          app.root.target = () => Promise.reject(failure);
          await app.settled();

          for (const id of ['path', 'route']) assertHref(app.link(`#${id}`), null, id);
          assert.strictEqual(app.log.errors.length, 2, `the number of errors in the log: ${app.log.errors.map(String).join(' | ')}`);
          assert.strictEqual(app.log.errors.every(error => error === failure), true, 'each logged as the error that it is');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a new value that a link cannot take is logged once, and the link has neither the href nor the target of its value before', async function () {
          const app = await open({ workspace: '<a load.bind="target"></a>', workspaceState: { target: 'account' }, at: 'workspace' });
          const link = app.link();
          assertHref(link, 'workspace/account');

          app.workspace.target = 'account/../../reports';
          await app.settled();
          assertHref(link, null, 'a path that leaves its start above');
          assertLogged(app.log.errors, ['AUR3408', aboveItsStart]);

          // A click opens nothing: also not the page of the value before.
          link.click();
          await app.settled();
          assert.deepStrictEqual(app.navigations, []);
          assert.strictEqual(app.page, 'workspace');

          app.workspace.target = { route: 'user', path: 'users/7' };
          await app.settled();
          assertHref(link, null, 'an object that is no instruction');
          assertLogged(app.log.errors, ['AUR3408', '\'account/../../reports\''], ['AUR3400', 'Invalid instruction { route: \'user\', path: \'users/7\' }: it has \'path\' along with \'route\'.']);

          app.workspace.target = 'account';
          await app.settled();
          assertHref(link, 'workspace/account', 'a path again');
          link.click();
          await app.settled();
          assert.strictEqual(app.page, 'workspace account');
          assert.strictEqual(app.log.errors.length, 2, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link on a component that refuses to be left without an href says so once when its value goes', async function () {
          const app = await open({ root: '<strict-item load.bind="target"></strict-item>', state: { target: 'reports' } });
          const { item } = app;
          assert.strictEqual(item.href.endsWith(to('reports')), true, item.href);

          // The value goes, and the component throws for having no href.
          app.root.target = null;
          await app.settled();
          assert.strictEqual(app.log.errors.length, 1, `the number of errors in the log: ${app.log.errors.map(String).join(' | ')}`);
          assert.instanceOf(app.log.errors[0], TypeError, 'what the component threw, logged as the error that was raised');
          assert.strictEqual(item.href.endsWith(to('reports')), true, 'the component keeps the href that it has');

          // The link leads nowhere all the same: a click opens nothing.
          app.host.querySelector<HTMLElement>('strict-item')!.click();
          await app.settled();
          assert.deepStrictEqual(app.navigations, []);
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('what a link cannot take for a mistake of its page fails the page that binds the link', async function () {
          const failure = new Error('the page is not there');
          // stand-in for a function that is to give the component of a page, and fails
          const target = () => { throw failure; };

          await assert.rejects(() => open({ root: '<a load.bind="target"></a>', state: { target } }), (err: unknown) => err === failure);
          // stand-in for `() => import('./some-page')`, where the module does not arrive
          await assert.rejects(() => open({ root: '<a load.bind="target"></a>', state: { target: () => Promise.reject(failure) } }), (err: unknown) => err === failure);
          // The page fails with that error also where the link is on a component that refuses to be left without an
          // href: a link that has nothing yet is not asked to give anything up.
          await assert.rejects(() => open({ root: '<strict-item load.bind="target"></strict-item>', state: { target } }), (err: unknown) => err === failure);
        });

        // What a link adds to the error for a parameter without a value (AUR3166), as whole texts, with the names of
        // the parameters that have no value, and the spellings that the text gives, as links that work.
        describe('what a link says about a parameter without a value', function () {
          const textOf = (error: string | Error): string => String((error as Error).message ?? error).split('\n\nFor more information')[0];
          const addTheValues = (values: string) =>
            `The link has no 'params', and so no value for any parameter. Add the values in 'params' (load="route: ...; params.bind: ${values}" in a template, { route: ..., params: ${values} } in an object that is bound to load or to href).`;
          const isAKeyMisspelled = (missing: string, unused: string) =>
            `The link has no href until such a value is there. Its 'params' has no key ${missing}, but it has ${unused}, which no parameter takes. Is a key misspelled?`;

          it('a link that has no params names the values to add; with them in params, each form of the link has its href', async function () {
            const app = await open({
              root: `
                <a id="mistake" load="route: user"></a>
                <a id="template" load="route: user; params.bind: { id: 7 }"></a>
                <a id="object" load.bind="{ route: 'user', params: { id: 8 } }"></a>
                <a id="href" href.bind="{ route: 'user', params: { id: 9 } }"></a>`,
            });

            assertHref(app.link('#mistake'), null);
            assert.strictEqual(app.log.errors.length, 1, `the number of errors in the log: ${app.log.errors.map(String).join(' | ')}`);
            assert.strictEqual(textOf(app.log.errors[0]), `${noValue('the route \'user\'', 'id', 'users/:id')} ${addTheValues('{ id: ... }')}`);

            assertHref(app.link('#template'), 'users/7');
            assertHref(app.link('#object'), 'users/8');
            assertHref(app.link('#href'), 'users/9');
            app.link('#template').click();
            await app.settled();
            assert.strictEqual(app.page, 'user 7');
          });

          it('a link to a route with two route paths names the values of the first, which is the one that a path is written from', async function () {
            const app = await open({ root: '<a id="mistake" load="route: product"></a><a id="repaired" load="route: product; params.bind: { id: 7 }"></a>' });

            assertHref(app.link('#mistake'), null);
            assert.strictEqual(app.log.errors.length, 1, `the number of errors in the log: ${app.log.errors.map(String).join(' | ')}`);
            assert.strictEqual(
              textOf(app.log.errors[0]),
              'AUR3166: Unable to eagerly generate path for the route \'product\'; reasons: '
              + 'No value for the required parameter \'id\' is provided for the path: \'products/:id{{^\\d+$}}\'.,'
              + `No value for the required parameter 'sku' is provided for the path: 'skus/:sku'. ${addTheValues('{ id: ... }')}`,
            );
            assertHref(app.link('#repaired'), 'products/7');
          });

          it('a link whose params has a value under another key names the key that is missing and the keys that no parameter takes', async function () {
            const app = await open({ root: '<a load="route: user; params.bind: values"></a>', state: { values: { userId: 42 } } });

            assertHref(app.link(), null);
            assert.deepStrictEqual(warned(app.log), [`${noValue('the route \'user\'', 'id', 'users/:id')} ${isAKeyMisspelled('\'id\'', '\'userId\'')}`]);

            app.root.values = { userId: 42, tab: 'notes' };
            await app.settled();
            app.root.values = { userId: 42, tab: 'notes', page: 2 };
            await app.settled();
            assert.deepStrictEqual(warned(app.log).slice(1), [
              `${noValue('the route \'user\'', 'id', 'users/:id')} ${isAKeyMisspelled('\'id\'', '\'userId\' and \'tab\'')}`,
              `${noValue('the route \'user\'', 'id', 'users/:id')} ${isAKeyMisspelled('\'id\'', '\'userId\', \'tab\', and \'page\'')}`,
            ]);
            assert.deepStrictEqual(app.log.errors, []);

            // With the key of the parameter, the link has its href.
            app.root.values = { id: 42 };
            await app.settled();
            assertHref(app.link(), 'users/42');
          });

          it('a path with two parameters that have no value names both keys, and only the one that params does not have at all', async function () {
            const app = await open({
              root: '<a load="path: users/:id/posts/:post; params.bind: values"></a>',
              state: { values: { userId: 42 } },
            });
            const reasons = 'AUR3166: Unable to eagerly generate path for the path \'users/:id/posts/:post\'; reasons: No value for the required parameter \'id\' is provided for the path: \'users/:id/posts/:post\'.';

            assertHref(app.link(), null);
            assert.deepStrictEqual(warned(app.log), [`${reasons} ${isAKeyMisspelled('\'id\' or \'post\'', '\'userId\'')}`]);

            // The key of the second parameter is there, and has no value yet: only the first one can be misspelled.
            app.root.values = { userId: 42, post: void 0 };
            await app.settled();
            assert.deepStrictEqual(warned(app.log).slice(1), [`${reasons} ${isAKeyMisspelled('\'id\'', '\'userId\'')}`]);

            app.root.values = { id: 42, post: 3 };
            await app.settled();
            assertHref(app.link(), 'users/42/posts/3');
          });
        });

        // A component can refuse to be left without an href: its setter throws for null. A link that has no href to
        // give keeps such a component as it is, and the page that binds the link is shown.
        describe('a link on a component that refuses to be left without an href', function () {
          it('starts the application where the route of the link is not there, and logs that mistake alone', async function () {
            const app = await open({ root: '<strict-item load="route: nowhere"></strict-item><a load="reports"></a>' });

            assert.strictEqual(app.page, 'home');
            assert.strictEqual(app.log.errors.length, 1, `the number of errors in the log: ${app.log.errors.map(String).join(' | ')}`);
            assert.strictEqual((app.log.errors[0] as Error).message.startsWith('AUR3405:'), true, String(app.log.errors[0]));
            assert.strictEqual(app.item.href, '', 'the component keeps the href that it has');

            // The router works: the other link of the page opens its page.
            app.link().click();
            await app.settled();
            assert.strictEqual(app.page, 'reports');
            assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
            assert.deepStrictEqual(app.unhandled, []);
          });

          it('starts the application where a parameter of the link has no value yet, and logs once what the component threw', async function () {
            const app = await open({ root: '<strict-item load="route: user; params.bind: values"></strict-item>', state: { values: {} } });

            assert.strictEqual(app.page, 'home');
            assert.strictEqual(app.log.errors.length, 1, `the number of errors in the log: ${app.log.errors.map(String).join(' | ')}`);
            assert.instanceOf(app.log.errors[0], TypeError, 'what the component threw, logged as the error that was raised');
            assert.strictEqual(app.item.href, '', 'the component keeps the href that it has');

            for (const path of ['reports', 'workspace/account']) assert.strictEqual(await app.router.load(path), true, path);
            assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');

            // The value arrives, and the component gets its href.
            app.root.values = { id: '7' };
            await app.settled();
            assert.strictEqual(app.item.href.endsWith(to('users/7')), true, app.item.href);
            assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');
            assert.deepStrictEqual(app.unhandled, []);
          });

          it('starts the application where the link has no value at all', async function () {
            const app = await open({ root: '<strict-item load.bind="target"></strict-item>', state: { target: null } });

            assert.strictEqual(app.page, 'home');
            assert.strictEqual(app.log.errors.length, 1, `the number of errors in the log: ${app.log.errors.map(String).join(' | ')}`);
            assert.instanceOf(app.log.errors[0], TypeError, 'what the component threw, logged as the error that was raised');

            app.root.target = 'reports';
            await app.settled();
            assert.strictEqual(app.item.href.endsWith(to('reports')), true, app.item.href);
          });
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
          assertLogged(app.log.errors, ['AUR3405', 'No route has the route id \'nowhere\'.']);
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
          assertLogged(app.log.errors, ['AUR3405', '\'nowhere\''], ['AUR3405', 'No route has the route id \'elsewhere\'.']);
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
          assertLogged(app.log.errors, ['AUR3405', 'No route has the route id \'reports-home\'.']);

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
          assertLogged(app.log.errors, ['AUR3405', 'No route has the route id \'archive-year\'.']);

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

        // A parameter without a value is nothing to say while the params of the link can still bring the value, and
        // that holds as well where the route itself came late.
        it('a link whose id a navigation has brought says nothing where its route only lacks a value that its params can bring', async function () {
          const app = await open({ root: '<a load="route: archive-year; params.bind: values"></a>', state: { values: {} } });
          assertLogged(app.log.errors, ['AUR3405', 'No route has the route id \'archive-year\'.']);

          // The module of the route declares the id. Its path has a parameter, and the params of the link have no value
          // for it yet.
          assert.strictEqual(await app.router.load('archive/2020'), true);
          assert.strictEqual(app.link().getAttribute('href'), null);
          assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged');

          for (const path of ['about', 'archive/2021', 'users/members']) assert.strictEqual(await app.router.load(path), true, path);
          assert.strictEqual(app.link().getAttribute('href'), null);
          assert.strictEqual(app.log.errors.length, 1, 'nothing more was logged after three navigations');
          assert.deepStrictEqual(app.log.warnings.filter(text => text.startsWith('AUR3166:')), []);

          app.root.values = { year: '2022' };
          await app.settled();
          assert.strictEqual(app.link().getAttribute('href'), address('archive/2022'));
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link whose id a navigation has brought warns once where its params have the value under a key that no parameter takes', async function () {
          const app = await open({ root: '<a load="route: archive-year; params.bind: { yaer: 2020 }"></a>' });
          const warned = () => app.log.warnings.filter(text => text.startsWith('AUR3166:'));
          assertLogged(app.log.errors, ['AUR3405', 'No route has the route id \'archive-year\'.']);
          assert.deepStrictEqual(warned(), [], 'while no route has the id');

          assert.strictEqual(await app.router.load('archive/2020'), true);
          assert.strictEqual(app.link().getAttribute('href'), null);
          assert.strictEqual(warned().length, 1, `the warnings when the route is there: ${warned().join(' | ')}`);
          assert.strictEqual(warned()[0].includes('No value for the required parameter \'year\''), true, warned()[0]);
          assert.strictEqual(warned()[0].includes('Its \'params\' has no key \'year\', but it has \'yaer\', which no parameter takes. Is a key misspelled?'), true, warned()[0]);

          for (const path of ['about', 'archive/2021', 'users/members']) assert.strictEqual(await app.router.load(path), true, path);
          assert.strictEqual(warned().length, 1, 'the warnings after three navigations');
          assert.strictEqual(app.log.errors.length, 1, 'no error for a value that is missing');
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
          // That error has no code and no class of its own: it is told by its text, and by being no error of the component.
          assert.strictEqual((app.log.errors[0] as Error).message, 'Invalid operation; nodes of the viewport agent are not set.', 'why the link has no href: its page is not shown');
          assert.strictEqual(app.log.errors[0] instanceof TypeError, false, 'why the link has no href is not what the component threw');
          assert.instanceOf(app.log.errors[1], TypeError, 'what the component threw, logged as the error that was raised');

          // The page is back in its viewport, and the link is what it was.
          assert.strictEqual(await outcomeOf(app.router.load('users/members/details')), true, 'the navigation that the page comes back with');
          assert.strictEqual(item.href, address('users/members/details'), 'the href with the page');
          assert.strictEqual(app.root.isActive, true, 'active when its page is shown again');

          // The page goes once more, with the same two things going wrong. Neither is said a second time.
          assert.strictEqual(await outcomeOf(app.router.load('users')), true, 'the navigation that the page goes with, once more');
          assert.strictEqual(app.page, 'users');
          assert.strictEqual(item.href, address('users/members/details'), 'the component still has the href that it had');
          assert.strictEqual(app.root.isActive, false, 'active without the page, once more');
          assert.strictEqual(app.log.errors.length, 2, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        // A link gives its href only where it is another one than the one that it gave last. What it gave last is what
        // the component has taken: a component that refused to be left without its href still has that href.
        it('a link on a component that kept its href is not given the same href again when its page comes back', async function () {
          /** A component that is a link: it takes a text for its href and nothing else, and counts how often it is given one. */
          @customElement({ name: 'strict-item', template: '<au-slot></au-slot>' })
          class StrictItem {
            public writes: number = 0;
            private value: string = '';
            public get href(): string { return this.value; }
            public set href(value: string) {
              ++this.writes;
              this.value = value.trim();
            }
          }

          // The link is one of the root component, and starts at the members page.
          const app = await open({
            root: '<strict-item load="path: details; context.bind: membersContext"></strict-item>',
            at: 'users/members/details',
            registrations: [StrictItem],
          });
          const item = app.component<StrictItem>('strict-item');
          app.root.membersContext = app.component<IMembers>('members-page').context;
          await app.settled();
          assert.strictEqual(item.href, address('users/members/details'));
          const writes = item.writes;

          // The members page goes, and the component throws for having no href.
          assert.strictEqual(await outcomeOf(app.router.load('users')), true, 'the navigation that the page goes with');
          assert.strictEqual(item.href, address('users/members/details'), 'the component keeps the href that it has');
          assert.strictEqual(item.writes, writes + 1, 'the component was asked to give its href up');

          // The page is back in its viewport. The component has the href of the link already.
          assert.strictEqual(await outcomeOf(app.router.load('users/members/details')), true, 'the navigation that the page comes back with');
          assert.strictEqual(item.href, address('users/members/details'), 'the href with the page');
          assert.strictEqual(item.writes, writes + 1, 'the same href is not given a second time');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link on a component that took neither its new href nor the loss of its href is given the new href after the next navigation', async function () {
          /** A component that is a link, and that takes no value for its href while it is told not to. */
          @customElement({ name: 'busy-item', template: '<au-slot></au-slot>' })
          class BusyItem {
            public refuses: boolean = false;
            private value: string | null = null;
            public get href(): string | null { return this.value; }
            public set href(value: string | null) {
              if (this.refuses) throw new Error('not now');
              this.value = value;
            }
          }

          const app = await open({ project: '<busy-item load="tasks"></busy-item>', at: 'projects/1/overview', registrations: [BusyItem] });
          const item = app.component<BusyItem>('busy-item');
          assert.strictEqual(item.href, address('projects/1/tasks'));

          // Another project: the link has another href. The component throws for it, and for having none as well.
          item.refuses = true;
          assert.strictEqual(await outcomeOf(app.router.load('projects/2/overview')), true, 'the navigation to the other project');
          assert.strictEqual(item.href, address('projects/1/tasks'), 'the component keeps the href that it has');
          assert.deepStrictEqual(app.log.errors.map(error => (error as Error).message), ['not now', 'not now'], 'both refusals, each as the error that was raised');

          // The link knows that the component did not take the new href, and gives it again.
          item.refuses = false;
          assert.strictEqual(await outcomeOf(app.router.load('projects/2/tasks')), true, 'the next navigation');
          assert.strictEqual(item.href, address('projects/2/tasks'), 'the href of the link');
          assert.strictEqual(app.log.errors.length, 2, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        // Only the loss of its href is something that a link spares a component while it is bound. What a component
        // throws for an href that the link gives it is an error of the page.
        it('a link on a component that throws for the href itself still fails the page that binds the link', async function () {
          const refusal = new Error('no href here');
          /** A component that takes no href at all. */
          @customElement({ name: 'plain-item', template: '<au-slot></au-slot>' })
          class PlainItem {
            public get href(): string | null { return null; }
            public set href(value: string | null) {
              if (value !== null) throw refusal;
            }
          }

          await assert.rejects(() => open({ root: '<plain-item load="about"></plain-item>', registrations: [PlainItem] }), (err: unknown) => err === refusal);
        });

        // Whether a link is active goes to whatever `active` is bound to, which is code of the application as its href
        // on a component is. Where that throws, the link is left without its href all the same.
        it('a link whose active binding refuses to be told that it is not active is left without its href all the same', async function () {
          /** What `active` is bound to. It throws for `false` once it is told to. */
          const marker = {
            refuses: false,
            value: false,
            get active(): boolean { return this.value; },
            set active(value: boolean) {
              if (this.refuses && !value) throw new Error('the marker stays on');
              this.value = value;
            },
          };

          // The link is one of the root component, and starts at the members page.
          const app = await open({
            root: '<a load="path: details; context.bind: membersContext; active.bind: marker.active"></a>',
            state: { marker },
            at: 'users/members/details',
          });
          const link = app.link();
          app.root.membersContext = app.component<IMembers>('members-page').context;
          await app.settled();
          assert.strictEqual(link.getAttribute('href'), address('users/members/details'));
          assert.strictEqual(marker.value, true, 'active while its page is shown');

          // The members page goes. The link cannot be brought up to date, and what active is bound to throws.
          marker.refuses = true;
          assert.strictEqual(await outcomeOf(app.router.load('users')), true, 'the navigation that the page goes with');
          assert.strictEqual(app.page, 'users');
          assert.strictEqual(link.getAttribute('href'), null, 'the href without the page');
          assert.strictEqual(app.log.errors.length, 2, `the errors in the log: ${app.log.errors.map(String).join(' | ')}`);
          assert.strictEqual((app.log.errors[0] as Error).message, 'Invalid operation; nodes of the viewport agent are not set.', 'why the link has no href');
          assert.strictEqual((app.log.errors[1] as Error).message, 'the marker stays on', 'what the binding threw, logged as the error that was raised');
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

  /**
   * A link is active while what it leads to is shown. A path is compared with the pages level by level: at each level
   * it names a route of the component that is shown there, and the page below has to be that route, with those
   * parameter values. The paths of one route are one route. A link to a route by its id is compared as it always was,
   * by the path that is written for the id. A link to a query or to a fragment alone leads to the page that is shown,
   * and is active while that page has that query, or that fragment.
   */
  describe('the active state of a link', function () {
    const origin = 'https://example.test';

    /** What the router logs as an error: an error that was raised, or the text of a message. */
    class ErrorLog implements ISink {
      public readonly entries: (string | Error)[] = [];
      public handleEvent(event: ILogEvent): void {
        if (event.severity >= LogLevel.error) this.entries.push(event.message);
      }
    }

    interface IAppOptions {
      /** Markup of the root component, in front of its viewport. */
      root?: string;
      /** Markup of the projects page, in front of the viewport for its tabs. */
      projects?: string;
      /** The application path that is open when the test begins. */
      at?: string;
    }

    for (const useHash of [false, true]) {
      describe(useHash ? 'hash mode' : 'history mode', function () {
        /** The address of an application path, as the router writes it to the history. */
        const address = (path: string) => `${origin}/${useHash ? '#/' : ''}${path}`;

        const apps: (() => Promise<void>)[] = [];
        afterEach(async function () {
          for (const stop of apps.splice(0)) await stop();
        });

        /** Starts an application with `Root` as its root component, and returns what the tests reach of it. */
        async function startWith(Root: Constructable, eager: boolean = false) {
          const ctx = TestContext.create();
          const { container } = ctx;
          container.register(
            // `window`, as far as the router uses it: the addresses of these tests are those of a site at `origin`.
            Registration.instance(IWindow, {
              name: '',
              document: { baseURI: `${origin}/` },
              addEventListener() { /* noop */ },
              removeEventListener() { /* noop */ },
            }),
            TestRouterConfiguration.for(LogLevel.warn, [ErrorLog]),
            RouterConfiguration.customize({ useUrlFragmentHash: useHash, useEagerLoading: eager, activeClass: 'active' }),
          );
          const router = container.get(IRouter);
          const au = new Aurelia(container);
          const host = ctx.createElement('div');
          let started = false;
          apps.push(async () => {
            // An application that did not start has nothing to stop: it would report its failure once more.
            if (started) await au.stop(true);
          });
          await au.app({ component: Root, host }).start();
          started = true;
          const location = container.get<MockBrowserHistoryLocation>(ILocation);

          return {
            router,
            events: container.get(IRouterEvents),
            /** The root component, with what its markup is bound to. */
            root: au.root.controller.viewModel as Record<string, unknown>,
            /** The routing context of the root component. */
            context: container.get(IRouteContext),
            /** What was logged as an error since the application was created. */
            errors: (container.getAll(ISink).find(sink => sink instanceof ErrorLog) as ErrorLog).entries,
            /** The rendered page, as the user reads it. */
            get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
            /** The address that the application last wrote to the history. */
            get address(): string { return location.path; },
            link(selector: string): HTMLAnchorElement { return host.querySelector<HTMLAnchorElement>(selector)!; },
            /** The ids of the links that are marked as active, in the order of the markup. */
            get active(): string[] { return Array.from(host.querySelectorAll('a.active'), link => link.id); },
            /** Clicks the link with `id`, and waits until the router has finished the navigation of the click. */
            async click(id: string): Promise<void> {
              host.querySelector<HTMLAnchorElement>(`#${id}`)!.click();
              await tasksSettled();
              for (let i = 0; i < 5 || router.isNavigating && i < 100; ++i) await new Promise(resolve => setTimeout(resolve));
              await tasksSettled();
            },
          };
        }

        // An application with a few pages. Route configuration is cached per component class, so every application
        // gets classes of its own.
        //
        //     app-root          start ('' and home) | items (items/:id?) | projects | reports | archive and old | closed
        //       projects-page   '' (redirects to overview) | overview | activity
        //       reports-page    summary
        //       archive-page    :year
        //
        // The start page has two paths, and the page of the items takes the item as a parameter that can be left out.
        // The reports page is loaded on demand, and the archive page comes as a module that is imported at once.
        // The closed page refuses to be loaded, when the test tells it to.
        async function open({ root = '', projects = '', at = '' }: IAppOptions = {}) {
          /** How often the reports page was imported. */
          const imports = { reports: 0 };

          @customElement({ name: 'home-page', template: 'home' })
          class Home { }

          @customElement({ name: 'items-page', template: 'items ${id}' })
          class Items {
            public id: string = '';
            public loading(params: Params): void { this.id = params.id ?? ''; }
          }

          @customElement({ name: 'overview-page', template: 'overview' })
          class Overview { }

          @customElement({ name: 'activity-page', template: 'activity' })
          class Activity { }

          @route({
            routes: [
              { path: '', redirectTo: 'overview' },
              { path: 'overview', component: Overview },
              { path: 'activity', component: Activity },
            ],
          })
          @customElement({ name: 'projects-page', template: `projects ${projects}<au-viewport></au-viewport>` })
          class Projects { }

          @customElement({ name: 'summary-page', template: 'summary' })
          class Summary { }

          @route({ routes: [{ path: 'summary', component: Summary }] })
          @customElement({ name: 'reports-page', template: 'reports <au-viewport></au-viewport>' })
          class Reports { }

          @customElement({ name: 'year-page', template: 'year ${year}' })
          class Year {
            public year: string = '';
            public loading(params: Params): void { this.year = params.year!; }
          }

          @route({ routes: [{ path: ':year', component: Year }] })
          @customElement({ name: 'archive-page', template: 'archive <au-viewport></au-viewport>' })
          class Archive { }

          /** The closed page: `refuse` is there once the page was asked whether it can be loaded, and gives its answer. */
          const closed: { refuse: (() => void) | null } = { refuse: null };

          @customElement({ name: 'closed-page', template: 'closed' })
          class Closed {
            public canLoad(): Promise<boolean> {
              return new Promise(resolve => { closed.refuse = () => resolve(false); });
            }
          }

          @route({
            routes: [
              { id: 'start', path: ['', 'home'], component: Home },
              { id: 'items', path: 'items/:id?', component: Items },
              { path: 'projects', component: Projects },
              { path: 'closed', component: Closed },
              // stand-in for `component: () => import('./reports-page')`
              { path: 'reports', component: (() => { ++imports.reports; return Promise.resolve({ default: Reports }); }) as unknown as RouteType },
              // stand-in for `component: import('./archive-page')`
              { path: ['archive', 'old'], component: Promise.resolve({ default: Archive }) as unknown as RouteType },
            ],
          })
          @customElement({ name: 'app-root', template: `${root}<au-viewport></au-viewport>` })
          class Root { }

          const app = await startWith(Root);
          if (at !== '') assert.strictEqual(await app.router.load(at), true, `opening ${at}`);
          return Object.assign(app, { imports, closed });
        }

        it('the paths of one route are one route: a link by one of them is active while the page was opened by another one', async function () {
          const app = await open({ root: '<a id="start" load="/"></a><a id="home" load="home"></a><a id="items" load="items"></a>' });
          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.address, address(''));
          assert.deepStrictEqual(app.active, ['start', 'home']);

          assert.strictEqual(await app.router.load('home'), true);
          assert.strictEqual(app.address, address('home'));
          assert.deepStrictEqual(app.active, ['start', 'home']);

          assert.strictEqual(await app.router.load('items'), true);
          assert.deepStrictEqual(app.active, ['items']);
        });

        it('a link by the path of a route with a parameter that can be left out is active for the value that it has, and without a value while the page has none', async function () {
          const app = await open({ root: '<a id="none" load="items"></a><a id="seven" load="items/7"></a><a id="filled" load="path: items/:id?; params.bind: { id: 8 }"></a>', at: 'items' });
          assert.strictEqual(app.page, 'items');
          assert.deepStrictEqual(app.active, ['none']);

          assert.strictEqual(await app.router.load('items/7'), true);
          assert.strictEqual(app.page, 'items 7');
          assert.deepStrictEqual(app.active, ['seven']);

          assert.strictEqual(await app.router.load('items/8'), true);
          assert.deepStrictEqual(app.active, ['filled']);

          assert.strictEqual(await app.router.load('items/9'), true);
          assert.deepStrictEqual(app.active, []);
        });

        // A route is found by each of its paths, and by each path that goes on below it, and the router keeps the
        // component of the route for each of these by itself: as the module that the route was given, until a
        // navigation has come that way.
        it('a link to a route whose component comes as a module is active whichever way the page was opened', async function () {
          const app = await open({
            root: '<a id="archive" load="archive"></a><a id="old" load="old"></a><a id="year" load="archive/2020"></a><a id="old-year" load="old/2020"></a><a id="other" load="archive/2021"></a>',
            at: 'archive/2020',
          });
          assert.strictEqual(app.page, 'archive year 2020');
          assert.deepStrictEqual(app.active, ['archive', 'old', 'year', 'old-year']);

          assert.strictEqual(await app.router.load('old'), true);
          assert.strictEqual(app.page, 'archive');
          assert.deepStrictEqual(app.active, ['archive', 'old']);
        });

        // With useEagerLoading the routes of every component are in one recognizer, which keeps its answers for the
        // navigations that follow. A link asks it as well, and must leave nothing there that a navigation would not
        // find by itself. Here the page is opened by the empty one of its two paths, and the recognizer has the
        // routes of the page under the other one.
        it('with useEagerLoading, a link in a page that was opened by the empty one of its paths leaves a navigation by the other path as it would have been', async function () {
          @customElement({ name: 'notes-page', template: 'notes' })
          class Notes { }

          @route({ routes: [{ path: 'notes', component: Notes }] })
          @customElement({ name: 'home-page', template: 'home <a id="notes" load="notes"></a><au-viewport></au-viewport>' })
          class Home { }

          @route({ routes: [{ path: ['', 'home'], component: Home }] })
          @customElement({ name: 'app-root', template: '<a id="home" load="home"></a><au-viewport></au-viewport>' })
          class Root { }

          const app = await startWith(Root, true);
          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.address, address(''));
          assert.deepStrictEqual(app.active, ['home']);
          // The link has asked by now. It is asked once more, as an application can ask at any time.
          assert.strictEqual(app.router.isActive('notes', app.link('#notes')), false);

          // A navigation by the other path finds the routes that it names, and writes the address that it names.
          assert.strictEqual(await app.router.load('home/notes'), true);
          assert.strictEqual(app.page, 'home notes');
          assert.strictEqual(app.address, address('home/notes'));
          assert.deepStrictEqual(app.active, ['home', 'notes']);

          // The same page below the empty path, opened from the page itself: the link is compared with that page.
          assert.strictEqual(await app.router.load(''), true);
          assert.strictEqual(app.address, address(''));
          assert.deepStrictEqual(app.active, ['home']);
          await app.click('notes');
          assert.strictEqual(app.page, 'home notes');
          assert.deepStrictEqual(app.active, ['home', 'notes']);
        });

        // A link by the id of a route is compared as it was before paths were compared level by level: by the path
        // that is written for its id and its parameters, as one text. These tests say what that gives.
        it('a link by the id of a route with two paths is active while the page was opened by the first of them', async function () {
          const app = await open({ root: '<a id="start" load="route: start"></a>' });
          assert.strictEqual(app.link('#start').getAttribute('href'), address(''));
          assert.deepStrictEqual(app.active, ['start'], 'opened by the empty path');
          assert.strictEqual(app.router.isActive({ route: 'start' }, app.context), true);

          assert.strictEqual(await app.router.load('home'), true);
          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.address, address('home'));
          assert.deepStrictEqual(app.active, [], 'opened by the path home');
          assert.strictEqual(app.router.isActive({ route: 'start' }, app.context), false);

          // The id leads to the first path.
          assert.strictEqual(await app.router.load({ route: 'start' }), true);
          assert.strictEqual(app.address, address(''));
          assert.deepStrictEqual(app.active, ['start'], 'opened by the id');
        });

        it('a link by the id of a route with a parameter that can be left out is active for the value that it has, and without a value only while the page was opened by the id', async function () {
          const app = await open({ root: '<a id="none" load="route: items"></a><a id="seven" load="route: items; params.bind: { id: 7 }"></a>', at: 'items' });
          const isActive = () => [app.router.isActive({ route: 'items' }, app.context), app.router.isActive({ route: 'items', params: { id: '7' } }, app.context)];
          assert.strictEqual(app.link('#none').getAttribute('href'), address('items'));

          // The path that is written for the id without a value is `items/`: it keeps the slash in front of the
          // parameter, which the path of the page does not have.
          assert.strictEqual(app.address, address('items'));
          assert.deepStrictEqual(app.active, [], 'without a value, opened by the path');
          assert.deepStrictEqual(isActive(), [false, false]);

          assert.strictEqual(await app.router.load('items/7'), true);
          assert.deepStrictEqual(app.active, ['seven'], 'with a value, opened by the path');
          assert.deepStrictEqual(isActive(), [false, true]);

          assert.strictEqual(await app.router.load({ route: 'items' }), true);
          assert.strictEqual(app.address, address('items'));
          assert.deepStrictEqual(app.active, ['none'], 'without a value, opened by the id');
          assert.deepStrictEqual(isActive(), [true, false]);

          assert.strictEqual(await app.router.load({ route: 'items', params: { id: '7' } }), true);
          assert.strictEqual(app.address, address('items/7'));
          assert.deepStrictEqual(app.active, ['seven'], 'with a value, opened by the id');
          assert.deepStrictEqual(isActive(), [false, true]);

          assert.strictEqual(await app.router.load('items/8'), true);
          assert.deepStrictEqual(app.active, []);
        });

        // The tabs of a page, where the page has no tab of its own for the empty path: that path redirects to the
        // first tab. A click on the link to the page itself shows that tab, so the link is active while it is shown.
        it('a link to the own route of a page is active while the page shows what its empty path redirects to', async function () {
          const app = await open({
            root: '<a id="menu" load="projects"></a>',
            projects: '<a id="own" load="./"></a><a id="overview" load="overview"></a><a id="activity" load="activity"></a>',
            at: 'projects',
          });
          assert.strictEqual(app.page, 'projects overview');
          assert.strictEqual(app.address, address('projects/overview'));
          assert.deepStrictEqual(app.active, ['menu', 'own', 'overview']);

          await app.click('activity');
          assert.strictEqual(app.page, 'projects activity');
          assert.deepStrictEqual(app.active, ['menu', 'activity']);

          // Opened by its path, the tab is the one that the empty path redirects to all the same.
          assert.strictEqual(await app.router.load('projects/overview'), true);
          assert.deepStrictEqual(app.active, ['menu', 'own', 'overview']);

          await app.click('own');
          assert.strictEqual(app.page, 'projects overview');
          assert.strictEqual(app.address, address('projects/overview'));
          assert.deepStrictEqual(app.active, ['menu', 'own', 'overview']);
        });

        // A page shows what a click on the link to it shows where the click would change nothing. So the redirect of
        // the empty path is followed as a navigation follows it: from a route that redirects again to the next one,
        // and to the first route that its path names. What that route shows below it by itself is the rest.
        it('a link to the own route of a page is active while the page shows what a navigation to it shows, also where the empty path redirects twice, or to a path of two levels', async function () {
          @customElement({ name: 'today-page', template: 'today' })
          class Today { }

          @route({ routes: [{ path: 'today', component: Today }] })
          @customElement({ name: 'overview-page', template: 'overview <au-viewport></au-viewport>' })
          class Overview { }

          @route({
            routes: [
              { path: '', redirectTo: 'first' },
              { path: 'first', redirectTo: 'overview' },
              { path: 'overview', component: Overview },
            ],
          })
          @customElement({ name: 'chain-page', template: 'chain <a id="chain" load="./"></a><au-viewport></au-viewport>' })
          class Chain { }

          @route({ routes: [{ path: 'today', component: Today }] })
          @customElement({ name: 'summary-page', template: 'summary <au-viewport></au-viewport>' })
          class Summary { }

          @route({ routes: [{ path: '', redirectTo: 'summary/today' }, { path: 'summary', component: Summary }] })
          @customElement({ name: 'deep-page', template: 'deep <a id="deep" load="./"></a><au-viewport></au-viewport>' })
          class Deep { }

          @customElement({ name: 'home-page', template: 'home' })
          class Home { }

          @route({ routes: [{ path: '', component: Home }, { path: 'chain', component: Chain }, { path: 'deep', component: Deep }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const app = await startWith(Root);

          assert.strictEqual(await app.router.load('chain'), true);
          assert.strictEqual(app.page, 'chain overview');
          assert.strictEqual(app.address, address('chain/overview'));
          assert.deepStrictEqual(app.active, ['chain']);

          // A click on the link shows the overview with nothing below it.
          assert.strictEqual(await app.router.load('chain/overview/today'), true);
          assert.deepStrictEqual(app.active, []);
          await app.click('chain');
          assert.strictEqual(app.page, 'chain overview');
          assert.deepStrictEqual(app.active, ['chain']);

          // A redirect to a path of two levels opens the first of them.
          assert.strictEqual(await app.router.load('deep'), true);
          assert.strictEqual(app.page, 'deep summary');
          assert.strictEqual(app.address, address('deep/summary'));
          assert.deepStrictEqual(app.active, ['deep']);

          assert.strictEqual(await app.router.load('deep/summary/today'), true);
          assert.strictEqual(app.page, 'deep summary today');
          assert.deepStrictEqual(app.active, []);
          await app.click('deep');
          assert.strictEqual(app.page, 'deep summary');
          assert.deepStrictEqual(app.active, ['deep']);
          assert.deepStrictEqual(app.errors, []);
        });

        it('the query of a link by the id of a route takes no part: what the path of the route does not take of its parameters is not compared', async function () {
          const app = await open({ root: '<a id="seven" load="route: items; params.bind: { id: 7, tab: \'notes\' }"></a>', at: 'items/7' });
          assert.strictEqual(app.link('#seven').getAttribute('href'), address('items/7?tab=notes'));
          assert.deepStrictEqual(app.active, ['seven'], 'on the page without a query');

          assert.strictEqual(await app.router.load('items/7?tab=files'), true);
          assert.deepStrictEqual(app.active, ['seven'], 'on the page with another query');
          assert.strictEqual(app.router.isActive({ route: 'items', params: { id: '7', tab: 'notes' } }, app.context), true);

          assert.strictEqual(await app.router.load('items/8?tab=notes'), true);
          assert.deepStrictEqual(app.active, [], 'on another page with the query of the link');
        });

        // Links to a query alone are the links of a filter or of a pager. Each of them leads to the page that is shown,
        // with its own query in the place of the query of the page.
        it('a link to a query alone is active while the page has that query, and no other', async function () {
          const app = await open({
            root: '<a id="all" load="?"></a><a id="open" load="?status=open"></a><a id="closed" load="?status=closed"></a><a id="object" load.bind="{ path: \'?\', params: { status: \'closed\' } }"></a>',
            at: 'items',
          });
          assert.deepStrictEqual(app.active, ['all']);

          await app.click('open');
          assert.strictEqual(app.address, address('items?status=open'));
          assert.deepStrictEqual(app.active, ['open']);

          await app.click('closed');
          assert.strictEqual(app.address, address('items?status=closed'));
          assert.deepStrictEqual(app.active, ['closed', 'object']);

          // One more parameter makes another query.
          assert.strictEqual(await app.router.load('?status=closed&sort=date'), true);
          assert.deepStrictEqual(app.active, []);

          // The fragment of the page does not count.
          assert.strictEqual(await app.router.load('?status=open', { fragment: 'top' }), true);
          assert.strictEqual(app.address, address('items?status=open#top'));
          assert.deepStrictEqual(app.active, ['open']);

          await app.click('all');
          assert.strictEqual(app.page, 'items');
          assert.strictEqual(app.address, address('items'));
          assert.deepStrictEqual(app.active, ['all']);

          // The links stay what they are on the next page.
          assert.strictEqual(await app.router.load('projects/activity?status=open'), true);
          assert.deepStrictEqual(app.active, ['open']);
          assert.deepStrictEqual(app.errors, []);
        });

        it('a key that a query has twice counts with both of its values, in any order', async function () {
          const app = await open({
            root: '<a id="ab" load="?tag=a&amp;tag=b"></a><a id="ba" load="?tag=b&amp;tag=a"></a><a id="a" load="?tag=a"></a><a id="other" load="?tag=a&amp;tab=b"></a>',
            at: 'items?tag=b&tag=a',
          });
          assert.deepStrictEqual(app.active, ['ab', 'ba']);

          assert.strictEqual(await app.router.load('?tag=a'), true);
          assert.deepStrictEqual(app.active, ['a']);

          assert.strictEqual(await app.router.load('?tag=a&tag=a'), true);
          assert.deepStrictEqual(app.active, []);

          assert.strictEqual(await app.router.load('?tab=b&tag=a'), true);
          assert.deepStrictEqual(app.active, ['other']);
        });

        // In hash mode the text behind a `#` is the route, so a fragment alone is only written like this in history mode.
        if (!useHash) {
          it('a link to a fragment alone is active while the page has that fragment, whatever its query is', async function () {
            const app = await open({ root: '<a id="none" load="#"></a><a id="top" load="#top"></a><a id="notes" load="#notes"></a>', at: 'items?status=open' });
            assert.deepStrictEqual(app.active, ['none']);

            await app.click('top');
            assert.strictEqual(app.address, address('items?status=open#top'));
            assert.deepStrictEqual(app.active, ['top']);

            assert.strictEqual(await app.router.load('items/7#notes'), true);
            assert.deepStrictEqual(app.active, ['notes']);

            // A query alone takes the fragment of the page away.
            assert.strictEqual(await app.router.load('?status=closed'), true);
            assert.strictEqual(app.address, address('items/7?status=closed'));
            assert.deepStrictEqual(app.active, ['none']);
          });
        }

        // While a navigation runs, a link is compared with the pages that the navigation is bringing. A link that
        // gets its value then has the state of a page that is never shown, where the navigation is refused.
        it('a link that gets its value while a navigation runs is brought up to date when that navigation is refused', async function () {
          const app = await open({ root: '<a id="path" load.bind="path"></a><a id="query" load.bind="query"></a>' });
          assert.deepStrictEqual(app.active, []);

          const refused = app.router.load('closed?page=2');
          // The page is asked whether it can be loaded, and leaves the navigation waiting for its answer.
          while (app.closed.refuse === null) await new Promise(resolve => setTimeout(resolve));
          app.root.path = 'closed';
          app.root.query = '?page=2';
          await tasksSettled();
          assert.strictEqual(app.router.isNavigating, true, 'the navigation runs');
          assert.deepStrictEqual(app.active, ['path', 'query'], 'while the navigation runs');

          app.closed.refuse();
          assert.strictEqual(await refused, false);
          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.address, address(''));
          assert.deepStrictEqual(app.active, [], 'when the navigation was refused');
          assert.deepStrictEqual(app.errors, []);
        });

        it('isActive in the hooks of a page that a navigation brings with a page below it, the path to the page below is active from the hooks of that page on', async function () {
          /** What isActive answered for the two paths in each hook, in the order of the hooks. */
          const answers: string[] = [];
          let ask: (hook: string) => void = () => { /* set when the application has started */ };

          abstract class Asking implements IRouteViewModel {
            protected abstract readonly name: string;
            public canLoad(): boolean { ask(`${this.name}.canLoad`); return true; }
            public loading(): void { ask(`${this.name}.loading`); }
          }

          @customElement({ name: 'details-page', template: 'details' })
          class Details extends Asking { protected readonly name = 'details'; }

          @route({ routes: [{ path: 'details', component: Details }] })
          @customElement({ name: 'members-page', template: 'members <au-viewport></au-viewport>' })
          class Members extends Asking { protected readonly name = 'members'; }

          @customElement({ name: 'home-page', template: 'home' })
          class Home { }

          @route({ routes: [{ path: '', component: Home }, { path: 'members', component: Members }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const app = await startWith(Root);
          const isActive = () => [app.router.isActive('members', app.context), app.router.isActive('members/details', app.context)];
          ask = hook => { answers.push(`${hook}: ${isActive().join(' ')}`); };

          assert.strictEqual(await app.router.load('members/details'), true);
          assert.strictEqual(app.page, 'members details');
          assert.deepStrictEqual(answers, [
            'members.canLoad: true false',
            'members.loading: true false',
            'details.canLoad: true true',
            'details.loading: true true',
          ]);
          assert.deepStrictEqual(isActive(), [true, true], 'after the navigation');
        });

        // The route recognizer of a component keeps every path that a navigation asks it for, for as long as its
        // routes stay the same. A page can have a link for each row of a list, to paths that are never navigated to.
        describe('what a path names', function () {
          /**
           * Counts how often the route recognizers are asked from now on: in the way that keeps the answer, and in
           * the way that does not.
           */
          function countQuestions(): { kept: number; asked: number; stop(): void } {
            const { recognize, recognizeUncached } = RouteRecognizer.prototype;
            const count = {
              kept: 0,
              asked: 0,
              stop(): void { Object.assign(RouteRecognizer.prototype, { recognize, recognizeUncached }); },
            };
            RouteRecognizer.prototype.recognize = function (this: RouteRecognizer<unknown>, ...args: Parameters<typeof recognize>) {
              ++count.kept;
              return recognize.apply(this, args);
            };
            RouteRecognizer.prototype.recognizeUncached = function (this: RouteRecognizer<unknown>, path: string) {
              ++count.asked;
              return recognizeUncached.call(this, path);
            };
            return count;
          }

          it('is asked without leaving anything in the route recognizer, and once for a link, whatever is navigated to', async function () {
            const app = await open({ root: '<a id="seven" load="items/7"></a><a id="none" load="nowhere/at/all"></a><a id="tab" load="projects/activity"></a>' });
            const count = countQuestions();
            try {
              for (let i = 0; i < 100; ++i) assert.strictEqual(app.router.isActive(`items/${i}`, app.context), false);
              assert.deepStrictEqual([count.kept, count.asked], [0, 100], 'a hundred paths that are asked for once');

              // The links have asked when they were bound. A navigation asks nothing for a link whose path names
              // another route than the one that is shown.
              count.asked = 0;
              for (const path of ['items/8', 'archive/2020', 'items/9']) assert.strictEqual(await app.router.load(path), true, path);
              assert.strictEqual(count.asked, 0, 'navigations to other pages');
              assert.deepStrictEqual(app.active, []);

              // The path of a link that leads through the page that is shown goes on among the routes of that page.
              assert.strictEqual(await app.router.load('projects/overview'), true);
              assert.strictEqual(count.asked, 1, 'what is left of the path of one link, among the routes of the page');
              assert.deepStrictEqual(app.active, []);
              assert.strictEqual(await app.router.load('projects/activity'), true);
              assert.deepStrictEqual(app.active, ['tab']);
              assert.strictEqual(await app.router.load('items/7'), true);
              assert.deepStrictEqual(app.active, ['seven']);
            } finally {
              count.stop();
            }
          });

          it('is asked again for a link when the component has got more routes since', async function () {
            // The routes of this page come with a module that takes a while. Until then the page is on its way.
            let arrive!: (module: { default: Constructable }) => void;
            @route({ routes: [new Promise<{ default: Constructable }>(resolve => { arrive = resolve; }) as unknown as RouteType] })
            @customElement({ name: 'waiting-page', template: 'waiting <au-viewport></au-viewport>' })
            class Waiting { }

            @customElement({ name: 'home-page', template: 'home' })
            class Home { }

            @route({ routes: [{ path: '', component: Home }, { path: 'waiting', component: Waiting }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }

            const app = await startWith(Root);
            const opening = app.router.load('waiting');
            // The navigation waits for the routes of the page. The routing context of the page is there by then,
            // and has no route for the path yet.
            while (app.router.routeTree.root.children.length === 0) await new Promise(resolve => setTimeout(resolve));
            const waiting = app.router.routeTree.root.children[0].context;
            const instructions = app.router.createViewportInstructions('late', { context: waiting }, null);
            assert.strictEqual(app.router.isActive(instructions, waiting), false, 'before the route is there');

            @route({ path: 'late' })
            @customElement({ name: 'late-page', template: 'late' })
            class Late { }
            arrive({ default: Late });
            assert.strictEqual(await opening, true);
            assert.strictEqual(app.router.isActive(instructions, waiting), false, 'while the page shows nothing below it');

            assert.strictEqual(await app.router.load('waiting/late'), true);
            assert.strictEqual(app.page, 'waiting late');
            assert.strictEqual(app.router.isActive(instructions, waiting), true, 'when the route is there and shown');
          });
        });

        it('nothing is loaded to tell whether a link is active, and the answer is there at once', async function () {
          const app = await open({ root: '<a id="page" load="reports"></a><a id="below" load="reports/summary"></a>' });
          assert.deepStrictEqual(app.active, []);
          assert.deepStrictEqual([app.router.isActive('reports', app.context), app.router.isActive('reports/summary', app.context)], [false, false]);
          assert.strictEqual(app.imports.reports, 0);

          // Asked again while the navigation that loads the page is starting: the page is not there yet.
          const answers: unknown[] = [];
          const subscription = app.events.subscribe('au:router:navigation-start', () => {
            subscription.dispose();
            answers.push(app.router.isActive('reports', app.context), app.router.isActive('reports/summary', app.context), app.imports.reports);
          });
          assert.strictEqual(await app.router.load('reports/summary'), true);

          assert.deepStrictEqual(answers, [false, false, 0]);
          assert.strictEqual(app.page, 'reports summary');
          assert.strictEqual(app.imports.reports, 1, 'the navigation has loaded the page');
          assert.deepStrictEqual(app.active, ['page', 'below']);
          assert.deepStrictEqual(app.errors, []);
        });
      });
    }
  });
});
