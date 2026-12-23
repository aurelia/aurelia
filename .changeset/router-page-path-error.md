---
"@aurelia/router": patch
---

Change the error for a path that a page cannot resolve when a `fallback` is configured: the navigation now fails with the unknown-route error (AUR3401), as it does without a `fallback`, instead of AUR3174 (no viewport available). A page is a routed component that has no child routes and no `<au-viewport>`.

- `au:router:navigation-error` is no longer published for such a navigation: it is canceled, like any other navigation that fails with AUR3401
- This covers a path in the page's template or code that starts with a name, such as `<a load="admins">`, and a URL with segments after the page's route, such as `/users/members/extra`
- For such a name, if a component above the page has a route `admins`, the message in a development build suggests `../admins`

pr: #2596
