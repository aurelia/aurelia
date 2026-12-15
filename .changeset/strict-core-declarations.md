---
"@aurelia/kernel": patch
"@aurelia/runtime": patch
"@aurelia/runtime-html": patch
---

With strict null checks, guard against `undefined` before using an entry from `getObserverLookup(obj)`. Reading a key doesn’t create an observer.

Fix TypeScript errors when checking Aurelia’s declarations with `skipLibCheck` disabled. TypeScript now checks log sink levels, controller kinds, computed observer options, and calls to `ConnectableSwitcher` and `ProxyObservable`.
