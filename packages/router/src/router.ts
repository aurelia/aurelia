import { IContainer, ILogger, DI, IDisposable, noop, onResolve, Writable, onResolveAll, Registration, resolve, isObjectOrFunction, optional } from '@aurelia/kernel';
import { CustomElement, CustomElementDefinition, IPlatform } from '@aurelia/runtime-html';

import { IRouteContext, RouteConfigContext, RouteContext, validateEagerInstructions } from './route-context';
import { IRouterEvents, NavigationStartEvent, NavigationEndEvent, NavigationCancelEvent, ManagedState, AuNavId, RoutingTrigger, NavigationErrorEvent } from './router-events';
import { ILocationManager } from './location-manager';
import { RouteConfig, RouteType } from './route';
import { IRouteViewModel } from './component-agent';
import { RouteTree, RouteNode, createAndAppendNodes, isShown } from './route-tree';
import { InstructionKind, IViewportInstruction, NavigationInstruction, RouteContextLike, ViewportInstructionTree, ViewportInstruction } from './instructions';
import { Batch, mergeDistinct, UnwrapPromise } from './util';
import { type ViewportAgent } from './viewport-agent';
import { INavigationOptions, NavigationOptions, type RouterOptions, IRouterOptions, ILegacyUrlSyntax } from './options';
import { Events, debug, error, getMessage, trace } from './events';
import { queueAsyncTask } from '@aurelia/runtime';
import { pathUrlParser } from './url-parser';
// The last import on purpose: diagnostics.ts imports the modules of this cycle, and they are evaluated in the order of these lines.
import { warnOfParentPrefix, warnOfRouteIdPaths, warnOfUnwrittenViewports } from './diagnostics';

/** @internal */
export const emptyQuery = Object.freeze(new URLSearchParams());

export function isManagedState(state: {} | null): state is ManagedState {
  return isObjectOrFunction(state) && Object.prototype.hasOwnProperty.call(state, AuNavId) === true;
}
export function toManagedState(state: {} | null, navId: number): ManagedState {
  return { ...state, [AuNavId]: (state as { [AuNavId]: number | undefined })?.[AuNavId] ?? navId };
}

/**
 * The error of an instruction that cannot be taken as it was written: an object that is no instruction (AUR3400), a
 * path that cannot be resolved where it stands (AUR3408), and an instruction that names no route which can be shown
 * (`RouteTargetError`). The mistake is in what was written, which sets such an error apart from what goes wrong on
 * the way to a route, such as a module that does not load. A link tells the two apart: an error of this class is
 * logged and leaves the link without an href, and never fails the page that has the link (`LinkState._report`).
 *
 * @internal
 */
export class InstructionError extends Error { }

/**
 * The error of an instruction that names no route which can be shown: no route is there for it, more than one route
 * has its route id, or the route path of its route does not take its parameters. A link raises it as well for what
 * its `route` property cannot take (`LoadCustomAttribute._getTarget`).
 *
 * Such an instruction is well formed and leads nowhere, so it is not active either: `Router.isActive` answers
 * `false` for an error of this class, and throws any other error of an instruction.
 *
 * @internal
 */
export class RouteTargetError extends InstructionError {
  /**
   * Set where a path cannot be written (AUR3166) and nothing keeps it from being written but parameters without a
   * value. That is what the page of a link looks like while its data is on its way, so a link does not take it
   * for a mistake by itself (`LinkState._report`).
   */
  public _missingValues: IMissingValues | null = null;
}

/**
 * What the error for a path that only lacks values (AUR3166) tells whoever reports it.
 *
 * @internal
 */
export interface IMissingValues {
  /** What the path is of, as the message of the error names it: a route, or the path of an instruction object. */
  readonly target: string;
  /** The reasons, as the message of the error lists them: for each path that was tried, a parameter without a value. */
  readonly reasons: readonly string[];
  /**
   * Whether the instruction is known to have a `params`: an object, or for a path the key alone. Where it is not, the
   * instruction names a route and holds no values. Either it has no `params`, or its `params` has no value yet, and
   * only whoever has what the instruction was created from can tell the two apart.
   */
  readonly hasParams: boolean;
  /**
   * Development only: the parameters to give a value. They are those of the first route path that was tried which
   * require one and have none, each once. A path is written from the first route path of a route, so these are the values
   * that are missing for it. Where the instruction has a `params`, a parameter that has a key there is left out: its
   * value is only not there yet.
   */
  readonly missing: readonly string[];
  /**
   * Development only: the keys of the `params` that have a value which no parameter takes, where the `params` has
   * no key at all for a parameter without a value. One of them is likely to be that key, misspelled.
   */
  readonly unused: readonly string[];
}

/** @internal */
export class UnknownRouteError extends RouteTargetError { }

/**
 * No viewport takes the component of a route: none has the name that was asked for, or none that would do is free.
 *
 * @internal
 */
export class NoAvailableViewportError extends Error { }

export class Transition {
  /** @internal */
  private _erredWithUnknownRoute: boolean = false;
  public get erredWithUnknownRoute(): boolean { return this._erredWithUnknownRoute; }

  /**
   * Set by the router while the instructions are what `LegacyUrlSyntax` read from a URL. Such a reading is an
   * attempt: when it names a route or a viewport that is not there, the navigation does not fail, and the router
   * goes on with the plain reading of the URL (`Router._readPlainly`).
   *
   * It is switched off while the route of what a `canLoad` hook asks for is looked up: a route that is missing for
   * the hook is not missing from the URL (`ComponentAgent._takeGuardResult`).
   *
   * @internal
   */
  public _onUnresolved: ((err: unknown) => void) | null = null;

  /**
   * Whether this navigation keeps the page that is shown. A navigation keeps the page when it was asked for a string
   * that is only a query or only a fragment: every component that is shown stays, and only the query and the fragment
   * can change. It runs with the instructions of the page (`Router._start`). Those hold all of the page, so the whole
   * route tree is built from them before a component is asked anything (`updateNode`).
   *
   * This is said of the navigation, and not of its instructions: an application gets those with the events of the
   * navigation, and can load them again from another page.
   *
   * @internal
   */
  public _keepsPage: boolean = false;

  /**
   * Whether this navigation shows the page again that was shown before a navigation that failed
   * (`Router._cancelNavigation`). It runs with the instructions of that page: nobody wrote a path for it.
   *
   * As for `_keepsPage`, this is said of the navigation, and not of its instructions: those can be loaded again
   * from another page as well.
   *
   * Development only: it is set and read for the warnings about a path that names no route, which are not written
   * for such a navigation.
   *
   * @internal
   */
  public _restoresPage?: boolean;

  /** @internal */ public _restoreAttempts: number = 0;

  private constructor(
    public readonly id: number,
    public readonly prevInstructions: ViewportInstructionTree,
    public readonly instructions: ViewportInstructionTree,
    public finalInstructions: ViewportInstructionTree,
    public readonly instructionsChanged: boolean,
    public readonly trigger: RoutingTrigger,
    public readonly options: NavigationOptions,
    public readonly managedState: ManagedState | null,
    public readonly previousRouteTree: RouteTree,
    public routeTree: RouteTree,
    public readonly promise: Promise<boolean> | null,
    public readonly resolve: ((success: boolean) => void) | null,
    public readonly reject: ((err: unknown) => void) | null,
    public guardsResult: boolean | ViewportInstructionTree,
    public error: unknown,
  ) { }

  /** @internal */
  public static _create(input: Omit<Transition, '_run' | '_handleError' | '_onUnresolved' | '_keepsPage' | '_restoresPage' | '_restoreAttempts' | 'erredWithUnknownRoute'>): Transition {
    return new Transition(
      input.id,
      input.prevInstructions,
      input.instructions,
      input.finalInstructions,
      input.instructionsChanged,
      input.trigger,
      input.options,
      input.managedState,
      input.previousRouteTree,
      input.routeTree,
      input.promise,
      input.resolve,
      input.reject,
      input.guardsResult,
      void 0,
    );
  }

  /** @internal */
  public _run<T>(cb: () => T, next: (value: UnwrapPromise<T>) => void): void {
    if (this.guardsResult !== true) {
      return;
    }
    try {
      const ret = cb();
      if (ret instanceof Promise) {
        ret.then(next).catch(err => {
          this._handleError(err);
        });
      } else {
        next(ret as UnwrapPromise<T>);
      }
    } catch (err) {
      this._handleError(err);
    }
  }

  /** @internal */
  public _handleError(err: unknown): void {
    // An attempt that the router gave up has handed its promise to the plain reading (`Router._readPlainly`). What
    // fails for it afterwards, such as the import of a component that only it asked for, is no failure of the
    // navigation that goes on.
    if (this.routeTree._isAbandoned) return;
    const isUnknownRoute = err instanceof UnknownRouteError;
    // A route or a viewport that is not there is no failure of an attempt.
    if (this._onUnresolved !== null && (isUnknownRoute || err instanceof NoAvailableViewportError)) {
      this._onUnresolved(err);
      return;
    }
    this._erredWithUnknownRoute = isUnknownRoute;
    this.reject!(this.error = err);
  }

  // Should not be adjust for DEV as it is also used of logging in production build.
  public toString(): string {
    return `T(id:${this.id},trigger:'${this.trigger}',instructions:${this.instructions})`;
  }
}

type RouteConfigContextLookup = WeakMap<RouteConfigContext, IRouteContext>;
type ViewportAgentLookup = Map<ViewportAgent | null, RouteConfigContextLookup>;

export interface IRouter extends Router { }
export const IRouter = /*@__PURE__*/DI.createInterface<IRouter>('IRouter', x => x.singleton(Router));
export class Router {
  /** @internal */ private _$ctx: RouteContext | null = null;
  /** @internal */
  private get _ctx(): RouteContext {
    const ctx = this._$ctx;
    if (ctx !== null) return ctx;
    if (!this._container.has(IRouteContext, true)) throw new Error(getMessage(Events.rtrNoCtx));
    return this._$ctx = this._container.get(IRouteContext);
  }

  /** @internal */
  private _routeTree: RouteTree | null = null;
  public get routeTree(): RouteTree {
    let routeTree = this._routeTree;
    if (routeTree === null) {
      // Lazy instantiation for only the very first (synthetic) tree.
      // Doing it here instead of in the constructor to delay it until we have the context.
      const ctx = this._ctx;
      routeTree = this._routeTree = new RouteTree(
        NavigationOptions.create(this.options, {}),
        emptyQuery,
        null,
        RouteNode.create({
          path: '',
          finalPath: '',
          context: ctx,
          instruction: null,
          component: CustomElement.getDefinition(ctx.routeConfigContext.config.component as RouteType),
          title: ctx.routeConfigContext.config.title,
        }),
      );
    }
    return routeTree;
  }

  /** @internal */
  private _currentTr: Transition | null = null;
  public get currentTr(): Transition {
    return this._currentTr ??= Transition._create({
      id: 0,
      prevInstructions: this._instructions,
      instructions: this._instructions,
      finalInstructions: this._instructions,
      instructionsChanged: true,
      trigger: 'api',
      options: NavigationOptions.create(this.options, {}),
      managedState: null,
      previousRouteTree: this.routeTree._clone(),
      routeTree: this.routeTree,
      resolve: null,
      reject: null,
      promise: null,
      guardsResult: true,
      error: void 0,
    });
  }
  /** @internal */
  private set currentTr(value: Transition) {
    this._currentTr = value;
  }

  /** @internal */ private _navigated: boolean = false;
  /** @internal */ private _navigationId: number = 0;
  /**
   * The number of navigations that were asked for so far: by a call, or by the browser. The navigations that the
   * router adds to one of them itself, to restore a page or to follow a guard, do not count. Each request has its
   * number from here, so a higher number is a later request.
   *
   * @internal
   */
  private _requests: number = 0;
  /**
   * The number of the latest request whose navigation was started, or queued behind the running one. A call can
   * have to wait before it gets that far, and by then a later request can have overtaken it (`load`).
   *
   * @internal
   */
  private _startedRequest: number = 0;

  /** @internal */ private _lastLocationChangeStateId: number = 0;

  /**
   * The instructions of the page that is shown: those that the last navigation ended with, which have the path
   * that was written for them. Before a navigation has ended they are those of the start page.
   *
   * They are set where a navigation ends, and nowhere else: a navigation that is canceled leaves them as they are.
   * They are also what a navigation that fails goes back to (`Transition.prevInstructions`).
   *
   * @internal
   */
  private _instructions: ViewportInstructionTree;

  /** @internal */ private _nextTr: Transition | null = null;
  /**
   * A failed navigation whose viewport agents are still as the failure left them: they are canceled when the next
   * navigation starts (`restorePreviousRouteTreeOnError: false`, or the cancellation itself failed).
   *
   * @internal
   */
  private _uncanceledTr: Transition | null = null;
  /** @internal */ private _locationChangeSubscription: IDisposable | null = null;

  /** @internal */ public readonly _hasTitleBuilder: boolean = false;

  /** @internal */ private readonly _activeContexts: RouteContext[] = [];
  /** @internal */ private _isNavigating: boolean = false;
  public get isNavigating(): boolean {
    return this._isNavigating;
  }

  /** @internal */ private readonly _container: IContainer = resolve(IContainer);
  /** @internal */ private readonly _p: IPlatform = resolve(IPlatform);
  /** @internal */ public readonly _logger: ILogger =  /*@__PURE__*/ resolve(ILogger).root.scopeTo('Router');
  /** @internal */ private readonly _events: IRouterEvents = resolve(IRouterEvents);
  /** @internal */ private readonly _locationMgr: ILocationManager = resolve(ILocationManager);
  public readonly options: Readonly<RouterOptions> = resolve(IRouterOptions);

  public constructor() {
    // The legacy URL syntax is there only where the application registered it.
    (this.options as Writable<RouterOptions>)._legacyUrlSyntax = resolve(optional(ILegacyUrlSyntax)) ?? null;
    this._instructions = ViewportInstructionTree.create('', this.options, null, null, null);
    this._container.registerResolver(Router, Registration.instance(Router, this));
  }

  /**
   * Get the closest RouteContext relative to the provided component, controller or node.
   *
   * @param context - The object from which to resolve the closest RouteContext.
   *
   * @returns when the value is:
   * - `null`: the root
   * - `IRouteContext`: the provided value (no-op)
   * - `HTMLElement`: the context of the routeable component (page) that directly or indirectly contains this element.
   * - `ICustomElementViewModel` (the `this` object when working from inside a view model): the context of this component (if it was loaded as a route), or the routeable component (page) directly or indirectly containing it.
   * - `ICustomElementController`: same as `ICustomElementViewModel`, but using the controller object instead of the view model object (advanced users).
   *
   * @internal
   */
  private _resolveContext(context: RouteContextLike | null): IRouteContext {
    return RouteContext.resolve(this._ctx, context);
  }

  public start(performInitialNavigation: boolean): void | Promise<boolean> {
    (this as Writable<Router>)._hasTitleBuilder = typeof this.options.buildTitle === 'function';

    this._locationMgr.startListening();
    this._locationChangeSubscription = this._events.subscribe('au:router:location-change', e => {
      // At the time of writing, chromium throttles popstate events at a maximum of ~100 per second.
      // While macroTasks run up to 250 times per second, it is extremely unlikely that more than ~100 per second of these will run due to the double queueing.
      // However, this throttle limit could theoretically be hit by e.g. integration tests that don't mock Location/History.
      // If the throttle limit is hit, then add a throttle config.
      void queueAsyncTask(() => {
        // Don't try to restore state that might not have anything to do with the Aurelia app
        const state = isManagedState(e.state) ? e.state : null;

        const routerOptions = this.options;
        const auNavId = state?.[AuNavId] ?? 0;
        // Note on the `this._lastLocationChangeStateId === 0` check:
        // - The _lastLocationChangeStateId is initially 0 and it is only set in this event handler.
        // - Therefore, if it is still 0, it means this is the first location-change event since the router started.
        // - The event is only fired by the LocationManager in response to a popstate or hashchange event (due to the press of back/forward buttons in browser).
        // - So when this event is first raised, since the router started, it can only mean that browser back button is pressed, as so far only forward (states are added to the history stack) navigation has occurred.
        // - But in that case, the auNavId <= this._lastLocationChangeStateId is surely false, as the _lastLocationChangeStateId is still 0.
        // - Hence the fallback to the = check to ensure that the first back navigation works as intended.
        const isBack = auNavId <= this._lastLocationChangeStateId || this._lastLocationChangeStateId === 0;
        this._lastLocationChangeStateId = auNavId;
        const options = NavigationOptions.create(routerOptions, { historyStrategy: 'replace', isBack });
        const instructions = ViewportInstructionTree.create(e.url, routerOptions, options, this._ctx, null);
        // The promise will be stored in the transition. However, unlike `load()`, `start()` does not return this promise in any way.
        // The router merely guarantees that it will be awaited (or canceled) before the next transition, so a race condition is impossible either way.
        // However, it is possible to get floating promises lingering during non-awaited unit tests, which could have unpredictable side-effects.
        // So we do want to solve this at some point.
        // eslint-disable-next-line @typescript-eslint/no-floating-promises
        this._enqueueAddress(instructions, e.trigger, state);
      });
    });

    if (!this._navigated && performInitialNavigation) {
      const options = { historyStrategy: this.options.historyStrategy !== 'none' ? 'replace' : 'none' } as const;
      // Where _createUrlInstructions gives none, the URL is read the way `load` reads a path. It is handed
      // over as the path of an object in a list for that. Such a path is read like a string by itself, with one
      // difference: a string by itself that has nothing but a query, or nothing but a fragment, keeps the page that
      // is shown (`RouteContext.createViewportInstructions`), and a URL is the page that it names. In hash mode
      // `#?page=1` is the start page with that query.
      const instructions = this._createUrlInstructions(this._locationMgr._getRoutePath?.(), options)
        ?? this.createViewportInstructions([{ path: this._locationMgr.getPath() }], options, null);
      // The first navigation is a visit to the current history entry. It carries that entry's state, if the
      // application stored any, under the id that `_enqueue` gives the transition it creates next.
      // The cast is safe: an 'api' transition never takes the synchronous exit of `_enqueue`.
      return this._enqueueAddress(instructions, 'api', this._getStartState(this._navigationId + 1)) as Promise<boolean>;
    }
  }

  public stop(): void {
    this._locationMgr.stopListening();
    this._locationChangeSubscription?.dispose();
  }

  /**
   * The state that the first navigation carries: the state of the current history entry, under the given navigation
   * id, if the router wrote that entry and the application stored data with it. Otherwise `null`.
   *
   * An application starts on such an entry after a reload, in a restored session, or when the browser returns to it
   * from another site. The first navigation is then a visit to that entry, like a Back or Forward: it reports the
   * state in `NavigationStartEvent.managedState`, and it writes the state back when it replaces the entry.
   *
   * The entry gets the first navigation's id instead of keeping the one an earlier page load gave it. Back and
   * Forward are told apart by comparing ids, and only ids from this page load line up with the order of the entries
   * it pushes.
   *
   * An entry that holds only the router's id gives `null`, so an application that stores nothing sees the same
   * `null` as on any `load` call. State that the router didn't write is ignored, just as it is on Back and Forward.
   * A location manager that doesn't extend `BrowserLocationManager` has no `_getState`, and gives `null` too.
   *
   * @internal
   */
  private _getStartState(id: number): ManagedState | null {
    const state = this._locationMgr._getState?.() ?? null;
    return isManagedState(state) && Object.keys(state).length > 1 ? { ...state, [AuNavId]: id } : null;
  }

  /**
   * Create the instructions for the initial address that the browser supplied.
   *
   * Such an address is not an authored instruction and must not pass through the public `load`. `load` removes the
   * deployment base from its input; the location manager has removed it already, so a first route segment that
   * equals the base was removed as well (`/app/app/items` under `<base href="/app/">` opened `items`).
   * Location events never passed through `load`, so Back to such an address already opened the right page.
   *
   * Returns `null` when the previous reading must stay in charge: a location manager that does not supply the
   * application path, an application that replaced the URL parser and with it the format of its addresses, and
   * hash mode, which keeps reading the URL the way `load` reads a string.
   *
   * @internal
   */
  private _createUrlInstructions(path: string | undefined, options: INavigationOptions): ViewportInstructionTree | null {
    const routerOptions = this.options;
    if (path === void 0 || routerOptions.useUrlFragmentHash || routerOptions._urlParser !== pathUrlParser) return null;
    // Extra leading slashes used to disappear on the way through `load` (`/app//items` opened `items`).
    // Drop them here, so that such an address keeps opening.
    // The URL is read like any other string: as a plain application path, at the root.
    return ViewportInstructionTree.create(
      path.replace(/^\/+/, ''),
      routerOptions,
      NavigationOptions.create(routerOptions, { ...options, context: this._ctx }),
      this._ctx,
      null,
    );
  }

  /**
   * Navigates to a URL that the browser supplied: at startup, and when the browser went to another entry of
   * its history. `instructions` are the plain reading of the URL, and are marked as that here.
   *
   * That is the only reading, unless the application registered `LegacyUrlSyntax`. With it the URL is read with
   * the legacy URL syntax first, also where the plain reading would resolve: a URL of an earlier version can be a
   * plain path as well (`/items/7@main` is the item `7@main`), so asking the plain reading first would open the
   * wrong page without an error. The legacy reading is an attempt. When it names a route or a viewport that is not
   * there, the router navigates to the plain reading instead, on the same promise (`_readPlainly`).
   *
   * What an application writes does not come this way: its strings are plain paths, with or without the legacy
   * URL syntax.
   *
   * @internal
   */
  private _enqueueAddress(instructions: ViewportInstructionTree, trigger: RoutingTrigger, state: ManagedState | null): boolean | Promise<boolean> {
    // Whichever reading the navigation runs with says that it came from a URL.
    const read = this.options._legacyUrlSyntax?._read(instructions) ?? instructions;
    read._isAddress = instructions._isAddress = true;
    return this._enqueue(read, trigger, state, null);
  }

  /**
   * Loads the provided path.
   *
   * A string is a path, and never a route id. It is matched against the route paths of the root component, or of
   * the component that is given as `context`, and of the components that those routes load. A name that is not
   * among those routes is not looked up among the parents. A `../` before it starts one level up; without a
   * `context` this router starts at the root, which has no level above it, so the `../` has no effect there, and a
   * development build says so. Where the path names no route and no fallback answers, the returned promise rejects
   * (AUR3401).
   *
   * The URL gets the query and the fragment of the path and of the options. Those of the page that is left are not
   * kept.
   *
   * A path that is only a query (`?page=2`) or only a fragment (`#top`) names no route. It keeps the page that is
   * shown, whichever context it is given with, and replaces the query of that page, or its fragment. The components
   * that are shown stay, and none of their hooks runs. In hash mode the text behind a `#` is the route, so only a
   * query is written like this there.
   *
   * Examples:
   *
   * ```ts
   * // Load the path 'product-detail/37', which starts at the routes of the current component.
   * router.load('product-detail/37', { context: this });
   * // Keep the page that is shown, and replace its query.
   * router.load('?page=2');
   * ```
   */
  public load(path: string, options?: INavigationOptions): Promise<boolean>;
  /**
   * Loads the provided paths as siblings.
   *
   * Examples:
   *
   * ```ts
   * router.load(['category/50/product/20', 'widget/30']);
   * ```
   */
  public load(paths: readonly string[], options?: INavigationOptions): Promise<boolean>;
  /**
   * Loads the provided component type. Must be a custom element.
   *
   * The route of the component is looked up as it is for a ViewportInstruction. Where no known route has the
   * component, the routes that are loaded on demand are loaded to find it, so the navigation can start later than
   * the call. Should a later call start its navigation in the meantime, this one starts none, and its promise resolves
   * to `false`: it ends as a navigation does that a newer one replaced before it started.
   *
   * Examples:
   *
   * ```ts
   * router.load(ProductList);
   * router.load(CustomElement.define({ name: 'greeter', template: 'Hello!' }));
   * ```
   */
  public load(componentType: RouteType, options?: INavigationOptions): Promise<boolean>;
  /**
   * Loads the provided component types. Must be custom elements.
   *
   * Examples:
   *
   * ```ts
   * router.load([MemberList, OrganizationList]);
   * ```
   */
  public load(componentTypes: readonly RouteType[], options?: INavigationOptions): Promise<boolean>;
  /**
   * Loads the provided component instance.
   *
   * Examples:
   *
   * ```ts
   * // Given an already defined custom element named Greeter
   * const greeter = new Greeter();
   * Controller.$el(container, greeter, host);
   * router.load(greeter);
   * ```
   */
  public load(componentInstance: IRouteViewModel, options?: INavigationOptions): Promise<boolean>;
  /**
   * Loads the route that the provided ViewportInstruction names: by its route id, or by its component in any
   * of the ways as described in the other method overloads. `component` is another name for `route`.
   *
   * The route is looked up among the routes of the context of the call, then among those of each parent, nearest
   * first, and the navigation happens where it is found. For the application-level router that context is the root,
   * unless the `context` option names another one. A route id or a component that names no route is an error: the
   * returned promise rejects, and no navigation starts.
   *
   * A ViewportInstruction can hold a path in the place of `route`. Such a path is read exactly like a path that is
   * passed as a string, and the object gives it a viewport to go to, and with `params` the values for the parameters
   * that it names.
   *
   * Examples:
   *
   * ```ts
   * router.load({ route: 'product-detail', params: { id: '37' } })
   * router.load({ route: ProductDetail, params: { id: '37' } })
   * router.load({ route: 'category', params: { id: '50' }, children: [{ route: 'product', params: { id: '20' } }] })
   * router.load([{ route: 'product-list' }, { route: 'product-detail', params: { id: '37' }, viewport: 'side' }])
   * router.load({ path: 'product-detail/37', viewport: 'side' })
   * router.load({ path: 'product-detail/:id', params: { id: '37' } })
   * ```
   */
  public load(viewportInstruction: IViewportInstruction, options?: INavigationOptions): boolean | Promise<boolean>;
  public load(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options?: INavigationOptions): boolean | Promise<boolean>;
  public load(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options?: INavigationOptions): boolean | Promise<boolean> {
    // The call is a request from here on, also while it waits for its instructions.
    const request = ++this._requests;
    try {
      return onResolve(
        // The call can wait for its instructions: for routes that are still being resolved, and for a component
        // that has to be loaded before its route is known.
        this.createViewportInstructions(instructionOrInstructions, options ?? null, null, false, true, true),
        instructions => {
          // A call that names no context starts at the root, where a parent prefix of its path has no effect: a
          // development build says so. Instructions that the call was given as such do not count. They were created
          // elsewhere, with a context of their own.
          if (__DEV__ && options?.context === void 0 && instructions !== instructionOrInstructions) {
            warnOfParentPrefix(this, instructions, false, typeof instructionOrInstructions === 'string');
          }

          // While this call waited, a later request has started its navigation. This one starts none, and ends as a
          // navigation does that a newer one replaced before it started: its promise resolves to false.
          // An earlier request is no reason for that, whenever it started: this call is the later one of the two.
          if (request < this._startedRequest) return false;

          if (__DEV__) trace(this._logger, Events.rtrLoading, instructions);

          return this._enqueue(instructions, 'api', null, null, request);
        }
      );
    } catch (err) {
      // Whatever is wrong with the instructions reaches the caller where a failed navigation does: in the promise.
      return Promise.reject(err);
    }
  }

  /**
   * Whether what the instructions lead to is shown now.
   *
   * A path is compared with the pages level by level. It starts at the routes of `context`, or where its prefix
   * says (`../`, `/`), and at each level it names a route of the component that is shown there: the page below has
   * to be that route, with the same values for its parameters. Whichever route path of a route opened its page, it is
   * the same route. The path is active when a page is shown for all of its text, whatever that page shows in viewports
   * of its own, and its query and its fragment are not compared. A path that names no route is not active, also
   * while a `fallback` shows a page for it, and neither is a path that redirects.
   *
   * A path without text (`''`, `./`, `/`, `../`) leads to the own route of a routing context. It is active while a
   * navigation to it would change nothing: that context shows what such a navigation shows there, on every level
   * below it. That is the route for the empty path, or what the empty path redirects to, or, where there is no
   * such route, what the viewports show by `default`.
   *
   * A path that is only a query (`?page=2`) is active while the page that is shown has that query and no other, in
   * any order, and one that is only a fragment (`#top`) while the page has that fragment.
   *
   * What names a route by its route id or by its component is compared by the path that is written for it. Several
   * instructions are for several viewports, and are compared with the pages of the viewports in their order.
   *
   * The answer is there at once: nothing is loaded for it and nothing is waited for, so a route that cannot be told
   * yet is not active.
   *
   * Examples:
   *
   * ```ts
   * // In the root component, which has the route path 'product-detail/:id' with the route id 'product-detail',
   * // while it shows 'product-detail/37'.
   * router.isActive('product-detail/37', this); // true
   * router.isActive({ route: 'product-detail', params: { id: '37' } }, this); // true
   * router.isActive('product-detail/38', this); // false
   * ```
   *
   * @param instructionOrInstructions - What to ask for, in any form that `load` takes.
   * @param context - Where the instructions start: a routing context, or what `load` takes as its `context` option.
   */
  public isActive(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], context: RouteContextLike): boolean {
    const ctx = this._resolveContext(context);
    let instructions: ViewportInstructionTree;
    if (instructionOrInstructions instanceof ViewportInstructionTree) {
      instructions = instructionOrInstructions;
    } else {
      try {
        // The answer is needed at once, so these instructions are created without waiting and without loading.
        instructions = this.createViewportInstructions(instructionOrInstructions, { context: ctx, historyStrategy: this.options.historyStrategy }, null);
      } catch (err) {
        // What names no route that can be shown is not on screen. `load` says what is wrong with it.
        if (err instanceof RouteTargetError) return false;
        throw err;
      }
      // Nor is a target whose route could not be told at once: no route has that id or that component, or the routes
      // to look among are not all known yet. Left to the comparison below, its id would be taken for a path.
      if (instructions.children.some(isUnresolved)) return false;
    }
    if (__DEV__) trace(this._logger, Events.rtrIsActive, instructions, ctx);

    try {
      // While a navigation runs, this is the route tree that the navigation is building.
      return isShown(this.routeTree, instructions);
    } catch (err) {
      // What cannot be read is not shown: a path can have a value that does not decode, for one. A navigation to
      // the same instructions says what is wrong with them. A development build notes it here as well, for whoever
      // looks for the reason why a link is never active.
      if (__DEV__) debug(this._logger, Events.rtrIsActiveFailed, instructions, err);
      return false;
    }
  }

  private readonly _vpaLookup: ViewportAgentLookup = new Map();
  /**
   * Retrieve the RouteContext, which contains statically configured routes combined with the customElement metadata associated with a type.
   *
   * The customElement metadata is lazily associated with a type via the RouteContext the first time `getOrCreate` is called.
   *
   * @param viewportAgent - The ViewportAgent hosting the component associated with this RouteContext. If the RouteContext for the component+viewport combination already exists, the ViewportAgent will be updated in case it changed.
   * @param componentDefinition - The custom element definition.
   * @param container - The `controller.container` of the component hosting the viewport that the route will be loaded into.
   *
   * @internal
   */
  public _getRouteContext(
    viewportAgent: ViewportAgent | null,
    componentDefinition: CustomElementDefinition,
    componentInstance: IRouteViewModel | null,
    container: IContainer,
    parentRouteConfig: RouteConfig | null,
    parentContext: IRouteContext | null,
    $rdConfig: RouteConfig | null,
  ): IRouteContext | Promise<IRouteContext> {
    const logger =  /*@__PURE__*/ container.get(ILogger).scopeTo('RouteContext');

    return onResolve(
      RouteConfigContext.getOrCreate($rdConfig, componentDefinition, componentInstance, parentRouteConfig, parentContext?.routeConfigContext ?? null, container.root, this.options),
      rdConfigContext => {
        let routeConfigLookup = this._vpaLookup.get(viewportAgent);
        if (routeConfigLookup === void 0) {
          this._vpaLookup.set(viewportAgent, routeConfigLookup = new WeakMap());
        }

        let routeContext = routeConfigLookup.get(rdConfigContext);
        if (routeContext !== void 0) {
          if (__DEV__) trace(logger, Events.rtrResolvingRcExisting, rdConfigContext);
          return routeContext;
        }
        if (__DEV__) trace(logger, Events.rtrResolvingRcNew, rdConfigContext);

        const parent = container.has(IRouteContext, true) ? container.get(IRouteContext) : null;

        routeConfigLookup.set(
          rdConfigContext,
          routeContext = new RouteContext(
            viewportAgent,
            parent,
            container,
            this,
            rdConfigContext,
            this._locationMgr
          ),
        );
        return routeContext;
      }
    );
  }

  /**
   * Development only: the warnings that are written once for as long as the router lives, each as it was written
   * (`warnOnce`). They are about something that an application can have in many places, or ask for again and again:
   * the same link in every row of a list, a path that is generated every time that a template is rendered.
   *
   * Two warnings are remembered by a part of what they say, and not as they were written: the one for viewports
   * that a URL leaves out by its lines, without the URL (`warnOfUnwrittenViewports`), and the one for a parent
   * prefix at the root by its path, without the call (`warnOfParentPrefix`).
   *
   * It also has each path that somebody was told names no route, with its routing context: a URL that the router
   * wrote from such a path is not explained a second time, in the words for a URL (`warnOfOtherReadings`).
   *
   * The set is created when the first entry is written, and gets at most one entry for each line that is written.
   *
   * @internal
   */
  public _said?: Set<string>;

  /**
   * Generate a path from the provided instructions.
   *
   * A string is a path, as it is for `load`, and so is an object that holds one (`{ path }`). Anything else names a
   * route, by its route id or by its component, which is looked up as `load` looks it up. The path is relative to the
   * context in which the instructions are resolved: the given one, or the one that a prefix of the path selects, or
   * the one in which the route is found. A string that is only a query or only a fragment gives the path of the page
   * that is shown, from the root, with that query or fragment.
   *
   * A path from the root has no slash before it, and no origin. In hash mode it has `/#/` before it.
   *
   * Examples:
   *
   * ```ts
   * // The root component has the route path 'product-detail/:id' with the route id 'product-detail'.
   * router.generatePath({ route: 'product-detail', params: { id: '37' } }); // 'product-detail/37'
   * // A value that no parameter takes goes into the query: 'product-detail/37?tab=specs'.
   * router.generatePath({ route: 'product-detail', params: { id: '37', tab: 'specs' } });
   * // While the page that is shown is 'product-detail/37'.
   * router.generatePath('?page=2'); // 'product-detail/37?page=2'
   * ```
   *
   * @param instructionOrInstructions - The navigation instruction(s) to generate the path for.
   * @param context - The context to use for relative navigation. If not provided, the root context is used.
   */
  public generatePath(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], context?: RouteContextLike): string | Promise<string> {
    validateEagerInstructions(instructionOrInstructions);
    return onResolve(
      this.createViewportInstructions(instructionOrInstructions, { context: context ?? this._ctx }, null, true),
      vit => {
        // As for `load`: without a context the path starts at the root, where a parent prefix has no effect. A path
        // is often generated again and again, so this is said once for a path here, and not once for a call.
        if (__DEV__ && context === void 0) warnOfParentPrefix(this, vit, true, typeof instructionOrInstructions === 'string');
        // A path is written as it is given, whether it names a route or not.
        if (__DEV__) warnOfRouteIdPaths(vit);
        return (vit = this._withPage(vit)).toUrl(true, this.options._urlParser, (vit.options.context as IRouteContext).isRoot);
      },
    );
  }

  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null): ViewportInstructionTree;
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null, traverseChildren: boolean, resolveLazyRoutes?: boolean): ViewportInstructionTree | Promise<ViewportInstructionTree>;
  /**
   * Gives the instructions for `instructionOrInstructions`, created in the routing context of the `context` option, or
   * at the root, and navigates nowhere; `RouteContext.createViewportInstructions` says what each argument does.
   * Instructions that are given as a `ViewportInstructionTree` are given back as they are. Pass `isCall` where the
   * instructions are created for a call of `load`: a development build then warns each time of a key of an instruction
   * object that the router does not read, where it warns any other caller once (`warnOfKeysNotRead`).
   *
   * @internal
   */
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null, traverseChildren: boolean | undefined, resolveLazyRoutes: boolean | undefined, isCall: boolean): ViewportInstructionTree | Promise<ViewportInstructionTree>;
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null, traverseChildren?: boolean, resolveLazyRoutes?: boolean, isCall: boolean = false): ViewportInstructionTree | Promise<ViewportInstructionTree> {
    if (instructionOrInstructions instanceof ViewportInstructionTree) return instructionOrInstructions;

    let context: IRouteContext | null = (options?.context ?? null) as IRouteContext | null;
    if (context !== null) {
      const given = context;
      context = this._resolveContext(given);
      // The options are the caller's own, and keep what the caller wrote: the next call with them starts at the
      // same component again.
      if (context !== given) options = { ...options, context };
    }
    return (context ?? this._$ctx)!.createViewportInstructions(instructionOrInstructions, options, parentRoutePath, traverseChildren, resolveLazyRoutes, isCall);
  }

  /**
   * Whether a browser event after an API navigation only repeats that navigation, so that following it would be a
   * second navigation to what is on screen already. Such an event comes from a host that announces the router's own
   * write to the history, from Back to a duplicate of the entry, or from an entry that the browser or the
   * application put on top of the page.
   *
   * The event is compared with the URL that the navigation wrote. The instructions of the navigation will not
   * do for that: an event knows the URL only, and the URL can have less than what was navigated to and is
   * on screen, such as the first of two sibling viewports. Followed as a request, such a URL would remove what
   * it does not carry.
   *
   * There is no written URL to compare with when the navigation did not end: a guard refused it, or it is still
   * running. Then the event is compared with the instructions that the navigation was asked for.
   *
   * The same comparison is made for an event that carries the router state of another history entry than the entry
   * of the navigation (`ViewportInstructionTree._entryState`): the user went Back or Forward to it. That entry can
   * have the same URL and have shown something else, so the URL says nothing about it. The two entries are
   * duplicates only when the navigation was asked for exactly what the URL says.
   *
   * The query and the fragment have to be the same as well. The exception is an entry without router state outside
   * hash mode: the browser (a link to an element of the page) or the application (`history.pushState`) wrote it,
   * and it stays with its owner. A hash-mode event never carries router state (`hashchange` has none), so every
   * changed query or fragment in the hash is followed.
   *
   * Where `LegacyUrlSyntax` read the instructions of the event or of the navigation from a URL, the plain
   * reading of that URL stands for them: it has the text of the URL, which is what an event repeats.
   *
   * @internal
   */
  private _repeatsLastNavigation(lastTr: Transition, instructions: ViewportInstructionTree, state: ManagedState | null): boolean {
    instructions = instructions._plain ?? instructions;
    const written = lastTr.finalInstructions;
    // Until a navigation ends, its final instructions are the instructions that it was asked for.
    const ended = written !== lastTr.instructions;
    const isOtherEntry = state !== null && state[AuNavId] !== written._entryState?.[AuNavId];
    const byAddress = ended && !isOtherEntry;
    const reference = byAddress ? written : lastTr.instructions._plain ?? lastTr.instructions;
    const useHash = this.options.useUrlFragmentHash;
    // A browser percent-encodes some characters of a URL that it is given, such as a space and every character
    // outside ASCII, so an event can spell the path that the router wrote in another way. Two paths that are not
    // the same text are compared as the browser spells them where they stand in a URL: in its path, or in its
    // fragment in hash mode.
    const asReported = (path: string): string => {
      const url = new URL(`http://localhost/${useHash ? '#' : ''}${path}`);
      return useHash ? url.hash : url.pathname;
    };
    const isSamePath = (a: string, b: string): boolean => a === b || asReported(a) === asReported(b);
    return (byAddress ? isSamePath(written._path!, instructions.toPath()) : reference.equals(instructions))
      && (
        (!useHash && state === null)
        || (reference.fragment === instructions.fragment && reference.queryParams.toString() === instructions.queryParams.toString())
      );
  }

  /**
   * Enqueue an instruction tree to be processed as soon as possible.
   *
   * Will wait for any existing in-flight transition to finish, otherwise starts immediately.
   *
   * @param instructions - The instruction tree that determines the transition
   * @param trigger - `'popstate'` or `'hashchange'` if initiated by a browser event, or `'api'` for manually initiated transitions via the `load` api.
   * @param state - The state to restore, if any.
   * @param failedTr - If this is a redirect / fallback from a failed transition, the previous transition is passed forward to ensure the original promise resolves with the latest result.
   * @param request - The number of the request, where it was made before this moment (`load`). A request without one is made now.
   * @param restoresPage - Whether the instructions are those of the page before `failedTr`, which is shown again (`Transition._restoresPage`).
   *
   * @internal
   */
  private _enqueue(
    instructions: ViewportInstructionTree,
    trigger: RoutingTrigger,
    state: ManagedState | null,
    failedTr: Transition | null,
    request?: number,
    restoresPage: boolean = false,
  ): boolean | Promise<boolean> {
    const lastTr = this.currentTr;
    const logger = this._logger;

    if (trigger !== 'api' && lastTr.trigger === 'api' && this._repeatsLastNavigation(lastTr, instructions, state)) {
      if (__DEV__) debug(logger, Events.rtrIgnoringIdenticalNav, trigger);
      // An ignored event that carries router state shows that the browser is now on another entry of the same routes.
      // The state of that entry is remembered, for when a later navigation fails and these instructions are restored.
      if (state !== null) lastTr.finalInstructions._entryState = state;
      return true;
    }

    if (failedTr === null) this._startedRequest = request ?? ++this._requests;

    let resolve: Exclude<Transition['resolve'], null> = (void 0)!; // Need this initializer because TS doesn't know the promise executor will run synchronously
    let reject: Exclude<Transition['reject'], null> = (void 0)!;
    let promise: Exclude<Transition['promise'], null>;

    const restorePrevRT = this.options.restorePreviousRouteTreeOnError;
    if (failedTr === null || failedTr.erredWithUnknownRoute || (failedTr.error != null && restorePrevRT)) {
      promise = new Promise(function ($resolve, $reject) { resolve = $resolve; reject = $reject; });
    } else {
      // Ensure that `await router.load` only resolves when the transition truly finished, so chain forward on top of
      // any previously failed transition that caused a recovering backwards navigation.
      if (__DEV__) debug(logger, Events.rtrReusingPromise, failedTr);
      promise = failedTr.promise!;
      resolve = failedTr.resolve!;
      reject = failedTr.reject!;
    }

    // This is an intentional overwrite: if a new transition is scheduled while the currently scheduled transition hasn't even started yet,
    // then the currently scheduled transition is effectively canceled/ignored.
    // This is consistent with the runtime's controller behavior, where if you rapidly call async activate -> deactivate -> activate (for example), then the deactivate is canceled.
    // Whoever asked for the transition that is replaced gets an answer: it did not happen.
    this._nextTr?.resolve!(false);
    const nextTr = this._nextTr = Transition._create({
      id: ++this._navigationId,
      trigger,
      managedState: state,
      // Where it starts from (`prevInstructions`, `previousRouteTree`, `routeTree`) is set when it starts (`_run`).
      // Until then these three are placeholders. `instructionsChanged` is not part of that: it compares with the
      // navigation that is current when this one is asked for, as it always did, and nothing in the router reads it.
      prevInstructions: this._instructions,
      finalInstructions: instructions,
      instructionsChanged: !lastTr.finalInstructions.equals(instructions),
      instructions,
      options: instructions.options,
      promise,
      resolve,
      reject,
      previousRouteTree: this.routeTree,
      routeTree: this.routeTree,
      guardsResult: true,
      error: void 0,
    });
    if (__DEV__) nextTr._restoresPage = restoresPage;
    // A redirect during a restore inherits its attempt count. Starting over could repeat the restore indefinitely.
    if (failedTr !== null) nextTr._restoreAttempts = failedTr._restoreAttempts + (restoresPage ? 1 : 0);

    // What the legacy URL syntax read from a URL is an attempt, with the plain reading of the URL behind it.
    const plain = instructions._plain;
    if (plain !== void 0) nextTr._onUnresolved = err => { this._readPlainly(nextTr, plain, err); };

    if (__DEV__) debug(logger, Events.rtrSchedulingTr, nextTr);

    if (!this._isNavigating) {
      // Catch any errors that might be thrown by `run` and reject the original promise which is awaited down below
      try {
        this._start(nextTr);
      } catch (err) {
        nextTr._handleError(err);
      }
    }

    // Only a guard redirect continues on the promise of another transition: the one that the guard cancelled
    // (`failedTr`). That promise already has the handlers below, and a failure must be handled once: handling it per
    // transition cancels the navigation twice, which issues its redirect or its restoration twice. Nothing awaits the
    // result of the redirect itself either, so that result must not reject.
    if (promise === failedTr?.promise) return promise.catch(() => false);

    return nextTr.promise!.then(ret => {
      if (__DEV__) debug(logger, Events.rtrTrSucceeded, nextTr);
      return ret;
    }).catch(err => {
      // The transition that failed is `nextTr`, or the last guard redirect that continued on its promise.
      const tr = this.currentTr.promise === promise ? this.currentTr : nextTr;
      // The router is busy until the failure is handled: a navigation that a subscriber of the error event asks for
      // waits, like one that was asked for while the failed navigation ran, and starts afterwards. It is still busy
      // here, unless the navigation failed after it had ended (a subscriber of the end event threw, say).
      // If another navigation has started since then, that one is left alone: the error is published, and nothing is
      // canceled or restored on top of it.
      const superseded = this.currentTr !== tr;
      if (!superseded) this._isNavigating = true;
      try {
        error(logger, Events.rtrTrFailed, tr, err);
        if (tr.erredWithUnknownRoute) {
          this._cancelNavigation(tr);
        } else {
          this._events.publish(new NavigationErrorEvent(tr.id, tr.instructions, err));
          if (restorePrevRT && !superseded) {
            this._cancelNavigation(tr);
          } else {
            this._endFailedNavigation(tr);
          }
        }
      } catch (handlingErr) {
        // A sink, a subscriber or cancellation itself can throw. Don't leave later navigations waiting.
        this._endFailedNavigation(tr);
        throw handlingErr;
      }
      throw err;
    });
  }

  /**
   * Goes on with the plain reading of a URL, after what the legacy URL syntax read from that URL (the
   * instructions of `tr`) named a route or a viewport that is not there.
   *
   * The plain reading takes the place of those instructions the way the instructions of a guard take the place of a
   * request: the navigation is cancelled without restoring the previous page, and the plain reading continues on
   * its promise, with every fallback that the application configured.
   *
   * A miss surfaces while the route tree is built, in the middle of a step of the navigation, and leaves that step
   * unfinished, as an error does. Like an error it is acted on only after the step has returned: what is left of
   * the step, such as a sibling viewport that is yet to be filled, must not meet a navigation that was cancelled
   * under it. And it is acted on once: several parts of a reading can miss, and by then an error or a guard may have
   * ended the navigation.
   *
   * A part of the reading can still be on its way at that moment, such as a route whose component is being
   * imported. The navigation does not wait for it. Its route tree is marked (`RouteTree._isAbandoned`), so that
   * the part is dropped when it arrives, and so that nothing which fails for the reading from then on fails the
   * navigation: the plain reading has the promise now, and asks for what it needs itself.
   *
   * @internal
   */
  private _readPlainly(tr: Transition, plain: ViewportInstructionTree, err: unknown): void {
    void queueAsyncTask(() => {
      if (this.currentTr !== tr || tr.error !== void 0 || tr.guardsResult === plain) return;
      if (__DEV__) debug(this._logger, Events.rtrReadingAddressPlainly, tr, err);
      tr.guardsResult = plain;
      try {
        this._cancelNavigation(tr);
      } catch (cancelErr) {
        tr._handleError(cancelErr);
      }
      // Marked after the cancellation, so that a failure of the cancellation itself is still reported. What is on
      // its way for the reading arrives in a later task.
      tr.routeTree._isAbandoned = true;
    });
  }

  /**
   * What `instructions` stand for at this moment, for a navigation or for a path that is written from them.
   *
   * That is `instructions` as they are, unless they are those of a string that is only a query or only a fragment
   * (`ViewportInstructionTree._keepsPage`). Those stand for the page that is shown now: the instructions that the
   * last navigation ended with, down to the last viewport, with the path that was written for them. Its query is
   * replaced, and its fragment with it, or its fragment alone. Nothing of the page is looked up again. Before a
   * navigation has ended, the page is the start page.
   *
   * That no hook runs for such a navigation is not decided here. Every route of the page is the route that is
   * shown, with the same parameters, and for that the transition plan is `none` (`RouteConfig._getTransitionPlan`).
   * A `transitionPlan` option of the call takes its place.
   *
   * The options are those of `instructions`, which are those of the caller, and never those of the navigation that
   * showed the page. They are a new object, because the page starts at the root, whichever component asks.
   *
   * What comes of it are instructions like those of any other page. They do not say that they keep the page that is
   * shown: loaded again later, they lead to the page that they hold.
   *
   * @internal
   */
  public _withPage(instructions: ViewportInstructionTree): ViewportInstructionTree {
    const keeps = instructions._keepsPage;
    if (keeps === void 0) return instructions;

    const page = this._instructions;
    // A fragment keeps the query of the page. What the caller adds to it, with the `queryParams` option, stands
    // behind it, as it stands behind the query of any string.
    const query = new URLSearchParams(keeps.replacesQuery ? void 0 : page.queryParams);
    for (const [key, value] of instructions.queryParams) query.append(key, value);

    const kept = new ViewportInstructionTree(
      NavigationOptions.create(this.options, { ...instructions.options, context: this._ctx }),
      true,
      page.children,
      query,
      instructions.fragment,
    );
    kept._path = page._path;
    return kept;
  }

  /**
   * Starts to run `tr`, the navigation that is next.
   *
   * Instructions that keep the page that is shown (`_withPage`) get that page here, and not where they were created:
   * a link hands the same instructions to every click, and a call that had to wait behind another navigation keeps
   * the page which that navigation has shown. The navigation runs with what comes of it, which its events carry.
   *
   * @internal
   */
  private _start(tr: Transition): void {
    const asked = tr.instructions;
    const instructions = this._withPage(asked);
    if (instructions !== asked) {
      const page = this._instructions;
      const options = instructions.options;
      // A navigation that leaves the URL as it is adds no entry to the history, or every click on a link to
      // `#` would add one. Where it would have pushed an entry, it replaces the one that is there. The URL is
      // taken to be the one of the page: the query and the fragment that the last navigation ended with. A caller
      // that chose the history strategy gets that strategy.
      const repeatsAddress = instructions.queryParams.toString() === page.queryParams.toString()
        && (instructions.fragment ?? '') === (page.fragment ?? '');
      const $tr = tr as Writable<Transition>;
      $tr._keepsPage = true;
      // The instructions are those of the page: only its query and its fragment can be other ones.
      $tr.instructionsChanged = false;
      $tr.instructions = $tr.finalInstructions = instructions;
      // That rule is one of this navigation. So it is in the options of the navigation, and not in those of the
      // instructions, which stay what the caller gave.
      $tr.options = asked._keepsPage!.hasHistoryStrategy || !repeatsAddress
        ? options
        : NavigationOptions.create(this.options, {
          ...options,
          historyStrategy: written => {
            const strategy = options._getHistoryStrategy(written);
            return strategy === 'push' ? 'replace' : strategy;
          },
        });
    }
    this._run(tr);
  }

  /** @internal */
  private _run(tr: Transition): void {
    this.currentTr = tr;
    this._nextTr = null;
    // A navigation starts from the page that is shown when it starts. If it waited for another navigation, that is not
    // the page from when it was asked for: the other one has ended, was refused or failed since.
    const routeTree = this.routeTree;
    (tr as Writable<Transition>).prevInstructions = this._instructions;
    (tr as Writable<Transition>).previousRouteTree = routeTree;
    (tr as Writable<Transition>).routeTree = this._routeTree = routeTree._clone();

    /**
     * Future optimization scope:
     * Can we devise a plan to ignore a transition?
     * The idea is to deterministically identify that the given transition is already active.
     * In that case, we only choose to execute the transition if the transitionPlan is set to replace. (this check is currently done in the viewport agent).
     *
     * Solution idea:
     * The root RouteNode needs to be consistently updated, even when children nodes are lazily added.
     * When done, the instruction can be compared starting with the root node.
     */

    this._isNavigating = true;
    for (const ctx of this._activeContexts) {
      ctx.routeConfigContext._handleNavigationStart();
    }
    let navigationContext = this._resolveContext(tr.options.context);
    const logger = /*@__PURE__*/ this._logger.scopeTo('run()');

    if (__DEV__) trace(logger, Events.rtrRunBegin, tr);

    this._events.publish(new NavigationStartEvent(tr.id, tr.instructions, tr.trigger, tr.managedState));

    // If user triggered a new transition in response to the NavigationStartEvent
    // (in which case `this.nextTransition` will NOT be null), we short-circuit here and go straight to processing the next one.
    if (this._nextTr !== null) {
      if (__DEV__) debug(logger, Events.rtrRunCancelled, tr);
      tr.resolve!(false);
      // What goes wrong from here on is the failure of the navigation that takes over, not of this one.
      // (The cast: the compiler takes the field for still null, as it was set above.)
      const nextTr = this._nextTr as Transition;
      try {
        return this._start(nextTr);
      } catch (err) {
        return nextTr._handleError(err);
      }
    }

    tr._run(() => {
      const vit = tr.finalInstructions;
      if (__DEV__) trace(logger, Events.rtrRunVitCompile, vit);

      /**
       * Updating route tree:
       * Returns a stateful `RouteTree` based on the provided context and transition.
       *
       * This process will always start from the root context and build a new complete tree, up until (and including)
       * the context that was passed-in.
       *
       * If there are any additional child navigations to be resolved lazily, those will be added to the leaf
       * `RouteNode`s `residue` property which is then resolved by the router after the leaf node is loaded.
       *
       * This means that a `RouteTree` can (and often will) be built incrementally during the loading process.
       */
      // The root of the routing tree is always the CompositionRoot of the Aurelia app.
      // From a routing perspective it's simply a "marker": it does not need to be loaded,
      // nor put in a viewport, have its hooks invoked, or any of that. The router does not touch it,
      // other than by reading (deps, optional route config, owned viewports) from it.
      const rootCtx = this._ctx;
      const rt = tr.routeTree;

      (rt as Writable<RouteTree>).options = vit.options;
      (rt as Writable<RouteTree>).queryParams = (rootCtx.node._tree as Writable<RouteTree>).queryParams = vit.queryParams;
      (rt as Writable<RouteTree>).fragment = (rootCtx.node._tree as Writable<RouteTree>).fragment = vit.fragment;

      const log = /*@__PURE__*/ navigationContext.container.get(ILogger).scopeTo('RouteTree');
      if (vit.isAbsolute) {
        navigationContext = rootCtx;
      }
      if (navigationContext === rootCtx) {
        rt.root._setTree(rt);
        rootCtx.node = rt.root;
      }

      const suffix = navigationContext.routeConfigContext.allResolved instanceof Promise ? ' - awaiting promise' : '';
      log.trace(`updateRouteTree(rootCtx:%s,rt:%s,vit:%s)${suffix}`, rootCtx, rt, vit);
      // Wait till the promises to resolve the child routes are resolved.
      // Note that a route configuration can be a promise.
      return onResolve(
        this._cancelUncanceled(),
        () => onResolve(navigationContext.routeConfigContext.allResolved, () => updateNode(log, vit, navigationContext, rootCtx.node, tr._keepsPage)),
      );
    }, () => {
      const prev = tr.previousRouteTree.root.children;
      const next = tr.routeTree.root.children;
      const all = mergeDistinct(prev, next);

      Batch._start(b => {
        if (__DEV__) trace(logger, Events.rtrRunCanUnload, prev.length);
        for (const node of prev) {
          node.context.vpa._canUnload(tr, b);
        }
      })._continueWith(b => {
        if (tr.guardsResult !== true) {
          b._push(); // prevent the next step in the batch from running
          this._cancelNavigation(tr);
        }
      })._continueWith(b => {
        if (__DEV__) trace(logger, Events.rtrRunCanLoad, next.length);
        for (const node of next) {
          node.context.vpa._canLoad(tr, b);
        }
      })._continueWith(b => {
        if (tr.guardsResult !== true) {
          b._push();
          this._cancelNavigation(tr);
        }
      })._continueWith(b => {
        if (__DEV__) trace(logger, Events.rtrRunUnloading, prev.length);
        for (const node of prev) {
          node.context.vpa._unloading(tr, b);
        }
      })._continueWith(b => {
        if (__DEV__) trace(logger, Events.rtrRunLoading, next.length);
        for (const node of next) {
          node.context.vpa._loading(tr, b);
        }
      })._continueWith(b => {
        if (__DEV__) trace(logger, Events.rtrRunSwapping, all.length);
        for (const node of all) {
          node.context.vpa._swap(tr, b);
        }
      })._continueWith(b => {
        // it is possible that some of the child routes are cancelling the navigation
        if (tr.guardsResult !== true) {
          b._push();
          this._cancelNavigation(tr);
        }
      })._continueWith(b => {
        if (__DEV__) trace(logger, Events.rtrRunLoaded, next.length);
        for (const node of next) {
          node.context.vpa._loaded(tr, b);
        }
      })._continueWith(() => {
        if (__DEV__) trace(logger, Events.rtrRunFinalizing);
        // order doesn't matter for this operation
        all.forEach(function (node) {
          node.context.vpa._endTransition();
        });
        this._navigated = true;

        this._instructions = tr.finalInstructions = tr.routeTree._finalizeInstructions();
        this._isNavigating = false;

        const historyStrategy = tr.options._getHistoryStrategy(tr.finalInstructions);
        // A navigation with the history strategy 'none' writes no URL, so there is none to report on. And one that
        // keeps the page gives it another query or fragment: what is missing was said when the page was opened.
        if (__DEV__ && historyStrategy !== 'none' && !tr._keepsPage) warnOfUnwrittenViewports(this, tr);

        // apply history state
        const newUrl = tr.finalInstructions.toUrl(true, this.options._urlParser, true);
        // An entry that the browser visits, or that a failed navigation restores, gets its own state back. Any other
        // navigation stores a copy of the caller's `state` option under its own id: an id copied from another entry
        // (`{ ...history.state }`) would break the detection of Back and Forward.
        const state = tr.managedState === null
          ? { ...tr.options.state, [AuNavId]: tr.id }
          : toManagedState(tr.managedState, tr.id);
        // What is written is remembered with the instructions (`_entryState`), for when a later navigation fails and
        // these instructions are restored.
        switch (historyStrategy) {
          case 'none':
            // do nothing
            break;
          case 'push': {
            // A pushed entry is a new entry, also when it carries the state of another one (a restore, or the guard
            // redirect of a Back or Forward). It takes the id of its own navigation: two entries with one id break the
            // detection of Back and Forward.
            const pushed = { ...state, [AuNavId]: tr.id };
            this._locationMgr.pushState(pushed, this.updateTitle(tr), newUrl);
            tr.finalInstructions._entryState = pushed;
            break;
          }
          case 'replace':
            this._locationMgr.replaceState(state, this.updateTitle(tr), newUrl);
            tr.finalInstructions._entryState = state;
            break;
        }

        this._events.publish(new NavigationEndEvent(tr.id, tr.instructions, tr.finalInstructions));

        tr.resolve!(true);

        this._runNextTransition();
      })._start();
    });
  }

  public updateTitle(tr: Transition = this.currentTr): string {
    const title = this._getTitle(tr);
    if (title.length > 0) {
      this._p.document.title = title;
    }
    return this._p.document.title;
  }

  /** @internal */
  public _getTitle(tr: Transition = this.currentTr) {
    let title: string;
    if (this._hasTitleBuilder) {
      title = this.options.buildTitle!(tr) ?? '';
    } else {
      switch (typeof tr.options.title) {
        case 'function':
          title = tr.options.title.call(void 0, tr.routeTree.root) ?? '';
          break;
        case 'string':
          title = tr.options.title;
          break;
        default:
          title = tr.routeTree.root.getTitle(tr.options.titleSeparator) ?? '';
          break;
      }
    }
    return title;
  }

  /** @internal */
  public _subscribeNavigationStart(ctx: RouteContext) {
    this._activeContexts.push(ctx);
  }

  /** @internal */
  public _unsubscribeNavigationStart(ctx: RouteContext) {
    const idx = this._activeContexts.indexOf(ctx);
    if (idx > -1) {
      this._activeContexts.splice(idx, 1);
    }
  }

  /** @internal */
  private _cancelNavigation(tr: Transition): void {
    const logger = /*@__PURE__*/ this._logger.scopeTo('cancelNavigation()');
    if (__DEV__) trace(logger, Events.rtrCancelNavigationStart, tr);

    const prev = tr.previousRouteTree.root.children;
    const next = tr.routeTree.root.children;
    const all = mergeDistinct(prev, next);
    let pending: void | Promise<void> = void 0;
    Batch._start(b => {
      // order doesn't matter for this operation
      all.forEach(function (node) {
        pending = onResolveAll(pending, node.context.vpa._cancelUpdate(b));
      });
    })._continueWith(_b => {

      this._routeTree = tr.previousRouteTree;

      // Restore context.node for every node in the previous route tree.
      // RouteNode._clone() and createConfiguredNode both update context.node at the
      // start of each navigation; those updates must be reverted when navigation is
      // cancelled so that IRouteContext.node stays consistent with the active tree.
      restoreRouteTreeContextNodes(tr.previousRouteTree.root);

      const guardsResult = tr.guardsResult;
      // On guard refusal or redirect, clear the busy flag before the cancel event.
      // Clearing it again could mark a subscriber's new navigation idle.
      // After a failure, stay busy through the event so subscriber loads wait for any restore.
      if (guardsResult !== true) this._isNavigating = false;
      try {
        this._events.publish(new NavigationCancelEvent(tr.id, tr.instructions, `guardsResult is ${guardsResult}`));
      } finally {
        if (guardsResult === true) this._isNavigating = false;
      }

      if (guardsResult === false) {
        tr.resolve!(false);

        // In case a new navigation was requested in the meantime, immediately start processing it
        this._runNextTransition();
      } else {
        const queued = guardsResult === true ? this._nextTr : null;
        if (queued !== null) this._nextTr = null;

        let instructions: ViewportInstructionTree;
        let state = tr.managedState;
        // The first restore takes precedence. A retry shouldn't displace a navigation that's still waiting.
        const restoresPage = this._navigated
          && tr._restoreAttempts < 2
          && (tr._restoreAttempts === 0 || queued === null)
          && (tr.erredWithUnknownRoute || (tr.error != null && this.options.restorePreviousRouteTreeOnError));
        if (restoresPage) {
          instructions = tr.prevInstructions;
          // The request failed and the previous page is restored. The entry that the restore writes gets the state that
          // was written for that page, and nothing of the failed request, such as the data of an entry that could not
          // be visited. Only the id is that of the entry which the browser is on, since the restore may replace it.
          // An entry that the router did not write has none and gets the id of the failed navigation.
          // A location manager of another kind than `BrowserLocationManager` cannot be asked for the state of the entry
          // that the browser is on, so the state that came with the browser event stands in.
          const entry = instructions._entryState;
          const locationMgr = this._locationMgr;
          const current = locationMgr._getState === void 0 ? tr.managedState : locationMgr._getState() ?? null;
          state = entry === void 0 ? null : { ...entry, [AuNavId]: isManagedState(current) ? current[AuNavId] : tr.id };
        } else if (guardsResult === true) return this._requeue(queued);
        else instructions = guardsResult;

        // An 'api' transition always returns a promise. The caller gets the original navigation error.
        // No caller awaits the restore, and the router has already reported its failure.
        const completion = this._enqueue(instructions, 'api', state, tr, void 0, restoresPage) as Promise<boolean>;
        void completion.then(() => {
          if (__DEV__) trace(this._logger, Events.rtrCancelNavigationCompleted, tr);
        }, noop);
        this._requeue(queued);
      }
    })._start();

    // A component that fails to deactivate leaves the batch unfinished. Nothing is restored then. The error is logged
    // and the router is no longer busy. The `load()` of a failed navigation has rejected by now. That of a navigation
    // which a guard refused or redirected still waits for the batch, and resolves to false here. (A component that
    // throws right away does not get here: its error reaches the caller.)
    // The cast: the first step of a batch runs at once, so `pending` is assigned by now, which the compiler cannot see.
    (pending as void | Promise<void>)?.catch((cancelErr: unknown) => {
      try {
        error(logger, Events.rtrTrFailed, tr, cancelErr);
      } finally {
        if (tr.guardsResult !== true) tr.resolve!(false);
        this._endFailedNavigation(tr);
      }
    });
  }

  /**
   * Ends the handling of a navigation without a restore: of a failed one when the previous route tree is not to be
   * restored (`restorePreviousRouteTreeOnError: false`), and of any one whose handling or cancellation failed.
   *
   * @internal
   */
  private _endFailedNavigation(failedTr: Transition): void {
    // Another navigation may have started since: then there is nothing left to end.
    if (this.currentTr !== failedTr) return;
    this._isNavigating = false;
    // A navigation that failed after it had ended (a subscriber of the end event threw, say) is on screen: nothing
    // goes back, and nothing is left in the viewport agents. Its instructions are final only once it has ended.
    if (failedTr.finalInstructions === failedTr.instructions) {
      // The route tree is again the one of the page that is shown, and so is what the route contexts point to: the
      // next navigation starts from them.
      this._routeTree = failedTr.previousRouteTree;
      restoreRouteTreeContextNodes(failedTr.previousRouteTree.root);
      // The viewport agents stay as the failure left them until the next navigation starts. If an earlier failure
      // still waits for that, this navigation failed before it got to the agents, and the earlier one stays.
      this._uncanceledTr ??= failedTr;
    }
    const queued = this._nextTr;
    this._nextTr = null;
    this._requeue(queued);
  }

  /**
   * Cancels what a failed navigation left in the viewport agents, if that was not done when it failed.
   *
   * @internal
   */
  private _cancelUncanceled(): void | Promise<void> {
    const failedTr = this._uncanceledTr;
    if (failedTr === null) return;
    this._uncanceledTr = null;
    let pending: void | Promise<void> = void 0;
    for (const node of mergeDistinct(failedTr.previousRouteTree.root.children, failedTr.routeTree.root.children)) {
      // Nothing restores the previous route tree here, so a component that the failed navigation had left in place
      // (a parent page, say) stays. The page that it was leaving, and whose unloading hook has run, goes, as before.
      pending = onResolveAll(pending, node.context.vpa._cancelUpdate(null, true));
    }
    return pending;
  }

  /**
   * Puts back the navigation that waited while another one failed, and starts it when the router is free: after the
   * restore, if there is one.
   *
   * @internal
   */
  private _requeue(queued: Transition | null): void {
    if (queued === null) return;
    // Something that was asked for later stays, for example by a hook of the page that is restored.
    if (this._nextTr !== null) {
      queued.resolve!(false);
      return;
    }
    // The restore was asked for after it and starts before it. The ids follow the order in which navigations start:
    // the detection of Back and Forward relies on that.
    if (queued.id !== this._navigationId) (queued as Writable<Transition>).id = ++this._navigationId;
    this._nextTr = queued;
    if (this._isNavigating) return;
    try {
      this._start(queued);
    } catch (err) {
      queued._handleError(err);
    }
  }

  /** @internal */
  private _runNextTransition(): void {
    if (this._nextTr === null) return;
    if (__DEV__) trace(this._logger, Events.rtrNextTr, this._nextTr);
    void queueAsyncTask(
      () => {
        // nextTransition is allowed to change up until the point when it's actually time to process it,
        // so we need to check it for null again when the scheduled task runs.
        const nextTr = this._nextTr;
        if (nextTr === null) return;
        try {
          this._start(nextTr);
        } catch (err) {
          nextTr._handleError(err);
        }
      },
    );
  }
}

function restoreRouteTreeContextNodes(node: RouteNode): void {
  node.context.node = node;
  for (const child of node.children) {
    restoreRouteTreeContextNodes(child);
  }
}

/**
 * Whether `instruction`, or an instruction below it, names a route by its route id or by its component and has no
 * route: where it was created, the route could not be told from what was known (`RouteContext._locateRoute`).
 *
 * What is below a route whose component a navigation strategy picks does not count. Its routes are those of the
 * component that the strategy picks while a navigation matches the route, so nothing could look it up
 * (`RouteConfigContext._generateChildrenInstructions`): that it has no route says nothing about it.
 *
 * @internal
 */
export function isUnresolved(instruction: ViewportInstruction): boolean {
  if (instruction._kind === InstructionKind.route && instruction.recognizedRoute === null) return true;
  const handler = instruction.recognizedRoute?.route.endpoint.route.handler;
  return !(handler instanceof RouteConfig && handler._isNavigationStrategy) && instruction.children.some(isUnresolved);
}

/**
 * Builds the route tree of a navigation: gives the node of `ctx`, the context of the navigation, the children that
 * the instructions `vit` name. `node` is where the search for that node stands, starting at the root.
 *
 * `keepsPage` says that the navigation keeps the page that is shown (`Transition._keepsPage`).
 */
function updateNode(
  log: ILogger,
  vit: ViewportInstructionTree,
  ctx: IRouteContext,
  node: RouteNode,
  keepsPage: boolean,
): Promise<void> | void {
  log.trace(`updateNode(ctx:%s,node:%s)`, ctx, node);

  (node as Writable<RouteNode>).queryParams = vit.queryParams;
  (node as Writable<RouteNode>).fragment = vit.fragment;

  if (!node.context.routeConfigContext.isRoot) {
    // These nodes already exist and the navigation does not name them: they keep what they show, whatever plan it
    // asks for. Its own plan would re-run their hooks ('invoke-lifecycles') or recreate a parent whose children are
    // already scheduled in it ('replace': AUR3352). No plan (null) is not enough either: a component that an earlier
    // 'none' left showing other parameters would get its configured plan and be reloaded or replaced.
    node.context.vpa._scheduleUpdate('none', node);
  }
  if (node.context === ctx) {
    // Do an in-place update (remove children and re-add them by compiling the instructions into nodes)
    node._clearChildren();
    // - first append the nodes as children, compiling the viewport instructions.
    // - if afterward, any viewports are still available
    //   - look at the default value of those viewports
    //   - create instructions, and
    //   - add the compiled nodes from those to children of the node.
    const appended = onResolve(
      onResolveAll(...vit.children.map(vi => createAndAppendNodes(log, node, vi))),
      () => onResolveAll(...ctx.getAvailableViewportAgents().reduce((acc, vpa) => {
        const vp = vpa.viewport;
        const component = vp.default;
        if (component === null) return acc;
        acc.push(createAndAppendNodes(log, node, ViewportInstruction._create({ component, viewport: vp.name, }, InstructionKind.viewportDefault)));
        return acc;
      }, [] as (void | Promise<void>)[]))
    );
    // The instructions of a navigation that keeps the page (`Router._withPage`) have all of that page, so the whole
    // route tree is built from them here, before a component is asked anything. Otherwise the nodes below a
    // component that stays only follow when that component has agreed to load, and what a viewport further down
    // shows is asked before that whether it can unload, as something that may be about to go.
    return keepsPage
      ? onResolve(appended, () => onResolveAll(...node.children.map(child => child.context.vpa._scheduleBelow())))
      : appended;
  }

  // Drill down until we're at the node whose context matches the provided navigation context
  return onResolveAll(...node.children.map(child => {
    return updateNode(log, vit, ctx, child, keepsPage);
  }));
}
