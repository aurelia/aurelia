---
"@aurelia/router": patch
---

Fix an endless loop when a navigation fails and the previous page also fails to load. The router now tries to restore the previous page at most twice, skipping the second attempt if another navigation is waiting. It does not retry the failed destination.

The original `router.load()` still rejects without waiting for recovery. The router reports a failed restore through its logger and navigation events without causing a separate unhandled rejection. If neither attempt succeeds, the viewport can be empty at the previous URL. Your app can navigate there again once the page is available.
