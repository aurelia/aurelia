import { IIndexable, isArray, noop, resolve } from '@aurelia/kernel';
import {
  ICustomAttributeViewModel,
  INode,
  CustomElement,
  CustomAttribute,
  IWindow,
} from '@aurelia/runtime-html';

import { IRouteContext } from '../route-context';
import { IViewportInstruction, NavigationInstruction, Params } from '../instructions';
import { IRouterEvents } from '../router-events';
import { ILocationManager } from '../location-manager';
import { bmFromView, bmToView, describeValue } from '../util';
import { IContextRouter } from '../context-router';
import { Events, getMessage } from '../events';
import { RouteTargetError } from '../router';
import { isPartialViewportInstruction, isPathInstruction } from '../validation';
import { LinkState } from './link-state';

/**
 * What `params` holds as long as nothing is bound to it. A binding that has no value yet leaves `undefined` there,
 * and for a path the two are not the same (`LoadCustomAttribute._getTarget`).
 */
const unbound: Params = Object.freeze({});

export class LoadCustomAttribute implements ICustomAttributeViewModel {

  /** @internal */ private readonly _el: INode<HTMLElement> = resolve<INode<HTMLElement>>(INode as unknown as INode<HTMLElement>);
  /**
   * The router of the routing context at which the link starts: the context of the component that has the link, or
   * the one that is bound to `context`.
   *
   * @internal
   */
  public _ctxRouter: IContextRouter = resolve(IContextRouter);
  /**
   * The instructions for where the link leads, the href that is written from them, and what the link has said.
   *
   * @internal
   */
  private readonly _state: LinkState = new LinkState(this, resolve(ILocationManager), resolve(IRouterEvents));

  /**
   * Where the link goes, as a path. This is the default property, so `load="some/path"` sets it. The path is read
   * like a path that is passed to `load()`, and next to `params` it takes the values for the parameters that it
   * names.
   *
   * When it is bound, it also takes whatever else can be navigated to: an instruction object, a component, or an
   * array of these.
   */
  public path: unknown;
  /**
   * Where the link goes, as a route: its route id, or its component. The route is looked up as it is for an
   * instruction object that has the same value under `route`.
   *
   * `<a load="route: orders">`
   *
   * A run of `./` and `../` before a route id (`'../users'`) is still read: it says at which routing context the
   * lookup starts. It is deprecated; write the route id alone. A development build warns about it.
   */
  public route: unknown;
  /**
   * The values for the parameters of the route path of the `route`, or for the parameters that the `path` names. What
   * that path does not take goes to the query.
   *
   * `<a load="route: order; params.bind: { orderId: order.id }">`
   *
   * While a parameter that the path requires has no value, the link has no href, and a click on it opens nothing. The
   * value can come later, with another value of `params`, so a link that has a `params` says nothing about it in the
   * meantime.
   */
  public params?: Params = unbound;
  public attribute: string = 'href';
  /**
   * Whether what the link leads to is shown (`IRouter.isActive` says what is compared). Bind it to read the state:
   * `active.bind: isOrdersActive`. Where the router is configured with an `activeClass`, the element also has that
   * class while the link is active.
   */
  public active: boolean = false;

  /**
   * When not bound, it defaults to the injected instance of the router context.
   */
  public context?: IRouteContext;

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
    this._state._bind();
    return this._update();
  }

  public attaching(): void | Promise<void> {
    const promise = this._ctxRouter._allResolved;
    if (promise !== null) {
      return promise.then(() => {
        return this._update();
      });
    }
    return this._state._pending;
  }

  public unbinding(): void {
    if (this._isEnabled) {
      this._el.removeEventListener('click', this.onClick);
    }
    this._state._unbind();
  }

  public valueChanged(): void {
    // Unlike binding and attaching, a bindable change has no lifecycle owner to receive what the lookup of the new
    // value fails with: the link logs it, and lets nothing out.
    this._state._change(() => this._update());
  }

  /** @internal */
  private _update(): void | Promise<void> {
    // this allows binding context to null for navigation from root; unbound vs explicit null binding
    const ctx = this.context;
    if (ctx === null) {
      this._ctxRouter = this._ctxRouter._copyWithRoot();
    } else if (ctx !== void 0 && !this._ctxRouter._isOfContext(ctx)) {
      this._ctxRouter = this._ctxRouter._copyWith(ctx);
    }
    // While the routes of the context are still being resolved, there is nothing to look the target up among.
    return this._state._update((this.path != null || this.route != null) && this._ctxRouter._allResolved === null);
  }

  /**
   * What this link says to navigate to, as the router takes it: its path or its route, with the parameters.
   *
   * A link has one of the two. `route` names one route, by its route id or by its component, and whatever
   * else can be navigated to belongs to `path`. A path next to a route, and an instruction object or an array in the
   * place of a route, is a mistake of the page, as a route that is not there is one, and is reported in the same way
   * (`LinkState._report`).
   *
   * @internal
   */
  public _getTarget(): NavigationInstruction | readonly NavigationInstruction[] {
    const { path, route } = this;
    // Only an object has values. Here `params` is `undefined` where nothing is bound to it, and `null` where what
    // is bound has none.
    const params = this.params === unbound ? void 0 : typeof this.params === 'object' ? this.params : null;
    if (route == null) {
      // Next to `params`, a path names its parameters. That holds while the binding of `params` has no value yet:
      // the values are missing then, and the path is not taken as it is written. Whatever else is bound to `path`
      // is the target that it is and names no parameters, so a `params` without values says nothing next to it.
      const asItIs = params === void 0 || params === null && typeof path !== 'string';
      return (asItIs ? path : { path, params }) as NavigationInstruction;
    }

    // A production build prints which of the mistakes it is, and what the route holds. A development build says
    // what to write instead.
    if (path != null) {
      throw new RouteTargetError(getMessage(Events.instrInvalidLinkRoute, __DEV__
        ? 'both a path and a route. Use only one of them (load="some/path" or load="route: some-id; params.bind: { ... }").'
        : 'path-and-route'));
    }
    const holds = isArray(route)
      ? 'array'
      : isPartialViewportInstruction(route as IViewportInstruction) || isPathInstruction(route as IViewportInstruction)
        ? 'object'
        : null;
    if (holds !== null) {
      const described = describeValue(route);
      throw new RouteTargetError(__DEV__
        ? getMessage(Events.instrInvalidLinkRoute, holds === 'array'
          ? `an array in 'route': ${described}. The key 'route' takes a route id or a component; bind an array to the attribute itself (load.bind="[ ... ]").`
          : `an instruction object in 'route': ${described}. The key 'route' takes a route id or a component; bind an instruction object to the attribute itself (load.bind="{ ... }").`)
        : getMessage(Events.instrInvalidLinkRoute, holds, described));
    }

    // The object names its `params` only where the link has one. That is what tells a link whose values can still
    // come, with a later value of `params`, from a link that will never have any (`LinkState._report`).
    return (params === void 0 ? { route } : { route, params }) as IViewportInstruction;
  }

  /**
   * Gives the link `url` for its href, or takes its href away: on the attribute of its element, or on the property
   * of the component that the element is.
   *
   * @internal
   */
  public _setHref(url: string | null): void {
    const controller = CustomElement.for(this._el, { optional: true });
    if (controller !== null) {
      (controller.viewModel as IIndexable)[this.attribute] = url;
    } else {
      if (url === null) {
        this._el.removeAttribute(this.attribute);
      } else {
        this._el.setAttribute(this.attribute, url);
      }
    }
  }

  /**
   * Tells the link whether what it leads to is shown: in its `active` property, and with the class that the router
   * is configured to mark such a link with.
   *
   * @internal
   */
  public _setActive(active: boolean): void {
    this.active = active;
    if (this._activeClass !== null) {
      this._el.classList.toggle(this._activeClass, active);
    }
  }

  private readonly onClick = (e: MouseEvent): void => {
    const instructions = this._state._instructions;
    if (instructions === null) {
      return;
    }

    // Ensure this is an ordinary left-button click.
    if (e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || e.button !== 0) {
      return;
    }

    e.preventDefault();
    // Nobody waits for the navigation of a click, so its promise has nobody to tell where it fails: the router has
    // logged that.
    void Promise.resolve(this._ctxRouter.load(instructions)).catch(noop);
  };
}
CustomAttribute.define({
  name: 'load',
  defaultProperty: 'path',
  bindables: {
    path: { mode: bmToView, callback: 'valueChanged' },
    route: { mode: bmToView, callback: 'valueChanged' },
    params: { mode: bmToView, callback: 'valueChanged' },
    attribute: { mode: bmToView },
    active: { mode: bmFromView },
    context: { mode: bmToView, callback: 'valueChanged' }
  }
}, LoadCustomAttribute);
