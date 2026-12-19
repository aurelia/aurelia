---
"@aurelia/router": patch
---

Fix the URL being cut off after the first segment that matches no route when the `fallback` page is shown: `/nowhere/at/all` now stays intact instead of being cut to `/nowhere`.

pr: #2595
