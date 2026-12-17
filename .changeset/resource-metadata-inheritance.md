---
"@aurelia/runtime-html": patch
---

Importing a sibling class could redirect a binding from the host element to the component. `@bindable`, `@children` and `@slotted` declarations no longer leak into base or sibling classes. Subclasses can still inherit and override individual properties.

If you relied on a sibling’s bindable, declare it on the receiving class or a shared base. Closes #2493.
