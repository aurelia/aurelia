import { Class, ILogEvent, IRegistry, ISink, LogLevel, resolve } from '@aurelia/kernel';
import {
  IContextRouter,
  ICurrentRoute,
  IRouteContext,
  IRouter,
  LegacyUrlSyntax,
  NavigationInstruction,
  Params,
  route,
  Routeable,
  RouterConfiguration,
} from '@aurelia/router';
import { tasksSettled } from '@aurelia/runtime';
import { Aurelia, CustomElement, customElement, IHistory } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from './_shared/configuration.js';

/**
 * A string is a path, and a path is not read with the legacy URL syntax: 'reports@side', 'reports+settings' and
 * 'reports(year=2026)' are ordinary text, which names no route. A fallback answers for it, or the navigation fails.
 * A development build says what such a path looks like, and what to write (AUR3414).
 *
 * A URL that the browser opens is a path as well, unless LegacyUrlSyntax is registered. Nobody wrote that URL, so
 * the warning names LegacyUrlSyntax in the place of what to write, and where the navigation fails, the error does
 * (AUR3401), in a production build as well.
 */
describe('router/legacy-syntax-in-path.spec.ts', function () {
  // What a developer reads in the console: the first line of each warning, and of the error of each navigation that
  // failed. One warning is left out, which every application with a start page gets for its empty route path.
  class Console implements ISink {
    public readonly warnings: string[] = [];
    public readonly errors: string[] = [];
    public handleEvent(event: ILogEvent): void {
      const message = String(event.message);
      if (event.severity === LogLevel.warn && !message.startsWith('AUR3176:')) this.warnings.push(message.split('\n')[0]);
      if (event.severity === LogLevel.error) {
        const error = event.optionalParams?.find(param => param instanceof Error) as Error | undefined;
        this.errors.push((error?.message ?? message).split('\n')[0]);
      }
    }
  }

  // The warning: what the legacy URL syntax reads in the path, one spelling for the whole string, and what a URL does
  // with that spelling.
  const warning = (path: string, at: string, ...sentences: string[]) =>
    `AUR3414: The path '${path}' matches no route path in '${at}': ${sentences.join(' ')}`;
  // What each of the three shapes means in the legacy URL syntax, in one sentence for all the shapes of a path.
  const shapes = (...clauses: string[]) => {
    const joined = clauses.length < 3 ? clauses.join(' and ') : `${clauses.slice(0, -1).join(', ')}, and ${clauses[clauses.length - 1]}`;
    return `in the legacy URL syntax, ${joined}; in a path ${clauses.length === 1 ? 'it is' : 'they are'} ordinary text.`;
  };
  const siblings = (parts: string) => `'+' separates the routes of sibling viewports (here ${parts})`;
  const viewport = (name: string) => `'@${name}' names the viewport of the route before it`;
  const parameters = (list: string) => `'(${list})' holds the values for the parameters of the route before it`;
  // What to write for the whole string.
  const anArray = (array: string) => `Write the routes as an array (load.bind="${array}" in a template, ${array} in code).`;
  const routeInViewport = (id: string, name: string) =>
    `Configure the viewport on the route with the route id '${id}' (viewport: '${name}'), and use the route id in 'route' (load="route: ${id}" in a template, { route: '${id}' } in code); a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ route: '${id}', viewport: '${name}' }" in a template, { route: '${id}', viewport: '${name}' } in code).`;
  const pathInViewport = (segment: string, name: string, path: string) =>
    `Configure the viewport on the route that '${segment}' opens (viewport: '${name}'), and write the path without '@${name}'; a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ path: '${path}', viewport: '${name}' }" in a template, { path: '${path}', viewport: '${name}' } in code).`;
  /** A viewport behind a later segment: only the configuration of the route of that segment can say it. */
  const configureTheViewport = (segment: string, name: string) =>
    `Configure the viewport on the route that '${segment}' opens (viewport: '${name}'), and write the path without '@${name}'.`;
  const routeWithValues = (id: string, values: string) =>
    `Use the route id in 'route', with the values in 'params' (load="route: ${id}; params.bind: ${values}" in a template, { route: '${id}', params: ${values} } in code).`;
  // What a URL does with such a spelling.
  const urlOfSiblings = 'A URL carries the routes of sibling viewports only when LegacyUrlSyntax (an export of \'@aurelia/router\') is registered along with RouterConfiguration.';
  const urlOfViewport = 'A URL carries a viewport that is chosen for one navigation only when LegacyUrlSyntax (an export of \'@aurelia/router\') is registered along with RouterConfiguration.';
  // What is said of a URL that the browser opened, which nobody wrote: where it comes from, and what reads it where
  // the URL starts with a route.
  const fromTheUrl = 'The path comes from the URL that the browser opened.';
  const registerLegacyUrlSyntax = 'If an earlier version of the router wrote this URL, register LegacyUrlSyntax (an export of \'@aurelia/router\') along with RouterConfiguration to have URLs read in the legacy URL syntax.';

  // The error of an unknown route. Where a warning was written, its hint has what the warning says of the path, with
  // what to write in code where the warning has a spelling, and names the warning.
  const notFound = (name: string, at: string, viewportName: string = 'default') =>
    `AUR3401: Neither the route '${name}' matched any configured route at '${at}' nor a fallback is configured for the viewport '${viewportName}' - `;
  const isNoPath = (gist: string) => `${gist} The warning AUR3414, logged before this error, has the details.`;
  const legacyGist = (path: string, has: string, form?: string) =>
    `'${path}' is written in the legacy URL syntax (it has ${has}).${form === void 0 ? '' : ` In its place, write ${form}.`}`;
  const addToRoutesList = (name: string, component: string) =>
    `did you forget to add '${name}' to the routes list of the route decorator of '${component}'?`;
  const routeOfAncestor = (path: string, ancestor: string, component: string, spelling: string) =>
    `'${path}' matches a route in the routes list of '${ancestor}'; from '${component}' that route is '${spelling}'.`;
  const firstLine = (message: string) => message.split('\n')[0];

  async function rejection(navigate: () => unknown): Promise<string> {
    let error: unknown = null;
    try {
      await navigate();
    } catch (err) {
      error = err;
    }
    assert.instanceOf(error, Error, 'the navigation fails');
    return (error as Error).message;
  }

  const workspacePath = 'app-root/workspace-layout';

  for (const useHash of [false, true]) {
    describe(`useHash: ${useHash}`, function () {
      /** The URL of a path of the application, as the router writes it. */
      const urlOf = (path: string) => `${useHash ? '/#/' : ''}${path}`;
      /** The URL that a browser has for a path of the application. */
      const browserUrl = (path: string) => useHash ? `#/${path}` : `/${path}`;

      /** Starts an application, at `url` where the browser opens it with one. */
      async function start(App: Class<object>, { url, useEagerLoading = false, registrations = [] }: { url?: string; useEagerLoading?: boolean; registrations?: IRegistry[] } = {}) {
        const ctx = TestContext.create();
        const { container } = ctx;
        container.register(
          TestRouterConfiguration.for(LogLevel.warn, [Console]),
          RouterConfiguration.customize({ useUrlFragmentHash: useHash, useEagerLoading }),
          ...registrations,
        );
        const location = container.get<MockBrowserHistoryLocation>(IHistory);
        if (url !== void 0) location.replaceState({}, '', url);

        const au = new Aurelia(container);
        const host = ctx.createElement('div');
        // The page that is shown is read from here, from the first navigation on.
        const current = container.get(ICurrentRoute);
        const started = au.app({ component: App, host }).start();
        const router = container.get(IRouter);
        const log = container.getAll(ISink).find(sink => sink instanceof Console) as Console;
        /** Waits until the router has finished what it is doing. Nobody has the promise of the navigation of a click. */
        const settled = async (): Promise<void> => {
          for (let quiet = 0, i = 0; quiet < 2 && i < 100; ++i) {
            await new Promise(res => setTimeout(res));
            await tasksSettled();
            quiet = router.isNavigating ? 0 : quiet + 1;
          }
        };
        return {
          au,
          host,
          router,
          current,
          started,
          settled,
          /** The routing context of the root. */
          root: container.get(IRouteContext),
          log: log.warnings,
          errors: log.errors,
          vm: <T>(name: string) => CustomElement.for<T>(host.querySelector(name)!).viewModel,
          /** Clicks the link, and waits for what comes of it. */
          async click(selector: string): Promise<void> {
            host.querySelector<HTMLElement>(selector)!.click();
            await settled();
          },
          /** Has the browser go to `url`, as it does for Back and Forward: the location changes, and the event follows. */
          async browseTo(url: string): Promise<void> {
            location.pushState({}, '', url);
            ctx.wnd.dispatchEvent(useHash ? new ctx.wnd.HashChangeEvent('hashchange') : new ctx.wnd.PopStateEvent('popstate'));
            await settled();
          },
        };
      }

      /** Starts an application and waits until it shows its start page. */
      async function open(App: Class<object>, options?: Parameters<typeof start>[1]) {
        const app = await start(App, options);
        await app.started;
        return app;
      }

      type Component = { readonly contextRouter: IContextRouter };

      const twoViewports = '<au-viewport name="main"></au-viewport> <au-viewport name="side" default.bind="null"></au-viewport>';

      /**
       * A site with a few pages and two viewports, 'main' and 'side', of which the second shows nothing by itself.
       * The reports have a route id and take a year, the items and the search take a value, and the search and the
       * workspace have pages of their own.
       *
       * `fallback` gives the root a fallback, which the routes below it inherit. `links` are added to the template
       * of the root, and `viewports` is the markup of its viewports.
       */
      function createSite({ fallback = false, links = '', viewports = twoViewports, routes = [] }: {
        fallback?: boolean;
        links?: string;
        viewports?: string;
        routes?: Routeable[];
      } = {}) {
        @customElement({ name: 'start-page', template: 'start' })
        class Start { }
        @customElement({ name: 'about-page', template: 'about' })
        class About { }
        @customElement({ name: 'reports-page', template: 'reports ${year}' })
        class Reports {
          public year: string = '';
          public loading(params: Params): void { this.year = params.year ?? ''; }
        }
        @customElement({ name: 'settings-page', template: 'settings' })
        class Settings { }
        @customElement({ name: 'item-page', template: 'item ${id}' })
        class Item {
          public id: string = '';
          public loading(params: Params): void { this.id = params.id!; }
        }
        @customElement({ name: 'results-page', template: 'results' })
        class Results { }
        @route({ routes: [{ path: 'results', component: Results }] })
        @customElement({ name: 'search-page', template: 'search ${term} <au-viewport></au-viewport>' })
        class Search {
          public term: string = '';
          public loading(params: Params): void { this.term = params.term!; }
        }
        @customElement({ name: 'details-page', template: 'details' })
        class Details { }
        @route({ routes: [{ path: 'details', component: Details }] })
        @customElement({ name: 'welcome-page', template: 'welcome <au-viewport></au-viewport>' })
        class Welcome { }
        @customElement({ name: 'notes-page', template: 'notes' })
        class Notes { }
        @route({ routes: [{ path: 'notes', component: Notes }] })
        @customElement({ name: 'workspace-layout', template: 'workspace <au-viewport></au-viewport>' })
        class Workspace {
          public readonly contextRouter: IContextRouter = resolve(IContextRouter);
        }
        @customElement({ name: 'not-found', template: 'not found' })
        class NotFound { }

        @route({
          routes: [
            { path: ['', 'start'], component: Start },
            { path: 'about', component: About },
            { id: 'reports', path: 'reports/:year?', component: Reports },
            { path: 'settings', component: Settings },
            { path: 'items/:id', component: Item },
            { path: 'search/:term', component: Search },
            { id: 'home', path: 'welcome', component: Welcome },
            { path: 'workspace', component: Workspace },
            { path: 'not-found', component: NotFound },
            ...routes,
          ],
          ...(fallback ? { fallback: 'not-found' } : {}),
        })
        @customElement({ name: 'app-root', template: `${links}${viewports}` })
        class App { }

        return App;
      }

      // 'reports' is a route id of the root.
      const reportsAtSide = warning('reports@side', 'app-root', shapes(viewport('side')), routeInViewport('reports', 'side'), urlOfViewport);
      const reportsAtSideGist = legacyGist('reports@side', '\'@side\'', '{ route: \'reports\', viewport: \'side\' }');
      const reportsAndSettings = warning('reports+settings', 'app-root', shapes(siblings('\'reports\' and \'settings\'')), anArray('[{ route: \'reports\' }, \'settings\']'), urlOfSiblings);
      const reportsAndSettingsGist = legacyGist('reports+settings', '\'+\'', '[{ route: \'reports\' }, \'settings\']');
      const reportsOfAYear = warning('reports(year=2026)', 'app-root', shapes(parameters('year=2026')), routeWithValues('reports', '{ year: \'2026\' }'));
      const reportsOfAYearGist = legacyGist('reports(year=2026)', '\'(year=2026)\'', '{ route: \'reports\', params: { year: \'2026\' } }');
      // In the workspace, behind a later segment.
      const notesAtSide = warning('notes@side', workspacePath, shapes(viewport('side')), configureTheViewport('notes', 'side'));

      for (const fallback of [false, true]) {
        describe(fallback ? 'where a fallback answers for the path' : 'where the navigation fails for the path', function () {
          /**
           * Navigates with a path that names no route in `at`. With a fallback that shows `shows`, and without one the
           * navigation fails with AUR3401, whose hint names the warning, and the page stays as it is (`stays`).
           */
          async function miss(host: HTMLElement, navigate: () => unknown, name: string, at: string, shows: string, stays: string, gist: string): Promise<void> {
            if (fallback) {
              assert.strictEqual(await navigate(), true);
              assert.html.textContent(host, shows);
            } else {
              assert.strictEqual(firstLine(await rejection(navigate)), notFound(name, at) + isNoPath(gist));
              assert.html.textContent(host, stays);
            }
          }

          for (const [shape, path, expected, gist] of [
            ['the name of a viewport behind an @', 'reports@side', reportsAtSide, reportsAtSideGist],
            ['two routes with a + between them', 'reports+settings', reportsAndSettings, reportsAndSettingsGist],
            ['a list of parameters in parentheses', 'reports(year=2026)', reportsOfAYear, reportsOfAYearGist],
          ]) {
            for (const [form, instruction] of [
              ['a string', path],
              ['an object that holds the path', { path }],
              ['an array of one path', [path]],
            ] as [form: string, instruction: NavigationInstruction | NavigationInstruction[]][]) {
              it(`AUR3414: a path that has ${shape}, which is ordinary text and names no route - ${form}`, async function () {
                const { au, host, router, log } = await open(createSite({ fallback }));
                assert.html.textContent(host, 'start');

                await miss(host, () => router.load(instruction), path, 'app-root', 'not found', 'start', gist);
                assert.deepStrictEqual(log, [expected]);

                await au.stop(true);
              });
            }
          }

          it('AUR3414 names spellings that open the routes: the viewport next to the path, the routes in an array, the parameters next to the route id', async function () {
            const { au, host, router, log } = await open(createSite({ fallback }));

            for (const [path, gist] of [['reports@side', reportsAtSideGist], ['reports+settings', reportsAndSettingsGist], ['reports(year=2026)', reportsOfAYearGist]]) {
              await miss(host, () => router.load(path), path, 'app-root', 'not found', 'start', gist);
              if (fallback) assert.strictEqual(await router.load('start'), true);
            }
            assert.deepStrictEqual(log, [reportsAtSide, reportsAndSettings, reportsOfAYear]);

            // The URL has room for one route of the root, which the router says of a navigation that writes one.
            assert.strictEqual(await router.load({ path: 'reports', viewport: 'side' }, { historyStrategy: 'none' }), true);
            assert.html.textContent(host, 'start reports');
            assert.strictEqual(await router.load(['reports', 'settings'], { historyStrategy: 'none' }), true);
            assert.html.textContent(host, 'reports settings');
            assert.strictEqual(await router.load({ route: 'reports', params: { year: '2026' } }), true);
            assert.html.textContent(host, 'reports 2026');
            assert.strictEqual(await router.load('reports/2026'), true);
            assert.html.textContent(host, 'reports 2026');
            assert.deepStrictEqual(log, [reportsAtSide, reportsAndSettings, reportsOfAYear], 'nothing is said about what names a route');

            await au.stop(true);
          });

          for (const [link, path, expected, gist] of [
            ['<a load="reports@side"></a>', 'reports@side', reportsAtSide, reportsAtSideGist],
            ['<a href="reports+settings"></a>', 'reports+settings', reportsAndSettings, reportsAndSettingsGist],
            ['<a load="reports(year=2026)"></a>', 'reports(year=2026)', reportsOfAYear, reportsOfAYearGist],
          ]) {
            it(`AUR3414 is written for the navigation of a click, and not when the link is bound - ${link}`, async function () {
              const { au, host, click, log, errors } = await open(createSite({ fallback, links: link }));

              assert.strictEqual(host.querySelector('a')!.getAttribute('href')!.endsWith(useHash ? `/#/${path}` : `/${path}`), true, 'the href has the path as it was written');
              assert.deepStrictEqual(log, [], 'when the link is bound');

              await click('a');
              assert.html.textContent(host, fallback ? 'not found' : 'start');
              assert.deepStrictEqual(log, [expected], 'after the click');
              assert.deepStrictEqual(errors, fallback ? [] : [notFound(path, 'app-root') + isNoPath(gist)]);

              await au.stop(true);
            });
          }

          it('AUR3414 is written for the part of a longer path that names no route, in the routing context where it names none', async function () {
            const { au, host, router, log } = await open(createSite({ fallback }));

            await miss(host, () => router.load('workspace/notes@side'), 'notes@side', workspacePath, 'workspace not found', 'start', legacyGist('notes@side', '\'@side\''));
            assert.deepStrictEqual(log, [notesAtSide]);

            await au.stop(true);
          });

          it('AUR3414 has a sentence for each shape that the path has: the routes first, then the viewport and the parameters of a route', async function () {
            const { au, host, router, log } = await open(createSite({ fallback }));
            const path = 'reports(year=2026)@side+settings';

            const array = '[{ route: \'reports\', params: { year: \'2026\' }, viewport: \'side\' }, \'settings\']';
            await miss(host, () => router.load(path), path, 'app-root', 'not found', 'start', legacyGist(path, '\'+\', \'@side\', and \'(year=2026)\'', array));
            assert.deepStrictEqual(log, [
              warning(
                path,
                'app-root',
                shapes(siblings('\'reports(year=2026)@side\' and \'settings\''), viewport('side'), parameters('year=2026')),
                anArray(array),
                urlOfSiblings,
              ),
            ]);

            // What the three sentences say, taken together.
            assert.strictEqual(await router.load([{ route: 'reports', params: { year: '2026' }, viewport: 'side' }, 'settings'], { historyStrategy: 'none' }), true);
            assert.html.textContent(host, 'settings reports 2026');

            await au.stop(true);
          });

          it('AUR3414 is written behind AUR3413 where the path starts with a route id as well, and AUR3401 names both', async function () {
            const { au, host, router, log } = await open(createSite({ fallback }));
            const path = 'home/details@side';

            if (fallback) {
              assert.strictEqual(await router.load(path), true);
              assert.html.textContent(host, 'not found');
            } else {
              assert.strictEqual(
                firstLine(await rejection(() => router.load(path))),
                `${notFound(path, 'app-root')}The first segment of '${path}', 'home', is the route id of a route in 'app-root'. ${legacyGist(path, '\'@side\'')} The warnings AUR3413 and AUR3414, logged before this error, have the details.`,
              );
              assert.html.textContent(host, 'start');
            }
            assert.strictEqual(log.length, 2, log.join(' | '));
            assert.strictEqual(log[0].startsWith(`AUR3413: The path '${path}' matches no route path in 'app-root': its first segment, 'home', is the route id of a route in 'app-root', and that route has the route path 'welcome'.`), true, log[0]);
            assert.strictEqual(log[1], warning(path, 'app-root', shapes(viewport('side')), configureTheViewport('details', 'side')));

            await au.stop(true);
          });

          it('AUR3414 is written in front of what the router says about a route of the parent that the path names as well', async function () {
            const { au, host, router, vm, log } = await open(createSite({ fallback }));
            assert.strictEqual(await router.load('workspace'), true);
            const workspace = vm<Component>('workspace-layout');
            // The root has a route for 'items/7@side': its parameter takes every text.
            const expected = warning('items/7@side', workspacePath, shapes(viewport('side')), configureTheViewport('7', 'side'));

            if (fallback) {
              assert.strictEqual(await workspace.contextRouter.load('items/7@side'), true);
              assert.html.textContent(host, 'workspace not found');
              assert.deepStrictEqual(log, [
                expected,
                `AUR3410: 'items/7@side' matches no route path in '${workspacePath}', so the fallback is shown. It matches a route in the routes list of 'app-root'; from 'workspace-layout' that route is '../items/7@side'.`,
              ]);
            } else {
              // The hint of the error names the route of the parent, as it does without the warning.
              assert.strictEqual(
                firstLine(await rejection(() => workspace.contextRouter.load('items/7@side'))),
                notFound('items/7@side', workspacePath) + routeOfAncestor('items/7@side', 'app-root', 'workspace-layout', '../items/7@side'),
              );
              assert.html.textContent(host, 'workspace');
              assert.deepStrictEqual(log, [expected]);
            }

            await au.stop(true);
          });

          it('AUR3414 is not written for a path whose @, + and parentheses have none of the three shapes', async function () {
            const { au, host, router, log } = await open(createSite({ fallback }));

            for (const path of ['wiki/Foo_(bar)', 'c++-guide', 'u/jane@acme.com']) {
              if (fallback) {
                assert.strictEqual(await router.load(path), true, path);
                assert.html.textContent(host, 'not found');
              } else {
                assert.strictEqual(firstLine(await rejection(() => router.load(path))), notFound(path, 'app-root') + addToRoutesList(path, 'app-root'));
                assert.html.textContent(host, 'start');
              }
            }
            assert.deepStrictEqual(log, []);

            await au.stop(true);
          });

          it('AUR3414 is not written for routes in parentheses behind a route: the route matches, and the rest is one path in its routing context', async function () {
            @customElement({ name: 'profile-page', template: 'profile' })
            class Profile { }
            @customElement({ name: 'help-page', template: 'help' })
            class Help { }
            @route({ routes: [{ path: 'profile', component: Profile }, { path: 'help', component: Help }] })
            @customElement({ name: 'panels-layout', template: 'panels <au-viewport></au-viewport> <au-viewport name="aside" default.bind="null"></au-viewport>' })
            class Panels { }

            const { au, host, router, log } = await open(createSite({ fallback, routes: [{ path: 'panels', component: Panels }] }));
            const rest = '(profile+help@aside)';

            if (fallback) {
              // The layout inherits the fallback of the root, and shows its page.
              assert.strictEqual(await router.load(`panels/${rest}`), true);
              assert.html.textContent(host, 'panels not found');
            } else {
              assert.strictEqual(firstLine(await rejection(() => router.load(`panels/${rest}`))), notFound(rest, 'app-root/panels-layout') + addToRoutesList(rest, 'panels-layout'));
              assert.html.textContent(host, 'start');
            }
            assert.deepStrictEqual(log, []);

            await au.stop(true);
          });

          it('AUR3414 is not written for a string in an array whose query has a +: the path in front of the query is looked at', async function () {
            const { au, host, router, log } = await open(createSite({ fallback }));

            // A string in an array is not split into a path and a query, so all of it is the path that names no route.
            const path = 'reports?sort=a+b';
            if (fallback) {
              assert.strictEqual(await router.load([path]), true);
              assert.html.textContent(host, 'not found');
            } else {
              assert.strictEqual(firstLine(await rejection(() => router.load([path]))), notFound(path, 'app-root') + addToRoutesList(path, 'app-root'));
            }
            assert.deepStrictEqual(log, []);

            // In front of the query it is looked at like any other path.
            const withViewport = 'reports@side?sort=a+b';
            await miss(host, () => router.load([withViewport]), withViewport, 'app-root', 'not found', 'start', legacyGist(withViewport, '\'@side\'', '{ route: \'reports\', viewport: \'side\' }'));
            assert.deepStrictEqual(log, [warning(withViewport, 'app-root', shapes(viewport('side')), routeInViewport('reports', 'side'), urlOfViewport)]);

            await au.stop(true);
          });
        });
      }

      describe('the three shapes', function () {
        for (const [path, ...sentences] of [
          // The name of a viewport ends its segment, and what follows that segment stays in the path.
          [
            'reports@side/2026',
            shapes(viewport('side')),
            'Configure the viewport on the route with the route id \'reports\' (viewport: \'side\'), and write the path to that route (load="/reports/2026" in a template, \'/reports/2026\' in code); a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ path: \'/reports/2026\', viewport: \'side\' }" in a template, { path: \'/reports/2026\', viewport: \'side\' } in code).',
            urlOfViewport,
          ],
          ['workspace-2/notes@side-2', shapes(viewport('side-2')), configureTheViewport('notes', 'side-2')],
          // Each part between two + signs is a route, and each route can name a viewport: the first one is named.
          ['about+reports+settings', shapes(siblings('\'about\', \'reports\', and \'settings\'')), anArray('[\'about\', { route: \'reports\' }, \'settings\']'), urlOfSiblings],
          [
            'about@main+reports@side',
            shapes(siblings('\'about@main\' and \'reports@side\''), viewport('main')),
            anArray('[{ path: \'about\', viewport: \'main\' }, { route: \'reports\', viewport: \'side\' }]'),
            urlOfSiblings,
          ],
          ['about+reports@side', shapes(siblings('\'about\' and \'reports@side\''), viewport('side')), anArray('[\'about\', { route: \'reports\', viewport: \'side\' }]'), urlOfSiblings],
          ['reports(year=2026,month=5)', shapes(parameters('year=2026,month=5')), routeWithValues('reports', '{ year: \'2026\', month: \'5\' }')],
          // A value without a name is left out of the params, and the text says where it goes.
          ['reports(2026,sort=name)', shapes(parameters('2026,sort=name')), routeWithValues('reports', '{ sort: \'name\', ... }'), 'A value without a name goes in \'params\' under the name of its parameter.'],
          // Values in the middle of a longer path: no instruction has them there.
          ['workspace/notes(page=2)/more', shapes(parameters('page=2'))],
        ]) {
          it(`AUR3414 says of '${path}' what it has of the legacy URL syntax`, async function () {
            const { au, host, router, log } = await open(createSite({ fallback: true }));

            assert.strictEqual(await router.load(path), true);
            assert.strictEqual(host.textContent!.includes('not found'), true, host.textContent!);
            assert.strictEqual(log.length, 1, log.join(' | '));
            assert.strictEqual(log[0].startsWith(`AUR3414: The path '`), true, log[0]);
            assert.strictEqual(log[0].slice(log[0].indexOf(`': `) + 3), sentences.join(' '));

            await au.stop(true);
          });
        }

        for (const path of [
          // No text in front of the @, a name that has a dot, and a name that does not end its segment.
          '@side', 'docs/@side', 'jane@acme.com', 'reports@side.html', 'reports@side:2',
          // A part that starts with a digit or with nothing, and a + in parentheses.
          '1+1', 'c++', '+reports', 'reports+', 'reports+2026', 'wiki/Sum_(a+b)',
          // Parentheses without a name and a value, a list that is not closed, and one with no text in front of it.
          'reports()', 'reports(2026)', 'reports(year)', 'reports(year=2026', 'f(x)=y', 'docs/(year=2026)',
        ]) {
          it(`AUR3414 is not written for '${path}', which has none of the three shapes`, async function () {
            const { au, host, router, log } = await open(createSite({ fallback: true }));

            assert.strictEqual(await router.load(path), true);
            assert.html.textContent(host, 'not found');
            assert.deepStrictEqual(log, []);

            await au.stop(true);
          });
        }
      });

      describe('what the warning is not written for', function () {
        it('a path that names a route, and one that a parameter route takes with its @', async function () {
          const { au, host, router, log, current } = await open(createSite());

          assert.strictEqual(await router.load('reports'), true);
          assert.html.textContent(host, 'reports');
          assert.strictEqual(await router.load('items/7@side'), true);
          assert.html.textContent(host, 'item 7@side');
          assert.strictEqual(current.url, urlOf('items/7@side'));
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('what a route leaves of a path, where a parameter of that route took the +', async function () {
          const { au, host, router, log } = await open(createSite());

          assert.strictEqual(
            firstLine(await rejection(() => router.load('search/c++/unknown'))),
            notFound('unknown', 'app-root/search-page') + addToRoutesList('unknown', 'search-page'),
          );
          assert.html.textContent(host, 'start');
          assert.strictEqual(await router.load('search/tea+notes/results'), true);
          assert.html.textContent(host, 'search tea+notes results');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('the default of a viewport, which is no path that somebody navigated with', async function () {
          const { au, host, router, log } = await open(createSite({
            viewports: '<au-viewport name="main"></au-viewport> <au-viewport name="side" default="reports@side" fallback="not-found"></au-viewport>',
          }));
          assert.html.textContent(host, 'start not found');

          // The second viewport is filled from its default again by every navigation that leaves it free.
          assert.strictEqual(await router.load('about'), true);
          assert.html.textContent(host, 'about not found');
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('a link that gets such a path, a path that is generated for it, and the question whether it is shown: only a navigation finds that it names no route', async function () {
          const { au, host, router, root, log } = await open(createSite({ links: '<a load="reports@side"></a><a href="reports+settings"></a>' }));

          assert.strictEqual(host.querySelectorAll('a[href]').length, 2);
          assert.strictEqual(await router.generatePath('reports+settings'), urlOf('reports+settings'));
          assert.strictEqual(await root.generateRootedPath('reports(year=2026)'), urlOf('reports(year=2026)'));
          router.createViewportInstructions('reports@side', null, null);
          assert.strictEqual(router.isActive('reports@side', root), false);
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('the question whether two routes with a + between them are shown: the string names no route, also while both are shown and with LegacyUrlSyntax registered', async function () {
          for (const registrations of [[], [LegacyUrlSyntax]] as IRegistry[][]) {
            const { au, host, router, root, log, errors } = await open(createSite(), { registrations });

            assert.strictEqual(await router.load(['about', 'settings']), true);
            assert.html.textContent(host, 'about settings');
            // Without LegacyUrlSyntax the navigation itself says that the URL leaves out the settings.
            log.length = 0;
            assert.strictEqual(router.isActive(['about', 'settings'], root), true, 'the routes as an array');
            assert.strictEqual(router.isActive('about+settings', root), false, 'the routes in one string');
            assert.deepStrictEqual([log, errors], [[], []]);

            await au.stop(true);
          }
        });

        it('a redirect to such a text: AUR3402 says that the redirect names no route', async function () {
          @customElement({ name: 'reports-page', template: 'reports' })
          class Reports { }
          @customElement({ name: 'settings-page', template: 'settings' })
          class Settings { }
          @route({
            routes: [
              { path: 'reports', component: Reports },
              { path: 'settings', component: Settings },
              { path: 'old', redirectTo: 'reports+settings' },
            ],
          })
          @customElement({ name: 'app-root', template: twoViewports })
          class App { }

          const { au, router, log } = await open(App);

          assert.match(await rejection(() => router.load('old')), /^AUR3402:/);
          assert.deepStrictEqual(log, []);

          await au.stop(true);
        });

        it('a navigation that keeps the page: a pager on the page that the fallback shows for the path', async function () {
          const { au, host, router, click, log, current } = await open(createSite({ fallback: true, links: '<a id="p1" load="?page=1"></a><a id="p2" load="?page=2"></a><a id="p3" href="?page=3"></a>' }));

          assert.strictEqual(await router.load('reports@side'), true);
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [reportsAtSide], 'when the page is opened');

          for (const page of [1, 2, 3]) {
            await click(`#p${page}`);
            assert.strictEqual(current.url, urlOf(`reports@side?page=${page}`));
          }
          assert.strictEqual(await router.load('?page=4'), true);
          assert.strictEqual(current.url, urlOf('reports@side?page=4'));
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [reportsAtSide], 'nothing is said about the page again');

          await au.stop(true);
        });

        it('the page before, which the router shows again after a navigation that failed', async function () {
          // The first viewport of the root has the fallback, and nothing below the root has one.
          const { au, host, router, settled, log } = await open(createSite({
            viewports: '<au-viewport fallback="not-found"></au-viewport> <au-viewport name="side" default.bind="null"></au-viewport>',
          }));

          assert.strictEqual(await router.load('reports@side'), true);
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [reportsAtSide], 'when the page is opened');

          assert.match(await rejection(() => router.load('workspace/nowhere')), /^AUR3401:/);
          await settled();
          assert.html.textContent(host, 'not found', 'the page before is shown again');
          assert.deepStrictEqual(log, [reportsAtSide], 'nobody wrote a path for that');

          await au.stop(true);
        });
      });

      describe('a navigation of its own gets the warning', function () {
        it('a path that a canLoad hook returns', async function () {
          @customElement({ name: 'members-page', template: 'members' })
          class Members {
            public canLoad(): string { return 'reports@side'; }
          }

          const { au, host, router, settled, log } = await open(createSite({ fallback: true, routes: [{ path: 'members', component: Members }] }));

          await router.load('members');
          await settled();
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [reportsAtSide]);

          await au.stop(true);
        });

        it('each navigation with such a path, however often', async function () {
          const { au, router, log } = await open(createSite({ fallback: true }));

          assert.strictEqual(await router.load('reports@side'), true);
          assert.strictEqual(await router.load('about'), true);
          assert.strictEqual(await router.load('reports@side'), true);
          assert.deepStrictEqual(log, [reportsAtSide, reportsAtSide]);

          await au.stop(true);
        });

        it('a string where LegacyUrlSyntax is registered: that reads URLs, and a string is a path with or without it', async function () {
          const { au, host, router, log } = await open(createSite({ fallback: true }), { registrations: [LegacyUrlSyntax] });

          assert.strictEqual(await router.load('reports@side'), true);
          assert.html.textContent(host, 'not found');
          // A string is a path with LegacyUrlSyntax as well, which the text says in the place of what a URL carries.
          assert.deepStrictEqual(log, [warning('reports@side', 'app-root', shapes(viewport('side')), routeInViewport('reports', 'side'), 'LegacyUrlSyntax reads URLs; a string that is given to load or to a link is always a path.')]);

          await au.stop(true);
        });
      });

      describe('a URL from the browser', function () {
        /**
         * What came of a URL: the application, the first line of the error where the navigation to the URL failed,
         * and a way to stop the application.
         */
        type Arrival = Awaited<ReturnType<typeof start>> & { readonly failure: string | null; readonly stop: () => Promise<void> };
        /** The two ways in which the browser brings a URL: it opens the application with it, or goes to it later. */
        const arrivals: [how: string, arrive: (App: Class<object>, path: string, registrations?: IRegistry[]) => Promise<Arrival>][] = [
          ['the URL that the browser opens the application with', async (App, path, registrations) => {
            const app = await start(App, { url: browserUrl(path), registrations });
            let failure: string | null = null;
            try {
              await app.started;
            } catch (err) {
              failure = firstLine((err as Error).message);
            }
            // An application that failed to start has nothing to stop.
            return { ...app, failure, stop: async () => { if (failure === null) await app.au.stop(true); } };
          }],
          ['a URL that the browser goes to', async (App, path, registrations) => {
            const app = await open(App, { registrations });
            assert.strictEqual(await app.router.load('settings'), true);
            await app.browseTo(browserUrl(path));
            // Nobody has the promise of that navigation: where it failed, the router has logged its error.
            return { ...app, failure: app.errors[0] ?? null, stop: async () => { await app.au.stop(true); } };
          }],
        ];
        // 'about' is a route of the root, so the URL starts with a route, and registering LegacyUrlSyntax opens it.
        const aboutAtMain = warning('about@main', 'app-root', shapes(viewport('main')), fromTheUrl, registerLegacyUrlSyntax);

        for (const [how, arrive] of arrivals) {
          it(`AUR3414 says of a URL that nobody wrote it, and names LegacyUrlSyntax in the place of what to write - ${how}`, async function () {
            const { host, log, errors, current, stop } = await arrive(createSite({ fallback: true }), 'about@main');

            assert.html.textContent(host, 'not found');
            assert.strictEqual(current.url, urlOf('about@main'));
            assert.deepStrictEqual(log, [aboutAtMain]);
            assert.deepStrictEqual(errors, []);

            await stop();
          });

          it(`AUR3401 has the sentence about LegacyUrlSyntax behind its hint where no fallback answers for such a URL, and no warning is written - ${how}`, async function () {
            const { host, log, failure, stop } = await arrive(createSite(), 'about@main');

            assert.strictEqual(failure, `${notFound('about@main', 'app-root')}${addToRoutesList('about@main', 'app-root')} ${registerLegacyUrlSyntax}`);
            assert.deepStrictEqual(log, [], 'the error says it');
            assert.strictEqual(host.textContent!.includes('about'), false, 'the page of the route is not shown');

            await stop();
          });

          it(`LegacyUrlSyntax reads such a URL, and nothing is said - ${how}`, async function () {
            for (const fallback of [false, true]) {
              const { host, log, errors, current, stop } = await arrive(createSite({ fallback }), 'about@main', [LegacyUrlSyntax]);

              assert.html.textContent(host, 'about');
              assert.strictEqual(current.url, urlOf('about'), 'the URL is written again as a path');
              assert.deepStrictEqual(log, []);
              assert.deepStrictEqual(errors, []);

              await stop();
            }
          });

          it(`nothing names LegacyUrlSyntax where it is registered and the URL names no route either way - ${how}`, async function () {
            // No route has the path 'nowhere', read with the legacy URL syntax or as a path.
            const withFallback = await arrive(createSite({ fallback: true }), 'nowhere@main', [LegacyUrlSyntax]);
            assert.html.textContent(withFallback.host, 'not found');
            assert.deepStrictEqual(withFallback.log, []);
            await withFallback.stop();

            const { log, failure, stop } = await arrive(createSite(), 'nowhere@main', [LegacyUrlSyntax]);
            assert.strictEqual(failure, notFound('nowhere@main', 'app-root') + addToRoutesList('nowhere@main', 'app-root'));
            assert.deepStrictEqual(log, []);
            await stop();
          });

          it(`AUR3414 and the sentence of AUR3401 are about the part of the URL that names no route - ${how}`, async function () {
            const withFallback = await arrive(createSite({ fallback: true }), 'workspace/notes@side');
            assert.html.textContent(withFallback.host, 'workspace not found');
            assert.deepStrictEqual(withFallback.log, [warning('notes@side', workspacePath, shapes(viewport('side')), fromTheUrl, registerLegacyUrlSyntax)]);
            await withFallback.stop();

            const { log, failure, stop } = await arrive(createSite(), 'workspace/notes@side');
            assert.strictEqual(failure, `${notFound('notes@side', workspacePath)}${addToRoutesList('notes@side', 'workspace-layout')} ${registerLegacyUrlSyntax}`);
            assert.deepStrictEqual(log, []);
            await stop();
          });

          it(`a URL that has one of the characters and none of the shapes gets no warning, and the sentence in AUR3401, which is worded as a condition - ${how}`, async function () {
            // A fallback that shows a page for every path, such as a page of a wiki, is not warned about its URLs.
            const withFallback = await arrive(createSite({ fallback: true }), 'wiki/Foo_(bar)');
            assert.html.textContent(withFallback.host, 'not found');
            assert.deepStrictEqual(withFallback.log, []);
            await withFallback.stop();

            // The URL, read in the legacy URL syntax, starts with no route: registering would not open it.
            const { log, failure, stop } = await arrive(createSite(), 'wiki/Foo_(bar)');
            assert.strictEqual(failure, `${notFound('wiki/Foo_(bar)', 'app-root')}${addToRoutesList('wiki/Foo_(bar)', 'app-root')}`);
            assert.deepStrictEqual(log, []);
            await stop();
          });

          it(`AUR3401 does not name LegacyUrlSyntax for a URL without those characters, nor for one that has them in its query alone - ${how}`, async function () {
            for (const [url, path] of [['nowhere', 'nowhere'], ['serch?q=a+b', 'serch']]) {
              const { log, failure, stop } = await arrive(createSite(), url);

              assert.strictEqual(failure, notFound(path, 'app-root') + addToRoutesList(path, 'app-root'));
              assert.deepStrictEqual(log, []);
              await stop();
            }
          });

          it(`nothing is said where a parameter route takes the text of such a URL - ${how}`, async function () {
            const { host, log, errors, stop } = await arrive(createSite({ fallback: true }), 'items/7@main');

            assert.html.textContent(host, 'item 7@main');
            assert.deepStrictEqual(log, []);
            assert.deepStrictEqual(errors, []);

            await stop();
          });
        }

        it('AUR3414 says of a URL what each shape means that it has, and names LegacyUrlSyntax once', async function () {
          const [, opened] = arrivals[0];
          const { host, log, stop } = await opened(createSite({ fallback: true }), 'about@main+reports(year=2026)');

          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [
            warning('about@main+reports(year=2026)', 'app-root', shapes(siblings('\'about@main\' and \'reports(year=2026)\''), viewport('main'), parameters('year=2026')), fromTheUrl, registerLegacyUrlSyntax),
          ]);

          await stop();
        });

        // A production build prints the code of an error and its parameters, and no text. So these two tests tell
        // the build by the error, and hold in both: the tests around them are about what a development build writes.
        const inEitherBuild = (failure: string | null, development: string, production: string) =>
          assert.strictEqual(failure, failure?.startsWith('AUR3401: ') === true ? development : production);

        it('AUR3401 names LegacyUrlSyntax for such a URL in a production build as well: as one more parameter behind the five that it has', async function () {
          const [, opened] = arrivals[0];
          const { failure } = await opened(createSite(), 'about@main');
          inEitherBuild(
            failure,
            `${notFound('about@main', 'app-root')}${addToRoutesList('about@main', 'app-root')} ${registerLegacyUrlSyntax}`,
            'AUR3401:about@main:app-root:default:about@main:app-root:LegacyUrlSyntax',
          );

          // Without the characters, and with LegacyUrlSyntax registered, the error does not name LegacyUrlSyntax.
          for (const [path, registrations] of [['nowhere', []], ['nowhere@main', [LegacyUrlSyntax]]] as [string, IRegistry[]][]) {
            const { failure: plain } = await opened(createSite(), path, registrations);
            inEitherBuild(plain, notFound(path, 'app-root') + addToRoutesList(path, 'app-root'), `AUR3401:${path}:app-root:default:${path}:app-root`);
          }

          // A string that the application wrote is no URL of the browser, whatever characters it has.
          const { au, router } = await open(createSite());
          inEitherBuild(
            firstLine(await rejection(() => router.load('about@main'))),
            notFound('about@main', 'app-root') + isNoPath(legacyGist('about@main', '\'@main\'', '{ path: \'about\', viewport: \'main\' }')),
            'AUR3401:about@main:app-root:default:about@main:app-root',
          );
          await au.stop(true);
        });

        it('AUR3401 does not name LegacyUrlSyntax for the default of a viewport, which is resolved with the URL and is no part of it', async function () {
          const { started, log } = await start(createSite({
            viewports: '<au-viewport name="main"></au-viewport> <au-viewport name="side" default="reports@side"></au-viewport>',
          }));

          inEitherBuild(
            firstLine(await rejection(() => started)),
            notFound('reports@side', 'app-root', 'side') + addToRoutesList('reports@side', 'app-root'),
            'AUR3401:reports@side:app-root:side:reports@side:app-root',
          );
          assert.deepStrictEqual(log, []);
        });

        it('AUR3414 is not written again by a navigation that keeps the page which a fallback shows for the URL', async function () {
          const [, opened] = arrivals[0];
          const { host, router, log, current, stop } = await opened(createSite({ fallback: true }), 'about@main');
          assert.deepStrictEqual(log, [aboutAtMain], 'when the page is opened');

          assert.strictEqual(await router.load('?page=2'), true);
          assert.strictEqual(current.url, urlOf('about@main?page=2'));
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [aboutAtMain]);

          await stop();
        });

        it('AUR3414 is written for a URL and for a string in the same way with useEagerLoading', async function () {
          const { au, host, router, log } = await open(createSite({ fallback: true }), { url: browserUrl('about@main'), useEagerLoading: true });
          assert.html.textContent(host, 'not found');

          assert.strictEqual(await router.load('workspace/notes@side'), true);
          assert.html.textContent(host, 'workspace not found');
          assert.deepStrictEqual(log, [aboutAtMain, notesAtSide]);

          await au.stop(true);
        });

        it('AUR3414 is not written for a URL that the browser goes back to where the application wrote its path, and was told what to write', async function () {
          const { au, host, router, browseTo, log, errors, current } = await open(createSite({ fallback: true }));

          // The router writes the path of a navigation into the URL, also where a fallback answered for it.
          assert.strictEqual(await router.load('reports@side'), true);
          assert.html.textContent(host, 'not found');
          assert.strictEqual(current.url, urlOf('reports@side'));
          assert.strictEqual(await router.load('settings'), true);
          assert.deepStrictEqual(log, [reportsAtSide]);

          // The browser goes to that URL again, as it does on Back.
          await browseTo(browserUrl('reports@side'));
          assert.html.textContent(host, 'not found');
          assert.strictEqual(current.url, urlOf('reports@side'));
          assert.deepStrictEqual(log, [reportsAtSide], 'no earlier version of the router wrote that URL');

          // A URL whose path nobody was told about is told in the words for a URL.
          await browseTo(browserUrl('about@main'));
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [reportsAtSide, aboutAtMain]);
          assert.deepStrictEqual(errors, []);

          await au.stop(true);
        });

        it('AUR3414 says what to write of a string that has the text of such a URL: somebody wrote that', async function () {
          const [, opened] = arrivals[0];
          const { host, router, log, stop } = await opened(createSite({ fallback: true }), 'about@main');
          assert.strictEqual(await router.load('start'), true);

          assert.strictEqual(await router.load('about@main'), true);
          assert.html.textContent(host, 'not found');
          assert.deepStrictEqual(log, [aboutAtMain, warning('about@main', 'app-root', shapes(viewport('main')), pathInViewport('about', 'main', 'about'), urlOfViewport)]);

          await stop();
        });
      });

      // What the warning says, text by text: what the legacy URL syntax reads in the path, one spelling for the whole
      // string as it was written, and what a URL does with that spelling. Each spelling is navigated with as well, and
      // opens what an earlier version of the router opened for the string.
      describe('what the warning says', function () {
        const about = (path: string, at: string, what: string) => `AUR3414: The path '${path}' matches no route path in '${at}': ${what}`;
        // The error of the navigation. Its hint has what the warning said of the path, and names the warning.
        const unknown = (name: string, at: string, hint: string) =>
          `AUR3401: Neither the route '${name}' matched any configured route at '${at}' nor a fallback is configured for the viewport 'default' - ${hint}`;
        const seeWarning = 'The warning AUR3414, logged before this error, has the details.';
        const fromTheUrl = 'The path comes from the URL that the browser opened.';
        const registerLegacyUrlSyntax = `If an earlier version of the router wrote this URL, register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to have URLs read in the legacy URL syntax.`;
        // What a URL does with a spelling that has several routes, or that names a viewport.
        const urlOfSiblings = `A URL carries the routes of sibling viewports only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`;
        const urlOfViewport = `A URL carries a viewport that is chosen for one navigation only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`;
        const aStringIsAPath = 'LegacyUrlSyntax reads URLs; a string that is given to load or to a link is always a path.';

        const sitePath = 'site-root';
        const workspaceAt = 'site-root/workspace-layout';

        type Asking = { readonly contextRouter: IContextRouter };

        // A site with three viewports, of which 'side' and 'right' show nothing by themselves:
        //
        //     site-root           reports (id rep, with a page x) | notes | item/:id (id item) | welcome (id home)
        //                         users/:id (id user) | tag/:name | top+10 | workspace
        //       workspace-layout  items | reports           (a viewport without a name, and one named side)
        //
        // `itemId` leaves the route of the item without its route id. `viewports` configures a viewport on the route
        // that it names: 'reports' and 'home' at the root, 'workspace reports' in the workspace. `links` and
        // `workspaceLinks` are markup with links, and `fallback` gives the root a fallback.
        function createSite({ fallback = false, links = '', workspaceLinks = '', itemId = true, viewports = {} }: {
          fallback?: boolean;
          links?: string;
          workspaceLinks?: string;
          itemId?: boolean;
          viewports?: { reports?: string; home?: string; 'workspace reports'?: string };
        } = {}) {
          const configured = (viewportName: string | undefined) => viewportName === void 0 ? {} : { viewport: viewportName };

          @customElement({ name: 'start-page', template: 'start' })
          class Start { }
          @customElement({ name: 'x-page', template: 'x' })
          class X { }
          @route({ routes: [{ path: 'x', component: X }] })
          @customElement({ name: 'reports-layout', template: 'reports[<au-viewport></au-viewport>]' })
          class Reports { }
          @customElement({ name: 'notes-page', template: 'notes' })
          class Notes { }
          @customElement({ name: 'item-page', template: 'item ${id}' })
          class Item {
            public id: string = '';
            public loading(params: Params): void { this.id = params.id!; }
          }
          @customElement({ name: 'welcome-page', template: 'welcome' })
          class Welcome { }
          @customElement({ name: 'user-page', template: 'user ${id}' })
          class User {
            public id: string = '';
            public loading(params: Params): void { this.id = params.id!; }
          }
          @customElement({ name: 'tag-page', template: 'tag ${name}' })
          class Tag {
            public name: string = '';
            public loading(params: Params): void { this.name = params.name!; }
          }
          @customElement({ name: 'chart-page', template: 'chart' })
          class Chart { }
          @customElement({ name: 'not-found', template: 'not found' })
          class NotFound { }

          @customElement({ name: 'items-page', template: 'items' })
          class Items { }
          @customElement({ name: 'figures-page', template: 'figures' })
          class Figures { }
          @route({
            routes: [
              { path: 'items', component: Items },
              { path: 'reports', component: Figures, ...configured(viewports['workspace reports']) },
            ],
          })
          @customElement({ name: 'workspace-layout', template: `${workspaceLinks}workspace[<au-viewport></au-viewport>|<au-viewport name="side" default.bind="null"></au-viewport>]` })
          class Workspace {
            public readonly contextRouter: IContextRouter = resolve(IContextRouter);
          }

          @route({
            routes: [
              { path: ['', 'start'], component: Start },
              { id: 'rep', path: 'reports', component: Reports, ...configured(viewports.reports) },
              { path: 'notes', component: Notes },
              { ...(itemId ? { id: 'item' } : {}), path: 'item/:id', component: Item },
              { id: 'home', path: 'welcome', component: Welcome, ...configured(viewports.home) },
              { id: 'user', path: 'users/:id', component: User },
              { path: 'tag/:name', component: Tag },
              { path: 'top+10', component: Chart },
              { path: 'workspace', component: Workspace },
              { path: 'not-found', component: NotFound },
            ],
            ...(fallback ? { fallback: 'not-found' } : {}),
          })
          @customElement({
            name: 'site-root',
            template: `${links}main[<au-viewport name="main"></au-viewport>] side[<au-viewport name="side" default.bind="null"></au-viewport>] right[<au-viewport name="right" default.bind="null"></au-viewport>]`,
          })
          class Site { }

          return Site;
        }

        type SiteApp = Awaited<ReturnType<typeof open>>;

        /** The rendered page, as the user reads it. */
        const pageOf = ({ host }: SiteApp) => (host.textContent ?? '').replace(/\s+/g, ' ').trim();
        /** The two warnings about a path, of what the console has. */
        const saidOf = ({ log }: SiteApp) => log.filter(line => /^AUR341[34]:/.test(line));

        /**
         * Navigates with each spelling from the start page, and says what the page shows then. A spelling is what a
         * call is given, or a function that navigates in another way, such as a click on a link.
         */
        async function assertOpens(app: SiteApp, spellings: unknown[], shows: string): Promise<void> {
          for (const spelling of spellings) {
            assert.strictEqual(await app.router.load('/start'), true);
            assert.strictEqual(pageOf(app), 'main[start] side[] right[]');
            if (typeof spelling === 'function') await (spelling as () => unknown)();
            else assert.strictEqual(await app.router.load(spelling as NavigationInstruction), true);
            assert.strictEqual(pageOf(app), shows);
          }
        }

        describe('for several routes', function () {
          it('a + between two routes: the routes as an array, which a URL carries only with LegacyUrlSyntax', async function () {
            const app = await open(createSite({ links: `<a load.bind="['reports', 'notes']"></a>` }));
            const { au, router, click } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('reports+notes'))),
              unknown('reports+notes', sitePath, `'reports+notes' is written in the legacy URL syntax (it has '+'). In its place, write ['reports', 'notes']. ${seeWarning}`),
            );
            assert.strictEqual(pageOf(app), 'main[start] side[] right[]');
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path 'reports+notes' matches no route path in 'site-root': in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'reports' and 'notes'); in a path it is ordinary text. Write the routes as an array (load.bind="['reports', 'notes']" in a template, ['reports', 'notes'] in code). A URL carries the routes of sibling viewports only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`,
            ]);

            await assertOpens(app, [['reports', 'notes'], () => click('a')], 'main[reports[]] side[notes] right[]');

            await au.stop(true);
          });

          it('with LegacyUrlSyntax registered, the text says that a string is a path all the same, and the URL has both routes', async function () {
            const app = await open(createSite({ fallback: true }), { registrations: [LegacyUrlSyntax] });
            const { au, router, current } = app;

            assert.strictEqual(await router.load('reports+notes'), true);
            assert.strictEqual(await router.load('reports@side'), true);
            assert.deepStrictEqual(saidOf(app), [
              about('reports+notes', sitePath, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'reports' and 'notes'); in a path it is ordinary text. Write the routes as an array (load.bind="['reports', 'notes']" in a template, ['reports', 'notes'] in code). ${aStringIsAPath}`),
              about('reports@side', sitePath, `in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route that 'reports' opens (viewport: 'side'), and write the path without '@side'; a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ path: 'reports', viewport: 'side' }" in a template, { path: 'reports', viewport: 'side' } in code). ${aStringIsAPath}`),
            ]);

            await assertOpens(app, [['reports', 'notes']], 'main[reports[]] side[notes] right[]');
            assert.strictEqual(current.url, urlOf('reports+notes'));
            await assertOpens(app, [{ path: 'reports', viewport: 'side' }], 'main[start] side[reports[]] right[]');
            assert.strictEqual(current.url, urlOf('reports@side'));

            await au.stop(true);
          });

          it('every shape that the path has, and an array of an instruction for each route', async function () {
            const instructions = `[{ route: 'item', params: { id: '42' }, viewport: 'side' }, { path: 'notes', viewport: 'main' }]`;
            const app = await open(createSite({ links: `<a load.bind="${instructions}"></a>` }));
            const { au, router, click } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('item(id=42)@side+notes@main'))),
              unknown('item(id=42)@side+notes@main', sitePath, `'item(id=42)@side+notes@main' is written in the legacy URL syntax (it has '+', '@side', and '(id=42)'). In its place, write ${instructions}. ${seeWarning}`),
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path 'item(id=42)@side+notes@main' matches no route path in 'site-root': in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'item(id=42)@side' and 'notes@main'), '@side' names the viewport of the route before it, and '(id=42)' holds the values for the parameters of the route before it; in a path they are ordinary text. Write the routes as an array (load.bind="[{ route: 'item', params: { id: '42' }, viewport: 'side' }, { path: 'notes', viewport: 'main' }]" in a template, [{ route: 'item', params: { id: '42' }, viewport: 'side' }, { path: 'notes', viewport: 'main' }] in code). A URL carries the routes of sibling viewports only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`,
            ]);

            await assertOpens(
              app,
              [[{ route: 'item', params: { id: '42' }, viewport: 'side' }, { path: 'notes', viewport: 'main' }], () => click('a')],
              'main[notes] side[item 42] right[]',
            );

            await au.stop(true);
          });

          it('no array where one of the routes has no instruction: values for a text that is no route id', async function () {
            const app = await open(createSite({ itemId: false }));
            const { au, router } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('item(id=42)@side+notes@main'))),
              unknown('item(id=42)@side+notes@main', sitePath, `'item(id=42)@side+notes@main' is written in the legacy URL syntax (it has '+', '@side', and '(id=42)'). ${seeWarning}`),
            );
            assert.deepStrictEqual(saidOf(app), [
              about('item(id=42)@side+notes@main', sitePath, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'item(id=42)@side' and 'notes@main'), '@side' names the viewport of the route before it, and '(id=42)' holds the values for the parameters of the route before it; in a path they are ordinary text.`),
            ]);

            // Nor where what follows a route id does not fit the parameters of its route: no path leads there.
            assert.match(await rejection(() => router.load('user/7/x+notes')), /^AUR3401:/);
            assert.deepStrictEqual(saidOf(app).slice(1), [
              `AUR3413: The path 'user/7/x+notes' matches no route path in 'site-root': its first segment, 'user', is the route id of a route in 'site-root', and that route has the route path 'users/:id'.`,
              about('user/7/x+notes', sitePath, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'user/7/x' and 'notes'); in a path it is ordinary text.`),
            ]);

            await au.stop(true);
          });

          it('a route id among the routes: the route id in route, and a plain path as a string', async function () {
            const app = await open(createSite({ links: `<a load.bind="[{ route: 'home' }, 'notes']"></a>` }));
            const { au, router, click } = app;

            assert.match(await rejection(() => router.load('home+notes')), /^AUR3401:/);
            assert.deepStrictEqual(saidOf(app), [
              about('home+notes', sitePath, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'home' and 'notes'); in a path it is ordinary text. Write the routes as an array (load.bind="[{ route: 'home' }, 'notes']" in a template, [{ route: 'home' }, 'notes'] in code). ${urlOfSiblings}`),
            ]);

            await assertOpens(app, [[{ route: 'home' }, 'notes'], () => click('a')], 'main[welcome] side[notes] right[]');

            await au.stop(true);
          });

          it('a route id with a rest among the routes: the path to its route, and the other warning names this one for the spelling', async function () {
            const app = await open(createSite({ links: `<a load.bind="['users/7', 'notes']"></a>` }));
            const { au, router, click } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('user/7+notes'))),
              unknown('user/7+notes', sitePath, `The first segment of 'user/7+notes', 'user', is the route id of a route in 'site-root'. 'user/7+notes' is written in the legacy URL syntax (it has '+'). In its place, write ['users/7', 'notes']. The warnings AUR3413 and AUR3414, logged before this error, have the details.`),
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3413: The path 'user/7+notes' matches no route path in 'site-root': its first segment, 'user', is the route id of a route in 'site-root', and that route has the route path 'users/:id'. The warning AUR3414, logged with this one, has a spelling for the whole path.`,
              about('user/7+notes', sitePath, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'user/7' and 'notes'); in a path it is ordinary text. Write the routes as an array (load.bind="['users/7', 'notes']" in a template, ['users/7', 'notes'] in code). ${urlOfSiblings}`),
            ]);

            await assertOpens(app, [['users/7', 'notes'], () => click('a')], 'main[user 7] side[notes] right[]');

            await au.stop(true);
          });

          it('a string of which a route above took a part: the whole path as an array', async function () {
            const app = await open(createSite({ links: `<a load.bind="['workspace/items', 'notes']"></a>` }));
            const { au, router, click } = app;

            // The error quotes the part of the path that matches no route. The spelling is for the whole path, so the
            // error leaves it to the warning.
            assert.strictEqual(
              firstLine(await rejection(() => router.load('workspace/items+notes'))),
              unknown('items+notes', workspaceAt, `'items+notes' is written in the legacy URL syntax (it has '+'). ${seeWarning}`),
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path 'items+notes' matches no route path in 'site-root/workspace-layout': in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'workspace/items' and 'notes'); in a path it is ordinary text. Write the whole path, 'workspace/items+notes', as an array (load.bind="['workspace/items', 'notes']" in a template, ['workspace/items', 'notes'] in code). A URL carries the routes of sibling viewports only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`,
            ]);

            await assertOpens(app, [['workspace/items', 'notes'], () => click('a')], 'main[workspace[items|]] side[notes] right[]');

            await au.stop(true);
          });

          it('the first route has what the author wrote in front of the string: a /, or the ../ of a component below the root', async function () {
            const app = await open(createSite({
              links: `<a id="root" load.bind="['/reports', 'notes']"></a>`,
              workspaceLinks: `<a id="up" load.bind="['../reports', 'notes']"></a>`,
            }));
            const { au, router, vm, click } = app;

            assert.match(await rejection(() => router.load('/reports+notes')), /^AUR3401:/);
            assert.strictEqual(await router.load('workspace/items'), true);
            assert.match(await rejection(() => vm<Asking>('workspace-layout').contextRouter.load('../reports+notes')), /^AUR3401:/);
            assert.deepStrictEqual(saidOf(app), [
              about('reports+notes', sitePath, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'reports' and 'notes'); in a path it is ordinary text. Write the routes as an array (load.bind="['/reports', 'notes']" in a template, ['/reports', 'notes'] in code). ${urlOfSiblings}`),
              about('reports+notes', sitePath, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'reports' and 'notes'); in a path it is ordinary text. Write the routes as an array (load.bind="['../reports', 'notes']" in a template, ['../reports', 'notes'] in code). ${urlOfSiblings}`),
            ]);

            const both = 'main[reports[]] side[notes] right[]';
            await assertOpens(app, [['/reports', 'notes'], () => click('#root')], both);
            // Written in the workspace, the second spelling starts at the root as the string did.
            for (const navigate of [() => vm<Asking>('workspace-layout').contextRouter.load(['../reports', 'notes']), () => click('#up')]) {
              assert.strictEqual(await router.load('/workspace/items'), true);
              await navigate();
              assert.strictEqual(pageOf(app), both);
            }

            await au.stop(true);
          });

          it('no array for a string that is one of several instructions of a call, where an array has no place', async function () {
            const app = await open(createSite());
            const { au, router } = app;

            assert.match(await rejection(() => router.load(['notes', 'reports+welcome'])), /^AUR3401:/);
            assert.deepStrictEqual(saidOf(app), [
              about('reports+welcome', sitePath, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'reports' and 'welcome'); in a path it is ordinary text.`),
            ]);

            // The routes that the text names, as instructions of the call.
            assert.strictEqual(await router.load(['notes', 'reports', 'welcome']), true);
            assert.strictEqual(pageOf(app), 'main[notes] side[reports[]] right[welcome]');

            await au.stop(true);
          });
        });

        describe('for the viewport of a route', function () {
          it('a viewport behind a path: configure it on the route, or name it in the instruction', async function () {
            const instruction = `{ path: 'reports', viewport: 'side' }`;
            const app = await open(createSite({ links: `<a load.bind="${instruction}"></a>` }));
            const { au, router, click } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('reports@side'))),
              unknown('reports@side', sitePath, `'reports@side' is written in the legacy URL syntax (it has '@side'). In its place, write ${instruction}. ${seeWarning}`),
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path 'reports@side' matches no route path in 'site-root': in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route that 'reports' opens (viewport: 'side'), and write the path without '@side'; a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ path: 'reports', viewport: 'side' }" in a template, { path: 'reports', viewport: 'side' } in code). A URL carries a viewport that is chosen for one navigation only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`,
            ]);

            const inTheSideViewport = 'main[start] side[reports[]] right[]';
            await assertOpens(app, [{ path: 'reports', viewport: 'side' }, () => click('a')], inTheSideViewport);
            await au.stop(true);

            // With the viewport configured on the route, the path without the name leads there, and so does a URL.
            const configured = await open(createSite({ viewports: { reports: 'side' } }));
            await assertOpens(configured, ['reports'], inTheSideViewport);
            assert.strictEqual(configured.current.url, urlOf('reports'));
            await configured.au.stop(true);
            const reopened = await open(createSite({ viewports: { reports: 'side' } }), { url: browserUrl('reports') });
            assert.strictEqual(pageOf(reopened), inTheSideViewport);
            assert.deepStrictEqual(reopened.log, []);
            await reopened.au.stop(true);
          });

          it('a viewport behind the first segment of a longer path: the path without the name, and the viewport in the instruction', async function () {
            const app = await open(createSite({ links: `<a load.bind="{ path: 'reports/x', viewport: 'side' }"></a>` }));
            const { au, router, click } = app;

            assert.match(await rejection(() => router.load('reports@side/x')), /^AUR3401:/);
            assert.deepStrictEqual(saidOf(app), [
              about('reports@side/x', sitePath, `in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route that 'reports' opens (viewport: 'side'), and write the path without '@side'; a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ path: 'reports/x', viewport: 'side' }" in a template, { path: 'reports/x', viewport: 'side' } in code). ${urlOfViewport}`),
            ]);

            await assertOpens(app, [{ path: 'reports/x', viewport: 'side' }, () => click('a')], 'main[start] side[reports[x]] right[]');
            await au.stop(true);

            const configured = await open(createSite({ viewports: { reports: 'side' } }));
            await assertOpens(configured, ['reports/x'], 'main[start] side[reports[x]] right[]');
            await configured.au.stop(true);
          });

          it('a viewport behind a later segment: only the configuration of its route says that, so the text names that route', async function () {
            const app = await open(createSite());
            const { au, router } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('workspace/reports@side'))),
              unknown('reports@side', workspaceAt, `'reports@side' is written in the legacy URL syntax (it has '@side'). ${seeWarning}`),
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path 'reports@side' matches no route path in 'site-root/workspace-layout': in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route that 'reports' opens (viewport: 'side'), and write the path without '@side'.`,
            ]);
            await au.stop(true);

            // With that configuration, the path without the name shows the route in the side viewport of the workspace.
            const configured = await open(createSite({ viewports: { 'workspace reports': 'side' } }));
            await assertOpens(configured, ['workspace/reports'], 'main[workspace[|figures]] side[] right[]');
            assert.deepStrictEqual(configured.log, []);
            await configured.au.stop(true);
          });

          it('a viewport behind a route id: configure it on that route and use the route id in route, or name it in the instruction', async function () {
            const instruction = `{ route: 'home', viewport: 'right' }`;
            const app = await open(createSite({ links: `<a load.bind="${instruction}"></a>` }));
            const { au, router, click } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('home@right'))),
              unknown('home@right', sitePath, `'home@right' is written in the legacy URL syntax (it has '@right'). In its place, write ${instruction}. ${seeWarning}`),
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path 'home@right' matches no route path in 'site-root': in the legacy URL syntax, '@right' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route with the route id 'home' (viewport: 'right'), and use the route id in 'route' (load="route: home" in a template, { route: 'home' } in code); a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ route: 'home', viewport: 'right' }" in a template, { route: 'home', viewport: 'right' } in code). A URL carries a viewport that is chosen for one navigation only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`,
            ]);

            const inTheRightViewport = 'main[start] side[] right[welcome]';
            await assertOpens(app, [{ route: 'home', viewport: 'right' }, () => click('a')], inTheRightViewport);
            await au.stop(true);

            const configured = await open(createSite({ viewports: { home: 'right' }, links: '<a load="route: home"></a>' }));
            await assertOpens(configured, [{ route: 'home' }, () => configured.click('a')], inTheRightViewport);
            assert.strictEqual(configured.current.url, urlOf('welcome'));
            await configured.au.stop(true);
            const reopened = await open(createSite({ viewports: { home: 'right' } }), { url: browserUrl('welcome') });
            assert.strictEqual(pageOf(reopened), inTheRightViewport);
            await reopened.au.stop(true);
          });

          it('a viewport behind a route id that has a rest: the path to its route, with the viewport configured or in the instruction', async function () {
            const app = await open(createSite({ links: `<a load.bind="{ path: '/reports/x', viewport: 'side' }"></a>` }));
            const { au, router, click } = app;

            assert.match(await rejection(() => router.load('rep@side/x')), /^AUR3401:/);
            assert.deepStrictEqual(saidOf(app), [
              about('rep@side/x', sitePath, `in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route with the route id 'rep' (viewport: 'side'), and write the path to that route (load="/reports/x" in a template, '/reports/x' in code); a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ path: '/reports/x', viewport: 'side' }" in a template, { path: '/reports/x', viewport: 'side' } in code). ${urlOfViewport}`),
            ]);

            await assertOpens(app, [{ path: '/reports/x', viewport: 'side' }, () => click('a')], 'main[start] side[reports[x]] right[]');
            await au.stop(true);

            const configured = await open(createSite({ viewports: { reports: 'side' } }));
            await assertOpens(configured, ['/reports/x'], 'main[start] side[reports[x]] right[]');
            await configured.au.stop(true);
          });

          it('a viewport behind a later segment of a path that starts with a route id: each warning has its part', async function () {
            const app = await open(createSite());
            const { au, router } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('rep/x@side'))),
              unknown('rep/x@side', sitePath, `The first segment of 'rep/x@side', 'rep', is the route id of a route in 'site-root'. 'rep/x@side' is written in the legacy URL syntax (it has '@side'). The warnings AUR3413 and AUR3414, logged before this error, have the details.`),
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3413: The path 'rep/x@side' matches no route path in 'site-root': its first segment, 'rep', is the route id of a route in 'site-root', and that route has the route path 'reports'.`,
              about('rep/x@side', sitePath, `in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route that 'x' opens (viewport: 'side'), and write the path without '@side'.`),
            ]);

            // The path without the name is told what to write for its route id.
            assert.match(await rejection(() => router.load('rep/x')), /^AUR3401:/);
            assert.strictEqual(
              saidOf(app)[2],
              `AUR3413: The path 'rep/x' matches no route path in 'site-root': its first segment, 'rep', is the route id of a route in 'site-root', and that route has the route path 'reports'. Write the path to that route in place of 'rep' (load="/reports/x" in a template, '/reports/x' in code).`,
            );
            await assertOpens(app, ['/reports/x'], 'main[reports[x]] side[] right[]');

            await au.stop(true);
          });

          it('a + that the text does not take for a separator of routes stays in the path that the instruction has', async function () {
            const app = await open(createSite());
            const { au, router } = app;

            // What follows the + starts with a digit, as no name of a route does.
            assert.match(await rejection(() => router.load('top+10@side')), /^AUR3401:/);
            assert.deepStrictEqual(saidOf(app), [
              about('top+10@side', sitePath, `in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. Configure the viewport on the route that 'top+10' opens (viewport: 'side'), and write the path without '@side'; a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (load.bind="{ path: 'top+10', viewport: 'side' }" in a template, { path: 'top+10', viewport: 'side' } in code). ${urlOfViewport}`),
            ]);

            await assertOpens(app, [{ path: 'top+10', viewport: 'side' }], 'main[start] side[chart] right[]');

            await au.stop(true);
          });
        });

        describe('for the values of a route', function () {
          it('values behind a route id: the route id in route, with the values in params', async function () {
            const app = await open(createSite({ links: `<a load="route: item; params.bind: { id: '42' }"></a>` }));
            const { au, router, click } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('item(id=42)'))),
              unknown('item(id=42)', sitePath, `'item(id=42)' is written in the legacy URL syntax (it has '(id=42)'). In its place, write { route: 'item', params: { id: '42' } }. ${seeWarning}`),
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path 'item(id=42)' matches no route path in 'site-root': in the legacy URL syntax, '(id=42)' holds the values for the parameters of the route before it; in a path it is ordinary text. Use the route id in 'route', with the values in 'params' (load="route: item; params.bind: { id: '42' }" in a template, { route: 'item', params: { id: '42' } } in code).`,
            ]);

            await assertOpens(app, [{ route: 'item', params: { id: '42' } }, () => click('a')], 'main[item 42] side[] right[]');

            await au.stop(true);
          });

          it('values and a viewport behind a route id: one instruction with all three', async function () {
            const instruction = `{ route: 'item', params: { id: '42' }, viewport: 'side' }`;
            const app = await open(createSite({ links: `<a load.bind="${instruction}"></a>` }));
            const { au, router, click } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('item(id=42)@side'))),
              unknown('item(id=42)@side', sitePath, `'item(id=42)@side' is written in the legacy URL syntax (it has '@side' and '(id=42)'). In its place, write ${instruction}. ${seeWarning}`),
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path 'item(id=42)@side' matches no route path in 'site-root': in the legacy URL syntax, '@side' names the viewport of the route before it and '(id=42)' holds the values for the parameters of the route before it; in a path they are ordinary text. Use the route id in 'route', with the values in 'params' and the viewport in 'viewport' (load.bind="{ route: 'item', params: { id: '42' }, viewport: 'side' }" in a template, { route: 'item', params: { id: '42' }, viewport: 'side' } in code). A URL carries a viewport that is chosen for one navigation only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`,
            ]);

            await assertOpens(app, [{ route: 'item', params: { id: '42' }, viewport: 'side' }, () => click('a')], 'main[start] side[item 42] right[]');

            await au.stop(true);
          });

          it('a value without a name is left out of the params, and the text says where it goes', async function () {
            const app = await open(createSite());
            const { au, router, current } = app;

            // The spelling has a place to fill in, so the error does not give it as what to write.
            assert.strictEqual(
              firstLine(await rejection(() => router.load('item(42,sort=asc)'))),
              unknown('item(42,sort=asc)', sitePath, `'item(42,sort=asc)' is written in the legacy URL syntax (it has '(42,sort=asc)'). ${seeWarning}`),
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path 'item(42,sort=asc)' matches no route path in 'site-root': in the legacy URL syntax, '(42,sort=asc)' holds the values for the parameters of the route before it; in a path it is ordinary text. Use the route id in 'route', with the values in 'params' (load="route: item; params.bind: { sort: 'asc', ... }" in a template, { route: 'item', params: { sort: 'asc', ... } } in code). A value without a name goes in 'params' under the name of its parameter.`,
            ]);

            await assertOpens(app, [{ route: 'item', params: { sort: 'asc', id: '42' } }], 'main[item 42] side[] right[]');
            assert.strictEqual(current.url, urlOf('item/42?sort=asc'));

            await au.stop(true);
          });

          it('values behind a text that is no route id: the text says the condition, and how a path has the values', async function () {
            const app = await open(createSite());
            const { au, router } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('tag(name=x)'))),
              unknown('tag(name=x)', sitePath, `'tag(name=x)' is written in the legacy URL syntax (it has '(name=x)'). ${seeWarning}`),
            );
            assert.match(await rejection(() => router.load('tag(name=x)@side')), /^AUR3401:/);
            assert.deepStrictEqual(saidOf(app), [
              about('tag(name=x)', sitePath, `in the legacy URL syntax, '(name=x)' holds the values for the parameters of the route before it; in a path it is ordinary text. If 'tag' is a route id, use it in 'route', with the values in 'params' (load="route: tag; params.bind: { name: 'x' }" in a template, { route: 'tag', params: { name: 'x' } } in code). Or write the path to the route, with each value in place of its parameter.`),
              about('tag(name=x)@side', sitePath, `in the legacy URL syntax, '@side' names the viewport of the route before it and '(name=x)' holds the values for the parameters of the route before it; in a path they are ordinary text. If 'tag' is a route id, use it in 'route', with the values in 'params' (load.bind="{ route: 'tag', params: { name: 'x' }, viewport: 'side' }" in a template, { route: 'tag', params: { name: 'x' }, viewport: 'side' } in code). Or write the path to the route, with each value in place of its parameter. ${urlOfViewport}`),
            ]);

            // 'tag' is no route id here, so the path with the value in the place of its parameter is the spelling.
            assert.match(await rejection(() => router.load({ route: 'tag', params: { name: 'x' } })), /^AUR3405:/);
            await assertOpens(app, ['tag/x'], 'main[tag x] side[] right[]');

            await au.stop(true);
          });

          it('a route id of a parent is found for one route, and not among several, which would all move to the parent with it', async function () {
            const app = await open(createSite());
            const { au, router, vm } = app;
            assert.strictEqual(await router.load('workspace/items'), true);

            const workspace = () => vm<Asking>('workspace-layout').contextRouter;
            assert.match(await rejection(() => workspace().load('item(id=42)')), /^AUR3401:/);
            assert.match(await rejection(() => workspace().load('item(id=42)+items')), /^AUR3401:/);
            assert.deepStrictEqual(saidOf(app), [
              about('item(id=42)', workspaceAt, `in the legacy URL syntax, '(id=42)' holds the values for the parameters of the route before it; in a path it is ordinary text. Use the route id in 'route', with the values in 'params' (load="route: item; params.bind: { id: '42' }" in a template, { route: 'item', params: { id: '42' } } in code).`),
              about('item(id=42)+items', workspaceAt, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'item(id=42)' and 'items') and '(id=42)' holds the values for the parameters of the route before it; in a path they are ordinary text.`),
            ]);

            // From the workspace, the route id is looked up in the parents, and opens the route of the root.
            assert.strictEqual(await workspace().load({ route: 'item', params: { id: '42' } }), true);
            assert.strictEqual(pageOf(app), 'main[item 42] side[] right[]');

            await au.stop(true);
          });

          it('values in the middle of a longer path: no instruction has them there, and the text gives none', async function () {
            const app = await open(createSite());
            const { au, router } = app;

            assert.match(await rejection(() => router.load('a/item(id=1)/b')), /^AUR3401:/);
            assert.match(await rejection(() => router.load('workspace/reports@side+notes')), /^AUR3401:/);
            assert.deepStrictEqual(saidOf(app), [
              about('a/item(id=1)/b', sitePath, `in the legacy URL syntax, '(id=1)' holds the values for the parameters of the route before it; in a path it is ordinary text.`),
              // Neither is there an array where one of several routes names a viewport behind a later segment.
              about('reports@side+notes', workspaceAt, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'workspace/reports@side' and 'notes') and '@side' names the viewport of the route before it; in a path they are ordinary text.`),
            ]);

            await au.stop(true);
          });
        });

        // A part that is empty, or whose first segment is empty, '.' or '..', is no instruction. An empty string in
        // an array opens the empty route path, and '..' at the start of an instruction sets the routing context of
        // the whole call. So a string with such a part has no spelling: the text says what the legacy URL syntax
        // reads in it, and the error of the navigation has nothing to write in its place.
        describe('for a part that is empty, or starts with a dot segment', function () {
          it('an empty part after the last +: what the legacy URL syntax reads in the string, and no spelling', async function () {
            const app = await open(createSite());
            const { au, router } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('a+b+'))),
              `AUR3401: Neither the route 'a+b+' matched any configured route at 'site-root' nor a fallback is configured for the viewport 'default' - 'a+b+' is written in the legacy URL syntax (it has '+'). The warning AUR3414, logged before this error, has the details.`,
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path 'a+b+' matches no route path in 'site-root': in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'a', 'b', and ''); in a path it is ordinary text.`,
            ]);
            assert.strictEqual(pageOf(app), 'main[start] side[] right[]');

            await au.stop(true);
          });

          it('the name of a viewport after a segment that is ..: what the legacy URL syntax reads in the string, and no spelling', async function () {
            const app = await open(createSite());
            const { au, router } = app;

            assert.strictEqual(
              firstLine(await rejection(() => router.load('..@x'))),
              `AUR3401: Neither the route '..@x' matched any configured route at 'site-root' nor a fallback is configured for the viewport 'default' - '..@x' is written in the legacy URL syntax (it has '@x'). The warning AUR3414, logged before this error, has the details.`,
            );
            assert.deepStrictEqual(saidOf(app), [
              `AUR3414: The path '..@x' matches no route path in 'site-root': in the legacy URL syntax, '@x' names the viewport of the route before it; in a path it is ordinary text.`,
            ]);
            assert.strictEqual(pageOf(app), 'main[start] side[] right[]');

            await au.stop(true);
          });

          for (const [string, reads, has] of [
            ['reports+notes+', '\'+\' separates the routes of sibling viewports (here \'reports\', \'notes\', and \'\')', '\'+\''],
            ['+reports+notes', '\'+\' separates the routes of sibling viewports (here \'\', \'reports\', and \'notes\')', '\'+\''],
            ['reports+notes+../welcome', '\'+\' separates the routes of sibling viewports (here \'reports\', \'notes\', and \'../welcome\')', '\'+\''],
            ['reports+notes+./welcome', '\'+\' separates the routes of sibling viewports (here \'reports\', \'notes\', and \'./welcome\')', '\'+\''],
            ['.@side', '\'@side\' names the viewport of the route before it', '\'@side\''],
          ]) {
            it(`no spelling for '${string}'`, async function () {
              const app = await open(createSite());
              const { au, router } = app;

              assert.strictEqual(
                firstLine(await rejection(() => router.load(string))),
                unknown(string, sitePath, `'${string}' is written in the legacy URL syntax (it has ${has}). ${seeWarning}`),
              );
              assert.deepStrictEqual(saidOf(app), [about(string, sitePath, `in the legacy URL syntax, ${reads}; in a path it is ordinary text.`)]);

              await au.stop(true);
            });
          }

          it('an array with the empty part would open the empty route path next to the routes that the string names', async function () {
            const app = await open(createSite());
            const { au, router } = app;

            // The start page has the empty route path, and takes the third viewport.
            assert.strictEqual(await router.load(['reports', 'notes', '']), true);
            assert.strictEqual(pageOf(app), 'main[reports[]] side[notes] right[start]');

            await au.stop(true);
          });
        });

        describe('for a URL from the browser', function () {
          it('what the legacy URL syntax reads in the URL, where the path comes from, and LegacyUrlSyntax where the URL starts with a route', async function () {
            const { au, host, browseTo, log } = await open(createSite({ fallback: true }));

            for (const path of ['reports@side', 'item(id=42)@side+notes@main', 'nowhere@main']) {
              await browseTo(browserUrl(path));
              assert.strictEqual(host.textContent!.includes('not found'), true, path);
            }
            assert.deepStrictEqual(log, [
              `AUR3414: The path 'reports@side' matches no route path in 'site-root': in the legacy URL syntax, '@side' names the viewport of the route before it; in a path it is ordinary text. The path comes from the URL that the browser opened. If an earlier version of the router wrote this URL, register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to have URLs read in the legacy URL syntax.`,
              about('item(id=42)@side+notes@main', sitePath, `in the legacy URL syntax, '+' separates the routes of sibling viewports (here 'item(id=42)@side' and 'notes@main'), '@side' names the viewport of the route before it, and '(id=42)' holds the values for the parameters of the route before it; in a path they are ordinary text. ${fromTheUrl} ${registerLegacyUrlSyntax}`),
              // No route has the route path or the route id 'nowhere': registering would not open this URL.
              about('nowhere@main', sitePath, `in the legacy URL syntax, '@main' names the viewport of the route before it; in a path it is ordinary text. ${fromTheUrl}`),
            ]);

            await au.stop(true);
          });

          it('where no fallback answers, the error names LegacyUrlSyntax only for a URL that starts with a route', async function () {
            const failure = async (path: string) => firstLine(await rejection(async () => (await start(createSite(), { url: browserUrl(path) })).started));

            assert.strictEqual(
              await failure('item(id=42)'),
              unknown('item(id=42)', sitePath, `did you forget to add 'item(id=42)' to the routes list of the route decorator of 'site-root'? ${registerLegacyUrlSyntax}`),
            );
            assert.strictEqual(
              await failure('reports@side'),
              unknown('reports@side', sitePath, `did you forget to add 'reports@side' to the routes list of the route decorator of 'site-root'? ${registerLegacyUrlSyntax}`),
            );
            assert.strictEqual(
              await failure('nowhere@main'),
              unknown('nowhere@main', sitePath, `did you forget to add 'nowhere@main' to the routes list of the route decorator of 'site-root'?`),
            );

            // Registered, it reads the first two URLs.
            for (const [path, shows] of [['item(id=42)', 'main[item 42] side[] right[]'], ['reports@side', 'main[start] side[reports[]] right[]']]) {
              const app = await open(createSite(), { url: browserUrl(path), registrations: [LegacyUrlSyntax] });
              assert.strictEqual(pageOf(app), shows, path);
              await app.au.stop(true);
            }
          });

          it('in an application whose root shows a layout by the empty route path, a URL starts with a route where the layout has that route, or the root has it by its route id', async function () {
            @customElement({ name: 'reports-page', template: 'reports' })
            class Reports { }
            @customElement({ name: 'welcome-page', template: 'welcome' })
            class Welcome { }
            @route({ routes: [{ path: 'reports', component: Reports }] })
            @customElement({ name: 'shell-layout', template: 'shell <au-viewport></au-viewport>' })
            class Shell { }
            @route({ routes: [{ path: '', component: Shell }, { id: 'home', path: 'welcome', component: Welcome }] })
            @customElement({ name: 'site-root', template: '<au-viewport></au-viewport>' })
            class Site { }
            const failure = async (path: string) => firstLine(await rejection(async () => (await start(Site, { url: browserUrl(path) })).started));
            const shellAt = 'site-root/shell-layout';

            assert.strictEqual(
              await failure('reports@side'),
              unknown('reports@side', shellAt, `did you forget to add 'reports@side' to the routes list of the route decorator of 'shell-layout'? ${registerLegacyUrlSyntax}`),
            );
            // The route with the empty route path takes nothing of a path, and is no route that the URL starts with.
            assert.strictEqual(
              await failure('nowhere@main'),
              unknown('nowhere@main', shellAt, `did you forget to add 'nowhere@main' to the routes list of the route decorator of 'shell-layout'?`),
            );

            // A route id of the root counts as well. The root handed the URL on to the layout unread, and the legacy URL
            // syntax looks a route id up from the root: with LegacyUrlSyntax registered, the URL opens that route.
            assert.strictEqual(
              await failure('home@default'),
              unknown('home@default', shellAt, `did you forget to add 'home@default' to the routes list of the route decorator of 'shell-layout'? ${registerLegacyUrlSyntax}`),
            );
            const registered = await start(Site, { url: browserUrl('home@default'), registrations: [LegacyUrlSyntax] });
            await registered.started;
            assert.html.textContent(registered.host, 'welcome');
            await registered.au.stop(true);
          });

          it('the error does not name LegacyUrlSyntax where its hint names a route of an ancestor, which the URL does not lead to', async function () {
            const { started } = await start(createSite(), { url: browserUrl('workspace/tag/x@side') });

            // The root has a route that takes the rest of the URL as it is, with its @ in the value.
            assert.strictEqual(
              firstLine(await rejection(() => started)),
              `AUR3401: Neither the route 'tag/x@side' matched any configured route at '${workspaceAt}' nor a fallback is configured for the viewport 'default' - 'tag/x@side' matches a route in the routes list of 'site-root'; its absolute path is '/tag/x@side'.`,
            );
          });
        });
      });
    });
  }
});
