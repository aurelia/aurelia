---
"@aurelia/router": patch
---

Fix links and navigation to the parent route (`../`, `..`, `./..`) leaving the current page on screen, or replacing it without asking its `canUnload` hook. The page is now unloaded through its hooks, so `canUnload` can cancel the navigation.

- The `href` of such a link is now the URL of the parent route
- `../..` now goes two levels up; it could fail with AUR3352 ("Unexpected state")
