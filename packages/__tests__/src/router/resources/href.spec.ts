import { ILogEvent, ISink, LogLevel } from '@aurelia/kernel';
import { IRouteContext, IRouter, IRouterEvents, IRouteViewModel, Params, route, RouteNode, RouterConfiguration, RouteType } from '@aurelia/router';
import { Aurelia, customElement } from '@aurelia/runtime-html';
import { assert, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from '../_shared/configuration.js';
import { start } from '../_shared/create-fixture.js';
import { tasksSettled } from '@aurelia/runtime';

describe('router/resources/href.spec.ts', function () {

  it('allow navigating to route defined in parent context using ../ prefix', async function () {
    @customElement({ name: 'pro-duct', template: `product \${id} <a href="../products"></a>` })
    class Product {
      id: unknown;
      public canLoad(params: Params, _next: RouteNode, _current: RouteNode): boolean {
        this.id = params.id;
        return true;
      }
    }

    @customElement({ name: 'pro-ducts', template: `<a href="../product/1"></a><a href="../product/2"></a> products` })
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

  it('allow navigating to route defined in grand-parent context using ../../ prefix', async function () {
    @customElement({ name: 'l-21', template: `l21 \${id} <a href="../../l12"></a>` })
    class L21 { }
    @customElement({ name: 'l-22', template: `l22 \${id} <a href="/l11"></a>` })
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

  // slightly more complex use-case
  it('cross children navigation with multiple hierarchical routing configuration', async function () {
    @customElement({ name: 'l-21', template: `l21 <a href="../l22"></a>` })
    class L21 {
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.rtCtx = next.context;
        return true;
      }
    }
    @customElement({ name: 'l-22', template: `l22 <a href="../../l12"></a>` })
    class L22 {
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.rtCtx = next.context;
        return true;
      }
    }
    @customElement({ name: 'l-23', template: `l23 <a href="../l24"></a>` })
    class L23 {
      private rtCtx: IRouteContext;
      public canLoad(params: Params, next: RouteNode, _current: RouteNode): boolean {
        this.rtCtx = next.context;
        return true;
      }
    }
    @customElement({ name: 'l-24', template: `l24 <a href="../../l11"></a>` })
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

    @customElement({ name: 'ce-three-child', template: `ce3child` })
    class CeThreeChild { }

    @customElement({ name: 'ce-three', template: `ce3 <a id="ce3a1" href="../ce-one"></a> <a id="ce3a2" href="ce-three-child"></a> <au-viewport></au-viewport>` })
    @route({
      routes: [
        {
          path: 'ce-three-child',
          component: CeThreeChild,
        },
      ]
    })
    class CeThree { }

    @customElement({
      name: 'ro-ot',
      template: `
      <a href="#ce-one"></a>
      <a href="#ce-two"></a>
      <a href="ce-two"></a>
      <a href="./ce-three"></a>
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
        {
          path: 'ce-three',
          component: CeThree,
        },
      ]
    })
    class Root { }

    const { au, host } = await start({ appRoot: Root, useHash: true, registrations: [CeOne, CeTwo, CeThree] });
    await tasksSettled();

    const anchors = Array.from(host.querySelectorAll('a'));
    const expected = [/\/#\/ce-one$/, /\/#\/ce-two$/, /\/#\/ce-two$/, /\/#\/ce-three$/];
    for (let i = 0; i < anchors.length; ++i) {
      const href = anchors[i].href;
      assert.match(href, expected[i], `href[${i}]`);
    }

    anchors[1].click();
    await tasksSettled();
    assert.html.textContent(host, 'ce2');

    anchors[0].click();
    await tasksSettled();
    assert.html.textContent(host, 'ce1');

    anchors[2].click();
    await tasksSettled();
    assert.html.textContent(host, 'ce2');

    anchors[3].click();
    await tasksSettled();
    assert.html.textContent(host, 'ce3');

    let anchor = host.querySelector<HTMLAnchorElement>('a#ce3a1');
    assert.match(anchor.getAttribute('href'), /\/#\/ce-one$/);
    anchor.click();
    await tasksSettled();
    assert.html.textContent(host, 'ce1');

    anchors[3].click();
    await tasksSettled();
    assert.html.textContent(host, 'ce3');

    anchor = host.querySelector<HTMLAnchorElement>('a#ce3a2');
    assert.match(anchor.getAttribute('href'), /\/#\/ce-three\/ce-three-child$/);
    anchor.click();
    await tasksSettled();
    assert.html.textContent(host, 'ce3 ce3child');

    await au.stop(true);
  });

  it('supports routing instruction with parameters in the path', async function () {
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
    @customElement({ name: 'ro-ot', template: '<a href="c1/1"></a> <a href="c1/2/3"></a> <au-viewport></au-viewport>' })
    class Root { }

    const { au, host } = await start({ appRoot: Root });
    await tasksSettled();

    assert.html.textContent(host, '', 'init');

    host.querySelector('a').click();
    await tasksSettled();
    assert.html.textContent(host, 'c1 1', 'round#1');

    host.querySelector<HTMLAnchorElement>('a:nth-of-type(2)').click();
    await tasksSettled();
    assert.html.textContent(host, 'c1 2 3', 'round#2');

    await au.stop(true);
  });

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
        <a href="product/42"></a>
        <a href="product/bar"></a>
        <au-viewport></au-viewport>
      `
    })
    class Root { }

    const { au, host } = await start({ appRoot: Root });

    await tasksSettled();

    const anchors = Array.from(host.querySelectorAll('a'));

    anchors[0].click();
    await tasksSettled();
    assert.html.textContent(host, 'product 42', 'round#1');

    anchors[1].click();
    await tasksSettled();
    assert.html.textContent(host, 'nf', 'round#2');

    await au.stop(true);
  });

  /**
   * A value of the href attribute that is no string is what the load attribute takes as well: an object or a component
   * that names a route. It is looked up in the same way, and what is wrong with it is logged once, as the error that
   * it is: the link has no href then, and the page that has the link is none the worse for it.
   */
  describe('an href that names a route', function () {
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

    @customElement({ name: 'admins-page', template: 'admins' })
    class Admins { }

    @customElement({ name: 'order-page', template: 'order ${no}' })
    class Order {
      public no: string = '';
      public loading(params: Params): void { this.no = params.no!; }
    }

    @customElement({ name: 'summary-page', template: 'summary' })
    class Summary { }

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
        // as its id. The reports page is loaded on demand, and two routes have the same id by mistake.
        //
        //     app-root        '' (home) | about (path about-us) | users | order (path orders/:no) | reports | same, twice
        //       users-page    managers (path admins)
        //       reports-page  summary (path overview)
        //
        // `importReports` stands in for the import of the reports page, for a test that decides when that module
        // arrives, or that it does not.
        async function open(
          template: string,
          state: Record<string, unknown> = {},
          importReports: () => Promise<{ default: unknown }> = () => Promise.resolve({ default: Reports }),
        ) {
          const imports = { reports: 0 };

          @route({ routes: [{ id: 'managers', path: 'admins', component: Admins }] })
          @customElement({ name: 'users-page', template: 'users <au-viewport></au-viewport>' })
          class Users { }

          @route({
            routes: [
              { path: '', component: Home },
              { id: 'about', path: 'about-us', component: About },
              { path: 'users', component: Users },
              { id: 'order', path: 'orders/:no{{^\\d+$}}', component: Order },
              // stand-in for `component: () => import('./reports-page')`
              { path: 'reports', component: (() => { ++imports.reports; return importReports(); }) as unknown as RouteType },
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
            RouterConfiguration.customize({ useUrlFragmentHash: useHash }),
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
          // A link of the root that names no route does not keep the application from starting.
          await au.app({ component: Root, host }).start();
          started = true;
          navigations.length = 0;
          const hrefAtStart = host.querySelector('a')?.getAttribute('href') ?? null;

          const app = {
            host,
            root: au.root.controller.viewModel as Record<string, unknown>,
            imports,
            /** The href that the first link had at the moment at which the application had started. */
            hrefAtStart,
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
          // Every test starts from an application that is at rest.
          await app.settled();
          return app;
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

        it('an object or a component names a route, and a string is a path', async function () {
          const app = await open(
            `
            <a id="path" href="about-us"></a>
            <a id="id" href.bind="{ route: 'about' }"></a>
            <a id="order" href.bind="{ route: 'order', params: { no: '7', tab: 'notes' } }"></a>
            <a id="child" href.bind="{ route: 'users', children: [{ route: 'managers' }] }"></a>
            <a id="component" href.bind="page"></a>
            <au-viewport></au-viewport>`,
            { page: About },
          );

          assertHref(app.link('#path'), 'about-us');
          assertHref(app.link('#id'), 'about-us');
          assertHref(app.link('#order'), 'orders/7?tab=notes');
          assertHref(app.link('#child'), 'users/admins');
          assertHref(app.link('#component'), 'about-us');
          assert.deepStrictEqual(app.errors, []);

          app.link('#order').click();
          await app.settled();
          assert.strictEqual(app.page, 'order 7');
        });

        const mistakes: [what: string, value: string, code: string, text: string][] = [
          ['an id that no route has', `{ route: 'nowhere' }`, 'AUR3405', 'No route has the id \'nowhere\'.'],
          ['a path where the id of a route belongs', `{ route: 'users/admins' }`, 'AUR3405', '\'users/admins\' looks like a path, and a route id is never read as a path. Write a path as a path: load="/users/admins" in a template'],
          ['a child that its parent has no route for', `{ route: 'users', children: [{ route: 'nowhere' }] }`, 'AUR3405', 'No route has the id \'nowhere\'. Searched: \'app-root/users-page\' (route ids: \'managers\'). A child is looked up among the routes of the route above it only.'],
          ['a value that the constraint of its parameter rejects', `{ route: 'order', params: { no: 'seven' } }`, 'AUR3166', 'The value \'seven\' for the parameter \'no\' of the path \'orders/:no{{^\\d+$}}\' does not satisfy the pattern'],
          ['an id that is written for two routes', `{ route: 'same' }`, 'AUR3406', 'The id \'same\' is written for more than one route of \'app-root\''],
        ];
        for (const [what, value, code, text] of mistakes) {
          it(`${what} is logged once, and the link has no href`, async function () {
            const app = await open(`<a id="mistake" href.bind="${value}"></a><a id="other" href="about-us"></a><au-viewport></au-viewport>`);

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
            assert.deepStrictEqual(app.unhandled, []);
            assert.strictEqual(app.errors.length, 1, 'nothing more was logged');
          });
        }

        it('every later change of the value is covered: one log entry for each value that names no route', async function () {
          const app = await open('<a href.bind="target"></a><au-viewport></au-viewport>', { target: { route: 'about' } });
          assertHref(app.link(), 'about-us');

          app.root.target = { route: 'nowhere' };
          await app.settled();
          assertHref(app.link(), null, 'a target that names no route');
          assertLogged(app.errors, ['AUR3405', 'No route has the id \'nowhere\'.']);

          app.root.target = { route: 'order', params: { no: 'seven' } };
          await app.settled();
          assertHref(app.link(), null, 'a value that the route does not take');
          assertLogged(app.errors, ['AUR3405', '\'nowhere\''], ['AUR3166', 'The value \'seven\' for the parameter \'no\'']);

          app.root.target = { route: 'order', params: { no: '8' } };
          await app.settled();
          assertHref(app.link(), 'orders/8', 'a target that names a route again');

          app.root.target = 'users/admins';
          await app.settled();
          assertHref(app.link(), 'users/admins', 'a path');
          assert.strictEqual(app.errors.length, 2);
          assert.deepStrictEqual(app.unhandled, []);

          app.link().click();
          await app.settled();
          assert.strictEqual(app.page, 'users admins');
        });

        it('a component behind a route that is loaded on demand: the href is written when the route is known', async function () {
          const app = await open('<a href.bind="target"></a><au-viewport></au-viewport>', { target: Reports });

          // The path of the route, and not the name of the component, which no path has.
          assertHref(app.link(), 'reports');
          assert.strictEqual(app.imports.reports, 1);
          assert.deepStrictEqual(app.errors, []);

          app.link().click();
          await app.settled();
          assert.strictEqual(app.page, 'reports');

          // A module that is still on its way: there is no href before its component can be looked up.
          let arrive!: (module: { default: unknown }) => void;
          app.root.target = new Promise(resolve => { arrive = resolve; });
          await app.settled();
          assertHref(app.link(), null, 'a module that has not arrived');

          // A value that is replaced while its route is looked up writes no href when the route is there.
          app.root.target = { route: 'order', params: { no: '7' } };
          await app.settled();
          assertHref(app.link(), 'orders/7');
          arrive({ default: About });
          await app.settled();
          assertHref(app.link(), 'orders/7', 'the value that was replaced');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link that has to wait for its route keeps its page waiting while it is bound, as a load link does', async function () {
          // The module of the reports page arrives when the test lets it.
          let arrive!: (module: { default: unknown }) => void;
          const module = new Promise<{ default: unknown }>(resolve => { arrive = resolve; });
          let app: Awaited<ReturnType<typeof open>> | undefined;
          const opening = open('<a href.bind="target"></a><au-viewport></au-viewport>', { target: Reports }, () => module)
            .then($app => { app = $app; });

          // Without the module the route of the link is not known, and its page is not shown without it.
          for (let i = 0; i < 20; ++i) await new Promise(resolve => setTimeout(resolve));
          assert.strictEqual(app === void 0, true, 'the application has not started');

          arrive({ default: Reports });
          await opening;

          // So the page is shown with the href of its link.
          assert.strictEqual(app!.hrefAtStart?.endsWith(to('reports')), true, `the href when the application had started: ${app!.hrefAtStart}`);
          assert.strictEqual(app!.imports.reports, 1);
          assert.deepStrictEqual(app!.errors, []);
        });

        it('a module that does not load fails the page that binds the link, as it does for a load link', async function () {
          const failure = new Error('the module did not load');

          await assert.rejects(
            () => open('<a href.bind="target"></a><au-viewport></au-viewport>', { target: Reports }, () => Promise.reject(failure)),
            (err: unknown) => err === failure,
          );
        });

        it('nothing waits for a value that changes later: what its lookup fails with is logged, and the link has no href', async function () {
          const failure = new Error('the module did not load');
          const app = await open('<a href.bind="target"></a><au-viewport></au-viewport>', { target: 'about-us' }, () => Promise.reject(failure));
          assertHref(app.link(), 'about-us');

          app.root.target = Reports;
          await app.settled();

          assertHref(app.link(), null, 'a component whose route does not load');
          assert.strictEqual(app.errors.length, 1, `the number of errors in the log: ${app.errors.map(String).join(' | ')}`);
          assert.strictEqual(app.errors[0], failure, 'logged as the error that it is');
          assert.deepStrictEqual(app.unhandled, []);

          // The link is none the worse for it.
          app.root.target = { route: 'about' };
          await app.settled();
          assertHref(app.link(), 'about-us', 'a value that names a route again');
          assert.strictEqual(app.errors.length, 1, 'nothing more was logged');
        });

        it('an href that has to wait for its route logs the error when it is there', async function () {
          // A component can be behind a route that is loaded on demand, so the reports page is loaded before the link
          // can tell that no route has this one.
          const app = await open('<a href.bind="target"></a><au-viewport></au-viewport>', { target: Missing });

          assert.strictEqual(app.page, 'home');
          assertHref(app.link(), null);
          assertLogged(app.errors, ['AUR3405', 'No route has the component \'missing-page\'.']);
          assert.strictEqual(app.imports.reports, 1);
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('below a route that is loaded on demand, a child is not looked up for the href and nothing is imported: the click looks it up', async function () {
          const app = await open(`
            <a id="known" href.bind="{ route: 'reports', children: [{ route: 'summary' }] }"></a>
            <a id="unknown" href.bind="{ route: 'reports', children: [{ route: 'nowhere' }] }"></a>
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
        });

        it('the click of a link never leaves a rejected promise unhandled', async function () {
          // A path that names no route.
          const app = await open('<a href="nowhere"></a><au-viewport></au-viewport>');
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
});
