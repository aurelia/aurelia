---
"@aurelia/route-recognizer": patch
---

With `useEagerLoading`, a navigation to a name that a route with child routes does not have loaded that route inside itself until the call stack overflowed, or failed with a `TypeError`. In the tested route shapes the `fallback` is now used or the navigation is rejected with AUR3401. Addresses such as `/project/7`, which end at a component with child routes and an empty viewport, failed with the same `TypeError` and now open. Not repaired: a path of the parent route itself can still win over a child route that also matches, and a lazily imported route with a second path can still be loaded inside itself once, until that path has been visited.
