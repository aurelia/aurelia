import { type ILogEvent, type ISink, LoggerConfiguration, LogLevel, Registration } from '@aurelia/kernel';
import { IRouter, IRouterEvents, RouterConfiguration, route } from '@aurelia/router';
import { Aurelia, customElement, IHistory, ILocation } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';

describe('router/navigation-logging.spec.ts', function () {
  const failure = new Error('Orders unavailable');
  @customElement({ name: 'orders-page', template: 'orders' })
  class Orders {
    public async loading(): Promise<void> { throw failure; }
  }
  @customElement({ name: 'home-page', template: 'home' })
  class Home { }
  @route({ routes: [{ path: ['', 'home'], component: Home }, { path: 'orders', component: Orders }] })
  @customElement({ name: 'app-root', template: '<a load="orders">Orders</a><au-viewport></au-viewport>' })
  class Root { }

  async function start(logging?: ReturnType<typeof LoggerConfiguration.create>, first = false) {
    const { container, doc } = TestContext.create();
    const location = new MockBrowserHistoryLocation();
    container.register(Registration.instance(IHistory, location), Registration.instance(ILocation, location));
    if (logging && first) container.register(logging);
    container.register(RouterConfiguration);
    if (logging && !first) container.register(logging);
    const host = doc.createElement('div');
    const au = new Aurelia(container).app({ component: Root, host });
    await au.start();
    return { au, host, router: container.get(IRouter), events: container.get(IRouterEvents) };
  }

  let original: typeof console.error;
  let errors: unknown[][];
  beforeEach(function () {
    original = console.error;
    errors = [];
    console.error = (...args) => { errors.push(args); };
  });
  afterEach(function () {
    console.error = original;
  });

  it('reports the original error once when a link fails without a registered sink', async function () {
    const { au, host, events } = await start();
    try {
      const restored = new Promise<void>(resolve => {
        const sub = events.subscribe('au:router:navigation-end', () => { sub.dispose(); resolve(); });
      });
      host.querySelector('a')!.click();
      await restored;
      assert.html.textContent(host, 'Ordershome');
      assert.strictEqual(errors.length, 1);
      assert.match(String(errors[0][0]), /AUR3271/);
      assert.includes(errors[0], failure);
    } finally {
      await au.stop(true);
    }
  });

  for (const first of [true, false]) {
    const order = first ? 'before' : 'after';
    it(`respects a custom sink registered ${order} the router`, async function () {
      const log: ILogEvent[] = [];
      class Sink implements ISink {
        public handleEvent(event: ILogEvent): void {
          if (event.severity === LogLevel.error) log.push(event);
        }
      }
      const { au, router } = await start(LoggerConfiguration.create({ sinks: [Sink] }), first);
      try {
        await assert.rejects(() => router.load('orders'), (e: unknown) => e === failure);
        assert.deepStrictEqual(errors, []);
        assert.strictEqual(log.length, 1);
        assert.includes(log[0].getFormattedLogInfo(true), failure);
      } finally {
        await au.stop(true);
      }
    });

    it(`respects LogLevel.none registered ${order} the router`, async function () {
      const { au, router } = await start(LoggerConfiguration.create({ level: LogLevel.none }), first);
      try {
        await assert.rejects(() => router.load('orders'), (e: unknown) => e === failure);
        assert.deepStrictEqual(errors, []);
      } finally {
        await au.stop(true);
      }
    });
  }

  it('can navigate after an error sink throws', async function () {
    const refused = new Error('Unexpected console output');
    class StrictSink implements ISink {
      public handleEvent(event: ILogEvent): void {
        if (event.severity === LogLevel.error) throw refused;
      }
    }
    const { au, router } = await start(LoggerConfiguration.create({ sinks: [StrictSink] }));
    try {
      await assert.rejects(() => router.load('missing'), (e: unknown) => e === refused);
      assert.strictEqual(router.isNavigating, false);
      assert.strictEqual(await router.load('home'), true);
    } finally {
      await au.stop(true);
    }
  });
});
