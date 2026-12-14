---
"@aurelia/router": patch
---

Fix the `state` option of `router.load` missing from the history entry.

- A `state` value that the browser cannot clone, such as a function, now rejects the navigation with `DataCloneError`; pass only data that the browser can clone
- After a failed navigation, `history.state` holds the state of the page that stays on screen

pr: #2591
