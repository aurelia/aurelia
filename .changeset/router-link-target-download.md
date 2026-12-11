---
"@aurelia/router": patch
---

Fix `load` links with a `target` such as `_blank` navigating in place instead of opening that window, and `load` and `href` links with a `download` attribute navigating instead of saving the file. The browser handles these clicks now.
