import {
  emptyArray,
  emptyObject,
  type ILogger,
  isArray,
  isPromise,
  onResolve,
  onResolveAll,
  Writable,
} from '@aurelia/kernel';
import {
  ConfigurableRoute,
  Endpoint,
  RecognizedRoute,
  RESIDUE,
} from '@aurelia/route-recognizer';
import {
  CustomElementDefinition,
} from '@aurelia/runtime-html';
import {
  InstructionKind,
  ITypedNavigationInstruction_Component,
  ITypedNavigationInstruction_ResolvedComponent,
  ITypedNavigationInstruction_string,
  NavigationInstructionType,
  Params,
  ViewportInstruction,
  ViewportInstructionTree,
  defaultViewportName,
} from './instructions';
import {
  $RecognizedRoute,
  LazyRoute,
  TargetRole,
  type IRouteConfigContext,
  type IRouteContext,
  type PathGenerationResult,
  type RouteTableEntry,
} from './route-context';
import {
  emptyQuery,
  IRouter,
  UnknownRouteError,
  warnOnce,
} from './router';
import {
  type ILegacyUrlSyntax,
  type NavigationOptions,
} from './options';
import {
  andList,
  asSource,
  describeValue,
  mergeURLSearchParams,
  objectSpellings,
  pathSpellings,
  pathWithParamsSpellings,
  placeholderValues,
  requiredParameters,
  routeSpellings,
  withoutOptionalParameters,
} from './util';
import {
  State,
  type ViewportAgent,
  ViewportRequest,
} from './viewport-agent';
import { resolveCustomElementDefinition, resolveRouteConfiguration, RouteConfig, RouteIdSource } from './route';
import { Events, getMessage } from './events';

export interface IRouteNodeInitializationOptions {
  path: string;
  finalPath: string;
  context: IRouteContext;
  /** Can only be `null` for the composition root */
  instruction: ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent> | null;
  params?: Params;
  queryParams?: Readonly<URLSearchParams>;
  fragment?: string | null;
  data?: Record<string, unknown>;
  _viewport?: string | null;
  title?: string | ((node: RouteNode) => string | null) | null;
  component: CustomElementDefinition;
  children?: RouteNode[];
  residue?: ViewportInstruction[];
  originalInstruction?: ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent> | null;
}

export class RouteNode {
  /** @internal */ public _tree!: RouteTree;
  /** @internal */ public _version: number = 1;
  /**
   * Whether the address carries the route of this node. It is decided among the children of the parent node, when
   * the instructions of the tree are finalized.
   *
   * @internal
   */
  public _written: Written = Written.no;

  public get root(): RouteNode {
    return this._tree.root;
  }

  /** @internal */
  private _isInstructionsFinalized: boolean = false;
  public get isInstructionsFinalized(): boolean { return this._isInstructionsFinalized; }
  public readonly children: RouteNode[] = [];
  public readonly pathFromRoot: RecognizedRoute<RouteTableEntry>[] | null = null;

  private constructor(
    /**
     * The original configured path pattern that was matched.
     */
    public readonly path: string,
    /**
     * If one or more redirects have occurred, then this is the final path match, in all other cases this is identical to `path`
     */
    public readonly finalPath: string,
    /**
     * The `RouteContext` associated with this route.
     *
     * Child route components will be created by this context.
     *
     * Viewports that live underneath the component associated with this route, will be registered to this context.
     */
    public readonly context: IRouteContext,
    /** @internal */
    public readonly _originalInstruction: ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent> | null,
    /** Can only be `null` for the composition root */
    public readonly instruction: ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent> | null,
    public readonly params: Readonly<Params>,
    public readonly queryParams: Readonly<URLSearchParams>,
    public readonly fragment: string | null,
    public readonly data: Readonly<Record<string, unknown>>,
    /**
     * The viewport is always `null` for the root `RouteNode`.
     *
     * NOTE: It might make sense to have a `null` viewport mean other things as well (such as, don't load this component)
     * but that is currently not a deliberately implemented feature and we might want to explicitly validate against it
     * if we decide not to implement that.
     *
     * This is used simply on metadata level. Hence hiding it from the public API.
     * If need be, we can expose it later.
     *
     * @internal
     */
    public readonly _viewport: string | null,
    /** This route node's title part. */
    public title: string | ((node: RouteNode) => string | null) | null,
    public readonly component: CustomElementDefinition,
    /**
     * Not-yet-resolved viewport instructions.
     *
     * Instructions need an `IRouteContext` to be resolved into complete `RouteNode`s.
     *
     * Resolved instructions are removed from this array, such that a `RouteNode` can be considered
     * "fully resolved" when it has `residue.length === 0` and `children.length >= 0`
     */
    public readonly residue: ViewportInstruction[],
  ) {
    this._originalInstruction ??= instruction;
    if (context.options.useEagerLoading) {
      const pathFromRoot: RecognizedRoute<RouteTableEntry>[] = [];

      // eslint-disable-next-line @typescript-eslint/no-this-alias
      let cur: RouteNode | null = this;
      while (cur !== null) {
        const route = cur.instruction?.recognizedRoute?.route ?? null;
        if (route === null) break;

        pathFromRoot.unshift(route);
        cur = cur.context.parent?.node ?? null;
      }
      this.pathFromRoot = pathFromRoot.length > 0 ? pathFromRoot : null;
    }
  }

  public static create(input: IRouteNodeInitializationOptions): RouteNode {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { [RESIDUE]: _, ...params } = input.params ?? {};
    return new RouteNode(
      /*        path */input.path,
      /*   finalPath */input.finalPath,
      /*     context */input.context,
      /* originalIns */input.originalInstruction ?? input.instruction,
      /* instruction */input.instruction,
      /*      params */Object.freeze(params),
      /* queryParams */input.queryParams ?? emptyQuery,
      /*    fragment */input.fragment ?? null,
      /*        data */Object.freeze(input.data ?? emptyObject),
      /*    viewport */input._viewport ?? null,
      /*       title */input.title ?? null,
      /*   component */input.component,
      /*     residue */input.residue ?? [],
    );
  }

  public contains(instructions: ViewportInstructionTree, matchEndpoint: boolean = false): boolean {
    if (this.context.routeConfigContext === (instructions.options.context as IRouteContext).routeConfigContext) {
      const nodeChildren = this.children;
      const instructionChildren = instructions.children;
      for (let i = 0, ii = nodeChildren.length; i < ii; ++i) {
        for (let j = 0, jj = instructionChildren.length; j < jj; ++j) {
          const instructionChild = instructionChildren[j];
          const instructionEndpoint = matchEndpoint ? instructionChild.recognizedRoute?.route.endpoint : null;
          const nodeChild = nodeChildren[i + j] ?? null;
          const instruction = nodeChild !== null
            ? nodeChild.isInstructionsFinalized ? nodeChild.instruction : nodeChild._originalInstruction
            : null;
          const childEndpoint = instruction?.recognizedRoute?.route.endpoint;
          if (i + j < ii
            && (
              (instructionEndpoint?.equalsOrResidual(childEndpoint) ?? false)
              || (instruction?.contains(instructionChild) ?? false)
            )
          ) {
            if (j + 1 === jj) {
              return true;
            }
          } else {
            break;
          }
        }
      }
    }

    return this.children.some(function (x) {
      return x.contains(instructions, matchEndpoint);
    });
  }

  /** @internal */
  public _appendChild(child: RouteNode): void {
    this.children.push(child);
    child._setTree(this._tree);
  }

  /** @internal */
  public _clearChildren(): void {
    for (const c of this.children) {
      c._clearChildren();
      c.context.vpa._cancelUpdate(null);
    }
    this.children.length = 0;
  }

  public getTitle(separator: string): string | null {
    const titleParts = [
      ...this.children.map(x => x.getTitle(separator)),
      typeof this.title === 'function' ? this.title.call(void 0, this) : this.title,
    ].filter(x => x !== null);
    return titleParts.length === 0 ? null : titleParts.join(separator);
  }

  /**
   * The path of the routes from the root down to this node, each written as an address writes a route: its path,
   * without a viewport name. For a route that the address leaves out, such as the second of two sibling viewports,
   * this is the path that opens the route by itself, and no part of the address.
   */
  public computeAbsolutePath(): string {
    if (this.context.routeConfigContext.isRoot) {
      return '';
    }
    const parentPath = this.context.parent!.node.computeAbsolutePath();
    const thisPath = ownText(this);
    return parentPath.length > 0
      ? thisPath.length > 0
        ? `${parentPath}/${thisPath}`
        : parentPath
      : thisPath;
  }

  /** @internal */
  public _setTree(tree: RouteTree): void {
    this._tree = tree;
    for (const child of this.children) {
      child._setTree(tree);
    }
  }

  /** @internal */
  public _finalizeInstruction(): ViewportInstruction {
    this._isInstructionsFinalized = true;
    const children = finalizeChildren(this);
    const instruction = this.instruction!._clone();
    instruction.children.splice(0, instruction.children.length, ...children);
    return (this as Writable<this>).instruction = instruction;
  }

  /** @internal */
  public _clone(): RouteNode {
    const clone = new RouteNode(
      this.path,
      this.finalPath,
      this.context,
      this._originalInstruction,
      this.instruction,
      this.params,      // as this is frozen, it's safe to share
      this.queryParams, // as this is frozen, it's safe to share
      this.fragment,
      this.data,        // as this is frozen, it's safe to share
      this._viewport,
      this.title,
      this.component,
      [...this.residue],
    );
    const children = this.children;
    const len = children.length;
    for (let i = 0; i < len; ++i) {
      clone.children.push(children[i]._clone());
    }
    clone._version = this._version + 1;
    if (clone.context.node === this) {
      clone.context.node = clone;
    }
    return clone;
  }

  /**
   * @internal
   * @deprecated Will be removed in the next major version.
   */
  private _combinedParams: Params | null = null;
  /**
   * @internal
   * @deprecated Will be removed in the next major version.
   */
  public _getParams(combineQuery: boolean): Params {
    if (!combineQuery) return this.params;
    // the params are configured and hence have a higher priority than the query parameters
    if (this._combinedParams !== null) return this._combinedParams;
    const combinedParams: Record<string, string | string[]> = Object.create(null);
    for (const [key, value] of this.queryParams.entries()) {
      if (value == null) continue;
      if (combinedParams[key] == null) {
        combinedParams[key] = value;
      } else {
        const values: string | string[] = combinedParams[key]!;
        combinedParams[key] = [...(isArray(values) ? values : [values]), ...(isArray(value) ? value : [value])];
      }
    }
    return this._combinedParams = Object.freeze({ ...combinedParams, ...this.params }) as Params;
  }

  // Should not be adjust for DEV as it is also used of logging in production build.
  public toString(): string {
    const props: string[] = [];

    const component = this.context?.routeConfigContext.config._getComponentName() ?? '';
    if (component.length > 0) {
      props.push(`c:'${component}'`);
    }

    const path = this.context?.routeConfigContext.config.path ?? '';
    if (path.length > 0) {
      props.push(`path:'${path}'`);
    }

    if (this.children.length > 0) {
      props.push(`children:[${this.children.map(String).join(',')}]`);
    }

    if (this.residue.length > 0) {
      props.push(`residue:${this.residue.map(function (r) {
        if (typeof r === 'string') {
          return `'${r}'`;
        }
        return String(r);
      }).join(',')}`);
    }

    return `RN(ctx:'${this.context?.routeConfigContext._friendlyPath}',${props.join(',')})`;
  }
}

export class RouteTree {
  /**
   * Whether the router gave up the navigation that this tree was built for: what the legacy syntax read from an
   * address did not resolve, and the address is read as a plain path instead (`Router._readPlainly`). A part of the
   * tree can still be on its way then, such as a route whose component is being imported. It is dropped when it
   * arrives (`appendNode`), and a failure of the navigation is no longer reported (`Transition._handleError`), so
   * that neither gets in the way of the plain reading.
   *
   * @internal
   */
  public _isAbandoned: boolean = false;

  public constructor(
    public readonly options: NavigationOptions,
    public readonly queryParams: Readonly<URLSearchParams>,
    public readonly fragment: string | null,
    public root: RouteNode,
  ) { }

  public contains(instructions: ViewportInstructionTree, matchEndpoint: boolean = false): boolean {
    return this.root.contains(instructions, matchEndpoint);
  }

  /** @internal */
  public _clone(): RouteTree {
    const clone = new RouteTree(
      this.options._clone(),
      this.queryParams, // as this is frozen, it's safe to share
      this.fragment,
      this.root._clone(),
    );
    // Bind the cloned nodes to the clone: a navigation from a child context reads its options through `node._tree`
    // and merges generated query into it. Only a root navigation rebinds them later (Router#_run).
    clone.root._setTree(clone);
    return clone;
  }

  /** @internal */
  public _finalizeInstructions(): ViewportInstructionTree {
    const instructions = new ViewportInstructionTree(
      this.options,
      true,
      finalizeChildren(this.root),
      this.queryParams,
      this.fragment,
    );
    // The path is written here, where the viewports are known, and the instructions keep it.
    const syntax = syntaxOf(this.root);
    instructions._path = syntax === null ? writeNode(this.root) : syntax._write(carried(this.root), emptyArray, true);
    return instructions;
  }

  /** @internal */
  public _mergeQuery(other: Record<string, string | string[]>): void {
    (this as Writable<RouteTree>).queryParams = Object.freeze(mergeURLSearchParams(this.queryParams, other, true));
  }

  public toString(): string {
    return this.root.toString();
  }
}

_START_CONST_ENUM();
/**
 * Whether the address carries the route of a `RouteNode`.
 *
 * An address is a plain path: it has room for one route in each routing context and names no viewport. Which child
 * of a route node it carries is decided where the viewports are known, when the instructions of the route tree are
 * finalized (`finalizeChildren`). The decision is made among the children of one route node: what is below a child
 * that is not written is not in the address either, whatever is recorded for it.
 *
 * Where the application registered `LegacyUrlSyntax`, the address is an expression of that syntax instead. It has
 * room for the children of all viewports of a routing context, and can name the viewport of a child.
 *
 * The outcome is kept in the route tree, and not on the instructions that the tree hands out: an application can
 * pass each of those on to another navigation, a link or a path generation, where what was decided here means
 * nothing. The instructions get the path that follows from the decisions (`ViewportInstructionTree._path`).
 */
const enum Written {
  /** Not written, and nothing is missing: opening the address shows the route again without any text for it. */
  no,
  /** Written. In a plain path that is one child of its routing context. */
  yes,
  /** Written with the name of its viewport behind it, which only the legacy syntax can do. */
  named,
  /**
   * Not written either, and opening the address does not bring this one back: it is state that the address has no
   * place for, so it is lost when the page is opened from its address. A development build reports it
   * (`describeUnwrittenViewports`).
   */
  lost,
}
_END_CONST_ENUM();

/**
 * Finalizes the instructions of the children of `node` and decides which of the children the address carries.
 *
 * An address is a plain path: one route for each routing context, and no viewport name. A child can be written only
 * when its path leads back to it, that is when opening the address puts its route into the viewport that shows it
 * now. An address is opened with all viewports free, so that is the first viewport, in the order in which they
 * registered, that accepts the viewport of the route configuration and the component. Where the component is now
 * can have other reasons: the instruction named a viewport, or a sibling had taken the first one.
 *
 * Of the children that their path leads back to, one is written. A child that opening the address shows again
 * without any text (`isRecreated`) stands back. It is written when nothing else is, which keeps an address such as
 * `/home` for `default="home"`. Among equals the first viewport wins.
 *
 * Every other child that opening the address does not show again is state that a plain path cannot carry. That is
 * a child with text which is not the one written, and also a child without text, such as the route with the empty
 * path, where nothing shows it again: no address can name it. It is marked as such, and a development build reports
 * it (AUR3407).
 *
 * Where the address is written in the legacy syntax (`usesLegacySyntax`), it carries more: every child that has
 * text and that opening the address does not show again anyway, in the order in which the viewports registered.
 * Opening such an address hands the viewports out in that order: the first route goes to the first viewport that
 * accepts it, the next one to the first that is still free. So a child is written without the name of its viewport
 * where its place among the written children leads back to it, and with the name where only the name does. A child
 * that neither of them leads back to stays out of the address: it is state that this syntax cannot carry either.
 *
 * A route whose component is loaded on demand (`RouteConfig._isLoadedOnDemand`) takes its viewport only when the
 * component has arrived, and nothing says that the routes behind it in the address are placed after that. So its
 * viewport does not count as filled for them: their place, or else their name, has to lead to their own viewport
 * with that one still free.
 */
function finalizeChildren(node: RouteNode): ViewportInstruction[] {
  const children = node.children;
  // The levels below are decided first: the text of a child has what the address carries below that child.
  const instructions = children.map(x => x._finalizeInstruction());
  if (instructions.length === 0) return instructions;

  const agents = node.context.getAvailableViewportAgents();
  const legacy = usesLegacySyntax(node);
  // The viewports that are certain to be filled by the time that opening the address places the next child.
  const taken: ViewportAgent[] = [];
  let written: RouteNode | null = null;
  let writtenDefault: RouteNode | null = null;
  let shownByEmptyAddress: RouteNode | null = null;
  for (const agent of agents) {
    const child = children.find(x => x.context.vpa === agent);
    if (child === void 0) continue;

    // Whether a request for `viewport` ends in the viewport of the child when the address is opened.
    const leadsTo = (viewport: string): boolean => {
      const req = new ViewportRequest(viewport, child.component.name);
      return agents.find(x => !taken.includes(x) && x._handles(req)) === agent;
    };
    // The route node was requested with the viewport of the instruction, if it named one. An address does not, so
    // ask with what the route configures.
    const leadsBack = leadsTo(configOf(child).viewport);
    const recreated = isRecreated(child, false);
    if (writeNode(child).length === 0) {
      // A child without text cannot be written: an address has nothing to say about a route with the empty path.
      // Unless the `default` of its viewport shows it again, it is state as well, with one exception below.
      if (!recreated) {
        child._written = Written.lost;
        if (leadsBack) shownByEmptyAddress ??= child;
      }
      continue;
    }
    if (recreated) {
      if (leadsBack) writtenDefault ??= child;
      continue;
    }
    // Unless it is written, the address does not carry it.
    child._written = Written.lost;
    if (!legacy) {
      // A plain path has the first child that its path leads back to.
      if (leadsBack && written === null) {
        written = child;
        child._written = Written.yes;
      }
      continue;
    }
    // The name of a viewport stands behind the path of the route that is in it, so a route with the empty path has
    // no text for it, and only its place can lead back to it. And `default` is no name to write: it stands for any
    // viewport, as no name does.
    const name = agent.viewport.name;
    if (leadsBack || (hasOwnText(child) && name !== defaultViewportName && leadsTo(name))) {
      written ??= child;
      child._written = leadsBack ? Written.yes : Written.named;
      // A component that is loaded on demand can arrive after the routes behind this one were placed.
      if (!configOf(child)._isLoadedOnDemand) taken.push(agent);
    }
  }
  if (written === null) {
    if (writtenDefault !== null) {
      writtenDefault._written = Written.yes;
    } else if (shownByEmptyAddress !== null && node.context.isRoot) {
      // An address without any text asks the root for the route with the empty path. That route takes the viewport
      // that it leads to, whatever the `default` of that viewport names, so nothing is missing. Below the root
      // nothing asks for such a route: a viewport there is filled from its `default`.
      shownByEmptyAddress._written = Written.no;
    }
  }
  return instructions;
}

/**
 * Whether the address has the children of `node` in the legacy syntax: with room for the children of all viewports
 * of `node`, and with the names of viewports. That is so where the application registered `LegacyUrlSyntax`, with
 * two exceptions. In both the address has what a plain path has: one route for each level, and no viewport name. The
 * syntax still writes that path. It is also what reads the address first, so a parameter value has to be spelled as
 * the syntax reads it back.
 *
 * The first is a page in which a fallback answered (`findFallback`), and it holds for the whole address. The syntax
 * asks no fallback when it reads an address: an address with a part that names no route is read as a plain path, from
 * its first character on, and what the syntax wrote next to that part would be gone.
 *
 * The second is at a route with the empty path and below it. The syntax has no text for such a route, and finds it
 * through the path of a route below it. Two routes below it would be read as two of it, each with one of them, and
 * the name of a viewport behind a route below it as the name of its own viewport. What is grouped further down is not
 * read where it was written either.
 */
function usesLegacySyntax(node: RouteNode): boolean {
  if (syntaxOf(node) === null || findFallback(node.root) !== null) return false;
  // The root has no route, and so no instruction.
  for (; node.instruction !== null; node = node.context.parent!.node) {
    if (!hasOwnText(node)) return false;
  }
  return true;
}

/**
 * The legacy syntax for addresses, where the application registered `LegacyUrlSyntax`.
 */
function syntaxOf(node: RouteNode): ILegacyUrlSyntax | null {
  // A routing context hands out the options of the router with the type of what an application passes in, where
  // every member is optional.
  return node.context.options._legacyUrlSyntax ?? null;
}

/**
 * The first route node, at `node` or below it, for which a fallback answered: what was asked for there named no
 * route. The instruction of such a node has the text that was asked for, and no route that it was resolved to.
 */
function findFallback(node: RouteNode): RouteNode | null {
  if (node.instruction?.recognizedRoute === null) return node;
  for (const child of node.children) {
    const found = findFallback(child);
    if (found !== null) return found;
  }
  return null;
}

/** Whether the route of `node` has text in an address, unlike the route with the empty path. */
function hasOwnText(node: RouteNode): boolean {
  return node.instruction!.toUrlComponent(false).length > 0;
}

/**
 * The text that an address has for the route of `node` alone: its path, without the name of a viewport and without
 * what is below it. The legacy syntax spells some characters of a parameter value in its own way, so it writes the
 * text where the application registered it.
 */
function ownText(node: RouteNode): string {
  const instruction = node.instruction!;
  const syntax = syntaxOf(node);
  if (syntax === null) return instruction.toUrlComponent(false);

  const alone = instruction._clone();
  (alone as Writable<ViewportInstruction>).viewport = null;
  (alone as Writable<ViewportInstruction>).children = [];
  return syntax._write([alone], emptyArray, true);
}

/**
 * The instructions for what the address carries below `node`, for the legacy syntax to write: for each child that
 * is written a copy of its instruction, which names its viewport only where the address has to, and has below it
 * what the address carries below that child. They come in the order in which the viewports registered, which is the
 * order in which opening the address hands the viewports out.
 */
function carried(node: RouteNode): ViewportInstruction[] {
  const instructions: ViewportInstruction[] = [];
  for (const agent of node.context.getAvailableViewportAgents()) {
    const child = node.children.find(x => x.context.vpa === agent);
    if (child === void 0 || (child._written !== Written.yes && child._written !== Written.named)) continue;

    const instruction = child.instruction!._clone();
    (instruction as Writable<ViewportInstruction>).viewport = child._written === Written.named ? agent.viewport.name : null;
    (instruction as Writable<ViewportInstruction>).children = carried(child);
    instructions.push(instruction);
  }
  return instructions;
}

/**
 * The text that the address has for `node`, once the children of `node` are decided: the path of its own route and,
 * behind a `/`, the text of the child that the address carries. The root has no route, so its text is that of its
 * child.
 *
 * This is the text of a plain path. Where the legacy syntax writes the address (`carried`), it still tells whether
 * the address has any text for a route: more than one child, or a child with the name of its viewport, is written
 * only below a route that has text of its own.
 */
function writeNode(node: RouteNode): string {
  const thisPart = node.instruction?.toUrlComponent(false) ?? '';
  const written = node.children.find(x => x._written === Written.yes);
  const childPart = written === void 0 ? '' : writeNode(written);
  return thisPart.length > 0
    ? childPart.length > 0
      ? `${thisPart}/${childPart}`
      : thisPart
    : childPart;
}

/**
 * Whether opening an address that has no text for `node` shows the route of `node` again, with everything below it
 * that has text.
 *
 * That is so for a route that the `default` of its viewport created. It is also so for a route that was navigated
 * to, when that `default` names it anyway: by the same path, by the id of the route or by the class of its
 * component. An id and a class come without parameter values, so they only name a route that has none.
 * In both cases nothing below the route may need the address either: every child that has text has to come back in
 * the same way. A route that a `default` created is state like any other once something below it was navigated to.
 * A child without text does not count for this. The text of `node` could not carry it, so `node` is no more state
 * with it than without it; where such a child does not come back, it is state of its own (`finalizeChildren`).
 *
 * `isRest` is set while the children of a route that came from a `default` are asked. A child of the
 * `configuration` kind is then what that route left of the `default`, such as `tools` of `default="side/tools"`,
 * and comes back with it.
 */
function isRecreated(node: RouteNode, isRest: boolean): boolean {
  const instruction = node.instruction!;
  const kind = instruction._kind;
  const fromDefault = kind === InstructionKind.viewportDefault || (isRest && kind === InstructionKind.configuration);
  // The `default` of a viewport is declared as a string. A binding can give it a component class as well.
  const named: unknown = node.context.vpa.viewport.default;
  return (
    fromDefault
    || named === instruction.toUrlComponent(false)
    || ((named === configOf(node).id || named === node.component.Type) && Object.values(node.params).every(x => x === void 0))
  ) && node.children.every(x => writeNode(x).length === 0 || isRecreated(x, fromDefault));
}

/**
 * The configuration of the route that `node` shows. A fallback has no recognized route; its context has its
 * configuration.
 */
function configOf(node: RouteNode): RouteConfig {
  return (node.instruction!.recognizedRoute?.route.endpoint.route.handler ?? node.context.routeConfigContext.config) as RouteConfig;
}

/**
 * Development only (AUR3407): a line for each viewport below `node` whose component the URL does not carry, with
 * what would keep that component (`describeRemedy`). What such a component shows in viewports of its own gets no
 * line: it is gone with the component, and nothing that could be said about those viewports alone would keep it.
 *
 * @internal
 */
export function describeUnwrittenViewports(node: RouteNode): string {
  const ctx = node.context;
  const children = node.children;
  // A plain path has room for one route of this context. While it carries none that needs the URL, a route gets in
  // by configuring its viewport, provided that the name is enough to find the viewport again. The first line that
  // says so takes the room.
  const room = { isFree: !children.some(x => x._written === Written.yes && !isRecreated(x, false)) };
  let lines = '';
  for (const agent of ctx.getAvailableViewportAgents()) {
    const child = children.find(x => x.context.vpa === agent);
    if (child === void 0 || child._written !== Written.lost) continue;

    lines += `\n- viewport '${agent.viewport.name}' of '${ctx.routeConfigContext._friendlyPath}', showing '${child.component.name}': ${describeRemedy(node, child, room)}`;
  }
  for (const child of children) {
    if (child._written !== Written.lost) lines += describeUnwrittenViewports(child);
  }
  return lines;
}

/**
 * Development only (AUR3407): what would keep the component of `child` in the URL. `child` is a child of `node`
 * that the URL does not carry (`Written.lost`), and `room` says whether a plain path still has room for a route of
 * `node`.
 *
 * A route without text comes first. No configuration of a viewport gives text to such a route, and the legacy URL
 * syntax writes it through what is below it, and would need text of the route itself to name its viewport. So the
 * route needs a route path that has text. That has to be its first one: a route that is named by its route id or by
 * its component is written with its first route path. Where the route was navigated to by a path, that path has to
 * match the new route path as well.
 *
 * With text, the route can still be one that the URL has no room for, or whose viewport the URL cannot name. So the
 * line goes on with what the viewport needs then, unless the URL has the route once it has text.
 */
function describeRemedy(node: RouteNode, child: RouteNode, room: { isFree: boolean }): string {
  const legacy = usesLegacySyntax(node);
  if (writeNode(child).length > 0 && (!legacy || hasOwnText(child))) return describeRemedyWithText(node, child, legacy, room);

  // The route path that was matched: the empty one, or one that has only parameters, which have no value here.
  const routePath = child.path.replace(`/*${RESIDUE}`, '');
  const how = child.instruction!._kind === InstructionKind.path ? ', and navigate to the route by a path that matches it' : '';
  const remedy = `${routePath.length === 0
    ? 'its route has the empty route path'
    : `its route path, '${routePath}', has no text while its parameters have no value`
  }, so no URL can name it, and opening the URL fills the viewport with the viewport's default instead. Give the route a route path that has text, as its first route path${how}.`;
  return isWrittenWithText(node, child, legacy) ? remedy : `${remedy} Once it has one: ${describeRemedyWithText(node, child, legacy, room)}`;
}

/**
 * Development only (AUR3407): what would keep the component of `child` in the URL where its route has text, or once
 * it has. `legacy` says whether the legacy URL syntax writes the children of `node` (`usesLegacySyntax`).
 *
 * - A plain path that still has room takes the route where the route configuration names the viewport, provided
 * that the name is enough to find the viewport again. That takes the room.
 * - Otherwise a plain path cannot carry the route, and `LegacyUrlSyntax` can.
 * - Where that syntax writes the URL, it has room for the route, and what is missing is a way to say where the
 * route goes: the viewport has the default name, which stands for any viewport, or an earlier viewport takes a
 * request for its name.
 * - Where the syntax is registered and the URL is a plain path all the same, a fallback answered somewhere in the
 * page, or this is below a route with the empty route path.
 */
function describeRemedyWithText(node: RouteNode, child: RouteNode, legacy: boolean, room: { isFree: boolean }): string {
  const agents = node.context.getAvailableViewportAgents();
  const agent = child.context.vpa;
  const name = agent.viewport.name;
  const component = child.component.name;
  const byName = new ViewportRequest(name, component);
  if (room.isFree && agents.find(x => x._handles(byName)) === agent) {
    room.isFree = false;
    return `configure the viewport on the route of that component (viewport: '${name}'). A path to that route then leads into this viewport, so the URL can carry the component.`;
  }
  if (syntaxOf(node) === null) {
    return 'a plain path cannot carry the component. Register LegacyUrlSyntax (an export of \'@aurelia/router\') along with RouterConfiguration to write the routes of sibling viewports into the URL.';
  }
  if (legacy) {
    // A viewport without a name has the default name as well, and nothing tells the two apart.
    if (name === defaultViewportName) return 'the URL cannot name this viewport, which has no name of its own. Give the viewport a name (<au-viewport name="...">).';

    const taken = writtenBefore(node, agent).filter(x => !configOf(x)._isLoadedOnDemand).map(x => x.context.vpa);
    const first = agents.find(x => !taken.includes(x) && x._handles(byName));
    return first !== void 0 && agents.indexOf(first) < agents.indexOf(agent)
      ? `the URL cannot name this viewport: an earlier viewport has the same name, '${name}'. Give the viewport a name of its own.`
      // The viewport itself does not take the component by its name alone, as where its `used-by` has changed.
      : `a URL that names this viewport does not lead '${component}' back into it.`;
  }
  const unknown = findFallback(node.root)?.instruction!.toUrlComponent(false);
  return unknown !== void 0
    ? `'${unknown}' matches no route path, so a fallback is shown for it. A URL with a part that no route path matches cannot carry the routes of sibling viewports, even with LegacyUrlSyntax. Add a route with the route path '${unknown}' to keep this viewport in the URL.`
    : 'it is below a route with the empty route path, where a URL has room for only one route, even with LegacyUrlSyntax. Give that route a route path that has text, as its first route path; the empty one can stay after it.';
}

/**
 * Development only (AUR3407): whether the URL would have the route of `child`, a child of `node` whose route has no
 * text, if that route had text. That is what `finalizeChildren` would decide for the child then, with everything
 * else as it is: a plain path has the first child that its path leads back to, and the legacy URL syntax has every
 * child that its place or the name of its viewport leads back to.
 */
function isWrittenWithText(node: RouteNode, child: RouteNode, legacy: boolean): boolean {
  const agents = node.context.getAvailableViewportAgents();
  const agent = child.context.vpa;
  const written = writtenBefore(node, agent);
  const leadsTo = (viewport: string, taken: readonly ViewportAgent[]): boolean =>
    agents.find(x => !taken.includes(x) && x._handles(new ViewportRequest(viewport, child.component.name))) === agent;
  if (!legacy) return written.length === 0 && leadsTo(configOf(child).viewport, emptyArray);

  const taken = written.filter(x => !configOf(x)._isLoadedOnDemand).map(x => x.context.vpa);
  const name = agent.viewport.name;
  return leadsTo(configOf(child).viewport, taken) || (name !== defaultViewportName && leadsTo(name, taken));
}

/**
 * Development only (AUR3407): the children of `node` in the viewports before `agent` that the URL has because they
 * need it. A child that the `default` of its viewport shows again does not count: the URL has it only where nothing
 * else needs the room (`finalizeChildren`).
 */
function writtenBefore(node: RouteNode, agent: ViewportAgent): RouteNode[] {
  const agents = node.context.getAvailableViewportAgents();
  return agents.slice(0, agents.indexOf(agent))
    .map(x => node.children.find(child => child.context.vpa === x))
    .filter((x): x is RouteNode => x !== void 0 && (x._written === Written.yes || x._written === Written.named) && !isRecreated(x, false));
}

/**
 * Whether `tree` shows what `instructions` lead to. This is the answer of `Router.isActive`.
 *
 * Instructions that keep the page (`ViewportInstructionTree._keepsPage`) lead to the page that is shown, whatever
 * that page is, so they have no route to compare. They are active while the page has what they give it: their
 * query and no other, or their fragment. For a query the fragment of the page does not count, and for a fragment
 * its query does not.
 *
 * Any other instructions are compared with the children of one route node: the node of the routing context in
 * which a navigation to them would happen. That is the context of whoever asks, or the one that the prefix of a
 * path selected, or the one in which a route was found by its id. The node is looked for by that very context and
 * not by its route configuration: two viewports that show one route have two contexts with one configuration, and
 * a link in one of the two pages is active for what its own page shows. A context that the tree does not have
 * shows nothing.
 *
 * Several instructions are for several viewports. As for `RouteNode.contains`, they have to be shown by as many
 * children of the node that follow each other, in the same order.
 *
 * Each instruction is compared in one of two ways (`testFor`). A path is compared with the pages level by level,
 * through the routes that it names. Anything else is compared as `RouteNode.contains` compares it, text by text:
 * what names a route by its id or by its component has the path that was written for it.
 *
 * Only what is known now is used for the answer: nothing is loaded, and nothing is waited for.
 *
 * @internal
 */
export function isShown(tree: RouteTree, instructions: ViewportInstructionTree): boolean {
  const keeps = instructions._keepsPage;
  if (keeps !== void 0) {
    return keeps.replacesQuery
      ? hasSameQuery(instructions.queryParams, tree.queryParams)
      : (instructions.fragment ?? '') === (tree.fragment ?? '');
  }

  const node = findNode(tree.root, instructions.options.context as IRouteContext);
  if (node === null) return false;

  const children = node.children;
  const targets = instructions.children;
  const [target] = targets;
  // A path without text names no route below the node. By itself, and where it names no viewport either, it asks
  // about the children of the node as a whole.
  if (targets.length === 1 && isAuthoredPath(target) && target.component.value === '' && target.viewport === null) return showsOwnRoute(node);

  const tests = targets.map(x => testFor(node, x));
  return tests.length > 0 && children.some((_, i) => tests.every((test, j) => i + j < children.length && test(children[i + j])));
}

/**
 * Whether two queries have the same pairs of a key and a value, in any order. A key that stands there several times
 * counts with each of its values.
 */
function hasSameQuery(a: Readonly<URLSearchParams>, b: Readonly<URLSearchParams>): boolean {
  const pairs = (query: Readonly<URLSearchParams>) => Array.from(query, pair => new URLSearchParams([pair]).toString()).sort().join('&');
  return pairs(a) === pairs(b);
}

/**
 * The route node of `context`, at `node` or below it, or `null` where none of those nodes has that context.
 */
function findNode(node: RouteNode, context: IRouteContext): RouteNode | null {
  if (node.context === context) return node;
  for (const child of node.children) {
    const found = findNode(child, context);
    if (found !== null) return found;
  }
  return null;
}

/**
 * Whether `instruction` is a path as an application writes it: a string, or an object that holds one. Such an
 * instruction has the whole text of its path, and nothing below it. An instruction with what a route left of its
 * path below it, which the router hands out with the instructions of a navigation, is not one.
 */
function isAuthoredPath(instruction: ViewportInstruction): instruction is ViewportInstruction<ITypedNavigationInstruction_string> {
  return instruction._kind === InstructionKind.path && instruction.children.length === 0;
}

/**
 * The test that a child of `node` has to pass for `target`, one of the instructions that `Router.isActive` is asked
 * for: whether that child shows what `target` leads to.
 *
 * A path is recognized here, once, among the routes of `node`. The child has to show the first route that the path
 * names, and the nodes below the child the rest of the path (`showsRoutes`). Its query and its fragment take no
 * part. A viewport that the path is given with has to be the viewport of the child, as for any other instruction.
 */
function testFor(node: RouteNode, target: ViewportInstruction): (child: RouteNode) => boolean {
  if (!isAuthoredPath(target)) {
    return child => (child.isInstructionsFinalized ? child.instruction : child._originalInstruction)?.contains(target) ?? false;
  }
  const routes = recognizeIn(node, target.component.value, target);
  const viewport = target.viewport;
  return child => routes !== null && (viewport === null || viewport === child.instruction!.viewport) && showsRoutes(child, routes, 0);
}

/**
 * What the path of an instruction names among the routes of a routing context, kept for that instruction.
 *
 * `Router.isActive` is asked for the same instructions again and again: a link keeps its instructions for as long as
 * it has its value, and asks after every navigation. The answer of the recognizer is kept here for them, and is gone
 * when they are. It holds while the question is the same one: for the same text, among the same routes. `routes`
 * are the routes that were asked, and `added` says how many of them there were (`RouteConfigContext._routesAdded`).
 */
const answers = new WeakMap<ViewportInstruction, {
  readonly routes: IRouteConfigContext;
  readonly added: number;
  readonly text: string;
  readonly all: $RecognizedRoute[] | null;
}>();

/**
 * The routes that `path` names among the routes of the context of `node`, or `null` where it names none. That is
 * one route, together with what it leaves of the path for the routes of its component (`$RecognizedRoute.residue`).
 *
 * This is a question, and no navigation. So the recognizer is asked in the way that leaves nothing behind in it
 * (`RouteConfigContext._ask`): it would keep every path that an application ever has a link to. `asker` is the
 * instruction that has the path, where there is one that asks again: the answer is kept with it (`answers`).
 *
 * With `useEagerLoading` one recognizer has the routes of every component, each under the paths of the routes above
 * it, and the answer is the whole chain of routes that the path leads through. So the recognizer is asked for the
 * whole text from the root, as it is for an address. The routes that lead to `node` are the first ones of that
 * answer, and are left out here.
 */
function recognizeIn(node: RouteNode, path: string, asker: ViewportInstruction | null = null): $RecognizedRoute[] | null {
  const routes = node.context.routeConfigContext;
  // The text under which the recognizer has the routes of `node`: for each route that leads to `node`, the path
  // that it was matched with. A route that was matched with the empty path has its routes under another one of its
  // paths, and where it has no other, under no path of its own.
  const above: readonly RecognizedRoute<RouteTableEntry>[] = node.pathFromRoot ?? emptyArray;
  const texts = above
    .map(x => x.path.length > 0 ? x.path : (x.endpoint.route.handler as RouteConfig).path.find(p => p.length > 0) ?? '')
    .filter(text => text.length > 0);
  const text = texts.length > 0 ? `${texts.join('/')}/${path}` : path;

  const added = routes._routesAdded;
  let answer = asker === null ? void 0 : answers.get(asker);
  if (answer === void 0 || answer.routes !== routes || answer.added !== added || answer.text !== text) {
    answer = { routes, added, text, all: routes._ask(text) };
    if (asker !== null) answers.set(asker, answer);
  }
  const all = answer.all;
  if (all === null || texts.length === 0) return all;
  return all.length > texts.length ? all.slice(texts.length) : null;
}

/**
 * Whether the children of `node` show `path`: one of them shows the first route that the path names among the
 * routes of `node`, and the nodes below that child show the rest of it (`showsRoutes`).
 */
function showsPath(node: RouteNode, path: string): boolean {
  const routes = recognizeIn(node, path);
  return routes !== null && node.children.some(child => showsRoutes(child, routes, 0));
}

/**
 * Whether `node` shows the route at `index` of `routes`, and the nodes below it the rest of a path: the routes
 * behind that one, each in a child of the node before, and below the last of them what that route leaves of the
 * path, which is recognized among its own routes. `routes` are what the path names among the routes of the node
 * above `node` (`recognizeIn`).
 *
 * A path is shown where a page is found like this for all of its text. What the last of those pages shows in its
 * own viewports is not asked: a link to a page is active with whatever that page has open.
 */
function showsRoutes(node: RouteNode, routes: readonly $RecognizedRoute[], index: number): boolean {
  const { route, residue } = routes[index];
  if (!showsRoute(node, route)) return false;

  const next = index + 1;
  if (next < routes.length) return node.children.some(child => showsRoutes(child, routes, next));
  return residue === null || residue.length === 0 || showsPath(node, residue);
}

/**
 * Whether `node` shows `route`, a route that a path names among the routes of the node above `node`: it has that
 * route, with the same values for its parameters.
 *
 * The route is told by its paths, and the paths of one route are one route: a page that was opened by one of them
 * is the page of a link by another. The configurations cannot be compared for this. The recognizer has the
 * configuration of a route once for each of its paths, and once more for each path that goes on below the route.
 * Each of those is replaced by itself when a navigation matches it, and until then it can be the factory or the
 * promise of a component that is loaded on demand.
 *
 * A parameter counts where it has a value on either side. So a parameter that the path leaves out is one without a
 * value, and only a page that has none for it is the page of that path. What a route leaves of the path comes as a
 * parameter as well, and is none of the route.
 */
function showsRoute(node: RouteNode, route: RecognizedRoute<RouteTableEntry>): boolean {
  // A node that a fallback fills has no route: what was asked for there named none.
  if (node.instruction!.recognizedRoute === null) return false;

  const asked = route.params;
  const shown = node.params;
  return configOf(node).path.includes(route.endpoint.route.path.replace(`/*${RESIDUE}`, ''))
    && Object.keys({ ...asked, ...shown }).every(key => key === RESIDUE || asked[key] === shown[key]);
}

/**
 * Whether `node` shows its own route: what a path without text leads to in the context of `node`, as `./` does, and
 * `/` at the root. A link to it is active while a click on it would change nothing. So `node` has to show what a
 * navigation to that path shows there, on every level below it. Such a navigation shows one of three things.
 *
 * Where the context has a route for the empty path, it shows that route, and below it the own route of that route
 * in turn. So a layout that is the route of the empty path does not make the link active by itself: the layout is
 * there on each of its pages, and the link leads to the one that the layout opens with.
 *
 * Where the empty path redirects, it shows what the redirect leads to, in the same way: the first tab of a page
 * with tabs, as `{ path: '', redirectTo: 'overview' }` has it. The redirect is followed as a navigation follows it
 * (`createConfiguredNode`): to the first route that its path names, and on from there where that route redirects
 * again. Only here does a redirect count. A link to any other path that redirects names another route than the one
 * that is shown.
 *
 * Where the context has no route for the empty path, every viewport is left to its `default`. So every child has to
 * be what the `default` of its viewport shows again, with everything below it (`isRecreated`). That is the rule by
 * which the address is written. It asks what is shown and not how it came to be shown, so the answer is the same
 * when the page is opened again from its address.
 */
function showsOwnRoute(node: RouteNode): boolean {
  let routes = recognizeIn(node, '');
  if (routes === null) return node.children.every(child => isRecreated(child, false));

  let route = routes[0].route;
  // The routes that have redirected so far. A redirect that comes back to one of them never arrives.
  const redirected = new Set<RouteConfig>();
  for (let config = route.endpoint.route.handler; config instanceof RouteConfig && config.redirectTo !== null; config = route.endpoint.route.handler) {
    if (redirected.has(config)) return false;
    redirected.add(config);
    routes = recognizeIn(node, redirectPathOf(route, config.redirectTo));
    if (routes === null) return false;
    route = routes[0].route;
  }

  const shown = route;
  return node.children.some(child => showsRoute(child, shown) && showsOwnRoute(child));
}

/**
 * The path that a route which redirects leads to, for `matched`, a match of that route: its `redirectTo`, with the
 * values that the match has for the parameters.
 *
 * The matched path and `redirectTo` are both path patterns of one route table: `/` separates the segments, and a
 * segment that starts with `:` or `*` is a parameter whose name ends, as in the route recognizer, before the
 * optional marker `?` or a constraint `{{...}}`. The patterns are paired by position: a parameter of the redirect
 * gets its value only where the matched pattern has a parameter as well, otherwise its text is kept.
 * The instruction grammar must not be used for this: `+ ( ) @` and others are syntax there, which made every
 * constraint that contains one of them an error.
 *
 * @internal
 */
export function redirectPathOf(matched: RecognizedRoute<RouteTableEntry>, redirectTo: string): string {
  const origSegs = matched.endpoint.route.path.split('/').filter(Boolean);
  return redirectTo.split('/').filter(Boolean).map((seg, i) => {
    const name = /^[:*]([^?{]+)/.exec(seg)?.[1];
    return name !== void 0 && i < origSegs.length && /^[:*]/.test(origSegs[i]) ? matched.params[name] : seg;
  }).filter(Boolean).join('/');
}

export function createAndAppendNodes(
  log: ILogger,
  node: RouteNode,
  vi: ViewportInstruction,
): void | Promise<void> {
  log.trace(`createAndAppendNodes(node:%s,vi:%s`, node, vi);

  // What names a route by its id or by its component is that and nothing else, whatever its text: `..` is an id
  // for it like any other.
  if (vi._kind === InstructionKind.route) return createNodeFromRouteInstruction(log, node, vi);

  switch (vi.component.type) {
    case NavigationInstructionType.string:
      switch (vi.component.value) {
        case '..':
          // Allow going "too far up" just like directory command `cd..`, simply clamp it to the root
          node = node.context.parent?.node ?? node;
          node._clearChildren();
        // falls through
        case '.':
          return onResolveAll(...vi.children.map(childVI => {
            return createAndAppendNodes(log, node, childVI);
          }));
        default:
          log.trace(`createAndAppendNodes invoking createNode`);
          return createNodeFromStringInstruction(log, node, vi);
      }
    // A component that does not come from an instruction of the application: the `default` of a viewport can be
    // bound to one.
    case NavigationInstructionType.Promise:
    case NavigationInstructionType.IRouteViewModel:
    case NavigationInstructionType.CustomElementDefinition:
      return createNodeFromComponentInstruction(log, node, vi);
  }
}

/**
 * Creates the node for an instruction that holds a string other than '.' and '..', and appends it to `node`. The
 * string is a path, or a string of a configuration: what names a route by its id does not come here
 * (`createNodeFromRouteInstruction`).
 *
 * The string, joined with the chain of single string children below it, is recognized as a path among the routes of
 * the context of `node`. What the matched route leaves of that path goes to the children of the instruction, for the
 * context of the new node to resolve. A string of a configuration, which is not an address (`InstructionKind.path`),
 * can be a route id as well.
 */
function createNodeFromStringInstruction(
  log: ILogger,
  node: RouteNode,
  vi: ViewportInstruction,
): void | Promise<void> {
  const ctx = node.context;
  // The route node completes a copy (path, viewport, recognized route, children); the instruction that was passed
  // in stays as authored. A link passes its instructions on every click, and the events of a navigation hand
  // them to the application as what was asked for.
  const originalInstruction = vi as ViewportInstruction<ITypedNavigationInstruction_string>;
  vi = originalInstruction._clone();
  let rr = vi.recognizedRoute;
  // early return; we already have a recognized route, don't bother with the rest.
  if (rr !== null) return appendNode(log, node, createConfiguredNode(log, node, vi as ViewportInstruction<ITypedNavigationInstruction_string>, rr, originalInstruction));

  // A path is an address. It is matched against the configured paths only, so both lookups by route id
  // below are skipped for it: an id must neither shadow another route's path nor make a route reachable
  // under a second address.
  const kind = vi._kind;
  const isPath = kind === InstructionKind.path;
  // What the matched route leaves over is resolved in the child context by the same rule. Only the
  // instruction that the router created from a viewport's `default` keeps that mark for itself.
  const residueKind = kind === InstructionKind.viewportDefault ? InstructionKind.configuration : kind;

  // if there are children, then then it might be the case that the parameters are put in the children, and that case it is best to go the default flow.
  // However, when that's not the case, then we perhaps try to lookup the route-id.
  // This is another early termination.
  if (!isPath && vi.children.length === 0) {
    const result = ctx.routeConfigContext._generateViewportInstruction(vi, node.instruction?.recognizedRoute?.route.endpoint.route.path ?? null) as PathGenerationResult | null;
    if (result !== null) return createNodeFromGeneratedInstruction(log, node, vi, result);
  }

  let collapse: number = 0;
  let path = originalInstruction.component.value;
  let cur = vi;
  const collapsedChlidren: ViewportInstruction[] = [];
  while (cur.children.length === 1) {
    cur = cur.children[0];
    if (cur.component.type === NavigationInstructionType.string) {
      ++collapse;
      path = `${path}/${cur.component.value}`;
      collapsedChlidren.push(cur);
    } else {
      break;
    }
  }

  let childrenRoutes: $RecognizedRoute[];
  // With `useEagerLoading` the recognizer can answer "nothing matches below this parent" with an empty list
  // instead of null, because a lookup relative to a parent is served from its cache of whole paths. Both mean
  // that no route matched. Left undefined, `rr` passes for a match further down and fails there with a
  // TypeError. The empty default of a parent's viewport gets that answer once the parent's own path has been
  // recognized, and a path always is (no route id short-cuts it any more): without the default, a route with
  // child routes could not be opened by its path.
  // eslint-disable-next-line prefer-const
  ([rr = null, ...childrenRoutes] = ctx.routeConfigContext.recognize(path, false, node.pathFromRoot) ?? []);
  log.trace('createNode recognized route: %s', rr);
  const residue = rr?.residue ?? null;
  log.trace('createNode residue:', residue);
  const noResidue = residue === null;
  // If no route matched (rr == null), or the entire path ended up as residue (meaning the
  // empty-path route matched via its residual endpoint): always try route-id lookup first.
  if (rr == null || residue === path) {
    // check if a route-id is used
    const eagerResult = isPath ? null : ctx.routeConfigContext._generateViewportInstruction(
      {
        component: vi.component.value,
        params: vi.params ?? emptyObject,
        open: vi.open,
        close: vi.close,
        viewport: vi.viewport,
        children: vi.children,
      },
      node.instruction?.recognizedRoute?.route.endpoint.route.path ?? null
    ) as PathGenerationResult | null;
    if (eagerResult !== null) return createNodeFromGeneratedInstruction(log, node, vi, eagerResult);
    // Route-id lookup failed.
    // If no route was recognized at all, or the matched empty-path component has no child routes
    // configured: use the fallback. Otherwise (matched component has child routes), fall through
    // to the normal path so the child context can handle the residue.
    if (rr === null || hasNoRoutes(rr)) {
      return createFallbackNode(vi, node, log, path, originalInstruction);
    }
    // rr is not null and the component has child routes: fall through to the normal path.
  }

  // readjust the children wrt. the residue
  (rr as Writable<$RecognizedRoute>).residue = null;

  // need to find a way to avoid this complication
  (vi.component as Writable<ITypedNavigationInstruction_string>).value = noResidue
    ? path
    : path.slice(0, -(residue.length + 1));

  const numRecognizedChildren = childrenRoutes.length;
  if (numRecognizedChildren > 0) {
    // remove all children and replace with the recognized children routes
    // as the chlidren are hierarchical, we need to build it bottom-up and add a single child to the current vi
    // collect the viewports coming from the original instruction and apply them to the created child VIs
    let childVi: ViewportInstruction | null = null;
    for (let i = numRecognizedChildren - 1, j = collapse; i >= 0; --i) {
      const recognizedRoute = childrenRoutes[i];
      const component = recognizedRoute.route.path;
      const recognizedRouteResidue = recognizedRoute.residue;
      const hasRecognizedRouteResidue = recognizedRouteResidue !== null && recognizedRouteResidue.length > 0;

      const collapsedChildVi = collapsedChlidren[--j];
      let viewport: string | null = null;
      if (collapsedChildVi != null) {
        viewport = collapsedChildVi.viewport;

        // adjust collapse offset
        let inputPath = collapsedChildVi.component.value as string;
        const matched = `${component}${hasRecognizedRouteResidue ? `/${recognizedRouteResidue}` : ''}`;
        while (matched !== inputPath && j >= 0) {
          inputPath = `${collapsedChlidren[--j].component.value as string}/${inputPath}`;
        }
      }

      childVi = ViewportInstruction._create({
        recognizedRoute,
        component,
        children: childVi != null ? [childVi] : hasRecognizedRouteResidue ? [ViewportInstruction._create(recognizedRouteResidue, residueKind)] : [],
        viewport,
      }, residueKind);
    }
    (vi as Writable<ViewportInstruction>).children = vi.children.filter(c => c.component.type !== NavigationInstructionType.string);
    vi.children.unshift(childVi!);
  } else {
    let addResidue = !noResidue;
    for (let i = 0; i < collapse; ++i) {
      const child = vi.children[0];
      if (residue?.startsWith(child.component.value as string) ?? false) {
        addResidue = false;
        break;
      }
      (vi as Writable<ViewportInstruction>).viewport = child.viewport;
      (vi as Writable<ViewportInstruction>).children = child.children;
    }
    if (addResidue) {
      vi.children.unshift(ViewportInstruction._create(residue!, residueKind));
    }
  }
  (vi as Writable<ViewportInstruction>).recognizedRoute = rr;
  log.trace('createNode after adjustment vi:%s', vi);
  return appendNode(log, node, createConfiguredNode(log, node, vi as ViewportInstruction<ITypedNavigationInstruction_string>, rr, originalInstruction));
}

/**
 * Whether the component of the route of `rr` has no routes of its own. This is asked of the route with the empty
 * path where it matched with all of a path left over: it took nothing of that path, and names a route for it only
 * where its component has routes to go on with.
 */
function hasNoRoutes(rr: $RecognizedRoute): boolean {
  const handler = rr.route.endpoint.route.handler;
  // a still-unresolved lazy route might still have child routes once loaded, so it is treated like a pending promise
  const routes = handler instanceof LazyRoute ? handler._config?.routes : isPromise(handler) ? null : handler.routes;
  return routes?.length === 0;
}

/**
 * Creates the node for an instruction that names a route by its id or by its component, and appends it to `node`.
 *
 * Such an instruction is looked up where the instructions of a call are created, and mostly arrives with its route
 * (`ViewportInstructionTree.create`). It arrives without one when the routes to look among were not known then: for
 * a child of a route whose component is loaded on demand, or configures its routes in a hook of its instance, and
 * for instructions that were created without waiting. It is then looked up here, among the routes of the context of
 * `node`. Its text is never read as a path, and no fallback answers for it: a route that is not found is the error
 * of an unknown route (AUR3405).
 */
function createNodeFromRouteInstruction(
  log: ILogger,
  node: RouteNode,
  vi: ViewportInstruction,
): void | Promise<void> {
  // The route node completes a copy, and the instruction that was passed in stays as authored, as for a path
  // (`createNodeFromStringInstruction`).
  const originalInstruction = vi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>;
  vi = originalInstruction._clone();
  const rr = vi.recognizedRoute;
  if (rr !== null) return appendNode(log, node, createConfiguredNode(log, node, vi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>, rr, originalInstruction));

  const ctx = node.context;
  // For the message of a development build, should the route not be found: what the instruction is in the call of
  // the navigation. A production build prints no such sentence, and does not look.
  let role = TargetRole.child;
  if (__DEV__) {
    const index = ctx.container.get(IRouter).currentTr.instructions.children.indexOf(originalInstruction);
    if (index >= 0) role = index === 0 ? TargetRole.first : TargetRole.later;
  }
  return onResolve(
    ctx._resolveInstruction(vi, null, false, true, role),
    result => createNodeFromGeneratedInstruction(log, node, originalInstruction, result!),
  );
}

function createNodeFromComponentInstruction(
  log: ILogger,
  node: RouteNode,
  vi: ViewportInstruction,
): void | Promise<void> {
  const rc = node.context;
  return onResolve(
    (resolveCustomElementDefinition(vi.component.value, rc.routeConfigContext) as [instruction: ITypedNavigationInstruction_Component, ceDef: CustomElementDefinition | Promise<CustomElementDefinition>])[1],
    ced => onResolve(
      // a component-type instruction may need to resolve lazy routes before the route can be looked up
      rc.routeConfigContext._generateViewportInstruction(
        {
          component: ced,
          params: vi.params ?? emptyObject,
          open: vi.open,
          close: vi.close,
          viewport: vi.viewport,
          children: vi.children,
        },
        node.instruction?.recognizedRoute?.route.endpoint.route.path ?? null,
        true,
      ),
      result => createNodeFromGeneratedInstruction(log, node, vi, result!))
    );
}

/**
 * Appends the node of the route that `vi` names by its id or by its component. `result` is what the context of
 * `node` generated for `vi`: the instruction for the path of that route, and the parameters that the path does not
 * take, which go to the query.
 */
function createNodeFromGeneratedInstruction(
  log: ILogger,
  node: RouteNode,
  vi: ViewportInstruction,
  result: PathGenerationResult,
): void | Promise<void> {
  const { vi: newVi, query } = result;
  // The generated instruction replaces `vi` in the route node, so it has to carry the kind on. A component has a
  // kind as well: the `default` of a viewport can be bound to a component class.
  (newVi as Writable<ViewportInstruction>)._kind = vi._kind;
  node._tree._mergeQuery(query);
  return appendNode(log, node, createConfiguredNode(
    log,
    node,
    newVi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>,
    newVi.recognizedRoute!,
    vi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>));
}

/**
 * For the messages of a development build: the nearest ancestor of `ctx` in which `path` names a route, as
 * [name of the component of that ancestor, the path that its route matched, the spelling that reaches it, name of the
 * component that the spelling is counted from].
 *
 * A page that links to a sibling by its bare name is the most common case: the name is looked up among the child
 * routes of the page, but the route is configured one level up and is reached with '../'. `path` is the name with the
 * rest of its chain ('detail/42'), as the caller recognized it, so that a route with parameters is found too.
 *
 * The spelling is for whoever wrote the call, so it is counted from the component that the call was given for
 * (`ViewportInstructionTree._prefixes`), with one '../' for each level up to the ancestor. While a call is read
 * where it was given, that is the component of `ctx`. But a call is moved up as a whole before its paths are read,
 * by a path that starts with '../' and by a first instruction that names a route of a parent, and `ctx` is then a
 * parent of where the call was given. From a team layout, '../about' is read in the users layout above it. Where
 * the root has a route for it, the spelling from the team layout is '../../about': counted from the users layout,
 * it would be the path that was written. The component is returned with the spelling, so that a message names the
 * one that its path is counted from.
 */
function findRouteOfAncestor(
  ctx: IRouteContext,
  path: string,
  authoredVi: ViewportInstruction | null,
): [ancestor: string, path: string, spelling: string, from: string] | null {
  // - Only an instruction of the navigation itself qualifies. It is read in this very context, and its call says
  //   where it was given, so the levels up to an ancestor can be counted for it. The rest of a longer path and the
  //   default of a viewport are resolved here too, and '../' written there does not lead to a parent of this context.
  // - Not with eager loading. Explaining must leave nothing behind, and there all contexts share one recognizer:
  //   asked like this it answers for the root, and asked relative to an ancestor it memoizes under the combined
  //   path, which a later navigation that splits the same path differently reads back. Without eager loading an
  //   ancestor memoizes here what a navigation in that ancestor memoizes, and no lazy route is loaded.
  // - A parameter route, a catch-all route and an empty path (with the whole path as its residue) match every
  //   name. Only a route that begins with a fixed segment is a route that the path names.
  // - The search must not replace what it explains. An ancestor can throw where this context did not, because a
  //   parameter route decodes what it matches and a name such as '50%' does not decode.
  try {
    const instructions = ctx.container.get(IRouter).currentTr.instructions;
    if (authoredVi !== null && !ctx.options.useEagerLoading && instructions.children.includes(authoredVi)) {
      // The routing context that the call was given for, and one '../' for each level from there up to `ctx`.
      // Instructions that the router created itself, as for what a guard returned, have no note of it: they are
      // counted from `ctx`, and so is a call that was not given for `ctx` or below it.
      const given = instructions._prefixes?.context ?? ctx;
      let moved = '';
      let reached: IRouteContext | null = given;
      for (; reached !== null && reached !== ctx; reached = reached.parent) moved += '../';
      const [from, toCtx] = reached === ctx ? [given, moved] : [ctx, ''];
      for (let ancestor = ctx.parent, up = `${toCtx}../`; ancestor !== null; ancestor = ancestor.parent, up += '../') {
        const rr = ancestor.routeConfigContext.recognize(path)?.[0];
        if (rr !== void 0 && /^[^:*/]/.test(rr.route.endpoint.route.path)) {
          return [ancestor.routeConfigContext.component.name, rr.route.path, `${up}${rr.route.path}`, from.routeConfigContext.component.name];
        }
      }
    }
  } catch { /* no answer */ }
  return null;
}

/**
 * Whether `vi`, an instruction for a child of `node`, is a part of the address that the navigation reads with the
 * legacy syntax (`ViewportInstructionTree._plain`).
 *
 * Every part of such an address has the `configuration` kind, and so has the instruction of every route node above
 * it, up to the root. What the `default` of a viewport names is no part of the address, although it is resolved in
 * the same navigation: its instruction has a kind of its own, and what a route leaves of it is below the route node
 * of that kind.
 */
function isPartOfLegacyAddress(vi: ViewportInstruction, node: RouteNode): boolean {
  if (syntaxOf(node) === null) return false;
  let kind = vi._kind;
  for (let parent = node; kind === InstructionKind.configuration && parent.instruction !== null; parent = parent.context.parent!.node) {
    kind = parent.instruction._kind;
  }
  return kind === InstructionKind.configuration && node.context.container.get(IRouter).currentTr.instructions._plain !== void 0;
}

/**
 * Whether `path`, which names no route in the context of `node`, may be written in the legacy URL syntax while
 * nothing reads that syntax: the navigation runs with a URL that the browser supplied, `LegacyUrlSyntax` is not
 * registered, and the path has one of the characters that the syntax gives a meaning to. `vi` is the instruction
 * that has the path.
 *
 * The error of the unknown route (AUR3401) names `LegacyUrlSyntax` for such a path. It does so as a condition, so
 * any of the characters will do, wherever it stands: a path of the application can have them as text as well
 * ('wiki/Foo_(bar)'), and whoever reads the error knows whether an earlier version of the router wrote the URL.
 *
 * Only a path counts. The `default` of a viewport is resolved in the same navigation, and is no part of the URL.
 */
function mayBeLegacyUrl(vi: ViewportInstruction, node: RouteNode, path: string): boolean {
  return vi._kind === InstructionKind.path
    && syntaxOf(node) === null
    && node.context.container.get(IRouter).currentTr.instructions._isAddress === true
    && /[@+(]/.test(path);
}

function createFallbackNode(
  vi: ViewportInstruction,
  node: RouteNode,
  log: ILogger,
  path: string,
  // `vi` is the copy that the route node completes; this is the instruction as it was passed in.
  authoredVi: ViewportInstruction,
): void | Promise<void> {
  const name = vi.component.value;
  const ctx = node.context;
  if (name === '') return;
  let vp = vi.viewport;
  if (vp === null || vp.length === 0) vp = defaultViewportName;
  const vpa = ctx.getFallbackViewportAgent(vp);
  // What the legacy syntax made of an address is an attempt. When a part of it names no route, the address is read
  // as a plain path, and a fallback is asked there, for that path as a whole. Asked here, it would answer for a part
  // that the address does not have as a plain path.
  const fallback = isPartOfLegacyAddress(vi, node)
    ? null
    : vpa !== null
      ? vpa.viewport._getFallback(vi, node, ctx)
      : ctx.routeConfigContext.config._getFallback(vi, node, ctx);
  if (__DEV__) explainUnknownRoute(log, node, authoredVi, path, vp, fallback !== null);
  if (fallback === null) {
    // A production build prints the code and the parameters only. It has no hint, and keeps the parameters it always
    // had. For a URL that may be written in the legacy URL syntax, the name of what reads that syntax comes behind
    // them: such a URL is opened by the users of an application, and so mostly in a production build.
    const parameters: unknown[] = [name, ctx.routeConfigContext._friendlyPath, vp, name, ctx.routeConfigContext.component.name];
    if (mayBeLegacyUrl(vi, node, path)) parameters.push('LegacyUrlSyntax');
    throw new UnknownRouteError(getMessage(Events.instrNoFallback, ...parameters));
  }

  if (typeof fallback === 'string') {
    // fallback: id -> route -> CEDefn (Route configuration)
    // look for a route first
    log.trace(`Fallback is set to '${fallback}'. Looking for a recognized route.`);
    const rd = ctx.routeConfigContext.childRoutes.find(x => !(x instanceof Promise) && x.id === fallback);
    if (rd !== void 0) {
      return appendNode(log, node, onResolve(
        rd instanceof LazyRoute ? rd._resolve() : rd,
        $rd => createNode(log, $rd, node, vi as ViewportInstruction<ITypedNavigationInstruction_string>)
      ));
    }

    log.trace(`No route configuration for the fallback '${fallback}' is found; trying to recognize the route.`);
    const [rr] = ctx.routeConfigContext.recognize(fallback, true) ?? [null];
    if (rr !== null && rr.residue !== fallback) return appendNode(log, node, createConfiguredNode(log, node, vi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>, rr, null));
  }

  // fallback is not recognized as a configured route; treat as CE and look for a route configuration.
  log.trace(`The fallback '${fallback}' is not recognized as a route; treating as custom element name.`);
  return onResolve(
    resolveRouteConfiguration(fallback, false, ctx.routeConfigContext.config, null, ctx.routeConfigContext),
    rc => appendNode(log, node, createNode(log, rc, node, vi as ViewportInstruction<ITypedNavigationInstruction_string>))
  );

  /**
   * Creates route node from the given RouteConfig `rc` for a unknown path (non-configured route).
   */
  function createNode(
    log: ILogger,
    rc: RouteConfig,
    node: RouteNode,
    vi: ViewportInstruction<ITypedNavigationInstruction_string>,
  ): RouteNode | Promise<RouteNode> {
    // we aren't migrating the parameters for missing route
    const rr = new $RecognizedRoute(
      new RecognizedRoute(
        new Endpoint(
          new ConfigurableRoute(rc.path[0], rc.caseSensitive, rc),
          []
        ),
        rc.path[0],
        emptyObject
      ),
      null);
    // Do not pass on any residue. That is if the current path is unconfigured/what/ever ignore the rest after we hit an unconfigured route.
    // If need be later a special parameter can be created for this.
    vi.children.length = 0;
    return createConfiguredNode(log, node, vi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>, rr, null);
  }
}

/**
 * Development only (AUR3401, AUR3410, AUR3413, AUR3414): says what is known about `path`, which names no route in
 * the context of `node`. `authoredVi` is the instruction that has the path, as it was passed in, and `viewport` the
 * viewport that it asks for.
 *
 * A path that is written as something else than a path, the id of a route or the legacy URL syntax, gets a warning
 * that says so, with or without a fallback (`warnOfOtherReadings`): the navigation ends as it does for any path
 * that names no route, and only the warning tells what the path is.
 *
 * Without a fallback that is the error of the unknown route, which is thrown here with a hint
 * (`describeUnknownRoute`). With a fallback nothing fails, and a warning names the route of an ancestor that the
 * path matches (`findRouteOfAncestor`).
 */
function explainUnknownRoute(
  log: ILogger,
  node: RouteNode,
  authoredVi: ViewportInstruction,
  path: string,
  viewport: string,
  hasFallback: boolean,
): void {
  const ctx = node.context;
  const name = authoredVi.component.value;
  const at = ctx.routeConfigContext._friendlyPath;
  const component = ctx.routeConfigContext.component.name;
  const instructions = ctx.container.get(IRouter).currentTr.instructions;
  const isUrl = instructions._isAddress === true;
  const isLegacyUrl = mayBeLegacyUrl(authoredVi, node, path);
  const written = findWrittenPath(node, authoredVi);
  // Said first: where one applies, it is mostly all that is wrong with the path. Not for a URL that has a character
  // of the legacy URL syntax and fails: the error says of such a URL what there is to say.
  const said = isLegacyUrl && !hasFallback ? [] : warnOfOtherReadings(log, node, authoredVi, written, path, isUrl, hasFallback);
  const found = findRouteOfAncestor(ctx, path, authoredVi);
  // A prefix at the start of one instruction selects the routing context for every instruction of its call. So
  // where the call has several, a path with a prefix is no answer inside that call.
  const inACallOfItsOwn = (spelled: string): string => instructions.children.length > 1
    ? ` In a call with several instructions, a '../' or '/' at the start of one of them sets the routing context for all of them, so navigate to '${spelled}' in a call of its own.`
    : '';
  if (!hasFallback) {
    const hint = describeUnknownRoute(node, authoredVi, path, found, said, inACallOfItsOwn)
      // The question of the routes list is all that there is to say. A URL that the legacy URL syntax reads as
      // starting with a route gets one more sentence, which names what reads that syntax.
      ?? `did you forget to add '${name}' to the routes list of the route decorator of '${component}'?${isLegacyUrl && startsWithRoute(written.passed, path) ? ` ${legacyUrlAdvice}` : ''}`;
    throw new UnknownRouteError(getMessage(Events.instrNoFallback, name, at, viewport, hint));
  }
  // The fallback answers, so nothing fails, and a link to a page of the parent shows the not-found page instead
  // of an error. Say so before the fallback takes over.
  // Not in a page without child routes: it has no viewport to show a fallback in, so the fallback that its route
  // configuration has, mostly inherited from the root, fails there on the missing viewport (AUR3174) or as an
  // unknown element (AUR3552), and "the fallback is shown" would be untrue.
  if (found !== null && !ctx._isLeaf) {
    // After an instruction that names a route or a component, the path with '../' needs a call of its own for
    // another reason than in a call of paths: a path takes no prefix there at all (AUR3408).
    const ownCall = isBehindOrBelowRoute(authoredVi, node)
      ? ` After a route or a component in the same call, a path cannot start with '/' or '../', so navigate to '${found[2]}' in a call of its own.`
      : inACallOfItsOwn(found[2]);
    log.warn(getMessage(Events.instrFallbackForRouteOfAncestor, name, at, found[0], found[3], found[2], ownCall));
  }
}

/**
 * Development only (AUR3401): the hint of the error for `path`, which names no route in the context of `node`, or
 * `null` where nothing is known about the path. It is the first of these that applies:
 *
 * - The usual mistake is a path that names a route of an ancestor, so the hint says how that route is reached: by
 * a path that starts with '../', and from which component that path is counted (`found`, from
 * `findRouteOfAncestor`), or else by its absolute path (`findAbsolutePathOfRoute`). After or below a route of the
 * same call a path takes no prefix, neither '../' nor '/' (AUR3408): the spelling with '../' is no answer there,
 * and the absolute path only in a call of its own. `inACallOfItsOwn` adds the same for a call with several
 * instructions.
 * - Where a warning has said what the path is (`said`), the hint has what each warning gave to say here, and names
 * the warnings: an error is read in places that a warning does not reach.
 */
function describeUnknownRoute(
  node: RouteNode,
  authoredVi: ViewportInstruction,
  path: string,
  found: ReturnType<typeof findRouteOfAncestor>,
  said: readonly SaidOfPath[],
  inACallOfItsOwn: (spelled: string) => string,
): string | null {
  const ctx = node.context;
  // The absolute path is for what is read as a path. The `default` of a viewport is not: a '/' in front of it
  // selects nothing.
  const isPath = authoredVi._kind === InstructionKind.path;
  const takesNoPrefix = isPath && isBehindOrBelowRoute(authoredVi, node);
  const relative = takesNoPrefix ? null : found;
  if (relative !== null) {
    return `'${relative[1]}' matches a route in the routes list of '${relative[0]}'; from '${relative[3]}' that route is '${relative[2]}'.${inACallOfItsOwn(relative[2])}`;
  }
  const absolute = isPath ? findAbsolutePathOfRoute(ctx, path) : null;
  if (absolute !== null) {
    return `'${absolute[1]}' matches a route in the routes list of '${absolute[0]}'; its absolute path is '${absolute[2]}'.${takesNoPrefix
      ? ` After a route or a component in the same call, or below one, a path cannot start with '/'. Navigate to that path in a call of its own.`
      : inACallOfItsOwn(absolute[2])}`;
  }
  if (said.length === 0) return null;

  const codes = said.map(x => x.code);
  return `${said.map(x => x.gist).join(' ')} ${codes.length > 1 ? `The warnings ${codes.join(' and ')}, logged before this error, have` : `The warning ${codes[0]}, logged before this error, has`} the details.`;
}

/**
 * Development only: what a warning says about a path that names no route. `text` is what the warning has after the
 * path and its routing context, and `gist` is what the error of the navigation says of it: what the path is, and
 * what to write in its place in code.
 */
type PathDescription = { readonly text: string; readonly gist: string };

/** Development only: a warning that was written about a path, by its code, with what the error says of it. */
type SaidOfPath = { readonly code: string; readonly gist: string };

/**
 * Development only: where a path that names no route was written.
 *
 * A path gets to the routing context in which it names no route in one of two ways. It is an instruction there: an
 * instruction of the call, or one below a route of the call. Or it is what the routes above left of a longer path.
 * A message that says what to write has to say it for the whole path, from where its author wrote it.
 */
type WrittenPath = {
  /** The instruction that has the whole path: an instruction of the call, or one below a route of the call. */
  readonly vi: ViewportInstruction;
  /** The route node of the routing context that this instruction starts at, after the prefix of its path. */
  readonly start: RouteNode;
  /** What the routes took of the path before the rest of it named no route, outermost first. */
  readonly taken: readonly string[];
  /** Whether no route took any text: the path that names no route is the whole path. */
  readonly isUnread: boolean;
  /**
   * The routing contexts that had the path unread, nearest first: the one in which it names no route, and each
   * context above it that handed the path on through a route with the empty route path. Where the path is unread
   * as a whole, the last of them is the context of `start`.
   */
  readonly passed: readonly IRouteContext[];
  /** Whether that instruction is one of the call. */
  readonly isOfCall: boolean;
  /** Whether it is the first instruction of the call. */
  readonly isFirst: boolean;
  /** What the author of the path wrote before it: `/`, a run of `../`, or nothing. */
  readonly prefix: string;
  /** The routing context that the call was given for: the lookup of a route id in its first instruction starts there. */
  readonly given: IRouteContext;
};

/**
 * Development only: where the path that `authoredVi` has in the context of `node` was written (`WrittenPath`).
 *
 * While the instruction is none of the call, and the node above has a path, it is what the route of that node left
 * of a path, and the search goes on with that route, one level up. It ends at the routing context that the path was
 * written for.
 */
function findWrittenPath(node: RouteNode, authoredVi: ViewportInstruction): WrittenPath {
  const instructions = node.context.container.get(IRouter).currentTr.instructions;
  const targets = instructions.children;
  const passed = [node.context];
  const taken: string[] = [];
  let isUnread = true;
  let vi = authoredVi;
  let start = node;
  while (!targets.includes(vi) && start.instruction?._kind === InstructionKind.path) {
    const text = start.instruction.toUrlComponent(false);
    vi = start._originalInstruction!;
    start = start.context.parent!.node;
    if (text.length > 0) {
      isUnread = false;
      taken.unshift(text);
    } else if (isUnread) {
      passed.push(start.context);
    }
  }
  const index = targets.indexOf(vi);
  const written = instructions._prefixes;
  return {
    vi,
    start,
    taken,
    isUnread,
    passed,
    isOfCall: index >= 0,
    isFirst: index === 0,
    prefix: index < 0 ? '' : written?.prefixes[index] ?? '',
    given: index === 0 ? written?.context ?? start.context : start.context,
  };
}

/**
 * Whether `ctx` has a route that a lookup by the route id `id` finds: by its route id, or by the one that it had
 * before its component was loaded.
 */
function hasRouteWithId(ctx: IRouteContext, id: string): boolean {
  return ctx.routeConfigContext.childRoutes.some(x => !isPromise(x) && (x.id === id || x instanceof RouteConfig && x._idBeforeLoad === id));
}

/**
 * Development only: whether a lookup by the route id `id` that starts at `from` finds a route before it gets to
 * `to`, a routing context above `from`. Such a route answers in the place of every route further up.
 */
function isAnsweredBelow(id: string, from: IRouteContext, to: IRouteContext): boolean {
  for (let ctx: IRouteContext | null = from; ctx !== null && ctx !== to; ctx = ctx.parent) {
    if (hasRouteWithId(ctx, id)) return true;
  }
  return false;
}

/**
 * Development only (AUR3413, AUR3414): warns where `path`, which names no route in the context of `node`, is
 * written as something that a path is not read as: the route id of a route (`describePathAsRouteId`), or the legacy
 * URL syntax (`describeLegacySyntax`). Returns the warnings that it wrote, each with what the error of the
 * navigation says of it. `authoredVi` is the instruction that has the path, as it was passed in, and `written` says
 * where the path was written. `isUrl` says that the navigation runs with a URL that the browser supplied, and
 * `hasFallback` that a fallback answers for the path.
 *
 * This is about a path that the navigation was given, and that is read as a path and as nothing else. The `default`
 * of a viewport can be the route id of a route as it is, and what `LegacyUrlSyntax` made of a URL is an attempt to
 * read that URL with the syntax. A navigation that keeps the page, and one that shows the page before again, runs
 * with the instructions of a page that was opened earlier, when all of this was said.
 *
 * A URL of the browser is such a path where `LegacyUrlSyntax` is not registered. Where it is, the URL was read with
 * that syntax first, which reads the route id of a route as well: it names no route either way, and the warnings
 * would have nothing to add.
 *
 * A URL can also have a path that the application wrote itself. The router writes the path of a navigation into
 * the URL, also where a fallback answered for it, and the browser comes back to that URL on Back. Whoever wrote the
 * path was told what to write when it named no route, and the words for a URL would be about another cause, an
 * earlier version of the router. So each path that somebody was told about is kept (`Router._said`), and a URL
 * with that path gets no warning. That holds while a fallback answers for it: where the navigation fails, its error
 * has what the warning says.
 */
function warnOfOtherReadings(log: ILogger, node: RouteNode, authoredVi: ViewportInstruction, written: WrittenPath, path: string, isUrl: boolean, hasFallback: boolean): SaidOfPath[] {
  const router = node.context.container.get(IRouter);
  const tr = router.currentTr;
  const said: SaidOfPath[] = [];
  if (authoredVi._kind !== InstructionKind.path || tr._keepsPage || tr._restoresPage === true || isUrl && syntaxOf(node) !== null) return said;

  const at = node.context.routeConfigContext._friendlyPath;
  const known = router._said ??= new Set();
  const warn = (code: Events.instrRouteIdAsPath | Events.instrLegacySyntaxInPath, description: PathDescription | null): void => {
    if (description === null) return;
    // What the warning starts with in either of its forms: which path it is about, and where that names no route.
    const about = getMessage(code, path, at, '');
    if (!isUrl) known.add(about);
    else if (hasFallback && known.has(about)) return;
    log.warn(getMessage(code, path, at, description.text));
    said.push({ code: `AUR${code}`, gist: description.gist });
  };
  // What the path has of the legacy URL syntax is looked at first: where it has something, the other warning says
  // what the path is, and leaves what to write to this one.
  const legacy = describeLegacySyntax(node, written, path, isUrl);
  warn(Events.instrRouteIdAsPath, describePathAsRouteId(written, path, isUrl, legacy));
  warn(Events.instrLegacySyntaxInPath, legacy);
  return said;
}

/**
 * Development only (AUR3413): what `path` is where it names no route and is the route id of a route, or starts with
 * one, and what to write in its place (`describeRouteWithId`). `null` where it is no such route id. `written` says
 * where the path was written, and `legacy` is what the path has of the legacy URL syntax, where it has something.
 *
 * A path is matched against route paths only, and a route id in its place is a mistake that is easy to make: the
 * legacy URL syntax reads a route id wherever a path can be, and a name from Aurelia 1, written as a string in a
 * page, is mostly the route id of a route of a parent. So the route ids are those of the routes of three kinds of
 * routing contexts, nearest first: the context in which the path names no route; each context above it that handed
 * the path on to it unread, through a route with the empty route path; and, where that leads to the context that
 * the path was written for, every parent of that context. What a route that has text left of a longer path was
 * meant for the routes of that route, and no further up.
 *
 * Only a route id that is written counts, on the route or by its component. A route id that nobody wrote is the
 * first route path of its route, and a path that names a route of a parent like that has a hint of its own
 * (`findRouteOfAncestor`). The same holds for a route id that is written and is a route path of its own route as
 * well: the text is as much a route path of that route as its route id.
 *
 * `isUrl` says that the path comes from a URL that the browser supplied, which nobody wrote.
 */
function describePathAsRouteId(written: WrittenPath, path: string, isUrl: boolean, legacy: LegacyDescription | null): PathDescription | null {
  const { start, taken, isUnread, isFirst } = written;
  const contexts = [...written.passed];
  // The instructions of one call share one routing context, and what is below a route is looked up among the routes
  // of that route. So only in the place of the first instruction does a path lead to a route of a parent, with
  // '../', or a route id, which is looked up in the parents as well.
  const below = contexts.length - 1;
  if (isUnread && isFirst) {
    for (let parent = start.context.parent; parent !== null; parent = parent.parent) contexts.push(parent);
  }

  // The whole path can be a route id, and so can the first segment of a longer one: the legacy URL syntax reads a
  // route id in each segment.
  const candidates: [id: string, rest: string | null][] = [[path, null]];
  const slash = path.indexOf('/');
  if (slash > 0) candidates.push([path.slice(0, slash), path.slice(slash + 1)]);
  for (const [id, rest] of candidates) {
    for (let i = 0; i < contexts.length; ++i) {
      const routes = contexts[i].routeConfigContext;
      const route = findRouteWithId(routes, id);
      // A path that is a route path of that very route, or a longer one that starts like such a route path, was
      // written as a path of the route. It names no route for another reason: it was written in a component below,
      // or it has a value that a parameter of the route does not take.
      if (route === void 0 || route.path.some(x => x === id || rest !== null && x.split('/')[0] === id)) continue;

      // A path to the route, from where the path was written: absolute where that is the root, as the message for
      // a route id that names no route writes a path (`describeUnknownTarget`), and else with '../' for each level
      // up, after the prefix that the author of the path wrote. Such a path is a navigation of the same routing
      // context as the path that it takes the place of, so everything above that context stays as it is. A path
      // from the root would replace all that the root shows.
      const up = '../'.repeat(Math.max(i - below, 0));
      const isAbsolute = isFirst && start.context.isRoot;
      const toPath = (routePath: string): string => {
        const whole = [...taken, routePath].filter(part => part.length > 0).join('/');
        // A path without text is the own route of a context. Written as './', it is not taken for a missing value.
        return isAbsolute ? `/${whole}` : `${written.prefix}${up}${whole}` || './';
      };
      // A route id in the place of the path is looked up in the context that the call was given for and, as the
      // first instruction of a call, in the parents of that context. The first context that has a route for it
      // answers, also by a route id that nobody wrote. So the route id finds this route only where the route is not
      // below the context that the path was written for, and where no context on the way answers first.
      const isFoundById = isUnread && i >= below
        && !contexts.slice(below, i).some(x => hasRouteWithId(x, id))
        && !isAnsweredBelow(id, written.given, start.context);
      return describeRouteWithId(route, path, routes._friendlyPath, rest, toPath, isFoundById, taken.length === 0, isUrl, legacy);
    }
  }
  return null;
}

/**
 * Development only (AUR3413): warns where a link has a path, or a path is generated for one, that is the route id
 * of a route of the routing context that it starts at, and matches no route path there. `instructions` are what was
 * created for the link or for the generator.
 *
 * An href and a generated path are written from a path as it is given, whether it names a route or not. So nothing
 * else says what such a path is before a navigation with it fails, or ends at a fallback (`describePathAsRouteId`).
 * Nothing is said while the routes of the context are still being resolved: one of those can have the path.
 *
 * A template can have such a link in every row of a list, and can generate such a path every time it is rendered.
 * So each message is written once (`warnOnce`).
 *
 * @internal
 */
export function warnOfRouteIdPaths(instructions: ViewportInstructionTree): void {
  const ctx = instructions.options.context as IRouteContext;
  const routes = ctx.routeConfigContext;
  if (routes.allResolved !== null) return;

  const at = routes._friendlyPath;
  const written = instructions._prefixes;
  instructions.children.forEach((instruction, index) => {
    if (instruction._kind !== InstructionKind.path) return;
    const path = instruction.component.value as string;
    const route = findRouteWithId(routes, path);
    // A route id that is a route path of its own route as well is no mistake, and a common thing to write
    // ({ id: 'home', path: 'home' }). Such a path is a path of that route, so the recognizer is not asked about it
    // for every link that has it.
    if (route === void 0 || route.path.includes(path) || !namesNoRoute(ctx, path)) return;

    // The path starts at the context, and so does a path that is written in its place: after the prefix that its
    // author wrote. As at a miss, it is absolute at the root, in the place of the first instruction of a call: after
    // a route, a path cannot start with '/'.
    const isFirst = index === 0;
    const prefix = written?.prefixes[index] ?? '';
    const toPath = (routePath: string): string => isFirst && ctx.isRoot ? `/${routePath}` : `${prefix}${routePath}` || './';
    // The route id is looked up from where the instructions were given. A prefix can have led away from there.
    const isFoundById = !(isFirst && written !== void 0 && isAnsweredBelow(path, written.context, ctx));
    const { text } = describeRouteWithId(route, path, at, null, toPath, isFoundById, true, false, null);
    const router = ctx.container.get(IRouter);
    warnOnce(router, router._logger, getMessage(Events.instrRouteIdAsPath, path, at, text));
  });
}

/**
 * Whether `path` names no route among the routes of `ctx`, as a navigation tells it
 * (`createNodeFromStringInstruction`): the routes have nothing for the path, or only the route with the empty path,
 * which takes nothing of it and has no routes that could. A path that a route takes names that route, also where it
 * is a parameter route.
 *
 * This is a question, so the recognizer is asked in the way that leaves nothing behind in it (`recognizeIn`).
 */
function namesNoRoute(ctx: IRouteContext, path: string): boolean {
  try {
    const [answer] = recognizeIn(ctx.node, path) ?? [];
    return answer === void 0 || answer.residue === path && hasNoRoutes(answer);
  } catch {
    // A parameter route decodes what it matches, and throws for a path that does not decode. Nothing is known
    // about such a path, and the question must not fail whoever asked it.
    return false;
  }
}

/**
 * The route of `routes` that has `id` as an id which is written: on the route, or by its component. A route whose
 * id is its first path, because nobody wrote one, is known by that path and not by an id.
 */
function findRouteWithId(routes: IRouteConfigContext, id: string): RouteConfig | LazyRoute | undefined {
  return routes.childRoutes.find((x): x is RouteConfig | LazyRoute => !isPromise(x) && x._idSource !== RouteIdSource.path && x.id === id);
}

/** Development only: what a message says of a path that comes from a URL of the browser, which nobody wrote. */
const fromTheUrl = 'The path comes from the URL that the browser opened.';

/**
 * Development only (AUR3401, AUR3413, AUR3414): what a URL of the browser is told in the place of what to write.
 * Nobody wrote such a URL, and `LegacyUrlSyntax` reads it where an earlier version of the router wrote it. That is
 * said as a condition: the same text can be a URL of the application as it is now, with a mistake in it. And it is
 * said only where registering can open the URL (`startsWithRoute`).
 */
const legacyUrlAdvice = 'If an earlier version of the router wrote this URL, register LegacyUrlSyntax (an export of \'@aurelia/router\') along with RouterConfiguration to have URLs read in the legacy URL syntax.';

/**
 * Development only (AUR3401, AUR3414): whether `path`, which names no route, starts with a route as the legacy URL
 * syntax reads it. `contexts` are the routing contexts that had the path unread (`WrittenPath.passed`).
 *
 * That is told without the grammar of the syntax, which only `LegacyUrlSyntax` brings into an application. The
 * syntax reads the first segment of the path as its first route, up to a `+`, and without the name of a viewport
 * and a list of values at its end. So the URL starts with a route where that text is a route id in one of the
 * contexts, or matches a route path in the first of them: the others have handed the path on, and matched nothing.
 * Where it does not, registering `LegacyUrlSyntax` would not open the URL.
 */
function startsWithRoute(contexts: readonly IRouteContext[], path: string): boolean {
  const [first] = splitLegacySiblings(path.split(/[?#]/, 1)[0]);
  const name = first.split('/', 1)[0].replace(/@[a-z\d-]+$/i, '').replace(/\([^()]*\)$/, '');
  return name.length > 0 && contexts.some((ctx, i) => hasRouteWithId(ctx, name) || i === 0 && !namesNoRoute(ctx, name));
}

/**
 * Development only: a spelling as a message gives it. `both` has the forms for a template and for code, and `code`
 * the one for code alone.
 */
type Spelling = { readonly both: string; readonly code: string };

/** Development only: a plain path as a message spells it, and with `values` a path that takes them from `params`. */
function spellPath(path: string, values: string | null = null): Spelling {
  return values === null
    ? { both: pathSpellings(path), code: asSource(path) }
    : { both: pathWithParamsSpellings(path, values), code: `{ path: ${asSource(path)}, params: ${values} }` };
}

/** Development only: a route id in `route` as a message spells it, with `values` in `params` where it has any. */
function spellRoute(id: string, values: string | null = null): Spelling {
  return { both: routeSpellings(id, values), code: values === null ? `{ route: ${asSource(id)} }` : `{ route: ${asSource(id)}, params: ${values} }` };
}

/**
 * Development only (AUR3413): the text for `path`, which names no route and is the route id of `route`, or starts
 * with it: what the path is, and what to write in its place. `where` names the routing context that has the route.
 * `rest` is `null` where the whole path is the route id. Where only its first segment is, `rest` is what follows
 * that segment.
 *
 * `toPath` writes a path among the routes of that context as it has to be written in the place of the path.
 * `isFoundById` says whether the route id, written in that place where a route id goes, is looked up among those
 * routes, and `isWholePath` whether `path` is all that its author wrote, and not what a route left of a longer path.
 *
 * The route is named by its first route path. Which spellings there are depends on whether that route path takes
 * values (`requiredParameters`), and on the rest:
 *
 * - Without values, the path to the route is the route path without its optional parameters, with the rest after
 * it. The route id is a second spelling where there is no rest.
 * - With values and without a rest, both spellings take the values from `params`, and the route id comes first: a
 * path with values is the less common thing to write.
 * - With values and a rest that fits them (`fitRest`), the path has each value in the place of its parameter, and
 * the route id has the values in `params`.
 * - With a rest that does not fit, the spellings are those without a rest, and the text says that they leave the
 * rest out.
 *
 * Where the path has something of the legacy URL syntax as well (`legacy`), the warning for that has a spelling for
 * the whole path, and this text only says what the path is.
 *
 * `isUrl` says that the path comes from a URL that the browser supplied. Nobody wrote it, so the text names the
 * path to the route where one can be written, and what reads a route id in a URL: `LegacyUrlSyntax` opens such a
 * URL only where the route takes no value.
 */
function describeRouteWithId(
  route: RouteConfig | LazyRoute,
  path: string,
  where: string,
  rest: string | null,
  toPath: (path: string) => string,
  isFoundById: boolean,
  isWholePath: boolean,
  isUrl: boolean,
  legacy: LegacyDescription | null,
): PathDescription {
  const id = route.id;
  const [routePath] = route.path;
  const itIs = `the route id of a route in '${where}'`;
  const whatItIs = `${rest === null ? `it is ${itIs}` : `its first segment, '${id}', is ${itIs}`}, and that route has the route path '${routePath}'`;
  const gist = rest === null ? `'${path}' is ${itIs}` : `The first segment of '${path}', '${id}', is ${itIs}`;

  const names = requiredParameters(routePath);
  const takesValues = names.length > 0;
  const fit = takesValues && rest !== null ? fitRest(routePath, rest) : null;
  // The path to the route as a plain path, where there is one: for a route that takes values, the rest has them.
  const plain = takesValues ? fit?.path ?? null : pathBelowRoute(routePath, rest);

  if (isUrl) {
    const named = plain === null || legacy !== null ? '' : `; the path to that route is '${toPath(plain)}'`;
    const advice = takesValues || legacy !== null ? '' : ` ${legacyUrlAdvice.slice(0, -1)}, in which a route id can take the place of a path.`;
    return { text: `${whatItIs}${named}. ${fromTheUrl}${advice}`, gist: `${gist}${named}.${advice}` };
  }
  if (legacy !== null) {
    return { text: `${whatItIs}.${legacy.hasSpelling ? ' The warning AUR3414, logged with this one, has a spelling for the whole path.' : ''}`, gist: `${gist}.` };
  }

  const spellings: [sentence: string, code: string][] = [];
  let leavesOut = '';
  if (plain !== null) {
    const asPath = spellPath(toPath(plain));
    if (rest === null) {
      spellings.push([`Write the path to that route (${asPath.both}).`, asPath.code]);
      if (isFoundById) spellings.push([`Or use the route id in 'route' (${spellRoute(id).both}).`, spellRoute(id).code]);
    } else if (fit === null) {
      spellings.push([`Write the path to that route in place of '${id}' (${asPath.both}).`, asPath.code]);
    } else {
      spellings.push([`Write the path to that route with each value in place of its parameter (${asPath.both}).`, asPath.code]);
      // A value with a slash is escaped where it is written from `params`: that would be another URL.
      const asId = spellRoute(id, describeValue(fit.values));
      if (isFoundById && !fit.hasSlash) spellings.push([`Or use the route id in 'route', with the values in 'params' (${asId.both}).`, asId.code]);
    }
  } else {
    const values = placeholderValues(names);
    const asPath = spellPath(toPath(routePath), values);
    const asId = spellRoute(id, values);
    if (isFoundById) {
      spellings.push(
        [`Use the route id in 'route', with the values in 'params' (${asId.both}).`, asId.code],
        [`Or write the path to that route, with the values in 'params' (${asPath.both}).`, asPath.code],
      );
    } else {
      spellings.push([`Write the path to that route, with the values in 'params' (${asPath.both}).`, asPath.code]);
    }
    if (rest !== null) leavesOut = ` ${isFoundById ? 'These spellings leave' : 'This spelling leaves'} out what follows '${id}' in the path.`;
  }
  return {
    text: `${whatItIs}. ${spellings.map(([sentence]) => sentence).join(' ')}${leavesOut}`,
    // The error quotes the path that names no route. Where that is what a route left of a longer path, a spelling
    // for the whole path does not go in its place, and is left to the warning.
    gist: `${gist}.${isWholePath ? ` In its place, write ${spellings.map(([, code]) => code).join(' or ')}.` : ''}`,
  };
}

/**
 * Development only: the path that leads to a route which takes no values, by its route path `routePath`, and on
 * with `rest`: the route path without its optional parameters, and the rest after it.
 */
function pathBelowRoute(routePath: string, rest: string | null): string {
  const own = withoutOptionalParameters(routePath);
  return rest === null ? own : own.length > 0 ? `${own}/${rest}` : rest;
}

/**
 * Development only (AUR3413, AUR3414): how `rest`, what follows a route id in a path, fits the parameters of
 * `routePath`, the route path of that route. Returns the route path with each value in the place of its parameter,
 * and the values by the names of their parameters, as `params` takes them: without the escapes that a path has.
 * `hasSlash` says that one of the values has a slash. `null` where the rest does not fit.
 *
 * The legacy URL syntax reads the segments after a route id as routes below that route. Whoever wrote them after
 * the route id of a route with parameters mostly meant the values. So the rest fits where each of its segments has a
 * parameter in its place: the parameters are the last segments of the route path, each segment satisfies the
 * constraint of its parameter, every parameter that needs a value has a segment, and no segment is left over,
 * unless the last parameter takes the rest of a path (`*name`).
 */
function fitRest(routePath: string, rest: string): { path: string; values: Record<string, string>; hasSlash: boolean } | null {
  const segments = routePath.split('/');
  const first = segments.findIndex(x => x.startsWith(':') || x.startsWith('*'));
  const given = rest.split('/');
  if (first < 0 || given.includes('')) return null;

  const path = segments.slice(0, first);
  const values: Record<string, string> = {};
  let hasSlash = false;
  let next = 0;
  try {
    for (const segment of segments.slice(first)) {
      if (segment.startsWith('*')) {
        // The rest of a path needs a value, and takes every segment that is left.
        if (next === given.length) return null;
        const taken = given.slice(next);
        next = given.length;
        hasSlash = taken.length > 1;
        path.push(...taken);
        values[segment.slice(1)] = taken.map(decodeURIComponent).join('/');
        continue;
      }
      // A parameter as the route recognizer reads it: its name, a constraint, and the mark of an optional one.
      const parameter = /^:([^?\s{}]+)(?:\{\{(.+)\}\})?(\?)?$/.exec(segment);
      if (parameter === null) return null;
      const [, name, constraint, optional] = parameter;
      if (next === given.length) {
        if (optional === void 0) return null;
        continue;
      }
      const value = given[next++];
      if (constraint !== void 0 && !new RegExp(constraint).test(value)) return null;
      path.push(value);
      values[name] = decodeURIComponent(value);
    }
  } catch {
    // A segment that does not decode is no value that `params` could have.
    return null;
  }
  return next < given.length ? null : { path: path.join('/'), values, hasSlash };
}

/** Development only (AUR3414): what the warning says about a path, and whether it has a spelling for the whole path. */
type LegacyDescription = PathDescription & { readonly hasSpelling: boolean };

/**
 * Development only (AUR3414): the text for `path`, which names no route in the context of `node`, where it looks
 * like the legacy URL syntax. `null` where nothing looks like it. `written` says where the path was written, and
 * `isUrl` that it comes from a URL that the browser supplied.
 *
 * That syntax gives a meaning to `+`, `@` and parentheses, and a path gives them none: they are text like any
 * other. A path that was written for an earlier version of the router can have them with that meaning, and names
 * no route for that reason alone. But the same characters are common in paths that mean them as text
 * ('wiki/Foo_(bar)', 'c++-guide', 'jane@acme.com'), and an application whose fallback shows a page for any path
 * navigates with such paths all the time. So the path is looked at for the three shapes that the syntax has these
 * characters in, and not for the characters (`findLegacyShapes`). The grammar of the syntax is not asked: only
 * `LegacyUrlSyntax` brings it into an application.
 *
 * The text has up to three parts. The first says what the syntax reads in the path, for each shape that the path
 * has. The second is one spelling for the whole string as its author wrote it, which does what the syntax read
 * (`spellLegacyString`); there is none where no instruction does that. The third says what a URL does with a
 * spelling that has several routes or names a viewport: a string with such a shape was mostly written to get a URL
 * that carries both.
 *
 * Nobody wrote a URL, so its text has the first part, and names what reads the syntax in a URL where registering
 * that can open the URL (`startsWithRoute`).
 *
 * The query and the fragment are not looked at. A path can still have them, because a string in an array is not
 * split into the three.
 */
function describeLegacySyntax(node: RouteNode, written: WrittenPath, path: string, isUrl: boolean): LegacyDescription | null {
  const shapes = findLegacyShapes(path.split(/[?#]/, 1)[0]);
  if (shapes === null) return null;

  // The whole string, which starts where its author wrote it. The path can be what the routes above left of it.
  const string = String(written.vi.component.value).split(/[?#]/, 1)[0];
  // A `+` separates routes only where the path has that shape: 'top+10@side' is one route.
  const parts = shapes.hasSiblings ? splitLegacySiblings(string) : [string];

  // From the outside in: the routes of a path, then what belongs to one route.
  const clauses: string[] = [];
  const quoted: string[] = [];
  if (shapes.hasSiblings) {
    clauses.push(`'+' separates the routes of sibling viewports (here ${andList(parts)})`);
    quoted.push('+');
  }
  if (shapes.viewport !== null) {
    clauses.push(`'@${shapes.viewport}' names the viewport of the route before it`);
    quoted.push(`@${shapes.viewport}`);
  }
  if (shapes.values !== null) {
    clauses.push(`'(${shapes.values})' holds the values for the parameters of the route before it`);
    quoted.push(`(${shapes.values})`);
  }
  const reading = `in the legacy URL syntax, ${andList(clauses, false)}; in a path ${clauses.length > 1 ? 'they are' : 'it is'} ordinary text.`;
  const gist = `'${path}' is written in the legacy URL syntax (it has ${andList(quoted)}).`;
  if (isUrl) {
    return { text: [reading, fromTheUrl, ...startsWithRoute(written.passed, path) ? [legacyUrlAdvice] : []].join(' '), gist, hasSpelling: false };
  }

  const spelling = spellLegacyString(node, written, string, parts, shapes.values !== null);
  if (spelling === null) return { text: reading, gist, hasSpelling: false };

  const sentences = [reading, spelling.sentence];
  if (spelling.hasPlaceToFill) sentences.push('A value without a name goes in \'params\' under the name of its parameter.');
  if (spelling.forUrl !== null) {
    sentences.push(syntaxOf(node) !== null
      ? 'LegacyUrlSyntax reads URLs; a string that is given to load or to a link is always a path.'
      : `A URL carries ${spelling.forUrl === 'siblings' ? 'the routes of sibling viewports' : 'a viewport that is chosen for one navigation'} only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`);
  }
  // The error has the spelling only where it can be written as it is, in the place of the path that the error
  // quotes: not with a condition, not with a place to fill in, and not for more than that path.
  const isForTheError = spelling.code !== null && !spelling.hasCondition && !spelling.hasPlaceToFill && written.taken.length === 0;
  return {
    text: sentences.join(' '),
    gist: isForTheError ? `${gist} In its place, write ${spelling.code}.` : gist,
    hasSpelling: spelling.code !== null,
  };
}

/**
 * Development only (AUR3414): the shapes of the legacy URL syntax that `text` has, each by the first of its kind,
 * or `null` where it has none.
 *
 * - `reports+settings`: a `+` between two parts that each start with a letter, as the names of routes do.
 * - `reports@side`: an `@` after text of the same segment, and before a name of letters, digits and hyphens that
 * ends the segment. A name with a dot, as in 'jane@acme.com', is no name of a viewport.
 * - `reports(year=2026)`: parentheses after text of the same segment that hold a list with a name and a value in
 * it. Parentheses around text alone, as in 'wiki/Foo_(bar)', are no such list.
 */
function findLegacyShapes(text: string): { hasSiblings: boolean; viewport: string | null; values: string | null } | null {
  const parts = splitLegacySiblings(text);
  const hasSiblings = parts.some((part, i) => i > 0 && /^[a-z]/i.test(part) && /^[a-z]/i.test(parts[i - 1]));
  let viewport: string | null = null;
  for (const part of parts) {
    viewport ??= /^.*?[^/@]@([a-z\d-]+)(?:\/.*)?$/i.exec(part)?.[1] ?? null;
  }
  const values = legacyValues.exec(text)?.[2] ?? null;
  return hasSiblings || viewport !== null || values !== null ? { hasSiblings, viewport, values } : null;
}

/** A list of values in parentheses, as the legacy URL syntax has it after the text of a segment: `item(id=42)`. */
const legacyValues = /([^/+()]+)\(([^()=]+=[^()]*)\)/;

/**
 * Development only (AUR3414): the parts of `text` that the legacy URL syntax reads as the routes of sibling
 * viewports, which is what stands between its `+` signs. A `+` in parentheses does not count. It belongs to what
 * the parentheses hold, and that is ordinary text more often than not ('wiki/Sum_(a+b)').
 */
function splitLegacySiblings(text: string): string[] {
  return text.split(/\+(?![^(]*\))/);
}

/**
 * Development only (AUR3414): what one part of a string in the legacy URL syntax is as an instruction.
 *
 * - `route`: a route id in 'route', with the values of a list in 'params' and a viewport. `isFound` says whether a
 * lookup finds a route by that route id; without it the text can only say "if".
 * - `path`: a path, as a string, or as an object where it names a viewport. `routeId` is the route id that the path
 * was written for in the place of, and `segment` the text that the name of the viewport stood after.
 * - `configure`: the name of a viewport after a later segment. The syntax puts the route of that segment into a
 * viewport of the component above it, and an object with a path names the viewport of its first route. Only the
 * configuration of that route says the same.
 * - `none`: no instruction does what the syntax reads.
 */
type LegacyPart =
  | { readonly kind: 'route'; readonly id: string; readonly isFound: boolean; readonly values: string | null; readonly hasPlaceToFill: boolean; readonly viewport: string | null }
  | { readonly kind: 'path'; readonly path: string; readonly viewport: string | null; readonly routeId: string | null; readonly segment: string }
  | { readonly kind: 'configure'; readonly segment: string; readonly viewport: string }
  | { readonly kind: 'none' };

/**
 * Development only (AUR3414): one spelling for `string`, a string in the legacy URL syntax, as its author wrote it,
 * or `null` where there is none. `parts` are the routes that the syntax reads in it, and `hasValues` says that the
 * string has a list of values.
 *
 * Several routes are an array with an instruction for each (`readLegacyPart`), and one route is its instruction.
 * There is no spelling where one of the routes has no instruction. And an array stands for the whole call: a
 * string that is one of several instructions, or below a route, has no place for it.
 *
 * `sentence` says what to write, `code` is the instruction for code where the sentence has one, and `forUrl` says
 * what of the spelling a URL carries only with `LegacyUrlSyntax`. `hasCondition` says that the sentence starts with
 * "if", and `hasPlaceToFill` that the instruction has dots where a value is to go.
 */
function spellLegacyString(node: RouteNode, written: WrittenPath, string: string, parts: readonly string[], hasValues: boolean): {
  sentence: string;
  code: string | null;
  forUrl: 'siblings' | 'viewport' | null;
  hasCondition: boolean;
  hasPlaceToFill: boolean;
} | null {
  const isOnly = parts.length === 1;
  const read = parts.map((part, i) => readLegacyPart(part, written, isOnly, i === 0));
  const hasPlaceToFill = read.some(x => x.kind === 'route' && x.hasPlaceToFill);

  if (!isOnly) {
    const codes = read.map(part => codeOfLegacyPart(part));
    const isWholeCall = written.isOfCall && node.context.container.get(IRouter).currentTr.instructions.children.length === 1;
    if (!isWholeCall || codes.includes(null)) return null;

    const array = `[${codes.join(', ')}]`;
    return {
      sentence: `${written.taken.length === 0 ? 'Write the routes as an array' : `Write the whole path, '${string}', as an array`} (${objectSpellings(array)}).`,
      code: array,
      forUrl: 'siblings',
      hasCondition: false,
      hasPlaceToFill,
    };
  }

  const [only] = read;
  const code = codeOfLegacyPart(only, true);
  const orInTheInstruction = code === null ? '' : `; a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (${objectSpellings(code)}).`;
  switch (only.kind) {
    case 'route': {
      const forms = only.viewport === null ? spellRoute(only.id, only.values).both : objectSpellings(code!);
      if (only.values !== null) {
        return {
          sentence: only.isFound
            ? `Use the route id in 'route', with the values in 'params'${only.viewport === null ? '' : ' and the viewport in \'viewport\''} (${forms}).`
            : `If '${only.id}' is a route id, use it in 'route', with the values in 'params' (${forms}). Or write the path to the route, with each value in place of its parameter.`,
          code,
          forUrl: only.viewport === null ? null : 'viewport',
          hasCondition: !only.isFound,
          hasPlaceToFill,
        };
      }
      // Without values and without a viewport, the part has nothing of the syntax.
      if (only.viewport === null) return null;
      return {
        sentence: `Configure the viewport on the route with the route id '${only.id}' (viewport: '${only.viewport}'), and use the route id in 'route' (${spellRoute(only.id).both})${orInTheInstruction}`,
        code,
        forUrl: 'viewport',
        hasCondition: false,
        hasPlaceToFill,
      };
    }
    case 'path':
      if (only.viewport === null) return null;
      return {
        sentence: `${only.routeId !== null
          ? `Configure the viewport on the route with the route id '${only.routeId}' (viewport: '${only.viewport}'), and write the path to that route (${spellPath(only.path).both})`
          : `Configure the viewport on the route that '${only.segment}' opens (viewport: '${only.viewport}'), and write the path without '@${only.viewport}'`
        }${orInTheInstruction}`,
        code,
        forUrl: 'viewport',
        hasCondition: false,
        hasPlaceToFill,
      };
    case 'configure':
      // With values in the string as well, the configuration alone would not do what the syntax read.
      return hasValues ? null : {
        sentence: `Configure the viewport on the route that '${only.segment}' opens (viewport: '${only.viewport}'), and write the path without '@${only.viewport}'.`,
        code: null,
        forUrl: null,
        hasCondition: false,
        hasPlaceToFill,
      };
    case 'none':
      return null;
  }
}

/**
 * Development only (AUR3414): the instruction that `part` is, as code writes it, or `null` where it has none. A
 * route id that no lookup finds is an instruction only for one route by itself (`withUnknownRouteId`), where the
 * text says the condition.
 */
function codeOfLegacyPart(part: LegacyPart, withUnknownRouteId: boolean = false): string | null {
  switch (part.kind) {
    case 'route':
      return part.isFound || withUnknownRouteId
        ? `{ route: ${asSource(part.id)}${part.values === null ? '' : `, params: ${part.values}`}${part.viewport === null ? '' : `, viewport: ${asSource(part.viewport)}`} }`
        : null;
    case 'path':
      return part.viewport === null ? asSource(part.path) : `{ path: ${asSource(part.path)}, viewport: ${asSource(part.viewport)} }`;
    default:
      return null;
  }
}

/**
 * Development only (AUR3414): the instruction for `part`, one of the routes that the legacy URL syntax reads in a
 * string (`LegacyPart`). `written` says where the string was written, `isOnly` that the part is the whole string,
 * and `isFirst` that it is the first part.
 *
 * The syntax reads the first segment of a part as a route id or as a path, `@name` after a segment as the viewport
 * of the route of that segment, and a list in parentheses as the values for that route. An instruction can say that
 * for the first segment only: an object has one 'viewport' and one 'params', which are those of its first route.
 *
 * The first part has what the author of the string wrote before it (`WrittenPath.prefix`), where its
 * instruction is a path. A route id needs none: it is looked up from the routing context of the call upward.
 *
 * A part that is empty has no instruction, and neither has one whose first segment is empty, `.` or `..`. An empty
 * string in an array opens the empty route path, and `..` at the start of an instruction sets the routing context
 * of the whole call: neither is what the syntax reads in the string.
 */
function readLegacyPart(part: string, written: WrittenPath, isOnly: boolean, isFirst: boolean): LegacyPart {
  // The first segment is what the part has before its first `/`, `@` or `(`.
  const [first] = part.split(/[/@(]/, 1);
  if (first === '' || first === '.' || first === '..') return { kind: 'none' };

  // A slash in a list of values is none of the path.
  const outer = part.replace(/\([^()]*\)/g, list => '_'.repeat(list.length));
  const firstSlash = outer.indexOf('/');
  // Each name of a viewport, with the place of its `@`.
  const names = Array.from(outer.matchAll(/[^/@]@([a-z\d-]+)(?=\/|$)/gi), match => ({ at: match.index + 1, name: match[1] }));
  if (names.some(x => firstSlash >= 0 && x.at > firstSlash)) {
    const [{ at, name }] = names;
    return names.length === 1 ? { kind: 'configure', segment: part.slice(outer.lastIndexOf('/', at) + 1, at), viewport: name } : { kind: 'none' };
  }

  const prefix = isFirst ? written.prefix : '';
  const list = /^([^/+()]+)\(([^()=]+=[^()]*)\)(?:@([a-z\d-]+))?$/i.exec(part);
  if (list !== null) {
    const [, id, values, viewport = null] = list;
    // A value without a name is left out: only its place in the list says which parameter it is for.
    const named = values.split(',').map(item => item.split(/=(.*)/s, 2)).filter(item => item.length === 2 && item[0].length > 0);
    const hasPlaceToFill = named.length < values.split(',').length;
    const text = describeValue(Object.fromEntries(named));
    return {
      kind: 'route',
      id,
      isFound: findWrittenRouteId(written, id, isOnly, isFirst) !== null,
      values: !hasPlaceToFill ? text : named.length === 0 ? '{ ... }' : `${text.slice(0, -2)}, ... }`,
      hasPlaceToFill,
      viewport,
    };
  }
  // A list of values after another segment, or in the middle of one.
  if (legacyValues.test(part)) return { kind: 'none' };

  // The first segment, the name of a viewport after it, and what follows.
  const [named] = names;
  const viewport = named?.name ?? null;
  const end = named?.at ?? (firstSlash < 0 ? part.length : firstSlash);
  const segment = part.slice(0, end);
  const rest = part.slice(named === void 0 ? end : end + 1 + named.name.length).replace(/^\//, '');
  const found = findWrittenRouteId(written, segment, isOnly, isFirst);
  if (found === null) {
    return { kind: 'path', path: `${prefix}${rest.length > 0 ? `${segment}/${rest}` : segment}`, viewport, routeId: null, segment };
  }
  if (rest.length === 0) return { kind: 'route', id: segment, isFound: true, values: null, hasPlaceToFill: false, viewport };

  // The path that leads to the route with that route id, and on with the rest: as the warning for a route id in a
  // path writes it, from the root for the first instruction of a call there. Among several routes it is a path of
  // the routing context of the call.
  const [routePath] = found.route.path;
  const path = requiredParameters(routePath).length > 0 ? fitRest(routePath, rest)?.path ?? null : pathBelowRoute(routePath, rest);
  if (path === null) return { kind: 'none' };
  const isAbsolute = isOnly && written.isOfCall && written.isFirst && written.start.context.isRoot;
  return { kind: 'path', path: isAbsolute ? `/${path}` : `${prefix}${'../'.repeat(found.level)}${path}`, viewport, routeId: segment, segment };
}

/**
 * Development only (AUR3414): the route that `id` names where it is written in 'route' in the place of a part of a
 * string, and how many routing contexts above the context of the call it is. `null` where a lookup finds no route
 * by `id`, or finds one whose route id nobody wrote: that text is the first route path of its route, and a path.
 *
 * The lookup is the one of an instruction that names a route. For the first instruction of a call it starts where
 * the call was given and goes on to the parents, and the first routing context that has a route for it answers.
 * Any other instruction is looked up in the routing context of the call alone. A string with several routes
 * becomes several instructions of one call, which share one routing context: a route of a parent would move all of
 * them there, so only a route of that context counts (`inParents`).
 */
function findWrittenRouteId(written: WrittenPath, id: string, inParents: boolean, isFirstPart: boolean): { route: RouteConfig | LazyRoute; level: number } | null {
  const start = written.start.context;
  const isFirstOfCall = isFirstPart && written.isOfCall && written.isFirst;
  if (isFirstOfCall && isAnsweredBelow(id, written.given, start)) return null;

  let level = 0;
  for (let ctx: IRouteContext | null = start; ctx !== null; ctx = isFirstOfCall && inParents ? ctx.parent : null, ++level) {
    const route = ctx.routeConfigContext.childRoutes.find((x): x is RouteConfig | LazyRoute => !isPromise(x) && (x.id === id || x instanceof RouteConfig && x._idBeforeLoad === id));
    if (route !== void 0) return route.id === id && route._idSource !== RouteIdSource.path ? { route, level } : null;
  }
  return null;
}

/**
 * Whether `vi`, an instruction for a child of `node`, stands behind or below a route in the call of the navigation
 * that is running: it belongs to a target behind the first one, where the first names a route by its id or by its
 * component, or to what stands below a target that names a route.
 */
function isBehindOrBelowRoute(vi: ViewportInstruction, node: RouteNode): boolean {
  const targets = node.context.container.get(IRouter).currentTr.instructions.children;
  // The place, among the targets of the call, of the target that `vi` belongs to. Where `vi` is no target itself,
  // the nodes from `node` upward are those that the navigation has created for that target so far.
  let index = targets.indexOf(vi);
  let isBelow = false;
  for (let above = node; index < 0 && above.instruction !== null; above = above.context.parent!.node) {
    isBelow ||= above.instruction._kind === InstructionKind.route;
    index = targets.indexOf(above._originalInstruction!);
  }
  return isBelow || (index > 0 && targets[0]._kind === InstructionKind.route);
}

/**
 * For the hint of AUR3401 in a development build: the nearest ancestor of `ctx` in which `path` names a route, as
 * [name of the component of that ancestor, the path that its route matched, the absolute path of that route].
 *
 * `findRouteOfAncestor` answers with a path that starts with '../', which is a spelling only for an instruction of
 * the navigation itself, and it does not answer with `useEagerLoading`. This search answers where that one has
 * nothing to give: for what a route leaves of a longer path, for a path behind or below a route of the same call,
 * and with `useEagerLoading`.
 */
function findAbsolutePathOfRoute(ctx: IRouteContext, path: string): [ancestor: string, path: string, absolutePath: string] | null {
  // The search must not replace what it explains: an exception gives no answer, as in `findRouteOfAncestor`.
  try {
    for (let ancestor = ctx.parent; ancestor !== null; ancestor = ancestor.parent) {
      // Asked as `isShown` asks, which leaves nothing behind in a recognizer, also not in the one that all contexts
      // share with `useEagerLoading`.
      const route = recognizeIn(ancestor.node, path)?.[0].route;
      if (route === void 0) continue;
      // Only a route that begins with a fixed segment is a route that the path names (`findRouteOfAncestor`), and
      // only a route of this ancestor is an answer. The shared recognizer can give another one: the routes of a
      // component that has the empty path alone stand in it without a path in front of them, like the routes of the
      // level above.
      const routePath = route.endpoint.route.path.replace(`/*${RESIDUE}`, '');
      if (/^[^:*/]/.test(routePath) && ancestor.routeConfigContext.childRoutes.some(x => !isPromise(x) && x.path.includes(routePath))) {
        // The absolute path has the path of each route from the root down to the ancestor, with the values that
        // its parameters have now, and behind them the path that the route matched. It is written as a string has
        // it and as an href is written (`ViewportInstructionTree._toPath`): the legacy URL syntax takes no part in
        // it, and a route that is shown by its empty path has no segment in it.
        // Such a path names no viewport. So it leads to the route only where each route on the way is in the
        // viewport that its path leads to. Otherwise it would open the route in another place, and there is no
        // answer.
        const parts = [route.path];
        for (let above = ancestor; !above.isRoot; above = above.parent!) {
          if (!pathLeadsBackTo(above.node)) return null;
          parts.unshift(above.node.instruction!.toUrlComponent(false));
        }
        return [ancestor.routeConfigContext.component.name, route.path, `/${parts.filter(part => part.length > 0).join('/')}`];
      }
    }
  } catch { /* no answer */ }
  return null;
}

/**
 * Whether the path of the route of `node`, which names no viewport, leads back to `node`: whether opening a URL
 * that has that path shows the route in the viewport that it is in. `node` is a node of the route tree that a
 * navigation is building.
 *
 * This is what `finalizeChildren` asks of a child when a navigation has ended. A URL is opened with all viewports
 * free, so the route goes to the first viewport, in the order in which they registered, that takes the viewport of
 * its route configuration and its component. A navigation that is under way has filled some of the viewports, so
 * each is asked whether the request is one for it (`ViewportAgent._accepts`), and not whether it is free for it now.
 *
 * `finalizeChildren` goes on to decide which of the children of one node the URL has, and that is not known for a
 * tree that is being built. It is known for the page that is shown. Where the viewport shows a route of the routing
 * context of `node` already, and the URL of that page does not bring the route back (`Written.lost`), a path to the
 * route does not lead to the page as it is.
 *
 * A node that a fallback fills has the path that named no route, and none that leads back to it.
 */
function pathLeadsBackTo(node: RouteNode): boolean {
  const ctx = node.context;
  const agent = ctx.vpa;
  // A viewport that shows nothing keeps the node that it showed last.
  const shown = agent._currState === State.currIsEmpty ? null : agent._currNode;
  if (node.instruction!.recognizedRoute === null || (shown?.context === ctx && shown._written === Written.lost)) return false;

  const req = new ViewportRequest(configOf(node).viewport, node.component.name);
  return ctx.parent!._childViewportAgents.find(x => x._accepts(req)) === agent;
}

/**
 * Development only (AUR3409): warns where `route`, a route of the context of `node` that begins with a parameter,
 * takes a path that matches a route of a parent as well. `rr` is the match, and `originalVi` the instruction that
 * has the path, as it was passed in.
 *
 * A route that begins with a parameter matches every name, the name of a page of the parent included: a link to
 * that page, written without '../', then shows this route with the name as its parameter value, and nothing
 * fails. The same happens to the links of a page that gets its first child routes.
 *
 * That is about a path. An instruction that names this route by its route id or by its component has the value
 * where its author put it. And so has a path that came with `params`: its author wrote the parameter, and gave it
 * the value.
 *
 * The warning says how each of the two routes is opened. The route of the parent is the path with '../', counted
 * from the component that the call was given for (`findRouteOfAncestor`). It needs a call of its own where the call
 * has several instructions: a prefix moves all of them, and after an instruction that names a route or a component
 * a path takes no prefix at all. This route is kept by the path with its values in `params`, which also says that
 * this route is meant, so nothing is written for it.
 * No such path is given where it would not open what the path opened: a value with a slash is escaped where it is
 * written from `params`, and a rest of the path that went on below the route has no place in it. The warning is
 * written once for a text (`warnOnce`), so such a path can stay as it is.
 */
function warnOfParameterRouteTakingName(
  log: ILogger,
  node: RouteNode,
  rr: $RecognizedRoute,
  route: ConfigurableRoute<RouteTableEntry>,
  originalVi: ViewportInstruction | null,
): void {
  if (!/^[:*]/.test(route.path) || originalVi?._kind !== InstructionKind.path || typeof originalVi.component.value !== 'string' || originalVi._hasParams === true) return;

  const ctx = node.context;
  const path = originalVi.component.value;
  const found = findRouteOfAncestor(ctx, path, originalVi);
  if (found === null) return;

  const router = ctx.container.get(IRouter);
  const instructions = router.currentTr.instructions;
  const routePath = route.path.replace(`/*${RESIDUE}`, '');
  // What the route took: a value for each parameter that has one, and what it left of the path for the routes
  // below it.
  const { [RESIDUE]: rest = '', ...params } = rr.route.params;
  const values = Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== void 0));
  const valueOrValues = Object.keys(values).length > 1 ? 'values' : 'value';

  let howToOpen = '';
  if (instructions.children.length > 1) {
    // In a call of paths, a prefix moves every instruction. After an instruction that names a route or a component,
    // a path takes no prefix at all (AUR3408).
    howToOpen += ` To open that route instead, navigate to '${found[2]}' in a call of its own: ${isBehindOrBelowRoute(originalVi, node)
      ? 'after a route or a component in the same call, a path cannot start with \'/\' or \'../\'.'
      : 'in a call with several instructions, a \'../\' or \'/\' at the start of one of them sets the routing context for all of them.'}`;
  }
  if (rest.length === 0 && !Object.values(values).some(value => value.includes('/'))) {
    // The path with its values in `params` takes the place of the path, so it starts where that one did.
    const withValues = spellPath(`${instructions._prefixes?.prefixes[instructions.children.indexOf(originalVi)] ?? ''}${routePath}`, describeValue(values));
    howToOpen += ` To keep opening the route with the route path '${routePath}' without this warning, write the path with the ${valueOrValues} in 'params' (${withValues.both}).`;
  } else {
    howToOpen += ` To keep opening the route with the route path '${routePath}', leave the path as it is: this warning appears only once for each path.`;
  }
  warnOnce(router, log, getMessage(
    Events.instrParameterRouteTakesName,
    path,
    routePath,
    ctx.routeConfigContext._friendlyPath,
    `${valueOrValues} of its parameter${valueOrValues === 'values' ? 's' : ''}`,
    path,
    found[0],
    found[3],
    found[2],
    howToOpen,
  ));
}

function createConfiguredNode(
  log: ILogger,
  node: RouteNode,
  vi: ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>,
  rr: $RecognizedRoute,
  originalVi: ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent> | null,
  route: ConfigurableRoute<RouteTableEntry> = rr.route.endpoint.route,
): RouteNode | Promise<RouteNode> {
  const ctx = node.context;
  const rt = node._tree;
  if (__DEV__) warnOfParameterRouteTakingName(log, node, rr, route, originalVi);
  // a matched lazy route is resolved here - i.e. the factory such as `() => import('./x')` runs on first match
  return onResolve(route.handler instanceof LazyRoute ? route.handler._resolve() : route.handler, $handler => {
    route.handler = $handler;

    log.trace(`creatingConfiguredNode(rdc:%s, vi:%s)`, $handler, vi);

    if ($handler.redirectTo === null) {
      const viWithVp = (vi.viewport?.length ?? 0) > 0;
      const vpName: string = (viWithVp ? vi.viewport : $handler.viewport)!;
      return onResolve(
        (resolveCustomElementDefinition($handler._getComponent(vi, ctx, node, rr.route), ctx.routeConfigContext) as [instruction: ITypedNavigationInstruction_Component, ceDef: CustomElementDefinition | Promise<CustomElementDefinition>])[1],
        ced => {

          const vpa = ctx._resolveViewportAgent(new ViewportRequest(
            vpName,
            ced.name,
          ));

          if (!viWithVp) {
            (vi as Writable<ViewportInstruction>).viewport = vpa.viewport.name;
          }
          const router = ctx.container.get(IRouter);
          return onResolve(
            router._getRouteContext(vpa, ced, null, vpa.hostController.container, ctx.routeConfigContext.config, ctx, $handler),
            childCtx => {

              log.trace('createConfiguredNode setting the context node');
              const $node = RouteNode.create({
                path: rr.route.endpoint.route.path,
                finalPath: route.path,
                context: childCtx,
                instruction: vi,
                originalInstruction: originalVi,
                params: rr.route.params,
                queryParams: rt.queryParams,
                fragment: rt.fragment,
                data: $handler.data,
                _viewport: vpName,
                component: ced,
                title: $handler.title,
                // Note: at this point, the residue from the recognized route should be converted to VI children. Hence the residues are not added back to the RouteNode.
                residue: vi.children.slice(),
              });
              // The navigation can have been given up while the component was on its way (`RouteTree._isAbandoned`).
              // The context is then left as it is: it may show the route of the navigation that followed by now.
              if (!rt._isAbandoned) childCtx.node = $node;
              $node._setTree(node._tree);

              log.trace(`createConfiguredNode(vi:%s) -> %s`, vi, $node);

              return $node;
            }
          );

        });
    }

    // Migrate parameters to the redirect.
    const newPath = redirectPathOf(rr.route, $handler.redirectTo);

    const redirRR = ctx.routeConfigContext.recognize(newPath);
    if (redirRR === null) throw new UnknownRouteError(getMessage(Events.instrUnknownRedirect, newPath, ctx.routeConfigContext._friendlyPath, newPath, ctx.routeConfigContext.component.name));

    return createConfiguredNode(
      log,
      node,
      // The redirect takes the place of the instruction that matched, so it keeps that instruction's kind.
      ViewportInstruction._create({
        recognizedRoute: redirRR[0],
        component: newPath,
        children: vi.children,
        viewport: vi.viewport,
        open: vi.open,
        close: vi.close,
      }, vi._kind) as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>,
      redirRR[0],
      originalVi,
    );
  });
}

function appendNode(
  log: ILogger,
  node: RouteNode,
  childNode: RouteNode | Promise<RouteNode>,
): void | Promise<void> {
  return onResolve(childNode, $childNode => {
    // The component of a route can arrive after its navigation was given up (`RouteTree._isAbandoned`). The
    // viewport must not take it then: it would stay scheduled for a navigation that is over, and the navigation that
    // followed could not use it.
    if (node._tree._isAbandoned) return;
    log.trace(`appendNode($childNode:%s)`, $childNode);
    node._appendChild($childNode);
    return $childNode.context.vpa._scheduleUpdate(node._tree.options.transitionPlan, $childNode);
  });
}
