---
"@aurelia/router": patch
---

Improve the AUR3401 unknown-route error in development builds: when a page names a route that belongs to a parent, the message now suggests the path that reaches it, such as `../settings`.

- The error that the router throws now prints a name such as `cost$$` as written instead of as `cost$`

pr: #2589
