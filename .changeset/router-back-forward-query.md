---
"@aurelia/router": patch
---

Fix the router ignoring Back and Forward between history entries that differ only in query or fragment, such as `/items?page=1` and `/items?page=2`. `ICurrentRoute` and the navigation events now update.
