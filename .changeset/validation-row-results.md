---
"@aurelia/validation-html": patch
---

`ValidationController.validate()` now keeps separate results for objects that share a rule. Previously, a valid first row could hide a later row’s error and make `validate()` return `valid: true`. The controller now matches results to inputs in one pass over the bindings.

With `changeOrBlur` or `changeOrFocusout`, validating one row no longer enables validation on change for another, even in a shared editor. Error summaries now follow the order of the fields in the form. Closes #2501 and #2523.
