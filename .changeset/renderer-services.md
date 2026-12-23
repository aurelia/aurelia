---
"@aurelia/i18n": patch
"@aurelia/runtime-html": patch
"@aurelia/state": patch
---

TypeScript no longer requires replacement renderers to provide the built-in renderers' private services. Match the renderer's numeric `target` and `render` signature instead.

`TranslationBindBindingRenderer.target` is now typed as the read-only instruction ID `101` instead of `number`.
