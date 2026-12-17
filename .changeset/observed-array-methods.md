---
"@aurelia/runtime": patch
---

Fixed incorrect results from array methods in observed getters:

- `includes`, `indexOf` and `lastIndexOf` now respect `fromIndex`. Ignoring it could cause a form to edit the wrong record.
- `reduce` and `reduceRight` no longer treat an omitted initial value as an explicit `undefined`. As with native arrays, reducing an empty array without an initial value now throws a `TypeError`. Supply an initial value such as `0` for a sum.
- `flat` now respects the requested depth, and `find` calls its predicate with the supplied `thisArg`.
