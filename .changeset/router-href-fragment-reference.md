---
"@aurelia/router": patch
---

Fix SVG references such as `<use href="#icon">` rendering nothing once the router is registered. A fragment-only `href` on an element that is not a link is now left as written.

pr: #2594
