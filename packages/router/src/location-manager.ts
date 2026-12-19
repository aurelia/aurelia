import { DI, ILogger, resolve } from '@aurelia/kernel';
import { IHistory, ILocation, IWindow } from '@aurelia/runtime-html';
import { IRouterOptions } from './options';

import { IRouterEvents, LocationChangeEvent } from './router-events';
import { Events, debug, trace, warn } from './events';

export interface IPopStateEvent extends PopStateEvent { }
export interface IHashChangeEvent extends HashChangeEvent { }

export const IBaseHref = /*@__PURE__*/DI.createInterface<URL>('IBaseHref');
export const ILocationManager = /*@__PURE__*/DI.createInterface<ILocationManager>('ILocationManager', x => x.singleton(BrowserLocationManager));
export interface ILocationManager extends BrowserLocationManager { }

/**
 * Default browser location manager.
 *
 * Encapsulates all DOM interactions (`window`, `location` and `history` apis) and exposes them in an environment-agnostic manner.
 *
 * This is internal API for the moment. The shape of this API (as well as in which package it resides) is also likely temporary.
 */
export class BrowserLocationManager {
  /** @internal */ private _eventId: number = 0;

  /** @internal */ private readonly _logger: ILogger = resolve(ILogger).root.scopeTo('LocationManager');
  /** @internal */ private readonly _events: IRouterEvents = resolve(IRouterEvents);
  /** @internal */ private readonly _history: IHistory = resolve(IHistory);
  /** @internal */ private readonly _location: ILocation = resolve(ILocation);
  /** @internal */ private readonly _window: IWindow = resolve(IWindow);
  /** @internal */ private readonly _baseHref: URL = resolve(IBaseHref);
  /** @internal */ private readonly _useUrlFragmentHash: boolean = resolve(IRouterOptions).useUrlFragmentHash;
  /** @internal */ private readonly _event: 'hashchange' | 'popstate' = this._useUrlFragmentHash ? 'hashchange' : 'popstate';

  public constructor() {
    if (__DEV__) debug(this._logger, Events.lmBaseHref, this._baseHref.href);
  }

  public startListening(): void {
    if (__DEV__) trace(this._logger, Events.lmStartListening, this._event);

    this._window.addEventListener(this._event, this, false);
  }

  public stopListening(): void {
    if (__DEV__) trace(this._logger, Events.lmStopListening, this._event);

    this._window.removeEventListener(this._event, this, false);
  }

  public handleEvent(event: IPopStateEvent | IHashChangeEvent): void {
    this._events.publish(new LocationChangeEvent(
      ++this._eventId,
      this.getPath(),
      this._event,
      'state' in event ? event.state : null,
    ));
  }

  public pushState(state: {} | null, title: string, url: string): void {
    url = this.addBaseHref(url);
    if (__DEV__) {
      try {
        const stateString = JSON.stringify(state);
        trace(this._logger, Events.lmPushState, stateString, title, url);
      } catch (_err) {
        warn(this._logger, Events.lmPushStateNonSerializable, title, url);
      }
    }

    this._history.pushState(state, title, url);
  }

  public replaceState(state: {} | null, title: string, url: string): void {
    url = this.addBaseHref(url);
    if (__DEV__) {
      try {
        const stateString = JSON.stringify(state);
        trace(this._logger, Events.lmReplaceState, stateString, title, url);
      } catch (err) {
        warn(this._logger, Events.lmReplaceStateNonSerializable, title, url);
      }
    }

    this._history.replaceState(state, title, url);
  }

  public getPath(): string {
    const { pathname, search, hash } = this._location;
    return this.removeBaseHref(`${pathname}${normalizeQuery(search)}${hash}`);
  }

  /**
   * The application path of the current address, for the router's own reading of the address bar at startup.
   *
   * It is the `getPath` reading, which has removed the deployment base already. The router reads it without passing
   * it through the public `load`, which would remove the base a second time. A location manager without this method
   * (`ServerLocationManager`, or a custom one that does not extend this class) keeps reading `getPath()` as `load`
   * would.
   *
   * @internal
   */
  public _getRoutePath(): string {
    return this.getPath();
  }

  /**
   * The state of the history entry that the browser is on.
   *
   * @internal
   */
  public _getState(): unknown {
    return this._history.state;
  }

  public addBaseHref(path: string): string {
    let fullPath: string;

    let base = this._baseHref.href;
    if (base.endsWith('/')) {
      base = base.slice(0, -1);
    }

    if (base.length === 0) {
      fullPath = path;
    } else {
      if (path.startsWith('/')) {
        path = path.slice(1);
      }
      fullPath = `${base}/${path}`;
    }
    return fullPath;
  }

  public removeBaseHref(path: string): string {
    path = removeBasePath(path, this._baseHref.pathname);

    if (this._useUrlFragmentHash && path.startsWith('#')) {
      path = path.slice(1);
    }

    return normalizePath(path, this._useUrlFragmentHash);
  }
}

/**
 * Strip trailing `/index.html` and trailing `/` from the path, if present.
 *
 * The path ends at the first `?` or `#`, whichever comes first: in `/items/#notes?expanded` the `?` is part of the
 * fragment. `queryFirst` keeps the earlier order (`?` before `#`) for the hash-mode strings of `removeBaseHref`,
 * in which a `#` starts the route rather than a fragment (`/#/items?page=1#notes`). Ending the path at that `#`
 * strips the slash in front of it; `load` then removes the leading `#`, and the route's own fragment is read as the
 * route. In hash mode the router still reads the address bar the way `load` reads a string.
 *
 * @internal
 */
export function normalizePath(path: string, queryFirst?: boolean): string {
  let start: string;
  let end: string;
  let index = queryFirst ? path.indexOf('?') : -1;
  if (index < 0) index = path.search(/[?#]/);

  if (index >= 0) {
    start = path.slice(0, index);
    end = path.slice(index);
  } else {
    start = path;
    end = '';
  }

  // Repeat until nothing is left to strip, so that normalizing twice equals normalizing once. Startup passed the
  // address through here twice and `router.load` once: `/items/index.html/` opened `items` from the address bar,
  // while `load` looked for a route `items/index.html`.
  while (start.endsWith('/') || start.endsWith('/index.html')) {
    start = start.slice(0, start.endsWith('/') ? -1 : -11 /* '/index.html'.length */);
  }

  return `${start}${end}`;
}

function normalizeQuery(query: string): string {
  return query.length > 0 && !query.startsWith('?') ? `?${query}` : query;
}

/**
 * Strip one deployment-base occurrence from a location-shaped string.
 *
 * This is a path-boundary check, not an arbitrary prefix check: `/app` matches
 * `/app`, `/app/...`, `/app?...`, and `/app#...`, but not `/apple`. A trailing
 * slash is ignored for non-root bases. Root remains special because consuming
 * `/` also consumes the spelling that denotes an application-root instruction;
 * callers that need that meaning must retain it before stripping.
 *
 * This operation has no input-provenance information, so it cannot distinguish
 * a base-qualified location from an already-rebased route whose first segment
 * happens to equal the base.
 */
function removeBasePath(path: string, basePath: string): string {
  if (basePath.length === 0) return path;
  if (basePath.length > 1 && basePath.endsWith('/')) {
    basePath = basePath.slice(0, -1);
  }

  const hasBasePath = basePath === '/'
    ? path.startsWith('/')
    : path === basePath
      || path.startsWith(`${basePath}/`)
      || path.startsWith(`${basePath}?`)
      || path.startsWith(`${basePath}#`);

  return hasBasePath ? path.slice(basePath.length) : path;
}

/**
 * Server-side LocationManager for SSR environments.
 *
 * Use this instead of BrowserLocationManager when rendering on the server
 * where browser APIs (window, history, location) are not available.
 * All navigation methods are no-ops; only path retrieval is functional.
 *
 * @example
 * ```ts
 * // In the SSR render function
 * import { Registration } from '@aurelia/kernel';
 * import { ILocationManager, ServerLocationManager } from '@aurelia/router';
 *
 * const locationManager = new ServerLocationManager(req.url, '/');
 * container.register(Registration.instance(ILocationManager, locationManager));
 * ```
 */
export class ServerLocationManager {
  public constructor(
    /** The request URL path (e.g., '/products/123') */
    private readonly _path: string,
    /** The application base href, defaults to '/' */
    private readonly _baseHref: string = '/',
  ) {}

  public startListening(): void { /* no-op */ }
  public stopListening(): void { /* no-op */ }
  public handleEvent(): void { /* no-op */ }
  public pushState(_state: {} | null, _title: string, _url: string): void { /* no-op */ }
  public replaceState(_state: {} | null, _title: string, _url: string): void { /* no-op */ }

  public getPath(): string {
    return normalizePath(this._path);
  }

  public addBaseHref(path: string): string {
    let base = this._baseHref;
    if (base.endsWith('/')) {
      base = base.slice(0, -1);
    }
    if (base.length === 0) {
      return path;
    }
    if (path.startsWith('/')) {
      path = path.slice(1);
    }
    return `${base}/${path}`;
  }

  public removeBaseHref(path: string): string {
    return normalizePath(removeBasePath(path, this._baseHref));
  }
}
