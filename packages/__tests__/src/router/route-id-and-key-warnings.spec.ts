import { Class, ILogEvent, IRegistry, ISink, LogLevel, resolve } from '@aurelia/kernel';
import {
  IContextRouter,
  ICurrentRoute,
  IRouteConfig,
  IRouteContext,
  IRouter,
  LegacyUrlSyntax,
  NavigationInstruction,
  Params,
  route,
  Routeable,
  RouterConfiguration,
  RouteType,
} from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, IHistory } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from './_shared/configuration.js';

// Three things that a development build says where nothing fails, and a navigation can end at another page than its
// author meant:
//
// - a route id that names a route of a parent, while the component that it was looked up from has a route with that
//   text as its route path (AUR3416);
// - an instruction object that has a key which no instruction object has, such as `parameters` or `query` (AUR3417);
// - a route id that is a route path of another route of the same component (AUR3180).
describe('router/route-id-and-key-warnings.spec.ts', function () {
  // What a developer reads in the console: the first line of each warning and of each error. One warning is left
  // out, which every application with a start page gets for its empty route path.
  class ConsoleLog implements ISink {
    public readonly warnings: string[] = [];
    public readonly errors: string[] = [];
    public handleEvent(event: ILogEvent): void {
      const line = String(event.message).split('\n')[0];
      if (event.severity >= LogLevel.error) this.errors.push(line);
      else if (event.severity === LogLevel.warn && !line.startsWith('AUR3176:')) this.warnings.push(line);
    }
  }

  // AUR3416: what the route id opens, the route of the component that earlier versions opened for it, and a path for
  // each of the two. `note` names the route id of the route of the component where somebody wrote one, and `rest` is
  // how the path to the route of the parent is written.
  const routeOfParent = (id: string, routePath: string, above: string, at: string, note: string, rest: string) =>
    `AUR3416: The route id '${id}' opens the route with the route path '${routePath}' in '${above}'. '${at}', where the lookup started, has a route with the route path '${id}'${note}; earlier versions of the router opened that route for '${id}'. To open that route, use a path (load="${id}" in a template, '${id}' in code). To keep opening the route in '${above}' without this warning, write the path to it${rest}`;
  const written = (id: string) => ` (its route id is '${id}')`;
  const thePath = (path: string) => ` (load="${path}" in a template, '${path}' in code).`;
  const thePathWithValues = (path: string, values: string) =>
    `, with the values in 'params' (load="path: ${path}; params.bind: ${values}" in a template, { path: '${path}', params: ${values} } in code).`;

  // AUR3417: the object as the source has it, its keys that are not read, and a sentence for each kind of key.
  const notRead = (object: string, keys: string, ...sentences: string[]) =>
    `AUR3417: The instruction object ${object} has ${keys}, which the router does not read on an instruction object. ${sentences.join(' ')}`;
  const valuesGoInParams = 'The values for parameters go in \'params\'.';
  const pathIsTakenAsWritten = 'Without \'params\', a path is taken as it is written: a segment such as :id gets no value.';
  /** Where query values go; `params` is the object of params that carries them, where one can. */
  const queryGoesInParams = (params: string | null) =>
    `Put the query values in 'params': what no parameter takes goes into the query${params === null ? '' : ` (params: ${params})`}. The 'queryParams' option of a call does the same (load(..., { queryParams: { ... } })).`;

  // AUR3180: the route id, the first route path of the route that has it, the routing context of both routes, and
  // the values of that route where it takes any.
  const idIsRoutePath = (id: string, routePath: string, at: string, values: string | null = null) => {
    const form = values === null
      ? `load="route: ${id}" in a template, { route: '${id}' } in code`
      : `load="route: ${id}; params.bind: ${values}" in a template, { route: '${id}', params: ${values} } in code`;
    return `AUR3180: '${id}' is the route id of the route with the route path '${routePath}' in '${at}', and a route path of another route there. As a path, '${id}' opens that other route; in 'route' (${form}), it opens the route with the route path '${routePath}'. So that '${id}' names one route, give the route with the route path '${routePath}' another route id, and use the new one wherever '${id}' is written in 'route'.`;
  };

  // What the router says when the component of a route that is loaded on demand declares a route id of its own.
  const idChanged = (routePath: string, at: string, before: string, declared: string) =>
    `AUR3179: The route with the route path '${routePath}' in '${at}' had the route id '${before}' until its component was loaded; the component declares the route id '${declared}'. From now on the route answers to both. Write the route id on the route, next to its route path (id: '${declared}'), so that the route has only that route id from the start.`;

  /** An instruction object as an application writes it, with keys that the type of an instruction does not have. */
  const instructionOf = (object: object) => object as NavigationInstruction;
  /** A stand-in for `() => import('./page')`: the module is imported when the route is first needed. */
  const onDemand = (type: object, imports?: { count: number }) => (() => {
    if (imports !== void 0) ++imports.count;
    return Promise.resolve({ default: type });
  }) as unknown as RouteType;

  async function rejection(navigate: () => unknown): Promise<string> {
    let error: unknown = null;
    try {
      await navigate();
    } catch (err) {
      error = err;
    }
    assert.instanceOf(error, Error, 'the navigation fails');
    return (error as Error).message.split('\n')[0];
  }

  const accountPath = 'app-root/account-layout';
  const securityPath = 'app-root/account-layout/security-layout';

  const apps: Aurelia[] = [];
  afterEach(async function () {
    for (const au of apps.splice(0)) {
      if (au.isRunning) await au.stop(true);
    }
  });

  for (const useHash of [false, true]) {
    describe(`useHash: ${useHash}`, function () {
      /** The URL of a path of the application, as the router writes it. */
      const urlOf = (path: string) => `${useHash ? '/#/' : ''}${path}`;
      /** The URL that a browser has for a path of the application. */
      const browserUrl = (path: string) => useHash ? `#/${path}` : `/${path}`;
      /** How the href of a link to a path of the application ends, behind the address of the site. */
      const hrefOf = (path: string) => useHash ? `/#/${path}` : `/${path}`;
      // Where a fragment goes, with what 'hash' holds named where the object has that key. With useUrlFragmentHash the
      // text behind a # is the route, so a path cannot end with a fragment there.
      const fragmentIsAnOption = (isHash: boolean) =>
        `A fragment${isHash ? ', which is what \'hash\' holds,' : ''} goes in the 'fragment' option of a call (load(..., { fragment: '...' })).${useHash ? '' : ' Or put it at the end of a path, such as \'faq#top\'.'}`;

      /** Starts an application, at `url` where the browser opens it with one. */
      function start(App: Class<object>, { url, useEagerLoading = false, registrations = [] }: { url?: string; useEagerLoading?: boolean; registrations?: IRegistry[] } = {}) {
        const ctx = TestContext.create();
        const { container } = ctx;
        container.register(
          TestRouterConfiguration.for(LogLevel.warn, [ConsoleLog]),
          RouterConfiguration.customize({ useUrlFragmentHash: useHash, useEagerLoading }),
          ...registrations,
        );
        const location = container.get<MockBrowserHistoryLocation>(IHistory);
        if (url !== void 0) location.replaceState({}, '', url);

        const au = new Aurelia(container);
        apps.push(au);
        const host = ctx.createElement('div');
        // The page that is shown is read from here, from the first navigation on.
        const current = container.get(ICurrentRoute);
        const started = au.app({ component: App, host }).start();
        const router = container.get(IRouter);
        const console = container.getAll(ISink).find(sink => sink instanceof ConsoleLog) as ConsoleLog;
        /** Waits until the router has finished what it is doing. Nobody has the promise of the navigation of a click. */
        const settled = async (): Promise<void> => {
          for (let quiet = 0, i = 0; quiet < 2 && i < 100; ++i) {
            await new Promise(res => setTimeout(res));
            await tasksSettled();
            quiet = router.isNavigating ? 0 : quiet + 1;
          }
        };
        return {
          host,
          router,
          current,
          started,
          settled,
          /** The routing context of the root. */
          root: container.get(IRouteContext),
          /** The warnings that were written so far. */
          log: console.warnings,
          errors: console.errors,
          /** The component of the root. */
          app: <T>() => CustomElement.for<T>(host).viewModel,
          vm: <T>(name: string) => CustomElement.for<T>(host.querySelector(name)!).viewModel,
          link: (selector: string) => host.querySelector<HTMLElement>(selector)!,
          /** Clicks the link, and waits for what comes of it. */
          async click(selector: string): Promise<void> {
            host.querySelector<HTMLElement>(selector)!.click();
            await settled();
          },
        };
      }

      /** Starts an application and waits until it shows its start page. */
      async function open(App: Class<object>, options?: Parameters<typeof start>[1]) {
        const app = start(App, options);
        await app.started;
        return app;
      }

      /** What the tests reach of a component that asks the router from where it stands. */
      type Component = {
        readonly router: IRouter;
        readonly contextRouter: IContextRouter;
        readonly context: IRouteContext;
      };
      /** The account layout also says whether the route id 'profile' is active, in a getter for its template. */
      type AccountComponent = Component & { readonly profileIsActive: boolean };

      // A site with a few pages, and an account with pages of its own, one of which has pages again.
      //
      //     app-root            '' and start | me (id profile) | members/:id (id member) | entries (id list) | help
      //                         board and board/:tab (id board) | items/:id | login | guarded | account
      //                         archive (on demand; its module says: id later)
      //       account-layout    '' and profile | member (id own-member) | device-list (id devices)
      //                         support and help (id own-help) | board (id own-board) | items/:id (id own-item)
      //                         later (id own-later) | private | security
      //         security-layout '' and devices
      //
      // Some texts are a route id at one level and a route path one level below it: 'profile', 'member', 'help',
      // 'board' and, once its module is loaded, 'later' in the account, and 'devices' in the security layout.
      //
      // The options add markup to the templates. `guard` is what the canLoad hook of the two guarded pages returns:
      // 'guarded' at the root, and 'private' in the account. `target` is what a link of the root can be bound to.
      function createSite({ links = '', accountLinks = '', guard = () => true, target = null }: {
        links?: string;
        accountLinks?: string;
        guard?: () => unknown;
        target?: unknown;
      } = {}) {
        @customElement({ name: 'start-page', template: 'start' })
        class Start { }
        @customElement({ name: 'me-page', template: 'me' })
        class Me { }
        @customElement({ name: 'member-page', template: 'member ${id}' })
        class Member {
          public id: string = '';
          public loading(params: Params): void { this.id = params.id!; }
        }
        @customElement({ name: 'list-page', template: 'list' })
        class List { }
        @customElement({ name: 'help-page', template: 'help' })
        class Help { }
        @customElement({ name: 'board-page', template: 'board ${tab}' })
        class Board {
          public tab: string = '';
          public loading(params: Params): void { this.tab = params.tab ?? 'all'; }
        }
        @customElement({ name: 'item-page', template: 'item ${id}' })
        class Item {
          public id: string = '';
          public loading(params: Params): void { this.id = params.id!; }
        }
        @customElement({ name: 'login-page', template: 'login' })
        class Login { }
        @customElement({ name: 'guarded-page', template: 'guarded' })
        class Guarded {
          public canLoad(): unknown { return guard(); }
        }
        @route({ id: 'later' })
        @customElement({ name: 'later-page', template: 'later' })
        class Later { }

        @customElement({ name: 'own-profile', template: 'own profile' })
        class OwnProfile { }
        @customElement({ name: 'own-member', template: 'own member' })
        class OwnMember { }
        @customElement({ name: 'device-list', template: 'device list' })
        class Devices { }
        @customElement({ name: 'own-help', template: 'own help' })
        class OwnHelp { }
        @customElement({ name: 'own-board', template: 'own board' })
        class OwnBoard { }
        @customElement({ name: 'own-item', template: 'own item ${id}' })
        class OwnItem {
          public id: string = '';
          public loading(params: Params): void { this.id = params.id!; }
        }
        @customElement({ name: 'own-later', template: 'own later' })
        class OwnLater { }
        @customElement({ name: 'private-page', template: 'private' })
        class Private {
          public canLoad(): unknown { return guard(); }
        }

        @customElement({ name: 'own-devices', template: 'own devices' })
        class OwnDevices { }

        @route({ routes: [{ path: ['', 'devices'], component: OwnDevices }] })
        @customElement({ name: 'security-layout', template: 'security <au-viewport></au-viewport>' })
        class Security {
          public readonly router: IRouter = resolve(IRouter);
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          public readonly context: IRouteContext = resolve(IRouteContext);
        }

        @route({
          routes: [
            { path: ['', 'profile'], component: OwnProfile },
            { id: 'own-member', path: 'member', component: OwnMember },
            { id: 'devices', path: 'device-list', component: Devices },
            { id: 'own-help', path: ['support', 'help'], component: OwnHelp },
            { id: 'own-board', path: 'board', component: OwnBoard },
            { id: 'own-item', path: 'items/:id', component: OwnItem },
            { id: 'own-later', path: 'later', component: OwnLater },
            { path: 'private', component: Private },
            { path: 'security', component: Security },
          ],
        })
        @customElement({ name: 'account-layout', template: `account${accountLinks} <au-viewport></au-viewport>` })
        class Account {
          public readonly router: IRouter = resolve(IRouter);
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          public readonly context: IRouteContext = resolve(IRouteContext);
          public get profileIsActive(): boolean {
            return this.contextRouter.isActive({ route: 'profile' });
          }
        }

        @route({
          routes: [
            { path: ['', 'start'], component: Start },
            { id: 'profile', path: 'me', component: Me },
            { id: 'member', path: 'members/:id', component: Member },
            { id: 'list', path: 'entries', component: List },
            { path: 'help', component: Help },
            { id: 'board', path: ['board', 'board/:tab'], component: Board },
            { path: 'items/:id', component: Item },
            { path: 'login', component: Login },
            { path: 'guarded', component: Guarded },
            { path: 'account', component: Account },
            { path: 'archive', component: onDemand(Later) },
          ],
        })
        @customElement({ name: 'app-root', template: `${links}<au-viewport></au-viewport>` })
        class App {
          public target: unknown = target;
          /** The routing context that a link of the root can be given, where a test binds one. */
          public context: unknown = void 0;
        }

        return { App, Me, Later };
      }

      /** Opens the site, and the account in it. */
      async function openAccount(options?: Parameters<typeof createSite>[0]) {
        const app = await open(createSite(options).App);
        assert.strictEqual(await app.router.load('account'), true);
        assert.html.textContent(app.host, 'account own profile');
        return { ...app, account: app.vm<AccountComponent>('account-layout') };
      }

      /** Opens the site, and the security layout of its account: two routing contexts below the root. */
      async function openSecurity() {
        const app = await open(createSite().App);
        assert.strictEqual(await app.router.load('account/security'), true);
        assert.html.textContent(app.host, 'account security own devices');
        return { ...app, security: app.vm<Component>('security-layout') };
      }

      describe('AUR3416: a route id that names a route of a parent, where the component has a route with that route path', function () {
        const profileFromAccount = routeOfParent('profile', 'me', 'app-root', accountPath, '', thePath('/me'));
        const helpFromAccount = routeOfParent('help', 'help', 'app-root', accountPath, written('own-help'), thePath('/help'));
        const memberFromAccount = routeOfParent('member', 'members/:id', 'app-root', accountPath, written('own-member'), thePathWithValues('/members/:id', '{ id: ... }'));
        const laterFromAccount = routeOfParent('later', 'archive', 'app-root', accountPath, written('own-later'), thePath('/archive'));
        const devicesFromSecurity = routeOfParent('devices', 'device-list', accountPath, securityPath, '', thePath('../device-list'));

        for (const [how, load] of [
          ['IContextRouter.load', (account, instruction) => account.contextRouter.load(instruction)],
          ['IRouter.load with the routing context of the component', (account, instruction) => account.router.load(instruction, { context: account.context })],
        ] as [how: string, load: (account: Component, instruction: NavigationInstruction | NavigationInstruction[]) => boolean | Promise<boolean>][]) {
          for (const [form, instruction] of [
            ['an object with route', { route: 'profile' }],
            ['an object with component', { component: 'profile' }],
            ['an array of one object', [{ route: 'profile' }]],
          ] as [form: string, instruction: NavigationInstruction | NavigationInstruction[]][]) {
            it(`AUR3416 is written for a call that names a route of the parent by its route id - ${how}, ${form}`, async function () {
              const { host, account, current, log } = await openAccount();

              // The call opens the route of the root, as it does without the warning.
              assert.strictEqual(await load(account, instruction), true);
              assert.html.textContent(host, 'me');
              assert.strictEqual(current.url, urlOf('me'));
              assert.deepStrictEqual(log, [profileFromAccount]);
            });
          }
        }

        it('AUR3416 names two spellings that work: a path for the route of the component, and the path of the route of the parent', async function () {
          const app = await openAccount();
          assert.strictEqual(await app.account.contextRouter.load({ route: 'profile' }), true);
          assert.deepStrictEqual(app.log, [profileFromAccount]);

          for (const [instruction, page, path] of [
            ['profile', 'account own profile', 'account/profile'],
            [{ path: 'profile' }, 'account own profile', 'account/profile'],
            ['/me', 'me', 'me'],
            [{ path: '/me' }, 'me', 'me'],
          ] as [instruction: NavigationInstruction, page: string, path: string][]) {
            assert.strictEqual(await app.router.load('account/security'), true);
            assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load(instruction), true);
            assert.html.textContent(app.host, page);
            assert.strictEqual(app.current.url, urlOf(path));
          }
          assert.deepStrictEqual(app.log, [profileFromAccount], 'a path says which of the two routes is meant');
        });

        it('AUR3416 is written once for a route id in a routing context, whoever asks: a link, a path generator or a call', async function () {
          const app = await openAccount({ accountLinks: '<a load="route: profile"></a>' });
          assert.deepStrictEqual(app.log, [profileFromAccount], 'for the link, when its page is opened');

          assert.strictEqual(await app.account.contextRouter.generatePath({ route: 'profile' }), urlOf('me'));
          assert.strictEqual(await app.account.contextRouter.load({ route: 'profile' }), true);
          // The page comes again, and its link with it.
          assert.strictEqual(await app.router.load('account'), true);
          assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load({ route: 'profile' }), true);
          assert.html.textContent(app.host, 'me');
          assert.deepStrictEqual(app.log, [profileFromAccount]);
        });

        it('AUR3416 is written again for another route id, and for a route id in another routing context', async function () {
          const app = await openAccount();

          assert.strictEqual(await app.account.contextRouter.load({ route: 'profile' }), true);
          assert.strictEqual(await app.router.load('account'), true);
          assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load({ route: 'help' }), true);
          assert.html.textContent(app.host, 'help');
          assert.strictEqual(await app.router.load('account/security'), true);
          assert.strictEqual(await app.vm<Component>('security-layout').contextRouter.load({ route: 'devices' }), true);
          assert.html.textContent(app.host, 'account device list');

          assert.deepStrictEqual(app.log, [profileFromAccount, helpFromAccount, devicesFromSecurity]);
        });

        for (const [attr, markup] of [
          ['load with route', '<a load="route: profile"></a>'],
          ['load, bound to an object', '<a load.bind="{ route: \'profile\' }"></a>'],
          ['href, bound to an object', '<a href.bind="{ route: \'profile\' }"></a>'],
        ]) {
          it(`AUR3416 is written when a link gets such a route id, and not again after a navigation or for its click - ${attr}`, async function () {
            const app = await openAccount({ accountLinks: markup });

            // The link leads to the route of the root, as it does without the warning.
            assert.strictEqual(app.link('account-layout a').getAttribute('href')!.endsWith(hrefOf('me')), true, 'the href');
            assert.deepStrictEqual(app.log, [profileFromAccount], 'when the link is bound');

            // A navigation that keeps the layout brings its link up to date, and looks nothing up.
            assert.strictEqual(await app.account.contextRouter.load('device-list'), true);
            assert.html.textContent(app.host, 'account device list');
            assert.deepStrictEqual(app.log, [profileFromAccount], 'after a navigation');

            await app.click('account-layout a');
            assert.html.textContent(app.host, 'me');
            assert.deepStrictEqual(app.log, [profileFromAccount], 'after the click');
          });
        }

        type AccountApp = Awaited<ReturnType<typeof openAccount>>;
        for (const [who, generate] of [
          ['IRouter.generatePath with the routing context of the component', ({ router, account }) => router.generatePath({ route: 'profile' }, account.context)],
          ['IContextRouter.generatePath', ({ account }) => account.contextRouter.generatePath({ route: 'profile' })],
          ['generateRootedPath of the routing context', ({ account }) => account.context.generateRootedPath({ route: 'profile' })],
          ['generateRelativePath of the routing context', ({ account }) => account.context.generateRelativePath({ route: 'profile' })],
        ] as [who: string, generate: (app: AccountApp) => string | Promise<string>][]) {
          it(`AUR3416 is written once for a path that is generated again and again - ${who}`, async function () {
            const app = await openAccount();

            // The path is that of the route of the root, as it is without the warning.
            for (let i = 0; i < 3; ++i) assert.strictEqual(await generate(app), urlOf('me'));
            assert.deepStrictEqual(app.log, [profileFromAccount]);
          });
        }

        it('AUR3416 gives a path with ../ for a route of a parent that is not the root, and both spellings work', async function () {
          const app = await openSecurity();

          assert.strictEqual(await app.security.contextRouter.load({ route: 'devices' }), true);
          assert.html.textContent(app.host, 'account device list');
          assert.strictEqual(app.current.url, urlOf('account/device-list'));
          assert.deepStrictEqual(app.log, [devicesFromSecurity]);

          for (const [path, page, url] of [
            ['devices', 'account security own devices', 'account/security/devices'],
            ['../device-list', 'account device list', 'account/device-list'],
          ]) {
            assert.strictEqual(await app.router.load('account/security'), true);
            assert.strictEqual(await app.vm<Component>('security-layout').contextRouter.load(path), true);
            assert.html.textContent(app.host, page);
            assert.strictEqual(app.current.url, urlOf(url));
          }
          assert.deepStrictEqual(app.log, [devicesFromSecurity]);
        });

        it('AUR3416 gives a path that starts where the route id is found, as the lookup of the route id does: what the components above show next to it stays', async function () {
          @customElement({ name: 'notes-page', template: 'notes' })
          class Notes { }
          @customElement({ name: 'device-list', template: 'device list' })
          class Devices { }
          @customElement({ name: 'own-devices', template: 'own devices' })
          class OwnDevices { }
          @route({ routes: [{ path: ['', 'devices'], component: OwnDevices }] })
          @customElement({ name: 'security-layout', template: 'security <au-viewport></au-viewport>' })
          class Security {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({ routes: [{ id: 'devices', path: 'device-list', component: Devices }, { path: 'security', component: Security }] })
          @customElement({ name: 'account-layout', template: 'account <au-viewport></au-viewport>' })
          class Account { }
          // The root shows two pages next to each other.
          @route({ routes: [{ path: 'account', component: Account }, { path: 'notes', component: Notes }] })
          @customElement({ name: 'app-root', template: '<au-viewport name="main"></au-viewport> | <au-viewport name="side" default.bind="null"></au-viewport>' })
          class App { }

          const app = await open(App);
          const openBoth = async () => {
            assert.strictEqual(await app.router.load([{ path: 'account/security', viewport: 'main' }, { path: 'notes', viewport: 'side' }]), true);
            assert.html.textContent(app.host, 'account security own devices | notes');
            return app.vm<{ contextRouter: IContextRouter }>('security-layout').contextRouter;
          };

          // The route id is found in the account, and the navigation happens there. So does a path that starts there.
          for (const instruction of [{ route: 'devices' }, '../device-list']) {
            assert.strictEqual(await (await openBoth()).load(instruction), true);
            assert.html.textContent(app.host, 'account device list | notes');
          }
          // A URL has room for one of the two pages, which the router says of every navigation that writes such a URL.
          assert.deepStrictEqual(app.log.filter(line => !line.startsWith('AUR3407:')), [devicesFromSecurity]);

          // The absolute path of that route is a navigation of the root, which replaces everything that the root shows.
          assert.strictEqual(await (await openBoth()).load('/account/device-list'), true);
          assert.html.textContent(app.host, 'account device list |');
        });

        it('AUR3416 is written once for a route id in each routing context that it is looked up from', async function () {
          @customElement({ name: 'target-page', template: 'target' })
          class Target { }
          @customElement({ name: 'own-target', template: 'own target' })
          class OwnTarget { }
          @route({ routes: [{ path: ['overview', 'target'], component: OwnTarget }] })
          @customElement({ name: 'first-layout', template: 'first <au-viewport></au-viewport>' })
          class First {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({ routes: [{ path: ['summary', 'target'], component: OwnTarget }] })
          @customElement({ name: 'second-layout', template: 'second <au-viewport></au-viewport>' })
          class Second {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({ routes: [{ id: 'target', path: 'goal', component: Target }, { path: 'first', component: First }, { path: 'second', component: Second }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const app = await open(App);
          const fromFirst = routeOfParent('target', 'goal', 'app-root', 'app-root/first-layout', '', thePath('/goal'));
          const fromSecond = routeOfParent('target', 'goal', 'app-root', 'app-root/second-layout', '', thePath('/goal'));
          const generate = async (path: string, layout: string) => {
            assert.strictEqual(await app.router.load(path), true);
            assert.strictEqual(await app.vm<{ contextRouter: IContextRouter }>(layout).contextRouter.generatePath({ route: 'target' }), urlOf('goal'));
          };

          await generate('first/overview', 'first-layout');
          assert.deepStrictEqual(app.log, [fromFirst]);
          await generate('second/summary', 'second-layout');
          assert.deepStrictEqual(app.log, [fromFirst, fromSecond]);

          // Each routing context has said it now, and neither says it again.
          await generate('first/overview', 'first-layout');
          await generate('second/summary', 'second-layout');
          assert.deepStrictEqual(app.log, [fromFirst, fromSecond]);
        });

        it('AUR3416 gives the route path with params for a route of the parent that has a parameter, and both spellings work', async function () {
          const app = await openAccount();

          assert.strictEqual(await app.account.contextRouter.load({ route: 'member', params: { id: '7' } }), true);
          assert.html.textContent(app.host, 'member 7');
          assert.deepStrictEqual(app.log, [memberFromAccount]);

          assert.strictEqual(await app.router.load('account'), true);
          const account = app.vm<Component>('account-layout');
          assert.strictEqual(await account.contextRouter.load('member'), true);
          assert.html.textContent(app.host, 'account own member');
          assert.strictEqual(await account.contextRouter.load({ path: '/members/:id', params: { id: '8' } }), true);
          assert.html.textContent(app.host, 'member 8');
          assert.deepStrictEqual(app.log, [memberFromAccount]);
        });

        it('AUR3416 gives the route path that the lookup wrote for the route of the parent: of several, the one that takes the values of the call', async function () {
          const app = await openAccount();

          assert.strictEqual(await app.account.contextRouter.load({ route: 'board' }), true);
          assert.html.textContent(app.host, 'board all');
          assert.strictEqual(await app.router.load('account'), true);
          assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load({ route: 'board', params: { tab: 'open' } }), true);
          assert.html.textContent(app.host, 'board open');

          // The two calls get a warning each: they are told to write another path.
          assert.deepStrictEqual(app.log, [
            routeOfParent('board', 'board', 'app-root', accountPath, written('own-board'), thePath('/board')),
            routeOfParent('board', 'board/:tab', 'app-root', accountPath, written('own-board'), thePathWithValues('/board/:tab', '{ tab: ... }')),
          ]);
        });

        it('AUR3416 gives a path with one ../ for each level between the component and the parent that has the route', async function () {
          @customElement({ name: 'target-page', template: 'target' })
          class Target { }
          @customElement({ name: 'own-target', template: 'own target' })
          class OwnTarget { }
          @route({ routes: [{ path: ['notes', 'target'], component: OwnTarget }] })
          @customElement({ name: 'inner-layout', template: 'inner <au-viewport></au-viewport>' })
          class Inner {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({ routes: [{ path: 'inner', component: Inner }] })
          @customElement({ name: 'middle-layout', template: 'middle <au-viewport></au-viewport>' })
          class Middle { }
          @route({ routes: [{ id: 'target', path: 'goal', component: Target }, { path: 'middle', component: Middle }] })
          @customElement({ name: 'outer-layout', template: 'outer <au-viewport></au-viewport>' })
          class Outer { }
          @route({ routes: [{ path: 'outer', component: Outer }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const app = await open(App);
          const innerPath = 'app-root/outer-layout/middle-layout/inner-layout';
          const expected = routeOfParent('target', 'goal', 'app-root/outer-layout', innerPath, '', thePath('../../goal'));
          assert.strictEqual(await app.router.load('outer/middle/inner/notes'), true);
          assert.html.textContent(app.host, 'outer middle inner own target');

          assert.strictEqual(await app.vm<Component>('inner-layout').contextRouter.load({ route: 'target' }), true);
          assert.html.textContent(app.host, 'outer target');
          assert.deepStrictEqual(app.log, [expected]);

          // The path that the warning gives leads to the same route.
          assert.strictEqual(await app.router.load('outer/middle/inner/notes'), true);
          assert.strictEqual(await app.vm<Component>('inner-layout').contextRouter.load('../../goal'), true);
          assert.html.textContent(app.host, 'outer target');
          assert.deepStrictEqual(app.log, [expected]);
        });

        it('AUR3416 is written where the parent has the route id by the first route path of its route, and the component has the text as a later route path', async function () {
          const app = await openAccount();

          assert.strictEqual(await app.account.contextRouter.load({ route: 'help' }), true);
          assert.html.textContent(app.host, 'help');
          assert.deepStrictEqual(app.log, [helpFromAccount]);

          assert.strictEqual(await app.router.load('account'), true);
          assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load('help'), true);
          assert.html.textContent(app.host, 'account own help');
          assert.deepStrictEqual(app.log, [helpFromAccount]);
        });

        it('AUR3416 is written with useEagerLoading as well', async function () {
          @customElement({ name: 'me-page', template: 'me' })
          class Me { }
          @customElement({ name: 'own-profile', template: 'own profile' })
          class OwnProfile { }
          @route({ routes: [{ path: ['overview', 'profile'], component: OwnProfile }] })
          @customElement({ name: 'account-layout', template: 'account <au-viewport></au-viewport>' })
          class Account {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @route({ routes: [{ id: 'profile', path: 'me', component: Me }, { path: 'account', component: Account }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const app = await open(App, { useEagerLoading: true });
          assert.strictEqual(await app.router.load('account/overview'), true);
          assert.html.textContent(app.host, 'account own profile');

          assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load({ route: 'profile' }), true);
          assert.html.textContent(app.host, 'me');
          assert.deepStrictEqual(app.log, [routeOfParent('profile', 'me', 'app-root', accountPath, '', thePath('/me'))]);
        });

        describe('what the warning is not written for', function () {
          it('a route id that names a route of the component itself', async function () {
            const app = await openAccount();

            assert.strictEqual(await app.account.contextRouter.load({ route: 'devices' }), true);
            assert.html.textContent(app.host, 'account device list');
            assert.strictEqual(await app.account.contextRouter.load({ route: 'own-member' }), true);
            assert.html.textContent(app.host, 'account own member');
            // A route without a route id of its own has its first route path as its route id.
            assert.strictEqual(await app.account.contextRouter.load({ route: 'security' }), true);
            assert.html.textContent(app.host, 'account security own devices');
            assert.deepStrictEqual(app.log, []);
          });

          it('an empty route id: there is no path to write in its place', async function () {
            @customElement({ name: 'start-page', template: 'start' })
            class Start { }
            @customElement({ name: 'area-home', template: 'area home' })
            class AreaHome { }
            // The route with the empty route path has a route id that is written, so the empty text names no route here.
            @route({ routes: [{ id: 'area-home', path: '', component: AreaHome }] })
            @customElement({ name: 'area-layout', template: 'area <au-viewport></au-viewport>' })
            class Area {
              public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            }
            @route({ routes: [{ path: ['', 'start'], component: Start }, { path: 'area', component: Area }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class App { }

            const app = await open(App);
            assert.strictEqual(await app.router.load('area'), true);
            assert.html.textContent(app.host, 'area area home');

            // The start page of the root has the empty text as its route id, because nobody wrote one.
            assert.strictEqual(await app.vm<Component>('area-layout').contextRouter.load({ route: '' }), true);
            assert.html.textContent(app.host, 'start');
            assert.deepStrictEqual(app.log, []);
          });

          it('a route id of a parent where the component has no route with that route path, also where a routing context between the two has one', async function () {
            const app = await openSecurity();

            // The account, between the security layout and the root, has the route path 'profile'.
            assert.strictEqual(await app.security.contextRouter.load({ route: 'profile' }), true);
            assert.html.textContent(app.host, 'me');
            assert.strictEqual(await app.router.load('account/security'), true);
            assert.strictEqual(await app.vm<Component>('security-layout').contextRouter.load({ route: 'member', params: { id: '7' } }), true);
            assert.html.textContent(app.host, 'member 7');
            assert.deepStrictEqual(app.log, []);
          });

          it('a route id that is a route path with a parameter: such a path is no spelling for the route of the component', async function () {
            const app = await openAccount();

            // The route of the root has the route path for its route id, because nobody wrote one.
            assert.strictEqual(await app.account.contextRouter.load({ route: 'items/:id', params: { id: '1' } }), true);
            assert.html.textContent(app.host, 'item 1');
            assert.deepStrictEqual(app.log, []);
          });

          it('a component that names a route of a parent: it has no text that could be a route path', async function () {
            const { App, Me } = createSite();
            const app = await open(App);
            assert.strictEqual(await app.router.load('account'), true);

            assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load({ route: Me }), true);
            assert.html.textContent(app.host, 'me');
            assert.deepStrictEqual(app.log, []);
          });

          it('a route id that IRouter is given without a context: its lookup starts at the root, where the route is', async function () {
            const app = await openAccount();

            assert.strictEqual(await app.account.router.load({ route: 'profile' }), true);
            assert.html.textContent(app.host, 'me');
            assert.strictEqual(await app.router.generatePath({ route: 'profile' }), urlOf('me'));
            assert.deepStrictEqual(app.log, []);
          });

          it('a path with that text, which opens the route of the component', async function () {
            const app = await openAccount({ accountLinks: '<a load="profile"></a>' });

            assert.strictEqual(app.link('account-layout a').getAttribute('href')!.endsWith(hrefOf('account/profile')), true, 'the href');
            assert.strictEqual(await app.account.contextRouter.load('profile'), true);
            assert.html.textContent(app.host, 'account own profile');
            assert.strictEqual(app.current.url, urlOf('account/profile'));
            assert.deepStrictEqual(app.log, []);
          });

          it('isActive, however often it is asked: in a getter that a template reads, and in a loop', async function () {
            const app = await openAccount({ accountLinks: '<span class.bind="profileIsActive ? \'active\' : \'idle\'"></span>' });
            const { account } = app;
            assert.strictEqual(app.host.querySelector('account-layout span')!.className.includes('idle'), true, 'the template has read the getter');

            for (let i = 0; i < 100; ++i) assert.strictEqual(account.profileIsActive, false);
            for (let i = 0; i < 100; ++i) assert.strictEqual(app.router.isActive({ route: 'profile' }, account.context), false);
            assert.deepStrictEqual(app.log, []);
          });

          it('instructions that are created at once, for whoever cannot wait for a route', async function () {
            const app = await openAccount();

            app.router.createViewportInstructions({ route: 'profile' }, { context: app.account.context }, null);
            app.account.contextRouter.createViewportInstructions({ route: 'profile' }, null, null);
            assert.deepStrictEqual(app.log, []);

            // Created for a caller that can wait, as load creates them, they get the warning.
            await app.account.contextRouter.createViewportInstructions({ route: 'profile' }, null, null, false, true);
            assert.deepStrictEqual(app.log, [profileFromAccount]);
          });

          it('what a canLoad hook returns: its route id is looked up from the root, wherever the page of the hook is', async function () {
            const app = await openAccount({ guard: () => ({ route: 'profile' }) });

            // The page is a page of the account, which has the route path 'profile'.
            assert.strictEqual(await app.account.contextRouter.load('private'), true);
            assert.html.textContent(app.host, 'me');
            assert.deepStrictEqual(app.log, []);
          });

          it('a link that is looked up again after a navigation, once a module has brought its route id', async function () {
            const { App, Later } = createSite({ accountLinks: '<a load="route: later"></a>' });
            const app = await open(App);
            assert.strictEqual(await app.router.load('account'), true);
            const link = app.link('account-layout a');
            const laterIsDeclared = idChanged('archive', 'app-root', 'archive', 'later');

            // No route has the route id yet: the module that declares it is not loaded.
            assert.strictEqual(link.getAttribute('href'), null);
            assert.strictEqual(app.errors.length, 1, app.errors.join(' | '));
            assert.strictEqual(app.errors[0].includes('AUR3405: No route has the route id \'later\'.'), true, app.errors[0]);
            assert.deepStrictEqual(app.log, []);

            // A path that is generated for the component loads the module, and no navigation has happened yet.
            assert.strictEqual(await app.router.generatePath({ route: Later }), urlOf('archive'));
            assert.strictEqual(link.getAttribute('href'), null, 'the href until a navigation has ended');
            assert.deepStrictEqual(app.log, [laterIsDeclared]);

            // The navigation keeps the layout and its link. The link looks its route id up again, and finds it at the root.
            assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load('device-list'), true);
            assert.strictEqual(link.getAttribute('href')!.endsWith(hrefOf('archive')), true, 'the href after the navigation');
            assert.deepStrictEqual(app.log, [laterIsDeclared], 'nothing is said for that lookup');

            // A call from the same component is told what the link was not.
            assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load({ route: 'later' }), true);
            assert.html.textContent(app.host, 'later');
            assert.deepStrictEqual(app.log, [laterIsDeclared, laterFromAccount]);
            assert.strictEqual(app.errors.length, 1, 'nothing more was logged as an error');
          });

          for (const withLegacyUrlSyntax of [false, true]) {
            it(`a URL that the browser opens the application with${withLegacyUrlSyntax ? ', where LegacyUrlSyntax reads a route id in it' : ''}`, async function () {
              const app = await open(createSite().App, { url: browserUrl('account/profile'), registrations: withLegacyUrlSyntax ? [LegacyUrlSyntax] : [] });

              // A URL starts at the root, and its second segment is looked up in the account alone.
              assert.html.textContent(app.host, 'account own profile');
              assert.deepStrictEqual(app.log, []);
            });
          }
        });
      });

      describe('AUR3417: an instruction object with a key that no instruction object has', function () {
        // `printed` is the value as the warning quotes it.
        for (const [key, value, printed, sentence] of [
          ['parameters', { id: '7' }, '{ id: \'7\' }', valuesGoInParams],
          ['query', { page: '2' }, '{ page: \'2\' }', queryGoesInParams('{ page: \'2\' }')],
          ['queryParams', { page: '2' }, '{ page: \'2\' }', queryGoesInParams('{ page: \'2\' }')],
          ['hash', 'top', '\'top\'', fragmentIsAnOption(true)],
          ['fragment', 'top', '\'top\'', fragmentIsAnOption(false)],
        ] as [key: string, value: unknown, printed: string, sentence: string][]) {
          it(`AUR3417 is written for ${key} in an object that names a route, and says where such a thing goes`, async function () {
            const { host, router, current, log } = await open(createSite().App);
            const instruction = { route: 'list', [key]: value };

            // The key is not read: the navigation is the one of the object without it.
            assert.strictEqual(await router.load(instructionOf(instruction)), true);
            assert.html.textContent(host, 'list');
            assert.strictEqual(current.url, urlOf('entries'));
            assert.deepStrictEqual(log, [notRead(`{ route: 'list', ${key}: ${printed} }`, `'${key}'`, sentence)]);
          });

          it(`AUR3417 is written for ${key} in an object that holds a path, and says where such a thing goes`, async function () {
            const { host, router, current, log } = await open(createSite().App);
            const instruction = { path: 'entries', [key]: value };

            assert.strictEqual(await router.load(instructionOf(instruction)), true);
            assert.html.textContent(host, 'list');
            assert.strictEqual(current.url, urlOf('entries'));
            // An object that holds a path and has no params is taken as it is written, which matters for its parameters.
            assert.deepStrictEqual(log, [notRead(`{ path: 'entries', ${key}: ${printed} }`, `'${key}'`, ...(key === 'parameters' ? [sentence, pathIsTakenAsWritten] : [sentence]))]);
          });
        }

        it('AUR3417 says that a path without params is taken as it is written: its parameter gets the text of its own name', async function () {
          const { host, router, current, log } = await open(createSite().App);
          const instruction = { path: 'members/:id', parameters: { id: 42 } };

          assert.strictEqual(await router.load(instructionOf(instruction)), true);
          assert.html.textContent(host, 'member :id');
          assert.strictEqual(current.url, urlOf('members/:id'));
          assert.deepStrictEqual(log, [notRead('{ path: \'members/:id\', parameters: { id: 42 } }', '\'parameters\'', valuesGoInParams, pathIsTakenAsWritten)]);
        });

        it('AUR3417 does not say that of a path whose object has params next to the key that is not read', async function () {
          const { host, router, log } = await open(createSite().App);
          const instruction = { path: 'members/:id', params: { id: '7' }, parameters: { id: 42 } };

          assert.strictEqual(await router.load(instructionOf(instruction)), true);
          assert.html.textContent(host, 'member 7');
          assert.deepStrictEqual(log, [notRead('{ path: \'members/:id\', params: { id: \'7\' }, parameters: { id: 42 } }', '\'parameters\'', valuesGoInParams)]);
        });

        it('AUR3417 does not say that either where the params of the object has no value: the key alone makes a path take values', async function () {
          const { host, router, log } = await open(createSite().App);
          const instruction = { path: 'entries', params: null, parameters: { page: 2 } };

          assert.strictEqual(await router.load(instructionOf(instruction)), true);
          assert.html.textContent(host, 'list');
          assert.deepStrictEqual(log, [notRead('{ path: \'entries\', params: null, parameters: { page: 2 } }', '\'parameters\'', valuesGoInParams)]);
        });

        it('AUR3417 is not written in front of the error for a path that cannot be read: the path is read first', async function () {
          const { host, router, log } = await open(createSite().App);

          // With the key params, the parameter of the path has to have a value.
          assert.strictEqual(
            await rejection(() => router.load(instructionOf({ path: 'members/:id', params: null, parameters: { id: 42 } }))),
            'AUR3166: Unable to eagerly generate path for the path \'members/:id\'; reasons: No value for the required parameter \'id\' is provided for the path: \'members/:id\'.',
          );
          assert.html.textContent(host, 'start');
          assert.deepStrictEqual(log, []);
        });

        it('AUR3417 is written in front of the error for the value that the route is missing', async function () {
          const { host, router, log } = await open(createSite().App);
          const instruction = { route: 'member', parameters: { id: '7' } };

          assert.strictEqual(
            await rejection(() => router.load(instructionOf(instruction))),
            'AUR3166: Unable to eagerly generate path for the route \'member\'; reasons: No value for the required parameter \'id\' is provided for the path: \'members/:id\'.',
          );
          assert.html.textContent(host, 'start');
          assert.deepStrictEqual(log, [notRead('{ route: \'member\', parameters: { id: \'7\' } }', '\'parameters\'', valuesGoInParams)]);
        });

        it('AUR3417 names every such key of an object once, in one warning, with a sentence for each kind of key', async function () {
          const { host, router, log } = await open(createSite().App);
          const instruction = { fragment: 'b', route: 'list', hash: 'a', queryParams: { page: '2' }, query: { page: '3' }, parameters: { id: '7' } };

          assert.strictEqual(await router.load(instructionOf(instruction)), true);
          assert.html.textContent(host, 'list');
          // The query values are under two keys, which cannot be one object of params without losing one of them.
          assert.deepStrictEqual(log, [
            notRead(
              '{ fragment: \'b\', route: \'list\', hash: \'a\', queryParams: { page: \'2\' }, query: { page: \'3\' }, parameters: { id: \'7\' } }',
              '\'parameters\', \'query\', \'queryParams\', \'hash\', and \'fragment\'',
              valuesGoInParams,
              queryGoesInParams(null),
              fragmentIsAnOption(true),
            ),
          ]);
        });

        it('AUR3417 is written for a key whose value is empty: a text without characters, or an object without keys', async function () {
          const { host, router, log } = await open(createSite().App);
          const instruction = { route: 'list', hash: '', query: {} };

          assert.strictEqual(await router.load(instructionOf(instruction)), true);
          assert.html.textContent(host, 'list');
          assert.deepStrictEqual(log, [notRead('{ route: \'list\', hash: \'\', query: {} }', '\'query\' and \'hash\'', queryGoesInParams('{}'), fragmentIsAnOption(true))]);
        });

        it('AUR3417 is written for an object below an object, in either form', async function () {
          const { host, router, log } = await open(createSite().App);
          const byRoute = { route: 'devices', query: { sort: 'name' } };
          const byPath = { path: 'device-list', hash: 'top' };

          assert.strictEqual(await router.load({ route: 'account', children: [instructionOf(byRoute)] }), true);
          assert.html.textContent(host, 'account device list');
          assert.strictEqual(await router.load('start'), true);
          assert.strictEqual(await router.load({ route: 'account', children: [instructionOf(byPath)] }), true);
          assert.html.textContent(host, 'account device list');

          assert.deepStrictEqual(log, [
            notRead('{ route: \'devices\', query: { sort: \'name\' } }', '\'query\'', queryGoesInParams('{ sort: \'name\' }')),
            notRead('{ path: \'device-list\', hash: \'top\' }', '\'hash\'', fragmentIsAnOption(true)),
          ]);
        });

        it('AUR3417 is written for each object of a call that has such a key: the one above first, then those below it, then the next one', async function () {
          const { router, log } = await open(createSite().App);
          const child = { route: 'devices', fragment: 'top' };
          const first = { route: 'account', query: { tab: 'a' }, children: [child] };
          const second = { path: 'entries', parameters: { id: '7' } };

          // Instructions are created for a caller that can wait, as load creates them. Nothing is navigated to.
          await router.createViewportInstructions([instructionOf(first), instructionOf(second)], null, null, false, true);

          assert.deepStrictEqual(log, [
            notRead('{ route: \'account\', query: { tab: \'a\' }, children: [{ route: \'devices\', fragment: \'top\' }] }', '\'query\'', queryGoesInParams('{ tab: \'a\' }')),
            notRead('{ route: \'devices\', fragment: \'top\' }', '\'fragment\'', fragmentIsAnOption(false)),
            notRead('{ path: \'entries\', parameters: { id: \'7\' } }', '\'parameters\'', valuesGoInParams, pathIsTakenAsWritten),
          ]);
        });

        it('AUR3417 is written for a call from a component, and for each call', async function () {
          const app = await openAccount();
          const instruction = { route: 'devices', query: { sort: 'name' } };

          assert.strictEqual(await app.account.contextRouter.load(instructionOf(instruction)), true);
          assert.html.textContent(app.host, 'account device list');
          assert.strictEqual(await app.account.contextRouter.load('profile'), true);
          assert.strictEqual(await app.account.router.load(instructionOf(instruction), { context: app.account.context }), true);
          assert.html.textContent(app.host, 'account device list');

          const expected = notRead('{ route: \'devices\', query: { sort: \'name\' } }', '\'query\'', queryGoesInParams('{ sort: \'name\' }'));
          assert.deepStrictEqual(app.log, [expected, expected]);
        });

        for (const attr of ['load', 'href']) {
          it(`AUR3417 is written once for a link and the object that it is bound to, and again for another object - <a ${attr}.bind>`, async function () {
            const menuEntry = { route: 'list', query: { page: 2 }, title: 'List', icon: 'list-icon' };
            const app = await open(createSite({ links: `<a ${attr}.bind="target"></a>`, target: menuEntry }).App);
            const expected = notRead('{ route: \'list\', query: { page: 2 }, title: \'List\', icon: \'list-icon\' }', '\'query\'', queryGoesInParams('{ page: 2 }'));

            // The link leads to the route, as it does without the warning.
            assert.strictEqual(app.link('a').getAttribute('href')!.endsWith(hrefOf('entries')), true, 'the href');
            assert.deepStrictEqual(app.log, [expected], 'when the link is bound');

            // After a navigation the link writes its href again, and a click navigates to what the link has.
            assert.strictEqual(await app.router.load('me'), true);
            assert.strictEqual(await app.router.load('start'), true);
            await app.click('a');
            assert.html.textContent(app.host, 'list');
            assert.deepStrictEqual(app.log, [expected], 'after two navigations and a click');

            const other = { route: 'profile', fragment: 'top' };
            app.app<{ target: unknown }>().target = other;
            await app.settled();
            assert.strictEqual(app.link('a').getAttribute('href')!.endsWith(hrefOf('me')), true, 'the href for the other object');
            assert.deepStrictEqual(app.log, [expected, notRead('{ route: \'profile\', fragment: \'top\' }', '\'fragment\'', fragmentIsAnOption(false))]);
          });
        }

        it('AUR3417 is written once for an object, however many links are bound to it, and once more for each object that reads otherwise', async function () {
          const menuEntry = { path: 'entries', queryParams: { page: 2 } };
          const rows = [{ route: 'list', hash: 'a' }, { route: 'list' }, { route: 'list', hash: 'b' }, { route: 'list', hash: 'a' }];
          const app = await open(createSite({
            links: '<a repeat.for="i of 300" load.bind="target.menuEntry"></a><a href.bind="target.menuEntry"></a><a repeat.for="row of target.rows" load.bind="row"></a>',
            target: { menuEntry, rows },
          }).App);

          assert.strictEqual(app.host.querySelectorAll('a').length, 305);
          // Two of the rows read the same, and one has no such key.
          const menuEntryNotRead = notRead('{ path: \'entries\', queryParams: { page: 2 } }', '\'queryParams\'', queryGoesInParams('{ page: 2 }'));
          assert.deepStrictEqual(app.log, [
            menuEntryNotRead,
            notRead('{ route: \'list\', hash: \'a\' }', '\'hash\'', fragmentIsAnOption(true)),
            notRead('{ route: \'list\', hash: \'b\' }', '\'hash\'', fragmentIsAnOption(true)),
          ]);

          // A call with such an object is told all the same.
          assert.strictEqual(await app.router.load(instructionOf(menuEntry)), true);
          assert.strictEqual(app.log.length, 4, app.log.join(' | '));
          assert.strictEqual(app.log[3], menuEntryNotRead);
        });

        it('AUR3417 is written for a link in front of what the link reports: an error is logged as it is without the warning', async function () {
          const target = { route: 'member', parameters: { id: 7 } };
          const app = await open(createSite({ links: '<a load.bind="target"></a>', target }).App);

          assert.strictEqual(app.link('a').getAttribute('href'), null);
          assert.deepStrictEqual(app.log, [notRead('{ route: \'member\', parameters: { id: 7 } }', '\'parameters\'', valuesGoInParams)]);
          // The link has no params, which is what its error says.
          assert.strictEqual(app.errors.length, 1, app.errors.join(' | '));
          assert.strictEqual(app.errors[0].includes('AUR3166: Unable to eagerly generate path for the route \'member\'; reasons: No value for the required parameter \'id\' is provided for the path: \'members/:id\'. The link has no \'params\', and so no value for any parameter.'), true, app.errors[0]);

          // The link says a thing once, and a navigation does not look it up again.
          assert.strictEqual(await app.router.load('me'), true);
          assert.strictEqual(app.log.length, 1, 'the warnings after a navigation');
          assert.strictEqual(app.errors.length, 1, 'the errors after a navigation');
        });

        it('AUR3417 is nothing that a link has reported: what goes wrong for the link after a navigation is still logged', async function () {
          const target = { path: 'devices', query: { sort: 'name' } };
          const app = await open(createSite({ links: '<a load="path.bind: target; context.bind: context"></a>' }).App);
          assert.strictEqual(await app.router.load('account/security'), true);

          // The link is one of the root component, and starts at the security layout.
          const root = app.app<{ target: unknown; context: unknown }>();
          root.context = app.vm<Component>('security-layout').context;
          root.target = target;
          await app.settled();
          assert.strictEqual(app.link('a').getAttribute('href')!.endsWith(hrefOf('account/security/devices')), true, 'the href');
          assert.deepStrictEqual(app.log, [notRead('{ path: \'devices\', query: { sort: \'name\' } }', '\'query\'', queryGoesInParams('{ sort: \'name\' }'))]);
          assert.deepStrictEqual(app.errors, []);

          // The layout goes, and with it the page that the path of the link starts at: its href cannot be written.
          assert.strictEqual(await app.router.load('me'), true);
          assert.strictEqual(app.link('a').getAttribute('href'), null, 'the href without the layout');
          assert.strictEqual(app.errors.length, 1, app.errors.join(' | '));
          assert.strictEqual(app.errors[0].includes('Invalid operation; nodes of the viewport agent are not set.'), true, app.errors[0]);
          assert.strictEqual(app.log.length, 1, 'the warnings after the navigation');
        });

        type SiteApp = Awaited<ReturnType<typeof open>>;
        for (const [who, generate] of [
          ['IRouter.generatePath', ({ router }, instruction) => router.generatePath(instruction)],
          ['generateRootedPath of a routing context', ({ root }, instruction) => root.generateRootedPath(instruction)],
          ['generateRelativePath of a routing context', ({ root }, instruction) => root.generateRelativePath(instruction)],
        ] as [who: string, generate: (app: SiteApp, instruction: NavigationInstruction) => string | Promise<string>][]) {
          it(`AUR3417 is written once for a path that is generated again and again, and once more for an object that reads otherwise - ${who}`, async function () {
            const app = await open(createSite().App);
            const expected = notRead('{ route: \'list\', query: { page: \'2\' } }', '\'query\'', queryGoesInParams('{ page: \'2\' }'));

            // The path is that of the route alone, as it is without the warning. A getter that a template reads
            // creates its object anew each time.
            for (let i = 0; i < 20; ++i) {
              assert.strictEqual(await generate(app, instructionOf({ route: 'list', query: { page: '2' } })), urlOf('entries'));
            }
            assert.deepStrictEqual(app.log, [expected]);

            const other = { route: 'list', query: { page: '3' } };
            assert.strictEqual(await generate(app, instructionOf(other)), urlOf('entries'));
            assert.deepStrictEqual(app.log, [expected, notRead('{ route: \'list\', query: { page: \'3\' } }', '\'query\'', queryGoesInParams('{ page: \'3\' }'))]);
          });
        }

        it('AUR3417 is written for what a canLoad hook returns, each time that the hook returns it: that is a call as well', async function () {
          const redirect = { route: 'login', query: { from: 'guarded' } };
          const { host, router, current, log } = await open(createSite({ guard: () => redirect }).App);
          const expected = notRead('{ route: \'login\', query: { from: \'guarded\' } }', '\'query\'', queryGoesInParams('{ from: \'guarded\' }'));

          // A path generator is told once for an object that reads like this one. The hook is told all the same.
          assert.strictEqual(await router.generatePath(instructionOf({ ...redirect })), urlOf('login'));
          assert.strictEqual(await router.generatePath(instructionOf({ ...redirect })), urlOf('login'));
          assert.deepStrictEqual(log, [expected]);

          for (let i = 0; i < 3; ++i) {
            assert.strictEqual(await router.load('guarded'), true);
            assert.html.textContent(host, 'login');
            assert.strictEqual(current.url, urlOf('login'));
            assert.strictEqual(await router.load('start'), true);
          }
          assert.deepStrictEqual(log, [expected, expected, expected, expected]);
        });

        it('AUR3417 is written for an object whose path is a query-only string, which keeps the page, as for any other object', async function () {
          const { host, router, current, log } = await open(createSite().App);
          const instruction = { path: '?page=2', query: { sort: 'name' } };
          assert.strictEqual(await router.load('entries'), true);

          assert.strictEqual(await router.load(instructionOf(instruction)), true);
          assert.html.textContent(host, 'list');
          assert.strictEqual(current.url, urlOf('entries?page=2'));
          const expected = notRead('{ path: \'?page=2\', query: { sort: \'name\' } }', '\'query\'', queryGoesInParams('{ sort: \'name\' }'));
          assert.deepStrictEqual(log, [expected]);

          // A path that is generated for such an object is the path of the page, with that query. The path
          // generator is told once, and a call each time.
          for (let i = 0; i < 3; ++i) {
            assert.strictEqual(await router.generatePath(instructionOf(instruction)), urlOf('entries?page=2'));
          }
          assert.deepStrictEqual(log, [expected, expected]);
          assert.strictEqual(await router.load(instructionOf(instruction)), true);
          assert.deepStrictEqual(log, [expected, expected, expected]);
        });

        describe('what the warning is not written for', function () {
          it('other keys: an entry of a menu has a title and an icon of its own, and a name', async function () {
            const menuEntry = { route: 'list', title: 'List', icon: 'list-icon', name: 'entries', data: { query: 'all' } };
            const app = await open(createSite({ links: '<a load.bind="target"></a><a href.bind="target"></a>', target: menuEntry }).App);

            assert.strictEqual(await app.router.load(instructionOf(menuEntry)), true);
            assert.html.textContent(app.host, 'list');
            assert.strictEqual(await app.router.load(instructionOf({ path: 'me', title: 'Me', icon: 'me-icon', name: 'profile' })), true);
            assert.html.textContent(app.host, 'me');
            assert.deepStrictEqual(app.log, []);
          });

          it('such a key without a value: nothing stands there that could be left out', async function () {
            const { host, router, log } = await open(createSite().App);

            assert.strictEqual(await router.load(instructionOf({ route: 'list', parameters: void 0, query: null, fragment: void 0 })), true);
            assert.html.textContent(host, 'list');
            assert.strictEqual(await router.load(instructionOf({ path: 'me', queryParams: void 0, hash: null })), true);
            assert.html.textContent(host, 'me');
            assert.deepStrictEqual(log, []);
          });

          it('params, viewport and children, which an instruction object has', async function () {
            const { host, router, current, log } = await open(createSite().App);

            assert.strictEqual(await router.load({ route: 'list', params: { page: '2' }, viewport: 'default' }), true);
            assert.strictEqual(current.url, urlOf('entries?page=2'));
            assert.strictEqual(await router.load({ route: 'account', children: [{ path: 'device-list', params: { sort: 'name' }, viewport: 'default' }] }), true);
            assert.html.textContent(host, 'account device list');
            assert.deepStrictEqual(log, []);
          });

          it('isActive, however often it is asked', async function () {
            const { router, root, log } = await open(createSite().App);
            const instruction = instructionOf({ route: 'list', query: { page: '2' } });

            for (let i = 0; i < 100; ++i) assert.strictEqual(router.isActive(instruction, root), false);
            assert.strictEqual(router.isActive(instructionOf({ path: '?page=2', query: { sort: 'name' } }), root), false);
            assert.deepStrictEqual(log, []);
          });

          it('instructions that are created at once, and instructions that are loaded again', async function () {
            const { host, router, log } = await open(createSite().App);
            const instruction = { route: 'list', query: { page: '2' } };
            const expected = notRead('{ route: \'list\', query: { page: \'2\' } }', '\'query\'', queryGoesInParams('{ page: \'2\' }'));

            router.createViewportInstructions(instructionOf(instruction), null, null);
            assert.deepStrictEqual(log, []);

            // Instructions that were created for a caller that can wait got the warning, and get it once.
            const instructions = await router.createViewportInstructions(instructionOf(instruction), null, null, false, true);
            assert.deepStrictEqual(log, [expected]);
            assert.strictEqual(await router.load(instructions), true);
            assert.html.textContent(host, 'list');
            assert.strictEqual(await router.load('start'), true);
            assert.strictEqual(await router.load(instructions.children), true);
            assert.html.textContent(host, 'list');
            assert.deepStrictEqual(log, [expected]);
          });

          it('an object that is no instruction: its error says what an instruction object is', async function () {
            const { host, router, log } = await open(createSite().App);

            assert.strictEqual(
              (await rejection(() => router.load(instructionOf({ path: 'entries', route: 'list', query: { page: '2' } })))).startsWith('AUR3400: Invalid instruction { path: \'entries\', route: \'list\', query: { page: \'2\' } }:'),
              true,
            );
            assert.html.textContent(host, 'start');
            assert.deepStrictEqual(log, []);
          });

          it('a string, an array of strings, a component, and the URL that the browser opens the application with', async function () {
            const { App, Me } = createSite();
            const { host, router, log } = await open(App, { url: browserUrl('entries?query=a&fragment=b') });
            assert.html.textContent(host, 'list');

            assert.strictEqual(await router.load('me?parameters=1'), true);
            assert.strictEqual(await router.load(['entries']), true);
            assert.strictEqual(await router.load(Me), true);
            assert.html.textContent(host, 'me');
            assert.deepStrictEqual(log, []);
          });
        });
      });

      describe('AUR3180: a route id that is a route path of another route of the same component', function () {
        /** Pages for the route tables of these tests. Each application gets classes of its own. */
        function createPages() {
          @customElement({ name: 'start-page', template: 'start' })
          class Start { }
          @customElement({ name: 'report-list', template: 'report list' })
          class ReportList { }
          @customElement({ name: 'archive-page', template: 'archive' })
          class Archive { }
          @customElement({ name: 'summary-page', template: 'summary' })
          class Summary { }
          // The component declares the route id of its route.
          @route({ id: 'summary' })
          @customElement({ name: 'overview-page', template: 'overview' })
          class Overview { }
          return { Start, ReportList, Archive, Summary, Overview };
        }

        /** An application whose root component has these routes, behind its start page. */
        function createApp(startPage: RouteType, routes: Routeable[], links: string = '') {
          @route({ routes: [{ path: ['', 'start'], component: startPage }, ...routes] })
          @customElement({ name: 'app-root', template: `${links}<au-viewport></au-viewport>` })
          class App { }
          return App;
        }

        const reportsAtRoot = idIsRoutePath('reports', 'report-list', 'app-root');
        const summaryAtRoot = idIsRoutePath('summary', 'overview', 'app-root');

        it('AUR3180 is written when the routes of a component are read, and says what the text opens as a string and as a route id', async function () {
          const { Start, ReportList, Archive } = createPages();
          const { host, router, log } = await open(createApp(Start, [
            { id: 'reports', path: 'report-list', component: ReportList },
            { path: 'reports', component: Archive },
          ]));

          assert.html.textContent(host, 'start');
          assert.deepStrictEqual(log, [reportsAtRoot]);

          // As a string the text is a path, and opens the route with that route path.
          assert.strictEqual(await router.load('reports'), true);
          assert.html.textContent(host, 'archive');
          // Where a route id goes, it opens the route with that route id.
          assert.strictEqual(await router.load({ route: 'reports' }), true);
          assert.html.textContent(host, 'report list');
          assert.deepStrictEqual(log, [reportsAtRoot]);
        });

        it('AUR3180 is written once for the routes of a component, however many links have the text and however often it is navigated to', async function () {
          const { Start, ReportList, Archive } = createPages();
          const { host, router, click, log } = await open(createApp(
            Start,
            [{ id: 'reports', path: 'report-list', component: ReportList }, { path: 'reports', component: Archive }],
            '<a repeat.for="i of 100" load="reports"></a><a repeat.for="i of 100" load="route: reports"></a><a id="by-href" href="reports"></a>',
          ));
          assert.strictEqual(host.querySelectorAll('a').length, 201);

          for (const path of ['reports', 'start', 'report-list', 'start']) assert.strictEqual(await router.load(path), true, path);
          await click('#by-href');
          assert.html.textContent(host, 'archive');
          assert.deepStrictEqual(log, [reportsAtRoot]);
        });

        it('AUR3180 is written for a route id that the component of a route declares, once for the routes of that component', async function () {
          const { Start, Summary, Overview } = createPages();
          const { host, router, log } = await open(createApp(Start, [
            { path: 'overview', component: Overview },
            { path: 'outline', component: Overview },
            { path: 'summary', component: Summary },
          ]));

          assert.deepStrictEqual(log, [summaryAtRoot]);
          assert.strictEqual(await router.load('summary'), true);
          assert.html.textContent(host, 'summary');
          assert.strictEqual(await router.load({ route: 'summary' }), true);
          assert.html.textContent(host, 'overview');
        });

        it('AUR3180 is written for each route id that is a route path of another route, in the order of the routes, and names the first route path of a route', async function () {
          const { Start, ReportList, Archive, Summary, Overview } = createPages();
          const { log } = await open(createApp(Start, [
            { path: ['archive', 'reports'], component: Archive },
            { id: 'reports', path: ['report-list', 'all-reports'], component: ReportList },
            { path: 'overview', component: Overview },
            { id: 'summary-page', path: 'summary', component: Summary },
          ]));

          assert.deepStrictEqual(log, [reportsAtRoot, summaryAtRoot]);
        });

        it('AUR3180 is written for the routes of a component below the root when those are read, and names that routing context', async function () {
          const { Start, ReportList, Archive } = createPages();
          @route({ routes: [{ id: 'reports', path: 'report-list', component: ReportList }, { path: 'reports', component: Archive }] })
          @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
          class Workspace { }
          const { host, router, log } = await open(createApp(Start, [{ path: 'workspace', component: Workspace }]));
          assert.deepStrictEqual(log, [], 'before the workspace is opened');

          assert.strictEqual(await router.load('workspace/reports'), true);
          assert.html.textContent(host, 'workspace archive');
          const expected = idIsRoutePath('reports', 'report-list', 'app-root/workspace-layout');
          assert.deepStrictEqual(log, [expected]);

          // The routes of the workspace are read once, however often it is opened.
          assert.strictEqual(await router.load('start'), true);
          assert.strictEqual(await router.load('workspace/report-list'), true);
          assert.html.textContent(host, 'workspace report list');
          assert.deepStrictEqual(log, [expected]);
        });

        it('AUR3180 is written with useEagerLoading for the routes of every component, when the application starts', async function () {
          const { Start, ReportList, Archive, Summary, Overview } = createPages();
          @route({ routes: [{ path: 'overview', component: Overview }, { path: 'summary', component: Summary }] })
          @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
          class Workspace { }
          const { log } = await open(
            createApp(Start, [
              { id: 'reports', path: 'report-list', component: ReportList },
              { path: 'reports', component: Archive },
              { path: 'workspace', component: Workspace },
            ]),
            { useEagerLoading: true },
          );

          assert.deepStrictEqual(log, [reportsAtRoot, idIsRoutePath('summary', 'overview', 'app-root/workspace-layout')]);
        });

        it('AUR3180 is written for the routes that a getRouteConfig hook gives, when the hook has answered', async function () {
          const { Start, ReportList, Archive } = createPages();
          @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
          class Workspace {
            public getRouteConfig(): IRouteConfig {
              return { routes: [{ id: 'reports', path: 'report-list', component: ReportList }, { path: 'reports', component: Archive }] };
            }
          }
          const { host, router, log } = await open(createApp(Start, [{ path: 'workspace', component: Workspace }]));
          assert.deepStrictEqual(log, []);

          assert.strictEqual(await router.load('workspace/reports'), true);
          assert.html.textContent(host, 'workspace archive');
          assert.deepStrictEqual(log, [idIsRoutePath('reports', 'report-list', 'app-root/workspace-layout')]);
        });

        it('AUR3180 is written for a redirect from the text to another route: the string leads there', async function () {
          const { Start, ReportList, Archive } = createPages();
          const { host, router, log } = await open(createApp(Start, [
            { id: 'reports', path: 'report-list', component: ReportList },
            { path: 'reports', redirectTo: 'archive' },
            { path: 'archive', component: Archive },
          ]));

          assert.deepStrictEqual(log, [reportsAtRoot]);
          assert.strictEqual(await router.load('reports'), true);
          assert.html.textContent(host, 'archive');
        });

        it('AUR3180 is written for a redirect from the text to a path that another route takes, although the route with that route id could take such a path', async function () {
          const { Start, ReportList, Archive } = createPages();
          const { host, router, log } = await open(createApp(Start, [
            { id: 'reports', path: 'report-list/:year', component: ReportList },
            // A route path without a parameter wins over one with a parameter.
            { path: 'report-list/latest', component: Archive },
            { path: 'reports', redirectTo: 'report-list/latest' },
          ]));

          assert.deepStrictEqual(log, [idIsRoutePath('reports', 'report-list/:year', 'app-root', '{ year: ... }')]);
          assert.strictEqual(await router.load('reports'), true);
          assert.html.textContent(host, 'archive');
        });

        describe('a route whose component is not there yet when the routes are read', function () {
          it('AUR3180 is written for a route whose module is on its way, once that module is there', async function () {
            const { Start, ReportList, Archive } = createPages();
            let arrive!: (module: { default: unknown }) => void;
            const module = new Promise<{ default: unknown }>(resolve => { arrive = resolve; });
            // stand-in for `component: import('./report-list')`
            const app = start(createApp(Start, [
              { id: 'reports', path: 'report-list', component: module as unknown as RouteType },
              { path: 'reports', component: Archive },
            ]));

            // The routes are read when the application starts, and the application waits for the module.
            await new Promise(resolve => setTimeout(resolve));
            assert.strictEqual(app.root.routeConfigContext.allResolved === null, false, 'the routes are read, and one of them is waited for');
            assert.deepStrictEqual(app.log, [], 'while the module is on its way');

            arrive({ default: ReportList });
            await app.started;
            assert.html.textContent(app.host, 'start');
            assert.deepStrictEqual(app.log, [reportsAtRoot]);
          });

          it('AUR3180 is written where the other route is the one whose module is on its way, and once for the routes that were there at once', async function () {
            const { Start, ReportList, Archive, Summary, Overview } = createPages();
            const { log } = await open(createApp(Start, [
              { id: 'reports', path: 'report-list', component: ReportList },
              { path: 'reports', component: Promise.resolve({ default: Archive }) as unknown as RouteType },
              { path: 'overview', component: Overview },
              { path: 'summary', component: Summary },
            ]));

            assert.deepStrictEqual(log, [reportsAtRoot, summaryAtRoot]);
          });

          it('AUR3180 is written for a route id that the component of such a module declares', async function () {
            const { Start, Summary, Overview } = createPages();
            const { log } = await open(createApp(Start, [
              { path: 'overview', component: Promise.resolve({ default: Overview }) as unknown as RouteType },
              { path: 'summary', component: Summary },
            ]));

            assert.deepStrictEqual(log, [summaryAtRoot]);
          });

          it('AUR3180 is written for a route that is loaded on demand by the route id of its configuration, and nothing is loaded for it', async function () {
            const { Start, ReportList, Archive } = createPages();
            const imports = { count: 0 };
            const { host, router, log } = await open(createApp(Start, [
              { id: 'reports', path: 'report-list', component: onDemand(ReportList, imports) },
              { path: 'reports', component: onDemand(Archive, imports) },
            ]));

            assert.deepStrictEqual(log, [reportsAtRoot]);
            assert.strictEqual(imports.count, 0, 'modules that were imported for the warning');

            assert.strictEqual(await router.load('reports'), true);
            assert.html.textContent(host, 'archive');
            assert.strictEqual(await router.load({ route: 'reports' }), true);
            assert.html.textContent(host, 'report list');
            assert.deepStrictEqual(log, [reportsAtRoot]);
          });

          it('AUR3180 is not written for a route id that the component of a route declares once it is loaded on demand: the router says then that the route id changed', async function () {
            const { Start, Summary, Overview } = createPages();
            const { host, router, log } = await open(createApp(Start, [
              { path: 'overview', component: onDemand(Overview) },
              { path: 'summary', component: Summary },
            ]));
            assert.deepStrictEqual(log, []);

            assert.strictEqual(await router.load('overview'), true);
            assert.html.textContent(host, 'overview');
            assert.deepStrictEqual(log, [idChanged('overview', 'app-root', 'overview', 'summary')]);
          });
        });

        describe('what the warning is not written for', function () {
          it('a route id that is a route path of its own route, the first one or a later one', async function () {
            const { Start, ReportList, Archive } = createPages();
            const { host, router, log } = await open(createApp(Start, [
              { id: 'reports', path: 'reports', component: ReportList },
              { id: 'archive', path: ['old-reports', 'archive'], component: Archive },
            ]));

            assert.strictEqual(await router.load('archive'), true);
            assert.html.textContent(host, 'archive');
            assert.deepStrictEqual(log, []);
          });

          it('route ids that nobody wrote, and a route id that is no route path', async function () {
            const { Start, ReportList, Archive, Summary } = createPages();
            const { log } = await open(createApp(Start, [
              { path: 'reports', component: ReportList },
              { path: ['archive', 'old-reports'], component: Archive },
              { id: 'totals', path: 'summary', component: Summary },
            ]));

            assert.deepStrictEqual(log, []);
          });

          it('the routes of one component that share the route id which the component declares, where one of them has it as its route path', async function () {
            const { Start, Overview } = createPages();
            const { host, router, log } = await open(createApp(Start, [
              { path: 'overview', component: Overview },
              { path: 'summary', component: Overview },
            ]));

            assert.strictEqual(await router.load('summary'), true);
            assert.html.textContent(host, 'overview');
            assert.deepStrictEqual(log, []);
          });

          it('a redirect from the text to the route that has it as its route id: the string leads to that route', async function () {
            const { Start, ReportList } = createPages();
            const { host, router, current, log } = await open(createApp(Start, [
              { id: 'reports', path: ['report-list', 'all-reports'], component: ReportList },
              { path: 'reports', redirectTo: 'all-reports' },
            ]));

            assert.strictEqual(await router.load('reports'), true);
            assert.html.textContent(host, 'report list');
            assert.strictEqual(current.url, urlOf('all-reports'));
            assert.deepStrictEqual(log, []);
          });

          it('a redirect from the text to a path that the route with that route id takes, at once or through another redirect: the string leads to that route', async function () {
            const { Start, ReportList, Archive } = createPages();
            const { host, router, current, log } = await open(createApp(Start, [
              // The usual way to keep a URL that an earlier version of the router opened by a route id.
              { id: 'reports', path: 'report-list/:year', component: ReportList },
              { path: 'reports', redirectTo: 'report-list/2026' },
              { id: 'archive', path: 'old-reports', component: Archive },
              { path: 'archive', redirectTo: 'past' },
              { path: 'past', redirectTo: 'old-reports' },
            ]));
            assert.deepStrictEqual(log, [], 'when the routes are read');

            assert.strictEqual(await router.load('reports'), true);
            assert.html.textContent(host, 'report list');
            assert.strictEqual(current.url, urlOf('report-list/2026'));
            assert.strictEqual(await router.load('archive'), true);
            assert.html.textContent(host, 'archive');
            assert.strictEqual(current.url, urlOf('old-reports'));
            assert.deepStrictEqual(log, []);
          });

          it('a redirect from the text to the route with that route id below the root, with useEagerLoading as well', async function () {
            for (const useEagerLoading of [false, true]) {
              const { Start, ReportList } = createPages();
              @route({ routes: [{ id: 'reports', path: ['report-list', 'all-reports'], component: ReportList }, { path: 'reports', redirectTo: 'all-reports' }] })
              @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
              class Workspace { }
              const { host, router, log } = await open(createApp(Start, [{ path: 'workspace', component: Workspace }]), { useEagerLoading });

              assert.strictEqual(await router.load('workspace/report-list'), true);
              assert.html.textContent(host, 'workspace report list');
              assert.deepStrictEqual(log, [], `useEagerLoading: ${useEagerLoading}`);
            }
          });
        });
      });

      // What each of the warnings says, as the whole text that a developer reads in the console, and each spelling
      // that a text gives, navigated with as it is printed.
      describe('what the warnings say', function () {
        describe('AUR3416', function () {
          // The route id, the route that it opens, the routing context in which the lookup started with what the route
          // there is known by, and how the path to the route of the parent is written.
          const opensRouteOfParent = (id: string, routePath: string, above: string, at: string, note: string, rest: string) =>
            `AUR3416: The route id '${id}' opens the route with the route path '${routePath}' in '${above}'. '${at}', where the lookup started, has a route with the route path '${id}'${note}; earlier versions of the router opened that route for '${id}'. To open that route, use a path (load="${id}" in a template, '${id}' in code). To keep opening the route in '${above}' without this warning, write the path to it${rest}`;

          it('names the route that the route id opens and the route that earlier versions opened, with a path for each: a route of the root', async function () {
            const app = await openAccount({ accountLinks: '<a id="own" load="profile"></a><a id="above" load="/me"></a>' });
            const expected = opensRouteOfParent('profile', 'me', 'app-root', accountPath, '', ' (load="/me" in a template, \'/me\' in code).');

            assert.strictEqual(await app.account.contextRouter.load({ route: 'profile' }), true);
            assert.html.textContent(app.host, 'me');
            assert.deepStrictEqual(app.log, [expected]);

            // The path opens the route of the account, and the path to the route of the root opens that one.
            const spellings: [navigate: () => unknown, page: string, url: string][] = [
              [() => app.vm<Component>('account-layout').contextRouter.load('profile'), 'account own profile', 'account/profile'],
              [() => app.click('#own'), 'account own profile', 'account/profile'],
              [() => app.vm<Component>('account-layout').contextRouter.load('/me'), 'me', 'me'],
              [() => app.click('#above'), 'me', 'me'],
            ];
            for (const [navigate, page, url] of spellings) {
              assert.strictEqual(await app.router.load('account/security'), true);
              await navigate();
              assert.html.textContent(app.host, page);
              assert.strictEqual(app.current.url, urlOf(url));
            }
            assert.deepStrictEqual(app.log, [expected], 'no spelling is warned about');
          });

          it('says what the route of the component is known by, where somebody wrote a route id for it', async function () {
            const app = await openAccount();

            assert.strictEqual(await app.account.contextRouter.load({ route: 'help' }), true);
            assert.html.textContent(app.host, 'help');
            assert.deepStrictEqual(app.log, [
              opensRouteOfParent('help', 'help', 'app-root', accountPath, ' (its route id is \'own-help\')', ' (load="/help" in a template, \'/help\' in code).'),
            ]);
          });

          it('gives the path to a route that takes values with the values in params, once for all values', async function () {
            const app = await openAccount({ accountLinks: '<a load="path: /members/:id; params.bind: { id: \'5\' }"></a>' });
            const expected = opensRouteOfParent(
              'member',
              'members/:id',
              'app-root',
              accountPath,
              ' (its route id is \'own-member\')',
              ', with the values in \'params\' (load="path: /members/:id; params.bind: { id: ... }" in a template, { path: \'/members/:id\', params: { id: ... } } in code).',
            );

            for (const id of ['7', '8']) {
              assert.strictEqual(await app.router.load('account'), true);
              assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load({ route: 'member', params: { id } }), true);
              assert.html.textContent(app.host, `member ${id}`);
            }
            assert.deepStrictEqual(app.log, [expected]);

            // Both spellings, with a value where the text has its dots.
            assert.strictEqual(await app.router.load('account'), true);
            assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load({ path: '/members/:id', params: { id: '6' } }), true);
            assert.html.textContent(app.host, 'member 6');
            assert.strictEqual(await app.router.load('account'), true);
            await app.click('account-layout a');
            assert.html.textContent(app.host, 'member 5');
            assert.strictEqual(await app.router.load('account'), true);
            assert.strictEqual(await app.vm<Component>('account-layout').contextRouter.load('member'), true);
            assert.html.textContent(app.host, 'account own member');
            assert.deepStrictEqual(app.log, [expected]);
          });

          it('gives the path to a route of a parent that is not the root with ../', async function () {
            const app = await openSecurity();
            const expected = opensRouteOfParent('devices', 'device-list', accountPath, securityPath, '', ' (load="../device-list" in a template, \'../device-list\' in code).');

            assert.strictEqual(await app.security.contextRouter.load({ route: 'devices' }), true);
            assert.html.textContent(app.host, 'account device list');
            assert.deepStrictEqual(app.log, [expected]);

            for (const [path, page] of [['devices', 'account security own devices'], ['../device-list', 'account device list']]) {
              assert.strictEqual(await app.router.load('account/security'), true);
              assert.strictEqual(await app.vm<Component>('security-layout').contextRouter.load(path), true);
              assert.html.textContent(app.host, page);
            }
            assert.deepStrictEqual(app.log, [expected]);
          });

          it('gives the path to a route whose parameters are all optional without those parameters', async function () {
            @customElement({ name: 'board-page', template: 'board ${tab}' })
            class Board {
              public tab: string = '';
              public loading(params: Params): void { this.tab = params.tab ?? 'all'; }
            }
            @customElement({ name: 'own-board', template: 'own board' })
            class OwnBoard { }
            @route({ routes: [{ path: ['overview', 'board'], component: OwnBoard }] })
            @customElement({ name: 'area-layout', template: 'area <au-viewport></au-viewport>' })
            class Area {
              public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            }
            @route({ routes: [{ id: 'board', path: 'board/:tab?', component: Board }, { path: 'area', component: Area }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class App { }

            const app = await open(App);
            assert.strictEqual(await app.router.load('area/overview'), true);
            assert.strictEqual(await app.vm<Component>('area-layout').contextRouter.load({ route: 'board' }), true);
            assert.html.textContent(app.host, 'board all');
            assert.deepStrictEqual(app.log, [
              opensRouteOfParent('board', 'board/:tab?', 'app-root', 'app-root/area-layout', '', ' (load="/board" in a template, \'/board\' in code).'),
            ]);

            assert.strictEqual(await app.router.load('area/overview'), true);
            assert.strictEqual(await app.vm<Component>('area-layout').contextRouter.load('/board'), true);
            assert.html.textContent(app.host, 'board all');
            assert.strictEqual(app.current.url, urlOf('board'));
          });
        });

        describe('AUR3417', function () {
          // The object as source would write it, its keys that are not read, and a sentence for each kind of key.
          const notReadOn = (object: string, keys: string, ...sentences: string[]) =>
            `AUR3417: The instruction object ${object} has ${keys}, which the router does not read on an instruction object. ${sentences.join(' ')}`;
          const withoutParamsAPathIsLiteral = 'Without \'params\', a path is taken as it is written: a segment such as :id gets no value.';
          // With useUrlFragmentHash the text after a # is the route, so a path cannot end with a fragment there.
          const fragmentGoesInAnOption = (hasHash: boolean) =>
            `A fragment${hasHash ? ', which is what \'hash\' holds,' : ''} goes in the 'fragment' option of a call (load(..., { fragment: '...' })).${useHash ? '' : ' Or put it at the end of a path, such as \'faq#top\'.'}`;

          it('says where the values for parameters go; in an object with a path, that the path is literal without params', async function () {
            const { host, router, log } = await open(createSite().App);

            assert.strictEqual(await router.load(instructionOf({ route: 'list', parameters: { id: '7' } })), true);
            assert.strictEqual(await router.load(instructionOf({ path: 'members/:id', parameters: { id: '7' } })), true);
            assert.html.textContent(host, 'member :id');
            assert.deepStrictEqual(log, [
              notReadOn('{ route: \'list\', parameters: { id: \'7\' } }', '\'parameters\'', valuesGoInParams),
              notReadOn('{ path: \'members/:id\', parameters: { id: \'7\' } }', '\'parameters\'', valuesGoInParams, withoutParamsAPathIsLiteral),
            ]);

            // With the values in params, the segment gets its value.
            assert.strictEqual(await router.load({ path: 'members/:id', params: { id: '7' } }), true);
            assert.html.textContent(host, 'member 7');
            assert.strictEqual(log.length, 2);
          });

          it('gives the params that carry the query values, and names the option of a call; both write the query', async function () {
            const { host, router, current, log } = await open(createSite().App);

            assert.strictEqual(await router.load(instructionOf({ route: 'list', query: { page: '2' } })), true);
            assert.strictEqual(current.url, urlOf('entries'));
            assert.deepStrictEqual(log, [notReadOn('{ route: \'list\', query: { page: \'2\' } }', '\'query\'', queryGoesInParams('{ page: \'2\' }'))]);

            assert.strictEqual(await router.load('start'), true);
            assert.strictEqual(await router.load({ route: 'list', params: { page: '2' } }), true);
            assert.html.textContent(host, 'list');
            assert.strictEqual(current.url, urlOf('entries?page=2'));
            assert.strictEqual(await router.load('start'), true);
            assert.strictEqual(await router.load({ route: 'list' }, { queryParams: { page: '2' } }), true);
            assert.strictEqual(current.url, urlOf('entries?page=2'));
            assert.strictEqual(log.length, 1);
          });

          it('gives the query values in one object with the params that the instruction has', async function () {
            const { host, router, current, log } = await open(createSite().App);

            assert.strictEqual(await router.load(instructionOf({ route: 'member', params: { id: '3' }, queryParams: { q: '1' } })), true);
            assert.strictEqual(current.url, urlOf('members/3'));
            assert.deepStrictEqual(log, [
              notReadOn('{ route: \'member\', params: { id: \'3\' }, queryParams: { q: \'1\' } }', '\'queryParams\'', queryGoesInParams('{ id: \'3\', q: \'1\' }')),
            ]);

            assert.strictEqual(await router.load({ route: 'member', params: { id: '3', q: '1' } }), true);
            assert.html.textContent(host, 'member 3');
            assert.strictEqual(current.url, urlOf('members/3?q=1'));
          });

          it('gives no params where what the key holds is no plain object', async function () {
            const { router, log } = await open(createSite().App);

            assert.strictEqual(await router.load(instructionOf({ route: 'list', query: 'page=2' })), true);
            assert.deepStrictEqual(log, [notReadOn('{ route: \'list\', query: \'page=2\' }', '\'query\'', queryGoesInParams(null))]);
          });

          it('says where a fragment goes, and that hash holds one; the option of a call writes it, and so does the end of a path', async function () {
            const { host, router, current, log } = await open(createSite().App);

            assert.strictEqual(await router.load(instructionOf({ route: 'list', hash: 'top' })), true);
            assert.strictEqual(await router.load(instructionOf({ route: 'list', fragment: 'top' })), true);
            assert.strictEqual(current.url, urlOf('entries'));
            assert.deepStrictEqual(log, [
              notReadOn('{ route: \'list\', hash: \'top\' }', '\'hash\'', fragmentGoesInAnOption(true)),
              notReadOn('{ route: \'list\', fragment: \'top\' }', '\'fragment\'', fragmentGoesInAnOption(false)),
            ]);

            assert.strictEqual(await router.load('start'), true);
            assert.strictEqual(await router.load({ route: 'list' }, { fragment: 'top' }), true);
            assert.html.textContent(host, 'list');
            assert.strictEqual(current.url, urlOf('entries#top'));
            if (!useHash) {
              assert.strictEqual(await router.load('start'), true);
              assert.strictEqual(await router.load('entries#top'), true);
              assert.html.textContent(host, 'list');
              assert.strictEqual(current.url, urlOf('entries#top'));
            }
            assert.strictEqual(log.length, 2);
          });

          it('lists the keys as a sentence does, with a sentence for each kind of key', async function () {
            const { router, log } = await open(createSite().App);

            assert.strictEqual(await router.load(instructionOf({ route: 'list', query: {}, hash: '' })), true);
            assert.strictEqual(await router.load(instructionOf({ route: 'list', parameters: { id: '7' }, query: { page: '3' }, queryParams: { sort: 'name' }, hash: 'a', fragment: 'b' })), true);
            assert.deepStrictEqual(log, [
              notReadOn('{ route: \'list\', query: {}, hash: \'\' }', '\'query\' and \'hash\'', queryGoesInParams('{}'), fragmentGoesInAnOption(true)),
              notReadOn(
                '{ route: \'list\', parameters: { id: \'7\' }, query: { page: \'3\' }, queryParams: { sort: \'name\' }, hash: \'a\', fragment: \'b\' }',
                '\'parameters\', \'query\', \'queryParams\', \'hash\', and \'fragment\'',
                valuesGoInParams,
                // What queryParams holds comes after what query holds.
                queryGoesInParams('{ page: \'3\', sort: \'name\' }'),
                fragmentGoesInAnOption(true),
              ),
            ]);
          });

          it('gives no params where a key is in two of the objects: one of the two values would be lost', async function () {
            const { host, router, current, log } = await open(createSite().App);

            assert.strictEqual(await router.load(instructionOf({ route: 'list', query: { page: '3' }, queryParams: { page: '2' } })), true);
            // The value of the query has the key of the parameter: in params it would take the place of that value.
            assert.strictEqual(await router.load(instructionOf({ route: 'member', params: { id: '3' }, query: { id: 'x' } })), true);
            assert.html.textContent(host, 'member 3');
            assert.strictEqual(current.url, urlOf('members/3'));
            assert.deepStrictEqual(log, [
              notReadOn('{ route: \'list\', query: { page: \'3\' }, queryParams: { page: \'2\' } }', '\'query\' and \'queryParams\'', queryGoesInParams(null)),
              notReadOn('{ route: \'member\', params: { id: \'3\' }, query: { id: \'x\' } }', '\'query\'', queryGoesInParams(null)),
            ]);
          });

          it('quotes a component in the object by the name of its class', async function () {
            const { App, Me } = createSite();
            const { host, router, log } = await open(App);

            assert.strictEqual(await router.load(instructionOf({ route: Me, query: { page: '2' } })), true);
            assert.html.textContent(host, 'me');
            assert.deepStrictEqual(log, [notReadOn('{ route: Me, query: { page: \'2\' } }', '\'query\'', queryGoesInParams('{ page: \'2\' }'))]);
          });
        });

        describe('AUR3180', function () {
          @customElement({ name: 'start-page', template: 'start' })
          class Start { }
          @customElement({ name: 'report-list', template: 'report list' })
          class ReportList { }
          @customElement({ name: 'archive-page', template: 'archive' })
          class Archive { }
          @customElement({ name: 'year-page', template: 'year ${year}' })
          class Year {
            public year: string = '';
            public loading(params: Params): void { this.year = params.year!; }
          }

          function createApp(routes: Routeable[], links: string = '') {
            @route({ routes: [{ path: ['', 'start'], component: Start }, ...routes] })
            @customElement({ name: 'app-root', template: `${links}<au-viewport></au-viewport>` })
            class App { }
            return App;
          }

          // The route id, the first route path of its route, the routing context, and how the route id is written in 'route'.
          const idIsAlsoARoutePath = (id: string, routePath: string, at: string, form: string) =>
            `AUR3180: '${id}' is the route id of the route with the route path '${routePath}' in '${at}', and a route path of another route there. As a path, '${id}' opens that other route; in 'route' (${form}), it opens the route with the route path '${routePath}'. So that '${id}' names one route, give the route with the route path '${routePath}' another route id, and use the new one wherever '${id}' is written in 'route'.`;

          it('says what the text opens as a path and in route, and what to change; each of the two opens what the text says', async function () {
            const app = await open(createApp(
              [{ id: 'reports', path: 'report-list', component: ReportList }, { path: 'reports', component: Archive }],
              '<a id="path" load="reports"></a><a id="id" load="route: reports"></a>',
            ));
            const expected = idIsAlsoARoutePath('reports', 'report-list', 'app-root', 'load="route: reports" in a template, { route: \'reports\' } in code');
            assert.deepStrictEqual(app.log, [expected]);

            const spellings: [navigate: () => unknown, page: string][] = [
              [() => app.router.load('reports'), 'archive'],
              [() => app.click('#path'), 'archive'],
              [() => app.router.load({ route: 'reports' }), 'report list'],
              [() => app.click('#id'), 'report list'],
            ];
            for (const [navigate, page] of spellings) {
              assert.strictEqual(await app.router.load('start'), true);
              await navigate();
              assert.html.textContent(app.host, page);
            }
            assert.deepStrictEqual(app.log, [expected]);

            // With another route id for that route, each text names one route, and nothing is said.
            const repaired = await open(createApp([{ id: 'all-reports', path: 'report-list', component: ReportList }, { path: 'reports', component: Archive }]));
            assert.strictEqual(await repaired.router.load({ route: 'all-reports' }), true);
            assert.html.textContent(repaired.host, 'report list');
            assert.strictEqual(await repaired.router.load('reports'), true);
            assert.html.textContent(repaired.host, 'archive');
            assert.deepStrictEqual(repaired.log, []);
          });

          it('writes the route id with params where its route takes values; with a value, it opens that route', async function () {
            const app = await open(createApp(
              [{ id: 'reports', path: 'report-list/:year', component: Year }, { path: 'reports', component: Archive }],
              '<a load="route: reports; params.bind: { year: \'2025\' }"></a>',
            ));
            assert.deepStrictEqual(app.log, [
              idIsAlsoARoutePath('reports', 'report-list/:year', 'app-root', 'load="route: reports; params.bind: { year: ... }" in a template, { route: \'reports\', params: { year: ... } } in code'),
            ]);

            assert.strictEqual(await app.router.load('reports'), true);
            assert.html.textContent(app.host, 'archive');
            assert.strictEqual(await app.router.load({ route: 'reports', params: { year: '2026' } }), true);
            assert.html.textContent(app.host, 'year 2026');
            await app.click('a');
            assert.html.textContent(app.host, 'year 2025');
          });
        });

        describe('AUR3179', function () {
          it('says which route id the route had, which one its component declares, and where to write it; written there, the route has that route id alone', async function () {
            const { App } = createSite();
            const app = await open(App);

            assert.strictEqual(await app.router.load('archive'), true);
            assert.html.textContent(app.host, 'later');
            assert.deepStrictEqual(app.log, [
              'AUR3179: The route with the route path \'archive\' in \'app-root\' had the route id \'archive\' until its component was loaded; the component declares the route id \'later\'. From now on the route answers to both. Write the route id on the route, next to its route path (id: \'later\'), so that the route has only that route id from the start.',
            ]);
            for (const id of ['archive', 'later']) {
              assert.strictEqual(await app.router.load('start'), true);
              assert.strictEqual(await app.router.load({ route: id }), true, id);
              assert.html.textContent(app.host, 'later');
            }

            @route({ id: 'later' })
            @customElement({ name: 'later-page', template: 'later' })
            class Later { }
            @route({ routes: [{ id: 'later', path: 'archive', component: onDemand(Later) }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class Repaired { }
            const repaired = await open(Repaired);

            // Before its component is loaded, the route has the route id that is written on it, and no other.
            assert.strictEqual((await rejection(() => repaired.router.load({ route: 'archive' }))).startsWith('AUR3405:'), true);
            assert.strictEqual(await repaired.router.load({ route: 'later' }), true);
            assert.html.textContent(repaired.host, 'later');
            assert.deepStrictEqual(repaired.log, []);
          });
        });
      });
    });
  }
});
