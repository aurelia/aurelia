---
"@aurelia/router": patch
---

Fix `useEagerLoading` throwing a `TypeError` or overflowing the call stack for a route that has child routes:

- A URL that ends at such a route, for example `/project/7`, failed with a `TypeError`. It now opens
- A path with an unknown name below such a route, for example `workspace/nowhere`, overflowed the call stack or threw a `TypeError`. The router now shows the `fallback` or rejects with the unknown-route error (AUR3401), as it does without eager loading

pr: #2593
