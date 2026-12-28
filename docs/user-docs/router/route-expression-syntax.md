---
description: How the router reads a path, including paths from the root, relative paths and the component they start at, and query-only and fragment-only strings.
---

# Path syntax

A string that you navigate with is a path and nothing else. This applies to the plain string value of a `load` attribute, to the value of an `href` attribute that the router handles, and to a string passed to the `load()` method of `IRouter` or `IContextRouter`. A path has no syntax beyond that of a URL: `/` separates segments, `.` and `..` are relative segments, `?` starts the query, and `#` starts the fragment. Only [hash mode](#hash-mode) reads `#` differently. A path is never a route id: see [What a path is not](#what-a-path-is-not).

You write a path without the deployment base (`<base href>` or `basePath`) and, in hash mode, without the leading `/#`. The `href` and `load` attributes give a path the same meaning. Both render the resolved destination as an absolute `href` on the link, and bring it up to date after each navigation that completes.

An `href` that holds an external URL, such as `https://example.com` or a `mailto:` URL, is not a path. See [Bypassing the `href` custom attribute](./navigating.md#bypassing-the-href-custom-attribute).

## Quick reference

| String | Meaning | Example |
|--------|---------|---------|
| `/x` | A path from the root of your application | `/dashboard` |
| `x`, `./x` | A child route of the component that owns the path | `items`, `./items` |
| `../x`, `../../x` | A child route of the component one level above; each further `../` goes up one more level | `../invoice`, `../../reports` |
| `.`, `./`, and `""` in code | The route of that component itself | `./` |
| `a/b` | A path with several segments, which can cross levels | `orders/42/items` |
| `?query` | Keeps the page that is open and replaces its query | `?page=2` |
| `#fragment` | Keeps the page and its query, and sets the fragment (history mode only) | `#totals` |

## Where a path starts

A path that starts with `/` starts at the root of your application, wherever you write it.

Every other path is relative. A relative path starts at the component that owns it, never at the current URL.
Which component that is depends only on where the path is written:

| Where the path is written | The component that owns it |
|---------------------------|----------------------------|
| An `href` or `load` attribute | The routed component whose template has the link |
| A call on `IContextRouter` | The component that injected it |
| A call that passes the `context` [navigation option](./navigating.md#using-navigation-options) | The component that you pass |
| A call on `IRouter` without `context` | The root component, so `router.load('reports')` is the same as `router.load('/reports')` |

A custom element that no route loads, such as a menu that a layout uses in its template, owns nothing. Its links,
and an `IContextRouter` that it injects, belong to the routed component that it sits in, or to the root component
when there is none.

Because the owning component does not change while you navigate, a link keeps its destination: a link in a layout
leads to the same page whichever page the layout shows.

In a component, inject `IContextRouter`, so that a path in your code means what the same path means in the
component's template. `IRouter` is the router of the application. Use it in the root component and in code that
belongs to no component, such as a service, and give it paths that start with `/`.

```typescript
import { resolve } from '@aurelia/kernel';
import { IContextRouter, IRouter } from '@aurelia/router';

export class OrderLayout {
  private readonly router = resolve(IContextRouter);

  showItems() {
    // The same destination as <a href="items"> in the template of OrderLayout
    return this.router.load('items');
  }
}

export class OrderService {
  private readonly router = resolve(IRouter);

  open(orderId: number) {
    return this.router.load(`/orders/${orderId}`);
  }
}
```

A string that a guard such as `canLoad` returns is a path from the root of your application.

## Relative paths

The root component and every component that a route loads are one level each. A relative path is read from the
level of the component that owns it:

- A name, such as `items` or `./items`, is looked up among the child routes of that component.
- Each `../` at the start goes up one level before the lookup begins. A level counts once, however many segments
  its route has in the URL: `orders/:orderId` is one level, and so is a layout whose route path is empty. At the
  root, a further `../` changes nothing.

The examples use these routes. `MyApp` is the root component, the shell of the application. `OrderLayout` is a
layout: it has child routes and an `<au-viewport>`. `OrderSummary`, `OrderItems` and `OrderInvoice` are pages: they
have neither.

{% tabs %}
{% tab title="my-app.ts" %}
```typescript
import { route } from '@aurelia/router';

@route({
  routes: [
    { path: ['', 'dashboard'], component: Dashboard },
    { path: 'reports', component: Reports },
    { id: 'order', path: 'orders/:orderId', component: OrderLayout },
  ],
})
export class MyApp {}
```
{% endtab %}
{% tab title="order-layout.ts" %}
```typescript
import { route } from '@aurelia/router';

@route({
  routes: [
    { path: ['', 'summary'], component: OrderSummary },
    { path: 'items', component: OrderItems },
    { path: 'invoice', component: OrderInvoice },
  ],
})
export class OrderLayout {}
```
{% endtab %}
{% endtabs %}

The comments show where each link leads while order 42 is open.

```html
<!-- order-layout.html: OrderLayout owns these links -->
<nav>
  <a href="items">Items</a>             <!-- /orders/42/items -->
  <a href="./invoice">Invoice</a>       <!-- /orders/42/invoice -->
  <a href="./">Summary</a>              <!-- /orders/42 -->
  <a href="../reports">Reports</a>      <!-- /reports -->
  <a href="/dashboard">Dashboard</a>    <!-- /dashboard -->
</nav>

<au-viewport></au-viewport>
```

- `items` and `./invoice` are child routes of `OrderLayout`.
- `./` is the layout itself. `OrderLayout` has a child route with an empty route path, so its viewport shows
  `OrderSummary` there.
- `../reports` goes up one level, to the root, and finds `reports` among the routes of `MyApp`. The route
  `orders/:orderId` has two segments in the URL and is one level, so one `../` is enough.
- A name that is not among the child routes of the layout is not looked up further up: `href="reports"` in this
  template does not reach the `reports` of the root. Use `../reports` instead.

```html
<!-- order-items.html: OrderItems owns these links -->
<a href="../invoice">Invoice</a>        <!-- /orders/42/invoice -->
<a href="../">Summary</a>               <!-- /orders/42 -->
<a href="../../reports">Reports</a>     <!-- /reports -->
```

- One level above the page is `OrderLayout`, so `../invoice` is the page next to it and `../` is the layout itself.
- Two levels above the page is the root, so `../../reports` is `/reports`.

In code, give the same paths to the `IContextRouter` of the component:

```typescript
// In OrderItems
this.router.load('../invoice');   // /orders/42/invoice
```

### Paths with several segments

A path can cross more than one level. Its first part is matched among the child routes of the component that
owns it, and what that route leaves over is matched among the child routes of the component that it loads.

```html
<!-- my-app.html: the root component owns this link -->
<a href="orders/42/items">Items of order 42</a>    <!-- /orders/42/items -->
```

The route `orders/:orderId` of the root takes `orders/42`. What is left, `items`, is a child route of `OrderLayout`.

## Moving a link from a layout into a page

`my-app.html` has a menu next to its viewport, with this link:

```html
<a load="reports">Reports</a>
```

It works. Now move it into `dashboard.html`. `Dashboard` is the start page, so you see it at `/`. There, the link still shows the right address, `/reports`. If you open it in a new tab, you get the reports. But if you click it, you stay on the start page.

What changed is the component that [owns the link](#where-a-path-starts). It was `MyApp`, and now it's `Dashboard`. Both are on the screen, and these are their child routes:

- `MyApp`: `dashboard`, `reports`, `orders/:orderId`
  - `Dashboard`: none. This is where the link is now.

Clicking starts the search at the owner. `Dashboard` has no child routes, and the router doesn't look any further up. With `../reports`, the search begins one level higher, at `MyApp`, and the link works again.

The new tab worked all along. The start page adds nothing to the URL, so the address was right, and in a new tab, the router reads it from the root. So test a link by clicking it, not by looking at its address.

For a link that uses a path, ask four questions:

1. What did you write?
2. Which component owns it?
3. Where does the search begin? At the owner, or one level higher for each `../`. A path that starts with `/` begins at the root.
4. Does the component at that level have the route? If not, you stay where you are. If the search began at a layout or at the root, a [`fallback`](./configuring-routes.md#fallback-redirecting-the-unknown-path) can open instead.

### Try it one level deeper

At `/orders/42/items`, three components are on the screen:

- `MyApp`: `dashboard`, `reports`, `orders/:orderId`
  - `OrderLayout`: `summary`, `items`, `invoice`
    - `OrderItems`: none

These two links work in `order-layout.html`, next to its viewport:

```html
<a load="invoice">Invoice</a>
<a load="../reports">Reports</a>
```

What do you have to write when you move them into `order-items.html`? Answer the four questions before you read on.

`OrderItems` is one level further down, so each link needs one more step: `../invoice` and `../../reports`.

| Written in `OrderItems` | The search begins at | What happens |
| --- | --- | --- |
| `invoice` | `OrderItems` | You stay on the items page |
| `../invoice` | `OrderLayout` | The invoice opens |
| `../reports` | `OrderLayout` | You stay on the items page |
| `../../reports` | `MyApp` | The reports open |

On the items page, the links that don't work also show the wrong address, such as `/orders/42/items/invoice`.

When a link does nothing, look at the console of a development build. The error, [AUR3401](../developer-guides/error-messages/router/aur3401.md), names the level where the search failed, such as `'my-app/order-layout/order-items'`. If the route is further up, it also tells you the path to that route: `from 'order-items' that route is '../invoice'`. On RC.2 you get the error without the suggested path. Don't rely on a console message in production.

### When the search begins too high

With too few steps, you usually stay where you are. With too many, the wrong page can open, and no error tells you. Suppose `MyApp` also had an `invoice` route, for a blank invoice. In `order-layout.html`, `../invoice` would then open the blank one. So would `../../invoice`, because there's no level above the root.

In code, using the wrong router has the same effect. `IContextRouter` belongs to the component that injects it, like a link in its template. A call on `IRouter` without a `context` starts at the root, where `../` changes nothing. The development warning about that extra `../` was added after RC.2.

```typescript
// In OrderItems
private readonly contextRouter = resolve(IContextRouter);
private readonly appRouter = resolve(IRouter);

showInvoice() {
  // Begins at OrderLayout: this order's invoice
  return this.contextRouter.load('../invoice');
}

showBlankInvoice() {
  // Begins at MyApp: the blank invoice. Without that route or a fallback, the call rejects.
  return this.appRouter.load('../invoice');
}
```

A route that takes any name, such as `:page`, would catch the path as well.

### Which link to write

- **In the layout, write the name:** `invoice`. That's the right place for a link that every page of the order should have.
- **In a page, count the levels:** `../invoice`, or `../../invoice` in a page one level further down. A component without its own route, such as a menu or a table row, adds no level. In a dialog, write a path from the root.
- **After the `../`, write the whole route path.** Suppose `OrderLayout` also had an `items/:itemId` route. In the items page, `load="7"` would show the right address, `/orders/42/items/7`, but a click would do nothing. `../items/7` works, and so does `load="../items/${item.id}"` in a list.
- **If you don't want to count, use a [route id](./navigating.md#where-a-route-id-is-looked-up):** `load="route: invoice"`. The search starts at the owner and stops at the first level that has that id. So the same link works in the layout and in the page. A [route without an `id`](./navigating.md#a-route-without-an-id) goes by its first route path, here `invoice`. For `OrderSummary`, that's the empty one, so give its route an `id` before you link to it this way. An `href` can't hold a route id.

  **On RC.2**, `load="route: invoice"` works in `OrderLayout` but not in `OrderItems`. In `OrderItems` the link shows `/orders/42/items/invoice`, and clicking it leaves you on the items page. Write `load="../invoice"` instead. It opens `/orders/42/invoice` on both versions.

- **Write a path from the root only if you mean exactly that place.** `/orders/42/invoice` works everywhere, but it always opens order 42.

## Query strings and fragments

A path can end with a query string, a fragment, or both. In code, the `queryParams` and `fragment` navigation options set the same parts. A `#` in a string starts a fragment in history mode only; see [Hash mode](#hash-mode).

```html
<!-- my-app.html: the root component owns these links -->
<a href="reports?year=2024&page=2">Reports for 2024</a>
<a href="reports#totals">Report totals</a>
<a href="reports?year=2024#totals">Totals for 2024</a>

<!-- Query on a path with several segments -->
<a href="orders/42/items?sort=price">Items by price</a>
```

```typescript
// Using path string
router.load('/reports?year=2024&page=2');

// Using options (preferred)
router.load('/reports', {
  queryParams: { year: '2024', page: '2' }
});
router.load('/reports', {
  queryParams: { year: '2024' },
  fragment: 'totals'
});
```

Where the string and the options both have a query, the query of the string comes first: `router.load('/reports?year=2023', { queryParams: { page: '3' } })` opens `/reports?year=2023&page=3`. Where both have a fragment, the fragment of the string is used.

### Query-only and fragment-only strings

A string that starts with `?` names no route. It keeps the page that is open and replaces its query:

```html
<!-- order-items.html, while /orders/42/items?page=1 is open -->
<a href="?page=2">Next</a>      <!-- /orders/42/items?page=2 -->
<a href="?">All</a>             <!-- /orders/42/items -->
```

```typescript
this.router.load('?page=2');    // the same, in code
```

The whole page stays as it is, with everything that its viewports show: no component is created again and no
`canLoad`, `loading`, `canUnload` or `unloading` hook runs. The components that are shown can read the new query
from `ICurrentRoute`. It does not matter which component makes the call, or whether it uses `IRouter` or
`IContextRouter`: a query belongs to the URL, not to a level.

Each such navigation adds an entry to the browser history, like any other, so the Back button returns to the
query before it. One that leaves the URL as it is adds none: it replaces the entry.

The `queryParams` option of a call is added to the query of the string:
`load('?sort=name', { queryParams: { page: '8' } })` opens `?sort=name&page=8`.

In history mode, a string that starts with `#` does the same for the fragment: `href="#totals"` keeps the page and
its query, and sets the fragment. A string with both, `?page=4#totals`, sets both.

In hash mode the router keeps its path behind the `#` of the URL, so a `#` in a string starts a path there and not
a fragment: `#totals` is the path `totals`, and so is what follows the `#` in `?page=4#totals`. A string that starts
with `?` and has no `#` works as in history mode.

A path with a query is a path: `items?page=2` navigates to `items`, as it does without the query, and `./?page=2`
is the page itself with that query.

## Hash mode

With [`useUrlFragmentHash: true`](./router-configuration.md#choose-between-hash-and-pushstate-routing-using-useurlfragmenthash), the URL carries the path after `/#`, as in `/#/orders/42/items`. You write paths in the same way as in history mode: `items`, `../invoice`, `/orders/42`.

In hash mode, when a string contains `#`, the router reads only what follows the first `#`, and reads it as a path. `#/orders/42` is therefore the path `/orders/42`, and `?page=2#totals`, written in `OrderLayout`, is the path `totals`.

A URL in hash mode has no fragment that the router reads back. The `fragment` navigation option writes one, as in `/#/orders/42#top`, and when that URL is opened again, by a reload or by the Back button, the router reads `top` as a path and the navigation fails. Leave the fragment out in hash mode.

## Normalization

Before a path that is given as a string or as `{ path }` is matched against any route, the `.` and `..` segments inside it are resolved on the text alone. A string inside an array is taken as it is written, and its `.` and `..` segments stay.

| Written | Read as |
|---------|---------|
| `a/./b` | `a/b` |
| `a/../b` | `b` |
| `/a/../../b` | `/b`. In a path from the root, a `..` above the root is dropped. |
| `a/../../b`, in the root component or given to `IRouter` without `context` | `b`. The path starts at the root, so a `..` above the root is dropped as well. |
| `a/../../b`, in a layout or a page | An error, [AUR3408](../developer-guides/error-messages/router/aur3408.md). Inside a path, a `..` removes the segment before it, and here there is none left to remove. |

A link with such a path has no `href`, and the router logs AUR3408 when the link is bound; the rest of the page opens. A call of `load()` with it is rejected with AUR3408.

Only a `../` at the start of a path moves to another level. To start one level up, begin the path with `../`. A `./` in front of it changes nothing: `./../reports` is `../reports`.

A `../` at the start of a path that `IRouter` gets without `context` changes nothing, and a development build warns about it ([AUR3415](../developer-guides/error-messages/router/aur3415.md)).

## What a path is not

A route has a route path and can have a route id:

```typescript
{ id: 'order', path: 'orders/:orderId', component: OrderLayout }
```

The **route path** is what stands in the URL. A path that you navigate with is matched against route paths, level
by level: `orders/42` matches `orders/:orderId`. A string is always such a path. It is never a route id:
`router.load('order')` looks for a route with the route path `order`, finds none, and fails, although a route
has that route id. A development build tells you both ways to write what you meant.

The **route id** is a name for the route that does not appear in the URL. You navigate to a route by its route id
with `route`, and give the values for the parameters of its route path in `params`:

```html
<a load="route: order; params.bind: { orderId: 42 }">Order 42</a>    <!-- /orders/42 -->
```

```typescript
this.router.load({ route: 'order', params: { orderId: '42' } });     // /orders/42
```

The router writes the URL from the route path of that route, so the link and the call keep working when you
change the route path. The values end up in the URL as text, and in TypeScript `params` is typed with string
values. A value in `params` that no parameter of the route path takes goes into the query:
`{ route: 'order', params: { orderId: '42', tab: 'notes' } }` opens `/orders/42?tab=notes`. A value that the route
path needs and `params` does not have is an error.

`route` also takes the component of the route in place of its route id:

```typescript
this.router.load({ route: OrderLayout, params: { orderId: '42' } }); // /orders/42
```

`route` takes nothing else. A path there is an error: write a path as a string, or as `{ path: 'orders/:orderId',
params: { orderId: '42' } }` when you want its parameters filled from values. (Without `params`, the path of such an
object is taken as it is written, like a string: `:orderId` would be the value.)

A route id with `../` before it is a form of earlier versions. It still works, and a development build warns
about it ([AUR3418](../developer-guides/error-messages/router/aur3418.md)): write the route id alone.

A path has no other syntax. In the path part of a string, the characters `+ @ ( ) ! , ; ' ~ & =` have no meaning: `a+b`, `x@y` and `f(1)` are ordinary path segments. Where a path with `+` between two names, with `@name` at the end of a segment, or with `(key=value)` matches no route, a development build warns ([AUR3414](../developer-guides/error-messages/router/aur3414.md)) and names what to write instead.

For a route id or a component in `route`, with its parameters, see [Using the `load` custom attribute](./navigating.md#using-the-load-custom-attribute). To fill several viewports in one navigation, see [Sibling viewports](./viewports.md#sibling-viewports).

The legacy URL syntax, in which some of these characters name viewports and hold the values of parameters, is supported for URLs, not for strings in templates or code. The router reads it when you register `LegacyUrlSyntax`: see [Legacy URL syntax](./router-configuration.md#legacy-url-syntax).

{% hint style="info" %}
**Forms of earlier versions.** Write the form on the right in place of the one on the left. The [migration guide](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md) has the details.

| Earlier form | Write instead |
|--------------|---------------|
| A route id as a string: `load="order"`, `router.load('order')` | `load="route: order"`, `{ route: 'order' }`, with the values in `params` |
| A path in `route`: `load="route: orders/42"` | The path as a string: `load="orders/42"` |
| `load="route: ../order"` | `load="route: order"`. The form with `../` still works, and a development build warns ([AUR3418](../developer-guides/error-messages/router/aur3418.md)) |
| `a+b` | An array: `load.bind="['a', 'b']"`, `router.load(['a', 'b'])` |
| `a@side` | `viewport: 'side'` on the route, or `{ path: 'a', viewport: 'side' }` |
| `a(id=42)`, where `a` is a route id | `{ route: 'a', params: { id: '42' } }` |
| `a/(b+c)` | `{ route: 'a', children: [{ route: 'b' }, { route: 'c' }] }` |
| A URL that an earlier version wrote, such as `/a@side` or `/a+b` | Register `LegacyUrlSyntax`: see [Legacy URL syntax](./router-configuration.md#legacy-url-syntax) |
{% endhint %}

## Parameter patterns

Patterns such as `:id`, `:id?` and `*rest`, and constraints on them, belong to the route path in a route configuration. A path that you navigate with holds values, not patterns: for a route with the route path `products/:id`, you write `products/42`. To fill the parameters from values, write the route path in an object with `params`, as shown in [What a path is not](#what-a-path-is-not).

See [`path` and parameters](./configuring-routes.md#path-and-parameters) for required, optional, wildcard, and constrained parameters.

## Tips and Best Practices

1. **Use route ids for complex paths**: Instead of hardcoding paths, use route ids with the `load` attribute. For a route configured as `{ id: 'product-detail', path: 'products/:id', component: ProductDetail }`:
   ```html
   <a load="route: product-detail; params.bind: { id: item.id }">View</a>
   ```

2. **Prefer object syntax for dynamic navigation**: It's more readable and type-safe:
   ```typescript
   router.load({ route: ProductDetail, params: { id } });
   ```

3. **Use relative navigation in nested routes**: Keeps child routes decoupled from parents. With the `IContextRouter` of a page:
   ```typescript
   this.router.load('../settings');
   ```

4. **Validate parameters in `canLoad`**: Don't rely solely on path constraints. `'not-found'` below is `/not-found` wherever the component is loaded, because a string that a guard returns starts at the root (see [Where a path starts](#where-a-path-starts)):
   ```typescript
   canLoad(params) {
     if (!params.id || isNaN(Number(params.id))) {
       return 'not-found';
     }
     return true;
   }
   ```
