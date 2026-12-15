import type { IIndexable } from '@aurelia/kernel';
import { batch, getObserverLookup, SetterObserver, type Scope } from '@aurelia/runtime';
import type { IBinding } from '../binding/interfaces-bindings';

interface BindingOwner {
  readonly isActive: boolean;
  readonly scope?: Scope | null;
}

let scopes: WeakMap<Scope, Map<readonly IBinding[], BindingOwner>> | undefined;

export function trackScope(scope: Scope): void {
  getObserverLookup(scope).bindingContext = new SetterObserver(scope as Scope & IIndexable, 'bindingContext');
  (scopes ??= new WeakMap()).set(scope, new Map());
}

export function linkBindings(owner: BindingOwner, bindings: readonly IBinding[], add: boolean): void {
  if (scopes === void 0) return;
  // Follow the declaring scope. Projected content can belong to
  // the outer `with` even when the receiving component does not.
  for (let current = owner.scope; current != null && !current.isBoundary; current = current.parent) {
    const groups = scopes.get(current);
    if (groups !== void 0) {
      if (add) groups.set(bindings, owner);
      else groups.delete(bindings);
    }
  }
}

export function replaceBindingContext(scope: Scope, value: object): void {
  const groups = scopes!.get(scope)!;
  const previous = Array.from(groups.keys());

  // Clear refs on the outgoing object before changing the shared context.
  for (const bindings of previous) {
    for (const binding of bindings) {
      if (!binding._isScopeLocal) binding.unbind();
    }
  }
  const rebind = () => {
    scope.overrideContext = {};
    scope.bindingContext = value;
    for (const bindings of previous) {
      // Rebinding a parent can remove a branch or start detaching it
      // before we reach its bindings.
      const owner = groups.get(bindings);
      if (!owner?.isActive) continue;
      for (const binding of bindings) {
        if (!binding.isBound) binding.bind(owner.scope!);
      }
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
  const groups = scopes?.get(outer);
  if (groups !== void 0) {
    scopes!.set(scope, groups);
    // The slot keeps its own $host, but the caller owns the binding
    // context and notifies us when it changes.
    getObserverLookup(scope).bindingContext = getObserverLookup(outer).bindingContext;
    Object.defineProperty(scope, 'bindingContext', { get: () => outer.bindingContext });
  }
}
