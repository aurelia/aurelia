---
"@aurelia/runtime-html": patch
---

When a cached `with` view reopens on a different record, `portal` callbacks now use the new record as `this` by default. The portal no longer writes that default into `callbackContext` or back to a two-way binding. If you need a specific object there, bind it explicitly.
