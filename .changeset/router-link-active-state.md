---
"@aurelia/router": patch
---

Fix `load` links not being marked active in three cases:

- `load="/"`, and `load="./"` in a layout, were never active
- A link to a path with a parameter value, such as `load="items/7"`, was never active
- With several route paths on one route, a link to one of them was not active while the page was open under another: with `path: ['', 'home']`, `load="home"` was not active at `/`

pr: #2595
