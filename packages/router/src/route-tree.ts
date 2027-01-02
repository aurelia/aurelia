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
  hasRouteConfigHook,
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
} from './router';
import {
  type ILegacyUrlSyntax,
  type NavigationOptions,
} from './options';
import {
  mergeURLSearchParams,
} from './util';
import {
  type ViewportAgent,
  ViewportRequest,
} from './viewport-agent';
import { resolveCustomElementDefinition, resolveRouteConfiguration, RouteConfig } from './route';
import { Events, getMessage } from './events';
// The last import on purpose: diagnostics.ts imports the modules of this cycle, and they are evaluated in the order of these lines.
import { explainUnknownRoute, warnOfParameterRouteTakingName } from './diagnostics';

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
  /** @internal */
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
   * Whether the URL carries the route of this node. It is decided among the children of the parent node, when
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
      // This only takes back what the navigation that is starting has scheduled so far. What a failed navigation left
      // to deactivate was canceled, and waited for, before this (`Router#_cancelUncanceled`).
      void c.context.vpa._cancelUpdate(null);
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
   * The path of the routes from the root down to this node, each written as a URL writes a route: its path,
   * without a viewport name. For a route that the URL leaves out, such as the second of two sibling viewports,
   * this is the path that opens the route by itself, and no part of the URL.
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
   * Whether the router gave up the navigation that this tree was built for: what the legacy URL syntax read from a
   * URL did not resolve, and the URL is read as a plain path instead (`Router._readPlainly`). A part of the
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
 * Whether the URL carries the route of a `RouteNode`.
 *
 * A URL is a plain path: it has room for one route in each routing context and names no viewport. Which child
 * of a route node it carries is decided where the viewports are known, when the instructions of the route tree are
 * finalized (`finalizeChildren`). The decision is made among the children of one route node: what is below a child
 * that is not written is not in the URL either, whatever is recorded for it.
 *
 * Where the application registered `LegacyUrlSyntax`, the URL is an expression of that syntax instead. It has
 * room for the children of all viewports of a routing context, and can name the viewport of a child.
 *
 * The outcome is kept in the route tree, and not on the instructions that the tree hands out: an application can
 * pass each of those on to another navigation, a link or a path generation, where what was decided here means
 * nothing. The instructions get the path that follows from the decisions (`ViewportInstructionTree._path`).
 *
 * @internal
 */
export const enum Written {
  /** Not written, and nothing is missing: opening the URL shows the route again without any text for it. */
  no,
  /** Written. In a plain path that is one child of its routing context. */
  yes,
  /** Written with the name of its viewport behind it, which only the legacy URL syntax can do. */
  named,
  /**
   * Not written either, and opening the URL does not bring this one back: it is state that the URL has no
   * place for, so it is lost when the page is opened from its URL. A development build reports it
   * (`describeUnwrittenViewports`).
   */
  lost,
}
_END_CONST_ENUM();

/**
 * Finalizes the instructions of the children of `node` and decides which of the children the URL carries.
 *
 * A URL is a plain path: one route for each routing context, and no viewport name. A child can be written only
 * when its path leads back to it, that is when opening the URL puts its route into the viewport that shows it
 * now. A URL is opened with all viewports free, so that is the first viewport, in the order in which they
 * registered, that accepts the viewport of the route configuration and the component. Where the component is now
 * can have other reasons: the instruction named a viewport, or a sibling had taken the first one.
 *
 * Of the children that their path leads back to, one is written. A child that opening the URL shows again
 * without any text (`isRecreated`) stands back. It is written when nothing else is, which keeps a URL such as
 * `/home` for `default="home"`. Among equals the first viewport wins.
 *
 * Every other child that opening the URL does not show again is state that a plain path cannot carry. That is
 * a child with text which is not the one written, and also a child without text, such as the route with the empty
 * path, where nothing shows it again: no URL can name it. It is marked as such, and a development build reports
 * it (AUR3407).
 *
 * Where the URL is written in the legacy URL syntax (`usesLegacySyntax`), it carries more: every child that has
 * text and that opening the URL does not show again anyway, in the order in which the viewports registered.
 * Opening such a URL hands the viewports out in that order: the first route goes to the first viewport that
 * accepts it, the next one to the first that is still free. So a child is written without the name of its viewport
 * where its place among the written children leads back to it, and with the name where only the name does. A child
 * that neither of them leads back to stays out of the URL: it is state that this syntax cannot carry either.
 *
 * A route whose component is loaded on demand (`RouteConfig._isLoadedOnDemand`) takes its viewport only when the
 * component has arrived, and nothing says that the routes behind it in the URL are placed after that. So its
 * viewport does not count as filled for them: their place, or else their name, has to lead to their own viewport
 * with that one still free.
 */
function finalizeChildren(node: RouteNode): ViewportInstruction[] {
  const children = node.children;
  // The levels below are decided first: the text of a child has what the URL carries below that child.
  const instructions = children.map(x => x._finalizeInstruction());
  if (instructions.length === 0) return instructions;

  const agents = node.context.getAvailableViewportAgents();
  const legacy = usesLegacySyntax(node);
  // The viewports that are certain to be filled by the time that opening the URL places the next child.
  const taken: ViewportAgent[] = [];
  let written: RouteNode | null = null;
  let writtenDefault: RouteNode | null = null;
  let shownByEmptyAddress: RouteNode | null = null;
  for (const agent of agents) {
    const child = children.find(x => x.context.vpa === agent);
    if (child === void 0) continue;

    // Whether a request for `viewport` ends in the viewport of the child when the URL is opened.
    const leadsTo = (viewport: string): boolean => {
      const req = new ViewportRequest(viewport, child.component.name);
      return agents.find(x => !taken.includes(x) && x._handles(req)) === agent;
    };
    // The route node was requested with the viewport of the instruction, if it named one. A URL does not, so
    // ask with what the route configures.
    const leadsBack = leadsTo(configOf(child).viewport);
    const recreated = isRecreated(child, false);
    if (writeNode(child).length === 0) {
      // A child without text cannot be written: a URL has nothing to say about a route with the empty path.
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
    // Unless it is written, the URL does not carry it.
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
      // A URL without any text asks the root for the route with the empty path. That route takes the viewport
      // that it leads to, whatever the `default` of that viewport names, so nothing is missing. Below the root
      // nothing asks for such a route: a viewport there is filled from its `default`.
      shownByEmptyAddress._written = Written.no;
    }
  }
  return instructions;
}

/**
 * Whether the URL has the children of `node` in the legacy URL syntax: with room for the children of all viewports
 * of `node`, and with the names of viewports. That is so where the application registered `LegacyUrlSyntax`, with
 * two exceptions. In both the URL has what a plain path has: one route for each level, and no viewport name. The
 * syntax still writes that path. It is also what reads the URL first, so a parameter value has to be spelled as
 * the syntax reads it back.
 *
 * The first is a page in which a fallback answered (`findFallback`), and it holds for the whole URL. The syntax
 * asks no fallback when it reads a URL: a URL with a part that names no route is read as a plain path, from
 * its first character on, and what the syntax wrote next to that part would be gone.
 *
 * The second is at a route with the empty path and below it. The syntax has no text for such a route, and finds it
 * through the path of a route below it. Two routes below it would be read as two of it, each with one of them, and
 * the name of a viewport behind a route below it as the name of its own viewport. What is grouped further down is not
 * read where it was written either.
 *
 * @internal
 */
export function usesLegacySyntax(node: RouteNode): boolean {
  if (syntaxOf(node) === null || findFallback(node.root) !== null) return false;
  // The root has no route, and so no instruction.
  for (; node.instruction !== null; node = node.context.parent!.node) {
    if (!hasOwnText(node)) return false;
  }
  return true;
}

/**
 * The legacy URL syntax, where the application registered `LegacyUrlSyntax`.
 *
 * @internal
 */
export function syntaxOf(node: RouteNode): ILegacyUrlSyntax | null {
  // A routing context hands out the options of the router with the type of what an application passes in, where
  // every member is optional.
  return node.context.options._legacyUrlSyntax ?? null;
}

/**
 * The first route node, at `node` or below it, for which a fallback answered: what was asked for there named no
 * route. The instruction of such a node has the text that was asked for, and no route that it was resolved to.
 *
 * @internal
 */
export function findFallback(node: RouteNode): RouteNode | null {
  if (node.instruction?.recognizedRoute === null) return node;
  for (const child of node.children) {
    const found = findFallback(child);
    if (found !== null) return found;
  }
  return null;
}

/**
 * Whether the route of `node` has text in a URL, unlike the route with the empty path.
 *
 * @internal
 */
export function hasOwnText(node: RouteNode): boolean {
  return node.instruction!.toUrlComponent(false).length > 0;
}

/**
 * The text that a URL has for the route of `node` alone: its path, without the name of a viewport and without
 * what is below it. The legacy URL syntax spells some characters of a parameter value in its own way, so it writes the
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
 * The instructions for what the URL carries below `node`, for the legacy URL syntax to write: for each child that
 * is written a copy of its instruction, which names its viewport only where the URL has to, and has below it
 * what the URL carries below that child. They come in the order in which the viewports registered, which is the
 * order in which opening the URL hands the viewports out.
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
 * The text that the URL has for `node`, once the children of `node` are decided: the path of its own route and,
 * behind a `/`, the text of the child that the URL carries. The root has no route, so its text is that of its
 * child.
 *
 * This is the text of a plain path. Where the legacy URL syntax writes the URL (`carried`), it still tells whether
 * the URL has any text for a route: more than one child, or a child with the name of its viewport, is written
 * only below a route that has text of its own.
 *
 * @internal
 */
export function writeNode(node: RouteNode): string {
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
 * Whether opening a URL that has no text for `node` shows the route of `node` again, with everything below it
 * that has text.
 *
 * That is so for a route that the `default` of its viewport created. It is also so for a route that was navigated
 * to, when that `default` names it anyway: by the same path, by its route id or by the class of its
 * component. A route id and a class come without parameter values, so they only name a route that has none.
 * In both cases nothing below the route may need the URL either: every child that has text has to come back in
 * the same way. A route that a `default` created is state like any other once something below it was navigated to.
 * A child without text does not count for this. The text of `node` could not carry it, so `node` is no more state
 * with it than without it; where such a child does not come back, it is state of its own (`finalizeChildren`).
 *
 * `isRest` is set while the children of a route that came from a `default` are asked. A child of the
 * `configuration` kind is then what that route left of the `default`, such as `tools` of `default="side/tools"`,
 * and comes back with it.
 *
 * @internal
 */
export function isRecreated(node: RouteNode, isRest: boolean): boolean {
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
 *
 * @internal
 */
export function configOf(node: RouteNode): RouteConfig {
  return (node.instruction!.recognizedRoute?.route.endpoint.route.handler ?? node.context.routeConfigContext.config) as RouteConfig;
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
 * path selected, or the one in which a route was found by its route id. The node is looked for by that very context and
 * not by its route configuration: two viewports that show one route have two contexts with one configuration, and
 * a link in one of the two pages is active for what its own page shows. A context that the tree does not have
 * shows nothing.
 *
 * Several instructions are for several viewports. As for `RouteNode.contains`, they have to be shown by as many
 * children of the node that follow each other, in the same order.
 *
 * Each instruction is compared in one of two ways (`testFor`). A path is compared with the pages level by level,
 * through the routes that it names. Anything else is compared as `RouteNode.contains` compares it, text by text:
 * what names a route by its route id or by its component has the path that was written for it.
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
 * whole text from the root, as it is for a URL. The routes that lead to `node` are the first ones of that
 * answer, and are left out here.
 *
 * @internal
 */
export function recognizeIn(node: RouteNode, path: string, asker: ViewportInstruction | null = null): $RecognizedRoute[] | null {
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
 * which the URL is written. It asks what is shown and not how it came to be shown, so the answer is the same
 * when the page is opened again from its URL.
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
 * The instruction grammar must not be used for this: `+ ( ) @` and others are syntax there, which would make every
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
 * string is a path, or a string of a configuration: what names a route by its route id does not come here
 * (`createNodeFromRouteInstruction`).
 *
 * The string, joined with the chain of single string children below it, is recognized as a path among the routes of
 * the context of `node`. What the matched route leaves of that path goes to the children of the instruction, for the
 * context of the new node to resolve. A string of a configuration, which is not a path (`InstructionKind.path`),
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
  // early return; we already have a recognized route, don't bother with the rest.
  if (vi.recognizedRoute !== null) return appendNode(log, node, createConfiguredNode(log, node, vi as ViewportInstruction<ITypedNavigationInstruction_string>, vi.recognizedRoute, originalInstruction));

  // A path is matched against the configured paths only, so both lookups by route id
  // below are skipped for it: an id must neither shadow another route's path nor make a route reachable
  // under a second URL.
  const kind = vi._kind;
  const isPath = kind === InstructionKind.path;

  // if there are children, then then it might be the case that the parameters are put in the children, and that case it is best to go the default flow.
  // However, when that's not the case, then we perhaps try to lookup the route-id.
  // This is another early termination.
  if (!isPath && vi.children.length === 0) {
    const result = ctx.routeConfigContext._generateViewportInstruction(vi, node.instruction?.recognizedRoute?.route.endpoint.route.path ?? null) as PathGenerationResult | null;
    if (result !== null) return createNodeFromGeneratedInstruction(log, node, vi, result);
  }

  let path = originalInstruction.component.value;
  let cur = vi;
  const collapsedChildren: ViewportInstruction[] = [];
  while (cur.children.length === 1) {
    cur = cur.children[0];
    if (cur.component.type === NavigationInstructionType.string) {
      path = `${path}/${cur.component.value}`;
      collapsedChildren.push(cur);
    } else {
      break;
    }
  }

  // With `useEagerLoading` the recognizer can answer "nothing matches below this parent" with an empty list
  // instead of null, because a lookup relative to a parent is served from its cache of whole paths. Both mean
  // that no route matched. Left undefined, `rr` passes for a match further down and fails there with a
  // TypeError. The empty default of a parent's viewport gets that answer once the parent's own path has been
  // recognized, and a path always is (no route id short-cuts it): without the default, a route with
  // child routes could not be opened by its path.
  const [rr = null, ...childrenRoutes] = ctx.routeConfigContext.recognize(path, false, node.pathFromRoot) ?? [];
  log.trace('createNode recognized route: %s', rr);
  const residue = rr?.residue ?? null;
  log.trace('createNode residue:', residue);
  // If no route matched (rr == null), or the entire path ended up as residue (meaning the
  // empty-path route matched via its residual endpoint): try route-id lookup first, unless it is a path.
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

    // Only an empty-path match with the whole path left over needs this check.
    if (rr !== null) {
      const route = rr.route.endpoint.route;
      const handler = route.handler;
      if ((handler instanceof LazyRoute && handler._config === null) || isPromise(handler)) {
        return onResolve(handler instanceof LazyRoute ? handler._resolve() : handler, config => {
          route.handler = config;
          return finish(config);
        });
      }
    }
  }

  return finish();

  function finish(loaded?: RouteConfig): void | Promise<void> {
    // The start page may supply child routes through its instance's getRouteConfig().
    if (rr === null || residue === path && hasNoRoutes(rr) && (loaded === void 0 || !hasRouteConfigHook(loaded))) {
      return createFallbackNode(vi, node, log, path, originalInstruction);
    }

    completePathInstruction(vi, path, rr, childrenRoutes, collapsedChildren);
    log.trace('createNode after adjustment vi:%s', vi);
    return appendNode(log, node, createConfiguredNode(log, node, vi as ViewportInstruction<ITypedNavigationInstruction_string>, rr, originalInstruction));
  }
}

function completePathInstruction(
  vi: ViewportInstruction,
  path: string,
  rr: $RecognizedRoute,
  childrenRoutes: $RecognizedRoute[],
  collapsedChildren: ViewportInstruction[],
): void {
  const residue = rr.residue;
  const noResidue = residue === null;
  const collapse = collapsedChildren.length;
  // What the matched route leaves over is resolved in the child context by the same rule. Only the
  // instruction that the router created from a viewport's `default` keeps that mark for itself.
  const residueKind = vi._kind === InstructionKind.viewportDefault ? InstructionKind.configuration : vi._kind;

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

      const collapsedChildVi = collapsedChildren[--j];
      let viewport: string | null = null;
      if (collapsedChildVi != null) {
        viewport = collapsedChildVi.viewport;

        // adjust collapse offset
        let inputPath = collapsedChildVi.component.value as string;
        const matched = `${component}${hasRecognizedRouteResidue ? `/${recognizedRouteResidue}` : ''}`;
        while (matched !== inputPath && j >= 0) {
          inputPath = `${collapsedChildren[--j].component.value as string}/${inputPath}`;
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
}

/**
 * Whether the component of the route of `rr` has no routes of its own. This is asked of the route with the empty
 * path where it matched with all of a path left over: it took nothing of that path, and names a route for it only
 * where its component has routes to go on with.
 *
 * @internal
 */
export function hasNoRoutes(rr: $RecognizedRoute): boolean {
  const handler = rr.route.endpoint.route.handler;
  // a still-unresolved lazy route might still have child routes once loaded, so it is treated like a pending promise
  const routes = handler instanceof LazyRoute ? handler._config?.routes : isPromise(handler) ? null : handler.routes;
  return routes?.length === 0;
}

/**
 * Creates the node for an instruction that names a route by its route id or by its component, and appends it to
 * `node`.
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
 * Appends the node of the route that `vi` names by its route id or by its component. `result` is what the context of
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
 * Whether `vi`, an instruction for a child of `node`, is a part of the URL that the navigation reads with the
 * legacy URL syntax (`ViewportInstructionTree._plain`).
 *
 * Every part of such a URL has the `configuration` kind, and so has the instruction of every route node above
 * it, up to the root. What the `default` of a viewport names is no part of the URL, although it is resolved in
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
 *
 * @internal
 */
export function mayBeLegacyUrl(vi: ViewportInstruction, node: RouteNode, path: string): boolean {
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
  // What the legacy URL syntax made of a URL is an attempt. When a part of it names no route, the URL is read
  // as a plain path, and a fallback is asked there, for that path as a whole. Asked here, it would answer for a part
  // that the URL does not have as a plain path.
  const fallback = isPartOfLegacyAddress(vi, node)
    ? null
    : vpa !== null
      ? vpa.viewport._getFallback(vi, node, ctx)
      // A page without child routes and without a viewport can show nothing below itself, a fallback included.
      // So the fallback that its route configuration has, mostly inherited from the root, does not answer for it:
      // that fails on the missing viewport (AUR3174) or as an unknown element (AUR3552) and hides the mistake,
      // which mostly is a path to a sibling page written without '../'.
      : ctx._isLeaf ? null : ctx.routeConfigContext.config._getFallback(vi, node, ctx);
  if (__DEV__) explainUnknownRoute(log, node, authoredVi, path, vp, fallback !== null);
  if (fallback === null) {
    // A production build prints the code and the parameters only. It has no hint, and the parameters that earlier
    // versions printed keep their places. For a URL that may be written in the legacy URL syntax, the name of what
    // reads that syntax comes behind them: such a URL is opened by the users of an application, and so mostly in a
    // production build.
    const parameters: unknown[] = [name, ctx.routeConfigContext._friendlyPath, vp, name, ctx.routeConfigContext.component.name];
    if (mayBeLegacyUrl(vi, node, path)) parameters.push('LegacyUrlSyntax');
    throw new UnknownRouteError(getMessage(Events.instrNoFallback, ...parameters));
  }

  if (typeof fallback === 'string') {
    const routes = ctx.routeConfigContext;
    log.trace(`Fallback is set to '${fallback}'. Looking for a recognized route.`);
    const rd = routes._findById(fallback, true)[0];
    if (rd !== void 0) return byId(rd);

    // Eager loading shares the recognizer. An unscoped path search would look at the root before the layout.
    const local = routes.recognize(fallback, false, node.pathFromRoot)?.[0];
    if (local !== void 0 && local.residue !== fallback) return byPath(local);

    // Only an inherited configuration can also name an ID in the declaring route table.
    // The layout where navigation failed still supplies the viewport.
    const owner = vpa === null && routes._fallbackConfigFromHook === null ? routes.config._inheritedFallbackFrom : null;
    if (owner !== null) {
      for (let scope = ctx.parent; scope !== null; scope = scope.parent) {
        const table = scope.routeConfigContext;
        const declaredHere = table.config === owner || table._fallbackConfigFromHook === owner;
        if (declaredHere) {
          const inherited = table._findById(fallback, true)[0];
          if (inherited !== void 0) return byId(inherited);
        }
        // A newly searched ancestor path has to name a configured route exactly. A parameter
        // or residual match could otherwise claim a fallback that names a custom element.
        const match = table.recognize(fallback, false, scope.node.pathFromRoot)?.[0];
        if (match?.residue === null && match.route.endpoint.params.length === 0) return byPath(match);
        if (declaredHere) break;
      }
    }

    // Preserve other path matches that the previous unscoped lookup could already find.
    const [rr] = routes.recognize(fallback, true) ?? [];
    if (rr !== void 0 && rr.residue !== fallback) return byPath(rr);
  }

  // fallback is not recognized as a configured route; treat as CE and look for a route configuration.
  log.trace(`The fallback '${fallback}' is not recognized as a route; treating as custom element name.`);
  return onResolve(
    resolveRouteConfiguration(fallback, false, ctx.routeConfigContext.config, null, ctx.routeConfigContext),
    rc => appendNode(log, node, createNode(log, rc, node, vi as ViewportInstruction<ITypedNavigationInstruction_string>))
  );

  function byId(rd: RouteConfig | LazyRoute): void | Promise<void> {
    return appendNode(log, node, onResolve(
      rd instanceof LazyRoute ? rd._resolve() : rd,
      $rd => createNode(log, $rd, node, vi as ViewportInstruction<ITypedNavigationInstruction_string>)
    ));
  }

  function byPath(rr: $RecognizedRoute): void | Promise<void> {
    return appendNode(log, node, createConfiguredNode(log, node, vi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>, rr, null));
  }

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
