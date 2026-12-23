---
"@aurelia/template-compiler": patch
---

`compile()` now returns `IElementComponentDefinition` in TypeScript. With no template or with `needsCompile: false`, the compiler already returned the input unchanged, so instruction arrays can be absent. Check the result before treating it as `ICompiledElementComponentDefinition`, even when passing literal markup. Wrappers that simply forward the call can let TypeScript infer the return type.

Host instructions (`surrogates`) form one read-only row: use `result.surrogates?.[0]?.type`. Target instructions remain grouped by target: `result.instructions?.[0]?.[0]?.type`. The runtime format hasn't changed.
