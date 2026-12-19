---
"@aurelia/vite-plugin": patch
---

TypeScript now accepts `import au from '@aurelia/vite-plugin'` followed by `au()` in an ES module with `moduleResolution: "NodeNext"`. Call the default import directly, not as `au.default()`. CommonJS callers still use `require('@aurelia/vite-plugin').default()`.
