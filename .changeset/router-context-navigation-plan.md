---
"@aurelia/router": patch
---

Fix navigation from inside a routed page reusing the `transitionPlan` of the previous navigation instead of the plan passed to it or configured for the route. This affects `load` and `href` links, `router.load` with a `context`, and `IContextRouter.load`.

- Such a navigation no longer fails with AUR3352 ("Unexpected state") after a navigation with `transitionPlan: 'replace'`
- After a navigation with `transitionPlan: 'invoke-lifecycles'`, parent and sibling viewports no longer run their hooks again
- Route parameters that the route path does not use, such as `sort` for `item/:id`, now appear in the URL as query parameters instead of going missing
