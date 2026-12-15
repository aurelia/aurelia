---
"@aurelia/runtime": patch
"@aurelia/runtime-html": patch
---

When you switch records with `with.bind`, inputs inside a nested `if` now display the new record’s values and write changes back to it.

A `with.bind` section inside a cached `if` now reuses its view when shown again. Previously, Aurelia recreated child components without disposing the old ones, which could leak subscriptions. Closes #2515.
