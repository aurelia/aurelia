---
"@aurelia/runtime-html": patch
---

The `space` and `tab` keyboard modifier mappings now match the browser `event.key` values (`' '` and `'Tab'`), so `keydown.trigger:space` and `keydown.trigger:tab` fire as expected.
