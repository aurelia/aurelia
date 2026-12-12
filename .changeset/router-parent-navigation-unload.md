---
"@aurelia/router": patch
---

Fix links and navigation to the parent route (`../`, `..`, `./..`) skipping `canUnload`, and `../..` failing with AUR3352:

- `../`, `..` and `./..` left the current page on screen, or replaced it without calling its `canUnload` hook. The page is now unloaded and its hooks are called, so `canUnload` can cancel the navigation
- The `href` of such a link is now the URL of the parent route
- `../..` could fail with AUR3352 ("Unexpected state"). It now goes two levels up

pr: #2589
