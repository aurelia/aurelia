import { IIndexable, isArray, isFunction, isMap, isObject, isSet, isSymbol } from '@aurelia/kernel';
import { Collection, IConnectable } from './interfaces';
import { getProto, hasOwnProp, rtObjectFreeze, rtSafeString } from './utilities';
import { connecting, currentConnectable, _currentConnectable } from './connectable-switcher';
import { astTrackableMethodMarker } from './ast.eval';

const R$get = Reflect.get;
const toStringTag = Object.prototype.toString;
const proxyMap = new WeakMap<object, object>();
// The reverse lookup lets us unwrap without reading user fields
// and doubles as the check for an already wrapped object.
const rawMap = new WeakMap<object, object>();

type TrackableFunctionOptions = {
  deps?: string[] | ((instance: unknown) => unknown);
};

type TrackableFunction = ((...args: unknown[]) => unknown) & {
  [astTrackableMethodMarker]?: TrackableFunctionOptions;
};
/** @internal */
export const nowrapClassKey = '__au_nw__';
/** @internal */
export const nowrapPropKey = '__au_nw';

function getPrototypeConstructor(obj: object): IIndexable<() => unknown> | undefined {
  return (getProto(obj) as object | null)?.constructor as IIndexable<() => unknown> | undefined;
}

function canWrap(obj: object): boolean {
  switch (toStringTag.call(obj)) {
    case '[object Object]':
      // Null-prototype records have no constructor; ordinary instances retain inherited @nowrap metadata.
      return getPrototypeConstructor(obj)?.[nowrapClassKey] !== true;
    case '[object Array]':
    case '[object Map]':
    case '[object Set]':
    // it's unlikely that methods on the following 2 objects need to be observed for changes
    // so while they are valid/ we don't wrap them either
    // case '[object Math]':
    // case '[object Reflect]':
      return true;
    default:
      return false;
  }
}

// Keep proxy[rawKey] for compatibility, but never hide an own __raw__ field.
/** @internal */
export const rawKey = '__raw__';

/** @internal */
export function wrap<T>(v: T): T {
  return isObject(v) && canWrap(v) ? getProxy(v) : v;
}
/** @internal */
export function getProxy<T extends object>(obj: T): T {
  return proxyMap.get(obj) as T | undefined ?? (rawMap.has(obj) ? obj : createProxy(obj));
}

/** @internal */
export function getRaw<T extends object>(obj: T): T {
  return unwrap(obj);
}
/** @internal */
export function unwrap<T>(v: T): T {
  return (rawMap.get(v as object) ?? v) as T;
}

const builtInSymbols = new Set(Object.getOwnPropertyNames(Symbol).map(k => Symbol[k as keyof typeof Symbol]).filter(s => isSymbol(s) && s !== Symbol.iterator));

function doNotCollect(object: object, key: PropertyKey): boolean {
  if (key === '$observers'
    || isSymbol(key) && builtInSymbols.has(key)
    || getPrototypeConstructor(object)?.[`${nowrapPropKey}_${rtSafeString(key)}__`] === true
  ) {
    return true;
  }

  // ensure Proxy spec compliance, value of non-configurable and non-writable property MUST be returned as is
  // https://262.ecma-international.org/8.0/#sec-proxy-object-internal-methods-and-internal-slots-get-p-receiver
  const descriptor = Reflect.getOwnPropertyDescriptor(object, key);

  return descriptor === void 0
    ? key === 'constructor' || key === '__proto__'
    : descriptor.configurable === false && descriptor.writable === false;
}

function createProxy<T extends object>(obj: T): T {
  const handler: ProxyHandler<object> = isArray(obj)
    ? arrayHandler
    : isMap(obj) || isSet(obj)
      ? collectionHandler
      : objectHandler;

  const proxiedObj = new Proxy(obj, handler);
  proxyMap.set(obj, proxiedObj);
  rawMap.set(proxiedObj, obj);

  return proxiedObj as T;
}

function observeTrackableMethodDependencies(connectable: IConnectable, instance: unknown, options: TrackableFunctionOptions): void {
  if (instance == null || typeof instance !== 'object') {
    return;
  }
  const deps = options.deps;
  if (deps == null) {
    return;
  }
  const dependencies = isFunction(deps) ? [deps] : deps;
  for (const dependency of dependencies) {
    if (typeof dependency === 'string') {
      connectable.observeExpression(instance, dependency);
    } else {
      dependency(wrap(instance));
    }
  }
}

const objectHandler: ProxyHandler<object> = {
  get(target: IIndexable, key: PropertyKey, receiver: object): unknown {
    if (key === rawKey && !hasOwnProp.call(target, key)) {
      return target;
    }

    const connectable = _currentConnectable;

    if (!connecting || connectable == null || doNotCollect(target, key)) {
      return R$get(target, key, receiver);
    }

    // todo: static
    connectable.observe(target, key);

    const value = R$get(target, key, receiver);
    if (!isFunction(value)) {
      return wrap(value);
    }

    const options = (value as TrackableFunction)[astTrackableMethodMarker];
    if (options == null) {
      return wrap(value);
    }

    return function trackableMethod(this: unknown, ...args: unknown[]): unknown {
      const current = _currentConnectable;
      if (!connecting || current == null) {
        return (value as (...args: unknown[]) => unknown).apply(this, args);
      }

      const thisArg = this ?? receiver;
      const rawThisArg = isObject(thisArg)
        ? getRaw(thisArg)
        : thisArg;

      observeTrackableMethodDependencies(current, rawThisArg, options);

      const useProxy = options.deps == null;
      const invokedThis = useProxy && isObject(rawThisArg)
        ? wrap(rawThisArg)
        : rawThisArg;
      const invokedArgs = useProxy
        ? args.map(arg => wrap(arg))
        : args.map(arg => unwrap(arg));
      return (value as (...callArgs: unknown[]) => unknown).apply(invokedThis, invokedArgs);
    };
  },
  deleteProperty(target, p) {
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.warn(`[DEV:aurelia] deletion of a property will not always be working with Aurelia observation system, as it depends on getter/setter installation.`);
    }
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    return delete (target as IIndexable)[p];
  },
};

const arrayHandler: ProxyHandler<unknown[]> = {
  get(target: unknown[], key: PropertyKey, receiver: unknown): unknown {
    if (key === rawKey && !hasOwnProp.call(target, key)) {
      return target;
    }

    if (!connecting || doNotCollect(target, key) || _currentConnectable == null) {
      return R$get(target, key, receiver);
    }

    switch (key) {
      case 'length':
        _currentConnectable.observe(target, 'length');
        return target.length;
      case 'map':
        return wrappedArrayMap;
      case 'includes':
        return wrappedArrayIncludes;
      case 'indexOf':
        return wrappedArrayIndexOf;
      case 'lastIndexOf':
        return wrappedArrayLastIndexOf;
      case 'every':
        return wrappedArrayEvery;
      case 'filter':
        return wrappedArrayFilter;
      case 'find':
        return wrappedArrayFind;
      case 'findIndex':
        return wrappedArrayFindIndex;
      case 'flat':
        return wrappedArrayFlat;
      case 'flatMap':
        return wrappedArrayFlatMap;
      case 'join':
        return wrappedArrayJoin;
      case 'push':
        return wrappedArrayPush;
      case 'pop':
        return wrappedArrayPop;
      case 'reduce':
        return wrappedReduce;
      case 'reduceRight':
        return wrappedReduceRight;
      case 'reverse':
        return wrappedArrayReverse;
      case 'shift':
        return wrappedArrayShift;
      case 'unshift':
        return wrappedArrayUnshift;
      case 'slice':
        return wrappedArraySlice;
      case 'splice':
        return wrappedArraySplice;
      case 'some':
        return wrappedArraySome;
      case 'sort':
        return wrappedArraySort;
      case 'keys':
        return wrappedKeys;
      case 'values':
      case Symbol.iterator:
        return wrappedValues;
      case 'entries':
        return wrappedEntries;
    }

    _currentConnectable.observe(target, key);

    return wrap(R$get(target, key, receiver));
  },
  // for (let i in array) ...
  ownKeys(target: unknown[]): (string | symbol)[] {
    currentConnectable()?.observe(target, 'length');
    return Reflect.ownKeys(target);
  },
};

function wrappedArrayMap(this: unknown[], cb: (v: unknown, i: number, arr: unknown[]) => unknown, thisArg?: unknown): unknown {
  const raw = getRaw(this);
  const res = raw.map((v, i) =>
    // do we wrap `thisArg`?
    unwrap(cb.call(thisArg, wrap(v), i, this))
  );
  observeCollection(_currentConnectable, raw);
  return wrap(res);
}

function wrappedArrayEvery(this: unknown[], cb: (v: unknown, i: number, arr: unknown[]) => unknown, thisArg?: unknown): boolean {
  const raw = getRaw(this);
  const res = raw.every((v, i) => cb.call(thisArg, wrap(v), i, this));
  observeCollection(_currentConnectable, raw);
  return res;
}

function wrappedArrayFilter(this: unknown[], cb: (v: unknown, i: number, arr: unknown[]) => boolean, thisArg?: unknown): unknown[] {
  const raw = getRaw(this);
  const res = raw.filter((v, i) =>
    // do we wrap `thisArg`?
    unwrap(cb.call(thisArg, wrap(v), i, this))
  );
  observeCollection(_currentConnectable, raw);
  return wrap(res);
}

function wrappedArrayIncludes(this: unknown[], v: unknown, ...args: [fromIndex?: number]): boolean {
  const raw = getRaw(this);
  const res = raw.includes(unwrap(v), ...args);
  observeCollection(_currentConnectable, raw);
  return res;
}

function wrappedArrayIndexOf(this: unknown[], v: unknown, ...args: [fromIndex?: number]): number {
  const raw = getRaw(this);
  const res = raw.indexOf(unwrap(v), ...args);
  observeCollection(_currentConnectable, raw);
  return res;
}
function wrappedArrayLastIndexOf(this: unknown[], v: unknown, ...args: [fromIndex?: number]): number {
  const raw = getRaw(this);
  // An omitted offset starts at the end; explicit undefined starts at zero.
  const res = raw.lastIndexOf(unwrap(v), ...args);
  observeCollection(_currentConnectable, raw);
  return res;
}
function wrappedArrayFindIndex(this: unknown[], cb: (v: unknown, i: number, arr: unknown[]) => boolean, thisArg?: unknown): number {
  const raw = getRaw(this);
  const res = raw.findIndex((v, i) => unwrap(cb.call(thisArg, wrap(v), i, this)));
  observeCollection(_currentConnectable, raw);
  return res;
}

function wrappedArrayFind(this: unknown[], cb: (v: unknown, i: number, arr: unknown[]) => boolean, thisArg: unknown = void 0): unknown {
  const raw = getRaw(this);
  const res = raw.find((v, i) => Reflect.apply(cb, thisArg, [wrap(v), i, this]));
  observeCollection(_currentConnectable, raw);
  return wrap(res);
}

function wrappedArrayFlat(this: unknown[], ...args: [depth?: number]): unknown[] {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  return wrap(raw.flat(...args));
}
function wrappedArrayFlatMap(this: unknown[], cb: (v: unknown, i: number, arr: unknown[]) => unknown, thisArg?: unknown): unknown[] {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  return getProxy(raw.flatMap((v, i) =>
    wrap(cb.call(thisArg, wrap(v), i, this)))
  );
}
function wrappedArrayJoin(this: unknown[], separator?: string): string {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  return raw.join(separator);
}

function wrappedArrayPop(this: unknown[]): unknown {
  return wrap(getRaw(this).pop());
}
function wrappedArrayPush(this: unknown[], ...args: unknown[]): number {
  return getRaw(this).push(...args);
}
function wrappedArrayShift(this: unknown[]): unknown {
  return wrap(getRaw(this).shift());
}
function wrappedArrayUnshift(this: unknown[], ...args: unknown[]): unknown {
  return getRaw(this).unshift(...args);
}
function wrappedArraySplice(this: unknown[], ...args: [number, number, ...unknown[]]): unknown {
  return wrap(getRaw(this).splice(...args));
}
function wrappedArrayReverse(this: unknown[], ..._args: unknown[]): unknown[] {
  return wrap(getRaw(this).reverse());
}

function wrappedArraySome(this: unknown[], cb: (v: unknown, i: number, arr: unknown[]) => boolean, thisArg?: unknown): boolean {
  const raw = getRaw(this);
  const res = raw.some((v, i) => unwrap(cb.call(thisArg, wrap(v), i, this)));
  observeCollection(_currentConnectable, raw);
  return res;
}

function wrappedArraySort(this: unknown[], cb?: (a: unknown, b: unknown) => number): unknown[] {
  const raw = getRaw(this);
  const res = raw.sort(cb);
  observeCollection(_currentConnectable, raw);
  return wrap(res);
}

function wrappedArraySlice(this: unknown[], start?: number, end?: number): unknown[] {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  return getProxy(raw.slice(start, end));
}

type ArrayReducer = (acc: unknown, value: unknown, index: number, array: unknown[]) => unknown;

function wrapReducer(array: unknown[], cb: ArrayReducer, implicitSeed: boolean): ArrayReducer {
  // Let the native method reject invalid callbacks even if it visits no entries.
  if (!isFunction(cb)) {
    return cb;
  }
  return (acc, value, index) => {
    // Only the implicit initial accumulator comes from the array. Observe its properties
    // without wrapping an explicit initial value or changing the identity of callback results.
    if (implicitSeed) {
      acc = wrap(acc);
      implicitSeed = false;
    }
    return cb(acc, wrap(value), index, array);
  };
}

function wrappedReduce(this: unknown[], cb: ArrayReducer, ...args: [initialValue?: unknown]): unknown {
  const raw = getRaw(this);
  // Subscribe before reducing so a getter that catches the empty-array error updates when an item is added.
  observeCollection(_currentConnectable, raw);
  return wrap(raw.reduce(wrapReducer(this, cb, args.length === 0), ...args));
}

function wrappedReduceRight(this: unknown[], cb: ArrayReducer, ...args: [initialValue?: unknown]): unknown {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  return wrap(raw.reduceRight(wrapReducer(this, cb, args.length === 0), ...args));
}

// the below logic takes inspiration from Vue, Mobx
// much thanks to them for working out this
const collectionHandler: ProxyHandler<$MapOrSet> = {
  get(target: $MapOrSet, key: PropertyKey, receiver?): unknown {
    if (key === rawKey && !hasOwnProp.call(target, key)) {
      return target;
    }

    const connectable = currentConnectable();

    if (!connecting || doNotCollect(target, key) || connectable == null) {
      return R$get(target, key, receiver);
    }

    switch (key) {
      case 'size':
        connectable.observe(target, 'size');
        return target.size;
      case 'clear':
        return wrappedClear;
      case 'delete':
        return wrappedDelete;
      case 'forEach':
        return wrappedForEach;
      case 'add':
        if (isSet(target)) {
          return wrappedAdd;
        }
        break;
      case 'get':
        if (isMap(target)) {
          return wrappedGet;
        }
        break;
      case 'set':
        if (isMap(target)) {
          return wrappedSet;
        }
        break;
      case 'has':
        return wrappedHas;
      case 'keys':
        return wrappedKeys;
      case 'values':
        return wrappedValues;
      case 'entries':
        return wrappedEntries;
      case Symbol.iterator:
        return isMap(target) ? wrappedEntries : wrappedValues;
    }

    return wrap(R$get(target, key, receiver));
  },
};

type $MapOrSet = Map<unknown, unknown> | Set<unknown>;
type CollectionMethod = (this: unknown, ...args: unknown[]) => unknown;

function wrappedForEach(this: $MapOrSet, cb: CollectionMethod, thisArg?: unknown): void {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  return raw.forEach((v: unknown, key: unknown) => {
    cb.call(/* should wrap or not?? */thisArg, wrap(v), wrap(key), this);
  });
}

function wrappedHas(this: $MapOrSet, v: unknown): boolean {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  return raw.has(unwrap(v));
}

function wrappedGet(this: Map<unknown, unknown>, k: unknown): unknown {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  return wrap(raw.get(unwrap(k)));
}
function wrappedSet(this: Map<unknown, unknown>, k: unknown, v: unknown): Map<unknown, unknown> {
  return wrap(getRaw(this).set(unwrap(k), unwrap(v)));
}

function wrappedAdd(this: Set<unknown>, v: unknown): Set<unknown> {
  return wrap(getRaw(this).add(unwrap(v)));
}

function wrappedClear(this: $MapOrSet): void {
  return wrap(getRaw(this).clear());
}

function wrappedDelete(this: $MapOrSet, k: unknown): boolean {
  return wrap(getRaw(this).delete(unwrap(k)));
}

function wrappedKeys(this: $MapOrSet | unknown[]): IterableIterator<unknown> {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  const iterator = raw.keys();

  return {
    next(): IteratorResult<unknown, unknown> {
      const next = iterator.next();
      const value = next.value;
      const done = next.done;

      return done
        ? { value: void 0, done }
        : { value: wrap(value), done };
    },
    [Symbol.iterator]() {
      return this;
    },
  };
}

function wrappedValues(this: $MapOrSet | unknown[]): IterableIterator<unknown> {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  const iterator = raw.values();

  return {
    next(): IteratorResult<unknown, unknown> {
      const next = iterator.next();
      const value = next.value;
      const done = next.done;

      return done
        ? { value: void 0, done }
        : { value: wrap(value), done };
    },
    [Symbol.iterator]() {
      return this;
    },
  };
}

function wrappedEntries(this: $MapOrSet | unknown[]): IterableIterator<unknown> {
  const raw = getRaw(this);
  observeCollection(_currentConnectable, raw);
  const iterator = raw.entries();

  // return a wrapped iterator which returns observed versions of the
  // values emitted from the real iterator
  return {
    next(): IteratorResult<unknown, unknown> {
      const next = iterator.next();
      const value = next.value!;
      const done = next.done;

      return done
        ? { value: void 0, done }
        : { value: [wrap(value[0]), wrap(value[1])], done };
    },
    [Symbol.iterator]() {
      return this;
    },
  };
}

const observeCollection = (connectable: IConnectable | null, collection: Collection) => connectable?.observeCollection(collection);
export const ProxyObservable: Readonly<{
  getProxy: <T extends object>(obj: T) => T;
  getRaw: <T extends object>(obj: T) => T;
  wrap: <T>(value: T) => T;
  unwrap: <T>(value: T) => T;
  rawKey: '__raw__';
}> = /*@__PURE__*/ rtObjectFreeze({
  getProxy,
  getRaw,
  wrap,
  unwrap,
  rawKey,
});
