---
"@aurelia/router": patch
---

A redirect from `canLoad` now waits for a navigation started by an `au:router:navigation-cancel` subscriber. Previously the subscriber's navigation could fail with AUR3352 because the redirect started too soon.
