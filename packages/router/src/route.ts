import { Metadata } from '@aurelia/metadata';
import { Constructable, emptyArray, onResolve, ResourceType, Writable, getResourceKeyFor } from '@aurelia/kernel';

import { validateRouteConfig, expectType, shallowEquals, isPartialRedirectRouteConfig, isPartialChildRouteConfig, isPartialCustomElementDefinition } from './validation';
import { defaultViewportName, ITypedNavigationInstruction_Component, ITypedNavigationInstruction_NavigationStrategy, IViewportInstruction, NavigationInstructionType, NavigationStrategy, TypedNavigationInstruction, ViewportInstruction } from './instructions';
import type { RouteNode } from './route-tree';
import type { IRouteConfigContext, IRouteContext } from './route-context';
import { CustomElement, CustomElementDefinition, PartialCustomElementDefinition } from '@aurelia/runtime-html';
import { IRouteViewModel } from './component-agent';
import { ensureArrayOfStrings, ensureString } from './util';
import type { FallbackFunction, IChildRouteConfig, IRedirectRouteConfig, IRouteConfig, Routeable, TransitionPlan, TransitionPlanOrFunc } from './options';
import { Events, getMessage } from './events';
import { RecognizedRoute, RESIDUE } from '@aurelia/route-recognizer';

export const noRoutes = emptyArray as RouteConfig['routes'];
// A convention ID cannot be resolved in _create because @route may initialize before @customElement. Route.getConfig
// finalizes it once the custom-element definition exists, but membership remains here so that a clone has it as well,
// and so that a hook which replaces the effective path can rederive it.
// This is not the question that `RouteIdSource` answers. An id that nobody wrote (`RouteIdSource.path`) is mostly
// known from the start, as the first path that is configured, and is not rederived: only a route without any path
// of its own is in here.
// External bookkeeping also preserves id as an own enumerable RouteConfig field.
const conventionIdConfigs = new WeakSet<RouteConfig>();

_START_CONST_ENUM();
/**
 * Where a route id comes from.
 *
 * A route is looked up by its route id (`RouteConfigContext._findById`), and the source of an id decides between two
 * routes of one parent that have the same one. An id that is written names one route: on two routes it is a mistake,
 * which whoever asks for that id is told. Only the routes of one component that all have the id which the component
 * declares share it, as one route with several paths. An id that nobody wrote stands back behind one that is written.
 *
 * @internal
 */
export const enum RouteIdSource {
  /** Nobody wrote a route id. The route has its first route path as its route id. */
  path,
  /** The component of the route declares the route id: with `@route({ id })`, or as a static `id`. */
  component,
  /** The route id is written on the route itself, where a parent configures its `routes`. */
  route,
}
_END_CONST_ENUM();

// Every kind of route configurations are normalized to this `RouteConfig` class.
export class RouteConfig implements IRouteConfig, IChildRouteConfig {
  /** @internal */
  public _configurationFromHookApplied: boolean = false;
  public get path(): string[] {
    const path = this._path;
    if (path.length > 0) return path;
    const ceDfn = CustomElement.getDefinition(this._component as RouteType);
    return this._path = [ceDfn.name, ...ceDfn.aliases];
  }
  /** @internal */ private _currentComponent: Routeable | null = null;
  public get component(): Routeable { return this._getComponent(); }

  /** @internal */ public readonly _isNavigationStrategy: boolean;
  /**
   * Whether the component of this route can arrive after the route was matched, so that the route takes its viewport
   * later than the routes that were matched together with it. That is so for a component which is a module to import,
   * given as a promise or by a factory. It is also so for a navigation strategy: it picks its component when the
   * route is matched, and can pick such a module.
   * A URL in the legacy URL syntax has to allow for it (`finalizeChildren` in route-tree.ts).
   *
   * @internal
   */
  public readonly _isLoadedOnDemand: boolean;
  /** @internal */ private readonly _component: Routeable | NavigationStrategy;
  /**
   * The route id under which a route that is loaded on demand was known before its component arrived, where the
   * component then declared another one. The route keeps answering to both, so that what named it before still finds it.
   *
   * @internal
   */
  public readonly _idBeforeLoad: string | null = null;
  /**
   * The configuration that supplied an inherited fallback, not the last configuration that copied it.
   * A layout can explicitly choose the same fallback text as its parent.
   *
   * @internal
   */
  public _inheritedFallbackFrom: RouteConfig | null = null;

  private constructor(
    public readonly id: string,
    /** @internal */
    public _path: string[],
    public readonly title: string | ((node: RouteNode) => string | null) | null,
    public readonly redirectTo: string | null,
    public readonly caseSensitive: boolean,
    public readonly transitionPlan: TransitionPlanOrFunc | null,
    public readonly viewport: string,
    public readonly data: Record<string, unknown>,
    public readonly routes: readonly Routeable[],
    public readonly fallback: Routeable | FallbackFunction | null,
    component: Routeable | NavigationStrategy,
    public readonly nav: boolean,
    /** @internal */
    public readonly _idSource: RouteIdSource,
  ) {
    if (id === void 0) conventionIdConfigs.add(this);
    this._component = component;
    this._isNavigationStrategy = component instanceof NavigationStrategy;
    this._isLoadedOnDemand = this._isNavigationStrategy;
  }

  /** @internal */
  public static _create(
    configOrPath: IRouteConfig | IChildRouteConfig | string | string[],
    Type: RouteType | null,
  ): RouteConfig {
    if (typeof configOrPath === 'string' || configOrPath instanceof Array) {
      const path = ensureArrayOfStrings(configOrPath);

      const redirectTo = Type?.redirectTo ?? null;
      const caseSensitive = Type?.caseSensitive ?? false;
      const id = ensureString(Type?.id ?? (path instanceof Array ? path[0] : path));
      const title = Type?.title ?? null;
      const reentryBehavior = Type?.transitionPlan ?? null;
      const viewport = Type?.viewport ?? defaultViewportName;
      const data = Type?.data ?? {};
      const children = Type?.routes ?? noRoutes;

      return new RouteConfig(
        id,
        path,
        title,
        redirectTo,
        caseSensitive,
        reentryBehavior,
        viewport,
        data,
        children,
        Type?.fallback ?? null,
        Type as Routeable,
        Type?.nav ?? true,
        Type?.id == null ? RouteIdSource.path : RouteIdSource.component,
      );
    } else if (typeof configOrPath === 'object') {
      const config = configOrPath;
      validateRouteConfig(config, '');

      const path = ensureArrayOfStrings(config.path ?? Type?.path ?? emptyArray);
      const title = config.title ?? Type?.title ?? null;
      const redirectTo = config.redirectTo ?? Type?.redirectTo ?? null;
      const caseSensitive = config.caseSensitive ?? Type?.caseSensitive ?? false;
      const id = config.id ?? Type?.id ?? (path instanceof Array ? path[0] : path);
      const reentryBehavior = config.transitionPlan ?? Type?.transitionPlan ?? null;
      const viewport = config.viewport ?? Type?.viewport ?? defaultViewportName;
      const data = {
        ...Type?.data,
        ...config.data,
      };
      const children = [
        ...(config.routes ?? noRoutes),
        ...(Type?.routes ?? noRoutes),
      ];
      return new RouteConfig(
        id,
        path,
        title,
        redirectTo,
        caseSensitive,
        reentryBehavior,
        viewport,
        data,
        children,
        config.fallback ?? Type?.fallback ?? null,
        (config as IChildRouteConfig).component ?? Type ?? null,
        config.nav ?? Type?.nav ?? true,
        // With a type, this is the configuration that the component declares for itself. Without one it is a route
        // as its parent configures it, such as a redirect.
        (config.id ?? Type?.id) == null ? RouteIdSource.path : Type === null ? RouteIdSource.route : RouteIdSource.component,
      );
    } else {
      expectType('string, function/class or object', '', configOrPath);
    }
  }

  /**
   * Invoked when this component is used as a child under another parent.
   * Creates a new route config applying the child route config.
   * Note that the current rote config is not mutated.
   *
   * @internal
   */
  public _applyChildRouteConfig(config: IChildRouteConfig, parentConfig: RouteConfig | null): RouteConfig {
    validateRouteConfig(config, this.path[0] ?? '');
    const path = ensureArrayOfStrings(config.path ?? this.path);
    // The id that the parent writes on the route comes first, then the id that the component declares. Without
    // either, the id is the first path under which the parent mounts the component, whatever paths the component
    // declares for itself: that is the one id which is the same before and after a component is loaded on demand.
    const idSource = config.id != null ? RouteIdSource.route : this._idSource;
    const childConfig = new RouteConfig(
      ensureString(config.id ?? (idSource === RouteIdSource.path ? path : this.id)),
      path,
      config.title ?? this.title,
      config.redirectTo ?? this.redirectTo,
      config.caseSensitive ?? this.caseSensitive,
      config.transitionPlan ?? this.transitionPlan ?? parentConfig?.transitionPlan ?? null,
      config.viewport ?? this.viewport,
      config.data ?? this.data,
      config.routes ?? this.routes,
      config.fallback ?? this.fallback,
      this._component, // The RouteConfig is created using a definitive Type as component; do not overwrite it.
      config.nav ?? this.nav,
      idSource,
    );
    childConfig._inheritFallback(parentConfig);
    return finalizeRouteConfigId(childConfig);
  }

  /** @internal */
  private _inheritFallback(parent: RouteConfig | null): void {
    if (this.fallback !== null || parent?.fallback == null) return;
    (this as Writable<RouteConfig>).fallback = parent.fallback;
    this._inheritedFallbackFrom = parent._inheritedFallbackFrom ?? parent;
  }

  /** @internal */
  public _getTransitionPlan(cur: RouteNode, next: RouteNode, overridingTransitionPlan: TransitionPlan | null) {
    if (overridingTransitionPlan != null) return overridingTransitionPlan;

    if (hasSamePath(cur, next) && shallowEquals(cur.params, next.params)) return 'none';

    const plan = this.transitionPlan ?? 'replace';
    return typeof plan === 'function' ? plan(cur, next) : plan;

    function cleanPath(path: string): string { return path.replace(`/*${RESIDUE}`, ''); }
    function hasSamePath(nodeA: RouteNode, nodeB: RouteNode): boolean {
      const pathA = nodeA.finalPath;
      const pathB = nodeB.finalPath;
      // As this function is invoked when the components are same, we are giving a benefit of doubt for empty paths.
      // It is seems like a sensible assumption that a transition from '' to '/p1' (assuming p1 is same as the empty path) does not require a non-none transition.
      return pathA.length === 0 || pathB.length === 0 || cleanPath(pathA) === cleanPath(pathB);
    }
  }

  /** @internal */
  public _applyFromConfigurationHook(instance: IRouteViewModel, parent: IRouteConfig | null, routeNode: RouteNode | null): void | Promise<void> {
    // start strict
    if (this._configurationFromHookApplied) throw new Error(getMessage(Events.rtConfigFromHookApplied));
    if (typeof instance.getRouteConfig !== 'function') return;
    return onResolve(
      instance.getRouteConfig(parent, routeNode),
      value => {
        this._configurationFromHookApplied = true;
        if (value == null) return;
        let parentPath = parent?.path ?? '';
        if (typeof parentPath !== 'string') {
          parentPath = parentPath[0];
        }
        validateRouteConfig(value, parentPath);

        // the value from the hook takes precedence
        (this as Writable<RouteConfig>)._path = ensureArrayOfStrings(value.path ?? this.path);
        if (value.id != null) {
          conventionIdConfigs.delete(this);
          (this as Writable<RouteConfig>).id = value.id;
          (this as Writable<RouteConfig>)._idSource = RouteIdSource.component;
        } else {
          finalizeRouteConfigId(this);
        }
        (this as Writable<RouteConfig>).title = value.title ?? this.title;
        (this as Writable<RouteConfig>).redirectTo = value.redirectTo ?? this.redirectTo;
        (this as Writable<RouteConfig>).caseSensitive = value.caseSensitive ?? this.caseSensitive;
        (this as Writable<RouteConfig>).transitionPlan = value.transitionPlan ?? this.transitionPlan;
        (this as Writable<RouteConfig>).viewport = value.viewport ?? this.viewport;
        (this as Writable<RouteConfig>).data = value.data ?? this.data;
        (this as Writable<RouteConfig>).routes = value.routes ?? this.routes;
        (this as Writable<RouteConfig>).fallback = value.fallback ?? this.fallback;
        (this as Writable<RouteConfig>).nav = value.nav ?? this.nav;
      });
  }

  /** @internal */
  public _clone(parentConfig: RouteConfig | null): RouteConfig {
    const clone = new RouteConfig(
      this.id,
      this.path,
      this.title,
      this.redirectTo,
      this.caseSensitive,
      this.transitionPlan,
      this.viewport,
      this.data,
      this.routes,
      this.fallback,
      this._component,
      this.nav,
      this._idSource,
    );
    clone._inheritFallback(parentConfig);
    if (conventionIdConfigs.has(this)) conventionIdConfigs.add(clone);
    return finalizeRouteConfigId(clone);
  }

  /** @internal */
  public _getFallback(viewportInstruction: ViewportInstruction, routeNode: RouteNode, context: IRouteContext): Routeable | null {
    const fallback = this.fallback;
    return typeof fallback === 'function'
      && !CustomElement.isType(fallback as Constructable)
      ? (fallback as FallbackFunction)(viewportInstruction, routeNode, context)
      : fallback;
  }

  /** @internal */
  public _getComponentName(): string {
    try {
      return (this._getComponent() as RouteType).name;
    } catch {
      // TODO(Sayan): Convert all Errors in router lite to instances of RouterError
      return 'UNRESOLVED-NAVIGATION-STRATEGY';
    }
  }

  /** @internal */
  public _getComponent(): Routeable;
  /** @internal */
  public _getComponent(vi: IViewportInstruction, ctx: IRouteContext, node: RouteNode, route: RecognizedRoute<unknown>): Routeable;
  public _getComponent(vi?: IViewportInstruction, ctx?: IRouteContext, node?: RouteNode, route?: RecognizedRoute<unknown>): Routeable {
    if (vi == null) {
      if (this._currentComponent != null) return this._currentComponent;
      if (this._isNavigationStrategy) throw new Error(getMessage(Events.rtInvalidOperationNavigationStrategyComponent, this.id));
      return this._currentComponent = this._component;
    }
    return this._currentComponent ??= this._isNavigationStrategy ? (this._component as NavigationStrategy).getComponent(vi, ctx!, node!, route!) : this._component;
  }

  /** @internal */
  public _handleNavigationStart(): void {
    if (!this._isNavigationStrategy) return;
    this._currentComponent = null;
  }

  public toString(): string {
    let value = `RConf(id: ${this.id}, isNavigationStrategy: ${this._isNavigationStrategy}`;
    if (!__DEV__) return `{${value}})`;

    value += `, path: [${this.path.join(',')}]`;
    if (this.redirectTo) value += `, redirectTo: ${this.redirectTo}`;
    if (this.caseSensitive) value += `, caseSensitive: ${this.caseSensitive}`;
    if (this.transitionPlan != null) value += `, transitionPlan: ${this.transitionPlan}`;
    value += `, viewport: ${this.viewport}`;
    if (this._currentComponent != null) value += `, component: ${(this._currentComponent as RouteType).name}`;
    return `${value})`;
  }
}

function finalizeRouteConfigId(config: RouteConfig): RouteConfig {
  if (conventionIdConfigs.has(config)) {
    (config as Writable<RouteConfig>).id = ensureString(config.path);
  }
  return config;
}

export const Route = {
  name: /*@__PURE__*/getResourceKeyFor('route-configuration'),
  /**
   * Returns `true` if the specified type has any static route configuration (either via static properties or a &#64;route decorator)
   */
  isConfigured(Type: RouteType): boolean {
    return Metadata.has(Route.name, Type);
  },
  /**
   * Apply the specified configuration to the specified type, overwriting any existing configuration.
   */
  configure<T extends RouteType>(
    configOrPath: IRouteConfig | IChildRouteConfig | string | string[],
    Type: T,
  ): T {
    const config = RouteConfig._create(configOrPath, Type);
    Metadata.define(config, Type, Route.name);

    return Type;
  },
  /**
   * Get the `RouteConfig` associated with the specified type, creating a new one if it does not yet exist.
   */
  getConfig(Type: RouteType): RouteConfig {
    if (!Route.isConfigured(Type)) {
      // This means there was no @route decorator on the class.
      // However there might still be static properties, and this API provides a unified way of accessing those.
      Route.configure({}, Type);
    }

    return finalizeRouteConfigId(Metadata.get(Route.name, Type)!);
  },
};

export type RouteType<T extends Constructable = Constructable> = ResourceType<T, InstanceType<T>, IRouteConfig>;
export type RouteDecorator = <T extends Constructable>(Type: T, context: ClassDecoratorContext<T>) => T;

/**
 * Associate a static route configuration with this type.
 *
 * @param config - The route config
 */
export function route(config: IRouteConfig): RouteDecorator;
/**
 * Associate a static route configuration with this type.
 *
 * @param path - The path to match against.
 *
 * ```
 * &#64;route('home')
 * export class Home {}
 * ```
 *
 * ```
 * &#64;route(':id')
 * export class ProductDetail {}
 * ```
 */
export function route(path: string | string[]): RouteDecorator;
export function route(configOrPath: IRouteConfig | string | string[]): RouteDecorator {
  return function (target, context) {
    context.addInitializer(function (this) {
      Route.configure(configOrPath, this);
    });
    return target;
  };
}

/** @internal */
export function resolveRouteConfiguration(routeable: Routeable, isChild: boolean, parent: RouteConfig | null, routeNode: RouteNode | null, context: IRouteConfigContext | null): RouteConfig | Promise<RouteConfig> {
  if (isPartialRedirectRouteConfig(routeable)) return RouteConfig._create(routeable, null);

  const [instruction, ceDef] = resolveCustomElementDefinition(routeable, context);
  if (instruction.type === NavigationInstructionType.NavigationStrategy)
    return RouteConfig._create({ ...routeable as IChildRouteConfig, nav: false }, null);

  return onResolve(ceDef!, $ceDef => {
    const type = $ceDef.Type;
    const routeConfig = Route.getConfig(type);

    // If the component is used as a child, then apply the child configuration (coming from parent) and return a new RouteConfig with the configuration applied.
    if (isPartialChildRouteConfig(routeable)) {
      const childConfig = routeConfig._applyChildRouteConfig(routeable, parent);
      // A promise is a module to import, whether the route gave it as its component or a factory returned it.
      (childConfig as Writable<RouteConfig>)._isLoadedOnDemand = instruction.type === NavigationInstructionType.Promise;
      return childConfig;
    }

    // If the component is used as a child, then return a clone.
    // Rationale: as this component can be used multiple times as child (either under same parent or different parents), we don't want to mutate the original route config for the type.
    if (isChild) return routeConfig._clone(parent);

    if (
      !routeConfig._configurationFromHookApplied
      && instruction.type === NavigationInstructionType.IRouteViewModel
      && typeof (routeable as IRouteViewModel).getRouteConfig === 'function'
    ) {
      return onResolve(routeConfig._applyFromConfigurationHook(routeable, parent, routeNode), () => routeConfig);
    }
    return routeConfig;
  });
}

/** @internal */
export function resolveCustomElementDefinition(routeable: Routeable, context: IRouteConfigContext | null | undefined):
  | [instruction: ITypedNavigationInstruction_Component, ceDef: CustomElementDefinition | Promise<CustomElementDefinition>]
  | [instruction: ITypedNavigationInstruction_NavigationStrategy, ceDef: null] {
  const instruction = createNavigationInstruction(routeable);
  let ceDef: CustomElementDefinition | Promise<CustomElementDefinition>;
  switch (instruction.type) {
    case NavigationInstructionType.NavigationStrategy: return [instruction, null];
    case NavigationInstructionType.string: {
      if (context == null) throw new Error(getMessage(Events.rtNoCtxStrComponent));

      const dependencies = context.component.dependencies;
      let component = dependencies.find(d => isPartialCustomElementDefinition(d) && d.name === instruction.value) as CustomElementDefinition | PartialCustomElementDefinition
        ?? CustomElement.find(context._rootContainer, instruction.value);
      if (component === null) throw new Error(getMessage(Events.rtNoComponent, instruction.value, context));

      if (!(component instanceof CustomElementDefinition)) {
        component = CustomElementDefinition.create(component);
        CustomElement.define(component);
      }
      ceDef = component as CustomElementDefinition;
      break;
    }
    case NavigationInstructionType.CustomElementDefinition:
      ceDef = instruction.value;
      break;
    case NavigationInstructionType.IRouteViewModel:
      // Get the class from the constructor property. There might be static properties on it.
      ceDef = CustomElement.getDefinition(instruction.value.constructor as RouteType);
      break;
    case NavigationInstructionType.Promise:
      if (context == null) throw new Error(getMessage(Events.rtNoCtxLazyImport));
      ceDef = context._resolveLazy(instruction.value);
      break;
  }
  return [instruction, ceDef!];
}

function createNavigationInstruction(routeable: Exclude<Routeable, IRedirectRouteConfig>): ITypedNavigationInstruction_Component | ITypedNavigationInstruction_NavigationStrategy {
  return isPartialChildRouteConfig(routeable)
    ? createNavigationInstruction(routeable.component)
    : TypedNavigationInstruction.create(routeable);
}
