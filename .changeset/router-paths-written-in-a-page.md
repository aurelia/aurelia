---
"@aurelia/router": minor
---

Change how a path that starts with a name is resolved when it is written in a page: it is now resolved against the routes of the component that hosts the page. In the `members` page at `/users/members`, `<a load="admins">` opens the sibling route with the route path `admins`, as `../admins` does, and its `href` is `/users/admins`. A page is a routed component that has no child routes and no `<au-viewport>`.

- Previously, such a link failed with AUR3401, or with AUR3174 (no viewport available) if a `fallback` was configured
- The same applies to `load()` and `isActive()` on the page's `IContextRouter`
- If the name matches no route of the hosting component, the router shows the `fallback` that applies there, that component's own or an inherited one, or, if there is none, the navigation fails with AUR3401
- A URL with segments after the route of a page, such as `/users/members/extra`, now fails with AUR3401 even if a `fallback` is configured. Previously, it failed with AUR3174 and published `au:router:navigation-error`; it is now canceled without publishing that event

pr: #2597
