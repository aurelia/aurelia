---
"@aurelia/i18n": patch
---

With `t` and `t.bind`, interpolated values such as `R&D` now appear as `R&D` instead of `R&amp;D` in plain text, attributes and component bindables. `[html]`, `[prepend]` and `[append]` still use the configured i18next escaping.

If a component or library treats a translated value as HTML, for example in a tooltip, set `interpolation: { escapeValue: true }` in `t-params.bind` to escape the interpolated values.
