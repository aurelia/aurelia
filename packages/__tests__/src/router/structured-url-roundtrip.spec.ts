import { LogLevel, LoggerConfiguration, Registration } from '@aurelia/kernel';
import { IRouter, IRouteViewModel, LegacyUrlSyntax, NavigationInstruction, Params, route, RouteNode, RouterConfiguration } from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, customElement, IHistory, ILocation, IWindow } from '@aurelia/runtime-html';
import { assert, TestContext } from '@aurelia/testing';

/**
 * The part of a browser tab that the router talks to: the address bar with its session history, and the events of a
 * Back step. Every address goes through the platform's URL parser, as it does in a browser, so that a second
 * application can be started at exactly the address that a reload, a bookmark or a new tab would hand it.
 */
class BrowserTab {
  private readonly entries: { url: URL; state: {} | null }[];
  private index: number = 0;
  private readonly listeners: Record<string, { handleEvent(event: object): void } | undefined> = {};
  public readonly document: { baseURI: string };

  public constructor(address: string, baseURI: string) {
    this.entries = [{ url: new URL(address), state: null }];
    this.document = { baseURI };
  }

  public get href(): string { return this.entries[this.index].url.href; }
  public get pathname(): string { return this.entries[this.index].url.pathname; }
  public get search(): string { return this.entries[this.index].url.search; }
  public get hash(): string { return this.entries[this.index].url.hash; }
  public get state(): {} | null { return this.entries[this.index].state; }

  public pushState(state: {} | null, _title: string, url: string): void {
    this.entries.splice(++this.index, this.entries.length, { url: new URL(url, this.document.baseURI), state });
  }

  public replaceState(state: {} | null, _title: string, url: string): void {
    this.entries[this.index] = { url: new URL(url, this.document.baseURI), state };
  }

  public back(): void {
    const oldURL = this.href;
    const oldHash = this.hash;
    --this.index;
    // A browser announces every step through the session history with popstate, and with hashchange as well when
    // the step changed the hash.
    this.listeners.popstate?.handleEvent({ type: 'popstate', state: this.state });
    if (oldHash !== this.hash) this.listeners.hashchange?.handleEvent({ type: 'hashchange', oldURL, newURL: this.href });
  }

  public addEventListener(type: string, listener: { handleEvent(event: object): void }): void {
    this.listeners[type] = listener;
  }

  public removeEventListener(type: string): void {
    this.listeners[type] = void 0;
  }
}

describe('router/structured-url-roundtrip.spec.ts', function () {
  interface IStartOptions {
    useHash: boolean;
    /** Where the application is deployed: the `<base href>` of its document. */
    base: string;
    /** The address at which the tab opens the application. Defaults to the start page. */
    address?: string;
    useEagerLoading?: boolean;
    /** Parameters for a `load` link to the detail page, shown next to the viewport. */
    link?: Params;
    /** Show two viewports, `left` and `right`, instead of one. */
    split?: boolean;
    /** Register `LegacyUrlSyntax`, which writes the routes of sibling viewports into the address. */
    legacyUrlSyntax?: boolean;
  }

  const running: Aurelia[] = [];
  afterEach(async function () {
    for (const au of running.splice(0)) {
      if (au.isRunning) await au.stop(true);
    }
  });

  /** Starts a new application in a new tab. Nothing but the address is carried over from an earlier one. */
  async function start(options: IStartOptions) {
    const { useHash, base, address = `${base}${useHash ? '#/' : ''}`, useEagerLoading = false, link, split = false, legacyUrlSyntax = false } = options;

    abstract class Routed implements IRouteViewModel {
      public received: string = '';
      public loading(params: Params, next: RouteNode): void {
        // JSON keeps a value apart from the text around it.
        this.received = `${JSON.stringify(params)} ${JSON.stringify(Object.fromEntries(next.queryParams))}`;
      }
    }

    @customElement({ name: 'rt-home', template: 'home' })
    class Home { }

    @customElement({ name: 'rt-page', template: 'page ${received}' })
    class Page extends Routed { }

    @route({ routes: [{ id: 'panel', path: 'panel/:panel', component: Page }] })
    @customElement({ name: 'rt-workspace', template: 'workspace ${received} <au-viewport></au-viewport>' })
    class Workspace extends Routed { }

    @route({
      routes: [
        { path: '', component: Home },
        { id: 'detail', path: 'items/:id', component: Page },
        { id: 'reports', path: 'reports/:year/:quarter?', component: Page },
        { id: 'archive', path: 'archive/:year/reports/:name', component: Page },
        { id: 'file', path: 'files/*path', component: Page },
        { id: 'budget', path: 'r%26d/budget', component: Page },
        { id: 'workspace', path: 'workspace/:workspace', component: Workspace },
      ],
    })
    @customElement({
      name: 'rt-root',
      template: `${link === void 0 ? '' : '<a load="route: detail; params.bind: link"></a>'}${split
        ? '<au-viewport name="left"></au-viewport> <au-viewport name="right"></au-viewport>'
        : '<au-viewport></au-viewport>'}`,
    })
    class Root {
      public readonly link: Params | undefined = link;
    }

    const ctx = TestContext.create();
    const tab = new BrowserTab(address, base);
    ctx.container.register(
      LoggerConfiguration.create({ level: LogLevel.fatal }),
      RouterConfiguration.customize({ useUrlFragmentHash: useHash, useEagerLoading }),
      Registration.instance(IWindow, tab),
      Registration.instance(IHistory, tab),
      Registration.instance(ILocation, tab),
      ...(legacyUrlSyntax ? [LegacyUrlSyntax] : []),
    );

    const host = ctx.createElement('div');
    const au = new Aurelia(ctx.container);
    running.push(au);
    await au.app({ component: Root, host }).start();
    return { options, host, tab, router: ctx.container.get(IRouter) };
  }

  type Application = Awaited<ReturnType<typeof start>>;

  /** What a routed component shows for the parameters and the query it was loaded with. */
  function shown(params: Params, query: Record<string, string> = {}): string {
    return `${JSON.stringify(params)} ${JSON.stringify(query)}`;
  }

  for (const { useHash, base, readsDelimiterEscapes } of [
    { useHash: false, base: 'https://example.test/', readsDelimiterEscapes: true },
    { useHash: false, base: 'https://example.test/app/', readsDelimiterEscapes: true },
    { useHash: true, base: 'https://example.test/', readsDelimiterEscapes: true },
    // Below a base path a hash address reaches the hash-mode URL parser with its '#': on Back, when it has a query,
    // and when an application loads a path that generatePath returned. At the root the '#' is gone by then.
    // That parser decodes the whole hash before it splits it, so an escaped '%' or delimiter in a value is read as
    // syntax there. This deployment leaves out the tests that need such an address to be read on those paths.
    { useHash: true, base: 'https://example.test/app/', readsDelimiterEscapes: false },
  ]) {
    describe(`${useHash ? 'hash' : 'history'} addresses of an application at ${new URL(base).pathname}`, function () {
      const deployment = { useHash, base };
      /** Whether this deployment reads back an address on every path when it carries the escapes of these values. */
      const readsBack = (...values: string[]) => readsDelimiterEscapes || !values.some(value => /[!#%&'()+,/;=?@~]/.test(value));
      /**
       * How `generatePath` spells a route: an instruction string that starts at the root of the application.
       * The tab shows the same spelling behind the address of the deployment.
       */
      const generated = (path: string) => `${useHash ? '/#/' : ''}${path}`;
      const published = (path: string) => `${base}${useHash ? '#/' : ''}${path}`;

      /**
       * The round trip: the page shows what was passed in, and a new application that is opened at the address
       * which the router published shows the same page, without correcting that address.
       */
      async function assertReopens(app: Application, page: string, path: string): Promise<void> {
        assert.html.textContent(app.host, page, 'page');

        const reopened = await start({ ...app.options, address: app.tab.href });
        assert.html.textContent(reopened.host, page, 'reopened page');
        assert.strictEqual(reopened.tab.href, app.tab.href, 'reopened address');

        assert.strictEqual(app.tab.href, published(path), 'published address');
      }

      // A value, and its spelling in an address.
      for (const [value, spelling] of [
        ['plain', 'plain'],
        ['two words', 'two%20words'],
        ['café', 'caf%C3%A9'],
        ['2024/q1', '2024%2Fq1'],
        ['1+1', '1%2B1'],
        ['item@example.org', 'item%40example.org'],
        ['what?', 'what%3F'],
        ['#1', '%231'],
        ['100%', '100%25'],
        ['q1%2Fq2', 'q1%252Fq2'],
      ]) {
        const page = `page ${shown({ id: value })}`;
        const path = `items/${spelling}`;

        it(`reopens ${JSON.stringify(value)} passed to router.load({ component, params })`, async function () {
          const app = await start(deployment);

          assert.strictEqual(await app.router.load({ component: 'detail', params: { id: value } }), true);
          await assertReopens(app, page, path);
        });

        it(`reopens ${JSON.stringify(value)} passed to a load attribute`, async function () {
          const app = await start({ ...deployment, link: { id: value } });
          const anchor = app.host.querySelector('a')!;
          // The link is an address too: it is what the browser opens in a new tab.
          assert.strictEqual(anchor.href, published(path), 'link');

          anchor.click();
          await tasksSettled();
          await assertReopens(app, page, path);
        });

        if (readsBack(value)) {
          it(`reopens ${JSON.stringify(value)} passed to generatePath`, async function () {
            const app = await start(deployment);
            const link = await app.router.generatePath({ component: 'detail', params: { id: value } });
            assert.strictEqual(link, generated(path), 'generated path');

            assert.strictEqual(await app.router.load(link), true);
            await assertReopens(app, page, path);
          });
        }
      }

      // Parameters that the route does not declare are published in the query.
      for (const [id, note] of [
        ['q1', 'two words'],
        ['q1', 'r&d=1'],
        ['q1', '1+1'],
        ['q1', '#1'],
        ['q1', 'q1%2Fq2'],
        ['2024/q1', 'what?'],
        ['100%', '50% off'],
      ]) {
        if (!readsBack(id, note)) continue;
        it(`reopens the query value ${JSON.stringify(note)} next to the parameter ${JSON.stringify(id)}`, async function () {
          const app = await start(deployment);

          assert.strictEqual(await app.router.load({ component: 'detail', params: { id, note } }), true);
          await assertReopens(app, `page ${shown({ id }, { note })}`, `items/${encodeURIComponent(id)}?${new URLSearchParams({ note }).toString()}`);
        });
      }

      // The first pair needs nothing but encodeURIComponent, the second one contains percent signs.
      for (const [first, second] of [['2024/q1', 'item@example.org'], ['100%', 'q1%2Fq2']]) {
        const encoded = [encodeURIComponent(first), encodeURIComponent(second)];

        it(`reopens the optional parameter ${JSON.stringify(first)}`, async function () {
          const app = await start(deployment);

          assert.strictEqual(await app.router.load({ component: 'reports', params: { year: '2024', quarter: first } }), true);
          await assertReopens(app, `page ${shown({ year: '2024', quarter: first })}`, `reports/2024/${encoded[0]}`);
        });

        it(`reopens the two parameters ${JSON.stringify(first)} and ${JSON.stringify(second)} of one route`, async function () {
          const app = await start(deployment);

          assert.strictEqual(await app.router.load({ component: 'archive', params: { year: first, name: second } }), true);
          await assertReopens(app, `page ${shown({ year: first, name: second })}`, `archive/${encoded[0]}/reports/${encoded[1]}`);
        });

        it(`reopens the rest-of-path parameter ${JSON.stringify(`${first}/${second}`)}`, async function () {
          const app = await start(deployment);

          assert.strictEqual(await app.router.load({ component: 'file', params: { path: `${first}/${second}` } }), true);
          await assertReopens(app, `page ${shown({ path: `${first}/${second}` })}`, `files/${encoded[0]}%2F${encoded[1]}`);
        });

        for (const useEagerLoading of [false, true]) {
          it(`reopens the parent parameter ${JSON.stringify(first)} and the child parameter ${JSON.stringify(second)} (eager loading: ${useEagerLoading})`, async function () {
            const app = await start({ ...deployment, useEagerLoading });
            const instruction = { component: 'workspace', params: { workspace: first }, children: [{ component: 'panel', params: { panel: second } }] };
            const path = `workspace/${encoded[0]}/panel/${encoded[1]}`;
            assert.strictEqual(await app.router.generatePath(instruction), generated(path), 'generated path');

            assert.strictEqual(await app.router.load(instruction), true);
            await assertReopens(app, `workspace ${shown({ workspace: first })} page ${shown({ panel: second })}`, path);
          });
        }
      }

      it('reopens a route whose optional parameter is left out', async function () {
        const app = await start(deployment);

        assert.strictEqual(await app.router.load({ component: 'reports', params: { year: '2024' } }), true);
        await assertReopens(app, `page ${shown({ year: '2024' })}`, 'reports/2024');
      });

      it('reopens a route whose optional parameter is empty', async function () {
        const app = await start(deployment);

        assert.strictEqual(await app.router.load({ component: 'reports', params: { year: '2024', quarter: '' } }), true);
        // An empty value is not a path segment. The router publishes it in the query instead.
        await assertReopens(app, `page ${shown({ year: '2024' }, { quarter: '' })}`, 'reports/2024?quarter=');
      });

      if (readsDelimiterEscapes) {
        it('keeps values apart from the syntax for sibling viewports', async function () {
          // Only LegacyUrlSyntax writes both siblings; the reopened application registers it as well.
          const app = await start({ ...deployment, split: true, legacyUrlSyntax: true });
          const instructions: NavigationInstruction[] = [
            { component: 'detail', params: { id: '1+1' }, viewport: 'left' },
            { component: 'detail', params: { id: 'item@example.org' }, viewport: 'right' },
          ];
          // A generated path keeps the viewport names as the instructions give them. The address names a viewport
          // only where reading it back would not lead to that viewport, and here the order of the routes does.
          const path = 'items/1%2B1@left+items/item%40example.org@right';
          const address = 'items/1%2B1+items/item%40example.org';
          const link = await app.router.generatePath(instructions);
          assert.strictEqual(link, generated(path), 'generated path');

          assert.strictEqual(await app.router.load(instructions), true);
          await assertReopens(app, `page ${shown({ id: '1+1' })} page ${shown({ id: 'item@example.org' })}`, address);
        });

        it('matches a static path that is configured with percent-escapes', async function () {
          const app = await start(deployment);
          const link = await app.router.generatePath({ component: 'budget' });
          assert.strictEqual(link, generated('r%26d/budget'), 'generated path');

          assert.strictEqual(await app.router.load(link), true);
          await assertReopens(app, `page ${shown({})}`, 'r%26d/budget');
        });

        it('reads the escape of every reserved character as a part of the value', async function () {
          // '%' and the characters that are syntax in an instruction string, in a parameter and in a query value.
          const value = '!#%&\'()+,/;=?@~';
          const path = 'items/%21%23%25%26%27%28%29%2B%2C%2F%3B%3D%3F%40%7E?note=%21%23%25%26%27%28%29%2B%2C%2F%3B%3D%3F%40%7E';
          const app = await start(deployment);

          assert.strictEqual(await app.router.load(generated(path)), true);
          await assertReopens(app, `page ${shown({ id: value }, { note: value })}`, path);
        });

        it('returns to a page with Back', async function () {
          const app = await start(deployment);
          assert.strictEqual(await app.router.load({ component: 'detail', params: { id: '2024/q1', note: 'r&d' } }), true);
          const address = app.tab.href;
          assert.strictEqual(await app.router.load({ component: 'detail', params: { id: 'plain' } }), true);

          app.tab.back();
          await tasksSettled();
          assert.html.textContent(app.host, `page ${shown({ id: '2024/q1' }, { note: 'r&d' })}`, 'page');
          assert.strictEqual(app.tab.href, address, 'address');
        });
      }

      if (useHash && readsDelimiterEscapes) {
        // Addresses as earlier versions of the router published them.
        for (const [path, page] of [
          ['items/2024%2Fq1?note=r%26d', shown({ id: '2024/q1' }, { note: 'r&d' })],
          ['items/what%3F?note=1%2B1', shown({ id: 'what?' }, { note: '1+1' })],
          ['items/100%25?note=%231', shown({ id: '100%' }, { note: '#1' })],
        ]) {
          it(`reads the earlier published address ${path}`, async function () {
            const app = await start({ ...deployment, address: published(path) });

            assert.html.textContent(app.host, `page ${page}`, 'page');
            assert.strictEqual(app.tab.href, published(path), 'address');
          });
        }
      }
    });
  }
});
