import { Class, DI, IDisposable, LogLevel, noop, resolve } from '@aurelia/kernel';
import { IRouter, IRouterEvents, Params, pathUrlParser, RouterConfiguration, route } from '@aurelia/router';
import { AppTask, Aurelia, customElement } from '@aurelia/runtime-html';
import { TestContext, assert } from '@aurelia/testing';
import { TestRouterConfiguration } from './_shared/configuration.js';

describe('router/events.spec.ts', function () {
  type RouterTestStartOptions<TAppRoot> = {
    appRoot: Class<TAppRoot>;
    registrations?: any[];
  };

  async function start<TAppRoot>({ appRoot, registrations = [] }: RouterTestStartOptions<TAppRoot>) {
    const ctx = TestContext.create();
    const { container } = ctx;

    container.register(
      TestRouterConfiguration.for(LogLevel.warn),
      RouterConfiguration,
      ...registrations,
      IRouterEventLoggerService,
      AppTask.creating(IRouterEventLoggerService, noop), // force the service creation
      AppTask.deactivating(IRouterEventLoggerService, service => service.dispose())
    );

    const au = new Aurelia(container);
    const host = ctx.createElement('div');

    await au.app({ component: appRoot, host }).start();
    const rootVm = au.root.controller.viewModel as TAppRoot;
    return { host, au, container, rootVm };
  }

  const IRouterEventLoggerService = DI.createInterface<IRouterEventLoggerService>('IRouterEventLoggerService', x => x.singleton(RouterEventLoggerService));
  interface IRouterEventLoggerService extends RouterEventLoggerService { }
  class RouterEventLoggerService implements IDisposable {
    private readonly subscriptions: IDisposable[];
    public log: string[] = [];
    public constructor() {
      const events = resolve(IRouterEvents);
      this.subscriptions = [
        events.subscribe('au:router:navigation-start', (event) => {
          this.log.push(`${event.name} - ${event.id} - '${event.instructions.toUrl(false, pathUrlParser, true)}'`);
        }),
        events.subscribe('au:router:navigation-end', (event) => {
          this.log.push(`${event.name} - ${event.id} - '${event.instructions.toUrl(false, pathUrlParser, true)}'`);
        }),
        events.subscribe('au:router:navigation-cancel', (event) => {
          this.log.push(`${event.name} - ${event.id} - '${event.instructions.toUrl(false, pathUrlParser, true)}' - ${String(event.reason)}`);
        }),
        events.subscribe('au:router:navigation-error', (event) => {
          this.log.push(`${event.name} - ${event.id} - '${event.instructions.toUrl(false, pathUrlParser, true)}' - ${String(event.error)}`);
        }),
      ];
    }
    public clear() {
      this.log.length = 0;
    }
    public dispose(): void {
      const subscriptions = this.subscriptions;
      this.subscriptions.length = 0;
      const len = subscriptions.length;
      for (let i = 0; i < len; i++) {
        subscriptions[i].dispose();
      }
    }
  }

  it('successful navigation', async function () {
    @customElement({ name: 'c-1', template: 'c1' })
    class ChildOne { }

    @customElement({ name: 'c-2', template: 'c2' })
    class ChildTwo { }

    @route({
      routes: [
        { id:'r1', path: ['', 'c1'], component: ChildOne },
        { id:'r2', path: 'c2', component: ChildTwo },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host, container } = await start({ appRoot: Root });
    const service = container.get(IRouterEventLoggerService);
    const router = container.get(IRouter);

    // init
    assert.html.textContent(host, 'c1');
    assert.deepStrictEqual(service.log, [
      'au:router:navigation-start - 1 - \'\'',
      'au:router:navigation-end - 1 - \'\'',
    ]);

    // round#1
    service.clear();
    await router.load('c2');
    assert.html.textContent(host, 'c2');
    assert.deepStrictEqual(service.log, [
      'au:router:navigation-start - 2 - \'c2\'',
      'au:router:navigation-end - 2 - \'c2\'',
    ]);

    // round#2
    service.clear();
    await router.load('c1');
    assert.html.textContent(host, 'c1');
    assert.deepStrictEqual(service.log, [
      'au:router:navigation-start - 3 - \'c1\'',
      'au:router:navigation-end - 3 - \'c1\'',
    ]);

    await au.stop(true);
  });

  it('cancelled navigation - canLoad', async function () {
    @customElement({ name: 'c-1', template: 'c1' })
    class ChildOne { }

    @customElement({ name: 'c-2', template: 'c2' })
    class ChildTwo {
      public canLoad(params: Params) {
        return Number(params.id) % 2 === 0;
      }
    }

    @route({
      routes: [
        { path: ['', 'c1'], component: ChildOne },
        { path: 'c2/:id', component: ChildTwo },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host, container } = await start({ appRoot: Root });
    const service = container.get(IRouterEventLoggerService);
    const router = container.get(IRouter);

    // init
    assert.html.textContent(host, 'c1');

    // round#1
    service.clear();
    await router.load('c2/43');
    assert.html.textContent(host, 'c1');
    assert.deepStrictEqual(service.log, [
      'au:router:navigation-start - 2 - \'c2/43\'',
      'au:router:navigation-cancel - 2 - \'c2/43\' - guardsResult is false',
    ]);

    // round#2
    service.clear();
    await router.load('c2/42');
    assert.html.textContent(host, 'c2');
    assert.deepStrictEqual(service.log, [
      'au:router:navigation-start - 3 - \'c2/42\'',
      'au:router:navigation-end - 3 - \'c2/42\'',
    ]);

    await au.stop(true);
  });

  it('cancelled navigation - canUnload', async function () {
    @customElement({ name: 'c-1', template: 'c1' })
    class ChildOne {
      public canUnload() { return false; }
    }

    @customElement({ name: 'c-2', template: 'c2' })
    class ChildTwo { }

    @route({
      routes: [
        { path: ['', 'c1'], component: ChildOne },
        { path: 'c2', component: ChildTwo },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host, container } = await start({ appRoot: Root });
    const service = container.get(IRouterEventLoggerService);
    const router = container.get(IRouter);

    // init
    assert.html.textContent(host, 'c1');

    // round#1
    service.clear();
    await router.load('c2');
    assert.html.textContent(host, 'c1');
    assert.deepStrictEqual(service.log, [
      'au:router:navigation-start - 2 - \'c2\'',
      'au:router:navigation-cancel - 2 - \'c2\' - guardsResult is false',
    ]);

    await au.stop(true);
  });

  it('guard redirect waits for a navigation started by its cancel subscriber', async function () {
    let enterSlow!: () => void;
    const slowEntered = new Promise<void>(resolve => { enterSlow = resolve; });
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>(resolve => { releaseSlow = resolve; });

    @customElement({ name: 'archive-page', template: 'archive' })
    class Archive { }

    @customElement({ name: 'guarded-page', template: 'guarded' })
    class Guarded {
      public canLoad(): string { return 'other'; }
    }

    @customElement({ name: 'slow-page', template: 'slow' })
    class Slow {
      public async canLoad(): Promise<boolean> {
        enterSlow();
        await slowGate;
        return true;
      }
    }

    @customElement({ name: 'other-page', template: 'other' })
    class Other { }

    @route({
      routes: [
        { path: 'archive', component: Archive },
        { path: 'guarded', component: Guarded },
        { path: 'slow', component: Slow },
        { path: 'other', component: Other },
      ]
    })
    @customElement({ name: 'app-root', template: '<au-viewport default="archive"></au-viewport>' })
    class Root { }

    const { au, host, container } = await start({ appRoot: Root });
    const service = container.get(IRouterEventLoggerService);
    const router = container.get(IRouter);
    const events = container.get(IRouterEvents);
    const logged = () => service.log.map(line => line.replace(/ - guardsResult.*$/, ''));
    const beforeRelease = [
      'au:router:navigation-start - 2 - \'guarded\'',
      'au:router:navigation-cancel - 2 - \'guarded\'',
      'au:router:navigation-start - 3 - \'slow\'',
    ];

    let slowSettled = false;
    let slowLoad!: Promise<boolean>;
    let busyOnCancel: boolean | undefined;
    const subscription = events.subscribe('au:router:navigation-cancel', event => {
      if (event.id !== 2) return;
      busyOnCancel = router.isNavigating;
      slowLoad = router.load('slow');
      void slowLoad.then(
        () => { slowSettled = true; },
        () => { slowSettled = true; },
      );
    });

    try {
      service.clear();
      let redirectSettled = false;
      const redirectLoad = router.load('guarded');
      void redirectLoad.then(
        () => { redirectSettled = true; },
        () => { redirectSettled = true; },
      );

      await slowEntered;

      assert.strictEqual(busyOnCancel, false, 'the guard navigation has ended before its cancel event');
      assert.strictEqual(router.isNavigating, true, 'the slow navigation owns the busy state while its guard waits');
      assert.strictEqual(slowSettled, false, 'the slow navigation is pending');
      assert.strictEqual(redirectSettled, false, 'the guard redirect is pending behind the slow navigation');
      assert.html.textContent(host, 'archive', 'the page stays put while the slow guard waits');
      assert.deepStrictEqual(logged(), beforeRelease, 'the redirect has not started while the slow guard waits');

      releaseSlow();

      assert.strictEqual(await slowLoad, true, 'the subscriber navigation completes');
      assert.strictEqual(await redirectLoad, true, 'the original load follows its redirect');
      assert.strictEqual(router.isNavigating, false, 'the router is idle after both navigations');
      assert.html.textContent(host, 'other', 'the guard redirect runs after the subscriber navigation');
      assert.deepStrictEqual(
        logged(),
        [
          ...beforeRelease,
          'au:router:navigation-end - 3 - \'slow\'',
          'au:router:navigation-start - 4 - \'other\'',
          'au:router:navigation-end - 4 - \'other\'',
        ],
        'the subscriber navigation and redirect run serially',
      );
    } finally {
      releaseSlow();
      subscription.dispose();
      await au.stop(true);
    }
  });

  it('cancelled navigation - unknown route', async function () {
    @customElement({ name: 'c-1', template: 'c1' })
    class ChildOne { }

    @customElement({ name: 'c-2', template: 'c2' })
    class ChildTwo { }

    @route({
      routes: [
        { id:'r1', path: ['', 'c1'], component: ChildOne },
        { id:'r2', path: 'c2', component: ChildTwo },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host, container } = await start({ appRoot: Root });
    const service = container.get(IRouterEventLoggerService);
    const router = container.get(IRouter);

    // init
    assert.html.textContent(host, 'c1');

    // round#1
    service.clear();
    try {
      await router.load('c3');
      assert.fail('expected error due to unknown path');
    } catch (e) {
      /* noop */
    }
    assert.html.textContent(host, 'c1');
    assert.deepStrictEqual(service.log, [
      'au:router:navigation-start - 2 - \'c3\'',
      'au:router:navigation-cancel - 2 - \'c3\' - guardsResult is true',
      'au:router:navigation-start - 3 - \'\'',
      'au:router:navigation-end - 3 - \'\'',
    ]);

    await au.stop(true);
  });

  it('erred navigation - without recovery', async function () {
    @customElement({ name: 'c-1', template: 'c1' })
    class ChildOne { }

    @customElement({ name: 'c-2', template: 'c2' })
    class ChildTwo {
      public loading() {
        throw new Error('synthetic test error');
      }
    }

    @route({
      routes: [
        { id:'r1', path: ['', 'c1'], component: ChildOne },
        { id:'r2', path: 'c2', component: ChildTwo },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host, container } = await start({ appRoot: Root });
    const service = container.get(IRouterEventLoggerService);
    const router = container.get(IRouter);

    // init
    assert.html.textContent(host, 'c1', 'initial');

    // round#1
    service.clear();
    try {
      await router.load('c2');
      assert.fail('expected error');
    } catch (e) {
      /* noop */
    }
    assert.html.textContent(host, 'c1', 'post-erred navigation');
    assert.deepStrictEqual(service.log, [
      'au:router:navigation-start - 2 - \'c2\'',
      'au:router:navigation-error - 2 - \'c2\' - Error: synthetic test error',
      'au:router:navigation-cancel - 2 - \'c2\' - guardsResult is true',
      'au:router:navigation-start - 3 - \'\'',
      'au:router:navigation-end - 3 - \'\'',
    ]);

    await au.stop(true);
  });

  it('erred navigation - the navigation of a navigation-error subscriber comes after the restore', async function () {
    @customElement({ name: 'c-1', template: 'c1' })
    class ChildOne { }

    @customElement({ name: 'c-2', template: 'c2' })
    class ChildTwo {
      public loading() {
        throw new Error('synthetic test error');
      }
    }

    @customElement({ name: 'error-page', template: 'error' })
    class ErrorPage { }

    @route({
      routes: [
        { id:'r1', path: ['', 'c1'], component: ChildOne },
        { id:'r2', path: 'c2', component: ChildTwo },
        { id:'r3', path: 'error', component: ErrorPage },
      ]
    })
    @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, host, container } = await start({ appRoot: Root });
    const service = container.get(IRouterEventLoggerService);
    const router = container.get(IRouter);

    const toErrorPage: (boolean | Promise<boolean>)[] = [];
    container.get(IRouterEvents).subscribe('au:router:navigation-error', () => {
      toErrorPage.push(router.load('error'));
    });

    service.clear();
    await assert.rejects(async () => router.load('c2'), /synthetic test error/);
    assert.strictEqual(await toErrorPage[0], true, 'the navigation to the error page');
    assert.html.textContent(host, 'error');
    // The request of the subscriber was number 3. It ran as number 5, after the restore.
    assert.deepStrictEqual(service.log, [
      'au:router:navigation-start - 2 - \'c2\'',
      'au:router:navigation-error - 2 - \'c2\' - Error: synthetic test error',
      'au:router:navigation-cancel - 2 - \'c2\' - guardsResult is true',
      'au:router:navigation-start - 4 - \'\'',
      'au:router:navigation-end - 4 - \'\'',
      'au:router:navigation-start - 5 - \'error\'',
      'au:router:navigation-end - 5 - \'error\'',
    ]);

    await au.stop(true);
  });
});
