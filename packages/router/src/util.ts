import { type Constructable, isArray } from '@aurelia/kernel';
import { Params } from './instructions';
import type { RouteNode } from './route-tree';
import { BindingMode, CustomElement } from '@aurelia/runtime-html';

export type UnwrapPromise<T> = T extends Promise<infer R> ? R : T;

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

/**
 * How a message quotes a value that an application wrote, such as an instruction object: on one line, the way source
 * would write it. JSON drops what tells most about such a value: a class, a function, a key without a value.
 *
 * - a string is in single quotes, with a backslash, a single quote and a line break escaped;
 * - a number, a boolean, `null`, `undefined`, a symbol and a bigint are what `String` makes of them;
 * - a class is its name, or `(class)` without one, and any other function is `(function)`;
 * - a promise is `(promise)`, an array `[a, b]`, and a plain object `{ key: value }`;
 * - any other object is `(an instance of Name)`, by the name of its constructor.
 *
 * A function that is no class gets no name: an arrow function in an object has the name of its key, which would
 * read as `{ route: route }`.
 *
 * Four levels of objects and arrays are written, the value itself being the first, and what is below them is
 * `{...}` or `[...]`. A text of more than 300 characters is cut. Nothing is thrown: where a key cannot be read, its
 * value is `(unreadable)`.
 *
 * @internal
 */
export function describeValue(value: unknown): string {
  let text: string;
  try {
    text = describe(value, 1);
  } catch {
    text = '(unreadable)';
  }
  return text.length > 300 ? `${text.slice(0, 296)} ...` : text;
}

function describe(value: unknown, level: number): string {
  switch (typeof value) {
    case 'string': return asSource(value);
    case 'function': return isClass(value) ? value.name || '(class)' : '(function)';
    case 'object': break;
    // A symbol has no implicit text, and a bigint is written without the mark of its literal.
    default: return String(value);
  }
  if (value === null) return 'null';
  if (value instanceof Promise) return '(promise)';
  if (isArray(value)) {
    return level > 4 ? '[...]' : `[${Array.from(value, item => describe(item, level + 1)).join(', ')}]`;
  }
  if (!isPlainObject(value)) {
    const name = (value.constructor as { name?: unknown } | undefined)?.name;
    return `(an instance of ${typeof name === 'string' && name.length > 0 ? name : '(class)'})`;
  }
  if (level > 4) return '{...}';
  const entries = Object.keys(value).map(key => {
    let text: string;
    try {
      text = describe(value[key], level + 1);
    } catch {
      text = '(unreadable)';
    }
    return `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : asSource(key)}: ${text}`;
  });
  return entries.length === 0 ? '{}' : `{ ${entries.join(', ')} }`;
}

/**
 * A text as source writes it, in single quotes: a backslash, a single quote and a line break are escaped.
 *
 * A message writes a path or a route id like this where it gives a spelling for code, so that the string is that
 * text again when it is typed as it is printed. Without the escapes it is another text for a route path with a
 * constraint: `'orders/:no{{^\d+$}}'` in source is the constraint `^d+$`.
 *
 * @internal
 */
export function asSource(text: string): string {
  return `'${text.replace(/[\\'\n\r]/g, char => char === '\n' ? '\\n' : char === '\r' ? '\\r' : `\\${char}`)}'`;
}

/**
 * Whether a function is a class: its own source says so, or it is the type of a custom element, which a build for
 * older browsers writes as a plain function.
 */
function isClass(value: object): boolean {
  return CustomElement.isType(value as Constructable) || /^class\b/.test(Function.prototype.toString.call(value));
}

/**
 * Whether `value` is an object as a literal creates it: its prototype is that of every object, or it has none.
 *
 * @internal
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

/**
 * The items as a sentence lists them: 'a'; 'a' and 'b'; 'a', 'b', and 'c'. Each item is in single quotes unless
 * `quoted` is `false`.
 *
 * @internal
 */
export function andList(items: readonly string[], quoted: boolean = true): string {
  return joinList(items, 'and', quoted);
}

/**
 * `andList` with "or", for what a sentence denies: no key 'a' or 'b'.
 *
 * @internal
 */
export function orList(items: readonly string[], quoted: boolean = true): string {
  return joinList(items, 'or', quoted);
}

function joinList(items: readonly string[], word: string, quoted: boolean): string {
  const texts = quoted ? items.map(item => `'${item}'`) : items;
  const last = texts.length - 1;
  return last < 2 ? texts.join(` ${word} `) : `${texts.slice(0, last).join(', ')}, ${word} ${texts[last]}`;
}

/**
 * The names of the parameters of a route path that need a value: `:name` without the `?` of an optional parameter,
 * and `*name`. A name ends before a constraint (`{{...}}`), so it is `id` for `:id{{^\d+$}}`.
 *
 * A route path takes values where it has such a parameter. `list/:page?` takes none.
 *
 * @internal
 */
export function requiredParameters(routePath: string): string[] {
  const names: string[] = [];
  for (const segment of routePath.split('/')) {
    if (segment.startsWith('*')) {
      names.push(segment.slice(1));
    } else if (segment.startsWith(':') && !segment.endsWith('?')) {
      names.push(/^:([^?\s{}]+)/.exec(segment)?.[1] ?? segment.slice(1));
    }
  }
  return names;
}

/**
 * The names of the optional parameters of a route path: `:name?`. As for `requiredParameters`, a name ends before
 * a constraint, so it is `page` for `:page{{^\d+$}}?`.
 *
 * @internal
 */
export function optionalParameterNames(routePath: string): string[] {
  const names: string[] = [];
  for (const segment of routePath.split('/')) {
    if (segment.startsWith(':') && segment.endsWith('?')) {
      names.push(/^:([^?\s{}]+)/.exec(segment)?.[1] ?? segment.slice(1, -1));
    }
  }
  return names;
}

/**
 * How a message writes the values for parameters where it does not know them: an object with a key for each of the
 * `names`, and dots where the developer puts a value, such as `{ id: ... }`. Without a name it is `{}`.
 *
 * @internal
 */
export function placeholderValues(names: readonly string[]): string {
  return names.length === 0
    ? '{}'
    : `{ ${names.map(name => `${/^[A-Za-z_$][\w$]*$/.test(name) ? name : asSource(name)}: ...`).join(', ')} }`;
}

/**
 * How a message writes a route path as a path where its parameters have no value: without the segments of its
 * optional parameters, which leave no segment behind then (`list` for `list/:page?`).
 *
 * @internal
 */
export function withoutOptionalParameters(routePath: string): string {
  return routePath.split('/').filter(segment => !(segment.startsWith(':') && segment.endsWith('?'))).join('/');
}

/**
 * How a message writes a plain path for a template and for code, after the sentence that says what to do with it.
 * It has no parentheses and no period of its own: the sentence around it gives both.
 *
 * The template has the path as it is, and code has it as source writes it (`asSource`).
 *
 * @internal
 */
export function pathSpellings(path: string): string {
  return `load="${path}" in a template, ${asSource(path)} in code`;
}

/**
 * `pathSpellings` for a path that takes the values of its parameters from `params`: `values` is those values as a
 * message writes them, known (`describeValue`) or to be filled in (`placeholderValues`).
 *
 * @internal
 */
export function pathWithParamsSpellings(path: string, values: string): string {
  return `load="path: ${path}; params.bind: ${values}" in a template, { path: ${asSource(path)}, params: ${values} } in code`;
}

/**
 * How a message writes a route id in `route` for a template and for code, with `values` in `params` where the route
 * takes values (see `pathWithParamsSpellings`), after the sentence that says what to do with it.
 *
 * @internal
 */
export function routeSpellings(id: string, values: string | null = null): string {
  return values === null
    ? `load="route: ${id}" in a template, { route: ${asSource(id)} } in code`
    : `load="route: ${id}; params.bind: ${values}" in a template, { route: ${asSource(id)}, params: ${values} } in code`;
}

/**
 * How a message writes an instruction object, or an array of instructions, for a template and for code, after the
 * sentence that says what to do with it. `object` is what code writes, and a template binds that to the attribute
 * itself.
 *
 * That is the form for what the options of the attribute have no place for: the viewport of an instruction, and
 * several instructions.
 *
 * @internal
 */
export function objectSpellings(object: string): string {
  return `load.bind="${object}" in a template, ${object} in code`;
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
