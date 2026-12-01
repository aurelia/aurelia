import { type IDisposable, isArray, isPromise } from '@aurelia/kernel';

import { type IContextRouter } from '../context-router';
import { type IViewportInstruction, type NavigationInstruction, type ViewportInstructionTree } from '../instructions';
import { type ILocationManager } from '../location-manager';
import { type IRouterEvents } from '../router-events';
import { RouteTargetError, UnknownRouteError, isUnresolved } from '../router';

/**
 * The attribute that makes an element a link, as far as its `LinkState` works with it.
 *
 * @internal
 */
export interface ILink {
  /** The router of the routing context at which the link starts. A link can be given another context. */
  readonly _ctxRouter: IContextRouter;
  /**
   * What the link says to navigate to, as the router takes it. Where the link has something that it cannot take,
   * this throws what is wrong with it.
   */
  _getTarget(): NavigationInstruction | readonly NavigationInstruction[];
  /** Gives the link `url` for its href, or takes its href away. */
  _setHref(url: string | null): void;
  /** Tells the link whether what it leads to is shown. Only a link that shows as much has this. */
  _setActive?(active: boolean): void;
}

/**
 * What the `load` attribute and the `href` attribute keep of a link in the same way: the instructions for where the
 * link leads, the href that was written from them, and what the link has said about its target.
 *
 * A link looks its target up when it gets a value (`_update`), and keeps the instructions that come of it. They stay
 * the ones that they are until the value changes: a click navigates to them, and when a navigation has ended, the
 * link is brought up to date from them (`_refresh`).
 *
 * @internal
 */
export class LinkState {
  /**
   * The instructions for where the link leads, or `null` while it leads nowhere that the router knows of: it has no
   * value, its target names no route that can be shown, or its route is still being looked up.
   */
  public _instructions: ViewportInstructionTree | null = null;
  /** The lookup of a route that has to be waited for. A link that changes or is unbound in the meantime drops it. */
  public _pending: Promise<void> | undefined = void 0;
  /** The href that was written last for the link, or `null` where its href was taken away. */
  private _href: string | null = null;
  /**
   * Whether the link has said what is wrong with it as it is now: that its target names no route which can be shown,
   * or that its href could not be written. A link says such a thing once. It is brought up to date after every
   * navigation, which finds the same fault again, and stays quiet about it there until its value changes. That holds
   * also where its href could be written in between: the page that a link starts at can go and come back any number
   * of times, and the link has said what becomes of it without that page.
   */
  private _hasReported: boolean = false;
  /**
   * Whether the target of the link is looked up again after each navigation. That is so where the link named a
   * route by an id that no route had: a navigation can have loaded a route on demand since, whose component
   * declares that id. Nothing else that is wrong with a target changes with a navigation.
   */
  private _isLookedUpAgain: boolean = false;
  private _navigationEndListener: IDisposable | null = null;
  private _navigationCancelListener: IDisposable | null = null;

  public constructor(
    private readonly _link: ILink,
    private readonly _locationMgr: ILocationManager,
    private readonly _events: IRouterEvents,
  ) { }

  /**
   * From now on the link is brought up to date when a navigation has ended. A link that shows whether it is active
   * is told as well when a navigation was refused.
   */
  public _bind(): void {
    const events = this._events;
    this._navigationEndListener = events.subscribe('au:router:navigation-end', () => this._refresh());
    if (this._link._setActive !== void 0) {
      this._navigationCancelListener = events.subscribe('au:router:navigation-cancel', () => this._refreshActive());
    }
  }

  public _unbind(): void {
    this._pending = void 0;
    this._navigationEndListener!.dispose();
    this._navigationCancelListener?.dispose();
  }

  /**
   * Looks up where the link leads, with the value that it has now, and writes its href. `hasTarget` says whether
   * there is something to look up. Where the route has to be waited for, the href is written when the route is
   * known, and the promise for that is returned.
   *
   * A target that names no route which can be shown is said once, and leaves the link without an href: that is a
   * mistake of the page, and no reason to fail the page. Whatever else fails while the route is looked up, such as
   * a module that does not load, is thrown on: to the lifecycle that binds the link, or to whoever changed its value.
   */
  public _update(hasTarget: boolean): void | Promise<void> {
    this._forget();
    const instructions = hasTarget ? this._lookUp(true) : null;
    if (!isPromise(instructions)) {
      this._take(instructions, false);
      return;
    }
    // There is no truthful href before the route is known. The promise also owns the href that follows: a link that
    // changes or is unbound in the meantime retires it.
    this._take(null, false);
    const pending = this._pending = instructions.then(
      resolved => {
        if (this._pending === pending) {
          this._pending = void 0;
          this._take(resolved, false);
        }
      },
      (err: unknown) => {
        if (this._pending === pending) {
          this._pending = void 0;
          this._report(err);
        }
      },
    );
    return pending;
  }

  /**
   * The link got a value of its own to write as its href, which the router has nothing to do with: it has no
   * instructions, and nothing to bring up to date.
   */
  public _release(): void {
    this._forget();
    this._instructions = null;
  }

  /**
   * The link has another value from here on. A route that is still being looked up for the value before is not
   * waited for any longer, and what the link has said was about that value.
   */
  private _forget(): void {
    this._pending = void 0;
    this._hasReported = this._isLookedUpAgain = false;
  }

  /**
   * Creates the instructions for the target of the link, or returns `null` where the target names no route that can
   * be shown, which the link then says (`_report`).
   *
   * With `canWait`, routes that are still being resolved are waited for, and a route can be loaded to find a
   * component. Without it, the answer is what is known now: nothing is waited for, and nothing is loaded.
   */
  private _lookUp(canWait: boolean): ViewportInstructionTree | Promise<ViewportInstructionTree> | null {
    try {
      return this._link._ctxRouter.createViewportInstructions(this._link._getTarget(), null, null, false, canWait);
    } catch (err) {
      this._report(err);
      return null;
    }
  }

  /**
   * Logs what is wrong with the target of the link, as the error that it is. Any other error is thrown on.
   *
   * Where the target named a route by an id that no route has, the link will look again. That takes a target which
   * is text all the way down (`isText`): looking it up again must call nothing and load nothing.
   */
  private _report(err: unknown): void {
    if (!(err instanceof RouteTargetError)) throw err;
    this._hasReported = true;
    this._isLookedUpAgain = err instanceof UnknownRouteError && isText(this._link._getTarget());
    this._link._ctxRouter._logger.error(err);
  }

  /**
   * Brings the link up to date with the page that a navigation has ended with.
   *
   * A link that has instructions writes them again. They stay the ones that they are, so nothing is looked up for
   * this and nothing is loaded. What stands in front of their path is read from the pages above the link, which can
   * show other parameters by now, and a link to a query or to a fragment alone gets the address of the page that is
   * shown now.
   *
   * A link that has none, because it named a route by an id that no route had, looks that id up again among the
   * routes that are known now (`_isLookedUpAgain`). That lookup raises nothing while the id still has no route, so
   * the link does not say that again. Where the route is there by now and cannot be shown with what the link has,
   * that is another thing to say: the link says it, and stops looking (`_report`).
   *
   * The router calls this while it publishes the end of the navigation, for every link that is there. An error that
   * leaves here is taken for an error of that navigation, although it has ended: its promise rejects, and the router
   * restores the page before it, which ends with this call again. So none does, whatever it is: the link is left
   * without an href, and says why, once.
   *
   * That holds as well for what is thrown where the link is given its values. A link that is a component gets its
   * href as a property of that component, and whether it is active goes to whatever `active` is bound to: both are
   * code of the application.
   */
  private _refresh(): void {
    try {
      const stored = this._instructions;
      if (stored !== null) {
        this._take(stored, true);
      } else if (this._isLookedUpAgain) {
        const instructions = this._lookUp(false);
        // A target that still has no route is no path: written as one, it would lead to the text of its id.
        if (instructions === null || isPromise(instructions) || instructions.children.some(isUnresolved)) return;
        this._hasReported = this._isLookedUpAgain = false;
        this._take(instructions, false);
      }
    } catch (err) {
      // The link keeps its instructions: after the next navigation they may be written without an error.
      const link = this._link;
      const logger = link._ctxRouter._logger;
      // What goes wrong here is said the first time, and not again while the link has the value that it has.
      const isFirst = !this._hasReported;
      this._hasReported = true;
      if (isFirst) logger.error(err);
      try {
        link._setActive?.(false);
        link._setHref(this._href = null);
      } catch (refused) {
        // The code that the link gives its values to has thrown for these as well, so the link cannot be left
        // without an href either. It keeps what it has.
        if (isFirst) logger.error(refused);
      }
    }
  }

  /**
   * Tells the link again whether what it leads to is shown, when a navigation was refused.
   *
   * Such a navigation changes no page, so most links are what they were before it. But a link is compared with the
   * route tree as it is at that moment, and while a navigation runs, that is the tree of the pages which the
   * navigation is bringing. A link that got its value in that time has the answer for pages that never came.
   *
   * Nothing else is brought up to date here: the hrefs are those of the page that is shown, as they were.
   *
   * As for `_refresh`, the router calls this while it publishes its event, and nothing that goes wrong for a link
   * may reach the navigation.
   */
  private _refreshActive(): void {
    const link = this._link;
    try {
      const instructions = this._instructions;
      link._setActive!(instructions !== null && link._ctxRouter.isActive(instructions));
    } catch (err) {
      link._ctxRouter._logger.error(err);
    }
  }

  /**
   * Takes `instructions` for where the link leads, and writes its href from them, and whether they are shown.
   * `isRefresh` says that the link had them already, and writes them again after a navigation.
   */
  private _take(instructions: ViewportInstructionTree | null, isRefresh: boolean): void {
    this._instructions = instructions;
    const link = this._link;
    const router = link._ctxRouter;
    // A link to a query or to a fragment alone has the address of the page that is shown now, with that query or
    // fragment: that is where a click on it leads.
    // The instructions write the path, and the location manager owns the deployment base. In hash mode the path
    // starts at the application root (`/#/...`) and still has no base. With both, a click that the browser follows
    // by itself leads to the same address as one that the router takes.
    const url = instructions === null
      ? null
      : this._locationMgr.addBaseHref(router._withPage(instructions)._toUrl(false, router._options._urlParser, true, isRefresh));
    // Most navigations change nothing for most links: after one, the href is only written where it is another one
    // than the link wrote last.
    if (!isRefresh || url !== this._href) link._setHref(this._href = url);
    // The route of a link can become known after a navigation has ended, and can be one that is shown already.
    link._setActive?.(instructions !== null && router.isActive(instructions));
  }
}

/**
 * Whether `target` is text and nothing else: ids of routes and paths, by themselves or in the objects and arrays
 * that an application writes its targets with. Instructions are created from such a target without calling anything.
 * A function in the place of a component is called for that, and is mostly what imports a module.
 */
function isText(target: unknown): boolean {
  if (typeof target === 'string') return true;
  if (isArray(target)) return target.every(isText);
  if (typeof target !== 'object' || target === null) return false;
  const { route, component, path, children } = target as IViewportInstruction;
  return isText(route ?? component ?? path) && (children == null || children.every(isText));
}
