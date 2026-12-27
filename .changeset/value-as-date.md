---
"@aurelia/runtime-html": patch
---

Fix `<input type="date" value-as-date.bind="dueDate">` failing at startup with AUR0219. The binding now works in both directions: the view model supplies a `Date` and receives a `Date` on selection or `null` when the input is cleared.

If you added `nodeObserverLocator.useConfig('INPUT', 'valueAsDate', ...)` as a workaround, remove that call to avoid a duplicate registration (AUR0653).
