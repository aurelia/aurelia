---
"@aurelia/router": patch
---

Stop `generatePath`, `generateRelativePath` and `generateRootedPath` from modifying the array they are given. `generatePath` and `generateRelativePath` now accept readonly arrays.

pr: #2592
