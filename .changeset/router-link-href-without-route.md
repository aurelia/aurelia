---
"@aurelia/router": patch
---

Fix a link rendering a dead `href` when a bound parameter has no value yet (the `href` ended in `(id=undefined)`) or when its `route` matches no route id. Such a link now has no `href`, and a link with a parameter gets one once the value arrives.

pr: #2595
