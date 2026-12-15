---
"@aurelia/router": patch
---

Fix AUR3174 ("Failed to resolve ...") that a navigation from inside a routed page, such as a `load` link in its template, could throw when it was requested while another navigation was still running.

pr: #2605
