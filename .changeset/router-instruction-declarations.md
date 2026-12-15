---
"@aurelia/router": patch
---

TypeScript now distinguishes navigation instructions by their `type`. If you call `_clone()` through `ITypedNavigationInstruction`, remove that dependency: the method is internal and no longer declared on the interface.
