---
"@aurelia/template-compiler": patch
---

Local elements now report AUR0712 when two bindables use the same HTML attribute, even if Aurelia derives the name from a property. For example, `<bindable name="unitPrice">` already uses `unit-price`. Give the other bindable a different `attribute` or remove the duplicate.
