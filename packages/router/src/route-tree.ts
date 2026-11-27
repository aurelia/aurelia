import {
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
  NavigationInstruction,
  NavigationInstructionType,
  Params,
  ViewportInstruction,
  ViewportInstructionTree,
  defaultViewportName,
} from './instructions';
import {
  $RecognizedRoute,
  LazyRoute,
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
  type NavigationOptions,
} from './options';
import { mergeURLSearchParams } from './util';
import {
  ViewportRequest,
} from './viewport-agent';
import { resolveCustomElementDefinition, resolveRouteConfiguration, RouteConfig } from './route';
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

  public computeAbsolutePath(): string {
    if (this.context.routeConfigContext.isRoot) {
      return '';
    }
    const parentPath = this.context.parent!.node.computeAbsolutePath();
    const thisPath = this.instruction!.toUrlComponent(false);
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
    const children = this.children.map(x => x._finalizeInstruction());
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
    return new ViewportInstructionTree(
      this.options,
      true,
      this.root.children.map(x => x._finalizeInstruction()),
      this.queryParams,
      this.fragment,
    );
  }

  /** @internal */
  public _mergeQuery(other: Record<string, string | string[]>): void {
    (this as Writable<RouteTree>).queryParams = Object.freeze(mergeURLSearchParams(this.queryParams, other, true));
  }

  public toString(): string {
    return this.root.toString();
  }
}

export function createAndAppendNodes(
  log: ILogger,
  node: RouteNode,
  vi: ViewportInstruction,
): void | Promise<void> {
  log.trace(`createAndAppendNodes(node:%s,vi:%s`, node, vi);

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
        default: {
          log.trace(`createAndAppendNodes invoking createNode`);
          const ctx = node.context;
          // The route node completes a copy (path, viewport, recognized route, children); the instruction that was passed
          // in stays as authored. Router#_enqueue compares a location event with the instructions of the last transition
          // to tell whether it only announces the published address, and a link passes its instructions on every click.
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
            if (result !== null) {
              node._tree._mergeQuery(result.query);
              const newVi = result.vi;
              // The route node keeps this instruction instead of `vi`, so it has to carry the kind on.
              (newVi as Writable<ViewportInstruction>)._kind = kind;
              (newVi.children as NavigationInstruction[]).push(...vi.children);
              return appendNode(
                log,
                node,
                createConfiguredNode(
                  log,
                  node,
                  newVi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>,
                  newVi.recognizedRoute!,
                  vi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>
                )
              );
            }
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
            if (eagerResult !== null) {
              // As above: this instruction replaces `vi` in the route node.
              (eagerResult.vi as Writable<ViewportInstruction>)._kind = kind;
              node._tree._mergeQuery(eagerResult.query);
              return appendNode(log, node, createConfiguredNode(
                log,
                node,
                eagerResult.vi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>,
                eagerResult.vi.recognizedRoute!,
                vi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>));
            }
            // Route-id lookup failed.
            // If no route was recognized at all, or the matched empty-path component has no child routes
            // configured: use the fallback. Otherwise (matched component has child routes), fall through
            // to the normal path so the child context can handle the residue.
            // a still-unresolved lazy route might still have child routes once loaded, so it is treated like a pending promise
            const handler = rr?.route.endpoint.route.handler;
            const routes = handler instanceof LazyRoute ? handler._config?.routes : isPromise(handler) ? null : handler?.routes;
            if (rr === null || routes?.length === 0) {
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
      }
    case NavigationInstructionType.Promise:
    case NavigationInstructionType.IRouteViewModel:
    case NavigationInstructionType.CustomElementDefinition:
      return createNodeFromComponentInstruction(log, node, vi);
  }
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
        void 0,
        true,
      ),
      result => {
        const { vi: newVi, query } = result!;
        node._tree._mergeQuery(query);
        return appendNode(log, node, createConfiguredNode(
          log,
          node,
          newVi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>,
          newVi.recognizedRoute!,
          vi as ViewportInstruction<ITypedNavigationInstruction_ResolvedComponent>));
      })
    );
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
  const fallback = vpa !== null
    ? vpa.viewport._getFallback(vi, node, ctx)
    : ctx.routeConfigContext.config._getFallback(vi, node, ctx);
  if (__DEV__) {
    const component = ctx.routeConfigContext.component.name;
    const found = findRouteOfAncestor(ctx, path, authoredVi);
    if (fallback === null) {
      throw new UnknownRouteError(getMessage(Events.instrNoFallback, name, ctx.routeConfigContext._friendlyPath, vp, found === null
        ? `did you forget to add '${name}' to the routes list of the route decorator of '${component}'?`
        : `'${found[1]}' matches a route in the routes list of '${found[0]}'; from '${component}' that route is '${found[2]}'.`));
    }
    // The fallback answers, so nothing fails, and a link to a page of the parent shows the not-found page instead
    // of an error. Say so before the fallback takes over.
    // Not in a page without child routes: it has no viewport to show a fallback in, so the fallback that its route
    // configuration has, mostly inherited from the root, fails there on the missing viewport (AUR3174) or as an
    // unknown element (AUR3552), and "the fallback is shown" would be untrue.
    if (found !== null && !ctx._isLeaf) log.warn(getMessage(Events.instrFallbackForRouteOfAncestor, name, ctx.routeConfigContext._friendlyPath, found[0], component, found[2]));
  }
  // A production build prints the code and the parameters only. It has no hint, and keeps the parameters it always had.
  if (fallback === null) throw new UnknownRouteError(getMessage(Events.instrNoFallback, name, ctx.routeConfigContext._friendlyPath, vp, name, ctx.routeConfigContext.component.name));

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
  if (__DEV__ && /^[:*]/.test(route.path) && typeof originalVi?.component.value === 'string') {
    // A route that begins with a parameter matches every name, the name of a page of the parent included: a link to
    // that page, written without '../', then shows this route with the name as its parameter value, and nothing
    // fails. The same happens to the links of a page that gets its first child routes.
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
              const $node = childCtx.node = RouteNode.create({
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
              $node._setTree(node._tree);

              log.trace(`createConfiguredNode(vi:%s) -> %s`, vi, $node);

              return $node;
            }
          );

        });
    }

    // Migrate parameters to the redirect.
    // The matched path and `redirectTo` are both path patterns of this route table: `/` separates the segments, and
    // a segment that starts with `:` or `*` is a parameter whose name ends, as in the route recognizer, before the
    // optional marker `?` or a constraint `{{...}}`. The patterns are paired by position: a parameter of the redirect
    // gets its value only where the matched pattern has a parameter as well, otherwise its text is kept.
    // The instruction grammar must not be used for this: `+ ( ) @` and others are syntax there, which made every
    // constraint that contains one of them an error.
    const origSegs = route.path.split('/').filter(Boolean);
    const newPath = $handler.redirectTo.split('/').filter(Boolean).map((seg, i) => {
      const name = /^[:*]([^?{]+)/.exec(seg)?.[1];
      return name !== void 0 && i < origSegs.length && /^[:*]/.test(origSegs[i]) ? rr.route.params[name] : seg;
    }).filter(Boolean).join('/');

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
    log.trace(`appendNode($childNode:%s)`, $childNode);
    node._appendChild($childNode);
    return $childNode.context.vpa._scheduleUpdate(node._tree.options.transitionPlan, $childNode);
  });
}
