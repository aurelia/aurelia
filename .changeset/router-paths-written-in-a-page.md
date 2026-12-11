---
"@aurelia/router": minor
---

Resolve a path that starts with a name from the component that hosts the page, where the path is written in a page: a routed component that has no child routes and no `<au-viewport>`. In the page `members` at `/users/members`, `<a load="admins">` opens the route with the route path `admins` next to it, as `../admins` does, and its `href` is `/users/admins`. Before, such a link failed with AUR3401, or with AUR3174 where a `fallback` is configured. The same holds for `load()` and `isActive()` on the `IContextRouter` of the page. A name that matches no route of the component that hosts the page shows the `fallback` that applies there, its own or an inherited one, or fails with AUR3401 where there is none.

Also: a URL with segments after the route of such a page, such as `/users/members/extra`, fails with AUR3401 even where a `fallback` is configured. Before, it failed with AUR3174 and published `au:router:navigation-error`; it is now canceled without that event.
