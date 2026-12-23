---
"@aurelia/runtime": patch
---

Looking up an observer for a getter decorated with `@computed()` no longer disables the property’s setter. Previously, assignments and two-way edits could throw AUR0221.
