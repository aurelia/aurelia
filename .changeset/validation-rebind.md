---
"@aurelia/validation-html": patch
---

Fix `& validate` checking the previous record when a field is rebound under `with.bind="selected"`. `validate()` could report success even when a required field on the new record was empty.

When you return to a wizard step or tab, leaving a field triggers validation again. Old error messages no longer linger or accumulate on each visit.
