---
"@aurelia/runtime-html": patch
---

Fix `style.bind` silently ignoring numeric values in objects such as `{ opacity: 0.5, zIndex: 5 }`. Numbers now work like their string equivalents. Aurelia does not add units.
