---
"@aurelia/plugin-conventions": patch
---

With `moduleResolution: "bundler"`, TypeScript can now resolve the types of the preprocessors’ `code` and `map` fields without reporting a missing declaration for `modify-code`.
