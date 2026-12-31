---
"@aurelia/validation-html": patch
---

Discard stale async validation results when a newer validation runs for the same object/property, and track `validating` with a counter so overlapping validations keep it `true` until all complete (#2505).
