---
"@aurelia/runtime-html": patch
---

Removed the internal `Bindable._add` method, which was available by that name only in development. Declare inputs with `@bindable` or the `bindables` option when defining a custom element or attribute.
