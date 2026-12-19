import { IRegistry, LogLevel, LoggerConfiguration, Registration, resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { AuNavId, HistoryStrategy, ILocationManager, INavigationOptions, IRouter, IRouterEvents, LegacyUrlSyntax, LocationChangeEvent, Params, RouteNode, RouterConfiguration, route } from '@aurelia/router';
import { Aurelia, customElement, IWindow } from '@aurelia/runtime-html';
import { assert, TestContext } from '@aurelia/testing';

type EntryState = Record<string, unknown> | null;

// The window of a browser, reduced to its session history and to the events that announce a visit.
//
// MockBrowserHistoryLocation leaves the event to the test, and the fixtures built on it fire one event of the test's
// choosing per visit, with the state attached to it. A browser does neither, and that difference is the subject here:
// - pushState and replaceState fire no event and keep a structured clone of the state;
// - Back, Forward and go() happen in a later task and fire popstate, followed by hashchange in a task of its own,
//   but only when the fragment differs;
// - assigning location.hash adds an entry without state and fires popstate at once and hashchange later;
// - a hashchange event has no state.
//
// The same object serves as window, window.history and window.location.
class BrowserWindow {
  public readonly name: string = '';
  public readonly document: { readonly baseURI: string };
  /** The events fired so far, for the tests that depend on which events a visit fires. */
  public readonly fired: string[] = [];
  /** Resolves when the events of every Back, Forward and hash assignment requested so far have been fired. */
  public delivered: Promise<void> = Promise.resolve();

  private readonly entries: { url: URL; state: EntryState }[];
  private index: number = 0;
  private readonly target: EventTarget;

  public constructor(
    private readonly wnd: Window & typeof globalThis,
    baseURI: string,
    href: string,
  ) {
    this.entries = [{ url: new URL(href), state: null }];
    this.document = { baseURI };
    this.target = new wnd.EventTarget();
  }

  public get history(): this { return this; }
  public get location(): this { return this; }

  public get length(): number { return this.entries.length; }
  public get state(): EntryState { return this.entries[this.index].state; }
  /** The state of every entry, the oldest first, for the tests that ask where a state ended up. */
  public get states(): EntryState[] { return this.entries.map(entry => entry.state); }
  public get href(): string { return this.entries[this.index].url.href; }
  public get pathname(): string { return this.entries[this.index].url.pathname; }
  public get search(): string { return this.entries[this.index].url.search; }
  public get hash(): string { return this.entries[this.index].url.hash; }
  public set hash(value: string) {
    const oldURL = this.href;
    const url = new URL(oldURL);
    url.hash = value;
    if (url.href === oldURL) return;
    this.entries.splice(++this.index, Infinity, { url, state: null });
    this.fire(new this.wnd.PopStateEvent('popstate', { state: null }));
    this.queue(done => {
      this.fire(new this.wnd.HashChangeEvent('hashchange', { oldURL, newURL: url.href }));
      done();
    });
  }

  public pushState(state: EntryState, _unused: string, url?: string | null): void {
    const entry = this.createEntry(state, url);
    this.entries.splice(++this.index, Infinity, entry);
  }

  public replaceState(state: EntryState, _unused: string, url?: string | null): void {
    this.entries[this.index] = this.createEntry(state, url);
  }

  public back(): void { this.go(-1); }
  public forward(): void { this.go(1); }
  public go(delta: number): void {
    this.queue(done => {
      const index = this.index + delta;
      if (delta === 0 || index < 0 || index >= this.entries.length) return done();
      const oldURL = this.entries[this.index].url;
      const { url, state } = this.entries[this.index = index];
      this.fire(new this.wnd.PopStateEvent('popstate', { state }));
      if (url.hash === oldURL.hash) return done();
      setTimeout(() => {
        this.fire(new this.wnd.HashChangeEvent('hashchange', { oldURL: oldURL.href, newURL: url.href }));
        done();
      });
    });
  }

  public addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean): void {
    this.target.addEventListener(type, listener, options);
  }

  public removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean): void {
    this.target.removeEventListener(type, listener, options);
  }

  private createEntry(state: EntryState, url?: string | null): { url: URL; state: EntryState } {
    const current = this.entries[this.index].url;
    // An omitted URL keeps the current one, fragment included. Resolving an empty string would drop the fragment.
    return { url: url == null ? current : new URL(url, current), state: structuredClone(state) };
  }

  private fire(event: Event): void {
    this.fired.push(event.type);
    this.target.dispatchEvent(event);
  }

  private queue(task: (done: () => void) => void): void {
    this.delivered = this.delivered.then(() => new Promise<void>(done => { setTimeout(() => task(done)); }));
  }
}

describe('router/history-state.spec.ts', function () {
  const base = 'https://example.test/app/';
  const applications: Aurelia[] = [];

  afterEach(async function () {
    for (const au of applications.splice(0)) await au.stop(true);
  });

  /** The state of a history entry without the navigation id that the router keeps in it. */
  function own(state: EntryState): Record<string, unknown> {
    const { [AuNavId]: navId, ...rest } = state ?? {};
    assert.strictEqual(typeof navId, 'number', 'the navigation id of the router in the entry state');
    return rest;
  }

  /** The navigation id that the router keeps in the state of a history entry. */
  function idOf(state: EntryState): number {
    own(state);
    return state[AuNavId] as number;
  }

  interface IStartOptions {
    /** The history strategy of the router; the default of the router when omitted. */
    historyStrategy?: HistoryStrategy;
    /** The path at which the application is opened; the root when omitted. */
    path?: string;
    /** Writes the history that the browser has when the application starts. */
    before?: (browser: BrowserWindow) => void;
    /** Where the guard of 'moved' redirects while the application starts; nowhere when omitted. */
    movedTo?: string;
    /** What the application registers besides the router, such as a location manager of its own. */
    registrations?: IRegistry[];
  }

  async function start(useHash: boolean, { historyStrategy, path = '', before, movedTo, registrations = [] }: IStartOptions = {}) {
    /** What every page was told about the direction of the navigation that loaded it. */
    const loads: string[] = [];
    function page(name: string) {
      @customElement({ name: `${name}-page`, template: name })
      class Page {
        public loading(_params: Params, _next: RouteNode, _current: RouteNode | null, options: INavigationOptions): void {
          loads.push(`${name} isBack=${options.isBack}`);
        }
      }
      return Page;
    }

    @customElement({ name: 'fail-page', template: 'fail' })
    class Fail {
      public canLoad(): boolean { throw new Error('items service unavailable'); }
    }

    /** Whether the guard of 'restricted' lets a request pass. */
    const access = { granted: false };
    @customElement({ name: 'restricted-page', template: 'restricted' })
    class Restricted {
      public canLoad(): boolean { return access.granted; }
    }

    /** Whether 'reports' can be loaded. A test switches it off to make a later visit to its entry fail. */
    const reports = { available: true };
    @customElement({ name: 'reports-page', template: 'reports' })
    class Reports {
      public canLoad(): boolean {
        if (!reports.available) throw new Error('reports service unavailable');
        return true;
      }
    }

    /** Where the guard of 'moved' redirects a request. A test sets it; the page loads while it is null. */
    const moved: { to: string | null } = { to: movedTo ?? null };
    @customElement({ name: 'moved-page', template: 'moved' })
    class Moved {
      public canLoad(): boolean | string { return moved.to ?? true; }
    }

    /** The hooks of 'recorded' and the attaching of its view in the order in which they ran, and the failure of a navigation. */
    const recorded: string[] = [];
    @customElement({ name: 'recorded-page', template: 'recorded' })
    class Recorded {
      public canLoad(): boolean { recorded.push('canLoad'); return true; }
      public loading(): void { recorded.push('loading'); }
      public attached(): void { recorded.push('attached'); }
      public loaded(): void { recorded.push('loaded'); }
    }

    @route({
      routes: [
        { path: ['', 'home'], component: page('home') },
        { path: 'items', component: page('items') },
        // Read with the legacy URL syntax, this path is 'items' in a viewport named 'archive'.
        { path: 'items@archive', component: page('archive') },
        { path: 'detail', component: page('detail') },
        { path: 'fail', component: Fail },
        { path: 'restricted', component: Restricted },
        { path: 'reports', component: Reports },
        { path: 'moved', component: Moved },
        { path: 'recorded', component: Recorded },
      ],
    })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class App { }

    const ctx = TestContext.create();
    const { container } = ctx;
    const browser = new BrowserWindow(ctx.wnd, base, path === '' ? base : `${base}${useHash ? '#/' : ''}${path}`);
    before?.(browser);
    container.register(
      // Some tests make a navigation fail on purpose, which the router logs as an error.
      LoggerConfiguration.create({ level: LogLevel.fatal }),
      RouterConfiguration.customize({ useUrlFragmentHash: useHash, historyStrategy }),
      // IHistory and ILocation resolve to window.history and window.location.
      Registration.instance(IWindow, browser),
      ...registrations,
    );

    const router = container.get(IRouter);
    const events = container.get(IRouterEvents);
    /** The visits that the browser announced, as the router publishes them. */
    const changes: { trigger: string; state: unknown }[] = [];
    /** The navigations that the router started, with the entry state that it restores. */
    const navigations: { trigger: string; state: unknown }[] = [];
    /** For every navigation that the router started, whether it took it for a Back. */
    const directions: boolean[] = [];
    events.subscribe('au:router:location-change', event => { changes.push({ trigger: event.trigger, state: event.state }); });
    events.subscribe('au:router:navigation-start', event => { navigations.push({ trigger: event.trigger, state: event.managedState }); });
    events.subscribe('au:router:navigation-start', () => { directions.push(router.currentTr.options.isBack); });
    events.subscribe('au:router:navigation-error', () => { recorded.push('navigation-error'); });

    const host = ctx.createElement('div');
    const au = new Aurelia(container);
    applications.push(au);
    await au.app({ host, component: App }).start();

    /**
     * Waits until the browser has fired its events and the router has finished the navigations that follow from
     * them. Nothing hands out the promise of a navigation that the router starts on its own, such as the one that
     * restores the previous page, so the router is asked whether it is still at work.
     */
    async function settled(): Promise<void> {
      await browser.delivered;
      await tasksSettled();
      while (router.isNavigating) await new Promise(resolve => setTimeout(resolve));
    }
    async function back(): Promise<void> {
      browser.history.back();
      await settled();
    }
    async function forward(): Promise<void> {
      browser.history.forward();
      await settled();
    }
    /**
     * Takes the given steps, each `back` or `forward`. Returns the direction that the router reported for each step
     * ('ignored' when it started no navigation), and the navigation id of the entry that the browser was on before
     * the first step and after each step.
     *
     * A test that walks right after a restore does not assert its first step. That step leaves the entry that the
     * restore wrote for another entry of the same page, and whether the router starts a navigation for it depends on
     * how the instructions of the restore compare with those of the address, not on the ids that the test is about.
     */
    async function walk(...route: (() => Promise<void>)[]): Promise<{ steps: string[]; ids: number[] }> {
      const steps: string[] = [];
      const ids = [idOf(browser.history.state)];
      for (const step of route) {
        const started = directions.length;
        await step();
        steps.push(directions.length === started ? 'ignored' : directions[directions.length - 1] ? 'back' : 'forward');
        ids.push(idOf(browser.history.state));
      }
      return { steps, ids };
    }
    /** Forgets what was recorded while a test prepared its history. */
    function forget(): void {
      browser.fired.length = changes.length = navigations.length = directions.length = loads.length = 0;
    }
    async function stop(): Promise<void> {
      applications.splice(applications.indexOf(au), 1);
      await au.stop(true);
    }

    return { router, events, browser, host, loads, recorded, changes, navigations, access, reports, moved, settled, back, forward, walk, forget, stop };
  }

  for (const useHash of [false, true]) {
    describe(useHash ? 'hash mode' : 'history mode', function () {
      const href = (path: string) => `${base}${useHash ? '#/' : ''}${path}`;
      /** The event that announces a visit to another address, which is also the trigger of the navigation. */
      const trigger = useHash ? 'hashchange' : 'popstate';
      /**
       * A visit that leaves the address as it is, is announced by popstate alone in both modes.
       * In history mode the router reports it with the trigger of its mode, like every other visit by the browser.
       */
      const sameAddressTrigger = trigger;
      /**
       * A test that runs in history mode only. In hash mode the router learns of a visit from hashchange, which has no
       * state, and not at all of a visit that leaves the address as it is; these tests depend on both.
       */
      const historyModeOnly = (title: string, fn: Mocha.AsyncFunc) => { if (!useHash) it(title, fn); };

      describe('stores the state option with the history entry', function () {
        for (const historyStrategy of ['push', 'replace'] as const) {
          it(`stores the state option in the history entry (${historyStrategy})`, async function () {
            const { router, browser } = await start(useHash);
            // Frozen: the router has to add its navigation id to a copy.
            const state = Object.freeze({ source: 'menu' });

            assert.strictEqual(await router.load('items', { state, historyStrategy }), true);

            assert.strictEqual(browser.location.href, href('items'));
            assert.strictEqual(browser.history.length, historyStrategy === 'push' ? 2 : 1);
            assert.deepStrictEqual(own(browser.history.state), { source: 'menu' });
            assert.deepStrictEqual(state, { source: 'menu' }, 'the object of the caller');
          });
        }

        it('rejects a state that the browser cannot clone when the entry is written, after the hooks of the target page', async function () {
          const { router, browser, host, recorded, settled } = await start(useHash);
          await router.load('items');
          // pushState clones the state, and a function cannot be cloned.
          const state = { source: () => 'menu' } as unknown as Params;

          await assert.rejects(() => router.load('recorded', { state }), /DataCloneError/);
          await settled();

          assert.deepStrictEqual(recorded, ['canLoad', 'loading', 'attached', 'loaded', 'navigation-error']);
          // With the default options the router then restores the previous page.
          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
        });

        it('stores nothing when a guard cancels the request', async function () {
          const { router, browser, host } = await start(useHash);
          await router.load('items');
          const items = browser.history.state;

          assert.strictEqual(await router.load('restricted', { state: { source: 'menu' } }), false);

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.deepStrictEqual(browser.history.state, items);
        });

        it('stores nothing of the state option with the entry of the page that a guard redirects to (unchanged)', async function () {
          const { router, browser, host, moved } = await start(useHash);
          await router.load('detail');
          // The guard of 'moved' sends the request on to 'items'. The redirect is a navigation of its own with the
          // default options: the options of the request, the state among them, do not go with it.
          moved.to = 'items';

          assert.strictEqual(await router.load('moved', { state: { source: 'menu' } }), true);

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.deepStrictEqual(own(browser.history.state), {}, 'nothing of the state option');
          // The request for 'moved' wrote no entry of its own, and the state went to no other entry either.
          assert.deepStrictEqual(browser.states.map(state => own(state)), [{}, {}, {}], 'the start entry, detail, and the entry that the redirect pushed');
        });

        historyModeOnly('keeps the state of every entry across Back and Forward', async function () {
          const { router, browser, host, back, forward } = await start(useHash);
          await router.load('items', { state: { source: 'menu' } });
          const items = browser.history.state;
          await router.load('detail', { state: { source: 'list' } });
          const detail = browser.history.state;
          assert.deepStrictEqual([own(items), own(detail)], [{ source: 'menu' }, { source: 'list' }]);

          await back();
          assert.html.textContent(host, 'items');
          assert.deepStrictEqual(browser.history.state, items);

          await forward();
          assert.html.textContent(host, 'detail');
          assert.deepStrictEqual(browser.history.state, detail);
        });

        if (useHash) {
          // The limit of hash mode: the router learns of a visit from hashchange, which has no state, and it writes
          // the entry again when it follows the event. What was stored with the entry is gone from then on.
          it('keeps the state of an entry until the first Back or Forward to it (the limit of hash mode)', async function () {
            const { router, browser, host, back, forward } = await start(useHash);
            await router.load('items', { state: { source: 'menu' } });
            assert.deepStrictEqual(own(browser.history.state), { source: 'menu' }, 'the entry state of items after load');
            await router.load('detail', { state: { source: 'list' } });
            assert.deepStrictEqual(own(browser.history.state), { source: 'list' }, 'the entry state of detail after load');

            await back();
            assert.html.textContent(host, 'items');
            assert.deepStrictEqual(own(browser.history.state), {}, 'the entry state of items after Back');

            await forward();
            assert.html.textContent(host, 'detail');
            assert.deepStrictEqual(own(browser.history.state), {}, 'the entry state of detail after Forward');
          });
        }

        historyModeOnly('gives a new entry its own navigation id when the state option carries the id of another entry', async function () {
          const { router, browser, loads, back, forward, forget } = await start(useHash);
          await router.load('items');
          const items = browser.history.state;
          // Merging with history.state is the documented way to extend the current entry. An application that
          // does the same for the state option hands the navigation id of the current entry to the next one.
          await router.load('detail', { state: { ...(items as Params), panel: 'open' } });
          const detail = browser.history.state;
          assert.deepStrictEqual(own(detail), { panel: 'open' });
          assert.notStrictEqual(detail[AuNavId], items[AuNavId], 'the navigation id of the new entry');
          forget();

          await back();
          await forward();

          assert.deepStrictEqual(loads, ['items isBack=true', 'detail isBack=false']);
        });

        historyModeOnly('gives the entry that a guard redirect pushes during a Back its own navigation id', async function () {
          const { router, host, moved, back, forward, walk } = await start(useHash);
          await router.load('moved');
          await router.load('reports');
          moved.to = 'items';

          // The guard redirects the visit to the entry of 'moved', and the router pushes an entry for 'items'.
          await back();
          assert.html.textContent(host, 'items');
          moved.to = null;

          const { steps, ids } = await walk(back, forward);

          assert.deepStrictEqual(steps, ['back', 'forward']);
          assert.strictEqual(new Set(ids).size, 2, 'every entry has its own navigation id');
        });

        it('keeps out of history with the history strategy none, also when a navigation fails', async function () {
          const { router, browser, host, navigations, settled, forget } = await start(useHash, { historyStrategy: 'none' });
          await router.load('items', { state: { source: 'menu' } });
          forget();

          await assert.rejects(() => router.load('fail'), /items service unavailable/);
          await settled();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.history.length, 1);
          assert.strictEqual(browser.history.state, null);
          assert.deepStrictEqual(navigations.map(navigation => navigation.state), [null, null], 'no navigation restores a state that was never stored');
        });
      });

      describe('keeps the state of the entry that the application starts on', function () {
        // A reload, or a return from another site, opens the application on an entry that the router wrote during an
        // earlier page load. The browser has kept the state of that entry, with the navigation id of that page load.
        const data = { draft: 'unsent', filters: 'open' };
        const earlier = { ...data, [AuNavId]: 7 };
        const reopened: IStartOptions = { path: 'items', before({ history }) { history.replaceState(earlier, ''); } };
        // The first navigation of a page load has the id 1.
        const visited = { ...data, [AuNavId]: 1 };

        it('reports the state of that entry and writes it back, under the navigation id of this page load', async function () {
          const { browser, host, navigations } = await start(useHash, reopened);

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          // The first navigation is a visit to the entry, as a Back or Forward is.
          assert.deepStrictEqual(navigations, [{ trigger: 'api', state: visited }]);
          assert.deepStrictEqual(browser.history.state, visited);
        });

        historyModeOnly('reports that state again on a later Back to the entry', async function () {
          const { router, browser, host, navigations, back, forget } = await start(useHash, reopened);
          await router.load('detail');
          forget();

          await back();

          assert.html.textContent(host, 'items');
          assert.deepStrictEqual(navigations, [{ trigger, state: visited }]);
          assert.deepStrictEqual(browser.history.state, visited);
        });

        it('gives that state back to the entry when a later navigation fails', async function () {
          const { router, browser, host, settled } = await start(useHash, reopened);

          await assert.rejects(() => router.load('fail'), /items service unavailable/);
          await settled();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.deepStrictEqual(own(browser.history.state), data);
        });

        // `LegacyUrlSyntax` reads the URL first. Its reading names a viewport that is not there, so the plain reading
        // takes over as a navigation of its own, the way the redirect of a guard does, and visits the same entry.
        it('gives the state to the plain reading that takes over from LegacyUrlSyntax', async function () {
          const { browser, host, navigations } = await start(useHash, { ...reopened, path: 'items@archive', registrations: [LegacyUrlSyntax] });

          assert.html.textContent(host, 'archive');
          assert.strictEqual(browser.location.href, href('items@archive'));
          assert.deepStrictEqual(navigations.map(navigation => own(navigation.state as EntryState)), [data, data]);
          assert.strictEqual(browser.history.length, 1);
          assert.deepStrictEqual(browser.history.state, visited);
        });

        it('reports nothing for an entry that holds only the navigation id (unchanged)', async function () {
          const { browser, host, navigations } = await start(useHash, { path: 'items', before({ history }) { history.replaceState({ [AuNavId]: 7 }, ''); } });

          assert.html.textContent(host, 'items');
          assert.deepStrictEqual(navigations, [{ trigger: 'api', state: null }]);
          assert.deepStrictEqual(browser.history.state, { [AuNavId]: 1 });
        });

        it('writes its own state over an entry that the router did not write (unchanged)', async function () {
          const { browser, host, navigations } = await start(useHash, { path: 'items', before({ history }) { history.replaceState({ scroll: 120 }, ''); } });

          assert.html.textContent(host, 'items');
          assert.deepStrictEqual(navigations, [{ trigger: 'api', state: null }]);
          assert.deepStrictEqual(browser.history.state, { [AuNavId]: 1 });
        });

        it('reports the state and writes nothing with the history strategy none', async function () {
          const { browser, host, navigations } = await start(useHash, { ...reopened, historyStrategy: 'none' });

          assert.html.textContent(host, 'items');
          assert.deepStrictEqual(navigations.map(navigation => [navigation.trigger, own(navigation.state as EntryState)]), [['api', data]]);
          assert.deepStrictEqual(browser.history.state, earlier);
        });

        // The entry gets the id of this page load. With the id of the earlier page load, which is higher than the ids of
        // the entries that are pushed now, the second Back below would be taken for a Forward.
        historyModeOnly('tells Back from Forward between that entry and the entries that are pushed after it', async function () {
          const { router, back, forward, walk } = await start(useHash, reopened);
          await router.load('detail');
          await router.load('reports');

          const { steps } = await walk(back, back, forward, forward);

          assert.deepStrictEqual(steps, ['back', 'back', 'forward', 'forward']);
        });

        it('gives the state to the entry of the page that a guard redirects the first navigation to', async function () {
          const { browser, host, navigations } = await start(useHash, { ...reopened, path: 'moved', movedTo: 'items' });

          // As on a Back or Forward that a guard redirects: the redirect pushes an entry for its target, which carries
          // the state of the visited entry under an id of its own, and the visited entry stays as it was.
          assert.html.textContent(host, 'items');
          assert.deepStrictEqual(navigations.map(navigation => own(navigation.state as EntryState)), [data, data]);
          assert.deepStrictEqual(own(browser.history.state), data);
          assert.notStrictEqual(idOf(browser.history.state), earlier[AuNavId]);
          assert.strictEqual(browser.history.length, 2);
        });
      });

      describe('gives the restored page the state that was written for it', function () {
        for (const [target, error] of [['fail', /items service unavailable/], ['missing', /AUR3401/]] as const) {
          it(`restores the entry state of the previous page under a new navigation id when navigation to '${target}' fails`, async function () {
            const { router, browser, host, settled } = await start(useHash);
            await router.load('items', { state: { source: 'accepted' } });
            const items = browser.history.state;

            await assert.rejects(() => router.load(target, { state: { source: 'failed', rejectedOnly: 'yes' } }), error);
            await settled();

            assert.html.textContent(host, 'items');
            assert.strictEqual(browser.location.href, href('items'));
            assert.deepStrictEqual(own(browser.history.state), { source: 'accepted' });
            assert.strictEqual(browser.history.length, 3, 'the start entry, items, and the entry that the restore pushes');
            assert.notStrictEqual(browser.history.state[AuNavId], items[AuNavId], 'the navigation id of the pushed entry');
          });
        }

        it('keeps the navigation id of the entry when the restore replaces it', async function () {
          const { router, browser, host, settled } = await start(useHash);
          await router.load('items', { state: { source: 'accepted' }, historyStrategy: 'replace' });
          const items = browser.history.state;

          await assert.rejects(() => router.load('fail'), /items service unavailable/);
          await settled();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.strictEqual(browser.history.length, 1);
          assert.deepStrictEqual(browser.history.state, items);
        });

        historyModeOnly('restores the state of a visited entry when a later navigation fails', async function () {
          const { router, browser, host, settled, back } = await start(useHash);
          await router.load('items');
          // The documented way to keep data with an entry: extend the state of the current one.
          browser.history.replaceState({ ...browser.history.state, filters: 'open' }, '');
          const items = browser.history.state;
          await router.load('detail');
          await back();
          assert.deepStrictEqual(browser.history.state, items, 'the entry state after Back');

          await assert.rejects(() => router.load('fail'), /items service unavailable/);
          await settled();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.deepStrictEqual(browser.history.state, items);
        });

        historyModeOnly('restores the state of an entry that a guard redirect pushed when a later navigation fails', async function () {
          const { router, browser, host, moved, settled, back } = await start(useHash);
          await router.load('moved');
          browser.history.replaceState({ ...browser.history.state, draft: 'unsent' }, '');
          await router.load('reports');
          moved.to = 'items';

          // The guard redirects the visit to the entry of 'moved'. The router pushes an entry for 'items', which carries
          // the state of the visited entry: a pushed entry whose state is not the state option of its own navigation.
          await back();
          assert.html.textContent(host, 'items');
          assert.deepStrictEqual(own(browser.history.state), { draft: 'unsent' }, 'the state of the pushed entry');

          await assert.rejects(() => router.load('fail'), /items service unavailable/);
          await settled();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.deepStrictEqual(own(browser.history.state), { draft: 'unsent' });
        });

        it('keeps the state of an entry out of the page that is restored when a Back to that entry fails', async function () {
          const { router, browser, host, reports, back } = await start(useHash);
          await router.load('reports');
          browser.history.replaceState({ ...browser.history.state, draft: 'unsent' }, '');
          await router.load('detail');
          reports.available = false;

          await back();

          assert.html.textContent(host, 'detail');
          assert.strictEqual(browser.location.href, href('detail'));
          assert.deepStrictEqual(own(browser.history.state), {}, 'nothing of the entry of reports');
        });

        it('pushes the entry of a navigation-error subscriber\'s navigation after the restore when a Back fails', async function () {
          const { router, events, browser, host, reports, back } = await start(useHash);
          await router.load('reports');
          await router.load('detail');
          reports.available = false;
          events.subscribe('au:router:navigation-error', () => { void router.load('items'); });

          await back();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));

          // The restore gave the entry that the browser went back to the page that was showing, before the entry of
          // the subscriber's navigation was pushed.
          await back();

          assert.html.textContent(host, 'detail');
          assert.strictEqual(browser.location.href, href('detail'));
        });

        historyModeOnly('restores the entry state of the previous page when a Forward to another entry fails', async function () {
          const { router, browser, host, reports, back, forward } = await start(useHash);
          await router.load('items');
          browser.history.replaceState({ ...browser.history.state, filters: 'open' }, '');
          await router.load('reports');
          browser.history.replaceState({ ...browser.history.state, draft: 'unsent' }, '');
          await back();
          reports.available = false;

          await forward();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.deepStrictEqual(own(browser.history.state), { filters: 'open' });
        });

        historyModeOnly('reports a Forward onto the entry that a restore pushed as forward', async function () {
          const { router, browser, settled, back, forward, walk } = await start(useHash);
          await router.load('items');
          await assert.rejects(() => router.load('fail'), /items service unavailable/);
          await settled();
          assert.strictEqual(browser.history.length, 3, 'the start entry, items, and the entry that the restore pushes');

          const { steps, ids } = await walk(back, back, forward, forward);

          assert.deepStrictEqual(steps.slice(1), ['back', 'forward', 'forward']);
          assert.strictEqual(new Set(ids).size, 3, 'every entry has its own navigation id');
        });

        historyModeOnly('reports a Forward onto the entry that a restore replaced as forward', async function () {
          const { router, browser, host, reports, back, forward, walk } = await start(useHash);
          await router.load('items');
          browser.history.replaceState({ ...browser.history.state, filters: 'open' }, '');
          const items = browser.history.state;
          await router.load('reports');
          const replaced = browser.history.state;
          await back();
          reports.available = false;

          // The browser is on the entry of 'reports' when the navigation fails. Back has loaded 'items' with the
          // history strategy 'replace', so the restore replaces that entry.
          await forward();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.strictEqual(browser.history.length, 3);
          assert.deepStrictEqual(browser.history.state, { ...items, [AuNavId]: replaced[AuNavId] }, 'the state of items under the id of the replaced entry');

          const { steps, ids } = await walk(back, back, forward, forward);

          assert.deepStrictEqual(steps.slice(1), ['back', 'forward', 'forward']);
          assert.strictEqual(new Set(ids).size, 3, 'every entry has its own navigation id');
        });

        historyModeOnly('reports a Forward onto an entry without router state that a restore replaced as forward', async function () {
          const { router, browser, host, reports, back, forward, walk } = await start(useHash);
          await router.load('items');
          // An entry that the router did not write, for example of a script that adds entries on its own.
          browser.history.pushState(null, '', href('reports'));
          // The first Back only takes the browser to the entry of 'items', the page that the router shows already.
          // The Back and Forward after it make the router visit that entry, which gives the page the history strategy
          // 'replace'.
          await back();
          await back();
          await forward();
          reports.available = false;

          // The browser is on the entry of 'reports' when the navigation fails, and the state of that entry gave the
          // router no id. The restore runs with the history strategy of 'items', so it replaces the entry.
          await forward();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.strictEqual(browser.history.length, 3);

          const { steps, ids } = await walk(back, back, forward, forward);

          assert.deepStrictEqual(steps.slice(1), ['back', 'forward', 'forward']);
          assert.strictEqual(new Set(ids).size, 3, 'every entry has its own navigation id');
        });

        historyModeOnly('leaves another entry of the same page as it is when a navigation fails after the browser went back to it', async function () {
          const { router, browser, host, navigations, settled, back, forward, forget } = await start(useHash);
          const home = browser.history.state;
          await router.load('items', { state: { source: 'menu' } });
          const first = browser.history.state;
          await router.load('reports');
          await router.load('items', { state: { source: 'search' }, historyStrategy: 'replace' });
          const second = browser.history.state;
          forget();
          // The router shows 'items' with this query and fragment already, so it starts no navigation for this Back.
          // From here on the browser is on the first entry of 'items', which the restore replaces.
          await back();
          assert.deepStrictEqual(navigations, [], 'no navigation for a Back to another entry of the page on screen');
          assert.deepStrictEqual(browser.history.state, first, 'the entry state after Back');

          await assert.rejects(() => router.load('fail'), /items service unavailable/);
          await settled();
          const restored = browser.history.state;
          await forward();
          const other = browser.history.state;

          assert.html.textContent(host, 'items');
          assert.deepStrictEqual(restored, first, 'the entry that the browser was on when the navigation failed');
          assert.deepStrictEqual(other, second, 'the other entry of items');
          assert.strictEqual(new Set([home, restored, other].map(idOf)).size, 3, 'every entry has its own navigation id');
        });

        historyModeOnly('gives the entry a new navigation id when a navigation fails on an entry that the application wrote', async function () {
          const { router, browser, host, settled, back } = await start(useHash);
          await router.load('items', { historyStrategy: 'replace' });
          const first = browser.history.state;
          // Entries that the router did not write, for example the steps of a wizard on the page.
          browser.history.pushState(null, '', href('items?step=1'));
          browser.history.pushState(null, '', href('items?step=2'));
          // An entry of the page on screen that has no router state stays with the application: the router starts no
          // navigation for this Back.
          await back();
          assert.strictEqual(browser.history.state, null, 'the entry of the application after Back');

          await assert.rejects(() => router.load('fail'), /items service unavailable/);
          await settled();

          // The restore replaces the entry that the browser is on, and that entry gave the router no id.
          assert.html.textContent(host, 'items');
          assert.notStrictEqual(idOf(browser.history.state), idOf(first), 'the navigation id of the replaced entry');
        });

        it('gives the entry a new navigation id when the redirect of a visit to an entry without router state fails', async function () {
          const { router, browser, host, moved, back, forward } = await start(useHash);
          // The guard of 'moved' redirects to a route that does not exist.
          moved.to = 'missing';
          await router.load('items');
          // An entry that the router did not write.
          browser.history.pushState(null, '', href('moved'));
          // The first Back only takes the browser to the entry of 'items', the page that the router shows already.
          // The Back and Forward after it make the router visit that entry, which gives the page the history strategy
          // 'replace'.
          await back();
          await back();
          const home = idOf(browser.history.state);
          await forward();
          const items = idOf(browser.history.state);

          // The guard redirects this visit and the redirect fails. The restore replaces the entry that the browser is
          // on, and that entry gave the router no id.
          await forward();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.strictEqual(new Set([home, items, idOf(browser.history.state)]).size, 3, 'every entry has its own navigation id');
        });

        historyModeOnly('keeps the id that came with the event when a location manager of another kind cannot be asked', async function () {
          // A location manager written against the documented public surface ("Provide a custom location manager"),
          // with the deployment base of this fixture. It does not extend the router's own BrowserLocationManager, so
          // the router cannot ask it for the state of the entry that the browser is on.
          class HostLocationManager implements ILocationManager {
            private eventId: number = 0;
            private readonly events: IRouterEvents = resolve(IRouterEvents);
            private readonly window: IWindow = resolve(IWindow);

            public startListening(): void { this.window.addEventListener('popstate', this); }
            public stopListening(): void { this.window.removeEventListener('popstate', this); }
            public handleEvent(event: PopStateEvent): void {
              this.events.publish(new LocationChangeEvent(++this.eventId, this.getPath(), 'popstate', event.state));
            }
            public pushState(state: {} | null, title: string, url: string): void { this.window.history.pushState(state, title, this.addBaseHref(url)); }
            public replaceState(state: {} | null, title: string, url: string): void { this.window.history.replaceState(state, title, this.addBaseHref(url)); }
            public getPath(): string {
              const { pathname, search, hash } = this.window.location;
              return this.removeBaseHref(`${pathname}${search}${hash}`);
            }
            public addBaseHref(path: string): string { return `/app/${path.replace(/^\//, '')}`; }
            public removeBaseHref(path: string): string { return path.replace(/^\/app\//, ''); }
          }
          const { router, browser, host, reports, back, forward, walk } = await start(useHash, {
            registrations: [Registration.singleton(ILocationManager, HostLocationManager)],
          });
          await router.load('reports');
          const id = idOf(browser.history.state);
          await router.load('items');
          await router.load('detail');
          // This Back makes the router visit the entry of 'items', which gives that page the history strategy 'replace'.
          await back();
          reports.available = false;

          // The browser is on the entry of 'reports' when the navigation fails, and the restore of 'items' replaces that
          // entry. The event that announced the visit carried the state of the entry, and with it the id.
          await back();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.strictEqual(browser.history.length, 4);
          assert.strictEqual(idOf(browser.history.state), id, 'the navigation id of the replaced entry');

          const { ids } = await walk(back, forward, forward, forward);
          assert.strictEqual(new Set(ids).size, 4, 'every entry has its own navigation id');
        });

        it('restores the page that is shown, with the state of its entry, when a navigation fails after a cancelled request', async function () {
          const { router, browser, host, access, settled, back } = await start(useHash);
          await router.load('items');
          browser.history.replaceState({ ...browser.history.state, filters: 'open' }, '');
          await router.load('detail');
          await back();
          // In hash mode the entry has lost its data by now (the limit of hash mode, which a test above pins).
          const items = own(browser.history.state);
          if (!useHash) assert.deepStrictEqual(items, { filters: 'open' });
          assert.strictEqual(await router.load('restricted'), false);
          access.granted = true;

          await assert.rejects(() => router.load('fail'), /items service unavailable/);
          await settled();

          // Not the page of the request that the guard cancelled, which was never shown.
          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.deepStrictEqual(own(browser.history.state), items);
        });

        it('restores the previous page when the browser cannot store the state', async function () {
          const { router, browser, host, settled } = await start(useHash);
          await router.load('items', { state: { source: 'accepted' } });
          const items = browser.history.state;
          // pushState clones the state, and a function cannot be cloned.
          const state = { source: () => 'failed' } as unknown as Params;

          await assert.rejects(() => router.load('detail', { state }), /DataCloneError/);
          await settled();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.deepStrictEqual(own(browser.history.state), { source: 'accepted' });
          assert.notStrictEqual(browser.history.state[AuNavId], items[AuNavId]);
          assert.strictEqual(browser.history.length, 3);
        });
      });

      describe('pins the detection of Back and Forward: the visited entry keeps its state', function () {
        historyModeOnly('reports the state of the visited entry when a Back or Forward navigation starts', async function () {
          const { router, browser, navigations, back, forward, forget } = await start(useHash);
          await router.load('items');
          // The documented way to keep data with an entry: extend the state of the current one.
          browser.history.replaceState({ ...browser.history.state, filters: 'open' }, '');
          const items = browser.history.state;
          await router.load('detail');
          const detail = browser.history.state;
          forget();

          await back();
          await forward();

          assert.deepStrictEqual(navigations, [{ trigger, state: items }, { trigger, state: detail }]);
        });

        historyModeOnly('keeps the data that the application added to an entry when that entry is visited again', async function () {
          const { router, browser, host, back } = await start(useHash);
          await router.load('items');
          browser.history.replaceState({ ...browser.history.state, filters: 'open' }, '');
          const items = browser.history.state;
          await router.load('detail');

          await back();

          assert.html.textContent(host, 'items');
          assert.deepStrictEqual(browser.history.state, items);
        });

        historyModeOnly('tells Back from Forward', async function () {
          const { router, loads, back, forward, forget } = await start(useHash);
          await router.load('items');
          await router.load('detail');
          forget();

          await back();
          await forward();
          await back();

          assert.deepStrictEqual(loads, ['items isBack=true', 'detail isBack=false', 'items isBack=true']);
        });
      });

      describe('pins the detection of Back and Forward: each visit is reported once', function () {
        it('reports a Back or Forward that changes the address once', async function () {
          const { router, browser, host, changes, navigations, back, forward, forget } = await start(useHash);
          await router.load('items');
          await router.load('detail');
          assert.deepStrictEqual(changes, [], 'a navigation of the application is not a visit by the browser');
          forget();

          await back();
          assert.html.textContent(host, 'items');
          await forward();
          assert.html.textContent(host, 'detail');

          assert.deepStrictEqual(browser.fired, useHash ? ['popstate', 'hashchange', 'popstate', 'hashchange'] : ['popstate', 'popstate']);
          assert.deepStrictEqual(changes.map(change => change.trigger), [trigger, trigger]);
          assert.deepStrictEqual(navigations.map(navigation => navigation.trigger), [trigger, trigger]);
        });

        for (const historyStrategy of ['push', 'replace'] as const) {
          historyModeOnly(`reports a Back between two entries that differ only in state (${historyStrategy})`, async function () {
            const { router, browser, changes, back, forget } = await start(useHash);
            await router.load('items', { historyStrategy });
            const first = browser.history.state;
            // For example a panel that adds an entry when it opens, so that Back closes it again.
            browser.history.pushState({ ...first, panel: 'open' }, '');
            forget();

            await back();

            assert.deepStrictEqual(browser.fired, ['popstate'], 'the address stays the same, so the browser fires no hashchange');
            assert.strictEqual(browser.location.href, href('items'));
            assert.deepStrictEqual(changes, [{ trigger: sameAddressTrigger, state: first }]);
          });
        }

        historyModeOnly('reports a Back between two entries that an earlier page load left behind', async function () {
          const first = { [AuNavId]: 1 };
          // With the history strategy 'none' the router writes nothing when it starts. The page is reloaded on the
          // second of two entries of 'items' that carry the state which the router gave them before the reload.
          const { browser, host, changes, back } = await start(useHash, {
            historyStrategy: 'none',
            path: 'items',
            before({ history }) {
              history.replaceState(first, '');
              history.pushState({ ...first, panel: 'open' }, '');
            },
          });
          assert.html.textContent(host, 'items');

          await back();

          assert.deepStrictEqual(browser.fired, ['popstate']);
          assert.strictEqual(browser.location.href, href('items'));
          assert.deepStrictEqual(changes, [{ trigger: sameAddressTrigger, state: first }]);
        });

        it('reports a Forward once after a Back that a guard refused', async function () {
          const { router, browser, host, access, changes, back, forward, forget } = await start(useHash);
          access.granted = true;
          await router.load('restricted');
          await router.load('items');
          access.granted = false;
          // The browser is on the entry of 'restricted' now, but the router wrote nothing: the guard kept the page.
          await back();
          assert.html.textContent(host, 'items');
          forget();

          await forward();

          assert.html.textContent(host, 'items');
          assert.deepStrictEqual(browser.fired, useHash ? ['popstate', 'hashchange'] : ['popstate']);
          assert.deepStrictEqual(changes.map(change => change.trigger), [trigger]);
        });

        it('reports no Back after the application has stopped', async function () {
          const { router, browser, changes, back, forget, stop } = await start(useHash);
          await router.load('items');
          browser.history.pushState({ ...browser.history.state, panel: 'open' }, '');
          forget();
          await stop();

          await back();

          assert.deepStrictEqual(browser.fired, ['popstate']);
          assert.deepStrictEqual(changes, []);
        });

        historyModeOnly('navigates on Back and Forward between two entries that differ only in state', async function () {
          const { router, browser, host, navigations, back, forward, forget } = await start(useHash);
          await router.load('items');
          const first = browser.history.state;
          browser.history.pushState({ ...first, panel: 'open' }, '');
          const second = browser.history.state;
          await router.load('detail');
          // This Back leaves 'detail' for the second entry of 'items'. Only then come the visits that this test is
          // about: the router skips a visit to the address that router.load itself went to last, in both modes.
          await back();
          forget();

          await back();
          await forward();

          assert.html.textContent(host, 'items');
          assert.strictEqual(browser.location.href, href('items'));
          assert.deepStrictEqual(browser.fired, ['popstate', 'popstate']);
          assert.deepStrictEqual(navigations.map(navigation => navigation.trigger), [sameAddressTrigger, sameAddressTrigger]);
          assert.deepStrictEqual(navigations.map(navigation => navigation.state), [first, second]);
          assert.deepStrictEqual(browser.history.state, second);
        });

        if (useHash) {
          it('reports an assignment to location.hash once', async function () {
            const { router, browser, host, changes, navigations, settled, forget } = await start(useHash);
            await router.load('items');
            forget();

            browser.location.hash = '#/detail';
            await settled();

            assert.html.textContent(host, 'detail');
            assert.deepStrictEqual(browser.fired, ['popstate', 'hashchange']);
            assert.deepStrictEqual(changes, [{ trigger: 'hashchange', state: null }]);
            assert.deepStrictEqual(navigations, [{ trigger: 'hashchange', state: null }]);
          });
        }
      });
    });
  }
});
