import { ILogConfig, LogLevel, Registration } from '@aurelia/kernel';
import { IRouter, IRouterEvents, route } from '@aurelia/router';
import { customElement, IHistory, IWindow } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation } from '@aurelia/testing';
import { observeUnhandledRejections, waitForUnhandledRejection } from '../util.js';
import { start } from './_shared/create-fixture.js';

describe('router/failed-restore.spec.ts', function () {
  const origin = 'https://example.test/';
  const windowRegistration = Registration.instance(IWindow, {
    document: { baseURI: origin },
    addEventListener() { /* These tests navigate through the router API. */ },
    removeEventListener() { /* No listener was added. */ },
  });

  function signal() {
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    return { promise, resolve };
  }

  function failed(path: string): string[] {
    return [`start ${path}`, `error ${path}`, `cancel ${path}`];
  }

  async function open({ redirect = false, gated = false } = {}) {
    const originalError = new Error('detail is unavailable');
    const restoreError = new Error('recovery page is unavailable');
    const entered = signal();
    const release = signal();
    let failures = 0;
    let attempts = 0;

    async function restore(): Promise<void> {
      const attempt = ++attempts;
      if (attempt === 1 && gated) {
        entered.resolve();
        await release.promise;
      }
      if (attempt <= failures) throw restoreError;
    }

    @customElement({ name: 'list-page', template: 'list' })
    class List {
      public canLoad(): boolean | string {
        return redirect && attempts < failures ? '/login' : true;
      }

      public attached(): void | Promise<void> {
        // Fail after activation has begun so exhaustion has to clean up the failed page.
        if (!redirect && failures > 0) return restore();
      }
    }

    @customElement({ name: 'login-page', template: 'login' })
    class Login {
      public loading(): Promise<void> { return restore(); }
    }

    @customElement({ name: 'detail-page', template: 'detail' })
    class Detail {
      public loading(): void { throw originalError; }
    }

    @customElement({ name: 'home-page', template: 'home' })
    class Home { }

    @route({ routes: [
      { path: 'home', component: Home },
      { path: 'list', component: List },
      { path: 'detail', component: Detail },
      { path: 'login', component: Login },
    ] })
    @customElement({ name: 'app-root', template: '<au-viewport default="home"></au-viewport>' })
    class Root { }

    const { au, container, host } = await start({ appRoot: Root, registrations: [windowRegistration] });
    container.get(ILogConfig).level = LogLevel.fatal;
    const router = container.get(IRouter);
    const bus = container.get(IRouterEvents);
    const history = container.get<MockBrowserHistoryLocation>(IHistory);
    assert.strictEqual(await router.load('list'), true);

    const events: { kind: string; id: number; path: string }[] = [];
    const errors: unknown[] = [];
    const subscriptions = (['start', 'error', 'cancel', 'end'] as const).map(kind =>
      bus.subscribe(`au:router:navigation-${kind}`, event => {
        events.push({ kind, id: event.id, path: event.instructions.toPath() });
        if ('error' in event) errors.push(event.error);
      }),
    );

    async function settle(): Promise<void> {
      // The restore is not part of the caller's promise. Yield until its work (and any queue drain) is over.
      for (let turn = 0; turn < 100; ++turn) {
        await new Promise<void>(resolve => { setTimeout(resolve); });
        if (!router.isNavigating) return;
      }
      assert.fail('the router did not become idle');
    }

    return {
      router, bus, host, history, originalError, restoreError, errors, entered, release, settle,
      failDetail: () => assert.rejects(() => router.load('detail'), (error: unknown) => error === originalError),
      get attempts() { return attempts; },
      failRestores(count: number): void {
        // Even the old unbounded router gets a successful restore after finitely many failures.
        failures = count;
        attempts = 0;
        events.length = errors.length = 0;
      },
      assertEvents(expected: string[]): void {
        let currentId = 0;
        assert.deepStrictEqual(events.map(({ kind, id, path }) => {
          if (kind === 'start') {
            assert.strictEqual(id > currentId, true, 'each started navigation has a newer id');
            currentId = id;
          } else {
            assert.strictEqual(id, currentId, `${kind} belongs to the navigation that started`);
          }
          return `${kind} ${path}`;
        }), expected);
      },
      async stop(): Promise<void> {
        failures = 0;
        release.resolve();
        try {
          await settle();
        } finally {
          for (const subscription of subscriptions) subscription.dispose();
          await au.stop(true);
        }
      },
    };
  }

  it('stops after two failed restores and gives the next request its own recovery attempts', async function () {
    const app = await open();
    try {
      for (let request = 0; request < 2; ++request) {
        app.failRestores(2);
        await app.failDetail();
        await app.settle();
        assert.strictEqual(app.attempts, 2, 'the previous page was tried twice');
        app.assertEvents([...failed('detail'), ...failed('list'), ...failed('list')]);
        assert.deepStrictEqual(app.errors, [app.originalError, app.restoreError, app.restoreError]);
        assert.html.textContent(app.host, '', 'the failed page was taken out of the viewport');
        assert.strictEqual(app.history.path, `${origin}list`, 'no failed attempt committed an address');
      }

      app.failRestores(0);
      assert.strictEqual(await app.router.load('list'), true, 'the same address can be opened explicitly');
      assert.html.textContent(app.host, 'list');
      assert.strictEqual(app.router.isNavigating, false);
    } finally {
      await app.stop();
    }
  });

  it('retries once when the first restore fails and no other navigation is waiting', async function () {
    const app = await open();
    const unhandled = observeUnhandledRejections();
    try {
      app.failRestores(1);
      await app.failDetail();
      await app.settle();
      app.assertEvents([...failed('detail'), ...failed('list'), 'start list', 'end list']);
      assert.deepStrictEqual(app.errors, [app.originalError, app.restoreError]);
      assert.html.textContent(app.host, 'list');
      assert.strictEqual(app.history.path, `${origin}list`);
      await waitForUnhandledRejection();
      assert.deepStrictEqual(unhandled.reasons, []);
    } finally {
      unhandled.dispose();
      await app.stop();
    }
  });

  it('keeps the restore limit through guard redirects without changing which request wins the redirect', async function () {
    const app = await open({ redirect: true });
    let earlier!: Promise<boolean>;
    const subscription = app.bus.subscribe('au:router:navigation-error', event => {
      if (event.error === app.originalError) earlier = app.router.load('home');
    });
    try {
      app.failRestores(2);
      await app.failDetail();
      await app.settle();
      assert.strictEqual(await earlier, false, 'the redirect still supersedes the request queued before it');
      const redirectedRestore = ['start list', 'cancel list', ...failed('login')];
      app.assertEvents([...failed('detail'), ...redirectedRestore, ...redirectedRestore]);
      assert.deepStrictEqual(app.errors, [app.originalError, app.restoreError, app.restoreError]);
      assert.strictEqual(await app.router.load('home'), true, 'a fresh exit works once recovery has ended');
      assert.html.textContent(app.host, 'home');
    } finally {
      subscription.dispose();
      await app.stop();
    }
  });

  for (const redirect of [false, true]) {
    it(`runs a queued exit instead of retrying a failed ${redirect ? 'redirect from the restore' : 'restore'}`, async function () {
      const app = await open({ redirect, gated: true });
      try {
        app.failRestores(2);
        // The first recovery hook is blocked. The caller must receive its own error without waiting for it.
        await app.failDetail();
        await app.entered.promise;
        assert.strictEqual(app.router.isNavigating, true);

        const exit = app.router.load('home');
        app.release.resolve();
        assert.strictEqual(await exit, true, 'the request made during recovery was not superseded by a retry');
        await app.settle();

        const restore = redirect ? ['start list', 'cancel list', ...failed('login')] : failed('list');
        app.assertEvents([...failed('detail'), ...restore, 'start home', 'end home']);
        assert.deepStrictEqual(app.errors, [app.originalError, app.restoreError]);
        assert.html.textContent(app.host, 'home');
        assert.strictEqual(app.history.path, `${origin}home`);
      } finally {
        await app.stop();
      }
    });
  }
});
