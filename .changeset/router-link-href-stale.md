---
"@aurelia/router": patch
---

Fix the `href` of a link not being updated when a navigation keeps the link's page on screen: after a navigation from `/items/1` to `/items/2`, `load="./details"` in that page still rendered `/items/1/details`. The `href` is now updated after every navigation that completes, and it no longer has `.` or `..` segments: in the page at `/users/members`, `load="./"` renders `/users/members`, not `/users/members/.`.

pr: #2595
