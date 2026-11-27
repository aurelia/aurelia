import { ILogEvent, ISink, LogLevel, Registration, resolve } from '@aurelia/kernel';
import { IRouteContext, IRouter, IRouterEvents, IRouteViewModel, LegacyUrlSyntax, NavigationStrategy, Params, route, RouteNode, RouterConfiguration, RouteType } from '@aurelia/router';
import { Aurelia, CustomElement, customElement, IAppRoot, ILocation, INode, IWindow } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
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
          ['an id that no route has', `{ route: 'nowhere' }`, 'AUR3405', 'No route has the route id \'nowhere\'.'],
          ['a path where the id of a route belongs', `{ route: 'users/admins' }`, 'AUR3405', '\'users/admins\' looks like a path, and \'route\' takes a route id or a component. Use a path (load="/users/admins" in a template, \'/users/admins\' in code).'],
          ['a child that its parent has no route for', `{ route: 'users', children: [{ route: 'nowhere' }] }`, 'AUR3405', 'No route has the route id \'nowhere\'. Searched: \'app-root/users-page\' (route ids: \'managers\'). A child is looked up only among the routes of its parent route.'],
          ['a value that the constraint of its parameter rejects', `{ route: 'order', params: { no: 'seven' } }`, 'AUR3166', 'The value \'seven\' for the parameter \'no\' of the path \'orders/:no{{^\\d+$}}\' does not satisfy the pattern'],
          ['an id that is written for two routes', `{ route: 'same' }`, 'AUR3406', 'The route id \'same\' is given to more than one route in \'app-root\': the routes with the route paths \'first\' and \'second\'. A route id names one route, so give each of them a route id of its own.'],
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
          assertLogged(app.errors, ['AUR3405', 'No route has the route id \'nowhere\'.']);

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

  /**
   * A link whose target cannot be shown has no href, and opens nothing on a click, as a link by the load attribute.
   * What keeps the target from being shown is a mistake of the page, which is logged once, as the error that it is. It
   * is never thrown: neither while the link is bound, nor when its value changes. Only what a link cannot take for a
   * mistake of its page, such as a component that fails to load, fails the page that binds the link.
   *
   * A parameter without a value is no mistake while the object of the link has a `params` that can still bring the
   * value: the data of a page is often not there yet when its links are bound. Such a link says nothing. A development
   * build warns where the value seems to be there under another key, and an object that has no `params` at all is an
   * error.
   */
  describe('an href whose target cannot be shown', function () {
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
        // links of a test whose paths start there.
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
            RouterConfiguration.customize({ useUrlFragmentHash: useHash }),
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

        // The objects in which a link has the values for the parameters of its target next to that target. `attribute`
        // writes the link for the property that its params are bound to, and `target` is how AUR3166 names the target.
        const forms: [what: string, attribute: (values: string) => string, target: string][] = [
          ['an object that names a route', values => `href.bind="{ route: 'user', params: ${values} }"`, 'the route \'user\''],
          ['an object that holds a path', values => `href.bind="{ path: 'users/:id', params: ${values} }"`, 'the path \'users/:id\''],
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
          it(`a link by ${what} has no href and says nothing while a required parameter has no value`, async function () {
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
          it(`a link by ${what} warns once where its params have a value under a key that no parameter takes, and no key for the parameter`, async function () {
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
          ['an object that names a route', 'href.bind="{ route: \'user\' }"', 'the route \'user\''],
          ['a component', 'href.bind="User"', 'the route of \'user-page\''],
        ];
        for (const [what, attribute, target] of withoutParams) {
          it(`a link by ${what} that has no params for a required parameter is logged once, with how a link gets its values, and has no href`, async function () {
            const app = await open({ root: `<a id="mistake" ${attribute}></a><a id="other" href="reports"></a>`, state: { User } });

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
          const app = await open({ root: '<a href.bind="{ path: \'users/:id\' }"></a>' });

          assertHref(app.link(), 'users/:id');
          assert.deepStrictEqual(app.log.errors, []);
          assert.deepStrictEqual(warned(app.log), []);
        });

        it('a value that a parameter takes is no key to wonder about while another parameter has no value', async function () {
          const app = await open({ root: '<a href.bind="{ path: \'users/:id/posts/:post\', params: values }"></a>', state: { values: { id: '7' } } });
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
              <a id="child" href.bind="{ route: 'workspace', children: [{ route: 'member', params: values }] }"></a>
              <a id="element" href.bind="[{ route: 'user', params: values }]"></a>
              <a id="mistake" href.bind="{ route: 'workspace', params: { tab: 'notes' }, children: [{ route: 'member' }] }"></a>`,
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
          const app = await open({ root: '<a href.bind="{ route: \'product\', params: values }"></a>', state: { values: {} } });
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
            root: '<a id="null" href.bind="{ route: \'search\', params: { q: nothing } }"></a><a id="undefined" href.bind="{ route: \'search\', params: { q: later } }"></a>',
            state: { nothing: null, later: void 0 },
          });

          for (const id of ['null', 'undefined']) assertHref(app.link(`#${id}`), 'search', id);
          assert.deepStrictEqual(app.log.errors, []);
          assert.deepStrictEqual(warned(app.log), []);
        });

        it('a link whose value goes is left without its href and its target', async function () {
          const app = await open({ root: '<a href.bind="{ route: \'user\', params: values }"></a>', state: { values: { id: '7' } } });
          const link = app.link();
          assertHref(link, 'users/7');

          link.click();
          await app.settled();
          assert.strictEqual(app.page, 'user 7');

          // The value goes, as it does while a page loads other data.
          app.root.values = { id: void 0 };
          await app.settled();
          assertHref(link, null);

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
          assert.deepStrictEqual(app.log.errors, []);
          assert.deepStrictEqual(warned(app.log), []);
        });

        it('a value that is written into the object of params does not reach the link until a binding changes', async function () {
          const values: Params = {};
          const app = await open({ root: '<a href.bind="{ route: \'user\', params: values }"></a>', state: { values } });
          const link = app.link();
          assertHref(link, null);

          // The object is the one that it was, so the binding of the link does not change. A navigation does not look the
          // link up again either: a link is brought up to date from its instructions, and this one has none.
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
            workspace: '<a id="text" href="account/../../reports"></a><a id="bound" href.bind="target"></a><a id="other" href="account"></a>',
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

        it('an object that is no instruction is logged once while the link is bound, and the link has no href', async function () {
          const app = await open({
            root: `
              <a id="both" href.bind="{ route: 'user', path: 'users/7' }"></a>
              <a id="neither" href.bind="{ params: { id: '7' } }"></a>
              <a id="other" href="reports"></a>`,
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
          ['a path below a route that starts at the root', 'href.bind="{ route: \'workspace\', children: [{ path: \'/reports\' }] }"', 'AUR3408', 'The path \'/reports\' is below a route or a component, where a path cannot start with \'/\' or go above its own start with \'..\': it starts at the routes of that route or component. Navigate to that path in a call of its own.'],
          ['a path behind a route that starts at the parent', 'href.bind="[{ route: \'user\', params: { id: \'7\' } }, \'../reports\']"', 'AUR3408', 'The path \'../reports\' comes after a route or a component in the same call, so it cannot start with \'/\' or \'../\': the instructions of one call share one routing context, the one in which the first of them is found. Navigate to that path in a call of its own.'],
          ['an object that has no name of an instruction', 'href.bind="{ page: \'reports\' }"', 'AUR3400', 'Invalid instruction { page: \'reports\' }: it has no value in any of \'route\', \'component\', and \'path\'.'],
          ['a path that is only a query next to a viewport', 'href.bind="{ path: \'?page=2\', viewport: \'side\' }"', 'AUR3400', 'Invalid instruction { path: \'?page=2\', viewport: \'side\' }: a query-only or fragment-only path keeps the page that is shown, so an object with one cannot name a viewport.'],
          ['a navigation strategy', 'href.bind="strategy"', 'AUR3400', 'Invalid instruction (an instance of NavigationStrategy): a navigation strategy is not an instruction; it goes in the \'component\' of a route configuration.'],
        ];
        for (const [what, attribute, code, text] of untakable) {
          it(`${what} is logged once while the link is bound, and the link has no href`, async function () {
            const app = await open({
              root: `<a id="mistake" ${attribute}></a><a id="other" href="reports"></a>`,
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

        it('what the lookup of a new value throws at once is logged as the error that it is, and the link has neither the href nor the target of its value before', async function () {
          const failure = new Error('the page is not there');
          const app = await open({ root: '<a href.bind="target"></a>', state: { target: 'reports' } });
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

        it('a new value that a link cannot take is logged once, and the link has neither the href nor the target of its value before', async function () {
          const app = await open({ workspace: '<a href.bind="target"></a>', workspaceState: { target: 'account' }, at: 'workspace' });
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

        it('what a link cannot take for a mistake of its page fails the page that binds the link', async function () {
          const failure = new Error('the page is not there');

          // stand-in for a function that is to give the component of a page, and fails
          await assert.rejects(() => open({ root: '<a href.bind="target"></a>', state: { target: () => { throw failure; } } }), (err: unknown) => err === failure);
          // stand-in for `() => import('./some-page')`, where the module does not arrive
          await assert.rejects(() => open({ root: '<a href.bind="target"></a>', state: { target: () => Promise.reject(failure) } }), (err: unknown) => err === failure);
        });

        // What a link by href logs, as whole texts: they are the texts of a link by load, with the names of the
        // application in them, and what a text says to write is a link that works.
        describe('what the errors and the warnings of a link say', function () {
          const textOf = (error: string | Error): string => String((error as Error).message ?? error).split('\n\nFor more information')[0];
          /** The text of the one error that was logged. */
          const loggedText = (errors: readonly (string | Error)[]): string => {
            assert.strictEqual(errors.length, 1, `the number of errors in the log: ${errors.map(String).join(' | ')}`);
            return textOf(errors[0]);
          };
          const whatAnInstructionIs = 'An instruction is a path (a string), a component (a class, a custom element view model, or a custom element definition, whole or partial), or an instruction object: { route, params?, viewport?, children? } or { path, params?, viewport? }. In the first object, \'route\' takes a route id (a string) or a component, and \'component\' is another key for \'route\'.';

          it('an object that names a route and has no params: the values to add, with which the link has its href', async function () {
            const app = await open({ root: '<a id="mistake" href.bind="{ route: \'user\' }"></a><a id="repaired" href.bind="{ route: \'user\', params: { id: 7 } }"></a>' });

            assertHref(app.link('#mistake'), null);
            assert.strictEqual(
              loggedText(app.log.errors),
              `${noValue('the route \'user\'', 'id', 'users/:id')} The link has no 'params', and so no value for any parameter. Add the values in 'params' (load="route: ...; params.bind: { id: ... }" in a template, { route: ..., params: { id: ... } } in an object that is bound to load or to href).`,
            );
            assertHref(app.link('#repaired'), 'users/7');
          });

          it('an object whose params has a value under another key: the key that is missing and the key that no parameter takes', async function () {
            const app = await open({ root: '<a href.bind="{ route: \'user\', params: values }"></a>', state: { values: { userId: 42 } } });

            assertHref(app.link(), null);
            assert.deepStrictEqual(warned(app.log), [
              `${noValue('the route \'user\'', 'id', 'users/:id')} The link has no href until such a value is there. Its 'params' has no key 'id', but it has 'userId', which no parameter takes. Is a key misspelled?`,
            ]);
            assert.deepStrictEqual(app.log.errors, []);
          });

          it('an object that is no instruction: the object as it was written, and what is wrong with it', async function () {
            const app = await open({ root: '<a href.bind="{ route: \'user\', path: \'users/7\' }"></a>' });

            assertHref(app.link(), null);
            assert.strictEqual(
              loggedText(app.log.errors),
              `AUR3400: Invalid instruction { route: 'user', path: 'users/7' }: it has 'path' along with 'route'. ${whatAnInstructionIs}`,
            );
          });

          it('a path that is only a query next to a viewport: such a path keeps the page', async function () {
            const app = await open({ root: '<a href.bind="{ path: \'?page=2\', viewport: \'side\' }"></a>' });

            assertHref(app.link(), null);
            assert.strictEqual(
              loggedText(app.log.errors),
              `AUR3400: Invalid instruction { path: '?page=2', viewport: 'side' }: a query-only or fragment-only path keeps the page that is shown, so an object with one cannot name a viewport. ${whatAnInstructionIs}`,
            );
          });

          it('a path that goes above its own start: where it starts, and the two prefixes with which a path starts elsewhere', async function () {
            const app = await open({
              workspace: '<a id="mistake" href="account/../../reports"></a><a id="parent" href="../reports"></a><a id="root" href="/reports"></a>',
              at: 'workspace',
            });

            assertHref(app.link('#mistake'), null);
            assert.strictEqual(
              loggedText(app.log.errors),
              'AUR3408: The path \'account/../../reports\', which starts at \'app-root/workspace-page\', goes above its own start: inside a path, \'..\' only removes the segment before it. To start at the parent route, begin the path with \'../\'; to start at the application root, begin it with \'/\'.',
            );

            // The parent route of the workspace is the root, so both prefixes lead to the reports.
            for (const id of ['parent', 'root']) {
              assertHref(app.link(`#${id}`), 'reports', id);
              app.link(`#${id}`).click();
              await app.settled();
              assert.strictEqual(app.page, 'reports', id);
              assert.strictEqual(await app.router.load('workspace'), true);
            }
          });
        });
      });
    }
  });

  /**
   * A link is brought up to date when a navigation has ended, as a link by the load attribute is. Its href is written
   * again from the instructions that the link has, so that it follows the pages above the link, and a link to a query
   * or to a fragment alone gets the address of the page that is shown by then. Nothing is looked up for that, nothing
   * is loaded, and nothing is reported a second time. Only a link whose target named no route is looked up again,
   * among the routes that are known by then. Whatever goes wrong while a link is brought up to date stays with that
   * link: the navigation has ended.
   */
  describe('an href after a navigation', function () {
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
        //     app-root        '' (home) | about | projects/:id | users | reports | archive/:year
        //       project-page  overview | tasks
        //       users-page    members | admins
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

          @customElement({ name: 'members-page', template: `members${members}` })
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
          /** The views that a test rendered next to the application (`compose`). */
          const views: IAppRoot[] = [];
          let started = false;
          apps.push(async () => {
            if (inNode) process.off('unhandledRejection', onNode);
            else removeEventListener('unhandledrejection', onBrowser);
            // An application that did not start has nothing to stop: it would report its failure once more.
            if (!started) return;
            // A test that fails can leave a navigation under way. It is let finish, or the stop fails as well.
            for (let i = 0; router.isNavigating && i < 100; ++i) await new Promise(resolve => setTimeout(resolve));
            for (const view of views) await view.deactivate();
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
            /**
             * Renders `markup` as a view of its own, with the container of `page`. That is how a page shows something
             * outside of itself, a dialog for one: the view has the routing context of the page, and can still be there
             * when the page is not.
             */
            async compose(markup: string, page: IMembers): Promise<HTMLElement> {
              const view = ctx.createElement('div');
              view.innerHTML = markup;
              views.push(await au.enhance({ host: view, component: {}, container: page.context.container.createChild() }));
              return view;
            },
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
              project: '<a id="path" href="tasks"></a><a id="route" href.bind="{ route: \'tasks\' }"></a>',
              overview: '<a id="up" href="../tasks"></a>',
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
          const app = await open({ root: `<a id="query" href="?page=2"></a>${useHash ? '' : '<a id="fragment" href="#top"></a>'}` });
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
          const app = await open({ members: '<a href="?page=2"></a>', at: 'about' });

          assert.strictEqual(await app.router.load('users/members'), true);

          assert.strictEqual(app.component<IMembers>('members-page').hrefWhenAttached, address('about?page=2'), 'while the page is loaded');
          assert.strictEqual(app.link().getAttribute('href'), address('users/members?page=2'), 'when the navigation has ended');
        });

        it('with LegacyUrlSyntax a link to a query has the address as that syntax writes it', async function () {
          const app = await open({
            root: '<a href="?page=2"></a>',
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
            root: '<a id="fixed" href="about"></a><a id="query" href="?page=2"></a>',
            project: '<a id="tab" href="tasks"></a>',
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

        it('what a link has said is not said again after a navigation, and is said again when a value changes', async function () {
          const app = await open({
            root: '<a id="unknown" href.bind="{ route: id }"></a><a id="both" href.bind="targets"></a>',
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
          const app = await open({ root: '<a href.bind="target"></a>' });
          let calls = 0;
          app.root.target = { route: () => { ++calls; return app.About; } };
          await app.settled();
          assert.strictEqual(app.link().getAttribute('href'), address('about'));
          assert.strictEqual(calls, 1, 'when the link got its value');

          for (const path of ['users/members', 'projects/1/tasks', 'about']) assert.strictEqual(await app.router.load(path), true, path);

          assert.strictEqual(calls, 1, 'after three navigations');
          assert.strictEqual(app.link().getAttribute('href'), address('about'));
        });

        it('a link that still waits for its route is left as it is', async function () {
          const app = await open({ root: '<a href.bind="target"></a>' });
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
          const app = await open({ root: '<a href.bind="target"></a>' });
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

          const app = await open({ root: '<a id="value" href.bind="target"></a><a id="route" href.bind="object"></a>' });
          // stand-in for `() => import('./orphan-page')`
          let imports = 0;
          app.root.target = () => { ++imports; return Promise.resolve({ default: Orphan }); };
          app.root.object = { route: app.root.target };
          await app.settled();
          assert.deepStrictEqual([app.link('#value').getAttribute('href'), app.link('#route').getAttribute('href')], [null, null]);
          assert.strictEqual(imports, 2, 'once for each link, when it got its value');
          assertLogged(app.log.errors, ['AUR3405', 'No route has the component \'orphan-page\'.'], ['AUR3405', 'No route has the component \'orphan-page\'.']);

          for (const path of ['about', 'users/members', 'reports']) assert.strictEqual(await app.router.load(path), true, path);
          await app.settled();

          assert.strictEqual(imports, 2, 'after three navigations');
          assert.deepStrictEqual([app.link('#value').getAttribute('href'), app.link('#route').getAttribute('href')], [null, null]);
          assert.strictEqual(app.log.errors.length, 2, 'nothing more was logged');
          assert.deepStrictEqual(app.unhandled, []);
        });

        it('a link by an id that only a module declares has its href when a navigation has loaded that module', async function () {
          const app = await open({ root: '<a id="by-id" href.bind="{ route: \'reports-home\' }"></a><a id="by-path" href="reports"></a>' });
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
          const app = await open({ root: '<a href.bind="{ route: \'archive-year\' }"></a>' });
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
          const app = await open({ root: '<a href.bind="{ route: \'archive-year\', params: values }"></a>', state: { values: {} } });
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
          const app = await open({ root: '<a href.bind="{ route: \'archive-year\', params: { yaer: 2020 } }"></a>' });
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
          const app = await open({ root: '<a href.bind="{ route: \'reports-home\' }"></a>' });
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
          const app = await open({ root: '<a href.bind="{ route: \'reports-home\' }"></a>', restore: false });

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
          const app = await open({ project: '<a href="tasks"></a>' });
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
          // The members page renders a viewport, so a name that is written in it is a route of its own, and the link
          // starts at that page. In a page without child routes the name would start at the component that hosts the
          // page, which stays when the page goes.
          const app = await open({ members: '<a href="details"></a><au-viewport></au-viewport>' });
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
          // The link is in a view that the members page shows outside of itself, and starts at that page: the page
          // renders a viewport, so a name that is written with its routing context is a route of its own. In a page
          // without child routes the name would start at the component that hosts the page, which stays.
          const app = await open({ at: 'users/members', members: '<au-viewport></au-viewport>' });
          const view = await app.compose('<a href="details"></a>', app.component<IMembers>('members-page'));
          const link = view.querySelector('a')!;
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
      });
    }
  });
});
