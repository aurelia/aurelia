---
"@aurelia/router": minor
---

**BREAKING CHANGE:** Treat a string in `load`, `href` and `router.load()` as a path only, accept only a route id or a component in `route`, and generate URLs as plain paths. An application that was built on a release candidate needs changes if it passes a route id as a string, passes a path to `route:`, or uses `+`, `@` or `(...)` in a string, and it needs `LegacyUrlSyntax` where saved URLs in the old form have to keep working. See the [migration guide](https://docs.aurelia.io/developer-guides/migrating-to-aurelia-2/router-from-release-candidates).

- **A string is a path, never a route id.** With `{ id: 'home', path: '' }`, `<a load="home">` and `router.load('home')` opened the route. Now `home` is read as the path `home`, which matches no route. Write `<a load="route: home">` or `router.load({ route: 'home' })`, or the path: `load="/"`.
- **`route` takes a route id or a component, not a path.** `<a load="route: users/admins">` logs AUR3405 and has no `href`. Write `<a load="/users/admins">`. `route: id` is now also looked up among the routes of each parent component, nearest first. The older form `route: ../id` still works, with a deprecation warning in development builds.
- **URLs are plain paths.** With a named viewport, `/about@main` is now `/about`, and a navigation into two viewports no longer writes `/reports@left+notes@right`. A URL in the old form is read as a path: `/items/42@main` opens the item `42@main`, and `/home`, the `href` that a link by the route id `home` had, matches no route. Register `LegacyUrlSyntax`, an export of `@aurelia/router`, next to `RouterConfiguration` to read such URLs as before and to keep sibling viewports in the URL.
- **`+`, `@` and `(...)` in a string are ordinary text.** Write `router.load(['items', { path: 'details', viewport: 'side' }])` for `router.load('items+details@side')`, and `<a load="route: users; params.bind: { id: 42 }">` or `router.load({ route: 'users', params: { id: '42' } })` for `users(id=42)`.

In development builds, the router logs the form to write in most of these cases. Some log nothing: the URL `/items/42@main` opens the item `42@main` in every build; where a `fallback` is configured, a production build shows the `fallback` page for a string that no longer matches; and with `{ id: 'products', path: ['', 'products'] }`, `load="products"` now writes `/products` into the URL, where it wrote `/`. The migration guide has searches that find these.

Also fixed:

- Mark a link active when it points at any route path of its route, at a path with a parameter value such as `load="items/7"`, or at `load="/"` or `load="./"`. Such links were not marked active
- Update the `href` of a link after every navigation that completes, where it could go stale on a page that stayed, and write it without `.` and `..` segments
- Leave out the `href` of a link whose `route` matches no route id, or whose parameter has no value yet, where it had one that led nowhere
- Keep the page that is open for a string that is only a query or only a fragment, such as `load="?page=2"`
- Keep the whole URL when the `fallback` page is shown, where it was cut after the first segment that matched no route
