import { IDisposable, IIndexable, isPromise, noop, resolve } from '@aurelia/kernel';
import {
  ICustomAttributeViewModel,
  INode,
  CustomElement,
  CustomAttribute,
  IWindow,
} from '@aurelia/runtime-html';

import { IRouteContext } from '../route-context';
import { NavigationInstruction, Params, ViewportInstructionTree } from '../instructions';
import { IRouterEvents } from '../router-events';
import { ILocationManager } from '../location-manager';
import { bmFromView, bmToView } from '../util';
import { IContextRouter } from '../context-router';
import { Events, error } from '../events';
import { RouteTargetError } from '../router';

export class LoadCustomAttribute implements ICustomAttributeViewModel {

  /** @internal */ private readonly _el: INode<HTMLElement> = resolve<INode<HTMLElement>>(INode as unknown as INode<HTMLElement>);
  /** @internal */ private _ctxRouter: IContextRouter = resolve(IContextRouter);
  /** @internal */ private readonly _events: IRouterEvents = resolve(IRouterEvents);
  /** @internal */ private readonly _locationMgr: ILocationManager = resolve(ILocationManager);

  public route: unknown;
  public params?: Params;
  public attribute: string = 'href';
  public active: boolean = false;

  /**
   * When not bound, it defaults to the injected instance of the router context.
   */
  public context?: IRouteContext;

  /** @internal */ private _instructions: ViewportInstructionTree | null = null;
  /** @internal */ private _pending: Promise<void> | undefined = void 0;
  /** @internal */ private _navigationEndListener: IDisposable | null = null;
  /** @internal */ private readonly _isEnabled: boolean;
  /** @internal */ private readonly _activeClass: string | null;

  public constructor() {
    const el = this._el;
    // The router leaves the click to the browser on an element that is explicitly marked as external, and on a link
    // that its markup hands to the browser (`download`, or a `target` that opens elsewhere): `load` writes a real
    // href on a link, and without the click listener the browser follows it by itself.
    //
    // The markup is read once, here, as `href` does for its target: a target that a binding sets later is not seen.
    // Reading the target at the click would change links that work today, because a target bound to a nullish value
    // is rendered as the text "undefined" or "null", which the browser takes for the name of another window.
    let isEnabled = !el.hasAttribute('external') && !el.hasAttribute('data-external');
    // `load` also works on buttons and other elements. `download` and `target` are read only on an HTML `a` element.
    if (isEnabled && el.nodeName === 'A') {
      const target = el.getAttribute('target');
      if (el.hasAttribute('download')) {
        isEnabled = false;
      } else if (target && target !== '_self') {
        // With any other target the link stays in the application's window only if the target names that window, or
        // is `_top` or `_parent` and the application is not in a frame.
        const wnd = resolve(IWindow);
        isEnabled = target === wnd.name || target === '_top' && wnd.top === wnd || target === '_parent' && wnd.parent === wnd;
      }
    }
    this._isEnabled = isEnabled;
    this._activeClass = this._ctxRouter._options.activeClass;
  }

  public binding(): void | Promise<void> {
    if (this._isEnabled) {
      this._el.addEventListener('click', this.onClick as EventListener);
    }
    this._navigationEndListener = this._events.subscribe('au:router:navigation-end', () => this._updateActive());
    return this._update();
  }

  public attaching(): void | Promise<void> {
    const promise = this._ctxRouter._allResolved;
    if (promise !== null) {
      return promise.then(() => {
        return this._update();
      });
    }
    return this._pending;
  }

  public unbinding(): void {
    this._pending = void 0;
    if (this._isEnabled) {
      this._el.removeEventListener('click', this.onClick);
    }
    this._navigationEndListener!.dispose();
  }

  public valueChanged(): void {
    // Unlike binding and attaching, a bindable change has no lifecycle owner to receive
    // a failed lazy mapping, so report it here instead of leaving the rejection unhandled.
    this._update()?.catch(err => error(this._ctxRouter._logger, Events.rcEagerPathGenerationFailed, this.route, err));
  }

  /** @internal */
  private _update(): void | Promise<void> {
    this._pending = void 0;
    const component = this.route as NavigationInstruction;
    // this allows binding context to null for navigation from root; unbound vs explicit null binding
    const ctx = this.context;
    if (ctx === null) {
      this._ctxRouter = this._ctxRouter._copyWithRoot();
    } else if (ctx !== void 0 && !this._ctxRouter._isOfContext(ctx)) {
      this._ctxRouter = this._ctxRouter._copyWith(ctx);
    }
    let instructions: ViewportInstructionTree | Promise<ViewportInstructionTree> | null = null;
    if (component != null && this._ctxRouter._allResolved === null) {
      const params = this.params;
      try {
        instructions = this._ctxRouter.createViewportInstructions(
          typeof params === 'object' && params !== null
            ? { component, params }
            : component,
          null,
          null,
          false,
          true,
        );
      } catch (err) {
        this._reportTargetError(err);
      }
    }

    if (isPromise(instructions)) {
      // An opaque factory must resolve before a type-bound link has a truthful href.
      // The promise also owns publication: a changed or unbound link retires it.
      this._updateInstructions(null);
      const pending = this._pending = instructions.then(
        resolved => {
          if (this._pending === pending) {
            this._pending = void 0;
            this._updateInstructions(resolved);
          }
        },
        error => {
          if (this._pending === pending) {
            this._pending = void 0;
            this._reportTargetError(error);
          }
        },
      );
      return pending;
    }
    this._updateInstructions(instructions);
  }

  /**
   * Logs what is wrong with the target of this link, as the error that it is. The link is left without instructions,
   * and so without an href: a target that names no route is a mistake of the page, and no reason to fail the page.
   * Whatever else fails while the route is looked up, such as a module that does not load, is thrown on: to the
   * lifecycle that binds the link, or to `valueChanged`.
   *
   * @internal
   */
  private _reportTargetError(err: unknown): void {
    if (!(err instanceof RouteTargetError)) throw err;
    this._ctxRouter._logger.error(err);
  }

  /** @internal */
  private _updateInstructions(instructions: ViewportInstructionTree | null): void {
    this._instructions = instructions;
    const href = instructions?.toUrl(false, this._ctxRouter._options._urlParser, true) ?? null;
    const hasHref = href !== null;
    // `toUrl` owns route serialization; the location manager owns the
    // deployment base. In hash mode the serialized value is application-rooted
    // (`/#/...`) but still not deployment-qualified. Materialize both modes
    // here so `load` and `href`, including native or modified-click activation,
    // target the same URL.
    const url = hasHref ? this._locationMgr.addBaseHref(href) : null;
    const controller = CustomElement.for(this._el, { optional: true });
    if (controller !== null) {
      (controller.viewModel as IIndexable)[this.attribute] = url;
    } else {
      if (!hasHref) {
        this._el.removeAttribute(this.attribute);
      } else {
        this._el.setAttribute(this.attribute, url!);
      }
    }
    // A mapping may finish after navigation-end, or be bound to an already active route.
    this._updateActive();
  }

  /** @internal */
  private _updateActive(): void {
    const active = this.active = this._instructions !== null && this._ctxRouter.isActive(this._instructions);
    if (this._activeClass !== null) {
      this._el.classList.toggle(this._activeClass, active);
    }
  }

  private readonly onClick = (e: MouseEvent): void => {
    if (this._instructions === null) {
      return;
    }

    // Ensure this is an ordinary left-button click.
    if (e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || e.button !== 0) {
      return;
    }

    e.preventDefault();
    // Nobody waits for the navigation of a click, so its promise has nobody to tell where it fails: the router has
    // logged that.
    void Promise.resolve(this._ctxRouter.load(this._instructions)).catch(noop);
  };
}
CustomAttribute.define({
  name: 'load',
  defaultProperty: 'route',
  bindables: {
    route: { mode: bmToView, callback: 'valueChanged' },
    params: { mode: bmToView, callback: 'valueChanged' },
    attribute: { mode: bmToView },
    active: { mode: bmFromView },
    context: { mode: bmToView, callback: 'valueChanged' }
  }
}, LoadCustomAttribute);
