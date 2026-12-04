import { Class, ILogEvent, ISink, LogLevel, LoggerConfiguration, Registration, resolve } from '@aurelia/kernel';
import { ICurrentRoute, IContextRouter, IRouteContext, IRouter, IRouterEvents, NavigationEndEvent, NavigationInstruction, Params, route, RouteNode, RouterConfiguration } from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, CustomElementDefinition, customElement, IHistory, ILocation, IWindow } from '@aurelia/runtime-html';
import { assert, TestContext } from '@aurelia/testing';

/**
 * The address that the router writes is a plain path: one route for each level of nested viewports, and no viewport
 * name. For each level the router writes the route that this address leads back to, so that a reload, a bookmark or
 * a shared link shows it in the same viewport again. What a viewport `default` shows anyway needs no text. Everything
 * else that is on screen is not in the address, and a development build says so.
 */
describe('router/address-writing.spec.ts', function () {
  const origin = 'https://example.test';

  /**
   * What the router sees of a browser tab: the address bar, the history with the state of each entry, and the events
   * that tell of a visit. Every address goes through the platform's URL parser, as it does in a browser, so that a
   * second application can be opened at exactly the address that a reload, a bookmark or a shared link would hand it.
   */
  class BrowserTab {
    public readonly document: { baseURI: string } = { baseURI: `${origin}/` };
    /**
     * Some hosts announce the history writes of their applications: a micro-frontend shell patches `pushState` and
     * `replaceState`, and dispatches an event when a write changed the address. This tab dispatches what a browser
     * dispatches for a visit, so that the router hears of the write in either URL mode.
     */
    public announceWrites: boolean = false;
    private readonly entries: { url: URL; state: unknown }[];
    private index: number = 0;
    private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

    public constructor(
      address: string,
      private readonly wnd: Window & typeof globalThis,
    ) {
      this.entries = [{ url: new URL(address), state: null }];
    }

    private get url(): URL { return this.entries[this.index].url; }

    public get href(): string { return this.url.href; }
    public get pathname(): string { return this.url.pathname; }
    public get search(): string { return this.url.search; }
    public get hash(): string { return this.url.hash; }
    public get state(): unknown { return this.entries[this.index].state; }

    public pushState(state: unknown, _title: string, url: string): void {
      const from = this.url;
      this.entries.splice(++this.index, Infinity, { url: new URL(url, origin), state });
      if (this.announceWrites && from.href !== this.href) this.announce(from);
    }

    public replaceState(state: unknown, _title: string, url: string): void {
      const from = this.url;
      this.entries[this.index] = { url: new URL(url, origin), state };
      if (this.announceWrites && from.href !== this.href) this.announce(from);
    }

    /** The user goes to an address that the router did not write: a new entry, which has no state. */
    public visit(address: string): void {
      const from = this.url;
      this.entries.splice(++this.index, Infinity, { url: new URL(address), state: null });
      this.announce(from);
    }

    /** Back: the browser returns to the entry before this one, with the state that was written for that entry. */
    public back(): void { this.go(-1); }
    /** Forward: the same, to the entry after this one. */
    public forward(): void { this.go(1); }

    private go(delta: number): void {
      const from = this.url;
      this.index += delta;
      this.announce(from);
    }

    public addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
      let listeners = this.listeners.get(type);
      if (listeners === void 0) this.listeners.set(type, listeners = new Set());
      listeners.add(listener);
    }

    public removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
      this.listeners.get(type)?.delete(listener);
    }

    // A visit is announced with `popstate`, and with `hashchange` as well when the fragment differs.
    private announce(from: URL): void {
      this.dispatch(new this.wnd.PopStateEvent('popstate', { state: this.state }));
      if (from.hash !== this.url.hash) {
        this.dispatch(new this.wnd.HashChangeEvent('hashchange', { oldURL: from.href, newURL: this.url.href }));
      }
    }

    private dispatch(event: Event): void {
      for (const listener of [...this.listeners.get(event.type) ?? []]) {
        if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
      }
    }
  }

  /**
   * What a developer reads in the console about addresses: the two warnings of this spec, without the link to the
   * documentation. The router writes them in a development build only.
   */
  class AddressWarnings implements ISink {
    public readonly lines: string[] = [];
    public handleEvent(event: ILogEvent): void {
      const message = String(event.message);
      if (event.severity === LogLevel.warn && /^AUR34(?:07|11):/.test(message)) {
        this.lines.push(message.split('\n\nFor more information')[0]);
      }
    }
  }

  // AUR3407: what is on screen and not in the URL, one line for each viewport. The URL is named as the router wrote
  // it, without the deployment base: in hash mode it starts with '/#/'.
  const notCarried = (useHash: boolean, path: string, ...viewports: string[]) =>
    `AUR3407: The URL '${useHash ? '/#' : ''}${path}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:${viewports.map(viewport => `\n- ${viewport}`).join('')}`;
  const keptByRouteConfiguration = (viewport: string, at: string, component: string) =>
    `viewport '${viewport}' of '${at}', showing '${component}': configure the viewport on the route of that component (viewport: '${viewport}'). A path to that route then leads into this viewport, so the URL can carry the component.`;
  const keptByLegacySyntaxOnly = (viewport: string, at: string, component: string) =>
    `viewport '${viewport}' of '${at}', showing '${component}': a plain path cannot carry the component. Register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to write the routes of sibling viewports into the URL.`;
  /**
   * A route with the empty route path. `how` follows the advice where the route was named by a path, and `once` is
   * what the viewport still needs once its route has text, where it needs anything.
   */
  const shownByTheEmptyRoutePath = (viewport: string, at: string, component: string, how: string = '', once: string = '') =>
    `viewport '${viewport}' of '${at}', showing '${component}': its route has the empty route path, so no URL can name it, and opening the URL fills the viewport with the viewport's default instead. Give the route a route path that has text, as its first route path${how}.${once === '' ? '' : ` Once it has one: ${once}`}`;
  const byAPathThatMatchesIt = ', and navigate to the route by a path that matches it';
  const aPlainPathCannotCarryIt = 'a plain path cannot carry the component. Register LegacyUrlSyntax (an export of \'@aurelia/router\') along with RouterConfiguration to write the routes of sibling viewports into the URL.';

  // AUR3411: what a link or a generated path was asked for and cannot say: the routes that the path leaves out, and
  // the one that it opens.
  const leavesOut = (path: string, ...others: string[]) =>
    `AUR3411: The path '${path}' leaves out ${others.map(other => `'${other}'`).join(' and ')}: a path has room for one route at each level of nested viewports. A click on a link still loads every one of these routes; the href of that link, like a path from generatePath, opens only '${path}'. Register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to write the routes of sibling viewports into the URL.`;

  @customElement({ name: 'home-page', template: 'home' })
  class Home { }

  @customElement({ name: 'about-page', template: 'about' })
  class About { }

  @customElement({ name: 'reports-page', template: 'reports' })
  class Reports { }

  @customElement({ name: 'item-page', template: 'item ${id}' })
  class Item {
    public id: string = '';
    public loading(params: Params): void { this.id = params.id!; }
  }

  @customElement({ name: 'notes-panel', template: 'notes' })
  class Notes { }

  @customElement({ name: 'tools-panel', template: 'tools' })
  class Tools { }

  // A side bar that navigates in a viewport of its own.
  @route({ routes: [{ path: 'tools', component: Tools }] })
  @customElement({ name: 'side-bar', template: 'side[<au-viewport></au-viewport>]' })
  class SideBar {
    public readonly contextRouter: IContextRouter = resolve(IContextRouter);
  }

  const twoViewports = 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right"></au-viewport>]';

  const running: Aurelia[] = [];
  afterEach(async function () {
    for (const au of running.splice(0)) await au.stop(true);
  });

  interface IOpenOptions {
    useHash: boolean;
    /** The address at which the tab opens the application. Defaults to the start page. */
    address?: string;
  }

  /** Opens the application in a new tab. Nothing but the address is carried over from an earlier one. */
  async function open(root: Class<object>, { useHash, address = `${origin}/${useHash ? '#/' : ''}` }: IOpenOptions) {
    const ctx = TestContext.create();
    const { container } = ctx;
    const tab = new BrowserTab(address, ctx.wnd);
    container.register(
      LoggerConfiguration.create({ level: LogLevel.warn, sinks: [AddressWarnings] }),
      RouterConfiguration.customize({ useUrlFragmentHash: useHash }),
      Registration.instance(IWindow, tab),
      Registration.instance(IHistory, tab),
      Registration.instance(ILocation, tab),
    );
    // The current route follows the navigations that end after it was created.
    const current = container.get(ICurrentRoute);
    const host = ctx.createElement('div');
    const au = new Aurelia(container);
    running.push(au);
    await au.app({ component: root, host }).start();

    const router = container.get(IRouter);
    const events = container.get(IRouterEvents);
    const navigations: string[] = [];
    let ended: NavigationEndEvent['finalInstructions'] | null = null;
    events.subscribe('au:router:navigation-start', event => { navigations.push(event.trigger); });
    events.subscribe('au:router:navigation-end', event => { ended = event.finalInstructions; });
    return {
      host,
      tab,
      current,
      router,
      warnings: (container.getAll(ISink).find(sink => sink instanceof AddressWarnings) as AddressWarnings).lines,
      /** The trigger of every navigation that started after the application opened. */
      navigations,
      /** The instructions that the last navigation ended with, as the router hands them to the application. */
      get finalInstructions(): NavigationEndEvent['finalInstructions'] { return ended!; },
      /** The rendered page, as the user reads it. */
      get page(): string { return (host.textContent ?? '').replace(/\s+/g, ' ').trim(); },
      /** Waits until the router has heard what the browser announced, and has finished the navigation that follows from it. */
      async settled(): Promise<void> {
        await tasksSettled();
        while (router.isNavigating) await new Promise(resolve => setTimeout(resolve));
      },
    };
  }

  for (const useHash of [false, true]) {
    describe(useHash ? 'hash addresses' : 'path addresses', function () {
      /** What the address bar shows for an application path. */
      const address = (path: string) => `${origin}/${useHash ? '#/' : ''}${path}`;
      /** How `ICurrentRoute.url` and a path generated at the root spell an application path. */
      const rooted = (path: string) => `${useHash ? '/#/' : ''}${path}`;

      describe('one viewport', function () {
        it('keeps the address of the route that the default of the viewport shows', async function () {
          @route({ routes: [{ path: 'home', component: Home }, { path: 'about', component: About }] })
          @customElement({ name: 'app-root', template: '<au-viewport default="home"></au-viewport>' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'home');
          assert.strictEqual(app.tab.href, address('home'), 'address');
          assert.strictEqual(app.current.path, 'home', 'current route');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'home', 'reopened page');
          assert.strictEqual(reopened.tab.href, address('home'), 'reopened address');
        });

        it('writes no viewport name for a viewport that has a name', async function () {
          @route({ routes: [{ path: 'about', component: About }, { path: 'items/:id', component: Item }] })
          @customElement({ name: 'app-root', template: '<au-viewport name="main"></au-viewport>' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('about'), true);
          assert.strictEqual(app.page, 'about');
          assert.strictEqual(app.tab.href, address('about'), 'address');
          assert.strictEqual(app.current.path, 'about', 'current route path');
          assert.strictEqual(app.current.url, rooted('about'), 'current route url');

          assert.strictEqual(await app.router.load('items/7'), true);
          assert.strictEqual(app.page, 'item 7');
          assert.strictEqual(app.tab.href, address('items/7'), 'address of a route with a parameter');
          assert.strictEqual(app.current.path, 'items/7', 'current route path');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'item 7', 'reopened page');
          assert.strictEqual(reopened.tab.href, address('items/7'), 'reopened address');
          assert.deepStrictEqual(reopened.warnings, []);
        });

        it('writes the characters ! \' ( ) ~ of a parameter value as they are, and reads them back', async function () {
          @route({ routes: [{ id: 'item', path: 'items/:id', component: Item }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          // In a plain path these characters mean nothing but themselves, so nothing escapes them.
          const id = 'a(b)!\'~';
          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load({ component: 'item', params: { id } }), true);
          assert.strictEqual(app.page, `item ${id}`);
          assert.strictEqual(app.tab.href, address(`items/${id}`), 'address');
          assert.strictEqual(app.current.path, `items/${id}`, 'current route path');
          assert.strictEqual(await app.router.generatePath({ component: 'item', params: { id } }), rooted(`items/${id}`), 'generated path');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, `item ${id}`, 'reopened page');
          assert.strictEqual(reopened.tab.href, address(`items/${id}`), 'reopened address');
        });
      });

      describe('sibling viewports', function () {
        it('write the root address when each of them shows the route with the empty path', async function () {
          @route({ routes: [{ path: '', component: Home }, { path: 'about', component: About }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[home] right[home]');
          assert.strictEqual(app.tab.href, address(''), 'address');
          assert.strictEqual(app.current.path, '', 'current route path');
          assert.strictEqual(app.current.url, rooted(''), 'current route url');
          assert.deepStrictEqual(app.warnings, []);
        });

        it('write the route that is configured for its viewport, and reopen it there', async function () {
          @route({ routes: [{ path: '', component: Home }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('notes'), true);
          // The left viewport shows the route with the empty path. That is what its default gives it.
          assert.strictEqual(app.page, 'left[home] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.strictEqual(app.current.path, 'notes', 'current route path');
          assert.strictEqual(app.current.url, rooted('notes'), 'current route url');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[home] right[notes]', 'reopened page');
          assert.strictEqual(reopened.tab.href, address('notes'), 'reopened address');
          assert.deepStrictEqual(reopened.warnings, []);
        });

        it('write the first of two routes that only the instruction placed, and report the other one', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { component: 'notes', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          assert.strictEqual(app.current.path, 'reports', 'current route path');
          assert.strictEqual(app.current.url, rooted('reports'), 'current route url');
          // Configuring `viewport` on the notes route would not help: the address has room for one route, and the
          // reports route in the first viewport is the one it leads back to.
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/reports', keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'))]);
          // A route node tells the path of its own route. For the notes that is the path which opens them alone, and
          // no part of the address.
          const [reports, notes] = ['reports-page', 'notes-panel'].map(name => app.router.routeTree.root.children.find(node => node.component.name === name)!);
          assert.strictEqual(reports.computeAbsolutePath(), 'reports', 'RouteNode.computeAbsolutePath of the route in the address');
          assert.strictEqual(notes.computeAbsolutePath(), 'notes', 'RouteNode.computeAbsolutePath of the route that is left out');

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[reports] right[]', 'reopened page');
          assert.strictEqual(reopened.tab.href, address('reports'), 'reopened address');
          assert.deepStrictEqual(reopened.warnings, [], 'what the reopened application shows is all in its address');
        });

        it('report the second route also when it is configured for its viewport', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { component: 'notes', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          assert.strictEqual(app.current.path, 'reports', 'current route path');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/reports', keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'))]);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[reports] right[]', 'reopened page');
        });

        it('write the route in the first viewport, not the route that the instructions name first', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load([{ component: 'notes', viewport: 'right' }, { component: 'reports', viewport: 'left' }]), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          assert.strictEqual(app.current.path, 'reports', 'current route path');
          // The current route still describes both components, each with its viewport, in the order of the instructions.
          assert.deepStrictEqual(app.current.parameterInformation.map(information => information.viewport), ['right', 'left']);
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/reports', keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'))]);
        });

        it('write the route in the first viewport also when the path of each route leads back to its viewport', async function () {
          @route({ routes: [{ path: 'reports', component: Reports, viewport: 'left' }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          // Either route could be written. The instructions name the notes first; the reports are in the first viewport.
          assert.strictEqual(await app.router.load([{ component: 'notes', viewport: 'right' }, { component: 'reports', viewport: 'left' }]), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          assert.strictEqual(app.current.path, 'reports', 'current route path');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/reports', keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'))]);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[reports] right[]', 'reopened page');
        });

        it('show both routes again when a later navigation fails, although the address has one of them', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          const warning = notCarried(useHash, '/reports', keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'));
          assert.strictEqual(await app.router.load([{ component: 'notes', viewport: 'right' }, { component: 'reports', viewport: 'left' }]), true);
          assert.deepStrictEqual(app.warnings, [warning]);

          await assert.rejects(async () => app.router.load('nowhere'), /AUR3401/);
          // The router goes back to what it showed. Nothing hands out the promise of that navigation, so the router is
          // asked whether it is still at work.
          do {
            await new Promise(resolve => setTimeout(resolve));
          } while (app.router.isNavigating);

          // It goes back to its instructions, which have both routes and their viewports, and not to the address.
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          assert.strictEqual(app.current.path, 'reports', 'current route path');
          assert.deepStrictEqual(app.current.parameterInformation.map(information => information.viewport), ['right', 'left']);
          // Going back is a navigation of its own, and it writes the address once more. What that leaves out has been
          // said already, so it is not said again.
          assert.deepStrictEqual(app.warnings, [warning]);
        });

        it('keep the query of the navigation whole, also the part that came from the parameters of the route that is left out', async function () {
          @customElement({ name: 'summary-page', template: 'summary ${query}' })
          class Summary {
            public query: string = '';
            public loading(_params: Params, next: RouteNode): void { this.query = next.queryParams.toString(); }
          }

          @route({ routes: [{ path: 'summary', component: Summary }, { id: 'item', path: 'items/:id', component: Item }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          // The route of the item has no place for the tab, so the tab goes to the query. A navigation has one query,
          // which every component of it reads: the summary has seen the tab already.
          const targets: NavigationInstruction[] = [{ component: 'summary', viewport: 'left' }, { component: 'item', params: { id: '7', tab: 'notes' }, viewport: 'right' }];
          assert.strictEqual(await app.router.load(targets), true);
          assert.strictEqual(app.page, 'left[summary tab=notes] right[item 7]');
          assert.strictEqual(app.tab.href, address('summary?tab=notes'), 'address');
          assert.strictEqual(app.current.path, 'summary', 'current route path');
          assert.strictEqual(app.current.url, rooted('summary?tab=notes'), 'current route url');
          assert.strictEqual(app.current.query.toString(), 'tab=notes', 'current route query');
          const shown = notCarried(useHash, '/summary?tab=notes', keptByLegacySyntaxOnly('right', 'app-root', 'item-page'));
          assert.deepStrictEqual(app.warnings, [shown]);

          // A generated path has the same text as the address of the navigation.
          assert.strictEqual(await app.router.generatePath(targets), rooted('summary?tab=notes'), 'generated path');
          assert.deepStrictEqual(app.warnings, [shown, leavesOut('summary', 'items/7')]);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[summary tab=notes] right[]', 'reopened page');
        });

        it('report a route with the empty path in a viewport whose default shows another route', async function () {
          @route({ routes: [{ path: '', component: Home }, { path: 'about', component: About }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right" default="notes"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[home] right[notes]');

          // An address has no text for the route with the empty path. Where a viewport shows that route anyway, nothing
          // is missing. This viewport shows the notes when nothing is said about it.
          assert.strictEqual(await app.router.load(['about', { component: Home, viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[about] right[home]');
          assert.strictEqual(app.tab.href, address('about'), 'address');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/about', shownByTheEmptyRoutePath('right', 'app-root', 'home-page', '', aPlainPathCannotCarryIt))]);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[about] right[notes]', 'reopened page');
          assert.deepStrictEqual(reopened.warnings, []);
        });

        it('report nothing for the route with the empty path at the root address, whatever the default of its viewport shows', async function () {
          @route({ routes: [{ path: '', component: Home }, { path: 'reports', component: Reports }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default="reports"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class Root { }

          // The root address asks for the route with the empty path. That route takes the first viewport, and the
          // default of that viewport is not asked.
          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[home] right[home]');
          assert.strictEqual(app.tab.href, address(''), 'address');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[home] right[home]', 'reopened page');

          // An address that has the notes asks for them only. The left viewport then shows what its default names.
          assert.strictEqual(await app.router.load(['', 'notes']), true);
          assert.strictEqual(app.page, 'left[home] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address with the notes');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/notes', shownByTheEmptyRoutePath('left', 'app-root', 'home-page', byAPathThatMatchesIt))]);

          const withNotes = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(withNotes.page, 'left[reports] right[notes]', 'reopened page with the notes');
        });

        it('write a route that both of them show once, and report the second viewport', async function () {
          @route({ routes: [{ path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load([{ component: 'notes', viewport: 'left' }, { component: 'notes', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[notes] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.strictEqual(app.current.path, 'notes', 'current route path');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/notes', keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'))]);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[notes] right[]', 'reopened page');
        });

        it('write the warning once for what a navigation leaves out, and not again where another navigation leaves out the same', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }, { path: 'about', component: About }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          const warning = (path: string) => notCarried(useHash, path, keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'));

          assert.strictEqual(await app.router.load(['reports', 'notes']), true);
          assert.deepStrictEqual(app.warnings, [warning('/reports')]);

          // The notes are left out again, in the same viewport: the warning has said that already.
          assert.strictEqual(await app.router.load(['about', 'notes']), true);
          assert.strictEqual(app.page, 'left[about] right[notes]');
          assert.deepStrictEqual(app.warnings, [warning('/reports')]);

          // A single route replaces both. Nothing is left out any more.
          assert.strictEqual(await app.router.load('about'), true);
          assert.strictEqual(app.page, 'left[about] right[]');
          assert.strictEqual(app.tab.href, address('about'), 'address');
          assert.strictEqual(app.warnings.length, 1);
        });

        it('write no warning for a navigation that does not write the address', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }, { path: 'about', component: About }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('about'), true);
          // The application keeps this navigation out of the history, so no address is written that could miss the notes.
          assert.strictEqual(await app.router.load(['reports', 'notes'], { historyStrategy: 'none' }), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('about'), 'address');
          assert.deepStrictEqual(app.warnings, []);
        });

        it('leave out what the default of a viewport creates, and show it again when the address is reopened', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'tools', component: Tools }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right" default="tools"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          // The path 'tools' leads into the left viewport, so the address must not name the route.
          assert.strictEqual(app.page, 'left[] right[tools]');
          assert.strictEqual(app.tab.href, address(''), 'address at the start');

          assert.strictEqual(await app.router.load('reports'), true);
          assert.strictEqual(app.page, 'left[reports] right[tools]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          assert.strictEqual(app.current.path, 'reports', 'current route path');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[reports] right[tools]', 'reopened page');
          assert.strictEqual(reopened.tab.href, address('reports'), 'reopened address');
          assert.deepStrictEqual(reopened.warnings, []);
        });

        it('leave out a route that only the instruction placed, and say that its configuration keeps it', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load({ component: 'notes', viewport: 'right' }), true);
          assert.strictEqual(app.page, 'left[] right[notes]');
          // The path 'notes' leads into the left viewport.
          assert.strictEqual(app.tab.href, address(''), 'address');
          assert.strictEqual(app.current.path, '', 'current route path');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/', keptByRouteConfiguration('right', 'app-root', 'notes-panel'))]);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[] right[]', 'reopened page');
        });

        it('keep the route that a default created in the address when the other route was only placed by the instruction', async function () {
          @route({ routes: [{ path: 'home', component: Home }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default="home"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          const warning = notCarried(useHash, '/home', keptByRouteConfiguration('right', 'app-root', 'notes-panel'));

          assert.strictEqual(await app.router.load({ component: 'notes', viewport: 'right' }), true);
          assert.strictEqual(app.page, 'left[home] right[notes]');
          // The path 'notes' leads into the left viewport, so the address stays with the route that the default shows.
          assert.strictEqual(app.tab.href, address('home'), 'address');
          assert.strictEqual(app.current.path, 'home', 'current route path');
          assert.deepStrictEqual(app.warnings, [warning]);

          // A navigation that names home as well changes nothing: home is still what the default of its viewport shows.
          // What the address leaves out is the same, and has been said.
          assert.strictEqual(await app.router.load(['home', { component: 'notes', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[home] right[notes]');
          assert.strictEqual(app.tab.href, address('home'), 'address after a navigation that names home');
          assert.deepStrictEqual(app.warnings, [warning]);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[home] right[]', 'reopened page');
        });

        it('write that route once it is configured for the viewport', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load({ component: 'notes', viewport: 'right' }), true);
          assert.strictEqual(app.page, 'left[] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.strictEqual(app.current.path, 'notes', 'current route path');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[] right[notes]', 'reopened page');
          assert.strictEqual(reopened.tab.href, address('notes'), 'reopened address');
        });

        it('write the route that used-by sends past the first viewport, and reopen it in the second', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({
            name: 'app-root',
            template: 'left[<au-viewport name="left" used-by="reports-page"></au-viewport>] right[<au-viewport name="right" used-by="notes-panel"></au-viewport>]',
          })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('notes'), true);
          assert.strictEqual(app.page, 'left[] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.strictEqual(app.current.path, 'notes', 'current route path');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[] right[notes]', 'reopened page');
          assert.strictEqual(reopened.tab.href, address('notes'), 'reopened address');
        });
      });

      describe('what the default of a viewport shows', function () {
        it('is left out also when a navigation names it', async function () {
          @route({ routes: [{ path: 'home', component: Home }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default="home"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          // The default of the left viewport shows home anyway, so the address is free for the notes.
          assert.strictEqual(await app.router.load(['home', { component: 'notes', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[home] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.strictEqual(app.current.path, 'notes', 'current route path');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[home] right[notes]', 'reopened page');
          assert.strictEqual(reopened.tab.href, address('notes'), 'reopened address');
          assert.deepStrictEqual(reopened.warnings, []);
        });

        it('is left out when a navigation names the path of the default, with the parameter value that the default has', async function () {
          @route({ routes: [{ id: 'item', path: 'items/:id', component: Item }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default="items/7"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[item 7] right[]');
          assert.strictEqual(app.tab.href, address('items/7'), 'address at the start');

          assert.strictEqual(await app.router.load(['items/7', 'notes']), true);
          assert.strictEqual(app.page, 'left[item 7] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[item 7] right[notes]', 'reopened page');

          // Another item is not what the default shows, so the address has to carry it.
          assert.strictEqual(await app.router.load(['items/8', 'notes']), true);
          assert.strictEqual(app.page, 'left[item 8] right[notes]');
          assert.strictEqual(app.tab.href, address('items/8'), 'address of another item');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/items/8', keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'))]);
        });

        // An id and a class name a route, and none of its parameter values.
        for (const [named, attribute] of [['names the route by its id', 'default="tasks"'], ['is bound to the class of the component', 'default.bind="list"']] as const) {
          it(`is left out when the default ${named}, unless the route has a parameter value that the default does not give`, async function () {
            @customElement({ name: 'task-list', template: 'tasks ${filter}' })
            class TaskList {
              public filter: string = '';
              public loading(params: Params): void { this.filter = params.filter ?? 'all'; }
            }

            @route({ routes: [{ id: 'tasks', path: 'task-list/:filter?', component: TaskList }, { path: 'notes', component: Notes, viewport: 'right' }] })
            @customElement({ name: 'app-root', template: `left[<au-viewport name="left" ${attribute}></au-viewport>] right[<au-viewport name="right"></au-viewport>]` })
            class Root {
              public readonly list: typeof TaskList = TaskList;
            }

            const app = await open(Root, { useHash });
            assert.strictEqual(app.page, 'left[tasks all] right[]');
            assert.strictEqual(app.tab.href, address('task-list'), 'address at the start');

            assert.strictEqual(await app.router.load(['task-list', 'notes']), true);
            assert.strictEqual(app.page, 'left[tasks all] right[notes]');
            assert.strictEqual(app.tab.href, address('notes'), 'address');
            assert.deepStrictEqual(app.warnings, []);

            const reopened = await open(Root, { useHash, address: app.tab.href });
            assert.strictEqual(reopened.page, 'left[tasks all] right[notes]', 'reopened page');

            // With a filter the list is no longer what the default shows. The address has to carry it, and has no room
            // for the notes then.
            assert.strictEqual(await app.router.load(['task-list/open', 'notes']), true);
            assert.strictEqual(app.page, 'left[tasks open] right[notes]');
            assert.strictEqual(app.tab.href, address('task-list/open'), 'address of the list with a filter');
            assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/task-list/open', keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'))]);
          });
        }

        it('is left out when the default is bound to the class of the component', async function () {
          @route({ routes: [{ path: 'home', component: Home }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default.bind="home"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class Root {
            public readonly home: typeof Home = Home;
          }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[home] right[]');
          assert.strictEqual(app.tab.href, address('home'), 'address at the start');

          // The class tells what the default shows, whether the router made the route from the default, as here, or a
          // navigation names it, as below.
          assert.strictEqual(await app.router.load('notes'), true);
          assert.strictEqual(app.page, 'left[home] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.strictEqual(app.current.path, 'notes', 'current route path');
          assert.deepStrictEqual(app.warnings, []);

          // The same when the navigation names home.
          assert.strictEqual(await app.router.load([Home, 'notes']), true);
          assert.strictEqual(app.page, 'left[home] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address after a navigation that names home');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[home] right[notes]', 'reopened page');
          assert.deepStrictEqual(reopened.warnings, []);
        });

        it('is left out when the default is bound to the component in another form, such as its definition', async function () {
          @route({ routes: [{ path: 'home', component: Home }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default.bind="home"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class Root {
            public readonly home: CustomElementDefinition = CustomElement.getDefinition(Home);
          }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[home] right[]');
          assert.strictEqual(app.tab.href, address('home'), 'address at the start');

          assert.strictEqual(await app.router.load('notes'), true);
          assert.strictEqual(app.page, 'left[home] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[home] right[notes]', 'reopened page');
          assert.deepStrictEqual(reopened.warnings, []);
        });

        it('is reported once something below it was navigated to, when the address has another route', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'side', component: SideBar }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right" default="side"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('reports'), true);
          assert.strictEqual(app.page, 'left[reports] right[side[]]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          assert.deepStrictEqual(app.warnings, []);

          // The side bar opens its tools. Its default shows the side bar again when the address is opened, but not the tools.
          const sideBar = CustomElement.for<SideBar>(app.host.querySelector('side-bar')!).viewModel;
          assert.strictEqual(await sideBar.contextRouter.load('tools'), true);
          assert.strictEqual(app.page, 'left[reports] right[side[tools]]');
          assert.strictEqual(app.tab.href, address('reports'), 'address with the tools open');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/reports', keptByLegacySyntaxOnly('right', 'app-root', 'side-bar'))]);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[reports] right[side[]]', 'reopened page');
        });

        it('is written like a route that was navigated to once something below it was navigated to', async function () {
          @route({ routes: [{ path: 'side', component: SideBar }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default="side"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('notes'), true);
          assert.strictEqual(app.page, 'left[side[]] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.deepStrictEqual(app.warnings, []);

          // The tools can only be in the address behind the side bar. The side bar is in the first viewport, so it takes
          // the place of the notes.
          const sideBar = CustomElement.for<SideBar>(app.host.querySelector('side-bar')!).viewModel;
          assert.strictEqual(await sideBar.contextRouter.load('tools'), true);
          assert.strictEqual(app.page, 'left[side[tools]] right[notes]');
          assert.strictEqual(app.tab.href, address('side/tools'), 'address with the tools open');
          assert.strictEqual(app.current.path, 'side/tools', 'current route path');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/side/tools', keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'))]);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[side[tools]] right[]', 'reopened page');
        });

        it('is left out together with what the defaults of its own viewports show', async function () {
          @route({ routes: [{ path: 'tools', component: Tools }] })
          @customElement({ name: 'tool-bar', template: 'bar[<au-viewport default="tools"></au-viewport>]' })
          class ToolBar { }

          @route({ routes: [{ path: 'bar', component: ToolBar }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default="bar"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[bar[tools]] right[]');
          assert.strictEqual(app.tab.href, address('bar/tools'), 'address at the start');

          assert.strictEqual(await app.router.load('notes'), true);
          assert.strictEqual(app.page, 'left[bar[tools]] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[bar[tools]] right[notes]', 'reopened page');
          assert.deepStrictEqual(reopened.warnings, []);
        });

        it('is left out together with the rest of a default that names a child route as well', async function () {
          @route({ routes: [{ path: 'side', component: SideBar }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default="side/tools"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[side[tools]] right[]');
          assert.strictEqual(app.tab.href, address('side/tools'), 'address at the start');

          assert.strictEqual(await app.router.load('notes'), true);
          assert.strictEqual(app.page, 'left[side[tools]] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[side[tools]] right[notes]', 'reopened page');
          assert.deepStrictEqual(reopened.warnings, []);
        });
      });

      describe('nested viewports', function () {
        @customElement({ name: 'item-list', template: 'list' })
        class ItemList { }

        // A workspace with a list and the item that is selected in it. It sits in a viewport that has a name.
        @route({
          routes: [
            { path: '', component: ItemList },
            { id: 'item', path: 'items/:id', component: Item, viewport: 'detail' },
            { path: 'notes', component: Notes },
          ],
        })
        @customElement({ name: 'work-space', template: 'workspace list[<au-viewport name="list"></au-viewport>] detail[<au-viewport name="detail"></au-viewport>]' })
        class Workspace {
          public readonly context: IRouteContext = resolve(IRouteContext);
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
        }

        @route({ routes: [{ path: 'workspace', component: Workspace }] })
        @customElement({ name: 'app-root', template: '<au-viewport name="main"></au-viewport>' })
        class Root { }

        it('write one route for each level, by the same rule', async function () {
          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('workspace/items/7'), true);
          assert.strictEqual(app.page, 'workspace list[list] detail[item 7]');
          assert.strictEqual(app.tab.href, address('workspace/items/7'), 'address');
          assert.strictEqual(app.current.path, 'workspace/items/7', 'current route path');
          assert.strictEqual(app.current.url, rooted('workspace/items/7'), 'current route url');
          assert.deepStrictEqual(app.warnings, []);

          const reopened = await open(Root, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'workspace list[list] detail[item 7]', 'reopened page');
          assert.strictEqual(reopened.tab.href, address('workspace/items/7'), 'reopened address');
          assert.deepStrictEqual(reopened.warnings, []);
        });

        it('report what a level below the root leaves out', async function () {
          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load({ component: 'workspace', children: [{ component: 'notes', viewport: 'detail' }] }), true);
          assert.strictEqual(app.page, 'workspace list[list] detail[notes]');
          assert.strictEqual(app.tab.href, address('workspace'), 'address');
          assert.strictEqual(app.current.path, 'workspace', 'current route path');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/workspace', keptByRouteConfiguration('detail', 'app-root/work-space', 'notes-panel'))]);
        });

        it('report a route that is left out once, and not what it shows in viewports of its own', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'workspace', component: Workspace }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class SplitRoot { }

          const app = await open(SplitRoot, { useHash });
          assert.strictEqual(await app.router.load([
            { component: 'reports', viewport: 'left' },
            { component: 'workspace', viewport: 'right', children: [{ component: 'notes', viewport: 'detail' }] },
          ]), true);
          assert.strictEqual(app.page, 'left[reports] right[workspace list[list] detail[notes]]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          // The notes are gone with the workspace. Nothing that is said about their viewport alone would keep them.
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/reports', keptByLegacySyntaxOnly('right', 'app-root', 'work-space'))]);
        });

        it('report a route with the empty path below a route, where the default of the viewport shows another route', async function () {
          @customElement({ name: 'blank-panel', template: 'blank' })
          class Blank { }

          @route({ routes: [{ path: '', component: Blank }, { path: 'tools', component: Tools }] })
          @customElement({ name: 'tool-box', template: 'box[<au-viewport default="tools"></au-viewport>]' })
          class ToolBox { }

          @route({ routes: [{ path: 'box', component: ToolBox }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: 'left[<au-viewport name="left" default="box"></au-viewport>] right[<au-viewport name="right"></au-viewport>]' })
          class BoxRoot { }

          const app = await open(BoxRoot, { useHash });
          assert.strictEqual(app.page, 'left[box[tools]] right[]');
          assert.strictEqual(app.tab.href, address('box/tools'), 'address at the start');

          // The address of the box says nothing about what is in the box, so opening it shows the tools again.
          const emptyBox: NavigationInstruction = { component: 'box', children: [{ component: Blank }] };
          const blank = shownByTheEmptyRoutePath('default', 'app-root/tool-box', 'blank-panel');
          assert.strictEqual(await app.router.load(emptyBox), true);
          assert.strictEqual(app.page, 'left[box[blank]] right[]');
          assert.strictEqual(app.tab.href, address('box'), 'address');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/box', blank)]);

          // The path of the box could not keep the blank panel either. So the box is still what the default of its
          // viewport shows, and leaves the address to the notes. What is left out is the same, and has been said.
          assert.strictEqual(await app.router.load([emptyBox, 'notes']), true);
          assert.strictEqual(app.page, 'left[box[blank]] right[notes]');
          assert.strictEqual(app.tab.href, address('notes'), 'address with the notes');
          assert.deepStrictEqual(app.warnings, [notCarried(useHash, '/box', blank)]);

          const reopened = await open(BoxRoot, { useHash, address: app.tab.href });
          assert.strictEqual(reopened.page, 'left[box[tools]] right[notes]', 'reopened page');
        });

        it('generate paths without viewport names, also for the part of the parent', async function () {
          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('workspace/items/7'), true);
          const workspace = CustomElement.for<Workspace>(app.host.querySelector('work-space')!).viewModel;
          const item: NavigationInstruction = { component: 'item', params: { id: '8' }, viewport: 'detail' };

          assert.strictEqual(await app.router.generatePath({ component: 'workspace', viewport: 'main', children: [item] }), rooted('workspace/items/8'), 'IRouter.generatePath');
          assert.strictEqual(await workspace.contextRouter.generatePath(item), 'items/8', 'IContextRouter.generatePath');
          assert.strictEqual(await workspace.context.generateRelativePath(item), 'items/8', 'IRouteContext.generateRelativePath');
          assert.strictEqual(await workspace.context.generateRootedPath(item), rooted('workspace/items/8'), 'IRouteContext.generateRootedPath');

          const shown = workspace.context.node.children.find(node => node.component.name === 'item-page')!;
          assert.strictEqual(shown.computeAbsolutePath(), 'workspace/items/7', 'RouteNode.computeAbsolutePath');
          assert.deepStrictEqual(app.warnings, []);
        });
      });

      describe('links and generated paths', function () {
        it('a link to two routes shows the address of the first, and the router says so', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: `<a load.bind="targets"></a>${twoViewports}` })
          class Root {
            public readonly targets: NavigationInstruction[] = ['reports', 'notes'];
          }

          const app = await open(Root, { useHash });
          const link = app.host.querySelector('a')!;
          assert.strictEqual(link.href, address('reports'), 'href');
          const asked = leavesOut('reports', 'notes');
          assert.deepStrictEqual(app.warnings, [asked]);

          // The click still loads both.
          link.click();
          await app.settled();
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          assert.deepStrictEqual(app.warnings, [asked, notCarried(useHash, '/reports', keptByLegacySyntaxOnly('right', 'app-root', 'notes-panel'))]);
        });

        it('the warning for a path that leaves routes out names them and the one route that the path opens, once for a text', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }, { path: 'about', component: About }] })
          @customElement({ name: 'app-root', template: `<a load.bind="targets"></a><a load.bind="targets"></a>${twoViewports}` })
          class Root {
            public readonly targets: NavigationInstruction[] = ['reports', 'notes'];
          }
          // What the warning says of a path, and of what the path leaves out.
          const leavesRoutesOut = (path: string, others: string) =>
            `AUR3411: The path '${path}' leaves out ${others}: a path has room for one route at each level of nested viewports. A click on a link still loads every one of these routes; the href of that link, like a path from generatePath, opens only '${path}'. Register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to write the routes of sibling viewports into the URL.`;

          const app = await open(Root, { useHash });
          const [link, second] = Array.from(app.host.querySelectorAll('a'));
          assert.strictEqual(link.href, address('reports'), 'href');
          assert.strictEqual(second.href, address('reports'), 'href of the second link');
          // Two links have the same instructions, and the warning is written once.
          assert.deepStrictEqual(app.warnings, [leavesRoutesOut('reports', '\'notes\'')]);

          // Nor is it written again for a path that is generated from such instructions, however often.
          for (let i = 0; i < 3; ++i) assert.strictEqual(await app.router.generatePath(['reports', 'notes']), rooted('reports'));
          assert.deepStrictEqual(app.warnings, [leavesRoutesOut('reports', '\'notes\'')]);

          // Other instructions are another text.
          assert.strictEqual(await app.router.generatePath(['about', 'reports', 'notes']), rooted('about'));
          assert.deepStrictEqual(app.warnings, [leavesRoutesOut('reports', '\'notes\''), leavesRoutesOut('about', '\'reports\' and \'notes\'')]);

          // A click on the link loads both routes, and its href opens the one.
          link.click();
          await app.settled();
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          const opened = await open(Root, { useHash, address: link.href });
          assert.strictEqual(opened.page, 'left[reports] right[]', 'the page that the href opens');
        });

        it('a link to an instruction that a navigation ended with has the path of that instruction, also when the address left it out', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { id: 'item', path: 'items/:id', component: Item }] })
          @customElement({ name: 'app-root', template: `<a load.bind="target"></a>${twoViewports}` })
          class Root {
            public target: NavigationInstruction | null = null;
          }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { component: 'item', params: { id: '7' }, viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[reports] right[item 7]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          const shown = notCarried(useHash, '/reports', keptByLegacySyntaxOnly('right', 'app-root', 'item-page'));
          assert.deepStrictEqual(app.warnings, [shown]);

          // The application keeps the instruction of the item, for a link that returns to it.
          const [, item] = app.finalInstructions.children;
          CustomElement.for<Root>(app.host).viewModel.target = item;
          await tasksSettled();

          // That the address of the navigation had no room for the item says nothing about a link to the item alone.
          assert.strictEqual(app.host.querySelector('a')!.href, address('items/7'), 'href');
          assert.strictEqual(await app.router.generatePath(item), rooted('items/7'), 'generated path');
          assert.deepStrictEqual(app.warnings, [shown]);
        });

        it('a link to such an instruction writes the routes below it as the instruction has them, like a generated path', async function () {
          @route({ routes: [{ path: 'notes', component: Notes }, { path: 'tools', component: Tools }] })
          @customElement({ name: 'two-panes', template: 'panes one[<au-viewport name="one"></au-viewport>] two[<au-viewport name="two"></au-viewport>]' })
          class TwoPanes { }

          @route({ routes: [{ path: 'panes', component: TwoPanes }] })
          @customElement({ name: 'app-root', template: '<a load.bind="target"></a><au-viewport></au-viewport>' })
          class Root {
            public target: NavigationInstruction | null = null;
          }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load({ component: 'panes', children: [{ component: 'tools', viewport: 'two' }, { component: 'notes', viewport: 'one' }] }), true);
          assert.strictEqual(app.page, 'panes one[notes] two[tools]');
          // The address has the notes: they are in the first viewport.
          assert.strictEqual(app.tab.href, address('panes/notes'), 'address');
          const shown = notCarried(useHash, '/panes/notes', keptByLegacySyntaxOnly('two', 'app-root/two-panes', 'tools-panel'));
          assert.deepStrictEqual(app.warnings, [shown]);

          // Asked as a whole, the instructions of the navigation write its address. One of them, asked by itself, has
          // the names of the two viewports and not their order, so it writes the first route that it has: the tools.
          const [panes] = app.finalInstructions.children;
          assert.strictEqual(app.finalInstructions.toPath(), 'panes/notes', 'ViewportInstructionTree.toPath');
          assert.strictEqual(panes.toUrlComponent(), 'panes/tools', 'ViewportInstruction.toUrlComponent');

          CustomElement.for<Root>(app.host).viewModel.target = panes;
          await tasksSettled();

          // A link and a generated path get the instruction and nothing else. So both take the first route as well, as
          // for instructions that an application wrote itself, and say what they leave out, once for the text.
          const link = app.host.querySelector('a')!;
          const asked = leavesOut('panes/tools', 'notes');
          assert.strictEqual(link.href, address('panes/tools'), 'href');
          assert.deepStrictEqual(app.warnings, [shown, asked]);
          assert.strictEqual(await app.router.generatePath(panes), rooted('panes/tools'), 'generated path');
          assert.deepStrictEqual(app.warnings, [shown, asked]);

          // The click shows the page of the navigation again, and its URL leaves out what has been said.
          link.click();
          await app.settled();
          assert.strictEqual(app.page, 'panes one[notes] two[tools]', 'page after the click');
          assert.strictEqual(app.tab.href, address('panes/notes'), 'address after the click');
          assert.deepStrictEqual(app.warnings, [shown, asked]);
        });

        it('a generated path for a route and the route with the empty path leaves nothing out', async function () {
          @route({ routes: [{ path: '', component: Home }, { path: 'reports', component: Reports }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          // The route with the empty path has no text. The path of the reports says all that a path can say here.
          assert.strictEqual(await app.router.generatePath(['reports', '']), rooted('reports'));
          assert.deepStrictEqual(app.warnings, []);
        });

        it('a generated path for two routes is the path of the first, without a viewport name', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          const path = await app.router.generatePath([{ component: 'reports', viewport: 'left' }, { component: 'notes', viewport: 'right' }]);

          assert.strictEqual(path, rooted('reports'));
          assert.deepStrictEqual(app.warnings, [leavesOut('reports', 'notes')]);
        });

        it('a generated path has the parameters that its route does not take in the query, and none is generated for an object that names no route or lacks a value', async function () {
          @route({ routes: [{ id: 'item', path: 'items/:id', component: Item }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const app = await open(Root, { useHash });
          // The route is named by its id: the path takes the parameter that it has, the query takes the other one.
          assert.strictEqual(await app.router.generatePath({ component: 'item', params: { id: '7', tab: 'notes' } }), rooted('items/7?tab=notes'));
          assert.deepStrictEqual(app.warnings, []);

          // 'items/7' is the id of no route, so there is no route to give the parameter to. An object names a route, and
          // its text is never read as a path in the place of an id: no path is generated, and the error says how the
          // text is written as a path with its params.
          await assert.rejects(
            async () => app.router.generatePath({ component: 'items/7', params: { tab: 'notes' } }),
            (err: Error) => err.message.startsWith('AUR3405: No route has the route id \'items/7\'.')
              && err.message.includes('\'items/7\' looks like a path, and \'route\' takes a route id or a component. Use a path with its \'params\' (load="path: /items/7; params.bind: { tab: \'notes\' }" in a template, { path: \'/items/7\', params: { tab: \'notes\' } } in code).')
              && !err.message.includes('A path names its parameters as segments'),
          );
          assert.deepStrictEqual(app.warnings, []);

          // The route is known, but its required parameter has no value, so no path of the route can be written.
          await assert.rejects(
            async () => app.router.generatePath({ component: 'item', params: { id: void 0 } }),
            (err: Error) => err.message.startsWith('AUR3166: Unable to eagerly generate path for the route \'item\'')
              && err.message.includes('No value for the required parameter \'id\' is provided for the path: \'items/:id\'.'),
          );
          assert.deepStrictEqual(app.warnings, []);
        });

        // An address has a slash between two routes that have text, and nowhere else. A link and a generated path
        // have the same text: none behind the route of a component for a path that leads to that component itself,
        // and none for a route with the empty path on the way.
        it('a link to the component that it stands in, and a path that is generated for that component, is the address of the component', async function () {
          // The board is the route with the empty path of the workspace, and has the notes below it.
          @route({ routes: [{ path: 'notes', component: Notes }] })
          @customElement({ name: 'board-page', template: 'board <a id="board" load="./"></a><a id="notes" load="notes"></a><a id="up" load="../"></a><au-viewport></au-viewport>' })
          class Board {
            public readonly context: IRouteContext = resolve(IRouteContext);
          }

          @route({ routes: [{ path: '', component: Board }] })
          @customElement({ name: 'work-space', template: 'workspace <a id="own" load="./"></a><a id="own-href" href="./"></a><au-viewport></au-viewport>' })
          class Workspace {
            public readonly context: IRouteContext = resolve(IRouteContext);
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }

          @route({ routes: [{ path: 'workspace', component: Workspace }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('workspace/notes'), true);
          assert.strictEqual(app.page, 'workspace board notes');
          assert.strictEqual(app.tab.href, address('workspace/notes'), 'address');
          const hrefs = () => Object.fromEntries(Array.from(app.host.querySelectorAll('a'), link => [link.id, link.href]));

          assert.deepStrictEqual(hrefs(), {
            'own': address('workspace'),
            'own-href': address('workspace'),
            'board': address('workspace'),
            'notes': address('workspace/notes'),
            'up': address('workspace'),
          });

          const workspace = CustomElement.for<Workspace>(app.host.querySelector('work-space')!).viewModel;
          const board = CustomElement.for<Board>(app.host.querySelector('board-page')!).viewModel;
          assert.strictEqual(await workspace.context.generateRootedPath('./'), rooted('workspace'), 'the rooted path of the workspace');
          assert.strictEqual(await workspace.context.generateRootedPath('./?tab=2'), rooted('workspace?tab=2'), 'the rooted path of the workspace with a query');
          assert.strictEqual(await board.context.generateRootedPath(''), rooted('workspace'), 'the rooted path of the board');
          assert.strictEqual(await board.context.generateRootedPath('notes'), rooted('workspace/notes'), 'the rooted path of the notes');
          assert.strictEqual(await workspace.contextRouter.generatePath('./'), '', 'the path of the workspace, relative to itself');
          assert.deepStrictEqual(app.warnings, []);

          // The href of a link is the address that a click on it writes.
          const own = app.host.querySelector<HTMLAnchorElement>('#own')!;
          own.click();
          await app.settled();
          assert.strictEqual(app.page, 'workspace board');
          assert.strictEqual(app.tab.href, own.href, 'address after the click');
        });
      });

      describe('an address that the browser announces', function () {
        it('starts no navigation when the router wrote it, also when it has one of two routes', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }, { path: 'about', component: About }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          // A micro-frontend shell that announces the history writes of its applications.
          app.tab.announceWrites = true;

          assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { component: 'notes', viewport: 'right' }]), true);
          await app.settled();
          // The announcement shows the address that the router has just written. Nobody asks to open that address, which
          // would show the reports alone.
          assert.strictEqual(app.tab.href, address('reports'), 'address');
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.deepStrictEqual(app.navigations, ['api']);

          // An entry with another address is followed, as it always was.
          app.tab.visit(address('about'));
          await app.settled();
          assert.strictEqual(app.page, 'left[about] right[]');
          assert.deepStrictEqual(app.navigations, ['api', useHash ? 'hashchange' : 'popstate']);
        });

        it('starts no navigation when the router wrote it with a query that a route below gave', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'side', component: SideBar }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          app.tab.announceWrites = true;

          // The route of the tools has no place for the tab, so the tab goes to the query. The router learns that
          // while it resolves the side bar, after the navigation was asked for.
          assert.strictEqual(await app.router.load([
            { component: 'reports', viewport: 'left' },
            { component: 'side', viewport: 'right', children: [{ component: 'tools', params: { tab: 'log' } }] },
          ]), true);
          await app.settled();
          assert.strictEqual(app.tab.href, address('reports?tab=log'), 'address');
          assert.strictEqual(app.page, 'left[reports] right[side[tools]]');
          assert.deepStrictEqual(app.navigations, ['api']);
        });

        // A browser percent-encodes some characters of an address that it is given, so the announcement can spell the
        // address that the router wrote in another way than the router did.
        const spellings: [what: string, target: NavigationInstruction, written: string, page: string][] = [
          ['a space, which the browser percent-encodes', 'items/green tea', 'items/green%20tea', 'item green tea'],
          ['a character outside ASCII, which the browser percent-encodes', 'items/café', 'items/caf%C3%A9', 'item café'],
          ['a value that the router has percent-encoded itself', { component: 'item', params: { id: 'green tea' } }, 'items/green%20tea', 'item green tea'],
        ];
        for (const [what, target, written, page] of spellings) {
          it(`starts no navigation when the router wrote it with ${what}`, async function () {
            @route({ routes: [{ id: 'item', path: 'items/:id', component: Item }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }

            const app = await open(Root, { useHash });
            app.tab.announceWrites = true;

            assert.strictEqual(await app.router.load(target), true);
            await app.settled();
            assert.strictEqual(app.tab.href, address(written), 'address');
            assert.strictEqual(app.page, page);
            assert.deepStrictEqual(app.navigations, ['api']);
          });
        }

        // In a fragment a browser leaves more characters as they are than in a path, braces among them. So in hash
        // mode it tells the two addresses of this test apart, and going from one to the other is a visit.
        if (useHash) {
          it('is followed when the browser tells it apart from the address that the router wrote', async function () {
            @route({ routes: [{ path: 'items/:id', component: Item }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Root { }

            const app = await open(Root, { useHash });
            assert.strictEqual(await app.router.load('items/{a}'), true);
            assert.strictEqual(app.tab.href, address('items/{a}'), 'address');

            app.tab.visit(address('items/%7Ba%7D'));
            await app.settled();
            assert.strictEqual(app.page, 'item {a}');
            assert.deepStrictEqual(app.navigations, ['api', 'hashchange']);
          });
        }

        // Two entries can have one address and show different routes. In hash mode a browser tells of a visit with
        // `hashchange`, which needs another fragment, so the router hears nothing of a visit from one to the other.
        const sameAddress = useHash
          ? 'does not come on Back and Forward between two entries that have the same address: the router keeps what it shows'
          : 'is followed on Back and Forward between two entries that have the same address and showed different routes';
        it(sameAddress, async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load('reports'), true);
          assert.strictEqual(app.page, 'left[reports] right[]');
          assert.strictEqual(await app.router.load([{ component: 'reports', viewport: 'left' }, { component: 'notes', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.strictEqual(app.tab.href, address('reports'), 'address');

          // The entry before this one has the same address and showed the reports alone. It is another entry than the
          // one that the router has just written, so the router goes where the user goes.
          const visit = useHash ? [] : ['popstate'];
          app.tab.back();
          await app.settled();
          assert.strictEqual(app.tab.href, address('reports'), 'address after Back');
          assert.strictEqual(app.page, useHash ? 'left[reports] right[notes]' : 'left[reports] right[]', 'page after Back');
          assert.deepStrictEqual(app.navigations, ['api', 'api', ...visit]);

          // The entry of the two routes has the address of the reports as well, and that is all the router can open.
          app.tab.forward();
          await app.settled();
          assert.strictEqual(app.page, useHash ? 'left[reports] right[notes]' : 'left[reports] right[]', 'page after Forward');
          assert.deepStrictEqual(app.navigations, ['api', 'api', ...visit, ...visit]);
        });

        describe('after a navigation that a guard refused', function () {
          let allowed: boolean;
          let asked: number;

          @customElement({ name: 'members-page', template: 'members' })
          class Members {
            public canLoad(): boolean {
              ++asked;
              return allowed;
            }
          }

          @route({ routes: [{ path: 'about', component: About }, { path: 'members', component: Members }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class Root { }

          beforeEach(function () {
            allowed = true;
            asked = 0;
          });

          // A navigation that did not end wrote no address, so there is none to compare a browser event with. Such an
          // event is compared with what that navigation was asked for.
          it('starts no navigation when it is the address that the refused navigation was asked for', async function () {
            const app = await open(Root, { useHash });
            assert.strictEqual(await app.router.load('about'), true);
            allowed = false;
            assert.strictEqual(await app.router.load('members'), false);
            assert.strictEqual(app.tab.href, address('about'), 'address');

            // The visit asks for what the router was asked for a moment ago. The router takes it for nothing new and
            // does not ask the guard a second time.
            app.tab.visit(address('members'));
            await app.settled();
            assert.strictEqual(asked, 1);
            assert.strictEqual(app.page, 'about');
            assert.deepStrictEqual(app.navigations, ['api', 'api']);
          });

          it('is followed on Back to the entry of a navigation whose instructions were loaded again and refused', async function () {
            const app = await open(Root, { useHash });
            assert.strictEqual(await app.router.load('members'), true);
            const members = app.finalInstructions;
            assert.strictEqual(await app.router.load('about'), true);

            // The application hands the instructions that the first navigation ended with to the router once more.
            // They still have the path that was written for them then. This time the guard refuses.
            allowed = false;
            assert.strictEqual(await app.router.load(members as unknown as NavigationInstruction), false);
            assert.strictEqual(app.page, 'about');
            assert.strictEqual(asked, 2);

            // The user goes back to the entry of the members. The refused navigation wrote nothing, and what it was
            // asked for is more than an address says: instructions that a navigation ended with name their viewports.
            // So the visit is a request of its own, and the guard is asked. The path that those instructions still
            // have from their first navigation does not make the visit a repetition.
            app.tab.back();
            await app.settled();
            assert.strictEqual(app.tab.href, address('members'), 'address after Back');
            assert.strictEqual(asked, 3);
            assert.strictEqual(app.page, 'about');
            assert.deepStrictEqual(app.navigations, ['api', 'api', 'api', useHash ? 'hashchange' : 'popstate']);
          });
        });
      });

      // The warning for what is on screen and not in the URL: its text, line by line, and how often it is written.
      // What a line says to do is done as well, and leaves nothing to say.
      describe('what the warning for a viewport that the URL leaves out says', function () {
        /** The URL of an application path, as the warning names it. */
        const shown = (path: string) => `${useHash ? '/#/' : '/'}${path}`;
        const warningFor = (path: string, ...lines: string[]) =>
          `AUR3407: The URL '${shown(path)}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:${lines.map(line => `\n- ${line}`).join('')}`;
        const registerLegacyUrlSyntax = `a plain path cannot carry the component. Register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to write the routes of sibling viewports into the URL.`;
        const emptyRoutePath = (how: string = '') =>
          `its route has the empty route path, so no URL can name it, and opening the URL fills the viewport with the viewport's default instead. Give the route a route path that has text, as its first route path${how}.`;
        const byAPath = ', and navigate to the route by a path that matches it';

        it('names the URL that the router wrote, with its query and its fragment, and says of a second route that a plain path cannot carry it', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }, { path: 'tools', component: Tools }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load(['reports', 'notes']), true);
          assert.strictEqual(app.page, 'left[reports] right[notes]');
          assert.deepStrictEqual(app.warnings, [
            `AUR3407: The URL '${useHash ? '/#/reports' : '/reports'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'right' of 'app-root', showing 'notes-panel': a plain path cannot carry the component. Register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to write the routes of sibling viewports into the URL.`,
          ]);

          // In hash mode the text after a # is the route, so only a query is written like this there.
          assert.strictEqual(await app.router.load(['reports', 'tools'], useHash ? { queryParams: { x: '1' } } : { queryParams: { x: '1' }, fragment: 'top' }), true);
          assert.strictEqual(app.tab.href, address(useHash ? 'reports?x=1' : 'reports?x=1#top'), 'address');
          assert.strictEqual(
            app.warnings[1],
            `AUR3407: The URL '${useHash ? '/#/reports?x=1' : '/reports?x=1#top'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'right' of 'app-root', showing 'tools-panel': ${registerLegacyUrlSyntax}`,
          );
        });

        it('is written once for a set of lines: again for another component in the viewport, and not when the page is shown again', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }, { path: 'about', component: About }, { path: 'tools', component: Tools }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          const notes = warningFor('reports', `viewport 'right' of 'app-root', showing 'notes-panel': ${registerLegacyUrlSyntax}`);

          assert.strictEqual(await app.router.load(['reports', 'notes']), true);
          assert.deepStrictEqual(app.warnings, [notes]);

          // The same viewport is left out with the same component: the URL is another one, and the lines are the same.
          assert.strictEqual(await app.router.load(['about', 'notes']), true);
          assert.strictEqual(app.page, 'left[about] right[notes]');
          assert.deepStrictEqual(app.warnings, [notes]);

          // Another component in that viewport is another thing to lose.
          assert.strictEqual(await app.router.load(['about', 'tools']), true);
          assert.strictEqual(app.page, 'left[about] right[tools]');
          assert.deepStrictEqual(app.warnings, [notes, warningFor('about', `viewport 'right' of 'app-root', showing 'tools-panel': ${registerLegacyUrlSyntax}`)]);

          // A navigation that fails shows the page before again, with a navigation of its own.
          await assert.rejects(async () => app.router.load('nowhere'), /AUR3401/);
          do {
            await new Promise(resolve => setTimeout(resolve));
          } while (app.router.isNavigating);
          assert.strictEqual(app.page, 'left[about] right[tools]');
          assert.strictEqual(app.warnings.length, 2);
        });

        it('says of a route that only the instruction placed how its route configuration keeps it, and with that configuration the URL has the route', async function () {
          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load({ component: 'notes', viewport: 'right' }), true);
          assert.strictEqual(app.page, 'left[] right[notes]');
          assert.deepStrictEqual(app.warnings, [
            `AUR3407: The URL '${useHash ? '/#/' : '/'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'right' of 'app-root', showing 'notes-panel': configure the viewport on the route of that component (viewport: 'right'). A path to that route then leads into this viewport, so the URL can carry the component.`,
          ]);

          @route({ routes: [{ path: 'reports', component: Reports }, { path: 'notes', component: Notes, viewport: 'right' }] })
          @customElement({ name: 'app-root', template: twoViewports })
          class Configured { }

          const configured = await open(Configured, { useHash });
          assert.strictEqual(await configured.router.load('notes'), true);
          assert.strictEqual(configured.page, 'left[] right[notes]');
          assert.strictEqual(configured.tab.href, address('notes'), 'address');
          assert.deepStrictEqual(configured.warnings, []);
        });

        it('says of a route with the empty route path that no URL can name it, and what its viewport needs once the route has text', async function () {
          const template = 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right" default="notes"></au-viewport>]';
          @route({ routes: [{ path: '', component: Home }, { path: 'about', component: About }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[home] right[notes]');

          // The route is navigated to by the empty path, next to another route that the URL has.
          assert.strictEqual(await app.router.load(['about', { path: '', viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[about] right[home]');
          assert.deepStrictEqual(app.warnings, [
            `AUR3407: The URL '${useHash ? '/#/about' : '/about'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'right' of 'app-root', showing 'home-page': its route has the empty route path, so no URL can name it, and opening the URL fills the viewport with the viewport's default instead. Give the route a route path that has text, as its first route path, and navigate to the route by a path that matches it. Once it has one: a plain path cannot carry the component. Register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to write the routes of sibling viewports into the URL.`,
          ]);

          // Named by its component, the route is written with its first route path, so that route path is enough.
          const byComponent = await open(Root, { useHash });
          assert.strictEqual(await byComponent.router.load(['about', { component: Home, viewport: 'right' }]), true);
          assert.deepStrictEqual(byComponent.warnings, [
            warningFor('about', `viewport 'right' of 'app-root', showing 'home-page': ${emptyRoutePath()} Once it has one: ${registerLegacyUrlSyntax}`),
          ]);
        });

        it('adds nothing where the URL has the route once it has text: with a first route path that has text, the console stays quiet', async function () {
          @customElement({ name: 'blank-panel', template: 'blank' })
          class Blank { }

          const boxWith = (path: string[]) => {
            @route({ routes: [{ path, component: Blank }, { path: 'tools', component: Tools }] })
            @customElement({ name: 'tool-box', template: 'box[<au-viewport default="tools"></au-viewport>]' })
            class ToolBox { }
            @route({ routes: [{ path: 'box', component: ToolBox }] })
            @customElement({ name: 'app-root', template: '<au-viewport default="box"></au-viewport>' })
            class Root { }
            return Root;
          };
          const byItsComponent: NavigationInstruction = { component: 'box', children: [{ component: Blank }] };
          const byTheEmptyPath: NavigationInstruction = { component: 'box', children: [{ path: '' }] };
          const line = (how: string) => warningFor('box', `viewport 'default' of 'app-root/tool-box', showing 'blank-panel': ${emptyRoutePath(how)}`);

          let app = await open(boxWith(['']), { useHash });
          assert.strictEqual(app.page, 'box[tools]');
          assert.strictEqual(await app.router.load(byItsComponent), true);
          assert.strictEqual(app.page, 'box[blank]');
          assert.deepStrictEqual(app.warnings, [line('')]);
          app = await open(boxWith(['']), { useHash });
          assert.strictEqual(await app.router.load(byTheEmptyPath), true);
          assert.strictEqual(app.page, 'box[blank]');
          assert.deepStrictEqual(app.warnings, [line(byAPath)]);

          // A route path that has text, as the first one: the route is written by it, and found by it.
          app = await open(boxWith(['blank', '']), { useHash });
          for (const instruction of [byItsComponent, 'box/blank']) {
            assert.strictEqual(await app.router.load(instruction), true);
            assert.strictEqual(app.page, 'box[blank]');
            assert.strictEqual(app.tab.href, address('box/blank'), 'address');
            assert.strictEqual(await app.router.load('box/tools'), true);
          }
          assert.deepStrictEqual(app.warnings, []);

          // As a later route path it is found by a path, and the route is still written with the empty one.
          app = await open(boxWith(['', 'blank']), { useHash });
          assert.strictEqual(await app.router.load('box/blank'), true);
          assert.strictEqual(app.tab.href, address('box/blank'), 'address');
          assert.deepStrictEqual(app.warnings, []);
          assert.strictEqual(await app.router.load(byItsComponent), true);
          assert.strictEqual(app.tab.href, address('box'), 'address');
          assert.deepStrictEqual(app.warnings, [line('')]);
        });

        it('says after that how the route configuration keeps the route, where a plain path has room for it', async function () {
          const template = 'left[<au-viewport name="left" default.bind="null"></au-viewport>] right[<au-viewport name="right" default.bind="null"></au-viewport>]';
          @route({ routes: [{ path: '', component: Home }, { path: 'about', component: About }] })
          @customElement({ name: 'app-root', template })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(app.page, 'left[home] right[]');
          assert.strictEqual(await app.router.load({ component: Home, viewport: 'right' }), true);
          assert.strictEqual(app.page, 'left[] right[home]');
          assert.deepStrictEqual(app.warnings, [
            `AUR3407: The URL '${useHash ? '/#/' : '/'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'right' of 'app-root', showing 'home-page': its route has the empty route path, so no URL can name it, and opening the URL fills the viewport with the viewport's default instead. Give the route a route path that has text, as its first route path. Once it has one: configure the viewport on the route of that component (viewport: 'right'). A path to that route then leads into this viewport, so the URL can carry the component.`,
          ]);

          // Both done: a route path that has text, and the viewport on the route.
          @route({ routes: [{ path: 'home', component: Home, viewport: 'right' }, { path: 'about', component: About }] })
          @customElement({ name: 'app-root', template })
          class Repaired { }

          const repaired = await open(Repaired, { useHash });
          assert.strictEqual(await repaired.router.load({ component: Home, viewport: 'right' }), true);
          assert.strictEqual(repaired.page, 'left[] right[home]');
          assert.strictEqual(repaired.tab.href, address('home'), 'address');
          assert.deepStrictEqual(repaired.warnings, []);
          const reopened = await open(Repaired, { useHash, address: repaired.tab.href });
          assert.strictEqual(reopened.page, 'left[] right[home]', 'reopened page');
        });

        it('names the route path of a route that has only parameters, which have no value', async function () {
          @customElement({ name: 'list-page', template: 'list[${page}]' })
          class List {
            public page: string = '';
            public loading(params: Params): void { this.page = params.page ?? ''; }
          }
          const template = 'left[<au-viewport name="left"></au-viewport>] right[<au-viewport name="right" default.bind="null"></au-viewport>]';
          @route({ routes: [{ path: ':page?', component: List }, { path: 'about', component: About }] })
          @customElement({ name: 'app-root', template })
          class Root { }

          const app = await open(Root, { useHash });
          assert.strictEqual(await app.router.load(['about', { component: List, viewport: 'right' }]), true);
          assert.strictEqual(app.page, 'left[about] right[list[]]');
          assert.deepStrictEqual(app.warnings, [
            `AUR3407: The URL '${useHash ? '/#/about' : '/about'}' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:\n- viewport 'right' of 'app-root', showing 'list-page': its route path, ':page?', has no text while its parameters have no value, so no URL can name it, and opening the URL fills the viewport with the viewport's default instead. Give the route a route path that has text, as its first route path. Once it has one: a plain path cannot carry the component. Register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to write the routes of sibling viewports into the URL.`,
          ]);
        });
      });
    });
  }
});
