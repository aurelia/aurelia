import {
  type ICustomAttributeViewModel,
  type ICustomAttributeController,
  INode,
  IWindow,
  CustomAttribute,
  type CustomAttributeStaticAuDefinition,
  refs
} from '@aurelia/runtime-html';

import { LoadCustomAttribute } from '../configuration';
import { noop, resolve } from '@aurelia/kernel';
import { bmToView } from '../util';
import { NavigationInstruction } from '../instructions';
import { IRouterEvents } from '../router-events';
import { ILocationManager } from '../location-manager';
import { IContextRouter } from '../context-router';
import { LinkState } from './link-state';

/*
 * Note: Intentionally, there is no bindable `context` here.
 * Otherwise this CA needs to be turned into a multi-binding CA.
 * Which means that the following simplest case won't work any longer:
 *
 * ```html
 * <a href="https://bla.bla.com/bla" data-external>bla</a>
 * ```
 * Because the template compiler will think that `https` is a bindable property in this CA,
 * and will fail as it won't find a bindable property `https` here in this CA.
 * Therefore, till the template compiler can handle that correctly, introduction of a bindable context is intentionally omitted.
 */

export class HrefCustomAttribute implements ICustomAttributeViewModel {
  public static readonly $au: CustomAttributeStaticAuDefinition = {
    type: 'custom-attribute',
    name: 'href',
    noMultiBindings: true,
    bindables: {
      value: { mode: bmToView }
    }
  };

  /** @internal */private readonly _el: INode<HTMLElement> = resolve<INode<HTMLElement>>(INode as unknown as INode<HTMLElement>);
  /**
   * The router of the routing context at which the link starts: the context of the component that has the link.
   *
   * @internal
   */
  public readonly _ctxRouter: IContextRouter = resolve(IContextRouter);
  /**
   * The instructions for where the link leads, the href that is written from them, and what the link has said.
   *
   * @internal
   */
  private readonly _state: LinkState = new LinkState(this, resolve(ILocationManager), resolve(IRouterEvents));

  public value: unknown;

  /** @internal */private _isInitialized: boolean = false;
  /** @internal */private _isEnabled: boolean;
  /** @internal */private _treatAsExternal: boolean = false;

  public readonly $controller!: ICustomAttributeController<this>;

  public constructor() {
    if (
      this._ctxRouter._options.useHref &&
      // Ensure the element is an anchor
      this._el.nodeName === 'A' &&
      // that the browser is not asked to download
      !this._el.hasAttribute('download')
    ) {
      const windowName = resolve(IWindow).name;
      // Ensure the anchor targets the current window.
      switch (this._el.getAttribute('target')) {
        case null:
        case windowName:
        case '_self':
          this._isEnabled = true;
          break;
        default:
          this._isEnabled = false;
          break;
      }
    } else {
      this._isEnabled = false;
    }
  }

  /**
   * Returns a promise where the target of the value has to be waited for: routes of the routing context are still
   * being resolved, or a route is loaded to find a component. It resolves when the lookup has ended, with the href
   * written or the link left without one (what is wrong with the target is logged: `LinkState._report`). Where the
   * value has not changed in the meantime, it rejects with what else fails, such as a module that does not load
   * (`LinkState._update`).
   */
  public binding(): void | Promise<void> {
    if (!this._isInitialized) {
      this._isInitialized = true;
      this._isEnabled = this._isEnabled && refs.get(this._el, CustomAttribute.getDefinition(LoadCustomAttribute).key) === null;
    }
    this._state._bind();
    // A route that has to be waited for holds back the page that has the link, as it does for a `load` link: the
    // page is shown with the href of its link.
    const pending = this._update(this.value);
    this._el.addEventListener('click', this);
    return pending;
  }

  public unbinding(): void {
    this._el.removeEventListener('click', this);
    this._state._unbind();
  }

  public valueChanged(newValue: unknown): void {
    // Unlike the binding of the link, a value that changes later has nothing that waits for its route, or that takes
    // what its lookup fails with: the link logs that, and lets nothing out.
    this._state._change(() => this._update(newValue));
  }

  /**
   * Writes the href for `newValue`. Where the route that the value names has to be waited for, the href is written
   * when the route is known, and the promise for that is returned.
   *
   * @internal
   */
  private _update(newValue: unknown): void | Promise<void> {
    // A fragment-only value on an element that is not a link (`<use href="#icon">`, a gradient reference) names something
    // in the same document. Resolved as a route it points at a page, and in hash mode it even reads as a route, so it is
    // written back as authored. Links are HTML `<a>`, SVG `<a>` (lower case), `<area>` and custom elements (a hyphen).
    const treatAsExternal = typeof newValue === 'string' && newValue.charCodeAt(0) === 35 /* # */ && !/^(?:A|a|AREA)$|-/.test(this._el.nodeName)
      || this._resolveIsExternal(newValue);
    this._treatAsExternal = treatAsExternal;
    // A value that is not left to the browser is looked up: a string as a path, anything else as it is, as a value
    // bound to `load` (`load.bind`) is. That can wait for routes that are still being resolved, and load a route to
    // find a component. Without a value there is nothing to look up, and the link has no href.
    if (newValue == null || !treatAsExternal) return this._state._update(newValue != null);
    // What is left to the browser is written as it stands, and the router has nothing more to do with the link:
    // the fragment above, a value that leads out of the application, and any value when the link is marked external
    // or `useHref` is `false`.
    this._state._release();
    this._el.setAttribute('href', newValue as string);
  }

  /**
   * What this link says to navigate to, as the router takes it: its value.
   *
   * @internal
   */
  public _getTarget(): NavigationInstruction {
    return this.value as NavigationInstruction;
  }

  /**
   * Gives the link `url` for its href, or takes its href away.
   *
   * @internal
   */
  public _setHref(url: string | null): void {
    if (url === null) {
      this._el.removeAttribute('href');
    } else {
      this._el.setAttribute('href', url);
    }
  }

  public handleEvent(e: MouseEvent) {
    this._onClick(e);
  }

  /** @internal */
  private _onClick(e: MouseEvent): void {
    // Ensure this is an ordinary left-button click
    if (e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || e.button !== 0
      // on an internally managed link
      || this._treatAsExternal
      || !this._isEnabled
      || this._state._instructions === null
    ) {
      return;
    }

    e.preventDefault();
    // Nobody waits for the navigation of a click, so its promise has nobody to tell where it fails: the router has
    // logged that.
    void Promise.resolve(this._ctxRouter.load(this._state._instructions)).catch(noop);
  }

  /** @internal */
  private _resolveIsExternal(value: unknown): boolean {
    // With `useHref: false` the router leaves every `href` to the browser, just as it does for a link marked external:
    // the value is written as authored, and the click isn't handled.
    if (!this._ctxRouter._options.useHref || this._el.hasAttribute('external') || this._el.hasAttribute('data-external')) {
      return true;
    }

    if (typeof value !== 'string') {
      return false;
    }

    const trimmed = value.trim();
    if (trimmed === '') {
      return false;
    }

    if (trimmed.startsWith('//')) {
      return true;
    }

    if (/^[a-z][a-z0-9+\-.]*:\/\//i.test(trimmed)) {
      return true;
    }

    try {
      // Treat URLs that can be parsed without a base as external (absolute URLs or schemes).
      // Relative URLs will throw and are therefore handled internally.
      new URL(trimmed);
      return true;
    } catch {
      return false;
    }
  }
}
