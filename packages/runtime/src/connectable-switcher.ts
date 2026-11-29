import { ErrorNames, createMappedError } from './errors';
import type { IConnectable } from './interfaces';
import { rtObjectFreeze } from './utilities';

/**
 * Current subscription collector
 * @internal
 */
export let _currentConnectable: IConnectable | null = null; // eslint-disable-line

const connectables: IConnectable[] = [];
/** @internal */
export let connecting = false; // eslint-disable-line

/**
 * Objects created by proxy observation during the current connectable evaluation
 * (e.g. arrays returned by a wrapped `.map()`/`.filter()`, or plain objects returned from a `.map()` callback).
 * Nothing outside of the evaluation can be holding onto them yet, so observing them would only let
 * the evaluation subscribe to its own temporaries, and dirty itself when it mutates them.
 *
 * Allocated lazily, and scoped to a single enter/exit pair so nested connectables don't share it.
 * @internal
 */
export let _freshObjects: WeakSet<object> | null = null; // eslint-disable-line
const freshObjectsStack: (WeakSet<object> | null)[] = [];

/** @internal */
export function markFreshObject(obj: object): void {
  if (_currentConnectable !== null) {
    (_freshObjects ??= new WeakSet()).add(obj);
  }
}

/** @internal */
export function isFreshObject(obj: object): boolean {
  return _freshObjects !== null && _freshObjects.has(obj);
}

// todo: layer based collection pause/resume?
/** @internal */
export function pauseConnecting() {
  connecting = false;
}

/** @internal */
export function resumeConnecting() {
  connecting = true;
}

/** @internal */
export function currentConnectable(): IConnectable | null {
  return _currentConnectable;
}

/** @internal */
export function enterConnectable(connectable: IConnectable): void {
  if (connectable == null) {
    throw createMappedError(ErrorNames.switch_on_null_connectable);
  }
  if (_currentConnectable == null) {
    _currentConnectable = connectable;
    connectables[0] = _currentConnectable;
    connecting = true;
    freshObjectsStack.push(_freshObjects);
    _freshObjects = null;
    return;
  }
  if (_currentConnectable === connectable) {
    throw createMappedError(ErrorNames.switch_active_connectable);
  }
  freshObjectsStack.push(_freshObjects);
  _freshObjects = null;
  connectables.push(connectable);
  _currentConnectable = connectable;
  connecting = true;
}

/** @internal */
export function exitConnectable(connectable: IConnectable): void {
  if (connectable == null) {
    throw createMappedError(ErrorNames.switch_off_null_connectable);
  }
  if (_currentConnectable !== connectable) {
    throw createMappedError(ErrorNames.switch_off_inactive_connectable);
  }

  connectables.pop();
  _freshObjects = freshObjectsStack.pop() ?? null;
  _currentConnectable = connectables.length > 0 ? connectables[connectables.length - 1] : null;
  connecting = _currentConnectable != null;
}

export const ConnectableSwitcher = /*@__PURE__*/ rtObjectFreeze({
  get current() {
    return _currentConnectable;
  },
  get connecting() {
    return connecting;
  },
  enter: enterConnectable,
  exit: exitConnectable,
  pause: pauseConnecting,
  resume: resumeConnecting,
});
