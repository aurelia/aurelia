---
description: What changed in the router after the 2.0 release candidates, how each change shows up, and how to find and update the affected code.
---

# Router: from the 2.0 release candidates

This page is for applications that were built with `@aurelia/router` `2.0.0-rc.2` or an earlier 2.0 release candidate. After those releases the router changed how it reads a string in a link or a call, how it finds a route by its route id, and what it writes into the URL. Four of the changes need a change in your templates or code, and one of the four concerns URLs that your users have bookmarked or shared. The rest are fixes, which you notice mostly in tests, and changes that few applications meet.

"Before" on this page means `2.0.0-rc.2`. For each change, the page says how it shows up in a development build and in a production build, because some changes print nothing in production.

If you are migrating from Aurelia 1, read [Navigating](side-by-side-comparison.md#navigating) in the side-by-side comparison instead.

## What changes

A string in a link or a call is a path: it is matched against route paths, and never against route ids. A route is named by its route id, or by its component, in `route`. The URL is a plain path. [Path syntax](../../router/route-expression-syntax.md) and [Navigating](../../router/navigating.md) have the rules in full.

| What you have | Before | Now | What to write |
| --- | --- | --- | --- |
| A route id as a string: `load="home"` for `{ id: 'home', path: '' }` | Opened the route | No route has that path: an error, or the `fallback` page | `load="route: home"`, or the path: `load="/"` |
| A path in `route`: `load="route: users/admins"` | Opened the path | An error, and the link has no `href` | `load="/users/admins"` |
| A named viewport, sibling viewports, saved URLs: `/about@main`, `/reports@left+notes@right` | The URL carried viewport names and sibling routes | The URL is a plain path, and a URL in the old form is read as one | Register `LegacyUrlSyntax` if your users have such URLs |
| `+`, `@name` or `(key=value)` in a string: `load="details@side"` | Loaded sibling viewports, chose a viewport, passed parameters | Ordinary text: no route has that path | An array, an object with `viewport`, `route` with `params` |

Check in this order:

1. [URLs are plain paths](#urls-are-plain-paths). Bookmarks and shared links from the release candidates can be in the old form. Your users meet this change, not you: a search of your code shows whether the application published such URLs, and the URLs themselves are in bookmarks and links.
2. [`route` takes a route id or a component](#route-takes-a-route-id-or-a-component). Every link with a path in `route` logs an error when its page is rendered.
3. [A string is a path, never a route id](#a-string-is-a-path-never-a-route-id). An error at the click, or, where a `fallback` is configured, the `fallback` page without an error.
4. [A string has no syntax for viewports or parameters](#a-string-has-no-syntax-for-viewports-or-parameters). `+`, `@` and parentheses in a string are text. Applications with several viewports are the most likely to have them.

[What was fixed](#what-was-fixed) lists the changes that need no change in your code, and [Other changes](#other-changes) the cases that few applications meet. [When you are done](#when-you-are-done) says what no message reports. This page covers what an application is likely to meet. It is not a list of every difference.

What stays as it was: a path that starts with `/` or `../` leads where it led, unless the name behind the prefix is a route id (the first section below: where it is no route path, the path fails, and where it is a later route path of its route, the page opens at another URL); a bare name in a layout or in the shell is a child route of that component; a path that `IRouter.load()` gets starts at the root; the `context` navigation option; `redirectTo`; a `fallback` and the `default` of a viewport still take a route id; the navigation model of a routing context; hash mode; and a string that a guard returns starts at the root.

## Example application

The page uses three words. The shell is the root component. A layout is a routed component that has child routes and an `<au-viewport>`. A page is a routed component that has neither.

Unless a section says otherwise, the examples use these routes:

```typescript
import { route } from '@aurelia/router';

// The shell. Its template has the main menu and <au-viewport name="main"></au-viewport>.
@route({
  routes: [
    { id: 'home', path: '', component: Home },
    { path: 'about', component: About },
    { path: 'items/:id', component: ItemDetails },
    { path: 'users', component: UsersLayout },
  ],
})
export class MyApp {}

// A layout. Its template has a tab bar and <au-viewport></au-viewport>.
@route({
  routes: [
    { path: ['', 'overview'], component: UsersOverview },
    { path: 'members', component: Members },
    { path: 'admins', component: Admins },
    { id: 'user', path: ':id', component: UserDetails },
  ],
})
export class UsersLayout {}
```

## A string is a path, never a route id

**Before.** A string that is a single name was tried as a route id first and as a route path second. That held for `load`, `href` and `load()`, for a string that a guard returns, and for a URL of one segment.

**Now.** A string is matched against route paths only. To name a route by its route id, use `route`.

Most strings are not affected: a route without an `id` has its first route path as its route id, so its name was a route path all along. Affected is an `id` that is none of the route paths of its route. The documentation of the release candidates showed this for the start page:

```html
<!-- my-app.html: home is the route id of { id: 'home', path: '' } -->
<a load="home">Home</a>
```

Before, this link opened `/`. Now `home` is a path, and no route of `MyApp` has that route path. Name the route, or write its path:

```html
<a load="route: home">Home</a>
<a load="/">Home</a>
```

In code, that is `router.load({ route: 'home' })` or `router.load('/')`. Or keep the link, and add the name as a route path that redirects: `{ path: 'home', redirectTo: '' }`. The link then keeps the `href` that it had, `/home`, and a click opens the start page at `/`.

The same holds in three more places:

- A guard that returns a route id. With `{ id: 'login', path: 'sign-in' }`, `return 'login'` from `canLoad` no longer leads to `/sign-in`. Return `{ route: 'login' }` or `'/sign-in'`.
- `generatePath('home')` returns the string as it is. Write `generatePath({ route: 'home' })`.
- An `id` that is also the route path of another route. With `{ id: 'reports', path: 'archive' }` next to `{ path: 'reports' }`, the string `reports` opened the archive, and now opens the route with the route path `reports`, without an error. A development build warns about such a pair when the application starts ([AUR3180](../error-messages/router/aur3180.md)).

A `/` or `../` in front of the name changes nothing about this: `href="/home"` opened the start page, and now fails as `home` does.

One more case changes the URL and nothing else: an `id` that is also a later route path of its own route, such as `{ id: 'overview', path: ['', 'overview'] }` in `UsersLayout`. The string `overview` was read as the route id, and a route id leads to the first route path. So `load="overview"` in the layout, `load="../overview"` in a page, and the URL `/users/overview` all ended at `/users`. Now the string is the path that it says, and the URL stays `/users/overview`. The same page opens, and nothing is logged. To keep the old URL, make the second route path a redirect: `{ id: 'overview', path: '' }` next to `{ path: 'overview', redirectTo: '' }`. The links stay as they are: they keep the `href` that they had, `/users/overview`, and end at `/users` again.

The release candidates rendered `href="/home"` for the link above, and for `load="route: home"` as well, so the URL `/home` may be in links that users copied or shared. [Old URLs](#old-urls) covers that. Both replacements render `href="/"`.

**How it shows up.**

- In a development build, the warning [AUR3413](../error-messages/router/aur3413.md) is logged when the link is rendered, and again at the click or the call. It names both replacements. Without a `fallback`, the click or the call then fails with [AUR3401](../error-messages/router/aur3401.md).
- In a production build without a `fallback`, the click or the call fails with `AUR3401:home:my-app:default:home:my-app`.
- With a `fallback`, there is no error in either build: the `fallback` page is shown at `/home`. A development build still logs the warning. A production build logs nothing.

**How to find it.** List the routes that have an `id`, and keep those whose `id` is none of the route paths of its route. Then search templates and code for each such `id` as a string, with or without `/` or `../` in front: `load="home"`, `href="/home"`, `load('home')`, `generatePath('home')`, and the strings that guards return. For the URL of a later route path, look at the routes that have both an `id` and several route paths. The commands on this page use [ripgrep](https://github.com/BurntSushi/ripgrep) in a POSIX shell.

```bash
# routes with an id (the search also finds `params: { id: ... }`: skip those lines)
rg -n "\bid:\s*['\"]" src
```

## `route` takes a route id or a component

**Before.** The value of `route:` in a link, and of `component` in code, was looked up as a route id among the routes of one component and, when that found nothing, read as a path. A `../` in front of it chose the component above.

**Now.** `route` names a route by its route id or by its component, and takes nothing else. `component` remains a second name for `route`. The route id is looked up among the routes of the component that owns the link or the call, then among those of each component above it, nearest first. The value is never read as a path, and it never ends on a `fallback` page.

```typescript
// In UsersLayout or in one of its pages; this.router is the IContextRouter of the component
this.router.load({ route: 'user', params: { id: '42' } });   // /users/42
```

```html
<!-- users-layout.html, or the template of one of its pages -->
<a load="route: user; params.bind: { id: 42 }">User 42</a>
```

Because the lookup goes on to the components above, this link now works in the `Members` page as it does in `UsersLayout`. `IRouter`, without the `context` option, looks a route id up among the routes of the root component only.

Change the forms that relied on the second reading:

| Before | Now |
| --- | --- |
| `load="route: users/admins"`, also with `context.bind: null` | `load="/users/admins"` |
| `load="route: users/admins; active.bind: isAdmins"` | `load="path: /users/admins; active.bind: isAdmins"` |
| `load="route.bind: item.url"`, where the value is a path | `load.bind="item.url"` |
| `load="route.bind: crumb.path; params.bind: crumb.params"`, where the value is a path that has its values, such as `/users/42` | `load="path.bind: crumb.path"` |
| `load="route.bind: target"`, where the value is an object or an array | `load.bind="target"` |
| `load="route: overview"` in `UsersLayout` | `load="overview"` |
| `{ component: 'users/42' }` in code | `'/users/42'` |

- **A path moves out of `route`.** The plain value of `load` is a path. Next to other options of the attribute it is written `path:`. `params` fill the segments of such a path that are written like a parameter, as in `path: /users/:id`, and what the path does not take goes to the query: with the path `/users/42`, which already has its value, `params.bind: { id: 42 }` gives `/users/42?id=42`.
- **A route without an `id` is known by its first route path.** `path: ['', 'overview']` has the route id `''`, so `route: overview` names no route. Write the path. Or give the route `id: 'overview'`: the link then leads to the first route path of the route, `/users`.
- **A bound value** stays in `route.bind` when it is a route id or a component. A path, an object or an array goes to `load.bind`, or to `path.bind` where the attribute has the `context` option as well: `load="path.bind: target; context.bind: null"`.
- **A route in another part of the application** is not found by its route id, because the lookup only goes up. From `About`, user 42 is the path `/users/42`, or `{ route: 'users', children: [{ route: 'user', params: { id: '42' } }] }`.

A route id with `../` in front of it, such as `load="route: ../user; params.bind: { id: 42 }"` in `Members`, still opens its route: the prefix says where the lookup starts. The form is deprecated. A development build warns about it once ([AUR3418](../error-messages/router/aur3418.md)) and says what to write, which in most cases is the route id alone. A production build logs nothing.

**How it shows up.** A link reports the error when it is rendered, not when it is clicked, so opening a page shows its broken links in the console. The link has no `href`, and a click does nothing. `load()` returns a rejected promise.

- In a development build: [AUR3405](../error-messages/router/aur3405.md) with the routes that were searched and, for a path, the form to write. An object or an array in `route` is [AUR3412](../error-messages/router/aur3412.md).
- In a production build: `AUR3405:users/admins:my-app:route-id`.

**How to find it.**

```bash
# route: values that contain / or .
rg -n "route:\s*['\"]?[^;\"',}]*[/.]" src

# values bound through route.bind
rg -n 'route\.bind' src

# a path under `component` in code
rg -n "component:\s*['\"\`][^'\"\`]*[/.]" src
```

A `route:` value that is a second route path of its route, such as `route: overview`, has neither character. The error in the console finds it.

## URLs are plain paths

**Before.** The router wrote the URL in a syntax of its own and read it back the same way. An application that named its viewport, as the shell above does with `<au-viewport name="main">`, had the name in its URLs: `/about@main`, `/items/42@main`, `/users@main/members`. Routes in sibling viewports were joined with `+`: `/reports@left+notes@right`. A URL of one segment was tried as a route id before it was tried as a path.

**Now.**

- The URL is a path: `/about`, `/items/42`. It has no viewport name, no `+` and no parentheses. `ICurrentRoute.path` and `url` follow: `'about'`.
- What a navigation loads into a second viewport is shown, and is not in the URL. After `router.load(['reports', 'notes'])` into two viewports the URL is `/reports`. After a reload, in a bookmark, or when the user goes back, the second viewport shows its `default`. A development build says so once ([AUR3407](../error-messages/router/aur3407.md)). [Sibling viewports and the URL](../../router/viewports.md#sibling-viewports-and-the-url) says how to configure the routes so that the URL is enough, and `LegacyUrlSyntax`, below, writes both routes into the URL.
- A URL that the browser opens is read as a path.

### Old URLs

URLs that were saved or shared while the application ran on a release candidate are still in the old form. They are read as paths:

| Old URL | Read as | Result |
| --- | --- | --- |
| `/about@main`, `/users@main/members` | The paths `about@main` and `users@main/members` | No route matches: [AUR3401](../error-messages/router/aur3401.md) and an empty page, or the `fallback` page |
| `/items/42@main` | The route `items/:id` with the `id` `42@main` | The page opens with a wrong value. Nothing is logged in any build |
| `/home`, from a link by the route id `home` | The path `home` | No route matches: AUR3401 and an empty page, or the `fallback` page |

{% hint style="warning" %}
The second row is the one to look for. Where the last segment of an old URL is a parameter, the viewport name becomes part of the value, and neither you nor the user sees an error.
{% endhint %}

To keep such URLs working, register `LegacyUrlSyntax` next to `RouterConfiguration`:

```typescript
import Aurelia from 'aurelia';
import { RouterConfiguration, LegacyUrlSyntax } from '@aurelia/router';
import { MyApp } from './my-app';

Aurelia
  .register(RouterConfiguration, LegacyUrlSyntax)
  .app(MyApp)
  .start();
```

`LegacyUrlSyntax` is a supported part of the router. It is named after the syntax that it reads, and it is not deprecated. With it:

- A URL is read in the legacy URL syntax first: `@viewport`, `+`, `name(key=value)`, and a route id in the place of a path. A URL that is not in that syntax, or that opens no route when it is read that way, is read as a plain path.
- The router then replaces the URL with the one that it writes now: `/about@main` opens `About`, and the URL becomes `/about`.
- The routes of sibling viewports are written into the URL and read back from it: `/reports+notes`. The URL is not always the text that a release candidate wrote. A viewport name is written only where the URL needs it to lead back to that viewport, a route that its viewport shows by its `default` is left out, and the sibling routes below a route are grouped in parentheses: `/dashboard/(analytics+user-info)`.
- Strings in links and calls are not affected. They are paths, with or without it.

[Legacy URL syntax](../../router/router-configuration.md#legacy-url-syntax) describes the registration, and [Sibling viewports and the URL](../../router/viewports.md#sibling-viewports-and-the-url) what the URL has and leaves out.

For a single URL, such as `/home`, a redirect is enough: `{ path: 'home', redirectTo: '' }` next to the route with the route id `home`.

**How it shows up.** For the three URLs of the table, when the application starts at one of them:

- `/about@main`, and `/users@main/members` in the same way. In a development build AUR3401, which names `LegacyUrlSyntax`; with a `fallback`, the warning [AUR3414](../error-messages/router/aur3414.md) and the `fallback` page. In a production build `AUR3401:about@main:my-app:default:about@main:my-app:LegacyUrlSyntax`; with a `fallback`, nothing.
- `/items/42@main`. Nothing.
- `/home`. In a development build the warning AUR3413, then AUR3401; with a `fallback`, the warning and the `fallback` page. In a production build `AUR3401:home:my-app:default:home:my-app`; with a `fallback`, nothing.

**How to find it.** Not in your source alone. The application published URLs in the old form if one of these holds:

- It names a viewport, on `<au-viewport>` or with `viewport` on a route: its URLs carried `@name`.
- It loads routes into sibling viewports: its URLs carried `+`.
- It has links with parameters in parentheses, `name(key=value)`, or links with `params` next to a path in `route`: the `href` carried the values in parentheses, as in `/users/42(id=42)`.
- It has links to a route whose `id` is none of its route paths, written as `load="home"` or as `load="route: home"`: their `href` was the route id, `/home`.

```bash
# named viewports
rg -n "<au-viewport[^>]*\bname=|viewport:\s*['\"]" src
```

Server logs and analytics show whether such URLs are still requested. Look for paths that contain `@`, `+` or `(`.

## A string has no syntax for viewports or parameters

**Before.** A string was an instruction in a syntax of its own: `a+b` loaded two sibling viewports, `name@viewport` chose a viewport, `name(key=value)` passed parameters, and parentheses grouped the children of a route.

**Now.** A string is a path. `/` separates its segments, a `/`, `./` or `../` at its start says where it starts, and `?` and `#` start the query and the fragment. `+`, `@`, `(` and `)` are ordinary characters. What the syntax did is written as an object or an array:

| Before | Now |
| --- | --- |
| `load="users(id=42)"` | `load="route: users; params.bind: { id: 42 }"`, or the value in the path: `load="users/42"` |
| `router.load('users(id=42)')` | `router.load({ route: 'users', params: { id: '42' } })` |
| `load="details@side"` | `viewport: 'side'` on the route and `load="details"`, or `load.bind="{ path: 'details', viewport: 'side' }"` |
| `load="items+details"` | `load.bind="['items', 'details']"` |
| `router.load('items+details@side')` | `router.load(['items', { path: 'details', viewport: 'side' }])` |
| `router.load('c1@vp2+c2@vp1')` | `router.load([{ path: 'c1', viewport: 'vp2' }, { path: 'c2', viewport: 'vp1' }])` |
| `router.load('p/(c+s@aside)')` | `router.load({ route: 'p', children: [{ route: 'c' }, { route: 's', viewport: 'aside' }] })` |

The rows use names of their own, not the example application: `users` is the route id of a route with the route path `users/:id`; `details`, `items`, `c1` and `c2` are route paths; `p`, `c` and `s` are route ids; `side`, `vp1`, `vp2` and `aside` are viewports.

`viewport` goes next to `route` in the same way as next to `path`: `{ route: 'users', params: { id: '42' }, viewport: 'side' }`.

`href` takes a path only, so a link that passed parameters through `href="name(...)"` writes the values into the path or becomes a `load` link.

With `viewport` on the route, the URL leads into that viewport. With an array, or with an object that chooses the viewport for one navigation, the URL has the route of the first viewport only, and a development build says so ([AUR3407](../error-messages/router/aur3407.md)): see [URLs are plain paths](#urls-are-plain-paths). With `LegacyUrlSyntax` registered, the URL has them, in the form that [Old URLs](#old-urls) describes.

**How it shows up.** A string that still has the syntax is a path, and usually no route has it.

- In a development build, the warning [AUR3414](../error-messages/router/aur3414.md) at the click or the call, not when the link is rendered. It names the form and what to write in its place. Without a `fallback`, AUR3401 follows. A group in parentheses after a segment, as in `p/(c+s@aside)`, gets no warning: AUR3401 names the part in parentheses.
- In a production build without a `fallback`: `AUR3401:details@side:my-app:default:details@side:my-app`.
- With a `fallback`, the `fallback` page is shown, and a production build logs nothing.
- Where a route with a parameter takes the text, nothing is logged in any build: with the route `items/:id`, `load="items/42@main"` opens the item with the `id` `42@main`.

**How to find it.**

```bash
# load="..." and href="..." values
rg -n '(load|href)="[^"]*[+@(]' src

# string arguments of load(...)
rg -n "\.load\(\s*['\`\"][^'\`\"]*[+@(]" src
```

A search does not find strings that are put together at run time. Check the code that builds a path from variables, the strings that guards return, and the strings that are given to `isActive()`: `isActive('items+details')` is false now, and `isActive(['items', 'details'])` asks what it asked.

## Bare names in pages

**Before and now.** A bare name is a child route of the component that owns the link or the call. A page next to a page is one level up: from `Members`, `Admins` is `../admins`.

```html
<!-- members.html -->
<a load="../admins">Admins</a>   <!-- /users/admins -->
```

**How it shows up.** Not at all. Such a link leads where it led on the release candidates.

## What was fixed

These change what an application does without a change in its code. Tests that compare URLs, `href` values, active classes or the length of the history may need new expectations.

- **Which links are active.** A route with several route paths is one route: with `path: ['', 'home']`, `load="home"` is active at `/` as well as at `/home`. A link by a path with a value, `load="items/7"`, is active while `/items/7` is shown. `load="/"` and `load="./"` are active while a click on them would change nothing. A link that is only a query, `load="?status=open"`, is active while the page has exactly that query. A link to a path that only the `fallback` answers is not active. A link by route id is active while its page was opened by the first route path of its route: with `{ id: 'overview', path: ['', 'overview'] }`, `load="route: overview"` is active at `/users` and not at `/users/overview`. Before, it was not active at all. A link with `href` has no active state, as before.
- **The `href` of a link is kept up to date.** It is computed again after every navigation that ends. A link on a page that stays while a parameter changes, from `/items/1` to `/items/2`, no longer keeps its first value.
- **The `href` of a link that is only a fragment is the URL of the page with that fragment.** At `/workspace?tab=1`, `href="#settings"` renders `/workspace?tab=1#settings`, where it rendered `/workspace/#settings`.
- **The `href` of a link by route id comes from the route paths of its route.** It is the first route path, or, where the link has values, the route path that takes most of them. For `{ id: 'home', path: '' }` it is `/`, where it was `/home`. For `{ id: 'overview', path: ['', 'overview'] }` in `UsersLayout` it is `/users`, where it was `/users/overview`. A click led to the first route path before as well. A link by the path, `load="overview"`, has the `href` `/users/overview`.
- **The `href` of a link has no dot segments.** `load="../"` or `href="../"` renders the path of the level above, such as `/users`, not `/users/members/..`. There is no `/` at its end and no empty segment in it.
- **A link that names no route has no `href`.** A link by a route id that no route has rendered a dead `href`. It now has none, and logs the error once. A link whose parameter has no value yet, such as `params.bind: { id: userId }` while `userId` is `undefined`, rendered an `href` that ended in `(id=undefined)`. It now has no `href`, logs nothing, and gets its `href` when the value arrives.
- **A string that is only a query or only a fragment keeps the page.** While `/users/members` was open, `load('?page=2')` from `UsersLayout` led to `/users?page=2` and unloaded the page. It now leads to `/users/members?page=2`, whichever component makes the call, and no `canUnload`, `unloading`, `canLoad` or `loading` hook runs. In history mode, `href="#section"` keeps the page and its query and sets the fragment, and `href="#"` keeps the page as well. The router takes the click and scrolls nothing: for an anchor that the browser should scroll to, add the `external` attribute to the link. A bare `?` removes the query. Such a navigation replaces the history entry when it leaves the URL as it is, where it added one before. A path or a route id that leads to the page that is shown, and changes only its query, did not unload or load the page before either.
- **Back and Forward over a changed query.** A Back or a Forward between two history entries that differ only in the query or the fragment was ignored for most pages. The router now follows it: `ICurrentRoute` and the router events have the new query, the components stay, and a page below the first level is asked `canUnload`.
- **The `fallback` page keeps the URL.** For `/nowhere/at/all` the URL kept its first segment only. It now keeps the whole path.

## Other changes

Few applications meet these. Each row says what changed and what to write.

| What you have | What it does now | What to write |
| --- | --- | --- |
| `load="route: x"` in a layout that has a route with the route path `x`, while a component above it has a route with the route id `x` | The route above is opened, where the layout's own route was. A development build warns ([AUR3416](../error-messages/router/aur3416.md)). Nothing changes where the layout's route has no `id` and `x` is its first route path | `load="x"` for the layout's own route |
| A name in `route` that no route has, or a value that the route path refuses: `load="route: reports"` | The value was then read as a path: it opened the route that the path matched, or the `fallback` page. Now the link has no `href` and logs AUR3405 or AUR3166, and `load()` rejects | The path, where that was meant: `load="reports"` |
| A string in `children`: `{ component: 'category', children: ['product/20'] }` | A string child was a path below its parent. It is now a route id among the routes of its parent, so this call rejects with AUR3405 | `children: [{ path: 'product/20' }]` |
| `path` and `component` in one object: `router.load({ path: 'about', component: About })`, or a link bound to a route configuration | `path` was ignored. The call now rejects with [AUR3400](../error-messages/router/aur3400.md), and a link logs it and has no `href` | `{ route: About }` or `{ path: 'about' }` |
| `@route('list')` on a component that its parent has under another route path, `{ path: 'items', component: ItemsPage }`, with `load="route: list"` | The route id is the first route path that the parent gives the component, `items`. `list` is AUR3405 | `route: items`, or `id: 'list'` on the route of the parent |
| A route id that only a component declares which is loaded on demand: `@route({ id: 'reports-home' })` with `component: () => import('./reports')` | Until the module is loaded the route id is not known: AUR3405, and a link has no `href`. When it loads, a development build warns ([AUR3179](../error-messages/router/aur3179.md)) | `id: 'reports-home'` on the route of the parent |
| A link or a generated path with several routes: `load.bind="['reports', 'summary']"`, `generatePath(['items', 'detail/1'])` | The `href` and the generated path have the first route only, where they joined all of them with `+`. A click still shows both. A development build warns ([AUR3411](../error-messages/router/aur3411.md)) | Nothing, or register `LegacyUrlSyntax` to have all of them written |
| A link by route id to a route with several route paths: `path: ['stats', 'stats/:a/:b', 'stats/:a']` with `params.bind: { a: 1, b: 2 }` | The route path that takes most of the values is used, `/stats/1/2`, where the first that fits was, `/stats/1?b=2`. Nothing is logged | Nothing |
| A `fallback` function that reads the value of `instruction.component` | For a path of several segments the value is the whole remaining path, `'nowhere/at/all'`, where it was the first segment | The first segment of the value: `value.split('/')[0]` |
| `transitionPlan` on a call of `IContextRouter`, or of `IRouter` with the `context` option: `this.router.load('item/2', { transitionPlan: 'none' })` | The plan of such a call was ignored. It is now used, as it already was for `IRouter` without `context`: with `'none'` the URL changes, no hook runs, and the page keeps what it shows | Leave the option out to get the plan of the route |
| `transitionPlan` with a string that is only a query, in a page: `load('?page=2', { transitionPlan: 'replace' })` | The plan had no effect. It now applies to every level of the page: the layout and the page are created again | Leave the option out |
| A string that is only a query, meant to leave the page: `load('?page=2')` in a layout, or on `IRouter` | It led to the route of the component that owns it with that query, which for `IRouter` is the start page. It now keeps the page that is open | The path: `load('/users?page=2')`, `router.load('/?page=2')` |
| Several instructions in one call, a later one a path that starts with `/` or `../`: `router.load([{ component: 'list' }, '/other'])` | Both pages opened. The call now rejects with [AUR3408](../error-messages/router/aur3408.md) | `'other'`, a route of the same component |
| `generatePath()` for a route that lacks a value, or for a name that no route has | It returned a string that opened nothing, such as `'item(id=undefined)'`. It now throws AUR3166 or AUR3405 | Catch the error |
| A function or a DOM node in the `state` option of a call | The value was dropped without a word. The navigation now fails with a `DataCloneError` when the history entry is written, and the previous page is shown again | A `state` that the browser can clone |
| `router.load(import('./about-page'))`, and another call before the module has arrived | Both navigations ran, in the order of the calls. Now the later call decides what is shown, and the promise of the earlier one never settles | `await` the first call, or name the route: `{ route: 'about' }` |

## When you are done

A development build reports most of what is on this page. Open each page of the application once with the console open, and click through its menus. What no message reports:

- **The URL of a route that has one of its later route paths as its `id`.** With `{ id: 'overview', path: ['', 'overview'] }`, the string `overview` in a link, in a call or from a guard, and the URL `/users/overview` itself, ended at `/users`. They now stay at `/users/overview`, and the same page is shown. [A string is a path, never a route id](#a-string-is-a-path-never-a-route-id) has the redirect that keeps the old URL.
- **The old syntax where a route with a parameter takes the text.** An old URL such as `/items/42@main` or `/users/42(id=42)`, and a string such as `href="details/${id}+products"` with the route `details/:id`: the route takes the whole text as its value, and the page opens with a wrong value. Decide about `LegacyUrlSyntax` from what the application published, not from what the console says, and search the strings for `+`, `@` and `(` with the commands of [the fourth section](#a-string-has-no-syntax-for-viewports-or-parameters).
- **A `fallback` in a production build.** Where a development build warns about a route id or the old syntax in a string, a production build shows the `fallback` page and logs nothing. Do the pass in a development build.
- **Which links are active.** [What was fixed](#what-was-fixed) has the cases. Look at the menus on the start page and on pages with a parameter, and at the tests that assert an active class or a value of `active.bind`.
- **`href` values.** A link by route id renders a route path of its route, a link that is only a fragment renders the URL of the page with it, and a path with `../` has no dot segments ([What was fixed](#what-was-fixed)). Look at the tests and selectors that read the `href` of a link.
- **The history.** Look at the tests that count history entries, or that go back after a navigation that changed only the query.
- **The URL in tests.** Look at the end-to-end tests that assert a URL with `@name` or `+`.

## For authors of libraries and plugins

- `IViewportInstruction.component` is optional, because an instruction can have `route` or `path` in its place. Under `strictNullChecks`, code that reads it gets TS18048 or TS2322. Read `vi.route ?? vi.component ?? null`.
- `HrefCustomAttribute.binding()` and `LoadCustomAttribute.binding()` return `void | Promise<void>`. An override that is declared `void` and returns `super.binding()` gets TS2322.
- For `load="users"`, `LoadCustomAttribute.path` has the value and `route` is `undefined`. `load="route: users"` sets `route`.
- `ICurrentRoute.path` and `url` have no viewport names, and with sibling viewports they hold what the URL has, which is one route, unless `LegacyUrlSyntax` is registered.
- `toPath()` and `toUrl()` of the instructions of a navigation that ended give the URL. `toUrlComponent()` writes one instruction and can differ from the URL. `RouteNode.computeAbsolutePath()` has no viewport names.
- For a string that is only a query or only a fragment, `generatePath()` and the generators of a routing context return the path of the page that is shown, with that query or fragment.
- `load()` no longer throws. An error that is found when the call is read (AUR3400, AUR3405, AUR3406, AUR3408, AUR3166) rejects the promise that it returns, and publishes no router event. [Router events](../../router/router-events.md) has the events of a navigation that fails later.
- The events of a navigation for a string that is only a query carry the instructions of the page that is open, with the new query.
- With `LegacyUrlSyntax`, a URL that opens no route in the legacy URL syntax is a cancelled navigation followed by a second one, which reads it as a plain path.
- The lines of a production build changed. A mistake in an instruction that printed `AUR3401` prints a code of its own now (AUR3400, AUR3405, AUR3406, AUR3408 or AUR3412), and five codes have new parameters. AUR3400, AUR3408 and AUR3412 have a token after the code, as in `AUR3408:above-start:<path>`. AUR3405 ends with `route-id` or `component`, as in `AUR3405:users/admins:my-app:route-id`. AUR3406 has its two route paths as two parameters. AUR3401 has `LegacyUrlSyntax` as a sixth parameter for a URL that may be in the legacy URL syntax. A filter that reads these lines from a log needs a look.
- `LegacyUrlSyntax` is a new export. An application that does not register it does not bundle the parser of that syntax.

## After the upgrade

These are the errors and warnings that the changes on this page produce most often. Each has a page with its cases and what to write.

| Code | What it says | Most likely cause after the upgrade |
| --- | --- | --- |
| [AUR3401](../error-messages/router/aur3401.md) | No route matches the path | A route id or the old syntax in a string, or an old URL |
| [AUR3413](../error-messages/router/aur3413.md) | Warning: the path is a route id | `load="home"` for the route id `home` |
| [AUR3414](../error-messages/router/aur3414.md) | Warning: the path has the legacy URL syntax | `+`, `@name` or `(key=value)` in a string or in an old URL |
| [AUR3405](../error-messages/router/aur3405.md) | No route has that route id or component | A path, or a second route path, in `route` |
| [AUR3412](../error-messages/router/aur3412.md) | `route` has an object or an array | An instruction bound through `route.bind` |
| [AUR3166](../error-messages/router/aur3166.md) | A parameter has no value | A call by route id without a value that the route path needs, or a link by route id that has no `params` at all |
| [AUR3406](../error-messages/router/aur3406.md) | A route id is on two routes | A duplicate that went unnoticed because the first route won |
| [AUR3407](../error-messages/router/aur3407.md) | Warning: the URL does not carry everything on screen | A navigation into sibling viewports |
| [AUR3418](../error-messages/router/aur3418.md) | Warning: a route id is written with a prefix | `route: ../user` |
| [AUR3415](../error-messages/router/aur3415.md) | Warning: `../` has no effect on `IRouter` | A path that starts with `../`, given to `IRouter` in a component. To keep what it opened, write the path from the root. To start at the component, inject `IContextRouter` |
| [AUR3400](../error-messages/router/aur3400.md) | The object is no instruction | `path` and `component` in one object |
| [AUR3408](../error-messages/router/aur3408.md) | The path cannot start there | A path that starts with `/` or `../` after another instruction of the same call |
| [AUR3416](../error-messages/router/aur3416.md) | Warning: a route id of a component above was found, and the component has a route path of that name | `route: x` in a layout that has a route with the route path `x` |
| [AUR3411](../error-messages/router/aur3411.md) | Warning: an `href` or a generated path has the first of several routes only | A link bound to an array |
| [AUR3417](../error-messages/router/aur3417.md) | Warning: an instruction has a key that is not read | `query`, `queryParams`, `hash`, `fragment` or `parameters` in an instruction object |
| [AUR3409](../error-messages/router/aur3409.md), [AUR3410](../error-messages/router/aur3410.md) | Warning: a parameter, or the `fallback`, took a name that a component above has as a route | A bare name in a layout where `../name` was meant. Nothing changed: the warning is new |
| [AUR3179](../error-messages/router/aur3179.md), [AUR3180](../error-messages/router/aur3180.md) | Warning: a route id that a component declares was not known before its module loaded; a route id is also the route path of another route | Route ids that only the component of the route declares; an `id` that another route has as its route path |
