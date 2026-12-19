---
"@aurelia/runtime-html": patch
---

Fixed a hydration bug where a text or input binding following a nested `if` could attach to a node inside it instead. For example, editing the Delivery field could also overwrite the value bound to Billing. Closes #2527.
