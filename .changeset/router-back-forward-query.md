---
"@aurelia/router": patch
---

Fix the router ignoring Back and Forward navigation between history entries that differ only in their query or fragment, such as `/items?page=1` and `/items?page=2`. `ICurrentRoute` is now updated and the navigation events fire.

pr: #2591
