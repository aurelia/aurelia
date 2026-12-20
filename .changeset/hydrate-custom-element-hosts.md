---
"@aurelia/runtime-html": patch
---

After hydration, editing Delivery inside `<section as-element="delivery-form">` could also overwrite Billing in the parent view. The two inputs now bind independently. Parent bindings in a Web Component's light DOM are no longer skipped just because its tag name contains a dash.
