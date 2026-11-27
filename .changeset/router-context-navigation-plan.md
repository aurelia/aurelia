---
"@aurelia/router": patch
---

Fix navigation from inside a routed page reusing the `transitionPlan` of the previous navigation instead of the plan passed to it or configured for the route. This affects `load` and `href` links, `router.load` with a `context`, and `IContextRouter.load`.

- Such a navigation no longer fails with AUR3352 after a navigation with `transitionPlan: 'replace'`
- Parent and sibling viewports no longer run their hooks again
- Parameters that the route path does not use, as in `item(id=2,sort=name)`, now appear in the address as query parameters
