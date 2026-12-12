---
"@aurelia/router": patch
---

Fix `load()` stripping only one trailing `/` or `/index.html`: `load('items/index.html/')` now opens `items`.

pr: #2590
