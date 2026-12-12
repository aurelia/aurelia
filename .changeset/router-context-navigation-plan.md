---
"@aurelia/router": patch
---

Fix AUR3352 ("Unexpected state"), repeated hook calls and missing query parameters when navigating from inside a routed page:

- After a navigation with `transitionPlan: 'replace'`, navigating from inside the page failed with AUR3352
- After a navigation with `transitionPlan: 'invoke-lifecycles'`, parent and sibling viewports ran their hooks again
- Route parameters that the route path does not use, such as `sort` for `item/:id`, went missing from the URL instead of appearing as query parameters

This affected `load` and `href` links, `router.load` with a `context`, and `IContextRouter.load`. In each case, the router reused the previous navigation's `transitionPlan` instead of the one passed to the call or configured for the route.

pr: #2589
