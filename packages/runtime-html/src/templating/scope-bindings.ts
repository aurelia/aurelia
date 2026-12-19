import type { IIndexable } from '@aurelia/kernel';
import { batch, getObserverLookup, SetterObserver, type Scope } from '@aurelia/runtime';

interface ScopeSubscriber {
  /** @internal */ _scopeChanging(): void;
  /** @internal */ _scopeChanged(): void;
}

let scopes: WeakMap<Scope, Set<ScopeSubscriber>> | undefined;

export function trackScope(scope: Scope): void {
  getObserverLookup(scope).bindingContext = new SetterObserver(scope as Scope & IIndexable, 'bindingContext');
  (scopes ??= new WeakMap()).set(scope, new Set());
}

/** @internal */
export function trackScopeChanges(scope: Scope, subscriber: ScopeSubscriber, subscribe: boolean): void {
  if (scopes === void 0) return;
  // Follow the declaring scope. Projected content can belong to
  // the outer `with` even when the receiving component does not.
  for (let current: Scope | null = scope; current != null && !current.isBoundary; current = current.parent) {
    const subscribers = scopes.get(current);
    if (subscribers !== void 0) {
      if (subscribe) subscribers.add(subscriber);
      else subscribers.delete(subscriber);
    }
  }
}

export function replaceBindingContext(scope: Scope, value: object): void {
  const subscribers = scopes!.get(scope)!;
  // Give existing subscribers a chance to release refs on the outgoing
  // object. A branch created during the change binds to the new value once.
  const previous = Array.from(subscribers);
  for (const subscriber of previous) {
    if (subscribers.has(subscriber)) subscriber._scopeChanging();
  }
  const rebind = () => {
    scope.overrideContext = {};
    scope.bindingContext = value;
    for (const subscriber of previous) {
      if (subscribers.has(subscriber)) subscriber._scopeChanged();
    }
  };
  // Child bindings can still observe this scope. Notify them only after
  // `<let>` has restored the aliases they read through `$parent`.
  if (getObserverLookup<SetterObserver>(scope).bindingContext.subs.count > 0) {
    batch(rebind);
  } else {
    rebind();
  }
}

export function linkProjection(scope: Scope, outer: Scope): void {
  const subscribers = scopes?.get(outer);
  if (subscribers !== void 0) {
    scopes!.set(scope, subscribers);
    // The slot keeps its own $host, but the caller owns the binding
    // context and notifies us when it changes.
    getObserverLookup(scope).bindingContext = getObserverLookup(outer).bindingContext;
    Object.defineProperty(scope, 'bindingContext', { get: () => outer.bindingContext });
  }
}
