import { DI } from '@aurelia/kernel';
import { IRouteViewModel } from './component-agent';
import { IViewportInstruction, NavigationInstruction, ViewportInstructionTree } from './instructions';
import { INavigationOptions } from './options';
import { RouteType } from './route';
import { IRouteContext } from './route-context';
import { IRouter } from './router';

export const IContextRouter = /*@__PURE__*/ DI.createInterface<IContextRouter>('IContextRouter');
export interface IContextRouter extends ContextRouter { }

export class ContextRouter {
  /** @internal */
  public get _options() { return this._router.options; }
  /** @internal */
  public get _logger() { return this._router._logger; }
  /** @internal */
  public get _allResolved() { return this._context.routeConfigContext.allResolved; }

  public constructor(
    /** @internal */ private readonly _router: IRouter,
    /** @internal */ private readonly _context: IRouteContext,
  ) { }

  /**
   * Loads the provided path.
   *
   * A string is a path, and never a route id. It starts at the routes of the component that this router belongs to:
   * a name that is not among them is not looked up among the parents, as a route id is. One case starts elsewhere:
   * in a page without child routes, a path that starts with a name starts at the routes of the component that hosts
   * the page, as it does with `../`. A `../` before it starts one level up, and a `/` at the root. Where the path
   * names no route and no fallback answers, the returned promise rejects (AUR3401).
   *
   * A path that is only a query (`?page=2`) or only a fragment (`#top`) names no route. It keeps the page that is
   * shown, wherever in it the component of this router is, and replaces the query of that page, or its fragment.
   * The components that are shown stay, and none of their hooks runs. In hash mode the text behind a `#` is the
   * route, so only a query is written like this there.
   *
   * Examples:
   *
   * ```ts
   * // Load the path 'product-detail/37', which starts at the routes of the current component.
   * router.load('product-detail/37');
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
   * the call. Should a later call start its navigation in the meantime, this one starts none, and its promise never
   * settles: it ends as a navigation does that a newer one replaced before it started.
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
   * The route is looked up among the routes of the component that this router belongs to, then among those of each
   * parent, nearest first, and the navigation happens where it is found. A route id or a component that names no route
   * is an error: the returned promise rejects, and no navigation starts.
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
    return this._router.load(instructionOrInstructions, { context: this._context, ...options });
  }

  /**
   * Generate a path from the provided instructions.
   *
   * The path is relative to the routing context in which the instructions are resolved: that of the component of
   * this router, or the one that a prefix of a path selects, or the one in which a route is found.
   *
   * Examples:
   *
   * ```ts
   * // 'product-detail/37', which starts at the routes of the current component.
   * router.generatePath({ route: 'product-detail', params: { id: '37' } });
   * // 'product-detail/37?sort=name': what no parameter of the route takes goes into the query.
   * router.generatePath({ route: 'product-detail', params: { id: '37', sort: 'name' } });
   * ```
   *
   * @param instructionOrInstructions - The navigation instruction(s) to generate the path for.
   */
  public generatePath(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[]): string | Promise<string> {
    return this._router.generatePath(instructionOrInstructions, this._context);
  }

  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null): ViewportInstructionTree;
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null, traverseChildren: boolean, resolveLazyRoutes?: boolean): ViewportInstructionTree | Promise<ViewportInstructionTree>;
  public createViewportInstructions(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[], options: INavigationOptions | null, parentRoutePath: string | null, traverseChildren?: boolean, resolveLazyRoutes?: boolean): ViewportInstructionTree | Promise<ViewportInstructionTree> {
    return this._router.createViewportInstructions(instructionOrInstructions, { context: this._context, ...options }, parentRoutePath, traverseChildren as true, resolveLazyRoutes);
  }

  /**
   * Whether what the instructions lead to is shown now, asked from the component that this router belongs to: a
   * path starts at the routes of that component, and a route is looked up from there. `IRouter.isActive` says what
   * is compared.
   *
   * Examples:
   *
   * ```ts
   * // Whether what the path 'product-detail/37' leads to, from the routes of the current component, is shown.
   * router.isActive('product-detail/37');
   * router.isActive({ route: 'product-detail', params: { id: '37' } });
   * ```
   */
  public isActive(instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[]): boolean {
    return this._router.isActive(instructionOrInstructions, this._context);
  }

  /** @internal */
  public _withPage(instructions: ViewportInstructionTree): ViewportInstructionTree {
    return this._router._withPage(instructions);
  }

  /** @internal */
  public _copyWith(context: IRouteContext): IContextRouter {
    return new ContextRouter(this._router, context);
  }

  /** @internal */
  public _copyWithRoot(): IContextRouter {
    return this._copyWith(this._context.root);
  }

  /** @internal */
  public _isOfContext(context: IRouteContext): boolean {
    return this._context === context;
  }
}
