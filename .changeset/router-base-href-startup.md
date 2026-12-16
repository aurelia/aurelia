---
"@aurelia/router": patch
---

Fix opening or reloading a page in history mode under a `<base href>` such as `/app/` when the first route segment equals the base name: `/app/app/items` now opens the route `app/items` instead of `items`.

pr: #2590
