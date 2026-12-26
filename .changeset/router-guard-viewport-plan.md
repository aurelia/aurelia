---
"@aurelia/router": patch
---

Fixed a bug where a guard refusal or redirect inside nested layouts could leave a new page under the old URL and block further navigation until reload.

A page in a sibling viewport could also stay open or close without running its lifecycle hooks. The router now calls its `canUnload` guard, which can prevent the exit.
