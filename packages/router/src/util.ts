import { isArray, resolve } from '@aurelia/kernel';
import { Params } from './instructions';
import type { RouteNode } from './route-tree';
import { BindingMode, IWindow } from '@aurelia/runtime-html';

export type UnwrapPromise<T> = T extends Promise<infer R> ? R : T;

/**
 * Whether the markup of a `load` element leaves its click to the router.
 *
 * `load` renders a real link, and `download` or a `target` that opens elsewhere asks the browser to save that link
 * or to open it in another window or tab. The router must not take such a click, or the link navigates in the
 * current page instead. A link opens in the window of the application without a target, with an empty target, with
 * `_self` or the name of that window, and with `_top` or `_parent` unless the application runs in a frame.
 *
 * The markup is read once, while the attribute is constructed, as `href` does for its target: the window comes from
 * the container (and only for the rare link that names a target), and a target that a binding sets later is not
 * seen. Reading the target at the click would change links that work today, because a target bound to a nullish
 * value is rendered as the text "undefined" or "null", which the browser takes for the name of another window.
 *
 * @internal
 */
export function opensInPlace(el: Element): boolean {
  // `load` also works on buttons and other elements, where `download` and `target` mean nothing to the browser.
  if (el.nodeName !== 'A') return true;
  if (el.hasAttribute('download')) return false;
  const target = el.getAttribute('target');
  if (!target || target === '_self') return true;
  const wnd = resolve(IWindow);
  return target === wnd.name || target === '_top' && wnd.top === wnd || target === '_parent' && wnd.parent === wnd;
}

/** @internal */
export class Batch {
  public _done: boolean = false;
  public readonly _head: Batch;
  private _next: Batch | null = null;

  private constructor(
    private _stack: number,
    private _cb: ((b: Batch) => void) | null,
    head: Batch | null,
  ) {
    this._head = head ?? this;
  }

  public static _start(cb: (b: Batch) => void): Batch {
    return new Batch(0, cb, null);
  }

  public _push(): void {
    let cur = this as Batch;
    do {
      ++cur._stack;
      cur = cur._next!;
    } while (cur !== null);
  }

  public _pop(): void {
    let cur = this as Batch;
    do {
      if (--cur._stack === 0) {
        cur._invoke();
      }
      cur = cur._next!;
    } while (cur !== null);
  }

  private _invoke(): void {
    const cb = this._cb;
    if (cb !== null) {
      this._cb = null;
      cb(this);
      this._done = true;
    }
  }

  public _continueWith(cb: (b: Batch) => void): Batch {
    if (this._next === null) {
      return this._next = new Batch(this._stack, cb, this._head);
    } else {
      return this._next._continueWith(cb);
    }
  }

  public _start(): Batch {
    this._head._push();
    this._head._pop();
    return this;
  }
}

export function mergeDistinct(prev: RouteNode[], next: RouteNode[]): RouteNode[] {
  prev = prev.slice();
  next = next.slice();
  const merged: RouteNode[] = [];
  while (prev.length > 0) {
    const p = prev.shift()!;
    const prevVpa = p.context.vpa;
    if (merged.every(m => m.context.vpa !== prevVpa)) {
      const i = next.findIndex(n => n.context.vpa === prevVpa);
      if (i >= 0) {
        merged.push(...next.splice(0, i + 1));
      } else {
        merged.push(p);
      }
    }
  }
  merged.push(...next);
  return merged;
}

export function tryStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

export function ensureArrayOfStrings(value: string | string[]): string[] {
  return typeof value === 'string' ? [value] : value;
}

export function ensureString(value: string | string[]): string {
  return typeof value === 'string' ? value : value[0];
}

export function mergeURLSearchParams(source: URLSearchParams, other: Params | Record<string, string | string[] | undefined> | null, clone: boolean) {
  const query = clone ? new URLSearchParams(source) : source;
  if (other == null) return query;
  for (const [key, value] of Object.entries(other)) {
    if (value == null) continue;
    if (isArray(value)) {
      for (const v of value) {
        query.append(key, v);
      }
      continue;
    }
    query.append(key, value);
  }
  return query;
}

export function mergeQueryParams(source: Record<string, string | string[]>, other: Record<string, string | string[] | undefined> | null): Record<string, string | string[]> {
  if (other == null) return source;
  for (const [key, value] of Object.entries(other)) {
    if (value == null) continue;
    if (source[key] == null) {
      source[key] = value;
    } else {
      const values: string | string[] = source[key];
      source[key] = [...(isArray(values) ? values : [values]), ...(isArray(value) ? value : [value])];
    }
  }
  return source;
}

/** @internal */ export const bmToView = BindingMode.toView;
/** @internal */ export const bmFromView = BindingMode.fromView;
