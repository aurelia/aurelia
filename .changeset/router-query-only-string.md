---
"@aurelia/router": patch
---

Fix a string that is only a query navigating away from the current page: `load="?page=2"` in a layout opened the layout's own route with that query, and `router.load('?page=2')` opened the start page. Such a string now stays on the current page and changes only the query, and no `canUnload`, `unloading`, `canLoad` or `loading` hook runs unless a `transitionPlan` that runs them is passed. In history mode, the same goes for a string that is only a fragment.

pr: #2595
