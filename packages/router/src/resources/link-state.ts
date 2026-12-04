import { type IDisposable, isArray, isPromise } from '@aurelia/kernel';

import { type IContextRouter } from '../context-router';
import { Events, getMessage } from '../events';
import { type IViewportInstruction, type NavigationInstruction, type ViewportInstructionTree } from '../instructions';
import { type ILocationManager } from '../location-manager';
import { warnOfRouteIdPaths } from '../route-tree';
import { type IRouterEvents } from '../router-events';
import { InstructionError, RouteTargetError, UnknownRouteError, isUnresolved } from '../router';
import { andList, orList, placeholderValues } from '../util';
import { isPartialViewportInstruction } from '../validation';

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
   * value, its target cannot be shown as it is written, a parameter of its route has no value yet, or its route is
   * still being looked up.
   */
  public _instructions: ViewportInstructionTree | null = null;
  /** The lookup of a route that has to be waited for. A link that changes or is unbound in the meantime drops it. */
  public _pending: Promise<void> | undefined = void 0;
  /**
   * The href that the link has: the one that it was given last, or `null` where its href was taken away. An href
   * that the link refused, by throwing for it, is not one that it has.
   */
  private _href: string | null = null;
  /**
   * Whether the link has said what is wrong with it as it is now: that its target cannot be shown as it is written,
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
   * What is wrong with the target as it was written is said once, and leaves the link without an href: that is a
   * mistake of the page, and no reason to fail the page (`_report`). Whatever else fails while the route is looked
   * up, such as a module that does not load, is thrown on: to the lifecycle that binds the link, or to `_change`.
   *
   * A path cannot be wrong in that way: the link has its href whether the path names a route or not. A development
   * build warns here where the path is the id of a route and no path (`warnOfRouteIdPaths`). That is said for the
   * value that the link got, and not again when the link is brought up to date after a navigation.
   */
  public _update(hasTarget: boolean): void | Promise<void> {
    this._forget();
    let instructions: ViewportInstructionTree | Promise<ViewportInstructionTree> | null = null;
    try {
      if (hasTarget) instructions = this._lookUp(true);
    } catch (err) {
      // With a value that cannot be looked up the link leads nowhere, whoever is told why: it gives up the target
      // and the href of its value before. A link without instructions has neither.
      if (this._instructions !== null) this._take(null, false);
      throw err;
    }
    if (!isPromise(instructions)) {
      if (__DEV__ && instructions !== null) warnOfRouteIdPaths(instructions);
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
          if (__DEV__) warnOfRouteIdPaths(resolved);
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
   * Runs `update`, which gives the link another value after it was bound (`_update`).
   *
   * While a link is bound, a lifecycle waits for its route, and takes whatever the lookup fails with. A value that
   * changes later has neither: an error that left here would end up in the binding that brought the value, and a
   * rejection would be handled by nobody. So nothing leaves here. What the link does not report itself is logged as
   * the error that it is, whether it was thrown at once or came of a route that had to be waited for (`_fail`).
   */
  public _change(update: () => void | Promise<void>): void {
    try {
      update()?.catch((err: unknown) => { this._fail(err); });
    } catch (err) {
      this._fail(err);
    }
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
   * Creates the instructions for the target of the link, or returns `null` where the target cannot be taken as it
   * was written, which the link then says, unless only a value is missing (`_report`).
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
   * Logs what is wrong with the target of the link as it was written, as the error that it is. Any other error is
   * thrown on.
   *
   * Where the target named a route by an id that no route has, the link will look again. That takes a target which
   * is text all the way down (`isText`): looking it up again must call nothing and load nothing.
   *
   * A path that only lacks values is another matter (`RouteTargetError._missingValues`). The data of a page is often
   * not there yet when its links are bound, and comes with a later value of `params`. So a link that has a `params`
   * says nothing about a value that is missing: it has no href until the value is there. A development build warns
   * where the value seems to be there already, under a key that no parameter takes. Only a link that has no `params`
   * at all is a mistake of its page, because nothing will bring its values.
   */
  private _report(err: unknown): void {
    if (!(err instanceof InstructionError)) throw err;
    const link = this._link;
    const logger = link._ctxRouter._logger;
    this._isLookedUpAgain = err instanceof UnknownRouteError && isText(link._getTarget());

    const lacking = err instanceof RouteTargetError ? err._missingValues : null;
    if (lacking !== null) {
      const { target, reasons, missing, unused } = lacking;
      // An instruction that holds no values cannot tell a `params` that has no value yet from one that is not
      // there. What the link is bound to can.
      if (lacking.hasParams || awaitsParams(link._getTarget())) {
        if (__DEV__ && unused.length > 0) {
          logger.warn(getMessage(Events.rcEagerPathGenerationFailed, target, `${reasons} The link has no href until such a value is there. Its 'params' has no key ${orList(missing)}, but it has ${andList(unused)}, which no parameter takes. Is a key misspelled?`));
        }
        return;
      }
      // A production build prints the code and the parameters only: there the error is logged as it was raised.
      // A link has no call, so the spelling for code is that of the object that the link is bound to.
      if (__DEV__) {
        const values = placeholderValues(missing);
        err = new RouteTargetError(getMessage(Events.rcEagerPathGenerationFailed, target, `${reasons} The link has no 'params', and so no value for any parameter. Add the values in 'params' (load="route: ...; params.bind: ${values}" in a template, { route: ..., params: ${values} } in an object that is bound to load or to href).`));
      }
    }

    this._hasReported = true;
    logger.error(err);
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
   * that is another thing to say: the link says it, unless only a value is missing, and stops looking (`_report`).
   *
   * The router calls this while it publishes the end of the navigation, for every link that is there. An error that
   * leaves here is taken for an error of that navigation, although it has ended: its promise rejects, and the router
   * restores the page before it, which ends with this call again. So none does, whatever it is: the link is left
   * without an href, and says why, once (`_fail`).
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
      this._fail(err);
    }
  }

  /**
   * Logs `err`, which kept the link from being given its href, and leaves the link without an href and not active.
   * This is where an error ends that must not leave the link: after a navigation (`_refresh`), and after a change of
   * its value (`_change`).
   *
   * The link keeps the instructions that it has: after the next navigation they may be written without an error.
   */
  private _fail(err: unknown): void {
    const link = this._link;
    const logger = link._ctxRouter._logger;
    // What goes wrong here is said the first time, and not again while the link has the value that it has.
    const isFirst = !this._hasReported;
    this._hasReported = true;
    if (isFirst) logger.error(err);
    // Only a link that has instructions is left with an href to take away. One without them was asked to give its
    // href up when its target was looked up, and lost it or refused then (`_take`).
    if (this._instructions === null) return;
    // The code that the link gives its values to can throw for these two as well. Each is given by itself, so that
    // a link which refuses the one is still given the other.
    try {
      link._setActive?.(false);
    } catch (refused) {
      if (isFirst) logger.error(refused);
    }
    try {
      link._setHref(null);
      this._href = null;
    } catch (refused) {
      // The link cannot be left without an href either. It keeps the one that it has.
      if (isFirst) logger.error(refused);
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
   *
   * Without instructions the link has no href to give, and its href is taken away. A link that is a component gets
   * that as a property, which is code of the application and can throw for it. That must not fail the page that
   * binds the link, where the same link with a path would have been shown: the component keeps the href that it has,
   * and what it threw is logged, unless the link has said already what is wrong with its value. What a component
   * throws for an href that it is given is thrown on.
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
    // than the link has.
    if (!isRefresh || url !== this._href) {
      try {
        link._setHref(url);
        // Kept when the link has taken it: where the link throws for an href, it has the href that it had.
        this._href = url;
      } catch (refused) {
        if (url !== null) throw refused;
        // The link is not marked as having reported: what its lookup fails with later is still to be logged.
        if (!this._hasReported) router._logger.error(refused);
      }
    }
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

/**
 * Whether `target` has an instruction object whose `params` is written and has no value: the key is there, as it is
 * for a variable that was not set yet, or for a `params` of a link whose binding has no value yet. Such a `params`
 * can still bring the values that a route is missing. An instruction object without the key never will.
 *
 * The objects of a target are the target itself, the elements of an array, and what stands below each of them.
 */
function awaitsParams(target: unknown): boolean {
  if (isArray(target)) return target.some(awaitsParams);
  if (!isPartialViewportInstruction(target as IViewportInstruction)) return false;
  const { params, children } = target as IViewportInstruction;
  return params == null && Object.prototype.hasOwnProperty.call(target, 'params') || children?.some(awaitsParams) === true;
}
