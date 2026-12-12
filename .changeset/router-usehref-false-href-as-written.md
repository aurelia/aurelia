---
"@aurelia/router": patch
---

Fix `useHref: false` still rewriting `href` attributes. With the option off, the router kept resolving each value as a route and writing the result into the attribute: in the component for `/orders`, `href="#panel"` pointed at `/orders/#panel`. It now leaves every `href` as written and, as before, does not handle clicks on it: the browser resolves the link against the document's base URL and follows it like any other. Applications that do not set the option are not affected.

In an application that sets `useHref: false`, relative `href` values can therefore lead somewhere else: with `<base href="/">`, `href="items"` in that component leads to `/items` instead of `/orders/items`, and `href="#panel"` to `/#panel`. In hash mode, `href="items"` no longer navigates inside the application: the browser requests `/items` from the server. Use `load`, which is not affected, for a link to a route, or write `#/orders/items` in hash mode. A route object bound to `href` is written as text: bind it to `load`.

pr: #2594
