---
"@aurelia/vite-plugin": patch
---

Editing the app’s root template (for example, `my-app.html`) or its `<import>` declarations now reloads the page during Vite development. This resets page state. Ordinary edits to the root component class still preserve typed input.

Repeated edits to a child template no longer recreate the same component multiple times per save.
