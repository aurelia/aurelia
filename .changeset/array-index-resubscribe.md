---
"@aurelia/runtime": patch
---

Fixed a bug where an input bound to `orders[0].code` still showed order B after order A returned to the first position. Typing in the field changed order A.
