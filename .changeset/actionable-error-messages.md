---
"@aurelia/expression-parser": patch
"@aurelia/fetch-client": patch
"@aurelia/kernel": patch
"@aurelia/router": patch
"@aurelia/runtime": patch
"@aurelia/runtime-html": patch
"@aurelia/template-compiler": patch
"@aurelia/validation": patch
"@aurelia/validation-html": patch
---

Correct error messages that showed the wrong token, swapped values or unresolved placeholders. For example, `items[0` now reports a missing `]` (AUR0167), and a local `<bindable>` without a name asks for `name`, not `property` (AUR0711).

Router errors now identify the components involved and distinguish relative paths from paths starting at the application root. Validation errors identify unsupported expression types. The error codes are unchanged.
