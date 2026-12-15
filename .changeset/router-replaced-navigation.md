---
"@aurelia/router": patch
---

Fix `router.load()` returning a promise that never settles when its navigation is replaced before it runs: by a newer navigation while it waits for a running one, or by a navigation started from an `au:router:navigation-start` subscriber. The promise now resolves to `false`. An application whose first navigation is replaced this way no longer hangs on startup.

pr: #2605
