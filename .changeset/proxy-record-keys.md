---
"@aurelia/runtime": patch
---

Computed getters now track JSON fields named `__raw__`, `constructor`, or `__proto__`. Replacing an object in one of these fields no longer leaves an input bound to the old object.

In computed getters, `array.indexOf(record)` and `map.get(record)` now work even when `record` has its own `__raw__` field.
