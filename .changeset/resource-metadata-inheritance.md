---
"@aurelia/runtime-html": patch
---

Importing one subclass could make another accept a binding meant for its host element. Bindables, `@children` and `@slotted` no longer leak into base or sibling classes. Redeclaring a child or slot observer on the same field replaces the inherited observer instead of running both.

Declare shared bindables on the base class. Subclasses don't inherit bindables added only to a shallow copy of its custom element definition. Closes #2493.
