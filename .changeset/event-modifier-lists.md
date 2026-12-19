---
"@aurelia/template-compiler": patch
"@aurelia/runtime-html": patch
---

- Fix a compiler bug that could leave bindings such as `click.trigger:stop:prevent="save()"` inactive or mistake part of the modifier list for a binding command.
- Report unknown binding commands as AUR0713 instead of the dependency injection error AUR0009.
- Stop logging unsupported-modifier warnings in development for successful key matches (e.g. Enter) and mouse modifier checks (e.g. Ctrl+click).
