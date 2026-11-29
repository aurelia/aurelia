import {
  DI,
  type Constructable,
  type IContainer,
  ILogger,
  IModule,
  IModuleLoader,
  InstanceProvider,
  noop,
  onResolve,
  onResolveAll,
  Registration,
  emptyObject,
  emptyArray,
  MaybePromise,
  isArray,
  isPromise,
} from '@aurelia/kernel';
import { type Endpoint, RecognizedRoute, RESIDUE, RouteRecognizer } from '@aurelia/route-recognizer';
import {
  Controller,
  CustomElement,
  CustomElementDefinition,
  IAppRoot,
  IController,
  ICustomElementController,
  IPlatform,
  isCustomElementController,
  isCustomElementViewModel,
  PartialCustomElementDefinition,
  registerHostNode,
  type ISSRScope,
  isSSRScope,
} from '@aurelia/runtime-html';

import { ComponentAgent, IRouteViewModel } from './component-agent';
import {
  IExtendedViewportInstruction,
  ITypedNavigationInstruction_Component,
  ITypedNavigationInstruction_string,
  IViewportInstruction,
  NavigationInstruction,
  NavigationInstructionType,
  NavigationStrategy,
  Params,
  ViewportInstruction,
  ViewportInstructionTree,
} from './instructions';
import {
  NavigationOptions,
  IChildRouteConfig,
  Routeable,
  INavigationOptions,
  IRouterOptions,
} from './options';
import { IViewport } from './resources/viewport';
import { noRoutes, resolveCustomElementDefinition, resolveRouteConfiguration, RouteConfig, RouteType } from './route';
import type { RouteNode } from './route-tree';
import {
  emptyQuery,
  IRouter,
  NoAvailableViewportError,
} from './router';
import { IRouterEvents } from './router-events';
import { ensureArrayOfStrings, ensureString, mergeQueryParams } from './util';
import { isPartialChildRouteConfig, isPartialCustomElementDefinition, isPartialViewportInstruction } from './validation';
import { ViewportAgent, type ViewportRequest } from './viewport-agent';
import { Events, debug, error, getMessage, logAndThrow, trace, warn } from './events';
import { ILocationManager } from './location-manager';
import { ContextRouter, IContextRouter } from './context-router';

export interface IRouteContext extends RouteContext { }
export const IRouteContext = /*@__PURE__*/DI.createInterface<IRouteContext>('IRouteContext');

export type RouteParameterValue = string | readonly string[];

export type RouteParameterMergeStrategy = 'child-first' | 'parent-first' | 'append' | 'by-route';

interface RouteParametersBaseOptions {
  /**
   * Include query-string values from each active route segment. Defaults to the router option `treatQueryAsParameters`.
   */
  includeQueryParams?: boolean;
}

export type RouteParametersOptions<TStrategy extends RouteParameterMergeStrategy = 'child-first'> =
  TStrategy extends 'child-first'
  ? RouteParametersBaseOptions & { mergeStrategy?: 'child-first' }
  : RouteParametersBaseOptions & { mergeStrategy: TStrategy };

export type PathGenerationResult = { vi: ViewportInstruction; query: Record<string, string | string[]> };

type EagerInstruction = {
  component: string | RouteConfig | PartialCustomElementDefinition | IRouteViewModel | IChildRouteConfig | RouteType;
  params: Params;
  children?: EagerInstruction[];
};

// One path of a route with the parameters filled in: the endpoint of the path, the parameters that it took, encoded
// as they stand in the path, and the others, which go to the query.
type EagerResolutionResult = {
  path: string;
  endpoint: Endpoint<RouteTableEntry>;
  consumed: Params;
  query: Params;
};

type RouteParameterAccumulator = Record<string, RouteParameterValue | undefined>;

export type RouteParametersResult<TStrategy extends RouteParameterMergeStrategy, TParams extends Record<string, unknown>> =
  TStrategy extends 'append'
  ? Readonly<Record<string, readonly RouteParameterValue[]>>
  : TStrategy extends 'by-route'
  ? Readonly<Record<string, Readonly<Record<string, RouteParameterValue>>>>
  : Readonly<TParams>;

const allowedEagerComponentTypes = Object.freeze(['string', 'object', 'function']);
function isEagerInstruction(val: NavigationInstruction | EagerInstruction): val is EagerInstruction {
  if (val == null) return false;
  const params = (val as EagerInstruction).params;
  const component = (val as EagerInstruction).component;
  return typeof params === 'object'
    && params !== null
    && component != null
    && allowedEagerComponentTypes.includes(typeof component)
    && !(component instanceof Promise) // a promise component is inherently meant to be lazy-loaded
    && !(component instanceof NavigationStrategy)
    ;
}

export function createEagerInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[]) {
  // The loop below replaces every entry with its normalized form. Do that in an array of our own: the caller's
  // array may be frozen, or be reused afterwards (for example to `load` the instructions a link was generated for).
  instructionOrInstructions = isArray(instructionOrInstructions) ? instructionOrInstructions.slice() : [instructionOrInstructions];

  const numInstr = (instructionOrInstructions as NavigationInstruction[]).length;
  for (let i = 0; i < numInstr; ++i) {
    const instr = core((instructionOrInstructions as NavigationInstruction[])[i]);
    if (instr == null) throw new Error(getMessage(Events.instrIncompatiblePathGenerationInstr, instructionOrInstructions));
    (instructionOrInstructions as NavigationInstruction[])[i] = instr;
  }
  return instructionOrInstructions as EagerInstruction[];

  function core(val: NavigationInstruction): EagerInstruction | null {
    let component: EagerInstruction['component'];
    if (typeof val === 'string' || typeof val === 'function') {
      component = val;
      val = null!;
    } else {
      component = (val as EagerInstruction).component;
    }
    if (
      component == null
      || !allowedEagerComponentTypes.includes(typeof component)
      || component instanceof Promise
      || component instanceof NavigationStrategy
    ) return null;
    return { ...(val as object), component, params: (val as EagerInstruction)?.params ?? emptyObject };
  }
}

/**
 * Holds the information of a component in the context of a specific container.
 *
 * The `RouteContext` is cached using a 3-part composite key consisting of the CustomElementDefinition, the RouteConfig and the RenderContext.
 *
 * This means there can be more than one `RouteContext` per component type if either:
 * - The `RouteConfig` for a type is overridden manually via `Route.configure`
 * - Different components (with different `RenderContext`s) reference the same component via a child route config
 */
export class RouteContext {
  /** @internal */ private readonly _childViewportAgents: ViewportAgent[] = [];
  public readonly root: IRouteContext;
  public get isRoot(): boolean {
    return this.parent === null;
  }

  /**
   * Whether nothing can be shown below this context: it is not the root, the child routes of its component are
   * configured and there are none, none is still being resolved, and the component renders no viewport.
   * A component with a `getRouteConfig` hook never counts: before the hook has answered, "no routes" cannot be told
   * apart from "not asked yet".
   *
   * @internal
   */
  public get _isLeaf(): boolean {
    const rcc = this.routeConfigContext;
    return this.parent !== null
      && rcc._childRoutesConfigured
      && rcc.childRoutes.length === 0
      && rcc.allResolved === null
      && this._childViewportAgents.length === 0;
  }

  /** @internal */ private _prevNode: RouteNode | null = null;
  /** @internal */ private _node: RouteNode | null = null;
  public get node(): RouteNode {
    const node = this._node;
    if (node === null) throw new Error(getMessage(Events.rcNoNode, this));
    return node;
  }
  /** @internal */
  public set node(value: RouteNode) {
    const prev = this._prevNode = this._node;
    if (prev !== value) {
      this._node = value;
      if (__DEV__) trace(this._logger, Events.rcNodeChanged, this._prevNode, value);
    }
  }

  /** @internal */
  private readonly _vpa: ViewportAgent | null;
  /**
   * The viewport hosting the component associated with this RouteContext.
   * The root RouteContext has no ViewportAgent and will throw when attempting to access this property.
   */
  public get vpa(): ViewportAgent {
    const vpa = this._vpa;
    if (vpa === null) throw new Error(getMessage(Events.rcNoVpa, this));
    return vpa;
  }
  public readonly container: IContainer;

  /** @internal */
  private readonly _platform: IPlatform;

  /** @internal */ private readonly _logger: ILogger;
  /** @internal */ private readonly _hostControllerProvider: InstanceProvider<ICustomElementController>;

  public get options(): Readonly<IRouterOptions> {
    return this._router.options;
  }

  public constructor(
    viewportAgent: ViewportAgent | null,
    public readonly parent: IRouteContext | null,
    parentContainer: IContainer,
    private readonly _router: IRouter,
    public readonly routeConfigContext: IRouteConfigContext,
    private readonly _locationMgr: ILocationManager
  ) {
    this._vpa = viewportAgent;
    if (parent === null) {
      this.root = this;
    } else {
      this.root = parent.root;
    }
    this._logger = parentContainer.get(ILogger).scopeTo(`RouteContext<${this.routeConfigContext._friendlyPath}>`);
    if (__DEV__) trace(this._logger, Events.rcCreated);

    this._router._subscribeNavigationStart(this);

    const container = this.container = parentContainer.createChild();
    this._platform = container.get(IPlatform);

    container.registerResolver(
      IController,
      this._hostControllerProvider = new InstanceProvider(),
      true,
    );

    const ctxProvider = new InstanceProvider<IRouteContext>('IRouteContext', this);
    container.registerResolver(IRouteContext, ctxProvider);
    container.registerResolver(RouteContext, ctxProvider);

    const contextRouterProvider = new InstanceProvider<IContextRouter>('IContextRouter', new ContextRouter(_router, this));
    container.registerResolver(IContextRouter, contextRouterProvider);
    container.registerResolver(ContextRouter, contextRouterProvider);
    if (this.isRoot) {
      // do an extra registration for lazy resolution to the app root
      container.root.registerResolver(IContextRouter, contextRouterProvider);
      container.root.registerResolver(ContextRouter, contextRouterProvider);
    }

    if (_router.options.useNavigationModel) {
      // Note that routing-contexts have the same lifetime as the app itself; therefore, an attempt to dispose the subscription is kind of useless.
      // Also considering that in a realistic app the number of configured routes are limited in number, this subscription and keeping the routes' active property in sync should not create much issue.
      // If need be we can optimize it later.
      container
        .get(IRouterEvents)
        .subscribe('au:router:navigation-end', () => {
          (routeConfigContext.navigationModel! as NavigationModel)._setIsActive(_router, this);
        });
    }
  }

  public getRouteParameters<
    TParams extends Record<string, unknown> = Params,
  >(): RouteParametersResult<'child-first', TParams>;
  public getRouteParameters<
    TParams extends Record<string, unknown> = Params,
    TStrategy extends RouteParameterMergeStrategy = RouteParameterMergeStrategy,
  >(options: RouteParametersOptions<TStrategy>): RouteParametersResult<TStrategy, TParams>;
  public getRouteParameters<
    TParams extends Record<string, unknown> = Params,
    TStrategy extends RouteParameterMergeStrategy = RouteParameterMergeStrategy,
  >(options?: RouteParametersOptions<TStrategy>): RouteParametersResult<TStrategy, TParams> {
    const includeQueryParams = options?.includeQueryParams ?? this._router.options.treatQueryAsParameters;
    const mergeStrategy = (options?.mergeStrategy ?? 'child-first') as RouteParameterMergeStrategy;
    const freezeValue = (value: RouteParameterValue): RouteParameterValue => {
      if (isArray(value)) {
        return Object.freeze(value.slice()) as readonly string[];
      }
      return value;
    };

    const forEachNodeValue = (
      node: RouteNode,
      visit: (key: string, value: RouteParameterValue) => void,
    ): void => {
      if (includeQueryParams) {
        const seenKeys = new Set<string>();
        for (const key of node.queryParams.keys()) {
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          const values = node.queryParams.getAll(key);
          if (values.length === 0) continue;
          visit(key, values.length === 1 ? values[0]! : values);
        }
      }

      for (const [key, value] of Object.entries(node.params)) {
        if (value === undefined) continue;
        visit(key, value);
      }
    };

    const collectFlat = (preferNearest: boolean): Readonly<Record<string, unknown>> => {
      const aggregated: RouteParameterAccumulator = Object.create(null);
      let mutated = false;

      for (let current: RouteContext | null = this; current !== null; current = current.parent as RouteContext | null) {
        const node = current._node;
        if (node === null) continue;

        forEachNodeValue(node, (key, value) => {
          if (preferNearest && Object.prototype.hasOwnProperty.call(aggregated, key)) return;
          aggregated[key] = freezeValue(value);
          mutated = true;
        });
      }

      return mutated
        ? Object.freeze(aggregated) as Readonly<Record<string, unknown>>
        : emptyObject as Readonly<Record<string, unknown>>;
    };

    const collectAppend = (): Readonly<Record<string, readonly RouteParameterValue[]>> => {
      let accumulator: Record<string, RouteParameterValue[]> | undefined;
      let mutated = false;

      for (let current: RouteContext | null = this; current !== null; current = current.parent as RouteContext | null) {
        const node = current._node;
        if (node === null) continue;

        const target = accumulator ?? (accumulator = Object.create(null) as Record<string, RouteParameterValue[]>);
        forEachNodeValue(node, (key, value) => {
          const bucket = target[key] ?? (target[key] = []);
          bucket.unshift(freezeValue(value));
          mutated = true;
        });
      }

      if (!mutated || accumulator === void 0) {
        return emptyObject as Readonly<Record<string, readonly RouteParameterValue[]>>;
      }

      const result = Object.create(null) as Record<string, readonly RouteParameterValue[]>;
      for (const key of Object.keys(accumulator)) {
        result[key] = Object.freeze(accumulator[key]) as readonly RouteParameterValue[];
      }
      return Object.freeze(result);
    };

    const collectPerRoute = (): Readonly<Record<string, Readonly<Record<string, RouteParameterValue>>>> => {
      const resolveRouteIdentifier = (node: RouteNode): string => {
        const cfg = node.context.routeConfigContext.config;
        return cfg.id ?? node.context.routeConfigContext._friendlyPath;
      };

      let accumulator: Record<string, Record<string, RouteParameterValue>> | undefined;
      let mutated = false;

      for (let current: RouteContext | null = this; current !== null; current = current.parent as RouteContext | null) {
        const node = current._node;
        if (node === null) continue;

        const target = accumulator ?? (accumulator = Object.create(null) as Record<string, Record<string, RouteParameterValue>>);
        const routeId = resolveRouteIdentifier(node);
        forEachNodeValue(node, (key, value) => {
          (target[key] ?? (target[key] = Object.create(null)))[routeId] = freezeValue(value);
          mutated = true;
        });
      }

      if (!mutated || accumulator === void 0) {
        return emptyObject as Readonly<Record<string, Readonly<Record<string, RouteParameterValue>>>>;
      }

      const result = Object.create(null) as Record<string, Readonly<Record<string, RouteParameterValue>>>;
      for (const key of Object.keys(accumulator)) {
        result[key] = Object.freeze(accumulator[key]);
      }
      return Object.freeze(result);
    };

    switch (mergeStrategy) {
      case 'append':
        return collectAppend() as RouteParametersResult<TStrategy, TParams>;
      case 'by-route':
        return collectPerRoute() as RouteParametersResult<TStrategy, TParams>;
      case 'parent-first':
        return collectFlat(false) as RouteParametersResult<TStrategy, TParams>;
      case 'child-first':
      default:
        return collectFlat(true) as RouteParametersResult<TStrategy, TParams>;
    }
  }

  /**
   * Create a new `RouteContext` and register it in the provided container.
   *
   * Uses the `RenderContext` of the registered `IAppRoot` as the root context.
   *
   * @param container - The container from which to resolve the `IAppRoot` and in which to register the `RouteContext`
   */
  public static setRoot(container: IContainer): void | Promise<void> {
    const logger = container.get(ILogger).scopeTo('RouteContext');

    if (!container.has(IAppRoot, true)) {
      logAndThrow(new Error(getMessage(Events.rcNoAppRoot)), logger);
    }

    if (container.has(IRouteContext, true)) {
      logAndThrow(new Error(getMessage(Events.rcHasRootContext)), logger);
    }

    const { controller } = container.get(IAppRoot);
    if (controller === void 0) {
      logAndThrow(new Error(getMessage(Events.rcNoRootCtrl)), logger);
    }

    const router = container.get(IRouter);
    return onResolve(
      router._getRouteContext(
        null,
        controller.definition,
        controller.viewModel,
        controller.container,
        null,
        null,
        null,
      ),
      routeContext => {
        container.register(Registration.instance(IRouteContext, routeContext));
        routeContext.node = router.routeTree.root;
      }
    );
  }

  public static resolve(root: IRouteContext, context: unknown): IRouteContext {
    const rootContainer = root.container;
    const logger = rootContainer.get(ILogger).scopeTo('RouteContext');

    if (context == null) {
      if (__DEV__) trace(logger, Events.rcResolveNullishContext, context);
      return root;
    }

    if (context instanceof RouteContext) {
      if (__DEV__) trace(logger, Events.rcResolveInstance, context);
      return context;
    }

    if (context instanceof rootContainer.get(IPlatform).Node) {
      if (__DEV__) trace(logger, Events.rcResolveNode, context.nodeName);
      try {
        // CustomElement.for can theoretically throw in (as of yet) unknown situations.
        // If that happens, we want to know about the situation and *not* just fall back to the root context, as that might make
        // some already convoluted issues impossible to troubleshoot.
        // That's why we catch, log and re-throw instead of just letting the error bubble up.
        // This also gives us a set point in the future to potentially handle supported scenarios where this could occur.
        const controller = CustomElement.for(context, { searchParents: true });
        return controller.container.get(IRouteContext);
      } catch (err) {
        error(logger, Events.rcResolveNodeFailed, context.nodeName, err);
        throw err;
      }
    }

    if (isCustomElementViewModel(context)) {
      const controller = context.$controller!;
      if (__DEV__) trace(logger, Events.rcResolveCe, controller.definition.name);
      return controller.container.get(IRouteContext);
    }

    if (isCustomElementController(context)) {
      const controller = context;
      if (__DEV__) trace(logger, Events.rcResolveCtrl, controller.definition.name);
      return controller.container.get(IRouteContext);
    }

    logAndThrow(new Error(getMessage(Events.rcResolveInvalidCtxType, Object.prototype.toString.call(context))), logger);
  }

  public dispose(): void {
    this.container.dispose();
    this._router._unsubscribeNavigationStart(this);
  }

  /** @internal */
  public _resolveViewportAgent(req: ViewportRequest): ViewportAgent {
    if (__DEV__) trace(this._logger, Events.rcResolveVpa, req);

    const agent = this._childViewportAgents.find(x => { return x._handles(req); });

    if (agent === void 0) throw new NoAvailableViewportError(getMessage(Events.rcNoAvailableVpa, req, this._printTree()));

    return agent;
  }

  public getAvailableViewportAgents(): readonly ViewportAgent[] {
    return this._childViewportAgents.filter(x => x._isAvailable());
  }

  public getFallbackViewportAgent(name: string): ViewportAgent | null {
    return this._childViewportAgents.find(x => x._isAvailable() && x.viewport.name === name && x.viewport.fallback !== '') ?? null;
  }

  /**
   * Create a component based on the provided viewportInstruction.
   *
   * @param hostController - The `ICustomElementController` whose component (typically `au-viewport`) will host this component.
   * @param routeNode - The routeNode that describes the component + state.
   *
   * @internal
   */
  public _createComponentAgent(hostController: ICustomElementController, routeNode: RouteNode): ComponentAgent | Promise<ComponentAgent> {
    if (__DEV__) trace(this._logger, Events.rcCreateCa, routeNode);

    this._hostControllerProvider.prepare(hostController);

    const container = this.container.createChild({ inheritParentResources: true });

    const elDefn = routeNode.component;
    const { host, ssrScope } = this._resolveHostElement(hostController, elDefn.name);

    registerHostNode(container, host, this._platform);
    const componentInstance = container.invoke<IRouteViewModel>(elDefn.Type);
    // this is the point where we can load the delayed (non-static) child route configuration by calling the getRouteConfig
    const task: Promise<void> | void = this.routeConfigContext._childRoutesConfigured
      ? void 0
      : onResolve(
        resolveRouteConfiguration(componentInstance, false, this.routeConfigContext.config, routeNode, null),
        config => this.routeConfigContext._processConfig(config)
      );
    return onResolve(task, () => {
      const controller = Controller.$el(container, componentInstance, host, { projections: null }, elDefn, null, ssrScope);
      const componentAgent = new ComponentAgent(componentInstance, controller, routeNode, this, this._router.options);

      this._hostControllerProvider.dispose();

      return componentAgent;
    });
  }

  /**
   * Resolve the host element for a routed component.
   * During SSR hydration, adopts an existing server-rendered element.
   * Otherwise, creates a new element.
   * @internal
   */
  private _resolveHostElement(hostController: ICustomElementController, componentName: string): { host: HTMLElement; ssrScope: ISSRScope | null } {
    const parentSsrScope = hostController.ssrScope as ISSRScope | undefined;

    // During hydration, try to adopt existing server-rendered element
    if (parentSsrScope != null) {
      const existingEl = hostController.host.querySelector<HTMLElement>(`:scope > ${componentName}`);
      if (existingEl != null) {
        const childScope = parentSsrScope.children.find((child): child is ISSRScope => isSSRScope(child) && child.name === componentName);
        return { host: existingEl, ssrScope: childScope ?? null };
      }
    }

    // Normal operation or hydration fallback: create new element
    return {
      host: this._platform.document.createElement(componentName),
      ssrScope: null,
    };
  }

  /**
   * Generates a path that is rooted to the application.
   */
  public generateRootedPath(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[]): string | Promise<string> {
    return onResolve(
      this.createViewportInstructions(createEagerInstructions(instructionOrInstructions), null, null, true),
      vit => {
        const options = this._router.options;
        // The instructions of the routes above the instructions, outermost first: for each routing context what its
        // viewport shows, or showed last.
        const parents: ViewportInstruction[] = [];
        let ctx: RouteContext = vit.options.context as RouteContext;
        while (!ctx.isRoot) {
          const instruction = ctx.vpa?._currNode?.instruction;
          if (instruction != null) parents.unshift(instruction);
          ctx = ctx.parent!;
        }
        // The legacy syntax writes the routes above the instructions and the instructions as one expression, as it
        // does for a link: behind a route, several instructions stand in parentheses.
        if (options._legacyUrlSyntax !== null) return options._urlParser.stringify(vit._toPath(parents), vit.queryParams, vit.fragment, true);
        const relativePath = vit.toUrl(true, options._urlParser, false);
        const parentPath = parents.map(x => x.toUrlComponent(false)).filter(x => x.length > 0).join('/');

        // Combine parent path and relative path
        return `${options.useUrlFragmentHash ? '/#/' : ''}${parentPath.length === 0 ? relativePath : `${parentPath}/${relativePath}`}`;
      }
    );
  }

  /**
   * Generates a path that is relative to the this context.
   */
  public generateRelativePath(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[]): string | Promise<string> {
    return onResolve(
      this.createViewportInstructions(createEagerInstructions(instructionOrInstructions), null, null, true),
      // Note that even though this method is for generating relative paths, one can still generate a rooted path using this method.
      // For example, when instructions like `../sibling-route` is used and the parent of the current context is the root context.
      // In such cases, the upward crawl of context will happen, and thus the deciding factor will be if the ViewportInstructionTree
      // is created with the root context or not. Thus, instead of simply using `false`, the `isRoot` property of the vit context is
      // used while generating the URL.
      vit => vit.toUrl(true, this._router.options._urlParser, (vit.options.context as IRouteContext).isRoot)
    );
  }

  /**
   * Normalize public instructions and select the context for one instruction tree.
   *
   * After removing any configured deployment base from a scalar instruction,
   * this boundary interprets only leading route-context prefixes. It must not
   * recognize target routes or introduce a second interpretation of the route
   * grammar; recognition remains in the downstream route pipeline. An
   * instruction array shares one selected context. Caller-owned arrays and
   * viewport-instruction objects are treated as readonly here; construction of
   * internal instruction snapshots remains downstream.
   */
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null): ViewportInstructionTree;
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null, traverseChildren: boolean, resolveLazyRoutes?: boolean): ViewportInstructionTree | Promise<ViewportInstructionTree>;
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null, traverseChildren?: boolean, resolveLazyRoutes?: boolean): ViewportInstructionTree | Promise<ViewportInstructionTree> {
    if (instructionOrInstructions instanceof ViewportInstructionTree) return instructionOrInstructions;

    let context: IRouteContext | null = (options?.context ?? this) as IRouteContext | null;
    // Preserve the router's existing single-context behavior for an instruction
    // array. At most one run of parent prefixes traverses from that shared
    // context; after the tree has been rebased, later parent prefixes are
    // consumed without further traversal. A `/` prefix always selects application
    // root for the shared tree. Independently relative entries would require a
    // separate multi-viewport semantics decision.
    let hasRebasedContext = false;

    // Instructions are public, caller-owned values. Context normalization may
    // need to rewrite a component string, so return replacement values instead
    // of assigning into the supplied array or viewport-instruction object.
    const processedInstructions = !isArray(instructionOrInstructions)
      ? normalizeInstruction.call(this, instructionOrInstructions)
      : instructionOrInstructions.map(instruction => normalizeInstruction.call(this, instruction));

    const routerOptions = this._router.options;
    return ViewportInstructionTree.create(
      processedInstructions,
      routerOptions,
      NavigationOptions.create(routerOptions, { ...options, context }),
      this.root,
      parentRoutePath,
      traverseChildren as true,
      resolveLazyRoutes,
    );

    function normalizeInstruction(this: RouteContext, instr: NavigationInstruction): NavigationInstruction {
      // Scalar strings may contain the configured deployment base. When that
      // base is `/`, removing it also removes the slash that selects the
      // application route context, so retain the semantic marker first.
      const hadRootPrefixBeforeBaseRemoval = typeof instr === 'string' && instr.startsWith('/');
      if (typeof instr === 'string') instr = this._locationMgr.removeBaseHref(instr);

      const isVpInstr = isPartialViewportInstruction(instr);
      let $instruction = isVpInstr ? (instr as IViewportInstruction).component : instr;
      if (typeof $instruction === 'string') {
        // These prefixes select route contexts; they are not a general URI
        // dot-segment algorithm. `/` always selects the application root. A run of
        // parent prefixes, also behind one `./`, selects parent contexts unless this
        // shared tree has already been rebased. A parent prefix is `..` followed by
        // `/`, by the end of the string, or (scalar strings only) by `?` or `#`.
        // Otherwise `./` or no prefix keeps the current context. Route recognition
        // remains in the authoritative route pipeline after this lexical context
        // selection. Path generation and an object with children consume a
        // leading run of `../` only, see below.
        if (hadRootPrefixBeforeBaseRemoval || $instruction.startsWith('/')) {
          context = this.root;
          hasRebasedContext = true;
          if ($instruction.startsWith('/')) {
            $instruction = $instruction.slice(1);
          }
        } else {
          if (context == null) logAndThrow(new Error(getMessage(Events.rcNoContextStringComponent)), this._logger);
          let rest: string = $instruction.startsWith('./') ? $instruction.slice(2) : $instruction;
          // Select the parent context here, before the route tree schedules
          // updates for the current branch, also behind a `./`. Otherwise a
          // final `..` (also what path normalization leaves of the string `../`)
          // reaches the route tree as a component, after the viewport of the
          // current page was scheduled for a no-op update. The tree can only
          // cancel that update: the address moves to the parent while the page
          // stays rendered and its unload hooks are skipped.
          // Consume every leading parent prefix even after traversal reaches
          // root. Leaking an excess `../` into the serialized URL would make
          // native/reloaded navigation disagree with intercepted navigation.
          // A prefix run traverses as a whole, or not at all once this shared
          // tree has been rebased, so decide that before the run rebases it.
          const traverse = !hasRebasedContext;
          // Path generation, the only internal caller that passes `traverseChildren: true`,
          // consumes a leading run of `../` and nothing else: nothing behind a `./` and no
          // final `..`, so that the paths it returns stay as they were. A caller of the
          // public overload that passes `true` gets the same.
          const generating = traverseChildren === true;
          // An object that carries children is read the same way: the route tree resolves
          // the children of a `..` in the parent, while an empty component would look them
          // up below the parent's default child.
          const leadingOnly = generating || isVpInstr && ((instr as IViewportInstruction).children?.length ?? 0) > 0;
          const skip = leadingOnly && rest !== $instruction;
          while (!skip && rest.startsWith('..') && (
            rest[2] === '/'
            || !leadingOnly && (
              rest.length === 2
              // The URL parser splits a query and fragment off a scalar string
              // only. In hash mode a scalar string that contains `#` keeps a bare
              // parent prefix in front of it: there the text after the first `#`
              // is the route.
              || (rest[2] === '?' || rest[2] === '#')
              && typeof instructionOrInstructions === 'string'
              && !(this._router.options.useUrlFragmentHash && rest.includes('#'))
            )
          )) {
            rest = rest.slice(rest[2] === '/' ? 3 : 2);
            if (traverse) {
              context = context.parent ?? context;
            }
            hasRebasedContext = true;
          }
          $instruction = rest;
        }
      }
      if (isVpInstr) {
        const viewportInstruction = instr as IViewportInstruction;
        // Preserve readonly public inputs: return the original object when its
        // component is unchanged; otherwise clone it with the normalized value.
        return $instruction === viewportInstruction.component
          ? viewportInstruction
          : { ...viewportInstruction, component: $instruction };
      }
      return $instruction;
    }
  }

  /** @internal */
  public _registerViewport(viewport: IViewport): ViewportAgent {
    const agent = ViewportAgent.for(viewport, this);
    if (this._childViewportAgents.includes(agent)) {
      if (__DEV__) trace(this._logger, Events.rcRegisterVpSkip, agent);
      return agent;
    }

    if (__DEV__) trace(this._logger, Events.rcRegisterVp, agent);
    this._childViewportAgents.push(agent);
    return agent;
  }

  /** @internal */
  public _unregisterViewport(viewport: IViewport): void {
    const agent = ViewportAgent.for(viewport, this);
    if (!this._childViewportAgents.includes(agent)) {
      if (__DEV__) trace(this._logger, Events.rcUnregisterVpSkip, agent);
      return;
    }
    if (__DEV__) trace(this._logger, Events.rcUnregisterVp, agent);
    this._childViewportAgents.splice(this._childViewportAgents.indexOf(agent), 1);
  }

  // Should not be adjust for DEV as it is also used of logging in production build.
  public toString(): string {
    const vpAgents = this._childViewportAgents;
    const viewports = vpAgents.map(String).join(',');
    return `RC(path:'${this.routeConfigContext._friendlyPath}',viewports:[${viewports}])`;
  }

  /** @internal */
  private _printTree(): string {
    const tree: string[] = [];
    const path = this.routeConfigContext.path;
    for (let i = 0; i < path.length; ++i) {
      tree.push(`${' '.repeat(i)}${path[i]}`);
    }
    return tree.join('\n');
  }
}

// A child route registered from a component factory such as `() => import('./x')` without invoking it.
// Navigation, component-type discovery, or nested path generation can resolve the factory.
export class LazyRoute {
  public readonly id: string;
  public readonly path: string[];
  public readonly title: string | ((node: RouteNode) => string | null) | null;
  public readonly data: Record<string, unknown>;
  public readonly nav: boolean;
  public readonly redirectTo: null = null;
  /** @internal */ public _config: RouteConfig | null = null;
  /** @internal */ private _promise: Promise<RouteConfig> | null = null;

  public constructor(
    config: IChildRouteConfig,
    /** @internal */ private readonly _load: () => RouteConfig | Promise<RouteConfig>,
    /** @internal */ private readonly _onLoad: (config: RouteConfig) => void,
  ) {
    this.path = ensureArrayOfStrings(config.path!);
    this.id = config.id ?? ensureString(this.path);
    this.title = config.title ?? null;
    this.data = config.data ?? {};
    this.nav = config.nav ?? true;
  }

  /** @internal */
  public _resolve(): RouteConfig | Promise<RouteConfig> {
    if (this._config !== null) return this._config;
    if (this._promise !== null) return this._promise;
    const result = this._load();
    if (!isPromise(result)) return this._loaded(result);
    return this._promise = result.then(
      config => { this._promise = null; return this._loaded(config); },
      // forget the failure so that the next navigation retries the import
      err => { this._promise = null; throw err; },
    );
  }

  /** @internal */
  private _loaded(config: RouteConfig): RouteConfig {
    this._config = config;
    this._onLoad(config);
    return config;
  }
}

// A failing chunk must not fail the lookup of a component type from another chunk, so failures are
// collected and only surface when `retry` still finds no route.
function resolveLazyRoutesThen<T>(lazies: LazyRoute[], retry: () => MaybePromise<T>): MaybePromise<T> {
  const errors: unknown[] = [];
  const collect = (err: unknown) => { errors.push(err); };
  return onResolve(
    onResolveAll(...lazies.map(l => {
      try {
        const result = l._resolve();
        return isPromise(result) ? result.then(noop, collect) : void 0;
      } catch (err) {
        collect(err);
        return void 0;
      }
    })),
    () => {
      const result = retry();
      if (result === null && errors.length > 0) throw errors[0];
      return result;
    },
  );
}

// A child route's entry in the route table: a resolved `RouteConfig`, a promise resolving to one
// (`component: import('./x')` or a routeable promise), or a not-yet-loaded lazy route.
export type RouteTableEntry = RouteConfig | Promise<RouteConfig> | LazyRoute;

export interface IRouteConfigContext extends RouteConfigContext { }
export class RouteConfigContext {

  /** @internal */ private readonly _moduleLoader: IModuleLoader;
  /** @internal */ private readonly _logger: ILogger;
  /** @internal */ public readonly _recognizer: RouteRecognizer<RouteTableEntry>;
  /** @internal */ public _childRoutesConfigured: boolean = false;

  public readonly root: IRouteConfigContext;
  public get isRoot(): boolean {
    return this.parent === null;
  }

  /**
   * The path from the root RouteContext up to this one.
   */
  public readonly path: readonly IRouteConfigContext[];
  public get depth(): number {
    return this.path.length - 1;
  }

  /**
   * The stringified path from the root RouteContext up to this one, consisting of the component names they're associated with, separated by slashes.
   *
   * Mainly for debugging/introspection purposes.
   *
   * @internal
   */
  public readonly _friendlyPath: string;

  /** @internal */
  private readonly _navigationModel: NavigationModel | null;
  public get navigationModel(): INavigationModel | null {
    return this._navigationModel;
  }
  /**
   * The configured child routes of this context's `RouteConfig`.
   *
   * Entries are `RouteConfig`s, `Promise<RouteConfig>`s while promise-based modules are being resolved,
   * or `LazyRoute`s whose factories have not yet been resolved by navigation or route discovery.
   */
  public readonly childRoutes: RouteTableEntry[] = [];

  /** @internal */
  private _allResolved: Promise<void> | null = null;
  public get allResolved(): Promise<void> | null {
    return this._allResolved;
  }

  /** @internal */
  private _parentPaths: string[] | null = null;
  private get parentPaths(): string[] | null {
    if (!this._options.useEagerLoading) return null;
    if (this._parentPaths !== null) return this._parentPaths;

    // collect the parent paths first to prepend it to the child paths
    // traverse bottom-up and and at every level do a cartesian product and reassign the parentPaths array
    let parentPaths: string[] = [''];
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let current: IRouteConfigContext | null = this;
    while (current.parent !== null) {
      parentPaths = current.config.path.flatMap(p => parentPaths.map(pp => pp.length === 0 ? p : `${p}/${pp}`));
      current = current.parent;
    }
    return this._parentPaths = parentPaths.filter(p => p.length > 0);
  }

  private constructor(
    public readonly parent: IRouteConfigContext | null,
    public readonly component: CustomElementDefinition,
    public readonly config: RouteConfig,
    /** @internal */ public readonly _rootContainer: IContainer,
    /** @internal */ private readonly _options: Readonly<IRouterOptions>,
  ) {
    if (parent === null) {
      this.root = this;
      this.path = [this];
      this._friendlyPath = component.name;
      this._recognizer = new RouteRecognizer();
    } else {
      this.root = parent.root;
      this.path = [...parent.path, this];
      this._friendlyPath = `${parent._friendlyPath}/${component.name}`;
      this._recognizer = _options.useEagerLoading ? parent._recognizer : new RouteRecognizer();
    }
    this._logger = _rootContainer.get(ILogger).scopeTo(`RouteConfigContext<${this._friendlyPath}>`);
    if (__DEV__) trace(this._logger, Events.rcCreated);

    this._moduleLoader = _rootContainer.get(IModuleLoader);

    if (this._options.useNavigationModel) {
      this._navigationModel = new NavigationModel(this.parentPaths);
    } else {
      this._navigationModel = null;
    }
    this._processConfig(config);
  }

  /** @internal */
  public _handleNavigationStart() {
    this.config._handleNavigationStart();
    for (const childRoute of this.childRoutes) {
      if (childRoute instanceof Promise || childRoute instanceof LazyRoute) continue;
      childRoute._handleNavigationStart();
    }
  }

  /** @internal */
  public _processConfig(config: RouteConfig): void {
    const allPromises: Promise<void>[] = [];
    const childrenRoutes = config.routes ?? noRoutes;
    const len = childrenRoutes.length;
    if (len === 0) {
      const getRouteConfig = ((config.component as RouteType).prototype as IRouteViewModel)?.getRouteConfig;
      this._childRoutesConfigured = getRouteConfig == null ? true : typeof getRouteConfig !== 'function';
      return;
    }

    if (__DEV__ && !this._options.useEagerLoading) {
      // issues: #2259, #2273
      const parameterized = config.path.find(p => {
        const parts = p.split('/');
        const len = parts.length;
        if (len === 0) return false;
        const lastPart = parts[len - 1];
        return lastPart.startsWith(':') || lastPart.startsWith('*');
      });
      const $static = config.path.find(p => !p.includes(':') && !p.includes('*'));
      if (parameterized != null && $static != null) {
        warn(this._logger, Events.rcParamterizedPathHasChildren, config.path);
      }
    }

    const navModel = this._navigationModel;
    const hasNavModel = navModel !== null;
    let i = 0;
    for (; i < len; i++) {
      const childRoute = childrenRoutes[i];
      if (childRoute instanceof Promise) {
        allPromises.push(this._addRoute(childRoute));
        continue;
      }
      if (!this._options.useEagerLoading
        && isPartialChildRouteConfig(childRoute)
        && childRoute.redirectTo == null
        && childRoute.path != null
        && ensureArrayOfStrings(childRoute.path).length > 0
        && typeof childRoute.component === 'function'
        && !CustomElement.isType(childRoute.component as Constructable)) {
        // Register parent-provided metadata without invoking the component factory. Navigation or route
        // discovery resolves it later when the component or its child configuration is needed.
        const idx = this.childRoutes.length;
        let navRoute: NavigationRoute | null = null;
        const lazy = new LazyRoute(
          childRoute,
          () => resolveRouteConfiguration(childRoute, true, config, null, this),
          rdConfig => {
            this.childRoutes[idx] = rdConfig;
            // the component's own `@route` (title, nav, data) is only known once its module is loaded
            if (navRoute !== null) navModel!._updateLazyRoute(navRoute, rdConfig);
          },
        );
        for (const path of lazy.path) {
          this._$addRoute(path, childRoute.caseSensitive ?? false, lazy);
        }
        this.childRoutes.push(lazy);
        if (hasNavModel) {
          navRoute = navModel._addLazyRoute(lazy);
        }
        continue;
      }
      const rdResolution = resolveRouteConfiguration(childRoute, true, config, null, this);
      if (rdResolution instanceof Promise) {
        if (!isPartialChildRouteConfig(childRoute) || childRoute.path == null) throw new Error(getMessage(Events.rcNoPathLazyImport));
        for (const path of ensureArrayOfStrings(childRoute.path)) {
          this._$addRoute(path, childRoute.caseSensitive ?? false, rdResolution);
        }
        const idx = this.childRoutes.length;
        const p = rdResolution.then((rdConfig) => {
          return this.childRoutes[idx] = rdConfig;
        });
        this.childRoutes.push(p);
        if (hasNavModel) {
          navModel._addRoute(p);
        }
        allPromises.push(p.then(noop));
        continue;
      }
      for (const path of rdResolution.path ?? emptyArray) {
        this._$addRoute(path, rdResolution.caseSensitive, rdResolution);
      }
      this.childRoutes.push(rdResolution);
      if (hasNavModel) {
        navModel._addRoute(rdResolution);
      }
    }
    this._childRoutesConfigured = true;

    if (allPromises.length > 0) {
      this._allResolved = Promise.all(allPromises)
        .then(() => this._options.useEagerLoading ? this._eagerLoadChildRouteConfigContext() : void 0)
        .then(() => {
          this._allResolved = null;
        });
    } else if (this._options.useEagerLoading) {
      this._allResolved = onResolve(this._eagerLoadChildRouteConfigContext(), () => { this._allResolved = null; });
    }
  }

  /** @internal */
  private _addRoute(routeable: Promise<IModule>): Promise<void>;
  private _addRoute(routeable: Exclude<Routeable, Promise<IModule>>): void | Promise<void>;
  private _addRoute(routeable: Routeable): void | Promise<void> {
    if (__DEV__) trace(this._logger, Events.rcAddRoute, routeable);
    return onResolve(
      resolveRouteConfiguration(routeable, true, this.config, null, this),
      rdConfig => {
        for (const path of rdConfig.path ?? emptyArray) {
          this._$addRoute(path, rdConfig.caseSensitive, rdConfig);
        }
        this._navigationModel?._addRoute(rdConfig);
        this.childRoutes.push(rdConfig);
      });
  }

  /** @internal */
  private _$addRoute(path: string, caseSensitive: boolean, handler: RouteTableEntry): void {
    if (__DEV__ && path === '') {
      warn(this._logger, Events.rcUnexpectedEmptyPathForEagerLoading, isPromise(handler) ? 'Promise' : handler);
    }
    const parentPaths = this.parentPaths;
    const len = parentPaths?.length ?? 0;
    if (parentPaths === null || len === 0) {
      this._recognizer.add({ path, caseSensitive, handler }, true);
      return;
    }

    for (let i = 0; i < len; i++) {
      const parentPath = parentPaths[i]!;
      this._recognizer.add({ path, caseSensitive, handler }, true, parentPath);
    }
  }

  /** @internal */
  private async _eagerLoadChildRouteConfigContext(): Promise<void> {
    const childRoutes = this.childRoutes as RouteConfig[];
    const len = childRoutes.length;
    if (len === 0) return;

    const childRouteConfigPromises: (void | Promise<void>)[] = [];
    for (let i = 0; i < len; i++) {
      const childRoute = childRoutes[i];
      if (childRoute.redirectTo != null) continue;
      const parentComponent = childRoute.component;
      const defn = CustomElement.isType(parentComponent) ? CustomElement.getDefinition(parentComponent) : resolveCustomElementDefinition(parentComponent, this)[1] as CustomElementDefinition;

      // avoid self-recursion
      if (defn === this.component) continue;

      childRouteConfigPromises.push(onResolve(
        RouteConfigContext.getOrCreate(childRoute, defn, null, this.config, this, this._rootContainer, this._options),
        noop
      ));
    }
    await Promise.all(childRouteConfigPromises);
  }

  /** @internal */
  public _resolveLazy(promise: Promise<IModule>): Promise<CustomElementDefinition> | CustomElementDefinition {
    return this._moduleLoader.load(promise, m => {
      // when we have import('./some-path').then(x => x.somethingSpecific)
      const raw = m.raw;
      if (typeof raw === 'function') {
        const def = CustomElement.isType(raw) ? CustomElement.getDefinition(raw) : null;
        if (def != null) return def;
      }

      let defaultExport: CustomElementDefinition | undefined = void 0;
      let firstNonDefaultExport: CustomElementDefinition | undefined = void 0;
      for (const item of m.items) {
        const def = (CustomElement.isType(item.value)
          // static resource API may require to change this item.definition
          // into CustomElement.getDefinition(item.value) or CustomElement.getOrCreateDefinition(item.value)
          ? item.definition
          : null
        ) as CustomElementDefinition;
        if (def != null) {
          if (item.key === 'default') {
            defaultExport = def;
          } else if (firstNonDefaultExport === void 0) {
            firstNonDefaultExport = def;
          }
        }
      }

      if (defaultExport === void 0 && firstNonDefaultExport === void 0) {
        if (!isPartialCustomElementDefinition(raw)) throw new Error(getMessage(Events.rcInvalidLazyImport, promise));

        // use-case: import('./conventional-html-only-component.html')
        const definition = CustomElementDefinition.create(raw);
        CustomElement.define(definition);
        return definition;
      }

      return firstNonDefaultExport ?? defaultExport!;
    });
  }

  /** @internal */
  public _generateViewportInstruction(instruction: { component: RouteConfig; params: Params }, parentRoutePath: string | null): PathGenerationResult;
  public _generateViewportInstruction(instruction: { component: string; params: Params }, parentRoutePath: string | null): PathGenerationResult | null;
  public _generateViewportInstruction(instruction: NavigationInstruction | EagerInstruction | IExtendedViewportInstruction, parentRoutePath: string | null): MaybePromise<PathGenerationResult | null>;
  public _generateViewportInstruction(instruction: NavigationInstruction | EagerInstruction | IExtendedViewportInstruction, parentRoutePath: string | null, traverseChildren: true): MaybePromise<PathGenerationResult | null>;
  public _generateViewportInstruction(instruction: NavigationInstruction | EagerInstruction | IExtendedViewportInstruction, parentRoutePath: string | null, traverseChildren: boolean | undefined, resolveLazyRoutes: boolean): MaybePromise<PathGenerationResult | null>;
  public _generateViewportInstruction(instruction: NavigationInstruction | EagerInstruction | IExtendedViewportInstruction, parentRoutePath: string | null, traverseChildren?: boolean, resolveLazyRoutes: boolean = false): MaybePromise<PathGenerationResult | null> {
    if (!isEagerInstruction(instruction)) return null;
    if (!this._options.useEagerLoading) parentRoutePath = null;
    else if (parentRoutePath == null) {
      if (this.isRoot) parentRoutePath = '';
      else {
        const configuredPaths = this.config.path;
        parentRoutePath = configuredPaths.find(p => p.length) ?? null;
      }
    }
    traverseChildren ??= false;
    const component = instruction.component;
    let paths: string[] | undefined;
    let throwError: boolean = false;
    if (component instanceof RouteConfig) {
      paths = component.path;
      throwError = true;
    } else if (typeof component === 'string') {
      const $rdConfig = this.childRoutes.find((x): x is RouteConfig | LazyRoute => !(x instanceof Promise) && x.id === component);
      if ($rdConfig === void 0) return null;
      paths = $rdConfig.path;
    } else if ((component as ITypedNavigationInstruction_string).type === NavigationInstructionType.string) {
      const $rdConfig = this.childRoutes.find((x): x is RouteConfig | LazyRoute => !(x instanceof Promise) && x.id === (component as ITypedNavigationInstruction_string).value);
      if ($rdConfig === void 0) return null;
      paths = $rdConfig.path;
    } else {
      // as the component is ensured not to be a promise in here, the resolution should also be synchronous
      const ced = (resolveCustomElementDefinition(component, this) as [ITypedNavigationInstruction_Component, CustomElementDefinition])[1];
      paths = this.childRoutes.reduce((acc, x) => {
        if (!(x instanceof Promise) && !(x instanceof LazyRoute) && x.component === ced.Type) {
          acc.push(...x.path);
        }
        return acc;
      }, [] as string[]);
      if (paths.length === 0) {
        const lazies = this.childRoutes.filter((x): x is LazyRoute => x instanceof LazyRoute);
        if (lazies.length > 0) {
          // The custom element type of a lazy route is unknown until its module is loaded.
          // Type discovery is opt-in: synchronous consumers such as `isActive` must not
          // start imports. Links can request discovery without traversing child configurations.
          if (!resolveLazyRoutes) return null;
          // `_onLoad` replaces each loaded `LazyRoute` entry with its `RouteConfig`; failed ones remain,
          // so the retry must not resolve lazy routes again or it would loop.
          return resolveLazyRoutesThen(
            lazies,
            () => this._generateViewportInstruction(instruction, parentRoutePath, traverseChildren as true, false),
          );
        }
      }
      throwError = true;
    }
    if (paths === void 0) return null;

    const params = instruction.params;
    const numPaths = paths.length;
    const errors: string[] = [];
    let result: EagerResolutionResult | null = null;
    if (numPaths === 1) {
      const result = this._generatePath(paths[0], parentRoutePath, params, errors);
      if (result === null) {
        if (throwError) throw new Error(getMessage(Events.rcEagerPathGenerationFailed, instruction, errors));
        if (__DEV__) debug(this._logger, Events.rcEagerPathGenerationFailed, instruction, errors);
        return null;
      }
      return this._createPathGenerationResult(instruction, result, parentRoutePath, traverseChildren);
    }

    let maxScore = 0;
    for (let i = 0; i < numPaths; i++) {
      const res = this._generatePath(paths[i], parentRoutePath, params, errors);
      if (res === null) continue;
      if (result === null) {
        result = res;
        maxScore = Object.keys(res.consumed).length;
      } else if (Object.keys(res.consumed).length > maxScore) { // ignore anything other than monotonically increasing consumption
        result = res;
      }
    }

    if (result === null) {
      if (throwError) throw new Error(getMessage(Events.rcEagerPathGenerationFailed, instruction, errors));
      if (__DEV__) debug(this._logger, Events.rcEagerPathGenerationFailed, instruction, errors);
      return null;
    }
    return this._createPathGenerationResult(instruction, result, parentRoutePath, traverseChildren);
  }

  /**
   * Writes one path of a route with the values of `params` in the place of its parameters. What the path does not
   * take of `params` is returned as the query.
   * Returns `null`, with the reason added to `errors`, when the path cannot be written: no route is registered for
   * it (below `parentRoutePath`, with `useEagerLoading`), a required parameter has no value, or a value does not fit
   * the constraint of its parameter.
   *
   * @internal
   */
  private _generatePath(path: string, parentRoutePath: string | null, params: Params, errors: string[]): EagerResolutionResult | null {
    const endpoint = this._recognizer.getEndpoint((parentRoutePath?.length ?? 0) > 0 ? `${parentRoutePath}/${path}` : path);
    if (endpoint === null) {
      errors.push(`No endpoint found for the path: '${path}'.`);
      return null;
    }
    const consumed: Params = Object.create(null);
    for (const param of endpoint.params) {
      const key = param.name;
      let value = params[key];
      if (value == null || String(value).length === 0) {
        if (!param.isOptional) {
          errors.push(`No value for the required parameter '${key}' is provided for the path: '${path}'.`);
          return null;
        }
        value = '';
      } else {
        if (!param.satisfiesPattern(value)) {
          errors.push(`The value '${value}' for the parameter '${key}' does not satisfy the pattern '${param.pattern}'.`);
          return null;
        }
        // RecognizedRoute decodes its parameters. Give it what goes into the path: a raw value is decoded once too
        // often ('100%' throws).
        consumed[key] = value = encodeURIComponent(value);
      }

      const pattern = param.isStar
        ? `*${key}`
        : param.isOptional
          ? `:${key}?`
          : `:${key}`;

      path = path.replace(pattern, value);
    }
    const consumedKeys = Object.keys(consumed);
    const query = Object.fromEntries(Object.entries(params).filter(([key]) => !consumedKeys.includes(key)));
    return { path: path.replace(/\/\//g, '/'), endpoint, consumed, query };
  }

  /**
   * Generates the instructions for the children of `instruction`, among the child routes of the route that
   * `instruction` itself names in this context (`parentConfig`; `parentPath` is its path, which those routes are
   * registered under with `useEagerLoading`). Their own children follow in the same way. A child that names none of
   * those routes is an error.
   *
   * @internal
   */
  private async _generateChildrenInstructions(instruction: EagerInstruction, parentConfig: RouteConfig, parentPath: string): Promise<{ instructions: ViewportInstruction[]; query: Record<string, string | string[]> }> {
    const children = (instruction as IExtendedViewportInstruction).children;
    const numChildren = children?.length ?? 0;
    if (numChildren === 0) return { instructions: emptyArray, query: emptyObject };

    const parentComponent = parentConfig.component;
    const parentDefn = CustomElement.isType(parentComponent) ? CustomElement.getDefinition(parentComponent) : resolveCustomElementDefinition(parentComponent, this)[1] as CustomElementDefinition;
    return onResolve(
      onResolve(
        RouteConfigContext.getOrCreate(parentConfig, parentDefn, null, this.config, this, this._rootContainer, this._options),
        x => onResolve(x.allResolved, () => x)
      ),
      $routeConfigContext => {
        const promises: MaybePromise<void>[] = new Array(numChildren);
        const instructions: ViewportInstruction[] = new Array(numChildren);
        let query: Record<string, string | string[]> = Object.create(null);
        for (let i = 0; i < numChildren; ++i) {
          const child = children![i];
          promises[i] = onResolve(
            $routeConfigContext._generateViewportInstruction(
              isPartialViewportInstruction(child) ? { ...child, params: child.params ?? emptyObject } : { component: child, params: emptyObject },
              parentPath,
              true,
              true,
            ),
            eagerVi => {
              if (eagerVi == null) throw new Error(getMessage(Events.rcEagerPathGenerationFailed, child));
              instructions[i] = eagerVi.vi;
              query = mergeQueryParams(query, eagerVi.query);
            }
          );
        }
        return onResolve(Promise.all(promises), () => ({ instructions, query }));
      }
    );
  }

  /**
   * Creates the instruction for the route that `instruction` names in this context, from the path that was written
   * for it (`result`). With `traverseChildren` the children of `instruction` are generated as well, which loads the
   * component of the route when it is not loaded yet; without it they are carried over as they are.
   *
   * @internal
   */
  private _createPathGenerationResult(instruction: EagerInstruction, result: EagerResolutionResult, parentRoutePath: string | null, traverseChildren: boolean): PathGenerationResult | Promise<PathGenerationResult> {
    const handler = result.endpoint.route.handler;
    return onResolve(
      (traverseChildren && ((instruction as IExtendedViewportInstruction).children?.length ?? 0) > 0
        ? onResolve(
          handler instanceof LazyRoute ? handler._resolve() : handler,
          cfg => this._generateChildrenInstructions(
            instruction,
            cfg,
            parentRoutePath != null && parentRoutePath.length > 0 ? `${parentRoutePath}/${result.endpoint.route.path}` : result.endpoint.route.path
          )
        ) as Promise<{ instructions: NavigationInstruction[]; query: Record<string, string | string[]> }>
        : { instructions: (instruction as IViewportInstruction).children, query: emptyObject }),
      ({ instructions: children, query: $query }) => {
        return {
          vi: ViewportInstruction.create({
            recognizedRoute: new $RecognizedRoute(new RecognizedRoute(result.endpoint, result.path, result.consumed), null),
            component: result.path,
            children,
            viewport: (instruction as IViewportInstruction).viewport,
            open: (instruction as IExtendedViewportInstruction).open,
            close: (instruction as IExtendedViewportInstruction).close,
          }),
          query: mergeQueryParams(result.query as Record<string, string | string[]>, $query),
        };
      });
  }

  public recognize(path: string, searchAncestor: boolean = false, relativeTo: RecognizedRoute<RouteTableEntry>[] | null = null): $RecognizedRoute[] | null {
    if (__DEV__) trace(this._logger, Events.rcRecognizePath, path);

    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let _current: IRouteConfigContext = this;
    let _continue = true;
    let results: RecognizedRoute<RouteTableEntry>[] | null = null;
    while (_continue) {
      results = _current._recognizer.recognize(path, relativeTo);
      if (results === null) {
        if (!searchAncestor || _current.isRoot) return null;
        _current = _current.parent!;
      } else {
        _continue = false;
      }
    }

    return results!.map(result => new $RecognizedRoute(
      result,
      Reflect.has(result.params, RESIDUE)
        ? (result.params[RESIDUE] ?? null)
        : null
    ));
  }

  private static readonly _lookup: RouteConfigLookup = new WeakMap();
  public static getOrCreate(
    $rdConfig: RouteConfig | null,
    componentDefinition: CustomElementDefinition,
    componentInstance: IRouteViewModel | null,
    parentRouteConfig: RouteConfig | null,
    parentRouteConfigContext: RouteConfigContext | null,
    rootContainer: IContainer,
    options: Readonly<IRouterOptions>,
  ): RouteConfigContext | Promise<RouteConfigContext> {
    return onResolve(
      // In case of navigation strategy, get the route config for the resolved component directly.
      // Conceptually, navigation strategy is another form of lazily deciding on the route config for the given component.
      // Hence, when we see a navigation strategy, we resolve the route config for the component first.
      $rdConfig instanceof RouteConfig && !$rdConfig._isNavigationStrategy
        ? $rdConfig
        : resolveRouteConfiguration(
          // getRouteConfig is prioritized over the statically configured routes via @route decorator.
          typeof componentInstance?.getRouteConfig === 'function' ? componentInstance : componentDefinition.Type,
          false,
          parentRouteConfig,
          null,
          parentRouteConfigContext,
        ),
      rdConfig => {
        let routeConfigContext = this._lookup.get(rdConfig);
        if (routeConfigContext != null) return routeConfigContext;

        routeConfigContext = new RouteConfigContext(
          parentRouteConfigContext,
          componentDefinition,
          rdConfig,
          rootContainer,
          options,
        );
        this._lookup.set(rdConfig, routeConfigContext);
        return routeConfigContext;
      }
    );
  }
}

export class $RecognizedRoute {
  public constructor(
    public readonly route: RecognizedRoute<RouteTableEntry>,
    public readonly residue: string | null,
  ) {
    if (residue?.startsWith('/') === true) {
      this.residue = residue.slice(1);
    }
  }

  public toString(): string {
    if (!__DEV__) return 'RR';
    const route = this.route;
    const cr = route.endpoint.route;
    return `RR(route:(endpoint:(route:(path:${cr.path},handler:${cr.handler})),params:${JSON.stringify(route.params)}),residue:${this.residue})`;
  }
}

export interface INavigationModel {
  /**
   * Collection of routes.
   */
  readonly routes: readonly INavigationRoute[];
  /**
   * Wait for async route configurations.
   */
  resolve(): Promise<void> | void;
}
// Usage of classical interface pattern is intentional.
class NavigationModel implements INavigationModel {
  private _promise: Promise<void> | void = void 0;
  public readonly routes: NavigationRoute[] = [];
  public constructor(
    /** @internal */ private readonly _parentPaths: string[] | null,
  ) { }

  public resolve(): Promise<void> | void {
    return onResolve(this._promise, noop);
  }

  /** @internal */
  public _setIsActive(router: IRouter, context: IRouteContext): void {
    void onResolve(this._promise, () => {
      for (const route of this.routes) {
        route._setIsActive(router, context);
      }
    });
  }

  private readonly emptyRoute: symbol = Symbol.for('au:router:empty-navigation-route');
  /** @internal */
  public _addLazyRoute(route: LazyRoute): NavigationRoute | null {
    if (!route.nav) return null;
    const navRoute = NavigationRoute._create(route, this._parentPaths);
    this.routes.push(navRoute);
    return navRoute;
  }

  /** @internal */
  public _updateLazyRoute(navRoute: NavigationRoute, rdConfig: RouteConfig): void {
    const routes = this.routes;
    const index = routes.indexOf(navRoute);
    if (index === -1) return;
    if (rdConfig.nav && rdConfig.redirectTo === null) {
      // update in place so that references held by views and the `isActive` state stay valid
      navRoute._update(rdConfig);
    } else if (this._promise !== void 0) {
      // pending promise routes hold reserved slot indices; leave a placeholder, removed once they settle
      routes[index] = this.emptyRoute as unknown as NavigationRoute;
    } else {
      routes.splice(index, 1);
    }
  }

  /** @internal */
  public _addRoute(route: RouteConfig | Promise<RouteConfig>): void {
    const routes = this.routes;
    if (!(route instanceof Promise)) {
      if ((route.nav ?? false) && route.redirectTo === null) {
        routes.push(NavigationRoute._create(route, this._parentPaths));
      }
      return;
    }
    const index = routes.length;
    routes.push(this.emptyRoute as unknown as NavigationRoute); // reserve the slot
    let promise: void | Promise<void> = void 0;
    promise = this._promise = onResolve(this._promise, () =>
      onResolve(route, rdConfig => {
        if (rdConfig.nav && rdConfig.redirectTo === null) {
          routes[index] = NavigationRoute._create(rdConfig, this._parentPaths);
        }
        if (this._promise === promise) {
          for (let i = this.routes.length - 1; i >= 0; --i) {
            if (this.routes[i] === (this.emptyRoute as unknown)) {
              this.routes.splice(i, 1);
            }
          }
          this._promise = void 0;
        }
      })
    );
  }
}

export interface INavigationRoute {
  readonly id: string | null;
  readonly path: string[];
  readonly title: string | ((node: RouteNode) => string | null) | null;
  readonly data: Record<string, unknown>;
  readonly isActive: boolean;
}
// Usage of classical interface pattern is intentional.
class NavigationRoute implements INavigationRoute {
  private _isActive!: boolean;
  private _trees: ViewportInstructionTree[] | null = null;
  private constructor(
    public readonly id: string | null,
    public readonly path: string[],
    public readonly title: string | ((node: RouteNode) => string | null) | null,
    public readonly data: Record<string, unknown>,
    /** @internal */ private readonly _parentPaths: string[] | null,
  ) { }

  /**
   * Applies the resolved config of a lazy route. The path is kept, as it comes from the parent config and
   * the cached `isActive` instruction trees depend on it.
   *
   * @internal
   */
  public _update(rdConfig: RouteConfig): void {
    const self = this as { -readonly [K in 'id' | 'title' | 'data']: NavigationRoute[K] };
    self.id = rdConfig.id;
    self.title = rdConfig.title;
    self.data = rdConfig.data;
  }

  /** @internal */
  public static _create(rdConfig: Pick<RouteConfig, 'id' | 'path' | 'title' | 'data'>, parentPaths: string[] | null) {
    return new NavigationRoute(
      rdConfig.id,
      ensureArrayOfStrings(rdConfig.path ?? emptyArray),
      rdConfig.title,
      rdConfig.data,
      parentPaths
    );
  }

  public get isActive(): boolean {
    return this._isActive;
  }

  /** @internal */
  public _setIsActive(router: IRouter, context: IRouteContext): void {
    let trees = this._trees;
    if (trees === null) {
      const routerOptions = router.options;

      // cross product parent paths and own paths to create all possible full paths
      const paths = this._parentPaths === null || this._parentPaths.length === 0
        ? this.path
        : this._parentPaths.flatMap(pp => this.path.map(p => pp.length === 0 ? p : `${pp}/${p}`));

      trees = this._trees = paths.map(p => {
        const ep = context.routeConfigContext._recognizer.getEndpoint(p);
        if (ep === null) throw new Error(getMessage(Events.nmNoEndpoint, p));
        return new ViewportInstructionTree(
          NavigationOptions.create(routerOptions, { context }),
          false,
          [
            ViewportInstruction.create({
              recognizedRoute: new $RecognizedRoute(new RecognizedRoute(ep, p, emptyObject), null),
              component: p,
            })
          ],
          emptyQuery,
          null
        );
      });
    }
    this._isActive = trees.some(vit => router.routeTree.contains(vit, true));
  }
}

type RouteConfigLookup = WeakMap<RouteConfig, RouteConfigContext>;
