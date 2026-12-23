---
"@aurelia/plugin-conventions": patch
---

With `moduleResolution: "bundler"`, TypeScript can now resolve the types of the preprocessors’ `code` and `map` fields without reporting a missing declaration for `modify-code`.

If your plugin wraps a preprocessor, TypeScript can now name its result in your declarations. You can also import `IPreprocessResult` as a type from `@aurelia/plugin-conventions`. `preprocess` can still return `undefined`.
