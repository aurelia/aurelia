---
"@aurelia/plugin-conventions": minor
---

If you call `preprocess` from `@aurelia/plugin-conventions` directly, pass a file host as the third argument. For Node, import `nodeFileUnitHost` from `@aurelia/plugin-conventions/node` and call `preprocess(unit, options, nodeFileUnitHost)`. If you supplied separate callbacks, pass `{ fileExists, readFile }` instead. Aurelia’s Vite plugin and webpack loader already pass the host.

pr: #2452
