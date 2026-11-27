import { IRegistry, LogLevel, LoggerConfiguration, Registration, resolve, Writable } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { AppTask, Aurelia, customElement, IHistory, ILocation, IWindow } from '@aurelia/runtime-html';
import {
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
  }

  public replaceState(state: unknown, _title: string, url: string): void {
    const from = this.url;
    this.entries[this.index] = { url: new URL(url, from), state };
  }

  public go(delta: number): void {
    const index = this.index + delta;
    if (index < 0 || index >= this.entries.length) return;
    const from = this.url;
    this.index = index;
    this.arrived(from);
  }
  public back(): void { this.go(-1); }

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

    @customElement({ name: 'items-page', template: 'items' })
    class Items { }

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

    @route({
      routes: [
        { path: '', component: Home },
        { path: 'items', component: Items },
        { path: 'items/:id', component: Detail },
        { path: 'app/items', component: AppItems },
        { path: 'reports', component: Reports },
      ],
    })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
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

    return {
      host,
      container,
      browser,
      router: container.get(IRouter),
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
