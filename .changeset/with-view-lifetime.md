---
"@aurelia/runtime-html": patch
---

Reopening a cached `if` could recreate child components inside `with` and leave the old ones subscribed to events. `with` now reuses its view and binds the current value, even if it changed while hidden. Closes #2515.
