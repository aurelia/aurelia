---
"@aurelia/router": patch
---

Fix an unknown URL failing with AUR3401 instead of showing the configured `fallback` when the start page has an empty path and loads via `import()`. The start page’s own child routes still take precedence over the fallback.
