---
"@aurelia/router": minor
---

**BREAKING CHANGE:** Treat a string in `load`, `href` and `router.load()` as a path only, accept only a route id or a component in `route`, and generate URLs as plain paths. An application that was built on a release candidate needs changes if it passes a route id as a string, passes a path to `route:`, or uses `+`, `@` or `(...)` in a string, and it needs `LegacyUrlSyntax` if saved URLs in the old form have to keep working. See the [migration guide](https://docs.aurelia.io/developer-guides/migrating-to-aurelia-2/router-from-release-candidates).

- **A string is a path, never a route id.** With `{ id: 'home', path: '' }`, `<a load="home">` and `router.load('home')` opened the route. Now `home` is read as the path `home`, which matches no route. Write `<a load="route: home">` or `router.load({ route: 'home' })`, or the path: `load="/"`.
- **`route` takes a route id or a component, not a path.** `<a load="route: users/admins">` logs AUR3405 and has no `href`. Write `<a load="/users/admins">`. `route: id` is now also looked up among the routes of each parent component, nearest first. The older form `route: ../id` still works, with a deprecation warning in development builds that says what to write.
- **URLs are plain paths.** With a named viewport, `/about@main` is now `/about`, and a navigation into two viewports no longer writes `/reports@left+notes@right`. A URL in the old form is read as a path: `/items/42@main` opens the item `42@main`, and `/home`, the old `href` of a link that used the route id `home`, matches no route. Register `LegacyUrlSyntax`, an export of `@aurelia/router`, alongside `RouterConfiguration` to read such URLs as before and to keep sibling viewports in the URL.
- **`+`, `@` and `(...)` in a string are ordinary text.** Write `router.load(['items', { path: 'details', viewport: 'side' }])` instead of `router.load('items+details@side')`, and `<a load="route: users; params.bind: { id: 42 }">` or `router.load({ route: 'users', params: { id: '42' } })` instead of `users(id=42)`.

In development builds, the router logs what to write instead in most of these cases. In the following cases nothing is logged:

- In every build, the URL `/items/42@main` opens the item `42@main`.
- In a production build with a `fallback` configured, a string that no longer matches shows the `fallback` page.
- In every build, with `{ id: 'products', path: ['', 'products'] }`, `load="products"` puts `/products` in the URL instead of `/`: the string is read as the route path now, not as the route id.

The migration guide has search commands for these cases.

pr: #2595
