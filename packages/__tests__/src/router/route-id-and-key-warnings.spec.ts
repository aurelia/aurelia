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
//
// And one thing that it says where the navigation ends as its author meant: a route id is written with a prefix, a
// run of `./` and `../` before it, which is a form that is deprecated (AUR3418).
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

      // A route id is looked up among the routes of the component that asks, and then among those of each parent.
      // Earlier versions of the router took a run of ./ and ../ before a route id for the place where that lookup
      // starts. Such a text is still read like that where it is the first instruction of a call, of a link or of a
      // generated path, and names no route as it is written. A development build says once for a text that the form
      // is deprecated, and what to write in its place.
      describe('AUR3418: a route id that is written with a prefix', function () {
        // The warning as a call from the desk page gets it for the route id 'managers', a route of the team.
        const managersFromDesk = 'AUR3418: The route id \'managers\' is written with a prefix, as \'../managers\'. That form is deprecated. Use the route id alone (load="route: managers" in a template, { route: \'managers\' } in code); the lookup continues to the routes of the parents on its own, and finds \'managers\' in \'app-root/team-layout\'.';
        // The routes that the error for a route id lists, for each of the three components.
        const deskRoutes = '\'app-root/team-layout/desk-page\' (route ids: \'mine\', \'note\', \'desk\')';
        const teamRoutes = '\'app-root/team-layout\' (route ids: \'list\', \'managers\', \'about\', \'note\', \'desk\', \'checked\')';
        const rootRoutes = '\'app-root\' (route ids: \'\', \'help\', \'order\', \'board\', \'about\', \'team\', \'archive\'; 1 route not loaded yet)';

        /** What the tests reach of the team layout: it also has what two of its links are bound to. */
        type TeamComponent = Component & { managersAreShown: boolean; orderParams: Params | undefined };

        // A site of three levels:
        //
        //     app-root          '' and start | help-pages (id help) | orders/:no (id order) | boards/:tab? (id board)
        //                       about-us (id about) | team | archive (on demand; its module says: id later)
        //       team-layout     list | admins (id managers) | about-team (id about) | notes/:no (id note) | desk | checked
        //         desk-page     own (id mine) | drafts/:no (id note) | inner-desk (id desk)
        //
        // Three route ids are given twice: 'about' in the team and at the root, 'note' and 'desk' in the desk page and
        // in the team. The team has a second viewport, named side. The options add markup to the templates, and
        // `guard` is what the canLoad hook of the checked page returns.
        function createTeamSite({ links = '', startLinks = '', teamLinks = '', deskLinks = '', guard = () => true }: {
          links?: string;
          startLinks?: string;
          teamLinks?: string;
          deskLinks?: string;
          guard?: () => unknown;
        } = {}) {
          @customElement({ name: 'start-page', template: `start${startLinks}` })
          class Start {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }
          @customElement({ name: 'help-page', template: 'help' })
          class Help { }
          @customElement({ name: 'order-page', template: 'order ${no}' })
          class Order {
            public no: string = '';
            public loading(params: Params): void { this.no = params.no!; }
          }
          @customElement({ name: 'board-page', template: 'board ${tab}' })
          class Board {
            public tab: string = '';
            public loading(params: Params): void { this.tab = params.tab ?? 'all'; }
          }
          @customElement({ name: 'about-page', template: 'about' })
          class About { }
          @route({ id: 'later' })
          @customElement({ name: 'later-page', template: 'later' })
          class Later { }

          @customElement({ name: 'list-page', template: 'list' })
          class List { }
          @customElement({ name: 'admins-page', template: 'admins' })
          class Admins { }
          @customElement({ name: 'team-about', template: 'about the team' })
          class TeamAbout { }
          @customElement({ name: 'note-page', template: 'note ${no}' })
          class Note {
            public no: string = '';
            public loading(params: Params): void { this.no = params.no!; }
          }
          @customElement({ name: 'checked-page', template: 'checked' })
          class Checked {
            public canLoad(): unknown { return guard(); }
          }

          @customElement({ name: 'own-page', template: 'own' })
          class Own { }
          @customElement({ name: 'draft-page', template: 'draft ${no}' })
          class Draft {
            public no: string = '';
            public loading(params: Params): void { this.no = params.no!; }
          }
          @customElement({ name: 'inner-desk', template: 'inner desk' })
          class InnerDesk { }

          @route({
            routes: [
              { id: 'mine', path: 'own', component: Own },
              { id: 'note', path: 'drafts/:no', component: Draft },
              { id: 'desk', path: 'inner-desk', component: InnerDesk },
            ],
          })
          @customElement({ name: 'desk-page', template: `desk${deskLinks} (<au-viewport></au-viewport>)` })
          class Desk {
            public readonly router: IRouter = resolve(IRouter);
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            public readonly context: IRouteContext = resolve(IRouteContext);
          }

          @route({
            routes: [
              { path: 'list', component: List },
              { id: 'managers', path: 'admins', component: Admins },
              { id: 'about', path: 'about-team', component: TeamAbout },
              { id: 'note', path: 'notes/:no', component: Note },
              { path: 'desk', component: Desk },
              { path: 'checked', component: Checked },
            ],
          })
          @customElement({ name: 'team-layout', template: `team${teamLinks} [<au-viewport></au-viewport>] [<au-viewport name="side" default.bind="null"></au-viewport>]` })
          class Team {
            public readonly router: IRouter = resolve(IRouter);
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            public readonly context: IRouteContext = resolve(IRouteContext);
            /** What a link of the team says of its route: whether that is shown. */
            public managersAreShown: boolean = false;
            /** The values for a link of the team, which are not there when the link is bound. */
            public orderParams: Params | undefined = void 0;
          }

          @route({
            routes: [
              { path: ['', 'start'], component: Start },
              { id: 'help', path: 'help-pages', component: Help },
              { id: 'order', path: 'orders/:no', component: Order },
              { id: 'board', path: 'boards/:tab?', component: Board },
              { id: 'about', path: 'about-us', component: About },
              { path: 'team', component: Team },
              { path: 'archive', component: onDemand(Later) },
            ],
          })
          @customElement({ name: 'app-root', template: `${links}<au-viewport></au-viewport>` })
          class App { }

          return { App, Later };
        }

        /** Opens the site at a page of the team, and gives the components that are shown, each when it is asked for. */
        async function openTeam(path: string, page: string, options?: Parameters<typeof createTeamSite>[0], startOptions?: Parameters<typeof start>[1]) {
          const site = createTeamSite(options);
          const app = await open(site.App, startOptions);
          const show = async (): Promise<void> => {
            assert.strictEqual(await app.router.load(path), true);
            assert.html.textContent(app.host, page);
          };
          await show();
          return {
            ...app,
            Later: site.Later,
            /** Shows the page again that the site was opened at. */
            back: show,
            team: () => app.vm<TeamComponent>('team-layout'),
            desk: () => app.vm<Component>('desk-page'),
          };
        }
        /** Opens the site at the desk page, two levels below the root. */
        const openDesk = (options?: Parameters<typeof createTeamSite>[0], startOptions?: Parameters<typeof start>[1]) =>
          openTeam('team/desk', 'team [desk ()] []', options, startOptions);
        /** Opens the site at the list of the team, one level below the root. */
        const openList = (options?: Parameters<typeof createTeamSite>[0], startOptions?: Parameters<typeof start>[1]) =>
          openTeam('team/list', 'team [list] []', options, startOptions);

        /**
         * Opens a site whose area layout is shown while it still resolves its routes: the module of one of them
         * arrives when the test calls `arrive`. The layout has the route `own` (own-page), and the root has the
         * route `help` (help-pages).
         */
        async function openLateArea() {
          @customElement({ name: 'help-page', template: 'help' })
          class Help { }
          @customElement({ name: 'own-page', template: 'own' })
          class Own { }
          @customElement({ name: 'late-page', template: 'late' })
          class Late { }
          let moduleArrives!: (module: { default: unknown }) => void;
          const module = new Promise<{ default: unknown }>(res => { moduleArrives = res; });
          // stand-in for `component: import('./late-page')`
          @route({ routes: [{ id: 'own', path: 'own-page', component: Own }, { path: 'late', component: module as unknown as RouteType }] })
          @customElement({ name: 'area-layout', template: 'area <au-viewport></au-viewport>' })
          class Area {
            public readonly router: IRouter = resolve(IRouter);
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            public readonly context: IRouteContext = resolve(IRouteContext);
          }
          @route({ routes: [{ id: 'help', path: 'help-pages', component: Help }, { path: 'area', component: Area }] })
          @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
          class App { }

          const app = await open(App);
          const shown = app.router.load('area');
          for (let i = 0; app.host.querySelector('area-layout') === null && i < 100; ++i) await new Promise(res => setTimeout(res));
          const area = () => app.vm<Component>('area-layout');
          assert.strictEqual(area().context.routeConfigContext.allResolved === null, false, 'the layout is there, and its routes are waited for');
          return {
            ...app,
            area,
            /** The module arrives, and the navigation that shows the layout ends. */
            async arrive(): Promise<void> {
              moduleArrives({ default: Late });
              assert.strictEqual(await shown, true);
            },
          };
        }

        it('AUR3418 is written once for the links of a list that name a route of the parent by ../ and its route id: each link has its href, and a click opens the page', async function () {
          @customElement({ name: 'project-page', template: 'project ${id}' })
          class ProjectPage {
            public id: string = '';
            public loading(params: Params): void { this.id = params.id!; }
          }
          // The last link is written as the warning says to write the others, with a value of its own.
          @customElement({
            name: 'projects',
            template: '<a repeat.for="project of projects" load="route: ../project-detail; params.bind: { id: project.id }; active.bind: project.isShown">${project.id}</a>'
              + '<a id="alone" load="route: project-detail; params.bind: { id: \'1\' }"></a>',
          })
          class Projects {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            public readonly projects: { id: string; isShown?: boolean }[] = [{ id: '1' }, { id: '2' }, { id: '3' }];
          }
          @route({ routes: [{ path: 'projects', component: Projects }, { id: 'project-detail', path: 'projects/:id', component: ProjectPage }] })
          @customElement({ name: 'my-app', template: '<au-viewport></au-viewport>' })
          class MyApp { }

          const app = await open(MyApp);
          const expected = 'AUR3418: The route id \'project-detail\' is written with a prefix, as \'../project-detail\'. That form is deprecated. Use the route id alone (load="route: project-detail; params.bind: { id: ... }" in a template, { route: \'project-detail\', params: { id: ... } } in code); the lookup continues to the routes of the parents on its own, and finds \'project-detail\' in \'my-app\'.';
          const showList = async () => {
            assert.strictEqual(await app.router.load('projects'), true);
            return Array.from(app.host.querySelectorAll<HTMLElement>('projects a:not(#alone)'));
          };

          // Each link of the list leads to its project, as the link with the route id alone does.
          let links = await showList();
          assert.deepStrictEqual(links.map(link => link.getAttribute('href')!.endsWith(hrefOf(`projects/${link.textContent}`))), [true, true, true], links.map(link => link.getAttribute('href')).join(' '));
          assert.strictEqual(links[0].getAttribute('href'), app.link('#alone').getAttribute('href'));
          assert.deepStrictEqual(app.vm<Projects>('projects').projects.map(project => project.isShown), [false, false, false], 'no project is shown');
          assert.deepStrictEqual(app.log, [expected], 'one warning for the three links');
          assert.deepStrictEqual(app.errors, []);

          links[1].click();
          await app.settled();
          assert.html.textContent(app.host, 'project 2');
          assert.strictEqual(app.current.url, urlOf('projects/2'));

          // The list comes again, with links of its own, and nothing more is said.
          links = await showList();
          links[2].click();
          await app.settled();
          assert.html.textContent(app.host, 'project 3');
          assert.deepStrictEqual(app.log, [expected]);

          // What the warning says to write, with a value where it has its dots: in the link, and in a call of the list.
          await showList();
          await app.click('#alone');
          assert.html.textContent(app.host, 'project 1');
          assert.strictEqual(app.current.url, urlOf('projects/1'));
          await showList();
          assert.strictEqual(await app.vm<Projects>('projects').contextRouter.load({ route: 'project-detail', params: { id: '3' } }), true);
          assert.html.textContent(app.host, 'project 3');
          assert.strictEqual(app.current.url, urlOf('projects/3'));
          assert.deepStrictEqual(app.log, [expected]);
        });

        describe('what is read', function () {
          // From the desk page, two levels below the root: the text, where its route is, the page and the path that
          // it opens, and the warning.
          const fromTheDesk: [text: string, where: string, page: string, path: string, warning: string][] = [
            [
              '../managers',
              'the route is one of the level above',
              'team [admins] []',
              'team/admins',
              'AUR3418: The route id \'managers\' is written with a prefix, as \'../managers\'. That form is deprecated. Use the route id alone (load="route: managers" in a template, { route: \'managers\' } in code); the lookup continues to the routes of the parents on its own, and finds \'managers\' in \'app-root/team-layout\'.',
            ],
            [
              '../help',
              'only the root has the route, and the lookup goes on from the level above to the root',
              'help',
              'help-pages',
              'AUR3418: The route id \'help\' is written with a prefix, as \'../help\'. That form is deprecated. Use the route id alone (load="route: help" in a template, { route: \'help\' } in code); the lookup continues to the routes of the parents on its own, and finds \'help\' in \'app-root\'.',
            ],
            [
              '../../../help',
              'the prefix leads above the root, and the lookup starts at the root',
              'help',
              'help-pages',
              'AUR3418: The route id \'help\' is written with a prefix, as \'../../../help\'. That form is deprecated. Use the route id alone (load="route: help" in a template, { route: \'help\' } in code); the lookup continues to the routes of the parents on its own, and finds \'help\' in \'app-root\'.',
            ],
            [
              './mine',
              'the route is one of the component itself',
              'team [desk (own)] []',
              'team/desk/own',
              'AUR3418: The route id \'mine\' is written with a prefix, as \'./mine\'. That form is deprecated. Use the route id alone (load="route: mine" in a template, { route: \'mine\' } in code).',
            ],
            [
              './managers',
              './ starts the lookup at the component itself, and it goes on to the level above',
              'team [admins] []',
              'team/admins',
              'AUR3418: The route id \'managers\' is written with a prefix, as \'./managers\'. That form is deprecated. Use the route id alone (load="route: managers" in a template, { route: \'managers\' } in code); the lookup continues to the routes of the parents on its own, and finds \'managers\' in \'app-root/team-layout\'.',
            ],
            [
              './../managers',
              'the prefix has ./ and then ../',
              'team [admins] []',
              'team/admins',
              'AUR3418: The route id \'managers\' is written with a prefix, as \'./../managers\'. That form is deprecated. Use the route id alone (load="route: managers" in a template, { route: \'managers\' } in code); the lookup continues to the routes of the parents on its own, and finds \'managers\' in \'app-root/team-layout\'.',
            ],
          ];
          for (const [text, where, page, path, warning] of fromTheDesk) {
            it(`${text} from two levels below the root, where ${where}: the route opens, as it does for the route id alone`, async function () {
              const id = text.slice(text.lastIndexOf('/') + 1);
              const app = await openDesk({ deskLinks: `<a load="route: ${id}"></a>` });

              assert.strictEqual(await app.desk().contextRouter.load({ route: text }), true);
              assert.html.textContent(app.host, page);
              assert.strictEqual(app.current.url, urlOf(path));
              assert.deepStrictEqual(app.log, [warning]);

              // The route id alone, which the warning says to write, opens the same page from the same place: in a
              // call, and in a link of the desk page.
              await app.back();
              assert.strictEqual(await app.desk().contextRouter.load({ route: id }), true);
              assert.html.textContent(app.host, page);
              assert.strictEqual(app.current.url, urlOf(path));
              await app.back();
              await app.click('desk-page a');
              assert.html.textContent(app.host, page);
              assert.strictEqual(app.current.url, urlOf(path));
              assert.deepStrictEqual(app.log, [warning]);
            });
          }

          for (const key of ['route', 'component'] as const) {
            it(`under the key ${key}, in a call of IRouter that has the component as its context option, and of IContextRouter`, async function () {
              const app = await openDesk();
              const instruction = (key === 'route' ? { route: '../managers' } : { component: '../managers' }) as NavigationInstruction;

              const calls: (() => boolean | Promise<boolean>)[] = [
                () => app.desk().contextRouter.load(instruction),
                () => app.router.load(instruction, { context: app.desk().context }),
                // The component itself names its routing context as well.
                () => app.router.load(instruction, { context: app.desk() as unknown as IRouteContext }),
              ];
              for (const call of calls) {
                await app.back();
                assert.strictEqual(await call(), true);
                assert.html.textContent(app.host, 'team [admins] []');
                assert.strictEqual(app.current.url, urlOf('team/admins'));
              }
              assert.deepStrictEqual(app.log, [managersFromDesk], 'one text, written once');
            });
          }

          it('the routing context in which the route is found is the one of the call, as for the route id alone: a later instruction is looked up there', async function () {
            const app = await openDesk();
            // A URL has no room for the side viewport, which the router says of each navigation that fills it.
            const warnings = () => app.log.filter(line => line.startsWith('AUR3418:'));

            // The first instruction is found in the team, so the second one names a route of the team.
            assert.strictEqual(await app.desk().contextRouter.load([{ route: '../list' }, { route: 'managers', viewport: 'side' }]), true);
            assert.html.textContent(app.host, 'team [list] [admins]');
            assert.deepStrictEqual(warnings(), [
              'AUR3418: The route id \'list\' is written with a prefix, as \'../list\'. That form is deprecated. Use the route id alone (load="route: list" in a template, { route: \'list\' } in code); the lookup continues to the routes of the parents on its own, and finds \'list\' in \'app-root/team-layout\'.',
            ]);

            await app.back();
            assert.strictEqual(await app.desk().contextRouter.load([{ route: 'list' }, { route: 'managers', viewport: 'side' }]), true);
            assert.html.textContent(app.host, 'team [list] [admins]');
            assert.strictEqual(warnings().length, 1);
          });

          it('../ in a call at the application root, which has no parent: the lookup starts at the root', async function () {
            const app = await open(createTeamSite({ links: '<a id="help" load="route: help"></a>' }).App);

            assert.strictEqual(await app.router.load({ route: '../help' }), true);
            assert.html.textContent(app.host, 'help');
            assert.strictEqual(app.current.url, urlOf('help-pages'));
            // The route is found where the call is made, so the warning has nothing to say about the parents.
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'help\' is written with a prefix, as \'../help\'. That form is deprecated. Use the route id alone (load="route: help" in a template, { route: \'help\' } in code).',
            ]);

            // The route id alone opens the same page, in a call at the root and in a link of the root component.
            assert.strictEqual(await app.router.load('start'), true);
            assert.strictEqual(await app.router.load({ route: 'help' }), true);
            assert.html.textContent(app.host, 'help');
            assert.strictEqual(app.current.url, urlOf('help-pages'));
            assert.strictEqual(await app.router.load('start'), true);
            await app.click('#help');
            assert.html.textContent(app.host, 'help');
            assert.strictEqual(app.current.url, urlOf('help-pages'));
            assert.strictEqual(app.log.length, 1);
          });

          it('with useEagerLoading as well: ../ from two levels below the root, for a route of the level above and for a route of the root', async function () {
            const app = await openDesk({}, { useEagerLoading: true });

            assert.strictEqual(await app.desk().contextRouter.load({ route: '../managers' }), true);
            assert.html.textContent(app.host, 'team [admins] []');
            assert.strictEqual(app.current.url, urlOf('team/admins'));
            await app.back();
            assert.strictEqual(await app.desk().contextRouter.load({ route: '../help' }), true);
            assert.html.textContent(app.host, 'help');
            assert.strictEqual(app.current.url, urlOf('help-pages'));
            assert.deepStrictEqual(app.log, [
              managersFromDesk,
              'AUR3418: The route id \'help\' is written with a prefix, as \'../help\'. That form is deprecated. Use the route id alone (load="route: help" in a template, { route: \'help\' } in code); the lookup continues to the routes of the parents on its own, and finds \'help\' in \'app-root\'.',
            ]);

            // The route id alone opens the same pages.
            await app.back();
            assert.strictEqual(await app.desk().contextRouter.load({ route: 'managers' }), true);
            assert.strictEqual(app.current.url, urlOf('team/admins'));
            await app.back();
            assert.strictEqual(await app.desk().contextRouter.load({ route: 'help' }), true);
            assert.strictEqual(app.current.url, urlOf('help-pages'));
            assert.strictEqual(app.log.length, 2);
          });

          it('with LegacyUrlSyntax registered as well: the route opens, and a link has its href', async function () {
            const app = await openDesk({ deskLinks: '<a id="prefix" load="route: ../managers"></a><a id="alone" load="route: managers"></a>' }, { registrations: [LegacyUrlSyntax] });
            assert.strictEqual(app.link('#prefix').getAttribute('href')!.endsWith(hrefOf('team/admins')), true, app.link('#prefix').getAttribute('href')!);
            assert.strictEqual(app.link('#prefix').getAttribute('href'), app.link('#alone').getAttribute('href'));

            assert.strictEqual(await app.desk().contextRouter.load({ route: '../managers' }), true);
            assert.html.textContent(app.host, 'team [admins] []');
            assert.strictEqual(app.current.url, urlOf('team/admins'));
            assert.deepStrictEqual(app.log, [managersFromDesk]);

            // The route id alone opens the same page, in a call and in a link.
            await app.back();
            assert.strictEqual(await app.desk().contextRouter.load({ route: 'managers' }), true);
            assert.strictEqual(app.current.url, urlOf('team/admins'));
            await app.back();
            await app.click('#alone');
            assert.html.textContent(app.host, 'team [admins] []');
            assert.strictEqual(app.current.url, urlOf('team/admins'));
            assert.deepStrictEqual(app.log, [managersFromDesk]);
          });

          it('a route id that itself starts with ../ names its route as it is written, and no warning is written', async function () {
            @customElement({ name: 'written-page', template: 'as written' })
            class Written { }
            @customElement({ name: 'behind-page', template: 'behind the prefix' })
            class Behind { }
            @customElement({ name: 'list-page', template: 'list' })
            class List { }
            @route({ routes: [{ path: 'list', component: List }] })
            @customElement({ name: 'area-layout', template: 'area <au-viewport></au-viewport>' })
            class Area {
              public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            }
            // The first route has the whole text as its route id, and the second one has what follows the ../ in it.
            @route({ routes: [{ id: '../up', path: 'written', component: Written }, { id: 'up', path: 'behind', component: Behind }, { path: 'area', component: Area }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class App { }

            const app = await open(App);
            assert.strictEqual(await app.router.load('area/list'), true);

            // The text is looked up as it is written first, from the layout on to the root.
            assert.strictEqual(await app.vm<Component>('area-layout').contextRouter.load({ route: '../up' }), true);
            assert.html.textContent(app.host, 'as written');
            assert.strictEqual(app.current.url, urlOf('written'));
            assert.deepStrictEqual(app.log, []);
          });

          it('while the component still resolves its routes, whoever cannot wait gets no route for such a text, as for any route id, and whoever waits gets the route', async function () {
            const app = await openLateArea();

            // The text as it is written is looked up first, and the layout may turn out to have a route with that
            // route id. Until that is known, nothing is looked up after the prefix.
            assert.strictEqual(app.area().contextRouter.createViewportInstructions({ route: '../help' }, null, null).children[0].recognizedRoute, null);
            assert.strictEqual(app.area().contextRouter.createViewportInstructions({ route: 'help' }, null, null).children[0].recognizedRoute, null);

            // A call waits for the routes, and then finds the route of the root.
            const waiting = app.area().contextRouter.load({ route: '../help' });
            await app.arrive();
            assert.strictEqual(await waiting, true);
            await app.settled();
            assert.html.textContent(app.host, 'help');
            assert.strictEqual(app.current.url, urlOf('help-pages'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'help\' is written with a prefix, as \'../help\'. That form is deprecated. Use the route id alone (load="route: help" in a template, { route: \'help\' } in code); the lookup continues to the routes of the parents on its own, and finds \'help\' in \'app-root\'.',
            ]);

            // The route id alone opens the same page from the layout.
            assert.strictEqual(await app.router.load('area'), true);
            assert.strictEqual(await app.area().contextRouter.load({ route: 'help' }), true);
            assert.html.textContent(app.host, 'help');
            assert.strictEqual(app.log.length, 1);
          });

          it('a route that takes a value which the instruction does not have: the error of the route id alone, and no warning', async function () {
            const app = await openList();
            const valueIsMissing = 'AUR3166: Unable to eagerly generate path for the route \'order\'; reasons: No value for the required parameter \'no\' is provided for the path: \'orders/:no\'.';

            assert.strictEqual(await rejection(() => app.team().contextRouter.load({ route: '../order' })), valueIsMissing);
            assert.strictEqual(await rejection(() => app.team().contextRouter.load({ route: 'order' })), valueIsMissing);
            assert.html.textContent(app.host, 'team [list] []');
            assert.deepStrictEqual(app.log, []);
            assert.deepStrictEqual(app.errors, []);
          });

          it('a link whose values are not there yet has no href and says nothing; with the values it has its href, and the warning is written', async function () {
            const app = await openList({ teamLinks: '<a load="route: ../order; params.bind: orderParams"></a>' });
            const link = app.link('team-layout a');

            assert.strictEqual(link.getAttribute('href'), null);
            assert.deepStrictEqual(app.log, []);
            assert.deepStrictEqual(app.errors, []);

            app.team().orderParams = { no: '7' };
            await app.settled();
            assert.strictEqual(link.getAttribute('href')!.endsWith(hrefOf('orders/7')), true, link.getAttribute('href')!);
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'order\' is written with a prefix, as \'../order\'. That form is deprecated. Use the route id alone (load="route: order; params.bind: { no: ... }" in a template, { route: \'order\', params: { no: ... } } in code); the lookup continues to the routes of the parents on its own, and finds \'order\' in \'app-root\'.',
            ]);
            assert.deepStrictEqual(app.errors, []);
          });
        });

        describe('what the warning says to write', function () {
          it('the route id alone has a place for each value that its route path takes, and the warning is written once for all values', async function () {
            const app = await openList({ teamLinks: '<a load="route: order; params.bind: { no: \'7\' }"></a>' });
            const expected = 'AUR3418: The route id \'order\' is written with a prefix, as \'../order\'. That form is deprecated. Use the route id alone (load="route: order; params.bind: { no: ... }" in a template, { route: \'order\', params: { no: ... } } in code); the lookup continues to the routes of the parents on its own, and finds \'order\' in \'app-root\'.';

            for (const no of ['7', '8']) {
              await app.back();
              assert.strictEqual(await app.team().contextRouter.load({ route: '../order', params: { no } }), true);
              assert.html.textContent(app.host, `order ${no}`);
              assert.strictEqual(app.current.url, urlOf(`orders/${no}`));
            }
            assert.deepStrictEqual(app.log, [expected]);

            // Both forms, with a value where the text has its dots, open what the text with the prefix opens.
            await app.back();
            assert.strictEqual(await app.team().contextRouter.load({ route: 'order', params: { no: '7' } }), true);
            assert.strictEqual(app.current.url, urlOf('orders/7'));
            await app.back();
            await app.click('team-layout a');
            assert.html.textContent(app.host, 'order 7');
            assert.strictEqual(app.current.url, urlOf('orders/7'));
            assert.deepStrictEqual(app.log, [expected]);
          });

          it('the route id alone has a place for each key of the params of the instruction as well, after the values that the route path takes: what no parameter takes goes into the query', async function () {
            const app = await openList({ teamLinks: '<a load="route: order; params.bind: { no: \'7\', tab: \'notes\' }"></a>' });

            assert.strictEqual(await app.team().contextRouter.load({ route: '../order', params: { tab: 'notes', no: '7' } }), true);
            assert.html.textContent(app.host, 'order 7');
            assert.strictEqual(app.current.url, urlOf('orders/7?tab=notes'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'order\' is written with a prefix, as \'../order\'. That form is deprecated. Use the route id alone (load="route: order; params.bind: { no: ..., tab: ... }" in a template, { route: \'order\', params: { no: ..., tab: ... } } in code); the lookup continues to the routes of the parents on its own, and finds \'order\' in \'app-root\'.',
            ]);

            await app.back();
            assert.strictEqual(await app.team().contextRouter.load({ route: 'order', params: { no: '7', tab: 'notes' } }), true);
            assert.strictEqual(app.current.url, urlOf('orders/7?tab=notes'));
            await app.back();
            await app.click('team-layout a');
            assert.html.textContent(app.host, 'order 7');
            assert.strictEqual(app.current.url, urlOf('orders/7?tab=notes'));
          });

          it('the route id alone has a place for the value of an optional parameter that the params of the instruction have a key for', async function () {
            const app = await openList({ teamLinks: '<a id="value" load="route: board; params.bind: { tab: \'open\' }"></a><a id="plain" load="route: board"></a>' });

            assert.strictEqual(await app.team().contextRouter.load({ route: '../board', params: { tab: 'open' } }), true);
            assert.html.textContent(app.host, 'board open');
            assert.strictEqual(app.current.url, urlOf('boards/open'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'board\' is written with a prefix, as \'../board\'. That form is deprecated. Use the route id alone (load="route: board; params.bind: { tab: ... }" in a template, { route: \'board\', params: { tab: ... } } in code); the lookup continues to the routes of the parents on its own, and finds \'board\' in \'app-root\'.',
            ]);

            await app.back();
            assert.strictEqual(await app.team().contextRouter.load({ route: 'board', params: { tab: 'open' } }), true);
            assert.strictEqual(app.current.url, urlOf('boards/open'));
            await app.back();
            await app.click('#value');
            assert.html.textContent(app.host, 'board open');
            assert.strictEqual(app.current.url, urlOf('boards/open'));

            // Without params, the instruction opens the route without a value, and so does the route id alone.
            await app.back();
            assert.strictEqual(await app.team().contextRouter.load({ route: '../board' }), true);
            assert.html.textContent(app.host, 'board all');
            assert.strictEqual(app.current.url, urlOf('boards'));
            assert.strictEqual(app.log[1], 'AUR3418: The route id \'board\' is written with a prefix, as \'../board\'. That form is deprecated. Use the route id alone (load="route: board" in a template, { route: \'board\' } in code); the lookup continues to the routes of the parents on its own, and finds \'board\' in \'app-root\'.');
            await app.back();
            assert.strictEqual(await app.team().contextRouter.load({ route: 'board' }), true);
            assert.strictEqual(app.current.url, urlOf('boards'));
            await app.back();
            await app.click('#plain');
            assert.html.textContent(app.host, 'board all');
            assert.strictEqual(app.current.url, urlOf('boards'));
            assert.strictEqual(app.log.length, 2);
          });

          it('for an instruction that names a viewport, the route id alone is an object with the viewport, which a template binds to the attribute', async function () {
            const app = await openDesk({ deskLinks: '<a load.bind="{ route: \'managers\', viewport: \'side\' }"></a>' });
            // A URL has no room for the side viewport, which the router says of each navigation that fills it.
            const warnings = () => app.log.filter(line => line.startsWith('AUR3418:'));

            assert.strictEqual(await app.desk().contextRouter.load({ route: '../managers', viewport: 'side' }), true);
            assert.html.textContent(app.host, 'team [] [admins]');
            assert.deepStrictEqual(warnings(), [
              'AUR3418: The route id \'managers\' is written with a prefix, as \'../managers\'. That form is deprecated. Use the route id alone (load.bind="{ route: \'managers\', viewport: \'side\' }" in a template, { route: \'managers\', viewport: \'side\' } in code); the lookup continues to the routes of the parents on its own, and finds \'managers\' in \'app-root/team-layout\'.',
            ]);
            const url = app.current.url;

            // Both forms open the page in the side viewport, as the text with the prefix does.
            await app.back();
            assert.strictEqual(await app.desk().contextRouter.load({ route: 'managers', viewport: 'side' }), true);
            assert.html.textContent(app.host, 'team [] [admins]');
            assert.strictEqual(app.current.url, url);
            await app.back();
            await app.click('desk-page a');
            assert.html.textContent(app.host, 'team [] [admins]');
            assert.strictEqual(app.current.url, url);
            assert.strictEqual(warnings().length, 1);
          });

          it('for an instruction with children, the route id alone is an object with a place for the children', async function () {
            const app = await open(createTeamSite({ startLinks: '<a load.bind="{ route: \'team\', children: [{ route: \'managers\' }] }"></a>' }).App);
            assert.html.textContent(app.host, 'start');
            const start = () => app.vm<{ contextRouter: IContextRouter }>('start-page');

            // The start page is a page of the root, and the team is a route of the root.
            assert.strictEqual(await start().contextRouter.load({ route: '../team', children: [{ route: 'managers' }] }), true);
            assert.html.textContent(app.host, 'team [admins] []');
            assert.strictEqual(app.current.url, urlOf('team/admins'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'team\' is written with a prefix, as \'../team\'. That form is deprecated. Use the route id alone (load.bind="{ route: \'team\', children: [ ... ] }" in a template, { route: \'team\', children: [ ... ] } in code); the lookup continues to the routes of the parents on its own, and finds \'team\' in \'app-root\'.',
            ]);

            // Both forms, with the children of the instruction where the text has its dots.
            assert.strictEqual(await app.router.load('start'), true);
            assert.strictEqual(await start().contextRouter.load({ route: 'team', children: [{ route: 'managers' }] }), true);
            assert.html.textContent(app.host, 'team [admins] []');
            assert.strictEqual(app.current.url, urlOf('team/admins'));
            assert.strictEqual(await app.router.load('start'), true);
            await app.click('start-page a');
            assert.html.textContent(app.host, 'team [admins] []');
            assert.strictEqual(app.current.url, urlOf('team/admins'));
            assert.strictEqual(app.log.length, 1);
          });

          it('where a nearer component has a route with the same route id, the route id alone would open that route: the warning gives the path to the route that the text opens', async function () {
            const app = await openList({ teamLinks: '<a load="/about-us"></a>' });

            // The team and the root each have a route with the route id 'about'. The prefix starts the lookup at the root.
            assert.strictEqual(await app.team().contextRouter.load({ route: '../about' }), true);
            assert.html.textContent(app.host, 'about');
            assert.strictEqual(app.current.url, urlOf('about-us'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'about\' is written with a prefix, as \'../about\'. That form is deprecated. Without the prefix, \'about\' opens the route in \'app-root/team-layout\'. To keep opening the route in \'app-root\', use a path (load="/about-us" in a template, \'/about-us\' in code).',
            ]);

            // The path opens the route of the root, in code and in a link, and the route id alone the one of the team.
            await app.back();
            assert.strictEqual(await app.team().contextRouter.load('/about-us'), true);
            assert.html.textContent(app.host, 'about');
            assert.strictEqual(app.current.url, urlOf('about-us'));
            await app.back();
            await app.click('team-layout a');
            assert.html.textContent(app.host, 'about');
            assert.strictEqual(app.current.url, urlOf('about-us'));
            await app.back();
            assert.strictEqual(await app.team().contextRouter.load({ route: 'about' }), true);
            assert.html.textContent(app.host, 'team [about the team] []');
            assert.strictEqual(app.current.url, urlOf('team/about-team'));
            assert.strictEqual(app.log.length, 1);
          });

          /**
           * Opens a site whose root has the route with the route id 'report' (reports), and a team layout below it.
           * `teamRoutes` gives the routes that the team has next to its list, from the pages that it can show: the
           * last of them declares the route id 'report' itself.
           */
          async function openReports(teamRoutes: (pages: Record<'Weekly' | 'Monthly' | 'OwnReport', RouteType>) => Routeable[]) {
            @customElement({ name: 'reports-page', template: 'all reports' })
            class Reports { }
            @customElement({ name: 'list-page', template: 'list' })
            class List { }
            @customElement({ name: 'weekly-page', template: 'weekly' })
            class Weekly { }
            @customElement({ name: 'monthly-page', template: 'monthly' })
            class Monthly { }
            @route({ id: 'report' })
            @customElement({ name: 'own-report', template: 'own report' })
            class OwnReport { }
            @route({ routes: [{ path: 'list', component: List }, ...teamRoutes({ Weekly, Monthly, OwnReport })] })
            @customElement({ name: 'team-layout', template: 'team <a load="/reports"></a><au-viewport></au-viewport>' })
            class Team {
              public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            }
            @route({ routes: [{ id: 'report', path: 'reports', component: Reports }, { path: 'team', component: Team }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
            class App { }

            const app = await open(App);
            return {
              ...app,
              /** Shows the list of the team, and gives the router of the team layout. */
              async team(): Promise<IContextRouter> {
                assert.strictEqual(await app.router.load('team/list'), true);
                assert.html.textContent(app.host, 'team list');
                return app.vm<{ contextRouter: IContextRouter }>('team-layout').contextRouter;
              },
            };
          }

          it('where a nearer component has two routes with that route id, the route id alone opens neither of them: the warning gives the path to the route that the text opens, and names no route for the route id alone', async function () {
            const app = await openReports(({ Weekly, Monthly }) => [{ id: 'report', path: 'weekly', component: Weekly }, { id: 'report', path: 'monthly', component: Monthly }]);

            // The prefix starts the lookup at the root, so the two routes of the team are not asked for the route id.
            assert.strictEqual(await (await app.team()).load({ route: '../report' }), true);
            assert.html.textContent(app.host, 'all reports');
            assert.strictEqual(app.current.url, urlOf('reports'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'report\' is written with a prefix, as \'../report\'. That form is deprecated. To keep opening the route in \'app-root\', use a path (load="/reports" in a template, \'/reports\' in code).',
            ]);

            // The path opens that route, in code and in a link.
            assert.strictEqual(await (await app.team()).load('/reports'), true);
            assert.html.textContent(app.host, 'all reports');
            assert.strictEqual(app.current.url, urlOf('reports'));
            await app.team();
            await app.click('team-layout a');
            assert.html.textContent(app.host, 'all reports');
            assert.strictEqual(app.current.url, urlOf('reports'));

            // The route id alone is looked up among the routes of the team first, where it names no route.
            const team = await app.team();
            assert.strictEqual(
              await rejection(() => team.load({ route: 'report' })),
              'AUR3406: The route id \'report\' is given to more than one route in \'app-root/team-layout\': the routes with the route paths \'weekly\' and \'monthly\'. A route id names one route, so give each of them a route id of its own.',
            );
            assert.html.textContent(app.host, 'team list');
            assert.strictEqual(app.log.length, 1);
            assert.deepStrictEqual(app.errors, []);
          });

          for (const [what, teamRoutes, page] of [
            [
              'the routes of one component that declares the route id',
              ({ OwnReport }) => [{ path: 'weekly', component: OwnReport }, { path: 'monthly', component: OwnReport }],
              'team own report',
            ],
            [
              'a route with that route id, and a route with that text as its route path',
              ({ Weekly, Monthly }) => [{ id: 'report', path: 'weekly', component: Weekly }, { path: 'report', component: Monthly }],
              'team weekly',
            ],
          ] as [what: string, teamRoutes: Parameters<typeof openReports>[0], page: string][]) {
            it(`where a nearer component has more than one route for that text, and the route id alone opens one of them, the warning says in which component - ${what}`, async function () {
              const app = await openReports(teamRoutes);
              // A route id that is a route path of another route gets a warning of its own when the team is first shown
              // (AUR3180), so the lines of this warning are picked out.
              const warnings = () => app.log.filter(line => line.startsWith('AUR3418:'));

              assert.strictEqual(await (await app.team()).load({ route: '../report' }), true);
              assert.html.textContent(app.host, 'all reports');
              assert.strictEqual(app.current.url, urlOf('reports'));
              assert.deepStrictEqual(warnings(), [
                'AUR3418: The route id \'report\' is written with a prefix, as \'../report\'. That form is deprecated. Without the prefix, \'report\' opens the route in \'app-root/team-layout\'. To keep opening the route in \'app-root\', use a path (load="/reports" in a template, \'/reports\' in code).',
              ]);

              // The route id alone opens the route of the team, and the path the one of the root.
              assert.strictEqual(await (await app.team()).load({ route: 'report' }), true);
              assert.html.textContent(app.host, page);
              assert.strictEqual(app.current.url, urlOf('team/weekly'));
              assert.strictEqual(await (await app.team()).load('/reports'), true);
              assert.html.textContent(app.host, 'all reports');
              assert.strictEqual(app.current.url, urlOf('reports'));
              assert.strictEqual(warnings().length, 1);
            });
          }

          it('the path to a route of a parent that is not the root has ../ for each level, and a route path that takes values has them in params', async function () {
            const app = await openDesk({ deskLinks: '<a load="path: ../notes/:no; params.bind: { no: \'4\' }"></a>' });

            // The desk page and the team each have a route with the route id 'note'.
            assert.strictEqual(await app.desk().contextRouter.load({ route: '../note', params: { no: '4' } }), true);
            assert.html.textContent(app.host, 'team [note 4] []');
            assert.strictEqual(app.current.url, urlOf('team/notes/4'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'note\' is written with a prefix, as \'../note\'. That form is deprecated. Without the prefix, \'note\' opens the route in \'app-root/team-layout/desk-page\'. To keep opening the route in \'app-root/team-layout\', use a path with the values in \'params\' (load="path: ../notes/:no; params.bind: { no: ... }" in a template, { path: \'../notes/:no\', params: { no: ... } } in code).',
            ]);

            // The path with the value opens the route of the team, in code and in a link.
            await app.back();
            assert.strictEqual(await app.desk().contextRouter.load({ path: '../notes/:no', params: { no: '4' } }), true);
            assert.html.textContent(app.host, 'team [note 4] []');
            assert.strictEqual(app.current.url, urlOf('team/notes/4'));
            await app.back();
            await app.click('desk-page a');
            assert.html.textContent(app.host, 'team [note 4] []');
            assert.strictEqual(app.current.url, urlOf('team/notes/4'));
            // The route id alone opens the route of the desk page.
            await app.back();
            assert.strictEqual(await app.desk().contextRouter.load({ route: 'note', params: { no: '4' } }), true);
            assert.html.textContent(app.host, 'team [desk (draft 4)] []');
            assert.strictEqual(app.log.length, 1);
          });

          it('the path has the params of the instruction as places as well, an optional parameter only where they have a key for it, and the viewport of the instruction', async function () {
            // Here the team has a route with the route id 'board', as the root has.
            @customElement({ name: 'board-page', template: 'board ${tab}' })
            class Board {
              public tab: string = '';
              public loading(params: Params): void { this.tab = params.tab ?? 'all'; }
            }
            @customElement({ name: 'own-board', template: 'own board' })
            class OwnBoard { }
            @route({ routes: [{ id: 'board', path: 'own-board', component: OwnBoard }] })
            @customElement({
              name: 'team-layout',
              template: 'team <a id="plain" load="/boards"></a><a id="value" load="path: /boards/:tab?; params.bind: { tab: \'open\' }"></a><a id="query" load="path: /boards; params.bind: { sort: \'asc\' }"></a>'
                + '<a id="side" load.bind="{ path: \'/boards/:tab?\', params: { tab: \'open\' }, viewport: \'side\' }"></a><au-viewport></au-viewport>',
            })
            class Team {
              public readonly contextRouter: IContextRouter = resolve(IContextRouter);
            }
            @route({ routes: [{ id: 'board', path: 'boards/:tab?', component: Board }, { path: 'team', component: Team }] })
            @customElement({ name: 'app-root', template: '<au-viewport></au-viewport> [<au-viewport name="side" default.bind="null"></au-viewport>]' })
            class App { }

            const app = await open(App);
            const team = async () => {
              assert.strictEqual(await app.router.load('team'), true);
              return app.vm<{ contextRouter: IContextRouter }>('team-layout').contextRouter;
            };
            const keepRouteOfRoot = (write: string) =>
              `AUR3418: The route id 'board' is written with a prefix, as '../board'. That form is deprecated. Without the prefix, 'board' opens the route in 'app-root/team-layout'. To keep opening the route in 'app-root', ${write}`;
            const warnings = () => app.log.filter(line => line.startsWith('AUR3418:'));

            // Without params, the path is written without the optional parameter.
            assert.strictEqual(await (await team()).load({ route: '../board' }), true);
            assert.html.textContent(app.host, 'board all []');
            assert.strictEqual(app.current.url, urlOf('boards'));
            // With a key for the optional parameter, the path has the parameter, so that it takes the value.
            assert.strictEqual(await (await team()).load({ route: '../board', params: { tab: 'open' } }), true);
            assert.html.textContent(app.host, 'board open []');
            assert.strictEqual(app.current.url, urlOf('boards/open'));
            // With another key, the path is written without the parameter, and the value goes into the query.
            assert.strictEqual(await (await team()).load({ route: '../board', params: { sort: 'asc' } }), true);
            assert.html.textContent(app.host, 'board all []');
            assert.strictEqual(app.current.url, urlOf('boards?sort=asc'));
            // With a viewport, the path is an object that has it as its last key.
            assert.strictEqual(await (await team()).load({ route: '../board', params: { tab: 'open' }, viewport: 'side' }), true);
            assert.html.textContent(app.host, '[board open]');
            assert.deepStrictEqual(warnings(), [
              keepRouteOfRoot('use a path (load="/boards" in a template, \'/boards\' in code).'),
              keepRouteOfRoot('use a path (load="path: /boards/:tab?; params.bind: { tab: ... }" in a template, { path: \'/boards/:tab?\', params: { tab: ... } } in code).'),
              keepRouteOfRoot('use a path (load="path: /boards; params.bind: { sort: ... }" in a template, { path: \'/boards\', params: { sort: ... } } in code).'),
              keepRouteOfRoot('use a path (load.bind="{ path: \'/boards/:tab?\', params: { tab: ... }, viewport: \'side\' }" in a template, { path: \'/boards/:tab?\', params: { tab: ... }, viewport: \'side\' } in code).'),
            ]);

            // Each path, with the value where the text has its dots, opens what its instruction opened.
            for (const [navigate, page, url] of [
              [async () => (await team()).load('/boards'), 'board all []', 'boards'],
              [async () => { await team(); await app.click('#plain'); }, 'board all []', 'boards'],
              [async () => (await team()).load({ path: '/boards/:tab?', params: { tab: 'open' } }), 'board open []', 'boards/open'],
              [async () => { await team(); await app.click('#value'); }, 'board open []', 'boards/open'],
              [async () => (await team()).load({ path: '/boards', params: { sort: 'asc' } }), 'board all []', 'boards?sort=asc'],
              [async () => { await team(); await app.click('#query'); }, 'board all []', 'boards?sort=asc'],
            ] as [navigate: () => Promise<unknown>, page: string, url: string][]) {
              await navigate();
              assert.html.textContent(app.host, page);
              assert.strictEqual(app.current.url, urlOf(url));
            }
            assert.strictEqual(await (await team()).load({ path: '/boards/:tab?', params: { tab: 'open' }, viewport: 'side' }), true);
            assert.html.textContent(app.host, '[board open]');
            await team();
            await app.click('#side');
            assert.html.textContent(app.host, '[board open]');
            assert.strictEqual(warnings().length, 4);
          });

          it('the path leaves out the children of the instruction, which a path cannot have', async function () {
            const app = await openDesk({ deskLinks: '<a load="../desk"></a>' });

            // The desk page and the team each have a route with the route id 'desk': in the team it is the desk page.
            assert.strictEqual(await app.desk().contextRouter.load({ route: '../desk', children: [{ route: 'mine' }] }), true);
            assert.html.textContent(app.host, 'team [desk (own)] []');
            assert.strictEqual(app.current.url, urlOf('team/desk/own'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'desk\' is written with a prefix, as \'../desk\'. That form is deprecated. Without the prefix, \'desk\' opens the route in \'app-root/team-layout/desk-page\'. To keep opening the route in \'app-root/team-layout\', use a path (load="../desk" in a template, \'../desk\' in code).',
            ]);

            // The path opens that route, without what the instruction had below it: in a call, and in a link.
            assert.strictEqual(await app.desk().contextRouter.load('../desk'), true);
            assert.html.textContent(app.host, 'team [desk ()] []');
            assert.strictEqual(app.current.url, urlOf('team/desk'));
            assert.strictEqual(await app.desk().contextRouter.load('own'), true);
            assert.html.textContent(app.host, 'team [desk (own)] []');
            await app.click('desk-page a');
            assert.html.textContent(app.host, 'team [desk ()] []');
            assert.strictEqual(app.current.url, urlOf('team/desk'));
            assert.strictEqual(app.log.length, 1);
          });
        });

        describe('who is told', function () {
          for (const [attr, markup] of [
            ['load with route', '<a load="route: ../managers"></a>'],
            ['load, bound to an object', '<a load.bind="{ route: \'../managers\' }"></a>'],
            ['href, bound to an object', '<a href.bind="{ route: \'../managers\' }"></a>'],
          ]) {
            it(`a link, when it gets such a text, and not again after a navigation or for its click - ${attr}`, async function () {
              const app = await openDesk({ deskLinks: markup });

              assert.strictEqual(app.link('desk-page a').getAttribute('href')!.endsWith(hrefOf('team/admins')), true, 'the href');
              assert.deepStrictEqual(app.log, [managersFromDesk], 'when the link is bound');

              // A navigation that keeps the desk page brings its link up to date, and looks nothing up.
              assert.strictEqual(await app.desk().contextRouter.load('own'), true);
              assert.html.textContent(app.host, 'team [desk (own)] []');
              assert.strictEqual(app.link('desk-page a').getAttribute('href')!.endsWith(hrefOf('team/admins')), true, 'the href after a navigation');
              assert.deepStrictEqual(app.log, [managersFromDesk], 'after a navigation');

              await app.click('desk-page a');
              assert.html.textContent(app.host, 'team [admins] []');
              assert.strictEqual(app.current.url, urlOf('team/admins'));
              assert.deepStrictEqual(app.log, [managersFromDesk], 'after the click');
              assert.deepStrictEqual(app.errors, []);
            });
          }

          it('a link is active while the route behind its prefix is shown', async function () {
            const app = await openList({ teamLinks: '<a id="prefix" load="route: ./managers; active.bind: managersAreShown"></a><a id="alone" load="route: managers"></a>' });
            assert.strictEqual(app.team().managersAreShown, false);

            await app.click('#prefix');
            assert.html.textContent(app.host, 'team [admins] []');
            assert.strictEqual(app.team().managersAreShown, true);

            await app.back();
            assert.strictEqual(app.team().managersAreShown, false);
            // The route is one of the team itself, where the link is.
            const expected = 'AUR3418: The route id \'managers\' is written with a prefix, as \'./managers\'. That form is deprecated. Use the route id alone (load="route: managers" in a template, { route: \'managers\' } in code).';
            assert.deepStrictEqual(app.log, [expected]);

            // The route id alone opens the same page, in a link and in a call of the team, and the first link is
            // active for it as well.
            await app.click('#alone');
            assert.html.textContent(app.host, 'team [admins] []');
            assert.strictEqual(app.team().managersAreShown, true);
            await app.back();
            assert.strictEqual(await app.team().contextRouter.load({ route: 'managers' }), true);
            assert.html.textContent(app.host, 'team [admins] []');
            assert.deepStrictEqual(app.log, [expected]);
          });

          type DeskApp = Awaited<ReturnType<typeof openDesk>>;
          for (const [who, generate, path] of [
            ['IContextRouter.generatePath', ({ desk }, instruction) => desk().contextRouter.generatePath(instruction), 'admins'],
            ['IRouter.generatePath with the routing context of the component', ({ router, desk }, instruction) => router.generatePath(instruction, desk().context), 'admins'],
            ['generateRelativePath of the routing context', ({ desk }, instruction) => desk().context.generateRelativePath(instruction), 'admins'],
            ['generateRootedPath of the routing context', ({ desk }, instruction) => desk().context.generateRootedPath(instruction), urlOf('team/admins')],
          ] as [who: string, generate: (app: DeskApp, instruction: NavigationInstruction) => string | Promise<string>, path: string][]) {
            it(`a path generator, once for a path that is generated again and again: the path is the one for the route id alone - ${who}`, async function () {
              const app = await openDesk();

              for (let i = 0; i < 3; ++i) assert.strictEqual(await generate(app, { route: '../managers' }), path);
              assert.deepStrictEqual(app.log, [managersFromDesk]);
              assert.strictEqual(await generate(app, { route: 'managers' }), path);
              assert.deepStrictEqual(app.log, [managersFromDesk]);
            });
          }

          it('a path that is generated for a route of the root starts at the root', async function () {
            const app = await openDesk();

            assert.strictEqual(await app.desk().contextRouter.generatePath({ route: '../../help' }), urlOf('help-pages'));
            assert.strictEqual(await app.desk().contextRouter.generatePath({ route: 'help' }), urlOf('help-pages'));
            assert.deepStrictEqual(app.log, [
              'AUR3418: The route id \'help\' is written with a prefix, as \'../../help\'. That form is deprecated. Use the route id alone (load="route: help" in a template, { route: \'help\' } in code); the lookup continues to the routes of the parents on its own, and finds \'help\' in \'app-root\'.',
            ]);
          });

          it('what a canLoad hook returns, once: its route id is looked up from the root, whatever its prefix', async function () {
            let answer: unknown = { route: '../help' };
            const app = await openList({ guard: () => answer });

            for (let i = 0; i < 2; ++i) {
              await app.back();
              assert.strictEqual(await app.team().contextRouter.load('checked'), true);
              assert.html.textContent(app.host, 'help');
              assert.strictEqual(app.current.url, urlOf('help-pages'));
            }
            const expected = 'AUR3418: The route id \'help\' is written with a prefix, as \'../help\'. That form is deprecated. Use the route id alone (load="route: help" in a template, { route: \'help\' } in code).';
            assert.deepStrictEqual(app.log, [expected]);

            // With the route id alone as its answer, the hook leads to the same page.
            answer = { route: 'help' };
            await app.back();
            assert.strictEqual(await app.team().contextRouter.load('checked'), true);
            assert.html.textContent(app.host, 'help');
            assert.strictEqual(app.current.url, urlOf('help-pages'));
            assert.deepStrictEqual(app.log, [expected]);
          });

          describe('what the warning is not written for', function () {
            it('isActive, however often it is asked: it answers for the route behind the prefix', async function () {
              const app = await openDesk();

              for (let i = 0; i < 100; ++i) {
                assert.strictEqual(app.desk().contextRouter.isActive({ route: './mine' }), false);
                assert.strictEqual(app.router.isActive({ route: '../managers' }, app.desk().context), false);
                // The desk page is the route of the team that is shown.
                assert.strictEqual(app.desk().contextRouter.isActive({ route: '../desk' }), true);
              }
              assert.strictEqual(await app.router.load('team/desk/own'), true);
              assert.strictEqual(app.desk().contextRouter.isActive({ route: './mine' }), true);
              assert.strictEqual(await app.router.load('team/admins'), true);
              assert.strictEqual(app.team().contextRouter.isActive({ route: './managers' }), true);
              assert.deepStrictEqual(app.log, []);
            });

            it('instructions that are created at once, for whoever cannot wait for a route: they have the route behind the prefix', async function () {
              const app = await openDesk();

              const instructions = app.desk().contextRouter.createViewportInstructions({ route: '../managers' }, null, null);
              assert.strictEqual(instructions.children[0].recognizedRoute?.route.endpoint.route.path, 'admins');
              assert.strictEqual(instructions.options.context === app.team().context, true, 'they start at the team, where the route is found');
              assert.deepStrictEqual(app.log, []);

              // Loaded as they are, they open the route.
              assert.strictEqual(await app.router.load(instructions), true);
              assert.html.textContent(app.host, 'team [admins] []');
              assert.deepStrictEqual(app.log, []);

              // Created for a caller that can wait, as load creates them, they get the warning.
              await app.back();
              await app.desk().contextRouter.createViewportInstructions({ route: '../managers' }, null, null, false, true);
              assert.deepStrictEqual(app.log, [managersFromDesk]);
            });

            it('a link that is looked up again after a navigation, once a module has brought its route id', async function () {
              const app = await openList({ teamLinks: '<a load="route: ../later"></a>' });
              const link = app.link('team-layout a');
              const laterIsDeclared = idChanged('archive', 'app-root', 'archive', 'later');

              // No route has the route id yet: the module that declares it is not loaded.
              assert.strictEqual(link.getAttribute('href'), null);
              assert.strictEqual(app.errors.length, 1, app.errors.join(' | '));
              assert.strictEqual(
                app.errors[0].endsWith(`AUR3405: No route has the route id '../later'. Searched, nearest first: ${teamRoutes}, ${rootRoutes}. '../later' looks like a path, and 'route' takes a route id or a component. Use a path (load="../later" in a template, '../later' in code).`),
                true,
                app.errors[0],
              );
              assert.deepStrictEqual(app.log, []);

              // A path that is generated for the component loads the module, and no navigation has happened yet.
              assert.strictEqual(await app.router.generatePath({ route: app.Later }), urlOf('archive'));
              assert.strictEqual(link.getAttribute('href'), null, 'the href until a navigation has ended');
              assert.deepStrictEqual(app.log, [laterIsDeclared]);

              // The navigation keeps the team and its link. The link looks its text up again, and finds the route at the root.
              assert.strictEqual(await app.team().contextRouter.load('admins'), true);
              assert.strictEqual(link.getAttribute('href')!.endsWith(hrefOf('archive')), true, 'the href after the navigation');
              assert.deepStrictEqual(app.log, [laterIsDeclared], 'nothing is said for that lookup');

              // A call from the same component is told what the link was not.
              assert.strictEqual(await app.team().contextRouter.load({ route: '../later' }), true);
              assert.html.textContent(app.host, 'later');
              assert.deepStrictEqual(app.log, [
                laterIsDeclared,
                'AUR3418: The route id \'later\' is written with a prefix, as \'../later\'. That form is deprecated. Use the route id alone (load="route: later" in a template, { route: \'later\' } in code); the lookup continues to the routes of the parents on its own, and finds \'later\' in \'app-root\'.',
              ]);
              assert.strictEqual(app.errors.length, 1, 'nothing more was logged as an error');

              // The route id alone, which that warning says to write, opens the same page from the team.
              await app.back();
              assert.strictEqual(await app.team().contextRouter.load({ route: 'later' }), true);
              assert.html.textContent(app.host, 'later');
              assert.strictEqual(app.log.length, 2);
            });
          });
        });

        describe('what stays an error, with the text that it had', function () {
          it('a later instruction of a call with a prefix before its route id', async function () {
            const app = await openList();

            assert.strictEqual(
              await rejection(() => app.team().contextRouter.load(['list', { route: './managers' }])),
              `AUR3405: No route has the route id './managers'. Searched: ${teamRoutes}. The instructions of one call share one routing context, the one in which the first of them is found. './managers' looks like a path, and 'route' takes a route id or a component. Use a path in place of this instruction ('admins' in code). Or use the route id alone ({ route: 'managers' } in code).`,
            );
            assert.html.textContent(app.host, 'team [list] []');
            assert.deepStrictEqual(app.log, []);
          });

          it('a child with a prefix before its route id', async function () {
            const app = await openList();

            assert.strictEqual(
              await rejection(() => app.router.load({ route: 'team', children: [{ route: './managers' }] })),
              `AUR3405: No route has the route id './managers'. Searched: ${teamRoutes}. A child is looked up only among the routes of its parent route. './managers' looks like a path, and 'route' takes a route id or a component. Use a path in place of this instruction ({ path: 'admins' } in code). Or use the route id alone ({ route: 'managers' } in code).`,
            );
            assert.html.textContent(app.host, 'team [list] []');
            assert.deepStrictEqual(app.log, []);
          });

          it('a prefix before more than one segment: such a text is a path, and the path opens the page', async function () {
            const app = await openDesk();

            assert.strictEqual(
              await rejection(() => app.desk().contextRouter.load({ route: '../../team/list' })),
              `AUR3405: No route has the route id '../../team/list'. Searched, nearest first: ${deskRoutes}, ${teamRoutes}, ${rootRoutes}. '../../team/list' looks like a path, and 'route' takes a route id or a component. Use a path (load="../../team/list" in a template, '../../team/list' in code).`,
            );
            assert.html.textContent(app.host, 'team [desk ()] []');
            assert.deepStrictEqual(app.log, []);

            assert.strictEqual(await app.desk().contextRouter.load('../../team/list'), true);
            assert.html.textContent(app.host, 'team [list] []');
          });

          it('a prefix before a name that is the route id of no route from where the prefix leads', async function () {
            const app = await openDesk();

            assert.strictEqual(
              await rejection(() => app.desk().contextRouter.load({ route: '../nowhere' })),
              `AUR3405: No route has the route id '../nowhere'. Searched, nearest first: ${deskRoutes}, ${teamRoutes}, ${rootRoutes}. '../nowhere' looks like a path, and 'route' takes a route id or a component. Use a path (load="../nowhere" in a template, '../nowhere' in code).`,
            );
            // The route id of a route of the component itself is not found above it.
            assert.strictEqual(
              await rejection(() => app.desk().contextRouter.load({ route: '../mine' })),
              `AUR3405: No route has the route id '../mine'. Searched, nearest first: ${deskRoutes}, ${teamRoutes}, ${rootRoutes}. '../mine' looks like a path, and 'route' takes a route id or a component. The route with the route id 'mine' is in 'app-root/team-layout/desk-page', and the prefix leads above it. Use the route id alone (load="route: mine" in a template, { route: 'mine' } in code).`,
            );
            assert.html.textContent(app.host, 'team [desk ()] []');
            assert.deepStrictEqual(app.log, []);
          });

          it('instructions that were created at once while their component still resolved its routes: loaded as they are, their text is looked up as it is written', async function () {
            const app = await openLateArea();

            // Created at once, the instructions have no route yet, and take their text to the navigation.
            const instructions = app.area().contextRouter.createViewportInstructions({ route: './own' }, null, null);
            assert.strictEqual(instructions.children[0].recognizedRoute, null);
            await app.arrive();

            // The navigation looks the text up among the routes of the layout alone, and reads no prefix.
            assert.strictEqual(
              await rejection(() => app.router.load(instructions)),
              'AUR3405: No route has the route id \'./own\'. Searched: \'app-root/area-layout\' (route ids: \'own\', \'late\'). \'./own\' looks like a path, and \'route\' takes a route id or a component. Use a path (load="./own-page" in a template, \'./own-page\' in code). Or use the route id alone (load="route: own" in a template, { route: \'own\' } in code); the lookup continues to the routes of the parents on its own, and finds \'own\' in \'app-root/area-layout\'.',
            );
            await app.settled();
            assert.html.textContent(app.host, 'area');
            assert.deepStrictEqual(app.log, []);

            // From the layout, the path and the route id alone each open the page.
            for (const spelling of ['./own-page', { route: 'own' }]) {
              assert.strictEqual(await app.area().contextRouter.load(spelling), true);
              assert.html.textContent(app.host, 'area own');
              assert.strictEqual(await app.router.load('area'), true);
            }
            // Created once the routes are there, the instructions for the text have their route.
            const resolved = app.area().contextRouter.createViewportInstructions({ route: './own' }, null, null);
            assert.strictEqual(resolved.children[0].recognizedRoute?.route.endpoint.route.path, 'own-page');
            assert.strictEqual(await app.router.load(resolved), true);
            assert.html.textContent(app.host, 'area own');
            assert.deepStrictEqual(app.log, []);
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

          // The same route opens either way, so there is nothing to warn about. What differs is the URL: a string is
          // a path, and the URL keeps the route path that was written; a route id leads to the first route path.
          it('a route id that is a later route path of its own route: the string opens the route by that route path, and the route id by the first one', async function () {
            const { Start, ReportList, Archive } = createPages();
            const { host, router, current, log } = await open(createApp(Start, [
              { id: 'reports', path: 'reports', component: ReportList },
              { id: 'archive', path: ['old-reports', 'archive'], component: Archive },
            ]));

            assert.strictEqual(await router.load('archive'), true);
            assert.html.textContent(host, 'archive');
            assert.strictEqual(current.path, 'archive');

            assert.strictEqual(await router.load({ route: 'archive' }), true);
            assert.html.textContent(host, 'archive');
            assert.strictEqual(current.path, 'old-reports');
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
