---
"@aurelia/router": patch
---

TypeScript now distinguishes navigation instructions by their `type`. If you call `_clone()` through `ITypedNavigationInstruction`, remove that dependency: the method is internal and no longer declared on the interface.

Libraries that return `instruction.type` can now emit declarations without a deep import. Import `NavigationInstructionType` with `import type` from `@aurelia/router`. There's no JavaScript enum to import.
