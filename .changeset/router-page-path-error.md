---
"@aurelia/router": patch
---

Report AUR3401 where a routed component that has no child routes and no `<au-viewport>` cannot resolve a path and a `fallback` is configured. Such a navigation failed with AUR3174 and published `au:router:navigation-error`. It is now canceled without that event, like every navigation that fails with AUR3401. This holds for a path that starts with a name in the template or the code of that component, such as `<a load="admins">`, and for a URL with segments after its route, such as `/users/members/extra`. Where a component above it has a route `admins`, the message of a development build names the path to that route, `../admins`.
