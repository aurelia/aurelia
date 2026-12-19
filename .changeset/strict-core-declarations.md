---
"@aurelia/kernel": patch
"@aurelia/runtime": patch
"@aurelia/runtime-html": patch
---

`getObserverLookup(obj)` no longer takes a type argument. A single object can have both setter and computed observers. Check for `undefined` and narrow the individual entry before calling a method specific to one kind of observer.

Fix TypeScript errors when checking Aurelia’s declarations with `skipLibCheck` disabled. TypeScript now checks log sink levels, controller kinds, computed observer options, and calls to `ConnectableSwitcher` and `ProxyObservable`.

TypeScript can now emit declarations for libraries that forward `sink` or return `locator.getComputedObserver.bind(locator)` without explicit type annotations. `ComputedPropertyInfo`, `ComputedPropertyDependency` and `ExtendedPropertyDescriptor` are available as types from `@aurelia/runtime`.
