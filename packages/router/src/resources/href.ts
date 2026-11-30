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
import { isPromise, noop, resolve } from '@aurelia/kernel';
import { bmToView } from '../util';
import { ViewportInstructionTree } from '../instructions';
import { ILocationManager } from '../location-manager';
import { IContextRouter } from '../context-router';
import { RouteTargetError } from '../router';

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
  /** @internal */private readonly _ctxRouter: IContextRouter = resolve(IContextRouter);
  /** @internal */private readonly _locationMgr: ILocationManager = resolve(ILocationManager);

  public value: unknown;

  /** @internal */private _isInitialized: boolean = false;
  /** @internal */private _isEnabled: boolean;
  /** @internal */private _instructions: ViewportInstructionTree | null = null;
  /** @internal */private _pending: Promise<void> | undefined = void 0;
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

  public binding(): void | Promise<void> {
    if (!this._isInitialized) {
      this._isInitialized = true;
      this._isEnabled = this._isEnabled && refs.get(this._el, CustomAttribute.getDefinition(LoadCustomAttribute).key) === null;
    }
    // A route that has to be waited for keeps the page that has the link waiting, as it does for a `load` link: the
    // page is shown with the href of its link.
    const pending = this._update(this.value);
    this._el.addEventListener('click', this);
    return pending;
  }

  public unbinding(): void {
    this._pending = void 0;
    this._el.removeEventListener('click', this);
  }

  public valueChanged(newValue: unknown): void {
    // Unlike the binding of the link, a value that changes later has nothing that waits for its route. Whatever the
    // lookup fails with is logged here, as the error that it is, so that no rejection is left unhandled.
    this._update(newValue)?.catch((err: unknown) => this._ctxRouter._logger.error(err));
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
    // A route that is still being looked up for the previous value is not waited for any longer.
    this._pending = void 0;
    if (newValue == null) {
      this._updateInstructions(null);
    } else if (treatAsExternal) {
      this._instructions = null;
      this._el.setAttribute('href', newValue as string);
    } else {
      let instructions: ViewportInstructionTree | Promise<ViewportInstructionTree> | null = null;
      try {
        // A string is a path. Anything else names a route, as it does for a `load` link, and is looked up in the
        // same way: that can wait for routes that are still being resolved, and load a route to find a component.
        instructions = this._ctxRouter.createViewportInstructions(newValue, null, null, false, true);
      } catch (err) {
        this._reportTargetError(err);
      }
      if (isPromise(instructions)) {
        // There is no truthful href before the route is known. The promise also owns the href that follows: a
        // changed or unbound link retires it.
        this._updateInstructions(null);
        const pending = this._pending = instructions.then(
          resolved => {
            if (this._pending === pending) {
              this._pending = void 0;
              this._updateInstructions(resolved);
            }
          },
          (err: unknown) => {
            if (this._pending === pending) {
              this._pending = void 0;
              this._reportTargetError(err);
            }
          },
        );
        return pending;
      }
      this._updateInstructions(instructions);
    }
  }

  /**
   * Logs what is wrong with the target of this link, as the error that it is. The link is left without an href: a
   * target that names no route is a mistake of the page, and no reason to fail the page. Whatever else fails while
   * the route is looked up, such as a module that does not load, is thrown on, as it is for a `load` link: to the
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
    if (instructions === null) {
      this._el.removeAttribute('href');
    } else {
      // A link to a query or to a fragment alone has the address of the page that is shown now, with that query or
      // fragment: that is where a click on it leads.
      this._el.setAttribute('href', this._locationMgr.addBaseHref(this._ctxRouter._withPage(instructions).toUrl(false, this._ctxRouter._options._urlParser, true)));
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
      || this._instructions === null
    ) {
      return;
    }

    e.preventDefault();
    // Nobody waits for the navigation of a click, so its promise has nobody to tell where it fails: the router has
    // logged that.
    void Promise.resolve(this._ctxRouter.load(this._instructions)).catch(noop);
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
