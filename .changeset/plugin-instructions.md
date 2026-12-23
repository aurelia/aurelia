---
"@aurelia/template-compiler": patch
---

`isInstruction` now recognizes plugin instructions with a numeric `type` and returns `false` for `null` and `undefined`. A match doesn't validate the other fields or tell you whether a renderer is registered.
