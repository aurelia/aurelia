---
"@aurelia/expression-parser": patch
---

Fix incorrect results when a unary operator precedes a built-in global in a template. For example, `if.bind="!isNaN(age)"` could show “Valid” even when `age` was `'abc'`.

To access a view-model property with the same name as a global, qualify it explicitly, e.g. `typeof $this.JSON`.
