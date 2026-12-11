---
"@aurelia/router": patch
---

Fix `useEagerLoading` overflowing the call stack or throwing a `TypeError` for an unknown name below a route with child routes. The router now shows the `fallback` or rejects with the unknown-route error (AUR3401), as it does without eager loading.

- With `useEagerLoading`, a URL that ends at a route with child routes, such as `/project/7`, now opens instead of failing with a `TypeError`
