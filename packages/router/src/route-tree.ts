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
import { mergeURLSearchParams } from './util';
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
 * [name of the component of that ancestor, the path that its route matched, the spelling that reaches it from `ctx`].
 *
 * A page that links to a sibling by its bare name is the most common case: the name is looked up among the child
 * routes of the page, but the route is configured one level up and is reached with '../'. `path` is the name with the
 * rest of its chain ('detail/42'), as the caller recognized it, so that a route with parameters is found too.
 */
function findRouteOfAncestor(
  ctx: IRouteContext,
  path: string,
  authoredVi: ViewportInstruction | null,
): [ancestor: string, path: string, spelling: string] | null {
  // - Only an instruction of the navigation itself qualifies. It was resolved against this very context, so one
  //   '../' per level is true for it. The rest of a longer path and the default of a viewport are resolved here
  //   too, and '../' written there does not lead to a parent of this context.
  // - Not with eager loading. Explaining must leave nothing behind, and there all contexts share one recognizer:
  //   asked like this it answers for the root, and asked relative to an ancestor it memoizes under the combined
  //   path, which a later navigation that splits the same path differently reads back. Without eager loading an
  //   ancestor memoizes here what a navigation in that ancestor memoizes, and no lazy route is loaded.
  // - A parameter route, a catch-all route and an empty path (with the whole path as its residue) match every
  //   name. Only a route that begins with a fixed segment is a route that the path names.
  // - The search must not replace what it explains. An ancestor can throw where this context did not, because a
  //   parameter route decodes what it matches and a name such as '50%' does not decode.
  try {
    if (authoredVi !== null && !ctx.options.useEagerLoading && ctx.container.get(IRouter).currentTr.instructions.children.includes(authoredVi)) {
      for (let ancestor = ctx.parent, up = '../'; ancestor !== null; ancestor = ancestor.parent, up += '../') {
        const rr = ancestor.routeConfigContext.recognize(path)?.[0];
        if (rr !== void 0 && /^[^:*/]/.test(rr.route.endpoint.route.path)) {
          return [ancestor.routeConfigContext.component.name, rr.route.path, `${up}${rr.route.path}`];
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
 * Without a fallback that is the error of the unknown route, which is thrown here with a hint. The usual mistake is
 * a path that names a route of an ancestor, so the hint says how that route is reached: by a path that starts with
 * '../' (`findRouteOfAncestor`), or else by its absolute path (`findAbsolutePathOfRoute`). Where no ancestor has
 * such a route, the hint asks about the routes list of the component itself, unless a warning has said what the
 * path is: then it names the warning. A URL that may be written in the legacy URL syntax gets one more sentence,
 * which names what reads that syntax (`mayBeLegacyUrl`).
 *
 * With a fallback nothing fails, and a warning names the route of the ancestor.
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
  const isUrl = ctx.container.get(IRouter).currentTr.instructions._isAddress === true;
  const isLegacyUrl = mayBeLegacyUrl(authoredVi, node, path);
  // Said first: where one applies, it is mostly all that is wrong with the path. Not in front of an error that
  // names `LegacyUrlSyntax` itself: for a URL, that name is what the warnings have in the place of what to write.
  const warnings = isLegacyUrl && !hasFallback ? [] : warnOfOtherReadings(log, node, authoredVi, path, isUrl, hasFallback);
  const found = findRouteOfAncestor(ctx, path, authoredVi);
  if (!hasFallback) {
    // The absolute path is for what is read as a path. The `default` of a viewport is not: a '/' in front of it
    // selects nothing.
    const isPath = authoredVi._kind === InstructionKind.path;
    // Behind or below a route of the same call a path takes no prefix, neither '../' nor '/' (AUR3408). So the
    // spelling with '../' is no answer there, and the absolute path is one only in a call of its own.
    const takesNoPrefix = isPath && isBehindOrBelowRoute(authoredVi, node);
    const relative = takesNoPrefix ? null : found;
    const absolute = isPath && relative === null ? findAbsolutePathOfRoute(ctx, path) : null;
    let hint = `did you forget to add '${name}' to the routes list of the route decorator of '${component}'?`;
    if (relative !== null) {
      hint = `'${relative[1]}' matches a route in the routes list of '${relative[0]}'; from '${component}' that route is '${relative[2]}'.`;
    } else if (absolute !== null) {
      hint = `'${absolute[1]}' matches a route in the routes list of '${absolute[0]}'; its absolute path is '${absolute[2]}'.`;
      if (takesNoPrefix) hint += ` Behind a route or a component in the same call, and below one, a path cannot start with '/': navigate to that path in a call of its own.`;
    } else if (warnings.length > 0) {
      // A route was not forgotten where the path is one that a warning has explained, so the question is not asked
      // of it. The warning for a URL has nothing to write: nobody wrote the URL.
      const said = warnings.length > 1 ? `warnings ${warnings.join(' and ')} in front of this error say` : `warning ${warnings[0]} in front of this error says`;
      hint = `'${name}' is no path there: the ${said} what it is${isUrl ? '' : ', and what to write'}.`;
    }
    if (isLegacyUrl) hint += ` ${legacyUrlAdvice}`;
    throw new UnknownRouteError(getMessage(Events.instrNoFallback, name, at, viewport, hint));
  }
  // The fallback answers, so nothing fails, and a link to a page of the parent shows the not-found page instead
  // of an error. Say so before the fallback takes over.
  // Not in a page without child routes: it has no viewport to show a fallback in, so the fallback that its route
  // configuration has, mostly inherited from the root, fails there on the missing viewport (AUR3174) or as an
  // unknown element (AUR3552), and "the fallback is shown" would be untrue.
  if (found !== null && !ctx._isLeaf) log.warn(getMessage(Events.instrFallbackForRouteOfAncestor, name, at, found[0], component, found[2]));
}

/**
 * Development only (AUR3413, AUR3414): warns where `path`, which names no route in the context of `node`, is
 * written as something that a path is not read as: the id of a route (`describePathAsRouteId`), or the legacy URL
 * syntax (`describeLegacySyntax`). Returns the codes of the warnings that it wrote. `authoredVi` is the instruction
 * that has the path, as it was passed in. `isUrl` says that the navigation runs with a URL that the browser
 * supplied, and `hasFallback` that a fallback answers for the path.
 *
 * This is about a path that the navigation was given, and that is read as a path and as nothing else. The `default`
 * of a viewport can be the id of a route as it is, and what `LegacyUrlSyntax` made of a URL is an attempt to read
 * that URL with the syntax. A navigation that keeps the page, and one that shows the page before again, runs with
 * the instructions of a page that was opened earlier, when all of this was said.
 *
 * A URL of the browser is such a path where `LegacyUrlSyntax` is not registered. Where it is, the URL was read with
 * that syntax first, which reads the id of a route as well: it names no route either way, and the warnings would
 * have nothing to add.
 *
 * A URL can also have a path that the application wrote itself. The router writes the path of a navigation into
 * the URL, also where a fallback answered for it, and the browser comes back to that URL on Back. Whoever wrote the
 * path was told what to write when it named no route, and the words for a URL would be about another cause, an
 * earlier version of the router. So each path that somebody was told about is kept (`Router._said`), and a URL
 * with that path gets no warning. That holds while a fallback answers for it: where the navigation fails, its error
 * names the warning in front of it.
 */
function warnOfOtherReadings(log: ILogger, node: RouteNode, authoredVi: ViewportInstruction, path: string, isUrl: boolean, hasFallback: boolean): string[] {
  const router = node.context.container.get(IRouter);
  const tr = router.currentTr;
  const warnings: string[] = [];
  if (authoredVi._kind !== InstructionKind.path || tr._keepsPage || tr._restoresPage === true || isUrl && syntaxOf(node) !== null) return warnings;

  const at = node.context.routeConfigContext._friendlyPath;
  const said = router._said ??= new Set();
  const warn = (code: Events.instrRouteIdAsPath | Events.instrLegacySyntaxInPath, text: string | null): void => {
    if (text === null) return;
    // What the warning starts with in either of its forms: which path it is about, and where that names no route.
    const about = getMessage(code, path, at, '');
    if (!isUrl) said.add(about);
    else if (hasFallback && said.has(about)) return;
    log.warn(getMessage(code, path, at, text));
    warnings.push(`AUR${code}`);
  };
  warn(Events.instrRouteIdAsPath, describePathAsRouteId(node, authoredVi, path, isUrl));
  warn(Events.instrLegacySyntaxInPath, describeLegacySyntax(path, isUrl));
  return warnings;
}

/**
 * Development only (AUR3413): what `path` is where it names no route in the context of `node` and is the id of a
 * route, or starts with one, and what to write in its place (`describeRouteWithId`). `null` where it is no such id.
 * `authoredVi` is the instruction that has the path, as it was passed in.
 *
 * A path is matched against route paths only, and an id in its place is a mistake that is easy to make: the legacy
 * URL syntax reads an id wherever a path can stand, and a name from Aurelia 1, written as a string in a page, is
 * mostly the id of a route of a parent. So the ids are those of the routes of three kinds of routing contexts,
 * nearest first: the context of `node`; each context above it that handed the path on to it unread, through a
 * route with the empty path; and, where that leads to the context that the path was written for, every parent of
 * that context. What a route that has text left of a longer path was meant for the routes of that route, and no
 * further up.
 *
 * Only an id that is written counts, on the route or by its component. An id that nobody wrote is the first path
 * of its route, and a path that names a route of a parent like that has a hint of its own (`findRouteOfAncestor`).
 *
 * `isUrl` says that the path comes from a URL that the browser supplied, which nobody wrote.
 */
function describePathAsRouteId(node: RouteNode, authoredVi: ViewportInstruction, path: string, isUrl: boolean): string | null {
  const targets = node.context.container.get(IRouter).currentTr.instructions.children;
  const contexts = [node.context];
  // What the routes took of the path as it was written, before the rest of it got here.
  const taken: string[] = [];
  let isUnread = true;
  // The instruction that brought the path to the context of `start`. While it is no target of the call, it is what
  // the route of `start` left of a path, and the search goes on with that route, one level up. It ends at the
  // context that the path was written for: as a target of the call, or below a route of the call.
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
      contexts.push(start.context);
    }
  }
  // The targets of one call share one routing context, and what stands below a route is looked up among the routes
  // of that route. So only in the place of the first target does a path lead to a route of a parent, with '../',
  // or an id, which is looked up in the parents as well.
  const isFirst = targets[0] === vi;
  const below = contexts.length - 1;
  if (isUnread && isFirst) {
    for (let parent = start.context.parent; parent !== null; parent = parent.parent) contexts.push(parent);
  }

  // The whole path can be an id, and so can the first segment of a longer one: the legacy URL syntax reads an id
  // in each segment.
  const candidates: [id: string, rest: string | null][] = [[path, null]];
  const slash = path.indexOf('/');
  if (slash > 0) candidates.push([path.slice(0, slash), path.slice(slash + 1)]);
  for (const [id, rest] of candidates) {
    for (let i = 0; i < contexts.length; ++i) {
      const routes = contexts[i].routeConfigContext;
      const route = findRouteWithId(routes, id);
      // A longer path that starts like a route path of that very route was written as a path of the route. It names
      // no route for another reason, such as a value that a parameter of the route does not take.
      if (route === void 0 || rest !== null && route.path.some(x => x.split('/')[0] === id)) continue;

      // A path to the route, from where the path was written: absolute where that is the root, as the message for
      // an id that names no route writes a path (`describeUnknownTarget`), and else with '../' for each level up.
      // Such a path is a navigation of the same routing context as the path that it takes the place of, so
      // everything above that context stays as it is. A path from the root would replace all that the root shows.
      const up = '../'.repeat(Math.max(i - below, 0));
      const isAbsolute = isFirst && start.context.isRoot;
      const toPath = (routePath: string): string => {
        const whole = [...taken, routePath].filter(part => part.length > 0).join('/');
        // A path without text is the own route of a context. Written as './', it is not taken for a missing value.
        return isAbsolute ? `/${whole}` : `${up}${whole}` || './';
      };
      // An id in the place of the path is looked up in the context that the path was written for and, as the first
      // target of a call, in the parents of that context. The first context that has a route for it answers, also
      // by an id that nobody wrote. So the id finds this route only where the route is not below that context, and
      // where no context on the way answers first.
      const isFoundById = isUnread && i >= below && !contexts.slice(below, i).some(x =>
        x.routeConfigContext.childRoutes.some(y => !isPromise(y) && (y.id === id || y instanceof RouteConfig && y._idBeforeLoad === id)));
      return describeRouteWithId(route, routes._friendlyPath, rest, toPath, isFoundById, authoredVi._hasParams === true, isUrl);
    }
  }
  return null;
}

/**
 * Development only (AUR3413): warns where a link has a path, or a path is generated for one, that is the id of a
 * route of the routing context that it starts at, and no path there. `instructions` are what was created for the
 * link or for the generator.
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
  const [first] = instructions.children;
  for (const instruction of instructions.children) {
    if (instruction._kind !== InstructionKind.path) continue;
    const path = instruction.component.value as string;
    const route = findRouteWithId(routes, path);
    // A route id that is a route path of its own route as well is no mistake, and a common thing to write
    // ({ id: 'home', path: 'home' }). Such a path is a path of that route, so the recognizer is not asked about it
    // for every link that has it.
    if (route === void 0 || route.path.includes(path) || !namesNoRoute(ctx, path)) continue;

    // The path starts at the context, and so does a path that is written in its place. As at a miss, it is absolute
    // at the root, in the place of the first target of a call: behind a route, a path cannot start with '/'.
    const toPath = (routePath: string): string => instruction === first && ctx.isRoot ? `/${routePath}` : routePath || './';
    const text = describeRouteWithId(route, at, null, toPath, true, instruction._hasParams === true, false);
    const router = ctx.container.get(IRouter);
    warnOnce(router, router._logger, getMessage(Events.instrRouteIdAsPath, path, at, text));
  }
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

/**
 * Development only (AUR3413): the text for a path that names no route and is the id of `route`: what the path is,
 * and what to write in its place. `where` names the routing context that has the route. `rest` is `null` where the
 * whole path is the id. Where only its first segment is, `rest` is what follows that segment.
 *
 * `toPath` writes a path among the routes of that context as it has to stand in the place of the path. `isFoundById`
 * says whether the id, written in that place where an id goes, is looked up among those routes, and `hasParams`
 * whether the path came with values (`ViewportInstruction._hasParams`).
 *
 * The route is named by its first path. A path that is written without values has that path without its optional
 * parameters. Where a parameter needs a value, both spellings take the values, and the id comes first: a path with
 * values is the less common thing to write.
 *
 * `isUrl` says that the path comes from a URL that the browser supplied. Nobody wrote it, so there is nothing to
 * write in its place, and the text names what reads an id in a URL (`describeLegacyUrl`).
 */
function describeRouteWithId(
  route: RouteConfig | LazyRoute,
  where: string,
  rest: string | null,
  toPath: (path: string) => string,
  isFoundById: boolean,
  hasParams: boolean,
  isUrl: boolean,
): string {
  const id = route.id;
  const [routePath] = route.path;
  const whatItIs = rest === null
    ? `It is the route id of a route in '${where}', whose route path is '${routePath}'.`
    : `Its first segment, '${id}', is the route id of a route in '${where}', whose route path is '${routePath}'.`;
  if (isUrl) return `${whatItIs} ${describeLegacyUrl('In the legacy URL syntax, a route id can stand in the place of a path; a path is matched against route paths only.')}`;

  const segments = routePath.split('/');
  // The recognizer matches a path only with a value for the rest of a path (`*name`), as for a required parameter.
  const takesValues = segments.some(x => x.startsWith('*') || x.startsWith(':') && !x.endsWith('?'));
  const ownPath = takesValues ? routePath : segments.filter(x => !x.startsWith(':')).join('/');
  const path = toPath(rest === null ? ownPath : ownPath.length > 0 ? `${ownPath}/${rest}` : rest);

  const sentences = [whatItIs, 'A string is a path, and a path is matched against route paths only, never against route ids.'];
  if (hasParams) sentences.push('A path names its parameters as segments, such as :id, and takes their values from params; what it has no segment for goes to the query.');

  // The path stands in the place of a string, so it is given as one, where it takes no values.
  const asPath = takesValues
    ? `the path of that route in its place, with the values for its parameters in params: path: ${path}; params.bind: { ... } in a template, { path: '${path}', params: { ... } } in code.`
    : `the path of that route in its place: load="${path}" in a template, '${path}' in code.`;
  const asId = rest === null
    ? `the route id where a route id goes: route: ${id}${takesValues ? '; params.bind: { ... }' : ''} in a template, { route: '${id}'${takesValues ? ', params: { ... }' : ''} } in code.`
    : `the route id where a route id goes, with the rest of the path below it: { route: '${id}'${takesValues ? ', params: { ... }' : ''}, children: [{ path: '${rest}' }] }, which a template binds to load.`;
  const spellings = !isFoundById ? [asPath] : takesValues ? [asId, asPath] : [asPath, asId];
  sentences.push(`Write ${spellings.join(' Or write ')}`);
  return sentences.join(' ');
}

/**
 * Development only (AUR3414): the text for `path`, which names no route, where it looks like the legacy URL syntax:
 * what each part that looks like it means there, and what to write in its place. `null` where nothing looks like it.
 * `isUrl` says that the path comes from a URL that the browser supplied.
 *
 * That syntax gives a meaning to `+`, `@` and parentheses, and a path gives them none: they are text like any
 * other. A path that was written for an earlier version of the router can have them with that meaning, and names
 * no route for that reason alone. But the same characters are common in paths that mean them as text
 * ('wiki/Foo_(bar)', 'c++-guide', 'jane@acme.com'), and an application whose fallback shows a page for any path
 * navigates with such paths all the time. So the path is looked at for the three shapes that the syntax has these
 * characters in, and not for the characters. The grammar of the syntax is not asked: only `LegacyUrlSyntax` brings
 * it into an application.
 *
 * The query and the fragment are not looked at. A path can still have them, because a string in an array is not
 * split into the three.
 */
function describeLegacySyntax(path: string, isUrl: boolean): string | null {
  const text = path.split(/[?#]/, 1)[0];
  // From the outside in: the routes of a path, then what belongs to one route.
  const shapes = [describeLegacySiblings(text), describeLegacyViewport(text), describeLegacyParameters(text)]
    .filter((shape): shape is LegacyShape => shape !== null);
  if (shapes.length === 0) return null;
  return isUrl
    ? describeLegacyUrl(...shapes.map(([meaning]) => meaning))
    : shapes.map(shape => shape.join(' ')).join(' ');
}

/** What one shape of the legacy URL syntax means there, and what to write in its place. */
type LegacyShape = [meaning: string, spelling: string];

/**
 * Development only (AUR3414): the parts of `text` that the legacy URL syntax reads as the routes of sibling
 * viewports, which is what stands between its `+` signs. A `+` in parentheses does not count. It belongs to what
 * the parentheses hold, and that is ordinary text more often than not ('wiki/Sum_(a+b)').
 */
function splitLegacySiblings(text: string): string[] {
  return text.split(/\+(?![^(]*\))/);
}

/**
 * Development only (AUR3414), for `reports+settings`: a `+` between two parts that each start with a letter, as
 * the names of routes do. `null` where `text` has none.
 */
function describeLegacySiblings(text: string): LegacyShape | null {
  const parts = splitLegacySiblings(text);
  if (!parts.some((part, i) => i > 0 && /^[a-z]/i.test(part) && /^[a-z]/i.test(parts[i - 1]))) return null;

  const routes = parts.map(part => `'${part}'`).join(', ');
  return [
    `In the legacy URL syntax, '+' stands between the routes of sibling viewports; in a path it is ordinary text.`,
    `Write those routes as the elements of an array: load.bind="[${routes}]" in a template, [${routes}] in code.`,
  ];
}

/**
 * Development only (AUR3414), for `reports@side`: an `@` behind text of the same segment, and in front of a name
 * of letters, digits and hyphens that ends the segment. `null` where `text` has none: a name with a dot, as in
 * 'jane@acme.com', is no name of a viewport.
 */
function describeLegacyViewport(text: string): LegacyShape | null {
  for (const part of splitLegacySiblings(text)) {
    const match = /^(.*?[^/@])@([a-z\d-]+)((?:\/.*)?)$/i.exec(part);
    if (match === null) continue;

    const [, front, name, rest] = match;
    const path = `${front}${rest}`;
    return [
      `In the legacy URL syntax, '@${name}' names the viewport for the route in front of it; in a path it is ordinary text.`,
      `Write the path without it, and viewport: '${name}' in the configuration of that route. Or name the viewport next to the path, in an object: load.bind="{ path: '${path}', viewport: '${name}' }" in a template, { path: '${path}', viewport: '${name}' } in code.`,
    ];
  }
  return null;
}

/**
 * Development only (AUR3414), for `reports(year=2026)`: parentheses behind text of the same segment that hold a
 * list with a name and a value in it. `null` where `text` has none: parentheses around text alone, as in
 * 'wiki/Foo_(bar)', are no such list.
 */
function describeLegacyParameters(text: string): LegacyShape | null {
  const match = /([^/+()]+)\(([^()=]+=[^()]*)\)/.exec(text);
  if (match === null) return null;

  const [, id, list] = match;
  // A value without a name has its place in the list for a name, as the syntax reads it.
  const params = list.split(',').map((item, i) => {
    const equals = item.indexOf('=');
    return equals < 0 ? `${i}: '${item}'` : `${item.slice(0, equals)}: '${item.slice(equals + 1)}'`;
  }).join(', ');
  return [
    `In the legacy URL syntax, '(${list})' holds the values for the parameters of the route in front of it; in a path it is ordinary text.`,
    `Where '${id}' is a route id, write it where a route id goes, with the values in params: route: ${id}; params.bind: { ${params} } in a template, { route: '${id}', params: { ${params} } } in code. Or write the path of that route, with each value in the place of its parameter.`,
  ];
}

/**
 * Development only (AUR3401, AUR3413, AUR3414): what a path from a URL of the browser is told in the place of what
 * to write. Nobody wrote such a URL, and `LegacyUrlSyntax` reads it where an earlier version of the router wrote it.
 * That is said as a condition: the same text can be a URL of the application as it is now, with a mistake in it.
 */
const legacyUrlAdvice = 'If this URL was written by an earlier version of the router, register LegacyUrlSyntax.';

/**
 * Development only (AUR3413, AUR3414): the text for a path that comes from a URL of the browser, in the place of
 * what to write. `meanings` say what the legacy URL syntax reads in the path.
 */
function describeLegacyUrl(...meanings: string[]): string {
  return ['The path comes from the URL that the browser opened.', ...meanings, legacyUrlAdvice].join(' ');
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
  if (__DEV__ && /^[:*]/.test(route.path) && originalVi?._kind === InstructionKind.path && typeof originalVi.component.value === 'string') {
    // A route that begins with a parameter matches every name, the name of a page of the parent included: a link to
    // that page, written without '../', then shows this route with the name as its parameter value, and nothing
    // fails. The same happens to the links of a page that gets its first child routes.
    // That is about a path. An instruction that names this route by its id or by its component has the value where
    // its author put it.
    const found = findRouteOfAncestor(ctx, originalVi.component.value, originalVi);
    if (found !== null) log.warn(getMessage(Events.instrParameterRouteTakesName, originalVi.component.value, route.path, ctx.routeConfigContext.component.name, found[0], ctx.routeConfigContext.component.name, found[2]));
  }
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
