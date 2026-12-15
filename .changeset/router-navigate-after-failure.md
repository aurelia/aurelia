---
"@aurelia/router": patch
---

Fix AUR3352 ("Unexpected state"), AUR3174 ("Failed to resolve ...") or two pages in one viewport when an application navigates after a failed navigation: from a subscriber of `au:router:navigation-error`, or after the failed `load()` rejects. The router now finishes handling the failure before the next navigation starts. With `restorePreviousRouteTreeOnError` (the default), that is after the restore of the previous page, which could undo such a navigation.

- `router.isNavigating` is now `true` in a subscriber of `au:router:navigation-error`, and of `au:router:navigation-cancel` after a failed navigation or an unknown route; it was `false`, so code that checks it there before it navigates has to drop the check
- A navigation that was waiting when another one failed now runs, unless a later one replaces it; previously it was dropped and its promise never settled
- With `restorePreviousRouteTreeOnError: false`, a navigation from inside a routed page after a failed navigation below that page no longer throws AUR3352, and the page it came from stays in place

pr: #2605
