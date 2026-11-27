---
"@aurelia/router": patch
---

Fix `useEagerLoading` overflowing the call stack or throwing a `TypeError` for an unknown name below a route with child routes. The router now shows the `fallback` or rejects with AUR3401, as it does without eager loading.

- With `useEagerLoading`, an address such as `/project/7` that ends at a route with child routes now opens
