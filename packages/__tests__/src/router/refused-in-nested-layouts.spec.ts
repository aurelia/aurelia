import { Constructable, ILogConfig, IRegistry, LogLevel, Registration } from '@aurelia/kernel';
import {
  IChildRouteConfig,
  IRouteViewModel,
  IRouter,
  IRouterEvents,
  NavigationInstruction,
  Params,
  route,
  RouteNode,
} from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { customElement, IHistory, ILifecycleHooks, IWindow, lifecycleHooks } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation } from '@aurelia/testing';

import { start as $start } from './_shared/create-fixture.js';

describe('router/refused-in-nested-layouts.spec.ts', function () {
  type GuardResult = boolean | NavigationInstruction | Promise<boolean>;
  type GuardSource = 'component' | 'shared hook';
  const origin = 'https://example.test/';
  const windowRegistration = Registration.instance(IWindow, {
    document: { baseURI: origin },
    addEventListener() { /* Navigation is driven through the router and links. */ },
    removeEventListener() { /* No listener was added. */ },
  });

  async function open<T extends Constructable>(Root: T, registrations: (Constructable | IRegistry)[] = []) {
    const { au, host, container } = await $start({ appRoot: Root, registrations: [windowRegistration, ...registrations] });
    container.get(ILogConfig).level = LogLevel.fatal;
    const router = container.get(IRouter);
    const history = container.get<MockBrowserHistoryLocation>(IHistory);
    return {
      host,
      router,
      history,
      async clickAndWaitForCancel(selector: string): Promise<void> {
        const events = container.get(IRouterEvents);
        const canceled = new Promise<void>(resolve => {
          const subscription = events.subscribe('au:router:navigation-cancel', () => {
            subscription.dispose();
            resolve();
          });
        });
        host.querySelector<HTMLAnchorElement>(selector)!.click();
        await canceled;
        await tasksSettled();
      },
      async tearDown(): Promise<void> {
        await au.stop(true);
      },
    };
  }

  function assertPath(history: MockBrowserHistoryLocation, path: string, message: string = 'address'): void {
    assert.strictEqual(history.path, `${origin}${path}`, message);
  }

  function lifecycleCalls(names: readonly string[]): string[] {
    return [
      ...names.map(name => `${name}.canUnload`),
      ...names.map(name => `${name}.unloading`),
      ...names.map(name => `${name}.detaching`),
      ...names.map(name => `${name}.unbinding`),
    ];
  }

  function withLifecycleCalls(name: string, calls: string[], canUnload: () => boolean = () => true) {
    return class {
      public canUnload(): boolean { calls.push(`${name}.canUnload`); return canUnload(); }
      public unloading(): void { calls.push(`${name}.unloading`); }
      public detaching(): void { calls.push(`${name}.detaching`); }
      public unbinding(): void { calls.push(`${name}.unbinding`); }
    };
  }

  function createNestedApp(nested: boolean, source: GuardSource, answer: () => GuardResult) {
    const calls: string[] = [];
    const answers = { canUnloadA: true };

    @customElement({ name: 'page-a', template: 'a' })
    class A extends withLifecycleCalls('a', calls, () => answers.canUnloadA) { }

    @customElement({ name: 'page-b', template: 'b' })
    class B { }

    @customElement({ name: 'page-guarded', template: 'guarded' })
    class Guarded {
      public canLoad(): GuardResult { return source === 'component' ? answer() : true; }
    }

    @lifecycleHooks()
    class SharedGuard implements ILifecycleHooks<IRouteViewModel, 'canLoad'> {
      public canLoad(_vm: IRouteViewModel, _params: Params, next: RouteNode): GuardResult {
        return next.path === 'guarded' ? answer() : true;
      }
    }

    @customElement({ name: 'home-page', template: 'home' })
    class Home { }

    @customElement({ name: 'login-page', template: 'login' })
    class Login { }

    @route({ routes: [
      { path: 'a', component: A },
      { path: 'b', component: B },
      { path: 'guarded', component: Guarded },
    ] })
    @customElement({ name: 'section-layout', template: 'section ${id} <a class="to-b" load="b"></a><au-viewport></au-viewport>' })
    class Section extends withLifecycleCalls('section', calls) {
      public id = '';
      public loading(params: Params): void { this.id = params.id!; }
    }

    const section: IChildRouteConfig = { path: 'section/:id', component: Section, transitionPlan: 'invoke-lifecycles' };
    @route({ routes: [section] })
    @customElement({ name: 'area-layout', template: 'area <au-viewport></au-viewport>' })
    class Area extends withLifecycleCalls('area', calls) { }

    @route({ routes: [
      { path: 'home', component: Home },
      { path: 'login', component: Login },
      nested ? { path: 'area', component: Area } : section,
    ] })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    return {
      Root,
      registrations: source === 'shared hook' ? [SharedGuard] : [],
      area: nested ? 'area/section/1/' : 'section/1/',
      answers,
      calls,
      inArea: (page: string) => nested ? `area section 1 ${page}` : `section 1 ${page}`,
      leavingEverything: lifecycleCalls(nested ? ['a', 'section', 'area'] : ['a', 'section']),
    };
  }

  for (const [nested, source] of [[false, 'component'], [true, 'component'], [true, 'shared hook']] as const) {
    const where = nested ? 'two nested layouts' : 'one layout (control)';

    it(`${source} refuses a page in ${where}: later navigation leaves every page normally`, async function () {
      const app = createNestedApp(nested, source, () => false);
      const fixture = await open(app.Root, app.registrations);
      const { router, host, history } = fixture;
      try {
        assert.strictEqual(await router.load(`${app.area}a`), true);
        assert.html.textContent(host, app.inArea('a'));
        assertPath(history, `${app.area}a`);

        app.calls.length = 0;
        assert.strictEqual(await router.load(`${app.area}guarded`), false, 'the guard refuses');
        assert.html.textContent(host, app.inArea('a'), 'the current page stays');
        assertPath(history, `${app.area}a`, 'a refusal leaves the address');
        assert.strictEqual(app.calls.some(call => call.endsWith('.detaching') || call.endsWith('.unbinding')), false, 'nothing is detached');

        app.calls.length = 0;
        assert.strictEqual(await router.load('home'), true, 'leaves the layouts');
        assert.html.textContent(host, 'home');
        assertPath(history, 'home');
        assert.deepStrictEqual(app.calls, app.leavingEverything);

        assert.strictEqual(await router.load(`${app.area}b`), true, 'the layouts remain usable');
        assert.html.textContent(host, app.inArea('b'));
        assertPath(history, `${app.area}b`);
      } finally {
        await fixture.tearDown();
      }
    });

    it(`${source} redirects a page in ${where}: the target owns its address and navigation can continue`, async function () {
      const app = createNestedApp(nested, source, () => '/login');
      const fixture = await open(app.Root, app.registrations);
      const { router, host, history } = fixture;
      try {
        assert.strictEqual(await router.load(`${app.area}a`), true);
        app.calls.length = 0;

        assert.strictEqual(await router.load(`${app.area}guarded`), true, 'the guard redirects');
        assert.html.textContent(host, 'login');
        assertPath(history, 'login', 'the redirect target owns the address');
        for (const call of app.leavingEverything) {
          assert.strictEqual(app.calls.includes(call), true, `${call} runs`);
        }

        assert.strictEqual(await router.load(`${app.area}b`), true, 'navigation continues');
        assert.html.textContent(host, app.inArea('b'));
        assertPath(history, `${app.area}b`);
      } finally {
        await fixture.tearDown();
      }
    });
  }

  for (const nested of [false, true]) {
    const where = nested ? 'two nested layouts' : 'one layout (control)';
    it(`a real inner link is refused by canUnload in ${where}: a later navigation runs all outgoing hooks`, async function () {
      const app = createNestedApp(nested, 'component', () => true);
      const fixture = await open(app.Root);
      const { router, host, history } = fixture;
      try {
        assert.strictEqual(await router.load(`${app.area}a`), true);
        app.answers.canUnloadA = false;
        app.calls.length = 0;

        await fixture.clickAndWaitForCancel('.to-b');
        assert.html.textContent(host, app.inArea('a'), 'the page stays');
        assertPath(history, `${app.area}a`, 'the refused link leaves the address');
        assert.strictEqual(app.calls.some(call => call.endsWith('.detaching') || call.endsWith('.unbinding')), false, 'nothing is detached');

        app.answers.canUnloadA = true;
        app.calls.length = 0;
        assert.strictEqual(await router.load('home'), true);
        assert.html.textContent(host, 'home');
        assertPath(history, 'home');
        assert.deepStrictEqual(app.calls, app.leavingEverything);
      } finally {
        await fixture.tearDown();
      }
    });
  }

  for (const inLayout of [false, true]) {
    it(`a refused sibling viewport ${inLayout ? 'inside a layout' : 'without a layout'} does not omit the other page's outgoing hooks later`, async function () {
      const calls: string[] = [];
      let allowExit = true;
      @customElement({ name: 'left-page', template: 'left' })
      class Left extends withLifecycleCalls('left', calls, () => allowExit) { }
      @customElement({ name: 'right-page', template: 'right' })
      class Right { }
      @customElement({ name: 'guarded-right-page', template: 'guarded' })
      class Guarded { public canLoad(): boolean { return false; } }

      const pages: IChildRouteConfig[] = [
        { path: 'left', component: Left },
        { path: 'right', component: Right },
        { path: 'guarded', component: Guarded },
      ];
      @route({ routes: pages })
      @customElement({ name: 'pages-layout', template: '<au-viewport name="left"></au-viewport><au-viewport name="right"></au-viewport>' })
      class Layout extends withLifecycleCalls('layout', calls) { }
      @customElement({ name: 'home-page', template: 'home' })
      class Home { }
      @route({ routes: inLayout ? [{ path: 'home', component: Home }, { path: 'pages', component: Layout }] : pages })
      @customElement({
        name: 'app-root',
        template: inLayout ? '<au-viewport></au-viewport>' : '<au-viewport name="left"></au-viewport><au-viewport name="right"></au-viewport>',
      })
      class Root { }

      const fixture = await open(Root);
      const { router, host, history } = fixture;
      const left = { component: Left, viewport: 'left' };
      const right = { component: Right, viewport: 'right' };
      const guarded = { component: Guarded, viewport: 'right' };
      const inside = (rightInstruction: NavigationInstruction): NavigationInstruction | NavigationInstruction[] => inLayout
        ? { component: Layout, children: [left, rightInstruction] }
        : [left, rightInstruction];
      try {
        assert.strictEqual(await router.load(inside(right)), true);
        assert.html.textContent(host, 'leftright');
        const addressBefore = history.path;

        assert.strictEqual(await router.load(inside(guarded)), false);
        assert.html.textContent(host, 'leftright', 'both pages stay');
        assert.strictEqual(history.path, addressBefore, 'a refusal leaves the address');

        const leave = () => router.load(inLayout ? 'home' : [right]);
        allowExit = false;
        assert.strictEqual(await leave(), false, 'the left page can still refuse to close');
        assert.html.textContent(host, 'leftright');
        assert.strictEqual(history.path, addressBefore);

        allowExit = true;
        calls.length = 0;
        assert.strictEqual(await leave(), true);
        assert.html.textContent(host, inLayout ? 'home' : 'right');
        if (inLayout) assertPath(history, 'home');
        assert.deepStrictEqual(calls, lifecycleCalls(inLayout ? ['left', 'layout'] : ['left']));
      } finally {
        await fixture.tearDown();
      }
    });
  }

  it('an invoke-lifecycles layout remains removable after an asynchronous child guard refuses new parameters', async function () {
    const app = createNestedApp(true, 'component', async () => false);
    const fixture = await open(app.Root);
    const { router, host, history } = fixture;
    try {
      assert.strictEqual(await router.load('area/section/1/a'), true);
      assert.html.textContent(host, 'area section 1 a');

      assert.strictEqual(await router.load('area/section/2/guarded'), false);
      assert.html.textContent(host, 'area section 1 a', 'the old parameters and page stay');
      assertPath(history, 'area/section/1/a');

      app.calls.length = 0;
      assert.strictEqual(await router.load('home'), true);
      assert.html.textContent(host, 'home');
      assertPath(history, 'home');
      assert.deepStrictEqual(app.calls, app.leavingEverything);

      assert.strictEqual(await router.load('area/section/3/a'), true);
      assert.html.textContent(host, 'area section 3 a');
      assertPath(history, 'area/section/3/a');
    } finally {
      await fixture.tearDown();
    }
  });
});
