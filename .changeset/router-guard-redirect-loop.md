---
"@aurelia/router": patch
---

Fix an endless loop when a `canLoad` guard redirects to an unknown route or to a page that fails to load. `load()` now rejects and the current page stays.

pr: #2591
