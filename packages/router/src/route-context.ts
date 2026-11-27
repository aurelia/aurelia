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
  type Writable,
} from '@aurelia/kernel';
import { type Endpoint, Parameter, RecognizedRoute, RESIDUE, RouteRecognizer } from '@aurelia/route-recognizer';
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
  InstructionKind,
  ITypedNavigationInstruction_Component,
  ITypedNavigationInstruction_string,
  ITypedNavigationInstruction_T,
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
  type ILegacyUrlSyntax,
} from './options';
import { IViewport } from './resources/viewport';
import { noRoutes, resolveCustomElementDefinition, resolveRouteConfiguration, RouteConfig, RouteIdSource, RouteType } from './route';
import { findNode, type RouteNode } from './route-tree';
import {
  emptyQuery,
  IRouter,
  NoAvailableViewportError,
  RouteTargetError,
  UnknownRouteError,
} from './router';
import { IRouterEvents } from './router-events';
import {
  asSource,
  ensureArrayOfStrings,
  ensureString,
  mergeQueryParams,
} from './util';
import {
  createInvalidInstructionError,
  createPathPlaceError,
  getInstructionTarget,
  isPartialChildRouteConfig,
  isPartialCustomElementDefinition,
  isPartialViewportInstruction,
  isPathInstruction,
} from './validation';
import { ViewportAgent, type ViewportRequest } from './viewport-agent';
import { Events, debug, error, getMessage, logAndThrow, trace, warn } from './events';
import { ILocationManager } from './location-manager';
import { ContextRouter, IContextRouter } from './context-router';
import type { IUrlParser } from './url-parser';
// The last import on purpose: diagnostics.ts imports the modules of this cycle, and they are evaluated in the order of these lines.
import { describeUnknownTarget, findGivenContext, findUnusedKeys, findUnvalued, noteResolvedFromHost, warnOfKeysNotRead, warnOfRouteIdPaths, warnOfRouteIdsAsRoutePaths } from './diagnostics';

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

// The context in which a route was found, with the instruction for the path of that route. `idBehindPrefix` is set
// where the route was found by a route id that is written with a prefix before it (`readRouteIdWithPrefix`): it is
// that route id, without the prefix.
/** @internal */
export type LocatedRoute = { context: IRouteContext; result: PathGenerationResult; idBehindPrefix?: string };

// The instructions for what is below an instruction, and the parameters that their paths do not take.
type ChildrenGenerationResult = { instructions: readonly NavigationInstruction[] | undefined; query: Record<string, string | string[]> };

_START_CONST_ENUM();
/**
 * What an instruction that names a route is in its call. The first target of a call is looked up from the context
 * of the call upward. Everything else is looked up in one context only, and the error for a route that is not found
 * says why it was that one (`describeUnknownTarget`).
 *
 * @internal
 */
export const enum TargetRole {
  /** The first target of a call. The context in which its route is found is the context of the whole call. */
  first,
  /** A target behind the first, which is looked up in the context of the first. */
  later,
  /** A child of a target, which is looked up among the routes of the route above it. */
  child,
}
_END_CONST_ENUM();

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

/**
 * Checks what a path is to be generated for. A string is a path already, and so is an object that holds one.
 * Anything else names a route, and a path is generated from the routes that are configured: by a route id, or by a
 * component that is at hand. A module that is still to be imported, and a navigation strategy, are neither.
 *
 * @internal
 */
export function validateEagerInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[]): void {
  for (const instruction of isArray(instructionOrInstructions) ? instructionOrInstructions : [instructionOrInstructions]) {
    if (typeof instruction === 'string' || isPathInstruction(instruction)) continue;
    const component = isPartialViewportInstruction(instruction) ? getInstructionTarget(instruction) : instruction;
    if (
      component == null
      || !allowedEagerComponentTypes.includes(typeof component)
      || component instanceof Promise
      || component instanceof NavigationStrategy
    ) throw new Error(getMessage(Events.instrIncompatiblePathGenerationInstr, instructionOrInstructions));
  }
}

/**
 * The error for an instruction that names a route which is not there: no route that was searched has the route id,
 * or the component (AUR3405). It is the error of an unknown route, as the one for a path that matches no route is
 * (AUR3401), so a navigation that meets it ends the same way.
 *
 * `target` is what was looked up, `searched` are the routing contexts whose routes were searched, nearest first,
 * and `role` is what `instruction` is in its call. `router` is the router of whoever asked, where the instruction
 * is the first of a call: the message looks at the page that it shows.
 */
function createUnknownTargetError(instruction: ViewportInstruction, target: string | CustomElementDefinition, searched: readonly IRouteConfigContext[], role: TargetRole, router: IRouter | null): UnknownRouteError {
  const isId = typeof target === 'string';
  const name = isId ? target : target.name;
  // A production build prints the code and the parameters only: the name, where the search started, and which of
  // the two the name is.
  return new UnknownRouteError(__DEV__
    ? getMessage(Events.instrUnknownRouteTarget, `the ${isId ? 'route id' : 'component'} '${name}'`, describeUnknownTarget(instruction, target, searched, role, router))
    : getMessage(Events.instrUnknownRouteTarget, name, searched[0]._friendlyPath, isId ? 'route-id' : 'component'));
}

/**
 * Reads `text`, which is written where a route id goes, as a route id with a prefix before it: a run of `./` and
 * `../`, and then one name. Returns that name as the route id, with the number of levels that the run leads up,
 * one for each `../`. Returns `null` for any other text: one without such a run, one with more than one segment
 * after the run, which is a path, and a run before `.` or `..`, which is a prefix and nothing else.
 *
 * That form is deprecated. It comes from an earlier version of the router, in which the run chose the routing
 * context of the lookup. The first instruction of a call is still read with it: the lookup starts at the routing
 * context that the run leads to, and goes on to the parents from there (`RouteContext._locateRoute`).
 */
function readRouteIdWithPrefix(text: string): { id: string; up: number } | null {
  const match = /^((?:\.{1,2}\/)+)([^/]+)$/.exec(text);
  if (match === null || match[2] === '.' || match[2] === '..') return null;
  return { id: match[2], up: match[1].split('../').length - 1 };
}

/**
 * Why paths cannot be written with the values that they were given, for the error that says so (AUR3166). A route
 * can have several paths, and each that was tried and cannot be written adds its reason.
 */
type PathErrors = {
  /** The reasons, as the message of the error lists them. */
  readonly reasons: string[];
  /** The parameters whose reason is that their path requires them and that they have no value. */
  readonly missing: string[];
  /**
   * Development only: every parameter of the first path that could not be written which requires a value and has
   * none. The reason of that path names the first of them, because a path is given up at the first parameter that
   * cannot be written. Whoever says which values to add needs all of them.
   */
  unvalued?: readonly string[];
};

/**
 * The value of the parameter `param` as it stands in a path: escaped, so that none of its characters is read as a
 * part of the path. `path` is the path that has the parameter, for the reasons.
 *
 * Returns the empty string for an optional parameter that has no value, and `null`, with the reason added to
 * `errors`, where the path cannot be written: a required parameter has no value, a value does not fit the constraint
 * of its parameter, or no URL can carry it. An empty string is no value.
 */
function writeParameter(param: Parameter, value: string | undefined, path: string, errors: PathErrors): string | null {
  const key = param.name;
  if (value == null || String(value).length === 0) {
    if (param.isOptional) return '';
    errors.reasons.push(`No value for the required parameter '${key}' is provided for the path: '${path}'.`);
    // A value that is not there can still come, unlike a value that is wrong: whoever reports the error has to
    // know which of the two it is, and is told so apart from the text.
    errors.missing.push(key);
    return null;
  }
  if (!param.satisfiesPattern(value)) {
    errors.reasons.push(`The value '${value}' for the parameter '${key}' of the path '${path}' does not satisfy the pattern '${param.pattern}'.`);
    return null;
  }
  if (value === '.' || value === '..') {
    // No escape keeps such a value in a URL: a browser resolves the segment before it sends the URL. A development
    // build says how the value can be carried all the same. What the path does not take of `params` goes into the
    // query, so it is the parameter that has to go.
    errors.reasons.push(`The value '${value}' for the parameter '${key}' of the path '${path}' cannot appear in a URL: a browser treats a segment that is '.' or '..' as a step in the path, even when it is escaped.${__DEV__
      ? ` To carry such a value, take the parameter '${key}' out of that path and pass the value in 'params': it then goes into the query.`
      : ''}`);
    return null;
  }
  return encodeURIComponent(value);
}

// A segment of a path that names a parameter, as the route recognizer reads the path of a route: `:name`, which can
// have a constraint (`{{...}}`) and then the mark of an optional parameter (`?`) behind it, or `*name` for the rest
// of a path. Here the path is one that is navigated with, which can go on with a query or a fragment. So the segment
// ends at a `/`, a `?` or a `#`, and a `?` is the mark of the parameter only where the segment ends behind it: any
// other `?` starts the query.
/** @internal */
export const pathParameter = /(^|\/)(?::([^/?#\s{}]+)(?:\{\{([^/]+?)\}\})?(\?)?|\*([^/?#\s{}]+))(?=[/?#]|$)/g;

/**
 * The error for paths that cannot be written with the values that they were given (AUR3166). `target` says what the
 * `paths` are of, as the message names it: a route, or an instruction object that holds the one path. `errors` has
 * the reason of each path, and `params` the values that the instruction gave, or `null` where it gave none.
 *
 * Where each of the paths only lacks a value, the error says so apart from its text
 * (`RouteTargetError._missingValues`), in a development build with the names of the parameters to give a value.
 */
function createUnwritablePathError(target: string, { reasons, missing, unvalued = emptyArray }: PathErrors, paths: readonly string[], params: Params | null): RouteTargetError {
  const error = new RouteTargetError(getMessage(Events.rcEagerPathGenerationFailed, target, reasons));
  if (missing.length === reasons.length) {
    error._missingValues = {
      target,
      reasons,
      hasParams: params !== null,
      // A parameter that has a key in `params` is not one to add: its value is only not there yet.
      missing: __DEV__ ? unvalued.filter(name => params === null || !Object.keys(params).includes(name)) : emptyArray,
      unused: __DEV__ && params !== null ? findUnusedKeys(params, missing, paths) : emptyArray,
    };
  }
  return error;
}

/**
 * Writes the path of an instruction object that has values for its parameters (`{ path, params }`): each segment of
 * `path` that names a parameter is replaced by the value of that name. Returns the path as the instruction holds
 * it, and what `params` has beyond those values, which goes to the query.
 *
 * `readAsAddress` reads a path as one that is navigated with: its dot segments, its query and its fragment. It is called
 * in between. The parameters are taken out of the path before, because the `?` of an optional parameter starts no
 * query, and a constraint can hold any character. Their values come in afterwards, so that no character of a value
 * is read as a part of the path: a value never changes what the path means.
 *
 * Where the application registered `LegacyUrlSyntax`, `syntax` spells the values the way it reads them back, as the
 * URL has them for a route that was looked up. So the path has one text wherever it is written.
 *
 * A parameter that has to have a value and has none, and a value that cannot be written, is an error (AUR3166).
 *
 * @internal
 */
export function fillPath(path: string, params: Params, readAsAddress: (path: string) => string, syntax: ILegacyUrlSyntax | null): { path: string; query: Params } {
  // Each segment that names a parameter is reduced to its name, and what it said is kept under that name.
  const parameters = new Map<string, Parameter>();
  const reduced = path.replace(pathParameter, (_match: string, start: string, name?: string, constraint?: string, optional?: string, rest?: string) => {
    const segment = name === void 0 ? `*${rest}` : `:${name}`;
    parameters.set(segment, name === void 0
      // As for the route recognizer, the rest of a path needs no value.
      ? new Parameter(rest!, true, true, null)
      : new Parameter(name, optional !== void 0, false, constraint === void 0 ? null : new RegExp(constraint)));
    return `${start}${segment}`;
  });

  const errors: PathErrors = { reasons: [], missing: [] };
  const taken = new Set<string>();
  const segments: string[] = [];
  const pattern = readAsAddress(reduced);
  for (const segment of pattern.split('/')) {
    const param = parameters.get(segment);
    if (param === void 0) {
      segments.push(segment);
      continue;
    }
    const value = writeParameter(param, params[param.name], path, errors);
    if (value === null) {
      if (__DEV__) errors.unvalued = findUnvalued(parameters.values(), params);
      throw createUnwritablePathError(`the path '${path}'`, errors, [path], params);
    }
    // An optional parameter without a value leaves no segment behind.
    if (value.length === 0) continue;
    taken.add(param.name);
    segments.push(value);
  }
  const filled = segments.join('/');
  return { path: syntax === null ? filled : syntax._writePath(pattern, filled), query: Object.fromEntries(Object.entries(params).filter(([key]) => !taken.has(key))) };
}

/**
 * Whether `instruction` is a path that names something: a string, or an object with a path, of which a segment is
 * left when the path is read as it is read for its instruction (`ViewportInstructionTree.create`). `instruction` is
 * what the prefix of the path left of it, and `parser` is the URL parser of the router.
 *
 * The parser takes the path out of the text: what comes before a query and a fragment, and in hash mode, for a text
 * that has a `#`, what comes after the first `#`. Then the dot segments of that path are resolved. So the empty
 * path, `.`, `./`, `settings/..` and `?page=2` name nothing, and in hash mode neither does `settings#`.
 *
 * Where an object has the values for the parameters of its path (`{ path, params }`), the path counts with those
 * values in it. A parameter that gets no value and needs none leaves no segment: `{ path: ':id?', params: {} }`
 * names nothing, and `{ path: ':id', params: { id: 'settings' } }` names `settings`. Without `params` the path
 * counts as it is written.
 *
 * An instruction that names a route by its route id or by its component is no path, and names nothing here.
 */
function namesSegment(instruction: NavigationInstruction, parser: IUrlParser): boolean {
  // The path of `text`, with its dot segments resolved.
  const read = (text: string): string => {
    const segments: string[] = [];
    for (const segment of parser.parse(text).path.split('/')) {
      if (segment === '..') {
        segments.pop();
      } else if (segment !== '.') {
        segments.push(segment);
      }
    }
    return segments.join('/');
  };

  let path: string;
  try {
    if (typeof instruction === 'string') {
      path = read(instruction);
    } else if (!isPathInstruction(instruction)) {
      return false;
    } else if (!Object.prototype.hasOwnProperty.call(instruction, 'params')) {
      path = read(instruction.path);
    } else {
      path = fillPath(instruction.path, instruction.params ?? emptyObject, read, null).path;
    }
  } catch {
    // The path cannot be read, or cannot be written with the values that it was given. That is an error of the
    // path wherever it starts, and it is raised where the path is read for its instruction.
    return false;
  }
  return path.split('/').some(segment => segment.length > 0);
}

/**
 * The routing context from which a call with `instructions`, given for `context`, is resolved: `context` itself, or
 * the routing context of the component that hosts `context`. `instructions` are the instructions of the call as
 * their prefixes left them.
 *
 * A page without child routes (`RouteContext._isLeaf`) can show nothing below itself, so a path that starts with a
 * name cannot mean a route of that page. Written in such a page, the path is resolved from the component that hosts
 * the page instead, where the name is a sibling page: `settings` is then what `../settings` is. Whoever asks gets
 * that reading: a navigation, a link for its href and for whether it is active, `isActive`, and a path generator.
 * It is decided once for a call, because the instructions of a call share one routing context.
 *
 * The caller asks only where two things hold (`RouteContext.createViewportInstructions`):
 *
 * - The call does not start with an instruction that names a route by its route id or by its component. The
 * routing context of such a call is the one in which that route is found, looked up from the page upward, and the
 * paths after that instruction are not read for this.
 * - No path selected a routing context itself, with `/` or `../`.
 *
 * Three more are tested here, in this order:
 *
 * - The routing context is that of a page without child routes. A routing context that is asked directly can be
 * handed a component in the place of one, which is resolved only when the instructions are created
 * (`ViewportInstructionTree.create`): that is no such page here, and its call is left as it is.
 * - That page is shown. A page that has been left keeps its own routing context: a late call from it must not start
 * to navigate.
 * - A path of the call names something (`namesSegment`). One that names nothing keeps meaning the page: the empty
 * path, `.`, `./`, and a path of which its dot segments or the values for its parameters leave nothing.
 *
 * A string that is only a query or only a fragment is not asked about by itself: it keeps the page that is shown,
 * which the caller has seen to before. Where its text is asked about, in an array or after `./`, it names nothing.
 *
 * A development build notes for its messages that the call was resolved from the hosting component
 * (`noteResolvedFromHost`). `prefixes` is that note: what stood before the path of each of the instructions.
 */
function contextToResolveFrom(context: IRouteContext, instructions: NavigationInstruction | readonly NavigationInstruction[], router: IRouter, prefixes: string[]): IRouteContext | null {
  const isResolvedFromHost = context._isLeaf
    && findNode(router.routeTree.root, context) !== null
    && (isArray(instructions) ? instructions : [instructions]).some(instruction => namesSegment(instruction, router.options._urlParser));
  if (!isResolvedFromHost) return context;
  if (__DEV__) noteResolvedFromHost(instructions, prefixes);
  return context.parent;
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
  /**
   * The viewports of the component of this context, in the order in which they registered.
   *
   * @internal
   */
  public readonly _childViewportAgents: ViewportAgent[] = [];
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
    validateEagerInstructions(instructionOrInstructions);
    return onResolve(
      this.createViewportInstructions(instructionOrInstructions, null, null, true),
      vit => {
        // A path is written as it is given, whether it names a route or not.
        if (__DEV__) warnOfRouteIdPaths(vit);
        // A string that is only a query or only a fragment is the page that is shown, which starts at the root.
        vit = this._router._withPage(vit);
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
        // The path of the instructions stands behind the paths of those routes, as it does for a link. The legacy
        // URL syntax writes all of them as one expression: behind a route, several instructions stand in parentheses.
        return options._urlParser.stringify(vit._toPath(parents), vit.queryParams, vit.fragment, true);
      }
    );
  }

  /**
   * Generates a path that is relative to the this context.
   *
   * Where the instructions are resolved in another context, the path is relative to that one: for a path that
   * starts with `../` or `/` the context that the prefix selects, and for a route id or a component that
   * a parent has, the context of that parent. A string that is only a query or only a fragment gives the path of
   * the page that is shown, from the root, with that query or fragment.
   *
   * In a page without child routes, a path that starts with a name is resolved in the context of the component that
   * hosts the page, so the generated path is relative to that context.
   */
  public generateRelativePath(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[]): string | Promise<string> {
    validateEagerInstructions(instructionOrInstructions);
    return onResolve(
      this.createViewportInstructions(instructionOrInstructions, null, null, true),
      // Note that even though this method is for generating relative paths, one can still generate a rooted path using this method.
      // For example, when instructions like `../sibling-route` is used and the parent of the current context is the root context.
      // In such cases, the upward crawl of context will happen, and thus the deciding factor will be if the ViewportInstructionTree
      // is created with the root context or not. Thus, instead of simply using `false`, the `isRoot` property of the vit context is
      // used while generating the URL.
      // The page that a string which is only a query or only a fragment stands for starts at the root as well.
      vit => {
        // A path is written as it is given, whether it names a route or not.
        if (__DEV__) warnOfRouteIdPaths(vit);
        return (vit = this._router._withPage(vit)).toUrl(true, this._router.options._urlParser, (vit.options.context as IRouteContext).isRoot);
      }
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
   *
   * Only a path has a prefix: a string, and the path of an object that holds
   * one (`{ path }`), which is read like the string. Any other instruction
   * names a route by its route id or by its component, and is handed on as it
   * stands: its route is looked up downstream, from the selected context
   * upward, and the context in which it is found becomes the context of the
   * tree.
   *
   * A path that starts with a name, with or without `./` before it, starts at
   * the routes of the given context. There is one exception: in a page
   * without child routes, while that page is shown, such a path starts at the
   * routes of the component that hosts the page, as it does with `../`. That
   * is decided once for the instructions of a call. It does not hold for a
   * call whose first instruction names a route or a component: the paths of
   * such a call start where that route is found.
   *
   * A string that is only a query (`?page=2`) or only a fragment (`#top`), and
   * an object whose path is one, names no route and selects no context. Its
   * instructions have no children: they stand for the page that is shown when
   * they are navigated to, with that query or fragment.
   *
   * The overload that can return a promise takes two more arguments.
   * `resolveLazyRoutes` says that the caller can wait: routes that are still
   * being resolved are waited for, a component that no known route has is
   * looked for behind the routes that are loaded on demand, and a route that
   * is not found is an error. Without it the instructions are returned at
   * once: nothing is waited for, nothing is loaded, and a route that is not
   * found, or cannot be told yet, is no error. Its instruction is left as it
   * is, for the navigation to look up, which looks among the routes of the
   * context of the instructions and no further: a target that may only be
   * found by waiting is best given to `load` itself. A route that is found and
   * cannot be shown is an error with or without waiting: its path does not
   * take the parameters (AUR3166), or its route id is written for a second route
   * (AUR3406).
   * `traverseChildren` is for a path that is generated: the children of an
   * instruction are looked up as well where the component above them has to be
   * loaded for it.
   */
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null): ViewportInstructionTree;
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null, traverseChildren: boolean, resolveLazyRoutes?: boolean): ViewportInstructionTree | Promise<ViewportInstructionTree>;
  /**
   * With `isCall`, which says that the instructions are created for a call of `load` (`warnOfKeysNotRead`).
   *
   * @internal
   */
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null, traverseChildren: boolean | undefined, resolveLazyRoutes: boolean | undefined, isCall: boolean): ViewportInstructionTree | Promise<ViewportInstructionTree>;
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null, traverseChildren?: boolean, resolveLazyRoutes?: boolean, isCall: boolean = false): ViewportInstructionTree | Promise<ViewportInstructionTree> {
    if (instructionOrInstructions instanceof ViewportInstructionTree) return instructionOrInstructions;

    // Whether a string is only a query or only a fragment, and so keeps the
    // page that is shown (`ViewportInstructionTree._keepsPage`), is told from
    // the string as its author wrote it. (`warnOfParentPrefix` in diagnostics.ts
    // tells the same of what follows a prefix, for its message.) So it is told here, before the
    // deployment base and the prefixes are taken off: `/?page=2`, `./?page=2`
    // and `../?page=2` name the route of a context, with a query. It is told of
    // one string by itself, and of the path of one object by itself: in an
    // array, each is the path that it reads as. And in hash mode the text
    // behind the first `#` of a string is the route, so a string with a `#` is
    // read there as any other string is, wherever the `#` stands.
    const alone = isArray(instructionOrInstructions) ? null : instructionOrInstructions;
    const object = isPathInstruction(alone) ? alone : null;
    const path = typeof alone === 'string' ? alone : object?.path ?? '';
    const useHash = this._router.options.useUrlFragmentHash;
    const isQuery = path.startsWith('?') && !(useHash && path.includes('#'));
    if (isQuery || path.startsWith('#') && !useHash) {
      // The page is kept as a whole, with what each of its viewports shows, so such an object names no viewport.
      if ((object?.viewport?.length ?? 0) > 0) throw createInvalidInstructionError(object, 'query-viewport');
      // In an array the path is read as any path is. That gives what it says
      // about the query and the fragment, together with what the caller adds
      // to them: the `queryParams` and `fragment` options, and the `params` of
      // an object, which go to the query of a path that has no segment for
      // them.
      const { options: $options, queryParams, fragment } = this.createViewportInstructions([object ?? { path }], options, null);
      // That call creates its instructions at once, as for a caller that
      // cannot wait, so it says nothing about a key of the object that is not
      // read (AUR3417). A development build tells a caller that can wait here,
      // as `ViewportInstructionTree.create` tells it about any other object;
      // the default for `resolveLazyRoutes` is the one of that function.
      if (__DEV__ && object !== null && (resolveLazyRoutes ?? traverseChildren === true)) warnOfKeysNotRead(object, this, isCall);
      const instructions = new ViewportInstructionTree($options, true, [], queryParams, fragment);
      instructions._keepsPage = { replacesQuery: isQuery, hasHistoryStrategy: options?.historyStrategy != null };
      return instructions;
    }

    let context: IRouteContext | null = (options?.context ?? this) as IRouteContext | null;
    // Development only: the context that the instructions are given for, and
    // what stands before the path of each of them. Both are gone from the
    // instructions once a prefix has selected a context, so the instructions
    // get a note of them (`ViewportInstructionTree._prefixes`).
    const givenContext = context;
    const prefixes: string[] = [];
    // Preserve the router's existing single-context behavior for an instruction
    // array. At most one run of parent prefixes traverses from that shared
    // context; after the tree has been rebased, later parent prefixes are
    // consumed without further traversal. A `/` prefix always selects application
    // root for the shared tree. Independently relative entries would require a
    // separate multi-viewport semantics decision.
    let hasRebasedContext = false;
    // Development only: the path whose run of parent prefixes is the one that
    // traverses, as it was written, and what the run leaves of it.
    let parentPrefixedPath = null as string | null;
    let parentPrefixedRest = '';
    // The first instruction of an array selects the shared context. Where it
    // names a route or a component, that is the context in which the route is
    // found, which is only known downstream: a path behind it has nothing to
    // select a context from.
    const first = isArray(instructionOrInstructions) ? instructionOrInstructions[0] : '';
    const contextIsLookedUp = first instanceof ViewportInstruction ? first._kind === InstructionKind.route : typeof first !== 'string' && !isPathInstruction(first);

    // Instructions are public, caller-owned values. Context normalization may
    // need to rewrite a path, so return replacement values instead of assigning
    // into the supplied array.
    const processedInstructions = !isArray(instructionOrInstructions)
      ? normalizeInstruction.call(this, instructionOrInstructions)
      : instructionOrInstructions.map(instruction => normalizeInstruction.call(this, instruction));

    // In a page without child routes, a path that starts with a name is resolved from the component that hosts
    // the page (`contextToResolveFrom`), unless the call names a route first or a prefix has selected a context.
    if (!contextIsLookedUp && !hasRebasedContext) context = contextToResolveFrom(context!, processedInstructions, this._router, prefixes);

    const routerOptions = this._router.options;
    const instructions = ViewportInstructionTree.create(
      processedInstructions,
      routerOptions,
      NavigationOptions.create(routerOptions, { ...options, context }),
      this.root,
      parentRoutePath,
      traverseChildren,
      resolveLazyRoutes,
      isCall,
    );
    if (__DEV__) {
      // The caller can name the given context by a component as well. The
      // note holds the routing context itself: a message counts from it.
      const written = { context: findGivenContext(givenContext, this), prefixes, followedPath: parentPrefixedPath, followedRest: parentPrefixedRest };
      if (isPromise(instructions)) {
        // The instructions are still on their way: a route that they name has
        // to be waited for. They get the note by a reaction of its own on
        // their promise. It is registered before the caller has the promise,
        // so it runs before any reaction of the caller. The promise itself is
        // returned: a promise that waits for the note would take one turn of
        // the microtask queue more than a production build takes, and another
        // navigation can start in that turn.
        // A rejection is the caller's, by the promise that it holds. The
        // second callback keeps it from being reported once more, as
        // unhandled, for the promise that `then` returns here.
        void instructions.then(tree => { tree._prefixes = written; }, noop);
      } else {
        instructions._prefixes = written;
      }
    }
    return instructions;

    // `isSplit` says that a query and a fragment are split off the path
    // downstream: off a scalar string, and off the path of an object.
    function normalizeInstruction(this: RouteContext, instr: NavigationInstruction, isSplit: boolean = typeof instructionOrInstructions === 'string'): NavigationInstruction {
      if (typeof instr !== 'string') {
        // The path of an object is read like a string, wherever the object
        // stands, and the object that was passed in stays as it is. What an
        // object has under `route` or `component` is a route id or a
        // component. Its text is never a path, with a prefix or without one:
        // it is handed on as it stands and looked up downstream, where a
        // prefix before a route id is still read (`_locateRoute`).
        if (isPathInstruction(instr)) return { ...instr, path: normalizeInstruction.call(this, instr.path, true) as string };
        if (__DEV__) prefixes.push('');
        return instr;
      }

      // Scalar strings may contain the configured deployment base. When that
      // base is `/`, removing it also removes the slash that selects the
      // application route context, so retain the semantic marker first.
      const hadRootPrefixBeforeBaseRemoval = instr.startsWith('/');
      let $instruction = this._locationMgr.removeBaseHref(instr);

      if (contextIsLookedUp) {
        // `./` keeps the context, here as anywhere. A prefix that selects
        // another one cannot be followed: it is a mistake, and is not dropped
        // silently.
        if ($instruction.startsWith('./')) $instruction = $instruction.slice(2);
        if (hadRootPrefixBeforeBaseRemoval || /^(?:\/|\.\.(?:\/|$))/.test($instruction)) {
          throw createPathPlaceError(instr, 'after-route');
        }
        if (__DEV__) prefixes.push('');
        return $instruction;
      }

      // These prefixes select route contexts; they are not a general URI
      // dot-segment algorithm. `/` always selects the application root. A run of
      // parent prefixes, also behind one `./`, selects parent contexts unless this
      // shared tree has already been rebased. A parent prefix is `..` followed by
      // `/`, by the end of the string, or (where they are split off) by `?` or `#`.
      // Otherwise `./` or no prefix keeps the current context. Route recognition
      // remains in the authoritative route pipeline after this lexical context
      // selection.
      if (hadRootPrefixBeforeBaseRemoval || $instruction.startsWith('/')) {
        context = this.root;
        hasRebasedContext = true;
        if ($instruction.startsWith('/')) {
          $instruction = $instruction.slice(1);
        }
        if (__DEV__) prefixes.push('/');
      } else {
        if (context == null) logAndThrow(new Error(getMessage(Events.rcNoContextStringComponent)), this._logger);
        let rest: string = $instruction.startsWith('./') ? $instruction.slice(2) : $instruction;
        // Select the parent context here, before the route tree schedules
        // updates for the current branch, also behind a `./`. Otherwise a
        // final `..` (also what path normalization leaves of the string `../`)
        // reaches the route tree as a component, after the viewport of the
        // current page was scheduled for a no-op update. The tree can only
        // cancel that update: the URL moves to the parent while the page
        // stays rendered and its unload hooks are skipped.
        // Consume every leading parent prefix even after traversal reaches
        // root. Leaking an excess `../` into the serialized URL would make
        // native/reloaded navigation disagree with intercepted navigation.
        // A prefix run traverses as a whole, or not at all once this shared
        // tree has been rebased, so decide that before the run rebases it.
        const traverse = !hasRebasedContext;
        let levels = 0;
        while (rest.startsWith('..') && (
          rest[2] === '/'
          || rest.length === 2
          // The URL parser splits a query and fragment off a scalar string
          // and off the path of an object only. In hash mode such a path that
          // contains `#` keeps a bare parent prefix in front of it: there the
          // text after the first `#` is the route.
          || (rest[2] === '?' || rest[2] === '#')
          && isSplit
          && !(this._router.options.useUrlFragmentHash && rest.includes('#'))
        )) {
          rest = rest.slice(rest[2] === '/' ? 3 : 2);
          ++levels;
          if (traverse) {
            context = context.parent ?? context;
            if (__DEV__) parentPrefixedPath = instr;
          }
          hasRebasedContext = true;
        }
        if (__DEV__) {
          prefixes.push('../'.repeat(levels));
          if (traverse && levels > 0) parentPrefixedRest = rest;
        }
        $instruction = rest;
      }
      return $instruction;
    }
  }

  /**
   * With `useEagerLoading`, where one recognizer has the routes of every context: the path under which the routes
   * of this context are registered there. That is the path of each route from the root down to this context, as it
   * was matched: a route above can have several paths. `null` at the root, and without `useEagerLoading`.
   *
   * @internal
   */
  public get _routePath(): string | null {
    return this._node?.pathFromRoot?.map(x => x.endpoint.route.path).join('/') ?? null;
  }

  /**
   * Looks up the route that `instruction` names by its route id or by its component: among the routes of this context,
   * then among those of each parent, nearest first. Returns the context in which the route is found, with the
   * instruction for its path (`RouteConfigContext._generateInstruction`). That context is where the navigation
   * happens, so everything above it stays as it is.
   *
   * A component is looked for in two passes. The first goes the whole way up and looks at the routes that are known.
   * Only when none of them has the component does a second pass start at this context again and go up, and that one
   * loads the routes that are loaded on demand as it goes: nothing is imported for a component that a route in
   * plain sight has.
   *
   * A text that names no route as it is written can be a route id with a prefix before it, a run of `./` and `../`
   * (`readRouteIdWithPrefix`). That form is deprecated, and still read: the route id is looked up in the same way,
   * starting at the context that the run leads to, one level up for each `../` and no further than the root. The
   * route that is found is the route of the instruction, as if the route id had been written alone and found there.
   * The answer says by which route id it was found (`LocatedRoute.idBehindPrefix`), for the warning of a
   * development build (AUR3418).
   *
   * With `resolveLazyRoutes` the caller can wait: routes that are still being resolved are waited for, routes are
   * loaded as said, and a route that is not found is an error (AUR3405). Without it the answer comes at once, from
   * what is known now, and is `null` where that does not tell. A context that still resolves its routes ends the
   * search then, because it may turn out to have the route.
   *
   * @internal
   */
  public _locateRoute(instruction: ViewportInstruction, parentRoutePath: string | null, traverseChildren: boolean, resolveLazyRoutes: boolean): MaybePromise<LocatedRoute | null> {
    if (!resolveLazyRoutes && instruction.component.type === NavigationInstructionType.Promise) return null;

    return onResolve(this.routeConfigContext._getTarget(instruction, traverseChildren), target => {
      // Whether a search has ended early: at a context that still resolves its routes, for a caller that cannot wait.
      let endedEarly = false;
      // Looks up `named` from `ctx` upward: what the instruction names, or the route id that its text has after a
      // prefix. A search that finds nothing goes on to the root. The messages count on that: the error below lists
      // every context from this one to the root as searched, and what a development build says about a route id
      // (`describeUnknownTarget`, `warnOfRouteIdWithPrefix` and `warnOfRouteOfParent` in diagnostics.ts) says that the
      // lookup continues to the parents.
      const search = (ctx: IRouteContext | null, named: string | CustomElementDefinition, load: boolean): MaybePromise<LocatedRoute | null> => {
        if (ctx === null) return null;
        const routes = ctx.routeConfigContext;
        if (!resolveLazyRoutes && routes.allResolved !== null) {
          endedEarly = true;
          return null;
        }
        return onResolve(routes.allResolved, () => onResolve(
          routes._generateInstruction(instruction, named, load, ctx === this && parentRoutePath !== null ? parentRoutePath : ctx._routePath, traverseChildren, resolveLazyRoutes),
          result => result === null ? search(ctx.parent, named, load) : { context: ctx, result },
        ));
      };
      // Looks up the route id that `text` has after a prefix, where it has one. The text as it is written comes
      // first: a search for it that ended early has not told that it names no route, so nothing is looked up then.
      const searchAfterPrefix = (text: string): MaybePromise<LocatedRoute | null> => {
        const withPrefix = endedEarly ? null : readRouteIdWithPrefix(text);
        if (withPrefix === null) return null;
        // The context that the prefix leads to: one level up for each `../`, and no further than the root.
        const above = (ctx: IRouteContext, levels: number): IRouteContext => levels > 0 && ctx.parent !== null ? above(ctx.parent, levels - 1) : ctx;
        return onResolve(
          search(above(this, withPrefix.up), withPrefix.id, false),
          located => located === null ? null : { ...located, idBehindPrefix: withPrefix.id },
        );
      };

      return onResolve(search(this, target, false), located => {
        if (located !== null) return located;
        // An id is part of the configuration of a route, so nothing is loaded for one: what is left for a text is
        // the route id that it has after a prefix. A component can be behind a route that is loaded on demand, and
        // a caller that can wait has those routes loaded.
        const further = typeof target === 'string' ? searchAfterPrefix(target) : resolveLazyRoutes ? search(this, target, true) : null;
        return onResolve(further, $located => {
          if ($located === null && resolveLazyRoutes) throw createUnknownTargetError(instruction, target, [...this.routeConfigContext.path].reverse(), TargetRole.first, this._router);
          return $located;
        });
      });
    });
  }

  /**
   * Looks up the route that `instruction` names by its route id or by its component among the routes of this context
   * alone (`RouteConfigContext._resolveInstruction`). That is where everything is looked up that is not the first
   * target of a call.
   *
   * @internal
   */
  public _resolveInstruction(instruction: ViewportInstruction, parentRoutePath: string | null, traverseChildren: boolean, resolveLazyRoutes: boolean, role: TargetRole): MaybePromise<PathGenerationResult | null> {
    return this.routeConfigContext._resolveInstruction(instruction, parentRoutePath ?? this._routePath, traverseChildren, resolveLazyRoutes, role, this._router);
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
  /** @internal */ public readonly _idSource: RouteIdSource;
  /** @internal */ public _config: RouteConfig | null = null;
  /** @internal */ private _promise: Promise<RouteConfig> | null = null;

  public constructor(
    config: IChildRouteConfig,
    /** @internal */ private readonly _load: () => RouteConfig | Promise<RouteConfig>,
    /** @internal */ private readonly _onLoad: (config: RouteConfig) => void,
  ) {
    this.path = ensureArrayOfStrings(config.path!);
    this.id = config.id ?? ensureString(this.path);
    // Whatever id the component declares is not known before the component is loaded.
    this._idSource = config.id != null ? RouteIdSource.route : RouteIdSource.path;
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
  /**
   * How many routes this context has added to `_recognizer`. With `useEagerLoading` one recognizer has the routes
   * of every context, and the root counts for all of them (`_routesAdded`).
   *
   * @internal
   */
  private _added: number = 0;
  /**
   * How many routes `_recognizer` has got so far. Whoever keeps what a path names among the routes of this context
   * (`_ask`) keeps this number with it: the answer holds for as long as the number does.
   *
   * @internal
   */
  public get _routesAdded(): number {
    return (this._options.useEagerLoading ? this.root : this)._added;
  }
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
            // So is an id that the component declares. Whatever named the route by the id that it had until now
            // has to find it afterwards as well: a link, for one, is there before and after.
            if (rdConfig.id !== lazy.id) {
              (rdConfig as Writable<RouteConfig>)._idBeforeLoad = lazy.id;
              // The last parameter is the route id as source writes it, without the quotes that the text has around it.
              if (__DEV__) this._logger.warn(getMessage(Events.rcLazyRouteIdChanged, lazy.path[0], this._friendlyPath, lazy.id, rdConfig.id, asSource(rdConfig.id).slice(1, -1)));
            }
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

    // A development build compares the route ids with the route paths once all of the routes are known. A route
    // whose module is still on its way is known when that module is there.
    if (__DEV__ && allPromises.length === 0) warnOfRouteIdsAsRoutePaths(this, this._logger);

    if (allPromises.length > 0) {
      this._allResolved = Promise.all(allPromises)
        .then(() => {
          if (__DEV__) warnOfRouteIdsAsRoutePaths(this, this._logger);
          return this._options.useEagerLoading ? this._eagerLoadChildRouteConfigContext() : void 0;
        })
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
    ++(this._options.useEagerLoading ? this.root : this)._added;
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

  /**
   * What `instruction`, which names a route or a component, is looked up by: a route id, or the definition
   * of the component. A component that is a module to import gives its definition when the module has arrived.
   *
   * @internal
   */
  public _getTarget(instruction: ViewportInstruction, generating: boolean): MaybePromise<string | CustomElementDefinition> {
    const component = instruction.component as ITypedNavigationInstruction_T;
    const type = component.type;
    if (type === NavigationInstructionType.string) return component.value;
    // A navigation strategy picks the component of a route while that route is matched. It names no route itself.
    const isStrategy = type === NavigationInstructionType.NavigationStrategy;
    // A path is generated from the routes that are configured, for a component that is at hand: not for a module
    // that is still to be imported.
    if (generating && (isStrategy || type === NavigationInstructionType.Promise)) throw new Error(getMessage(Events.rcEagerPathGenerationFailed, instruction, emptyArray));
    // The strategy is what the error quotes: the object that held it is not at hand here.
    if (isStrategy) throw createInvalidInstructionError(component.value, 'strategy');
    return (resolveCustomElementDefinition(component.value as Routeable, this) as [ITypedNavigationInstruction_Component, CustomElementDefinition | Promise<CustomElementDefinition>])[1];
  }

  /**
   * Looks up the route that `instruction` names by its route id or by its component among the routes of this context,
   * and nowhere else, and creates the instruction for the path of that route (`_generateInstruction`). This is the
   * lookup for everything but the first target of a call, which `RouteContext._locateRoute` looks up further: `role`
   * says what `instruction` is in its call.
   *
   * With `resolveLazyRoutes` the caller can wait: routes that are still being resolved are waited for, a component
   * that no known route has is looked for behind the routes that are loaded on demand, and a route that is not found
   * is an error (AUR3405). Without it the answer comes at once, from what is known now, and is `null` where that
   * does not tell.
   *
   * `router` is the router of the routing context that asks. The message of the error needs it where the
   * instruction is the first of a call (`createUnknownTargetError`), and a child is looked up without it.
   *
   * @internal
   */
  public _resolveInstruction(instruction: ViewportInstruction, parentRoutePath: string | null, traverseChildren: boolean, resolveLazyRoutes: boolean, role: TargetRole, router: IRouter | null = null): MaybePromise<PathGenerationResult | null> {
    if (!resolveLazyRoutes && (instruction.component.type === NavigationInstructionType.Promise || this._allResolved !== null)) return null;

    return onResolve(this._getTarget(instruction, traverseChildren), target => onResolve(this._allResolved, () => onResolve(
      this._generateInstruction(instruction, target, resolveLazyRoutes, parentRoutePath, traverseChildren, resolveLazyRoutes),
      result => {
        if (result === null && resolveLazyRoutes) throw createUnknownTargetError(instruction, target, [this], role, router);
        return result;
      },
    )));
  }

  /**
   * Creates the instruction for the route that `target` names among the routes of this context: a route id,
   * or the definition of the component of one. `instruction` is what named the route: it has the parameters for the
   * path, and what is to be loaded below the route. Returns `null` when this context has no such route.
   *
   * A component can also be behind a route that is loaded on demand. With `load`, such routes are loaded for it,
   * but only when no route that is known has the component.
   *
   * The path of the route is written with the parameters of `instruction`. That no path of the route takes them is
   * an error (AUR3166), and never a reason to read the instruction as something else.
   *
   * The children of `instruction` are looked up among the routes of the route (`_generateChildrenInstructions`).
   *
   * @internal
   */
  public _generateInstruction(instruction: ViewportInstruction, target: string | CustomElementDefinition, load: boolean, parentRoutePath: string | null, traverseChildren: boolean, resolveLazyRoutes: boolean): MaybePromise<PathGenerationResult | null> {
    return onResolve(this._findPaths(target, load), paths => {
      if (paths === null) return null;

      parentRoutePath = this._getParentRoutePath(parentRoutePath);
      const errors: PathErrors = { reasons: [], missing: [] };
      const result = this._generatePathOf(paths, parentRoutePath, instruction.params ?? emptyObject, errors);
      if (result === null) throw createUnwritablePathError(typeof target === 'string' ? `the route '${target}'` : `the route of '${target.name}'`, errors, paths, instruction.params);
      return this._createPathGenerationResult(instruction, result, this._generateChildrenInstructions(instruction, result.endpoint, parentRoutePath, traverseChildren, resolveLazyRoutes));
    });
  }

  /**
   * The paths of the route that `target` names among the routes of this context, or `null` when none of them is
   * that route. `target` is a route id, or the definition of the component of one.
   *
   * With `load`, a component that no known route has is looked for behind the routes that are loaded on demand,
   * which loads all of them. A route id needs no loading: a route has it from its configuration.
   *
   * @internal
   */
  private _findPaths(target: string | CustomElementDefinition, load: false): string[] | null;
  /** @internal */
  private _findPaths(target: string | CustomElementDefinition, load: boolean): MaybePromise<string[] | null>;
  /** @internal */
  private _findPaths(target: string | CustomElementDefinition, load: boolean): MaybePromise<string[] | null> {
    const routes = typeof target === 'string'
      ? this._findById(target)
      // The route of a navigation strategy has no component to compare with: the strategy picks one while the
      // route is matched. Asked for it before that, the route throws.
      : this.childRoutes.filter((x): x is RouteConfig => x instanceof RouteConfig && !x._isNavigationStrategy && x.component === target.Type);
    if (routes.length > 0) return routes.flatMap(x => x.path);
    if (!load || typeof target === 'string') return null;

    const lazies = this.childRoutes.filter((x): x is LazyRoute => x instanceof LazyRoute);
    // `_onLoad` replaces each loaded `LazyRoute` entry with its `RouteConfig`; failed ones remain,
    // so the retry must not load again or it would loop.
    return lazies.length === 0 ? null : resolveLazyRoutesThen(lazies, () => this._findPaths(target, false));
  }

  /**
   * The routes of this context that `id` names.
   *
   * A route id that is written wins over the same text as the first route path of another route. Written on two
   * routes it names neither (AUR3406), with one exception: the routes of one component that all have the route id
   * which that component declares are one route with several paths, as the component would be with several paths of
   * its own. A route that was loaded on demand also answers to the route id that it had before
   * (`RouteConfig._idBeforeLoad`), where no route has that route id written.
   *
   * @internal
   */
  private _findById(id: string): (RouteConfig | LazyRoute)[] {
    const routes = this.childRoutes.filter((x): x is RouteConfig | LazyRoute => !(x instanceof Promise));
    const written = routes.filter(x => x._idSource !== RouteIdSource.path && x.id === id);
    if (written.length === 0) return routes.filter(x => x.id === id || x instanceof RouteConfig && x._idBeforeLoad === id);

    const [first, second] = written;
    if (second !== void 0 && !written.every(x => x instanceof RouteConfig && x._idSource === RouteIdSource.component && x.component === (first as RouteConfig).component)) {
      // The two routes are named by their first route paths. A production build prints its parameters with a colon
      // between them, and a route path can have one, so each of the two is a parameter in its own quotes there.
      const routePaths = [`'${first.path[0]}'`, `'${second.path[0]}'`];
      throw new RouteTargetError(getMessage(Events.instrDuplicateRouteId, id, this._friendlyPath, ...(__DEV__ ? [routePaths.join(' and ')] : routePaths)));
    }
    return written;
  }

  /**
   * With `useEagerLoading`, the path under which the routes of this context are registered with the recognizer,
   * which all contexts share then: `parentRoutePath` where the caller knows it, and else the first route path of the
   * route of this context that is not empty (`''` at the root, `null` where there is none). `null` without
   * `useEagerLoading`.
   *
   * @internal
   */
  private _getParentRoutePath(parentRoutePath: string | null): string | null {
    if (!this._options.useEagerLoading) return null;
    return parentRoutePath ?? (this.isRoot ? '' : this.config.path.find(p => p.length) ?? null);
  }

  /**
   * Looks up what a string of a configuration names among the routes of this context, where that string can be a
   * route id: what the `default` of a viewport names, and a segment of the legacy URL syntax. Returns the
   * instruction for the path of the route, or `null` when the context has no route with that route id. Unlike what an
   * application names a route by (`_generateInstruction`), such a string can be a path as well: it is `null` too
   * when no path of the route takes the parameters, and the caller goes on to read the string as a path.
   *
   * The `default` of a viewport can also be a component. Its route is looked up likewise, and with
   * `resolveLazyRoutes` behind the routes that are loaded on demand. A component has no other reading, so for it
   * a route that is missing, or that does not take the parameters, is an error (AUR3166). The exception is a
   * call without `resolveLazyRoutes` for a component that no known route has, where this context has routes that are
   * loaded on demand: one of them can still have it, and the answer is `null`.
   *
   * @internal
   */
  public _generateViewportInstruction(instruction: { component: RouteConfig; params: Params }, parentRoutePath: string | null): PathGenerationResult;
  /** @internal */
  public _generateViewportInstruction(instruction: { component: string; params: Params }, parentRoutePath: string | null): PathGenerationResult | null;
  /** @internal */
  public _generateViewportInstruction(instruction: NavigationInstruction | EagerInstruction | IExtendedViewportInstruction, parentRoutePath: string | null): MaybePromise<PathGenerationResult | null>;
  /** @internal */
  public _generateViewportInstruction(instruction: NavigationInstruction | EagerInstruction | IExtendedViewportInstruction, parentRoutePath: string | null, resolveLazyRoutes: boolean): MaybePromise<PathGenerationResult | null>;
  /** @internal */
  public _generateViewportInstruction(instruction: NavigationInstruction | EagerInstruction | IExtendedViewportInstruction, parentRoutePath: string | null, resolveLazyRoutes: boolean = false): MaybePromise<PathGenerationResult | null> {
    if (!isEagerInstruction(instruction)) return null;
    parentRoutePath = this._getParentRoutePath(parentRoutePath);

    const generate = (paths: string[], throwError: boolean): MaybePromise<PathGenerationResult | null> => {
      const errors: PathErrors = { reasons: [], missing: [] };
      const result = this._generatePathOf(paths, parentRoutePath, instruction.params, errors);
      if (result === null) {
        if (throwError) throw new Error(getMessage(Events.rcEagerPathGenerationFailed, instruction, errors.reasons));
        if (__DEV__) debug(this._logger, Events.rcEagerPathGenerationFailed, instruction, errors.reasons);
        return null;
      }
      // What is below the instruction is resolved where its route node is created.
      return this._createPathGenerationResult(instruction, result, { instructions: (instruction as IViewportInstruction).children, query: emptyObject });
    };

    const component = instruction.component;
    if (component instanceof RouteConfig) return generate(component.path, true);

    const id = typeof component === 'string'
      ? component
      : (component as ITypedNavigationInstruction_string).type === NavigationInstructionType.string
        ? (component as ITypedNavigationInstruction_string).value
        : null;
    if (id !== null) {
      const paths = this._findPaths(id, false);
      return paths === null ? null : generate(paths, false);
    }

    // as the component is ensured not to be a promise in here, the resolution should also be synchronous
    const ced = (resolveCustomElementDefinition(component, this) as [ITypedNavigationInstruction_Component, CustomElementDefinition])[1];
    return onResolve(this._findPaths(ced, resolveLazyRoutes), paths => {
      // The custom element type of a lazy route is unknown until its module is loaded.
      // Type discovery is opt-in: without it, a route that is not loaded can still turn out to have the component.
      if (paths === null && !resolveLazyRoutes && this.childRoutes.some(x => x instanceof LazyRoute)) return null;
      return generate(paths ?? [], true);
    });
  }

  /**
   * Writes the path of a route with the values of `params` in the place of its parameters: of several `paths`, the
   * one that takes most of them. Returns `null`, with the reason for each path added to `errors`, when none of the
   * paths can be written (`_generatePath`).
   *
   * @internal
   */
  private _generatePathOf(paths: string[], parentRoutePath: string | null, params: Params, errors: PathErrors): EagerResolutionResult | null {
    let result: EagerResolutionResult | null = null;
    let maxScore = 0;
    for (const path of paths) {
      const res = this._generatePath(path, parentRoutePath, params, errors);
      if (res === null) continue;
      const score = Object.keys(res.consumed).length;
      // Of two paths that take the same number of parameters, the first stays.
      if (result === null || score > maxScore) {
        result = res;
        maxScore = score;
      }
    }
    return result;
  }

  /**
   * Writes one path of a route with the values of `params` in the place of its parameters. What the path does not
   * take of `params` is returned as the query.
   * Returns `null`, with the reason added to `errors`, when the path cannot be written: no route is registered for
   * it (below `parentRoutePath`, with `useEagerLoading`), or a parameter has no value that can be written
   * (`writeParameter`).
   *
   * @internal
   */
  private _generatePath(path: string, parentRoutePath: string | null, params: Params, errors: PathErrors): EagerResolutionResult | null {
    const endpoint = this._recognizer.getEndpoint((parentRoutePath?.length ?? 0) > 0 ? `${parentRoutePath}/${path}` : path);
    if (endpoint === null) {
      errors.reasons.push(`No endpoint found for the path: '${path}'.`);
      return null;
    }
    // The path as it is configured, for the reasons: below, the values take the place of its parameters.
    const configured = path;
    const consumed: Params = Object.create(null);
    for (const param of endpoint.params) {
      const key = param.name;
      const value = writeParameter(param, params[key], configured, errors);
      if (value === null) {
        if (__DEV__) errors.unvalued ??= findUnvalued(endpoint.params, params);
        return null;
      }
      // RecognizedRoute decodes its parameters. Give it what goes into the path: a raw value is decoded once too
      // often ('100%' throws).
      if (value.length > 0) consumed[key] = value;

      // The value takes the place of the whole segment of the parameter: of its name and, behind the name, of a
      // constraint and of the mark of an optional parameter.
      const name = param.isStar ? `*${key}` : `:${key}`;
      path = path.split('/').map(x => x === name || !param.isStar && (x === `${name}?` || x.startsWith(`${name}{{`)) ? value : x).join('/');
    }
    const consumedKeys = Object.keys(consumed);
    const query = Object.fromEntries(Object.entries(params).filter(([key]) => !consumedKeys.includes(key)));
    return { path: path.replace(/\/\//g, '/'), endpoint, consumed, query };
  }

  /**
   * The instructions for the children of `instruction`, with the parameters that their paths do not take.
   * `instruction` names the route of `endpoint` in this context, and its children are looked up among the routes of
   * that route and nowhere else: not among the routes of this context, and not above it. A child that names none of
   * those routes is an error where the caller can wait (`resolveLazyRoutes`), and else stays as it is, for the
   * navigation to look up (`_resolveInstruction`). Their own children follow in the same way.
   *
   * The routes of a route are those of its component, so they are only known with the component. For a path that
   * is generated (`traverseChildren`), a component that is loaded on demand is loaded for this. Anything else looks
   * the children up where that needs nothing which a navigation would bring: the component is there, and it does
   * not configure its routes in a hook of its instance. Where it is not so, the children are returned as they are,
   * and are looked up when the navigation has created their parent (`createAndAppendNodes`).
   *
   * @internal
   */
  private _generateChildrenInstructions(instruction: ViewportInstruction, endpoint: Endpoint<RouteTableEntry>, parentRoutePath: string | null, traverseChildren: boolean, resolveLazyRoutes: boolean): MaybePromise<ChildrenGenerationResult> {
    const children = instruction.children;
    const asGiven: ChildrenGenerationResult = { instructions: children, query: emptyObject };
    if (children.length === 0) return asGiven;

    const handler = endpoint.route.handler;
    const config = handler instanceof LazyRoute ? traverseChildren ? handler._resolve() : handler._config : handler;
    // A module that is on its way is only waited for by a caller that can wait.
    if (config === null || !resolveLazyRoutes && isPromise(config)) return asGiven;

    return onResolve(config, $config => {
      // A redirect has its children below the route that it leads to, and a navigation strategy picks its
      // component while the navigation matches the route.
      if (!traverseChildren && ($config.redirectTo !== null || $config._isNavigationStrategy)) return asGiven;

      const component = $config.component;
      const definition = CustomElement.isType(component) ? CustomElement.getDefinition(component) : resolveCustomElementDefinition(component, this)[1] as CustomElementDefinition;
      return onResolve(
        RouteConfigContext.getOrCreate($config, definition, null, this.config, this, this._rootContainer, this._options),
        routes => {
          if (!traverseChildren && !routes._childRoutesConfigured) return asGiven;

          // With `useEagerLoading` the routes of the route are registered under its path.
          const routePath = parentRoutePath !== null && parentRoutePath.length > 0 ? `${parentRoutePath}/${endpoint.route.path}` : endpoint.route.path;
          const instructions = children.slice();
          let query: Record<string, string | string[]> = Object.create(null);
          return onResolve(
            onResolveAll(...children.map((child, i) => child._kind !== InstructionKind.route || child.recognizedRoute !== null
              // What is no name of a route is resolved where its route node is created, like the rest of a path.
              ? void 0
              : onResolve(
                routes._resolveInstruction(child, routePath, traverseChildren, resolveLazyRoutes, TargetRole.child),
                result => {
                  // Without a result the child stays as it is, for the navigation to look up.
                  if (result === null) return;
                  instructions[i] = result.vi;
                  query = mergeQueryParams(query, result.query);
                },
              ))),
            () => ({ instructions, query }),
          );
        },
      );
    });
  }

  /**
   * Creates the instruction for the route that `instruction` names in this context, from the path that was written
   * for it (`result`). `children` are the instructions for what is below it, with the parameters that their paths
   * do not take.
   *
   * @internal
   */
  private _createPathGenerationResult(instruction: EagerInstruction | ViewportInstruction, result: EagerResolutionResult, children: MaybePromise<ChildrenGenerationResult>): PathGenerationResult | Promise<PathGenerationResult> {
    return onResolve(children, ({ instructions, query }) => ({
      vi: ViewportInstruction.create({
        recognizedRoute: new $RecognizedRoute(new RecognizedRoute(result.endpoint, result.path, result.consumed), null),
        component: result.path,
        children: instructions,
        viewport: (instruction as IViewportInstruction).viewport,
        open: (instruction as IExtendedViewportInstruction).open,
        close: (instruction as IExtendedViewportInstruction).close,
      }),
      query: mergeQueryParams(result.query as Record<string, string | string[]>, query),
    }));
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

    return results!.map(toRecognizedRoute);
  }

  /**
   * What `path` names among the routes of this context, as `recognize` tells it, for whoever asks without
   * navigating: whether a link is active, for one.
   *
   * The recognizer keeps every answer of `recognize` for as long as its routes stay the same, which suits the paths
   * that an application navigates to. A question like this comes for every path that an application has a link to,
   * and a list can have a link in each row. So the recognizer is asked without keeping the answer, and whoever asks
   * again and again keeps the answer with what it asks for (`_routesAdded`).
   *
   * @internal
   */
  public _ask(path: string): $RecognizedRoute[] | null {
    return this._recognizer.recognizeUncached(path)?.map(toRecognizedRoute) ?? null;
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

/** A route that the recognizer found for a path, together with what that route leaves of the path. */
function toRecognizedRoute(route: RecognizedRoute<RouteTableEntry>): $RecognizedRoute {
  return new $RecognizedRoute(route, Reflect.has(route.params, RESIDUE) ? (route.params[RESIDUE] ?? null) : null);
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
