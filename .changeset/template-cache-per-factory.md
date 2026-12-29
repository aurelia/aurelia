---
"@aurelia/template-compiler": patch
---

Move the `TemplateElementFactory` markup cache from a module-level object to a per-instance `Map` so compiled templates stay scoped to their platform's `document` (#2494).
