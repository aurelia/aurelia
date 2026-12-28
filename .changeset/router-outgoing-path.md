---
"@aurelia/router": patch
---

Fix `current.computeAbsolutePath()` returning the next record’s path in `canUnload` and `unloading`. Navigating from `/records/1/edit` to `/records/2/edit` could save record 1’s draft under record 2’s key.

If the editor stays on screen without rerunning its hooks, its route node picks up the new parent path only after navigation succeeds.
