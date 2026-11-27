---
"@aurelia/router": patch
---

Fix links and navigation to the parent route (`../`, `..`, `./..`) leaving the current page on screen. The page is now unloaded, so its `canUnload` and `unloading` hooks run and `canUnload` can cancel the navigation.

- The `href` of such a link is now the address of the parent route
- `../..` now goes two levels up instead of failing with AUR3352
