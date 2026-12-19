---
"@aurelia/router": patch
---

Fix `load` links ignoring `target`, and `load` and `href` links ignoring `download`. A `load` link with `target="_blank"` navigated in place instead of opening a new tab or window, and a link with a `download` attribute navigated instead of saving the file. The browser now handles these clicks.

pr: #2594
