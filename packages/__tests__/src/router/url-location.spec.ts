import { IRegistry, LogLevel, LoggerConfiguration, Registration, resolve, Writable } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { AppTask, Aurelia, customElement, IHistory, ILocation, IWindow } from '@aurelia/runtime-html';
import {
  ICurrentRoute,
  ILocationManager,
  INavigationOptions,
  IRouter,
  IRouterEvents,
  IRouterOptions,
  IUrlParser,
  LocationChangeEvent,
  Params,
  route,
  RouteNode,
  RouterConfiguration,
  ServerLocationManager,
} from '@aurelia/router';
import { assert, TestContext } from '@aurelia/testing';

const origin = 'https://example.test';

/**
 * A browser tab, reduced to what the router talks to: `history`, `location` and the two navigation events.
 *
 * `URL` owns the boundaries between path, query and hash, as it does in a browser. The stock
 * `MockBrowserHistoryLocation` splits its strings at `?` and `#` itself, which hides the addresses under test here.
 *
 * `pushState` and `replaceState` are silent. Events come from a history traversal or from a fragment navigation
 * only: `popstate` every time, `hashchange` when the fragment differs.
 */
class BrowserTab {
  private readonly entries: { url: URL; state: unknown }[];
  private index: number = 0;
  private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  /**
   * Some hosts announce the history writes of their applications: single-spa patches `pushState` and
   * `replaceState` and dispatches a synthetic `popstate` when a write changed the address.
   */
  public announceWrites: boolean = false;

  /** `window`, as far as the router uses it. A `<base href>` shows up as `document.baseURI`. */
  public readonly window: {
    name: string;
    document: { baseURI: string };
    addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  };

  public constructor(
    private readonly wnd: Window & typeof globalThis,
    base: string,
    address: string,
  ) {
    this.entries = [{ url: new URL(address, origin), state: null }];
    this.window = {
      name: '',
      document: { baseURI: new URL(base, origin).href },
      addEventListener: (type, listener) => {
        let listeners = this.listeners.get(type);
        if (listeners === void 0) this.listeners.set(type, listeners = new Set());
        listeners.add(listener);
      },
      removeEventListener: (type, listener) => {
        this.listeners.get(type)?.delete(listener);
      },
    };
  }

  private get url(): URL { return this.entries[this.index].url; }

  // location
  public get href(): string { return this.url.href; }
  public get pathname(): string { return this.url.pathname; }
  public get search(): string { return this.url.search; }
  public get hash(): string { return this.url.hash; }
  /** What the address bar shows, without the origin. */
  public get address(): string { return this.href.slice(origin.length); }

  // history
  public get state(): unknown { return this.entries[this.index].state; }
  public get length(): number { return this.entries.length; }

  public pushState(state: unknown, _title: string, url: string): void {
    const from = this.url;
    this.entries.splice(++this.index, Infinity, { url: new URL(url, from), state });
    this.written(from);
  }

  public replaceState(state: unknown, _title: string, url: string): void {
    const from = this.url;
    this.entries[this.index] = { url: new URL(url, from), state };
    this.written(from);
  }

  private written(from: URL): void {
    if (this.announceWrites && from.href !== this.href) {
      this.dispatch(new this.wnd.PopStateEvent('popstate', { state: this.state }));
    }
  }

  public go(delta: number): void {
    const index = this.index + delta;
    if (index < 0 || index >= this.entries.length) return;
    const from = this.url;
    this.index = index;
    this.arrived(from);
  }
  public back(): void { this.go(-1); }
  public forward(): void { this.go(1); }

  /**
   * The user edits the hash in the address bar, or follows a plain `#...` link: a new entry in the same document.
   * That entry has no state, and the browser announces it with `popstate` as well as `hashchange`.
   */
  public enterHash(hash: string): void {
    const from = this.url;
    const next = new URL(from.href);
    next.hash = hash;
    this.entries.splice(++this.index, Infinity, { url: next, state: null });
    this.arrived(from);
  }

  private arrived(from: URL): void {
    this.dispatch(new this.wnd.PopStateEvent('popstate', { state: this.state }));
    if (from.hash !== this.url.hash) {
      this.dispatch(new this.wnd.HashChangeEvent('hashchange', { oldURL: from.href, newURL: this.href }));
    }
  }

  private dispatch(event: Event): void {
    for (const listener of [...this.listeners.get(event.type) ?? []]) {
      if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
    }
  }
}

interface IOpenOptions {
  /** The address in the address bar when the application starts. */
  address: string;
  /** `useUrlFragmentHash` */
  hash?: boolean;
  /** The `<base href>` of the hosting document. */
  base?: string;
  registrations?: IRegistry[];
}

describe('router/url-location.spec.ts', function () {
  const running: Aurelia[] = [];

  afterEach(async function () {
    for (const au of running.splice(0)) await au.stop(true);
  });

  /** The user opens the address in a new tab. */
  async function open({ address, hash = false, base = '/app/', registrations = [] }: IOpenOptions) {
    @customElement({ name: 'home-page', template: 'home' })
    class Home { }

    // A list whose paging, filter and open panel live in the query and fragment. Changing only those keeps the
    // component and runs no hooks, so the page reads them from the current route, as the documentation suggests.
    @customElement({ name: 'items-page', template: 'items ${current.query}' })
    class Items {
      public readonly current: ICurrentRoute = resolve(ICurrentRoute);
    }

    @customElement({ name: 'detail-page', template: 'detail ${id}|${query}|${fragment}' })
    class Detail {
      public id: string = '';
      public query: string = '';
      public fragment: string = '';
      public loading(params: Params, next: RouteNode): void {
        this.id = params.id ?? '';
        this.query = next.queryParams.toString();
        this.fragment = next.fragment ?? '';
      }
    }

    // The first segment of this route equals the deployment name in `<base href="/app/">`.
    @customElement({ name: 'app-items-page', template: 'app-items' })
    class AppItems { }

    @customElement({ name: 'reports-page', template: 'reports' })
    class Reports { }

    // A page below a parent route: two components share one address. Each shows the query that its loading hook saw.
    @customElement({ name: 'workspace-items-page', template: 'workspace-items ${query}' })
    class WorkspaceItems {
      public query: string = '';
      public loading(_params: Params, next: RouteNode): void {
        this.query = next.queryParams.toString();
      }
    }

    @route({ routes: [{ path: 'items', component: WorkspaceItems }] })
    @customElement({ name: 'workspace-page', template: 'workspace ${query} <au-viewport></au-viewport>' })
    class Workspace {
      public query: string = '';
      public loading(_params: Params, next: RouteNode): void {
        this.query = next.queryParams.toString();
      }
    }

    @route({
      routes: [
        { path: '', component: Home },
        { path: 'items', component: Items },
        { path: 'items/:id', component: Detail },
        { path: 'app/items', component: AppItems },
        { path: 'reports', component: Reports },
        { path: 'workspace', component: Workspace },
      ],
    })
    @customElement({
      name: 'app-root',
      // Pager links without text, so that the rendered text stays the page.
      template: '<a id="page-1" href="items?page=1"></a>'
        + '<a id="page-2" href="items?page=2"></a>'
        + '<au-viewport></au-viewport>',
    })
    class Root { }

    const ctx = TestContext.create();
    const { container } = ctx;
    const browser = new BrowserTab(ctx.wnd, base, address);
    container.register(
      LoggerConfiguration.create({ level: LogLevel.fatal }),
      Registration.instance(IWindow, browser.window),
      Registration.instance(IHistory, browser),
      Registration.instance(ILocation, browser),
      RouterConfiguration.customize({ useUrlFragmentHash: hash }),
      ...registrations,
    );
    const host = ctx.createElement('div');
    const au = new Aurelia(container);
    try {
      await au.app({ component: Root, host }).start();
    } catch (err) {
      // Aurelia cannot stop an application whose start rejected, so the router itself is told to stop listening.
      container.get(IRouter).stop();
      throw err;
    }
    running.push(au);

    const router = container.get(IRouter);
    const events = container.get(IRouterEvents);
    const starts: string[] = [];
    events.subscribe('au:router:navigation-start', e => { starts.push(e.trigger); });
    return {
      host,
      container,
      browser,
      router,
      events,
      current: container.get(ICurrentRoute),
      /** The trigger of every transition that started after the application opened. */
      starts,
      /** The rendered page, as the user reads it. */
      get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
    };
  }

  /** A browser event reaches the router through its task queue; wait until it has been processed. */
  async function settled(): Promise<void> {
    await tasksSettled();
  }

  describe('direct entry under <base href="/app/">', function () {
    it('opens a route whose first segment equals the deployment name', async function () {
      const app = await open({ address: '/app/app/items' });

      assert.strictEqual(app.page, 'app-items');
      assert.strictEqual(app.browser.address, '/app/app/items');
    });

    it('reopens the address that the router published for such a route', async function () {
      const first = await open({ address: '/app/' });
      await first.router.load('app/items');
      assert.strictEqual(first.page, 'app-items');
      assert.strictEqual(first.browser.address, '/app/app/items');

      const reopened = await open({ address: first.browser.address });
      assert.strictEqual(reopened.page, 'app-items');
      assert.strictEqual(reopened.browser.address, '/app/app/items');
    });

    it('keeps opening a route that does not repeat the deployment name', async function () {
      const app = await open({ address: '/app/items/7?page=1#notes' });

      assert.strictEqual(app.page, 'detail 7|page=1|notes');
      assert.strictEqual(app.browser.address, '/app/items/7?page=1#notes');
    });

    it('keeps opening an address with a doubled slash after the base', async function () {
      // `base + '/' + route` is a common way to build a link. Such an address has always opened at startup.
      const app = await open({ address: '/app//items' });

      assert.strictEqual(app.page, 'items');
      assert.strictEqual(app.browser.address, '/app/items');
    });

    for (const repeated of [true, false]) {
      const which = repeated ? 'whose first segment equals' : 'that does not repeat';

      it(`hash mode opens a route ${which} the deployment name`, async function () {
        const app = await open({ address: repeated ? '/app/#/app/items' : '/app/#/items', hash: true });

        assert.strictEqual(app.page, repeated ? 'app-items' : 'items');
        assert.strictEqual(app.browser.address, repeated ? '/app/#/app/items' : '/app/#/items');
      });

      it(`ServerLocationManager opens a route ${which} the deployment name`, async function () {
        const requestUrl = repeated ? '/app/app/items' : '/app/items';
        const app = await open({
          address: requestUrl,
          registrations: [Registration.instance(ILocationManager, new ServerLocationManager(requestUrl, '/app/'))],
        });

        assert.strictEqual(app.page, repeated ? 'app-items' : 'items');
      });
    }

    it('router.load keeps accepting a base-qualified string', async function () {
      // An authored instruction may carry the base, for example a copied href. That is why `load` removes it,
      // and why the address bar must not be read through `load`.
      const app = await open({ address: '/app/' });
      await app.router.load('/app/items');
      assert.strictEqual(app.page, 'items');
      assert.strictEqual(app.browser.address, '/app/items');

      await app.router.load('/app/app/items');
      assert.strictEqual(app.page, 'app-items');
      assert.strictEqual(app.browser.address, '/app/app/items');
    });

    it('reports an unknown route for the base name alone', async function () {
      let error: unknown;
      try {
        await open({ address: '/app/app' });
      } catch (e) {
        error = e;
      }

      assert.match(String((error as Error)?.message), /AUR3401/);
    });
  });

  describe('Back opens the page that direct entry opens', function () {
    const rows: { title: string; hash: boolean; instruction: string; options?: INavigationOptions; address: string; page: string }[] = [
      { title: 'a route whose first segment equals the deployment name', hash: false, instruction: 'app/items', address: '/app/app/items', page: 'app-items' },
      { title: 'a route with parameter, query and fragment', hash: false, instruction: 'items/7?page=1#notes', address: '/app/items/7?page=1#notes', page: 'detail 7|page=1|notes' },
      { title: 'hash mode: a route whose first segment equals the deployment name', hash: true, instruction: 'app/items', address: '/app/#/app/items', page: 'app-items' },
      { title: 'hash mode: a route with parameter, query and fragment', hash: true, instruction: 'items/7', options: { queryParams: { page: '1' }, fragment: 'notes' }, address: '/app/#/items/7?page=1#notes', page: 'detail 7|page=1|notes' },
    ];
    for (const { title, hash, instruction, options, address, page } of rows) {
      it(title, async function () {
        // The application publishes the address itself, the user moves on and comes back with Back.
        const app = await open({ address: hash ? '/app/#/' : '/app/', hash });
        await app.router.load(instruction, options);
        assert.strictEqual(app.page, page, 'published page');
        assert.strictEqual(app.browser.address, address, 'published address');
        await app.router.load('reports');
        assert.strictEqual(app.page, 'reports');

        app.browser.back();
        await settled();
        assert.strictEqual(app.page, page, 'after Back');
        assert.strictEqual(app.browser.address, address, 'address after Back');

        const reopened = await open({ address, hash });
        assert.strictEqual(reopened.page, page, 'direct entry');
        assert.strictEqual(reopened.browser.address, address, 'address after direct entry');
      });
    }
  });

  describe('hash mode addresses', function () {
    const where = {
      root: ['at the site root', '/', '/'],
      base: ['under a deployment base', '/app/', '/app/'],
      unslashed: ['under a deployment base that the address spells without trailing slash', '/app/', '/app'],
      document: ['in a document with its own file name and query', '/app/', '/app/shell.html?tenant=workspace'],
    } as const;

    for (const [[place, base, documentAddress], locationHash, page] of [
      [where.root, '#/items/7?page=1', 'detail 7|page=1|'],
      [where.base, '#/items/7?page=1#notes', 'detail 7|page=1|notes'],
      [where.base, '#/items/7?page=1', 'detail 7|page=1|'],
      [where.unslashed, '#/items/7?page=1', 'detail 7|page=1|'],
      [where.document, '#/items/7#notes', 'detail 7||notes'],
      [where.document, '#/items/7?page=1#notes', 'detail 7|page=1|notes'],
      [where.document, '#/items/7?page=1', 'detail 7|page=1|'],
    ] as const) {
      it(`opens ${locationHash} ${place}`, async function () {
        const app = await open({ address: `${documentAddress}${locationHash}`, hash: true, base });

        assert.strictEqual(app.page, page);
        // In hash mode the router publishes the base as the document part. That is unchanged.
        assert.strictEqual(app.browser.address, `${base}${locationHash}`);
      });
    }

    for (const [[place, base], locationHash, page] of [
      [where.root, '#/items/7?page=1', 'detail 7|page=1|'],
      [where.base, '#/items/7#notes', 'detail 7||notes'],
      [where.base, '#/items/7?page=1#notes', 'detail 7|page=1|notes'],
      [where.base, '#/items/7?page=1', 'detail 7|page=1|'],
    ] as const) {
      it(`follows the user to ${locationHash} ${place}`, async function () {
        const app = await open({ address: `${base}#/reports`, hash: true, base });
        assert.strictEqual(app.page, 'reports');

        app.browser.enterHash(locationHash);
        await settled();

        assert.strictEqual(app.page, page);
        assert.strictEqual(app.browser.address, `${base}${locationHash}`);
      });
    }

    for (const [title, address, page, published] of [
      ['opens the default route for a document without a hash', '/app/', 'home', '/app/#/'],
      ['opens the default route for a document named index.html without a hash', '/app/index.html', 'home', '/app/#/'],
      ['keeps reading the query of a document without a hash', '/app/?page=2', 'home', '/app/#/?page=2'],
      ['keeps reading the path of a document without a hash as the route', '/app/items/7', 'detail 7||', '/app/#/items/7'],
    ] as const) {
      it(title, async function () {
        const app = await open({ address, hash: true });

        assert.strictEqual(app.page, page);
        assert.strictEqual(app.browser.address, published);
      });
    }
  });

  describe('history entries of one page', function () {
    for (const hash of [false, true]) {
      const mode = hash ? 'hash' : 'path';
      const home = hash ? '/app/#/' : '/app/';
      const items = hash ? '/app/#/items' : '/app/items';

      it(`restores the earlier query on Back and the later one on Forward (${mode})`, async function () {
        const app = await open({ address: home, hash });
        // Paging and filtering change the query, not the page.
        await app.router.load('items', { queryParams: { page: '1' } });
        await app.router.load('items', { queryParams: { page: '2' } });
        assert.strictEqual(app.page, 'items page=2');
        assert.strictEqual(app.browser.address, `${items}?page=2`);

        app.browser.back();
        await settled();
        assert.strictEqual(app.browser.address, `${items}?page=1`);
        assert.strictEqual(app.page, 'items page=1', 'after Back');

        app.browser.forward();
        await settled();
        assert.strictEqual(app.browser.address, `${items}?page=2`);
        assert.strictEqual(app.page, 'items page=2', 'after Forward');
      });

      it(`restores the query of the pager link the user followed before (${mode})`, async function () {
        const app = await open({ address: home, hash });
        app.host.querySelector<HTMLAnchorElement>('#page-1')!.click();
        await settled();
        app.host.querySelector<HTMLAnchorElement>('#page-2')!.click();
        await settled();
        assert.strictEqual(app.page, 'items page=2');
        assert.strictEqual(app.browser.address, `${items}?page=2`);

        app.browser.back();
        await settled();
        assert.strictEqual(app.browser.address, `${items}?page=1`);
        assert.strictEqual(app.page, 'items page=1');
      });

      it(`restores the earlier fragment on Back (${mode})`, async function () {
        const app = await open({ address: home, hash });
        // The fragment selects a panel of the page.
        await app.router.load('items', { fragment: 'summary' });
        await app.router.load('items', { fragment: 'notes' });
        assert.strictEqual(app.browser.address, `${items}#notes`);
        assert.match(app.current.url, /#notes$/);

        app.browser.back();
        await settled();
        assert.strictEqual(app.browser.address, `${items}#summary`);
        assert.match(app.current.url, /#summary$/, 'the current route follows the address bar');
        assert.deepStrictEqual(app.starts, ['api', 'api', hash ? 'hashchange' : 'popstate']);
      });

      it(`processes one API navigation once (${mode})`, async function () {
        const app = await open({ address: home, hash });
        const locationChanges: string[] = [];
        app.events.subscribe('au:router:location-change', e => { locationChanges.push(e.url); });

        await app.router.load('items', { queryParams: { page: '2' } });
        await settled();

        assert.strictEqual(app.page, 'items page=2');
        assert.deepStrictEqual(app.starts, ['api']);
        assert.deepStrictEqual(locationChanges, [], 'publishing an address emits no browser event');
      });

      it(`keeps the component and its loading hook on Back to another query (${mode})`, async function () {
        const app = await open({ address: home, hash });
        await app.router.load('items/7', { queryParams: { page: '1' } });
        await app.router.load('items/7', { queryParams: { page: '2' } });
        // plan 'none': the second load runs no hook either, so Detail still shows page=1
        assert.strictEqual(app.page, 'detail 7|page=1|');

        app.browser.back();
        await settled();
        app.browser.forward();
        await settled();

        const t = hash ? 'hashchange' : 'popstate';
        assert.strictEqual(app.browser.address, `${items}/7?page=2`);
        assert.strictEqual(app.current.query.toString(), 'page=2');
        assert.strictEqual(app.page, 'detail 7|page=1|', 'loading is not called again');
        assert.deepStrictEqual(app.starts, ['api', 'api', t, t]);
      });

      it(`keeps the components of a child route and their loading hooks on Back to another query (unchanged, ${mode})`, async function () {
        const app = await open({ address: home, hash });
        // The address of a page below a parent route. Back and Forward between its queries are followed. The parent
        // and the page stay, and their loading hooks are not called again.
        await app.router.load('workspace/items', { queryParams: { page: '1' } });
        await app.router.load('workspace/items', { queryParams: { page: '2' } });
        // plan 'none': the second load does not call the loading hooks either, so both components still show page=1
        assert.strictEqual(app.page, 'workspace page=1 workspace-items page=1');

        app.browser.back();
        await settled();
        assert.strictEqual(app.browser.address, `${home}workspace/items?page=1`);
        assert.strictEqual(app.current.query.toString(), 'page=1', 'the current route after Back');

        app.browser.forward();
        await settled();

        const t = hash ? 'hashchange' : 'popstate';
        assert.strictEqual(app.browser.address, `${home}workspace/items?page=2`);
        assert.strictEqual(app.current.query.toString(), 'page=2', 'the current route after Forward');
        assert.strictEqual(app.page, 'workspace page=1 workspace-items page=1', 'loading is not called again');
        assert.deepStrictEqual(app.starts, ['api', 'api', t, t]);
      });
    }

    it('follows the user when only the query in the hash changes', async function () {
      const app = await open({ address: '/app/#/', hash: true });
      await app.router.load('items', { queryParams: { page: '2' } });
      // The user edits the hash in the address bar or follows a plain link. In hash mode that is a navigation,
      // although the new entry carries no router state.
      app.browser.enterHash('#/items?page=3');
      await settled();

      assert.strictEqual(app.page, 'items page=3');
      assert.strictEqual(app.browser.address, '/app/#/items?page=3');
      assert.deepStrictEqual(app.starts, ['api', 'hashchange']);
    });

    it('leaves a link to an element of the page to the browser', async function () {
      const app = await open({ address: '/app/items?page=2' });
      // `<a href="#notes">` in content the router does not manage: the browser scrolls and adds an entry by itself.
      app.browser.enterHash('#notes');
      await settled();

      assert.strictEqual(app.page, 'items page=2');
      assert.strictEqual(app.browser.address, '/app/items?page=2#notes');
      assert.deepStrictEqual(app.starts, [], 'no transition for a navigation inside the page');
    });

    it('leaves a history entry that the application wrote itself to the application', async function () {
      const app = await open({ address: '/app/' });
      await app.router.load('items');
      // "Using History API Directly" in the developer guide: a component of the page keeps one entry per wizard
      // step with `history.pushState` and restores the step in its own `popstate` listener.
      let step = 1;
      app.browser.window.addEventListener('popstate', (e: Event) => {
        step = ((e as PopStateEvent).state as { step?: number } | null)?.step ?? 1;
      });
      const goNext = () => { app.browser.pushState({ step: ++step }, '', `${app.browser.pathname}?step=${step}`); };
      goNext();
      goNext();

      app.browser.back();
      await settled();
      assert.strictEqual(step, 2, 'Back');
      app.browser.back();
      await settled();
      assert.strictEqual(step, 1, 'Back to the entry of the router');
      app.browser.forward();
      await settled();

      assert.strictEqual(step, 2, 'the entry still carries the state that the application stored');
      assert.strictEqual(app.browser.address, '/app/items?step=2');
      assert.deepStrictEqual(app.starts, ['api'], 'no transition for an entry of the application');
    });

    it('does not navigate again when the host announces the address the router just published', async function () {
      const app = await open({ address: '/app/' });
      // A micro-frontend shell that announces the history writes of its applications.
      app.browser.announceWrites = true;
      const locationChanges: string[] = [];
      app.events.subscribe('au:router:location-change', e => { locationChanges.push(e.url); });

      await app.router.load('items', { queryParams: { page: '2' }, fragment: 'notes' });
      await settled();

      assert.strictEqual(app.page, 'items page=2');
      assert.strictEqual(app.browser.address, '/app/items?page=2#notes');
      assert.strictEqual(locationChanges.length, 1, 'the announcement reached the router');
      assert.deepStrictEqual(app.starts, ['api']);
    });

    it('does not navigate again on Back to an entry with the address the router just published', async function () {
      const app = await open({ address: '/app/' });
      // The same link followed twice leaves two identical entries.
      await app.router.load('items', { queryParams: { page: '2' } });
      await app.router.load('items', { queryParams: { page: '2' } });
      assert.strictEqual(app.browser.length, 3);

      app.browser.back();
      await settled();

      assert.strictEqual(app.page, 'items page=2');
      assert.strictEqual(app.browser.address, '/app/items?page=2');
      assert.deepStrictEqual(app.starts, ['api', 'api']);
    });

    it('follows an entry that the application wrote with a copy of the router state', async function () {
      const app = await open({ address: '/app/' });
      await app.router.load('items');
      // The copied state carries the router's entry id, so the entry counts as the router's.
      app.browser.pushState({ ...(app.browser.state as object) }, '', '/app/items?filter=a');
      app.browser.pushState({ ...(app.browser.state as object) }, '', '/app/items?filter=b');
      app.browser.back();
      await settled();

      assert.strictEqual(app.browser.address, '/app/items?filter=a');
      assert.strictEqual(app.page, 'items filter=a');
      assert.deepStrictEqual(app.starts, ['api', 'popstate']);
    });
  });

  describe('one spelling, one page', function () {
    // `/index.html` and a trailing `/` are not part of a route. What the router accepts in the address bar it
    // must accept from `router.load` with the same result, and the address it publishes must reopen that page.
    for (const hash of [false, true]) {
      const home = hash ? '/app/#/' : '/app/';
      const published = hash ? '/app/#/items' : '/app/items';

      for (const spelling of ['items', 'items/', 'items//', 'items/index.html', 'items/index.html/']) {
        it(`${home}${spelling} opens the same page from the address bar and from router.load`, async function () {
          const direct = await open({ address: `${home}${spelling}`, hash });
          assert.strictEqual(direct.page, 'items', 'address bar');
          assert.strictEqual(direct.browser.address, published, 'address published at startup');

          const app = await open({ address: home, hash });
          await app.router.load(`/${spelling}`);
          assert.strictEqual(app.page, 'items', 'router.load');
          assert.strictEqual(app.browser.address, published, 'address published by router.load');

          const reopened = await open({ address: app.browser.address, hash });
          assert.strictEqual(reopened.page, 'items', 'published address reopened');
        });
      }
    }

    it('ServerLocationManager reads a trailing slash and index.html like the browser does', async function () {
      for (const requestUrl of ['/app/items/', '/app/items//', '/app/items/index.html', '/app/items/index.html/']) {
        const app = await open({
          address: requestUrl,
          registrations: [Registration.instance(ILocationManager, new ServerLocationManager(requestUrl, '/app/'))],
        });
        assert.strictEqual(app.page, 'items', requestUrl);
      }
    });

    it('ends the path at the fragment when the fragment contains a question mark', async function () {
      // `/items/#notes?expanded`: the path is `/items/`; everything after `#` is the fragment.
      const app = await open({ address: '/app/items/#notes?expanded' });

      assert.strictEqual(app.page, 'items');
      assert.strictEqual(app.browser.address, '/app/items#notes%3Fexpanded');
    });

    it('leaves a slash inside the fragment alone', async function () {
      const app = await open({ address: '/app/items/7#notes/?expanded' });

      assert.strictEqual(app.page, 'detail 7||notes/?expanded');
      assert.strictEqual(app.browser.address, '/app/items/7#notes%2F%3Fexpanded');
    });

    it('router.load ends the path at the fragment when the fragment contains a question mark', async function () {
      const app = await open({ address: '/app/' });
      await app.router.load('items/7/#notes?expanded');

      assert.strictEqual(app.page, 'detail 7||notes?expanded');
      assert.strictEqual(app.browser.address, '/app/items/7#notes%3Fexpanded');
    });

    it('opens the default route for index.html followed by a fragment with a question mark', async function () {
      const app = await open({ address: '/app/index.html#notes?x=1' });

      assert.strictEqual(app.page, 'home');
      assert.strictEqual(app.router.routeTree.fragment, 'notes?x=1');
    });

    it('ServerLocationManager ends the path at a fragment that contains a question mark', async function () {
      const requestUrl = '/app/items/#notes?expanded';
      const app = await open({
        address: requestUrl,
        registrations: [Registration.instance(ILocationManager, new ServerLocationManager(requestUrl, '/app/'))],
      });

      assert.strictEqual(app.page, 'items');
      assert.strictEqual(app.router.routeTree.fragment, 'notes?expanded');
      assert.strictEqual(app.router.routeTree.queryParams.toString(), '');
    });
  });

  describe('applications that replaced a part of the location pipeline', function () {
    it('keeps the startup path and the events of a custom location manager', async function () {
      // A location manager written against the documented public surface ("Provide a custom location manager");
      // `implements` fails to compile when that surface grows. Its host keeps the application under /shell and
      // getPath does not strip that: it relies on the router passing the startup path through `load`, which calls
      // removeBaseHref.
      let current = '/shell/items/7?page=1';
      const published: string[] = [];
      class HostLocationManager implements ILocationManager {
        private eventId: number = 0;
        private readonly events: IRouterEvents = resolve(IRouterEvents);

        public startListening(): void { /* the host calls `visit` */ }
        public stopListening(): void { /* nothing to release */ }
        public handleEvent(): void {
          this.events.publish(new LocationChangeEvent(++this.eventId, this.removeBaseHref(current), 'popstate', null));
        }
        /** The host reports that the user went to another address. */
        public visit(address: string): void {
          current = address;
          this.handleEvent();
        }
        public pushState(_state: {} | null, _title: string, url: string): void { published.push(current = this.addBaseHref(url)); }
        public replaceState(_state: {} | null, _title: string, url: string): void { published.push(current = this.addBaseHref(url)); }
        public getPath(): string { return current; }
        public addBaseHref(path: string): string { return `/shell/${path.replace(/^\//, '')}`; }
        public removeBaseHref(path: string): string { return path.replace(/^\/shell(?=\/|$)/, ''); }
      }

      const app = await open({ address: '/', base: '/', registrations: [Registration.singleton(ILocationManager, HostLocationManager)] });
      assert.strictEqual(app.page, 'detail 7|page=1|');
      assert.deepStrictEqual(published, ['/shell/items/7?page=1']);

      (app.container.get(ILocationManager) as HostLocationManager).visit('/shell/app/items');
      await settled();
      assert.strictEqual(app.page, 'app-items');
      assert.deepStrictEqual(published, ['/shell/items/7?page=1', '/shell/app/items']);
    });

    // The documented way to swap the URL parser ("Swap the URL parser"): wrap the built-in one.
    // The application owns the format of its addresses, here a suffix that every published address carries.
    const codec = AppTask.creating(IRouterOptions, options => {
      const mutable = options as unknown as Writable<{ _urlParser: IUrlParser }>;
      const parser = mutable._urlParser;
      mutable._urlParser = {
        parse(value) { return parser.parse(value.replace(/;codec=1$/, '')); },
        stringify(path, query, fragment, isRooted) { return `${parser.stringify(path, query, fragment, isRooted)};codec=1`; },
      };
    });

    for (const hash of [false, true]) {
      const mode = hash ? 'hash' : 'path';
      const address = (path: string) => `/app/${hash ? '#/' : ''}${path};codec=1`;

      it(`reads an address in the application's own format at startup (${mode})`, async function () {
        const app = await open({ address: address('items/7?page=1#notes'), hash, registrations: [codec] });

        assert.strictEqual(app.page, 'detail 7|page=1|notes');
        assert.strictEqual(app.browser.address, address('items/7?page=1#notes'));
      });

      it(`reads an address in the application's own format on Back (${mode})`, async function () {
        const app = await open({ address: address('items/7?page=1#notes'), hash, registrations: [codec] });
        await app.router.load('reports');
        assert.strictEqual(app.page, 'reports');
        assert.strictEqual(app.browser.address, address('reports'));

        app.browser.back();
        await settled();
        assert.strictEqual(app.page, 'detail 7|page=1|notes');
        assert.strictEqual(app.browser.address, address('items/7?page=1#notes'));
      });
    }
  });
});
