---
description: Learn to navigate from one view to another using the Aurelia router, including declarative and programmatic navigation patterns.
---

# Navigating

Aurelia's router provides multiple ways to navigate between routes in your application. This section covers all navigation methods from simple links to complex programmatic navigation patterns.

## Path syntax

Before diving into the navigation methods, here is an overview of the path syntax supported by the router.
The syntax is similar to file-system navigation.

- `/path`: This represents an absolute path from the root of the application.
- `path`, `./path`: These represent a child route of the component that owns the path.
- `../path`, or `../../path`: These represent a route above that component ([Navigate in current and ancestor routing context](#navigate-in-current-and-ancestor-routing-context)).
- `.`, `./`: These represent the route of that component itself. In code, `""` means the same; in a template, write `./`.
- `?page=2`: A string that starts with `?` names no route. It keeps the page that is open and replaces its query.
- `#section`: In history mode (the default), a string that starts with `#` keeps the page and its query, and sets the fragment. In hash mode the router keeps its path behind the `#` of the URL, so a string that starts with `#` is a path there and not a fragment.

A path that starts with `/` starts at the root of your application, wherever you write it.

Every other path is relative. A relative path starts at the component that owns it, never at the current URL.
Which component that is depends only on where the path is written:

| Where the path is written | The component that owns it |
|---------------------------|----------------------------|
| An `href` or `load` attribute | The routed component whose template has the link |
| A call on `IContextRouter` | The component that injected it |
| A call that passes the `context` [navigation option](#using-navigation-options) | The component that you pass |
| A call on `IRouter` without `context` | The root component, so `router.load('reports')` is the same as `router.load('/reports')` |

A custom element that no route loads, such as a menu that a layout uses in its template, owns nothing. Its links,
and an `IContextRouter` that it injects, belong to the routed component that it sits in, or to the root component
when there is none.

A string is always a path. It is never a route id, and `+`, `@`, `(` and `)` are ordinary characters in it.
To navigate to a route by its route id, use `route` ([Navigate by route id](#navigate-by-route-id)).

A bare name such as `path` is a child route of the component that owns it.
A routed component that has no child routes of its own reaches a sibling route with `../path`.
In a page, a routed component that has no child routes and no `<au-viewport>`, a path such as `path` or `./path` names no route: a call is rejected with [AUR3401](../developer-guides/error-messages/router/aur3401.md), a link logs that error when it is clicked, and no `fallback` is asked for it, also where a component above the page configures one.

The [Path syntax](./route-expression-syntax.md) page describes these rules in detail.

## Navigation Methods Overview

The router offers three primary navigation approaches:

1. **Declarative Navigation**:
   - `href` custom attribute - Natural anchor tag navigation
   - `load` custom attribute - The same paths, plus route ids, parameters, bound instructions and active state
   - Both attributes give a string the same meaning: it is a path

2. **Programmatic Navigation**:
   - `IContextRouter.load()` method - Navigation from a component; a path in your code means what the same path means in the component's template
   - `IRouter.load()` method - Navigation from the root component and from code that belongs to no component, such as a service; a relative path starts at the root
   - Navigation with options (query params, fragments, context, etc.)

3. **Path Generation**:
   - Generate URLs for routes without navigating
   - Useful for conditional navigation and dynamic link building

Choose the method that best fits your use case:

| Use Case | Best Method | Example |
|----------|-------------|---------|
| Simple navigation links | `href` | `<a href="about">About</a>` |
| Links with parameters | `load` with params | `<a load="route: user; params.bind: { id: userId }">User</a>` |
| Navigation from a component | `IContextRouter.load()` | `contextRouter.load('settings')` |
| Navigation from a service | `IRouter.load()` | `router.load('/users/42')` |
| Navigation with query params | `load()` with options | `router.load('/search', { queryParams: { q: 'term' } })` |
| Dynamic link generation | `router.generatePath()` | `const url = await router.generatePath({ route: 'user', params: { id: userId } })` |

## Using the `href` custom attribute

You can use the `href` custom attribute with an `a` (anchor) tag, with a string value.
The router reads the string as a [path](#path-syntax).
When the users click this link, the router performs the navigation.
This can be seen in action in the live example below.

{% embed url="https://stackblitz.com/edit/router-lite-getting-started?ctl=1&embed=1&file=src/main.ts" %}

The example shows that there are two configured routes, `home` and `about`, and in markup there are two anchor tags that points to these routes.
Clicking those links the users can navigate to the desired components, as it is expected.

{% tabs %}
{% tab title="my-app.html" %}
```html
<nav>
  <a href="home">Home</a>
  <a href="about">About</a>
</nav>

<au-viewport></au-viewport>
```
{% endtab %}
{% tab title="my-app.ts" %}
```ts
import { route } from '@aurelia/router';
import { Home } from './home';
import { About } from './about';

@route({
  routes: [
    {
      path: ['', 'home'],
      component: Home,
    },
    {
      path: 'about',
      component: About,
    },
  ],
})
export class MyApp {}
```
{% endtab %}
{% endtabs %}

You can also use the parameterized routes with the `href` attribute, exactly the same way.
To this end, you need to put the parameter value in the path itself and use the parameterized path in the `href` attribute.
This is shown in the example below.

{% embed url="https://stackblitz.com/edit/router-lite-href-with-bound-parameter?ctl=1&embed=1&file=src/my-app.ts" %}

The example shows two configured routes; one with an optional parameter.
The markup has three anchor tags as follows:

{% tabs %}
{% tab title="my-app.html" %}
```html
<nav>
  <a href="home">Home</a>
  <a href="about">About</a>
  <a href="about/42">About/42</a>
</nav>

<au-viewport></au-viewport>
```
{% endtab %}
{% tab title="my-app.ts" %}
```ts
import { route } from '@aurelia/router';
import { Home } from './home';
import { About } from './about';

@route({
  routes: [
    {
      path: ['', 'home'],
      component: Home,
    },
    {
      path: ['about/:id?'],
      component: About,
    },
  ],
})
export class MyApp {}
```
{% endtab %}
{% endtabs %}

The last `href` attribute is an example of a parameterized route.

A string in `href` is a path, never a route id, and `href` has no `params` property; to name a route by its route id with parameters, use the [`load` attribute](#using-the-load-custom-attribute).

The router renders the resolved path on the anchor as an absolute URL in its `href`, and brings it up to date after each navigation that completes.

### Navigate in current and ancestor routing context

A relative path in an `href` starts at the component that owns the link, the routed component whose template has the link; that is, a bare name names one of the child routes of that component.
This is shown in the example below.

{% embed url="https://stackblitz.com/edit/router-lite-hierarchical-viewport-2mcxwj?ctl=1&embed=1&file=src/main.ts" %}

{% tabs %}
{% tab title="my-app.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';
import { ChildOne } from './child1';
import { ChildTwo } from './child2';
import template from './my-app.html?raw';
import { NotFound } from './not-found';

@route({
  routes: [
    {
      path: ['', 'c1'],
      component: ChildOne,
    },
    {
      path: 'c2',
      component: ChildTwo,
    },
    {
      path: 'not-found',
      component: NotFound,
    },
  ],
  fallback: 'not-found',
})
@customElement({ name: 'my-app', template })
export class MyApp {}
```
{% endtab %}
{% tab title="child1.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@customElement({ name: 'gc-11', template: 'gc11' })
class GrandChildOneOne {}

@customElement({ name: 'gc-12', template: 'gc12' })
class GrandChildOneTwo {}

@route({
  routes: [
    { id: 'r1', path: ['', 'gc11'], component: GrandChildOneOne },
    { id: 'r2', path: 'gc12', component: GrandChildOneTwo },
  ],
})
@customElement({
  name: 'c-one',
  template: `c1 <br>
  <nav>
    <a href="gc11">gc11</a>
    <a href="gc12">gc12</a>
    <a href="c2">c2 (doesn't work)</a>
    <a href="../c2">../c2 (works)</a>
  </nav>
  <br>
  <au-viewport></au-viewport>`,
})
export class ChildOne {}
```
{% endtab %}
{% tab title="child2.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@customElement({ name: 'gc-21', template: 'gc21' })
class GrandChildTwoOne {}

@customElement({ name: 'gc-22', template: 'gc22' })
class GrandChildTwoTwo {}

@route({
  routes: [
    { id: 'r1', path: ['', 'gc21'], component: GrandChildTwoOne },
    { id: 'r2', path: 'gc22', component: GrandChildTwoTwo },
  ],
})
@customElement({
  name: 'c-two',
  template: `c2 <br>
  <nav>
    <a href="gc21">gc21</a>
    <a href="gc22">gc22</a>
    <a href="c1">c1 (doesn't work)</a>
    <a href="../c1">../c1 (works)</a>
  </nav>
  <br>
  <au-viewport></au-viewport>`,
})
export class ChildTwo {}
```
{% endtab %}
{% endtabs %}

In the example, the root component has two child-routes (`c1`, `c2`) and every child component in turn has 2 child-routes (`gc11`, and `gc12` and `gc21`, and `gc22` respectively) of their own.
In this case, any `href` pointing to a child route of the component that owns it works as expected.
Note that the links use the route paths (`gc11`, `gc12`) and not the route ids (`r1`, `r2`): a string is never a route id.
However, when an `href`, like below (refer `child1.ts`), is used to navigate from one child component to another child component, it does not work, because `c2` is not a child route of `c-one`.

```html
 <a href="c2">c2 (doesn't work)</a>
```

A click on it shows the fallback of the root component, `not-found`, inside `c-one`, and a development build warns about it ([AUR3410](../developer-guides/error-messages/router/aur3410.md)) and names the path that works, `../c2`.

In such cases, the `../` prefix makes such navigation possible.

```html
<a href="../c2">../c2 (works)</a>
```

Each `../` at the start goes up one level before the lookup begins; here it reaches the root component, where `c2` is configured.
A level counts once, however many segments its route has in the URL.
The prefix can also be used multiple times to point to any ancestor routing context.
At the root, a further `../` changes nothing.
A path that starts with `/` starts at the root ([Path syntax](#path-syntax)), so `<a href="/c2">` works from any component.

The components `gc-11` and `gc-12` have no child routes of their own.
A link from `gc-11` to its sibling `gc-12` starts with `../` as well.
A bare `<a href="gc12">` in the template of `gc-11` is looked up among the child routes of `gc-11`, which has none and no `<au-viewport>`: a click on it keeps the page and logs [AUR3401](../developer-guides/error-messages/router/aur3401.md).
The fallback of the root component is not asked for it, so the click does not show `not-found`, as the link to `c2` in `c-one` does.
In a development build the message names the path that works: `from 'gc-11' that route is '../gc12'`.

```html
<!-- in the template of gc-11 -->
<a href="../gc12">../gc12</a>
```

The link goes up one level to `c-one`, where `gc12` is configured.

### Bypassing the `href` custom attribute

By default the router enables usage of the `href` custom attribute, as that ensures that the router handles the routing instructions by default.
There might be cases, where you want to avoid that.
If you want the router to leave every `href` in the application to the browser, set the [`useHref` configuration option](./router-configuration.md#enable-or-disable-the-usage-of-the-href-custom-attribute-using-usehref) to `false`.
Each `href` then stays as written, and the router does not handle clicks on it. Links with `load` are not affected.

To disable/bypass the default handling of router for any particular `href` attribute, you can avail couple of different ways as per your need and convenience.

- Point the `href` to an absolute or protocol URL such as `https://`, `mailto:`, `tel:`, `ftp:`, or a protocol-relative value like `//cdn.example.com`. The router automatically treats any value that the [`URL`](https://developer.mozilla.org/docs/Web/API/URL/URL) constructor can parse without a base as external, including custom schemes such as `myapp:deep-link`.
- Using `external` or `data-external` attribute on the `a` tag for any other cases that should bypass the router.
- Using a non-null value for the `target`, other than the current window name, or `_self`.
- Using the `download` attribute.

With `target` and with `download` the router leaves the click to the browser. It still resolves the value of the `href` as a route, so a link to a file on the server also needs `external`.

An `a` element with the `load` attribute is left to the browser as well when it has `download`, or a `target` that opens another window or tab. An empty `target`, `_self` and the name of the current window stay with the router, and so do `_top` and `_parent` unless the application runs in a frame. For both attributes `target` and `download` are read from the markup of the link.

Other than that, when clicking the link if either of the `alt`, `ctrl`, `shift`, `meta` key is pressed, the router ignores the routing instruction and the default handling of clicking a link takes place.

Following example demonstrate these options.

{% embed url="https://stackblitz.com/edit/router-lite-bypassing-href?ctl=1&embed=1&file=src/my-app.html" %}

## Using the `load` custom attribute

The `load` custom attribute reads a string as the `href` attribute does: it is a path that starts at the component that owns the link.
Like `href`, it renders the resolved URL on the element.
On top of that, `load` supports what a plain string cannot express: navigating by [route id](#navigate-by-route-id), binding the [route parameters](#binding-the-route-params) as an object, binding objects, arrays and [classes](#using-the-route-view-model-class-as-route), and reporting the [`active` status](#active-status) of the link.

Before starting the discussion on the features supported exclusively by the `load` attribute, let us quickly review the following example of using paths with the `load` attribute.

{% embed url="https://stackblitz.com/edit/router-lite-load-string-instructions?ctl=1&embed=1&file=src/my-app.html" %}

The example shows various instances of `load` attribute with paths.
A string is a single path; to fill sibling viewports, bind an array.

```html
<!-- my-app.html -->
<!-- paths pointing to individual routes -->
<a load="c1">C1</a>
<a load="c2">C2</a>
<!-- bound arrays involving sibling viewports (named vp1 and vp2) -->
<a load.bind="['c1', 'c2']">C1 and C2</a>
<a load.bind="[{ path: 'c1', viewport: 'vp2' }, { path: 'c2', viewport: 'vp1' }]">C1 in vp2 and C2 in vp1</a>

<!-- child1 -->
<!-- path pointing to parent routing context -->
<a load="../c2">../c2</a>
```

A click on a link with an array loads every route of the array.
By default, its `href` leads only to the first of them (`/c1` here), and a development build warns about that ([AUR3411](../developer-guides/error-messages/router/aur3411.md)).
With [`LegacyUrlSyntax`](./router-configuration.md#legacy-url-syntax) registered, the `href` names all of them, joined with `+` (`/c1+c2`), and nothing is logged.
[Targeting viewports](#targeting-viewports) has more on arrays.

The following sections discuss the various other ways routing instruction can be used with the `load` attribute.

### Navigate by route id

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

#### Where a route id is looked up

A route id is looked up among the routes of the component that owns the link or the call, then among the routes
of each component above it, nearest first. So a page reaches a route of its layout, and a route of the root, by
the route id alone:

```typescript
// In OrderItems, a page of OrderLayout
this.router.load({ route: 'invoice' });                              // /orders/42/invoice, a route of OrderLayout
this.router.load({ route: 'order', params: { orderId: '7' } });      // /orders/7, a route of the root
```

Where two levels have a route with the same route id, the nearer one is found.

The lookup goes up and never down or sideways. A route elsewhere in the application is reached by a path, or
through a route that the lookup does find, with `children`:

```typescript
// In OrderItems: the invoice of another order
this.router.load({ route: 'order', params: { orderId: '7' }, children: [{ route: 'invoice' }] });   // /orders/7/invoice
```

`IRouter` is the router of the application, so a route id that you give to it without the `context` option is
looked up among the routes of the root component only.

#### A route without an id

A route that has no `id` is known by its first route path. In the routes above, `{ route: 'reports' }` finds the
route `reports`, and `{ route: 'items' }` finds the page of the layout. For `path: ['', 'dashboard']` the first
route path is the empty one, so `{ route: 'dashboard' }` finds nothing: give such a route an `id`, or navigate to
it by its path. The empty route path of the root is the path `/`: `<a load="/">` leads there from any component.

#### Errors

Each of these is an error:

- No route with that route id is found, also where `route` holds a path ([AUR3405](../developer-guides/error-messages/router/aur3405.md)). In a development build, the message lists the routing contexts that were searched, and says so where `route` holds a path.
- The component in which the route id is found gives it to more than one of its routes ([AUR3406](../developer-guides/error-messages/router/aur3406.md)).
- The route path needs a value that `params` does not have ([AUR3166](../developer-guides/error-messages/router/aur3166.md)).

A `load()` call with such an error returns a rejected promise, and the page that is shown stays.
A `fallback` does not catch a route id that is not found.

A link with such an error has no `href`, and a click on it does nothing.
The link logs the error once, when it binds; for a value that the route path needs, it does so only when it has no `params` at all.
A link whose `params` lacks that value, or gives `undefined` for it as it does while data loads, logs nothing, and it gets its `href` once the value is there.
For a link whose `params` lacks a key that the route path needs, and has a key that no parameter takes, a development build logs a warning that asks whether the key is misspelled.

### Binding the route-`params`

Using the bindable `params` property in the `load` custom attribute, you can bind the parameters for a parameterized route.
The complete URL is then constructed from the given route and the parameters.
When a bound value changes, the `href` follows: in the page of the route `products/:id`, a link `load="route: product; params.bind: { id: id + 1 }"`, where `id` is the page's own parameter as a number, has the `href` `/products/3` once the page shows product 2, also when the same component stays for the new parameter ([`transitionPlan: 'invoke-lifecycles'`](./transition-plans.md)).
Following is an example where the route id is used with bound parameters.

{% embed url="https://stackblitz.com/edit/router-lite-load-params?ctl=1&embed=1&file=src/my-app.html" %}

The example above configures a route as follows.
The route id is then used in the markup with the bound `params`, as shown in the example below.

{% tabs %}
{% tab title="my-app.ts" %}
```typescript
import { route } from '@aurelia/router';
import { ChildTwo } from './child2';

@route({
  routes: [
    {
      id: 'r2',
      path: ['c2/:p1/foo/:p2?', 'c2/:p1/foo/:p2/bar/:p3'],
      component: ChildTwo,
    },
  ],
})
export class MyApp {}
```
{% endtab %}
{% tab title="my-app.html" %}
```html
<!-- constructed path: /c2/1/foo -->
<a load="route: r2; params.bind: {p1: 1};">C2 {p1: 1}</a>

<!-- constructed path: /c2/2/foo/3 -->
<a load="route: r2; params.bind: {p1: 2, p2: 3};">C2 {p1: 2, p2: 3}</a>

<!-- constructed path: /c2/4/foo?p3=5 -->
<a load="route: r2; params.bind: {p1: 4, p3: 5};">C2 {p1: 4, p3: 5}</a>

<!-- constructed path: /c2/6/foo/7/bar/8 -->
<a load="route: r2; params.bind: {p1: 6, p2: 7, p3: 8};">C2 {p1: 6, p2: 7, p3: 8}</a>

<!-- constructed path: /c2/9/foo/10/bar/11?p4=awesome&p5=possum -->
<a load="route: r2; params.bind: {p1: 9, p2: 10, p3: 11, p4: 'awesome', p5: 'possum'};">C2 {p1: 9, p2: 10, p3: 11, p4: 'awesome', p5: 'possum'}</a>

<au-viewport></au-viewport>
```
{% endtab %}
{% endtabs %}

An important thing to note here is how the URL paths are constructed for each URL.
Based on the given set of parameters, a route path is selected from the route paths of the route, that maximizes the number of matched parameters at the same time meeting the parameter constraints.

For example, the third instance (params: `{p1: 4, p3: 5}`) creates the path `/c2/4/foo?p3=5` (an instance of the route path `'c2/:p1/foo/:p2?'`) even though a route path with `:p3` is configured.
This happens because the bound parameters-object is missing the `p2` required parameter in the route path `'c2/:p1/foo/:p2/bar/:p3'`.
Therefore, it constructs the path using the route path `'c2/:p1/foo/:p2?'` instead.

In other case, the fourth instance provides a value for `p2` as well as a value for `p3` that results in the construction of path `/c2/6/foo/7/bar/8` (an instance of the route path `'c2/:p1/foo/:p2/bar/:p3'`).
This case also demonstrates the aspect of "maximization of parameter matching" while path construction.

One last point to note here is that when un-configured parameters are included in the `params` object, those are converted into query string.

### Binding to a different DOM attribute

The `load` custom attribute exposes an `attribute` bindable that defaults to `href`. Whatever attribute name you supply becomes the target for the generated URL, while routing still works because the `load` behavior listens for clicks on the host element rather than relying on `href`.

```html
<!-- Keep the generated URL on the button -->
<button load="route: settings; attribute: data-url">
  Open settings
</button>

<!-- Expose the resolved path for analytics -->
<button load="route: reports; params.bind: { year: selectedYear }; attribute: data-route">
  View report
</button>
```

When these elements bind, the router sets `data-url` on the first button and `data-route` on the second to the resolved URL, such as `http://localhost/settings` and `http://localhost/reports/2024` for an application at `http://localhost/` with the route paths `settings` and `reports/:year`, where the second route has the route id `reports`. Because click handling is managed by `load`, you can still navigate with buttons, spans, or any element that makes sense for your UI, and the `active.bind` flag remains available no matter which attribute you choose.

### Using the route view-model class as `route`

The bindable `route` property in the `load` attribute supports binding a class instead of a route id.
The following example demonstrates [the `params`-example](#binding-the-route-params) using the classes (`child1`, `child2`) directly, instead of using the route id.

```typescript
// my-app.ts
import { route } from '@aurelia/router';
import { ChildOne } from './child1';
import { ChildTwo } from './child2';

@route({
  routes: [
    {
      path: ['', 'c1'],
      component: ChildOne,
    },
    {
      path: ['c2/:p1/foo/:p2?', 'c2/:p1/foo/:p2/bar/:p3'],
      component: ChildTwo,
    },
  ],
})
export class MyApp {
  private readonly child1: typeof ChildOne = ChildOne;
  private readonly child2: typeof ChildTwo = ChildTwo;
}
```

```html
<!-- my-app.html -->
<a load="route.bind: child1">C1</a>
<a load="route.bind: child2; params.bind: {p1: 1};">C2 {p1: 1}</a>
<a load="route.bind: child2; params.bind: {p1: 2, p2: 3};">C2 {p1: 2, p2: 3}</a>
<a load="route.bind: child2; params.bind: {p1: 4, p3: 5};">C2 {p1: 4, p3: 5}</a>
<a load="route.bind: child2; params.bind: {p1: 6, p2: 7, p3: 8};">C2 {p1: 6, p2: 7, p3: 8}</a>
<a load="route.bind: child2; params.bind: {p1: 9, p2: 10, p3: 11, p4: 'awesome', p5: 'possum'};">C2 {p1: 9, p2: 10, p3: 11, p4: 'awesome', p5: 'possum'}</a>

<au-viewport></au-viewport>
```

You can see this in action below.

{% embed url="https://stackblitz.com/edit/router-lite-load-params-u8lfjw?ctl=1&embed=1&file=src/my-app.ts" %}

A class can name a route whose component is loaded on demand (`component: () => import('./reports')`). To find the route of such a class, the link loads the modules of the routes that are loaded on demand when it binds, and the page that has the link waits for them. Until then the link has no `href`; once the route is known, the link receives its URL and updates its active state. Resolving the link does not navigate.

If the module of the class's route does not load, the navigation to the page that binds the link fails; where that is the root component, the application does not start. A failure after a bound value changes is logged as an error and leaves the link without an `href`. To build links without loading modules, use route ids or paths.

Below a route whose component is loaded on demand, the routes of that component are not known when the `href` is written. Take a link `load.bind="{ route: 'reports-id', children: ['details'] }"`, where `reports-id` is the route id of the route `reports` and `details` is the route id of its child route `info` (a string in `children` is a route id). Its `href` is written from the strings as they are, `/reports/details`, while a click looks the route id up and opens `/reports/info`. For such a link, write a path: `load="reports/info"`.

### Targeting viewports

To fill [sibling viewports](./viewports.md#sibling-viewports) from one link, bind an array to `load`.
An element of the array is a path, an object with a path, `{ path, viewport }`, or an object with a route id, `{ route, params, viewport }`.
The `viewport` property names the viewport to load into; when it is omitted, the router uses the first available viewport.

{% tabs %}
{% tab title="my-app.ts" %}
```typescript
import { route } from '@aurelia/router';
import { Product } from './product';
import { Products } from './products';

@route({
  routes: [
    { id: 'products', path: 'products', component: Products },
    { id: 'details', path: 'details/:id', component: Product },
  ],
})
export class MyApp {
  private readonly productId: number = 42;
}
```
{% endtab %}
{% tab title="my-app.html" %}
```html
<!-- objects with a path -->
<a load.bind="[{ path: 'products', viewport: 'list' }, { path: 'details/' + productId, viewport: 'details' }]">
  Products and details
</a>

<!-- objects with a route id -->
<a load.bind="[{ route: 'products', viewport: 'list' }, { route: 'details', params: { id: productId }, viewport: 'details' }]">
  Products and details
</a>

<au-viewport name="list"></au-viewport>
<au-viewport name="details"></au-viewport>
```
{% endtab %}
{% endtabs %}

A click on either link shows the products in `list` and product 42 in `details`.
The URL that the router writes is a plain path, and a plain path names at most one of the components that are loaded side by side in sibling viewports: both links have the `href` `/products`, and the URL after the click is `/products`.
What the URL leaves out is lost after a reload, in a bookmark, or when the user goes back, and a development build warns about it once ([AUR3407](../developer-guides/error-messages/router/aur3407.md)).
[Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url) explains what the URL carries and how to restore every viewport from it.

### Customize the routing context

Like the `href` attribute, the `load` attribute reads what it is given from the component that owns the link.
A path starts at that component, as in [Navigate in current and ancestor routing context](#navigate-in-current-and-ancestor-routing-context), and a [route id](#navigate-by-route-id) is looked up among the routes of that component first, then among those of each component above it.
The following example shows this where the root component has two child routes with the route ids `r1` and `r2` (for the route paths `c1` and `c2`), and the child components in turn define their own child routes with the same route ids.
The `load` attributes use the route ids (`load="route: r2"`).
The same route id exists at two levels, and the nearer one is found: a link in a child component reaches the `r2` of that child, and a link in the root component reaches the `r2` of the root.

{% embed url="https://stackblitz.com/edit/router-lite-load-current-context?ctl=1&embed=1&file=src/my-app.ts" %}

To start the lookup elsewhere, bind the `context` property of the `load` custom attribute explicitly.
To this end, you need to bind the instance of `IRouteContext` at which the lookup should start.
The most straightforward way to select a parent routing context is to use the `parent` property of the `IRouteContext`.
The current `IRouteContext` can be injected using the `resolve(IRouteContext)`.
Then one can use `context.parent`, `context.parent?.parent` etc. to select an ancestor context.

```typescript
import { resolve } from '@aurelia/kernel';
import { IRouteContext } from '@aurelia/router';

export class ChildOne {
  private readonly parentCtx: IRouteContext = resolve(IRouteContext).parent;
}
```
Such ancestor context can then be used to bind the `context` property of the `load` attribute as follows.

```html
<a load="route: r2; context.bind: parentCtx">c2</a>
```

The following live example demonstrate this behavior.

{% embed url="https://stackblitz.com/edit/router-lite-load-parent-context?ctl=1&embed=1&file=src/child1.ts" %}

Note that the `ChildOne` defines a route with the route id `r2` of its own, and without the bound `context` the link reaches that route, because the nearer route id is found.
Specifying the `context` explicitly makes the lookup start in the parent routing context, where it finds the `r2` of the root component.

Using the `IRouteContext#parent` path to select the root routing context is somewhat cumbersome when you intend to target the root routing context.
For convenience, the router supports binding `null` to the `context` property which instructs the router to perform the navigation in the root routing context.

```html
<a load="route: r2; context.bind: null">Go to root c2</a>
```

This is shown in the following example.

{% embed url="https://stackblitz.com/edit/router-lite-load-nullroot-context?ctl=1&embed=1&file=src/child1.ts" %}

With a path, the `../` prefix selects the ancestor routing context, and no `context` is needed.
The following code snippet shows the path that leads from `ChildOne` to the same `c2` route of the root component.


```html
<a load="../c2">c2</a>
```


### `active` status

When using the `load` attribute, you can also leverage the bindable `active` property, which is `true` while the link is active.

A link with the `load` attribute is active while the routes that its target names are shown, with the values
that the target has for their parameters. The `href` attribute does not track this: use `load` for a link that
shows where the user is.

The target of a link is read as the link itself is read, from the component that owns it. A path names one route
for each level that it crosses, and all of them have to be shown. What is shown below the last of them does not
matter, so a link to a layout is active on every page of that layout.

In the following example, when a link is clicked and thereby the route is activated, the `active*` properties are bound from the views to `true` and thereby applying the `.active`-CSS-class on the `a` tags.

```html
<style>
  a.active {
    font-weight: bolder;
  }
</style>

<nav>
  <a
    load="route: foo; params.bind: { id: 1 }; active.bind: active1"
    active.class="active1"
    >foo/1</a
  >
  <a load="path: foo/2; active.bind: active2" active.class="active2">foo/2</a>
</nav>

<au-viewport></au-viewport>
```

The first link names the route by its route id and binds the parameter.
The second link is a path: `path` is the default property of the `load` attribute, and it is written out here because the attribute binds `active` as well.
The route with the route id `foo` has the route path `foo/:id`, so both links lead to the same route with different values, and at most one of them is active at a time.

This can also be seen in the live example below.

{% embed url="https://stackblitz.com/edit/router-lite-load-active?ctl=1&embed=1&file=src/my-app.html" %}

The routes of [Navigate by route id](#navigate-by-route-id) show the rule in more cases.
With the routes above, these are the links that are active at each URL:

| Link | Written in | `/orders/42/items` | `/orders/42` | `/orders/43/items` | `/reports` |
|------|------------|--------------------|--------------|--------------------|------------|
| `load="orders/42"` | `MyApp` | active | active | | |
| `load="orders/42/items"` | `MyApp` | active | | | |
| `load="route: order; params.bind: { orderId: 42 }"` | `MyApp` | active | active | | |
| `load="reports"` | `MyApp` | | | | active |
| `load="items"` | `OrderLayout` | active | | active | |
| `load="./"` | `OrderLayout` | | active | | |

- `orders/42` names the route `orders/:orderId` with the value 42. It is active on the summary and on the items of
  order 42, and not on order 43.
- `items` in the layout is relative to the layout, so it is active for whichever order the layout shows.
- `./` in the layout is the child route with the empty route path, the summary. It is active while the summary
  is shown, and not on the other pages of the layout.

A route with several route paths is one route. `{ path: ['', 'summary'], ... }` is shown at `/orders/42` and at
`/orders/42/summary`, and a link to either route path is active at both. A link by the route id of such a
route leads to its first route path, and is active only while the page was opened by that route path: with
`id: 'summary'` on the route, `load="route: summary"` is active at `/orders/42` and not at `/orders/42/summary`.

The query and the fragment of a path do not count: `load="reports?year=2024"` is active at `/reports`, with any
query. A link whose target is only a query is the exception, because the query is all that it names:
`load="?page=2"` is active while the query of the page is exactly `page=2`, and not at `?page=2&sort=name`.

`isActive` of `IContextRouter` answers the same question in code, from the component that injected it:

```typescript
// In OrderItems, while /orders/42/items is shown
this.router.isActive('../invoice');                                  // false
this.router.isActive({ route: 'order', params: { orderId: '42' } }); // true
```


{% hint style="info" %}
Note that the [navigation model](./navigation-model.md) also offers a [`isActive` property](./navigation-model.md#using-the-isactive-property).
{% endhint %}

### "active" CSS class

The `active` bindable can be used for other purposes, other than adding CSS classes to the element.
However, if that's what you need mostly the `active` property for, you may choose to configure the [`activeClass` property](./router-configuration.md#configure-active-class) in the router configuration.
When configured, the `load` custom attribute will add that configured class to the element when the associated routing instruction is active.

## Using the Router API

Along with the custom attributes on the markup-side, the router also offers the `load` method that can be used to perform navigation, with the complete capabilities of the JavaScript at your disposal.
Two routers provide this method.
They differ in the component that owns the call, that is, in where a relative path starts and where the lookup of a route id begins.

- `IContextRouter` is the router of a component. The component that injects it owns the calls on it, so it reads a path or a route id as a link in the template of that component does.
- `IRouter` belongs to no component. Without the `context` option, the root component owns the calls on it: a relative path starts at the root ([Path syntax](#path-syntax)).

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

Now you are ready to use the `load` method, with many supported overloads at your disposal.
These are outlined below.

### Use `IContextRouter` for context-aware navigation

The context router pairs the `IRouter` with the routing context of the component that injects it, so a call of `load()` behaves like `router.load(..., { context })` with that routing context, and relative paths such as `details/42` or `../summary` resolve as they do in the template of the component.

```ts
import { lazy, resolve } from '@aurelia/kernel';
import { IContextRouter } from '@aurelia/router';

export class MyCustomElement {
  // Inject IContextRouter in a component other than the root component.
  private readonly contextRouter = resolve(IContextRouter);

  async loadChild(id: string) {
    await this.contextRouter.load(`details/${id}`);
  }

  async activateSibling() {
    await this.contextRouter.load('../summary');
  }
}

export class MyApp {
  // In the root component, resolve IContextRouter lazily.
  private readonly getContextRouter = resolve(lazy(IContextRouter));

  async openSettings() {
    await this.getContextRouter().load('settings');
  }
}
```

The root component is created before its routing context, so `resolve(IContextRouter)` in it fails when the application starts ([AUR0012](../developer-guides/error-messages/0001-to-0023/aur0012.md)); with `lazy`, the router is resolved when you first call the function.
In the root component, `IRouter` is the simpler choice, because the root component owns the calls of both routers.
A custom element in the template of the root component can resolve `IContextRouter` directly.

### Using string instructions

The easiest way to use the `load` method is to use the paths directly.

```typescript
router.load('/c1')
router.load('/c2')
router.load('/c2/42')
```

A string means the same here as in the `href` and the `load` attribute: it is a path.
The `IRouter` resolves it from the root, and the leading `/` makes that explicit.
On an `IContextRouter`, a relative path resolves like a link in the template of the component.
This is also shown in the example below.

{% embed url="https://stackblitz.com/edit/router-lite-irouter-load-string-instructions?ctl=1&embed=1&file=src/my-app.html" %}

A string is a single path.
To load components into sibling viewports, use an array of paths.
The paths can be parameterized or non-parameterized.
To name the viewports, use `{ path, viewport }` objects.
All elements of an array are resolved in the same routing context; for the `IRouter` that is the root.

```typescript
router.load(['c1', 'c2']);
router.load(['c1', 'c2/21']);
router.load([{ path: 'c1', viewport: 'vp2' }, { path: 'c2', viewport: 'vp1' }]);
```

As for a link, the URL that the router writes names at most one of them ([Targeting viewports](#targeting-viewports)).
This is shown in the example below.

{% embed url="https://stackblitz.com/edit/router-lite-irouterload-array-of-paths-siblings?ctl=1&embed=1&file=src/my-app.html" %}

#### Choose the routing context for `router.load()`

Unlike `<a href>` or `<a load>`, the `IRouter` belongs to no component: calling `router.load()` resolves a relative path from the **root** routing context unless you pass a `context` navigation option.
A leading `../` stops at the root, so on the `IRouter` it has no effect: `router.load('../1')` is the same as `router.load('/1')`, and a development build warns about it for each such call ([AUR3415](../developer-guides/error-messages/router/aur3415.md)).
Declarative navigation behaves differently because a link belongs to the component whose template has it.

To make programmatic navigation behave the same way, inject `IContextRouter`.
This pattern keeps reusable routed components self-contained.

```typescript
import { resolve } from '@aurelia/kernel';
import { IContextRouter } from '@aurelia/router';

export class WizardStep {
  private readonly router = resolve(IContextRouter);

  async previousStep() {
    await this.router.load('../1');
  }

  async goToStep(stepNumber: number) {
    await this.router.load(`../${stepNumber}`);
  }
}
```

When you need to leave the surrounding routes altogether (for example leaving the wizard), use an absolute path.
It does not depend on where the component sits in the route tree.

```typescript
async exitWizard() {
  await this.router.load('/dashboard');
}
```

The [`context` navigation option](#using-navigation-options) gives a single call on `IRouter` the component that a path starts at: `router.load('../1', { context: this })` resolves the path from the routing context of the given view-model instance, and `context: null` selects the root.

### Using non-string routing instructions

The `load` method also support non-string routing instruction.

**Using custom elements**

You can use the custom element classes directly for which the routes have been configured.
Multiple custom element classes can be used in an array to target sibling viewports.

```typescript
router.load(ChildOne);
router.load([ChildOne, ChildTwo]);

router.load(GrandChildOneOne, { context: this });
```

This can be seen in action in the live example below.

{% embed url="https://stackblitz.com/edit/router-lite-irouterload-ce?ctl=1&embed=1&file=src/my-app.ts" %}

**Using custom element definitions**

You can use the custom element definitions for which routes have been configured.
Multiple definitions can be used in an array to target sibling viewports.

```typescript
import { CustomElement } from '@aurelia/runtime-html';

router.load(CustomElement.getDefinition(ChildOne));
router.load([
  CustomElement.getDefinition(ChildOne),
  CustomElement.getDefinition(ChildTwo)
]);

router.load(
  CustomElement.getDefinition(GrandChildOneOne),
  { context: this }
);
```

This can be seen in action in the live example below.

{% embed url="https://stackblitz.com/edit/router-lite-irouterload-ce-definition?ctl=1&embed=1&file=src/util.ts" %}

**Using a function to return the view-model class**

Similar to [route configuration](./configuring-routes.md#using-a-function-returning-the-class), for `load` you can use a function that returns a class as routing instruction.
This looks like as follows.

```typescript
router.load(() => ChildOne);
router.load([() => ChildOne, () => ChildTwo]);

router.load(() => GrandChildOneOne, { context: this });
```

This can be seen in action in the live example below.

{% embed url="https://stackblitz.com/edit/router-lite-irouterload-component-factory?ctl=1&embed=1&file=src/my-app.ts" %}

**Using `import()`**

Similar to [route configuration](./configuring-routes.md#using-inline-import), for `load` you can use an `import()` statement to import a module.
This looks like as follows.

```typescript
router.load(import('./child1'));          // uses the default or first non-default import
router.load([
  import('./child1'),
  import('./child2').then(m => m.Child2) // selective import
]);
```

This can be seen in action in the live example below.

{% embed url="https://stackblitz.com/edit/router-lite-irouterload-import?ctl=1&embed=1&file=src/child2.ts" %}

Note that because invoking the `import()` function returns a promise, you can also use a promise directly with the `load` function.

```typescript
router.load(Promise.resolve({ ChildOne }));
```

**Using a viewport instruction**

Any kind of routing instruction used for the `load` method is converted to a viewport instruction tree.
Therefore, you can also use a (partial) viewport instruction directly with the `load` method.
This offers maximum flexibility in terms of configuration, such as routing parameters, viewports, children etc.
A viewport instruction is one of two things.

- An object with a route id or a component, `{ route, params?, viewport?, children? }`. `route` is read as it is in the `load` attribute ([Navigate by route id](#navigate-by-route-id)). `component` is another name for `route`.
- An object with a path, `{ path, params?, viewport? }`, whose path is read as the same path in a string is.

Following are few examples, how the viewport instruction API can be used with `route`.

```typescript
// using a route id; the route is configured with the id 'c1'
router.load({ route: 'c1' });

// using a class
router.load({ route: ChildTwo });

// load sibling routes
router.load([
  // use custom element definition
  { route: CustomElement.getDefinition(ChildOne) },
  // use a function returning class
  { component: () => ChildTwo, params: { id: '42' } },
]);

// load sibling routes with nested children and parameters etc.
router.load([
  // using a route id
  {
    route: 'c1',
    children: [{ route: GrandChildOneTwo }],
    viewport: 'vp2',
  },
  // using import
  {
    component: import('./child2'),
    params: { id: '21' },
    children: [{ route: GrandChildTwoTwo }],
    viewport: 'vp1',
  },
]);
```

This can be seen in the example below.

{% embed url="https://stackblitz.com/edit/router-lite-irouterload-viewport-instruction?ctl=1&embed=1&file=src/my-app.ts" %}

For a route below the root, give the `IRouter` the chain with `children`.
With the routes of [Navigate by route id](#navigate-by-route-id):

```typescript
router.load({ route: 'order', params: { orderId: '42' }, children: [{ route: 'invoice' }] });   // /orders/42/invoice
```

An object with a path takes a `path` instead of a `route`.
The following call loads the path `c2/42` into the viewport named `vp1`.

```typescript
router.load({ path: 'c2/42', viewport: 'vp1' });
```

- With `params`, each `:name`, `:name?` and `*name` segment of the `path` is replaced by the value of the parameter with that name; for example, `{ path: 'c2/:id', params: { id: '42' } }` opens `/c2/42`. An optional parameter without a value is left out.
- A missing required parameter is an error ([AUR3166](../developer-guides/error-messages/router/aur3166.md)).
- Parameters that the `path` does not use go to the query string: `{ path: 'c2/:id', params: { id: '8', tab: 'notes' } }` opens `/c2/8?tab=notes`.
- The `path` starts where a string starts: `/`, `./` and `../` work as they do in a string.

### Using navigation options

Along with using the routing instructions, the `load` method allows you to specify different navigation options on a per-use basis.
One of those, the `context`, you have already seen in the examples in the previous sections.
This section describes other available options.

**`title`**

The `title` property lets you override the document title for a single navigation.
This looks like as follows.

```typescript
router.load(Home, { title: 'Some title' });
```

When no custom `buildTitle` is configured, defining `title` like this overrides the title that would otherwise be composed from route configuration title parts.
When a custom `buildTitle` is configured, the builder controls document title generation and can decide whether to use `transition.options.title`.
This can also be seen in the action below where a random title is generated every time.

{% embed url="https://stackblitz.com/edit/router-lite-load-nav-options-title?ctl=1&embed=1&file=src/my-app.ts" %}

**`titleSeparator`**

As the name suggests, this provides a configuration option to customize the separator for the [title parts](./configuring-routes.md#setting-the-title).
By default router uses a pipe between two spaces (`' | '`) as separator.
For example if the root component defines a title `'Aurelia'` and has a route `/home` with title `Home`, then the resulting title would be `Home | Aurelia` when navigating to the route `/home`.
Using this option, you can customize the separator.

```typescript
router.load(Home, { titleSeparator: '-' });
```

`titleSeparator` only affects the default route-tree title composition. It is ignored when `title` provides the document title override for a navigation or when `buildTitle` takes over title generation.

This can also be seen in the action below where a random title separator is selected every time.

{% embed url="https://stackblitz.com/edit/router-lite-load-nav-options-title-separator?ctl=1&embed=1&file=src/my-app.ts" %}

**`queryParams`**

This option lets you specify an object to be serialized to a query string.
This can be used as follows.

```typescript
// the generated URL: /home?foo=bar&fizz=buzz
router.load(
  '/home',
  {
    queryParams: {
      foo: 'bar',
      fizz: 'buzz',
    }
  }
);
```

This can be seen in the live example below.

{% embed url="https://stackblitz.com/edit/router-lite-load-nav-options-query?ctl=1&embed=1&file=src/my-app.ts" %}

To change only the query, use a query-only string. The examples use the routes of [Navigate by route id](#navigate-by-route-id).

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

**`fragment`**

Like the `queryParams`, using the `fragment` option, you can specify the hash fragment for the new URL.
This can be used as follows.

```typescript
// the generated URL: /home#foobar
router.load(
  '/home',
  {
    fragment: 'foobar'
  }
);
```

This can be seen in the live example below.

{% embed url="https://stackblitz.com/edit/router-lite-load-nav-options-query?ctl=1&embed=1&file=src/my-app.ts" %}

In history mode, a string that starts with `#` does the same for the fragment: `href="#totals"` keeps the page and
its query, and sets the fragment. A string with both, `?page=4#totals`, sets both.

In hash mode the router keeps its path behind the `#` of the URL, so a `#` in a string starts a path there and not
a fragment: `#totals` is the path `totals`, and so is what follows the `#` in `?page=4#totals`. A string that starts
with `?` and has no `#` works as in history mode.

A URL in hash mode has no fragment that the router reads back. The `fragment` navigation option writes one, as in `/#/users/42#top`, and when that URL is opened again, by a reload or by the Back button, the router reads `top` as a path and the navigation fails. Leave the fragment out in hash mode.

**`context`**

In a component, prefer the [`IContextRouter`](#use-icontextrouter-for-context-aware-navigation), which supplies the routing context of the component to every call.
The `context` option names the component that owns a single call.
As by default, the `load` method of the `IRouter` performs the navigation relative to root context, when navigating to child routes, the context needs to be specified.
This navigation option has also already been used in various examples previously.
Various types of values can be used for the `context`.

The easiest is to use the custom element **view model instance**.
If you are reading this documentation sequentially, then you already noticed this.
An example looks like as follows.

```typescript
router.load('child-route', { context: this });
```

Here is one of the previous example.
Take a look at the `child1.ts` or `child2.ts` that demonstrates this.

{% embed url="https://stackblitz.com/edit/router-lite-irouter-load-string-instructions?ctl=1&embed=1&file=src/child1.ts" %}


You can also use an **instance of `IRouteContext`** directly.
One way to grab the instance of `IRouteContext` is to inject it with `resolve(IRouteContext)`.
An example looks like as follows.

```typescript
import { resolve } from '@aurelia/kernel';
import { IRouteContext, IRouter, Params, route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@customElement({ name: 'gc-21', template: 'gc21' })
class GrandChildTwoOne {}

@customElement({ name: 'gc-22', template: 'gc22' })
class GrandChildTwoTwo {}

@route({
  routes: [
    { id: 'gc21', path: ['', 'gc21'], component: GrandChildTwoOne },
    { id: 'gc22', path: 'gc22', component: GrandChildTwoTwo },
  ],
})
@customElement({
  name: 'c-two',
  template: `c2 <br>
  id: \${id}
  <nav>
    <button click.trigger="load('gc21', true)">Go to gc21</button>
    <button click.trigger="load('gc22', true)">Go to gc22</button>
    <button click.trigger="load('c1')"        >Go to c1  </button>
  </nav>
  <br>
  <au-viewport></au-viewport>`,
})
export class ChildTwo {
  private id: string;
  private readonly router: IRouter = resolve(IRouter);
  // injected instance of IRouteContext
  private readonly context: IRouteContext = resolve(IRouteContext);

  private load(route: string, useCurrentContext: boolean = false) {
    void this.router.load(
      route,
      useCurrentContext
        ? {
            // use the injected IRouteContext as navigation context.
            context: this.context
          }
        : undefined
    );
  }
  public loading(params: Params) {
    this.id = params.id ?? 'NA';
  }
}
```

You can see this in action below.

{% embed url="https://stackblitz.com/edit/router-lite-irouterload-context-iroutecontext?ctl=1&embed=1&file=src/child2.ts" %}

Using a **custom element controller** instance is also supported to be used as a value for the `context` option.
An example looks as follows.

```typescript
import { resolve } from '@aurelia/kernel';
import { IRouter, route } from '@aurelia/router';
import {
  customElement,
  type ICustomElementController,
  type IHydratedCustomElementViewModel,
} from '@aurelia/runtime-html';

@customElement({ name: 'gc-11', template: 'gc11' })
class GrandChildOneOne {}

@customElement({ name: 'gc-12', template: 'gc12' })
class GrandChildOneTwo {}

@route({
  routes: [
    { id: 'gc11', path: ['', 'gc11'], component: GrandChildOneOne },
    { id: 'gc12', path: 'gc12', component: GrandChildOneTwo },
  ],
})
@customElement({
  name: 'c-one',
  template: `c1 <br>
  <nav>
    <button click.trigger="load('gc11', true)">Go to gc11</button>
    <button click.trigger="load('gc12', true)">Go to gc12</button>
    <button click.trigger="load('c2')"        >Go to c2  </button>
  </nav>
  <br>
  <au-viewport></au-viewport>`,
})
export class ChildOne implements IHydratedCustomElementViewModel {
  // set by aurelia pipeline
  public readonly $controller: ICustomElementController<this>;
  private readonly router: IRouter = resolve(IRouter);

  private load(route: string, useCurrentContext: boolean = false) {
    void this.router.load(
      route,
      useCurrentContext
        ? {
            // use the custom element controller as navigation context
            context: this.$controller
          }
        : undefined
    );
  }
}
```

You can see this in action below.

{% embed url="https://stackblitz.com/edit/router-lite-irouterload-context-controller?ctl=1&embed=1&file=src/child1.ts" %}

And lastly, you can use the **HTML element** as context.
Following is live example of this.

{% embed url="https://stackblitz.com/edit/router-lite-irouterload-context-element?ctl=1&embed=1&file=src/child1.ts" %}

**historyStrategy**

Using this navigation option, you can override the [configured history strategy](./router-configuration.md#configure-browser-history-strategy).
Let us consider the example where three routes `c1`, `c2`, and `c3` are configured with the `push` history strategy.
Let us also assume that the following navigation instructions have already taken place.

```typescript
router.load('/c1');
router.load('/c2');
```

After this, if we issue the following instruction,

```typescript
router.load('/c3', { historyStrategy: 'replace' })
```

then performing a `history.back()` should load the `c1` route, as the state for `c2` is replaced.

**transitionPlan**

Using this navigation option, you can override the [configured transition plan](./transition-plans.md) per routing instruction basis.
The following example demonstrates that even though the routes are configured with a specific transition plans, using the router API, the transition plans can be overridden.

```typescript
import { resolve } from '@aurelia/kernel';
import { IRouter, route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';
import { CeOne } from './ce-one';
import { CeTwo } from './ce-two';

@route({
  transitionPlan: 'replace',
  routes: [
    {
      id: 'ce1',
      path: ['ce1/:id'],
      component: CeOne,
      transitionPlan: 'invoke-lifecycles',
    },
    {
      id: 'ce2',
      path: ['ce2/:id'],
      component: CeTwo,
      transitionPlan: 'replace',
    },
  ],
})
@customElement({
  name: 'my-app',
  template: `
<button click.trigger="navigate('ce1/42')">ce1/42 (default: invoke lifecycles)</button><br>
<button click.trigger="navigate('ce1/43')">ce1/43 (default: invoke lifecycles)</button><br>
<button click.trigger="navigate('ce1/44', 'replace')">ce1/44 (override: replace)</button><br>
<br>

<button click.trigger="navigate('ce2/42')">ce2/42 (default: replace)</button><br>
<button click.trigger="navigate('ce2/43')">ce2/43 (default: replace)</button><br>
<button click.trigger="navigate('ce2/44', 'invoke-lifecycles')">ce2/44 (override: invoke lifecycles)</button><br>

<au-viewport></au-viewport>
`,
})
export class MyApp {
  private readonly router: IRouter = resolve(IRouter);
  private navigate(
    path: string,
    transitionPlan?: 'replace' | 'invoke-lifecycles'
  ) {
    void this.router.load(
      path,
      transitionPlan ? { transitionPlan } : undefined
    );
  }
}
```

This can be seen in action below.

{% embed url="https://stackblitz.com/edit/router-lite-transitionplan-nav-opt?ctl=1&embed=1&file=src/my-app.ts" %}

## Redirection and unknown paths

For completeness it needs to be briefly discussed that apart from the explicit navigation instruction, there can be need to redirect the user to a different route or handle unknown routes gracefully.
Other sections of the router documentation discusses these topics in detail.
Hence these topics aren't repeated here.
Please refer to the linked documentations for more details.

- [Redirection documentation](./configuring-routes.md#redirect-to-another-path)
- Fallback using the [route configuration](./configuring-routes.md#fallback-redirecting-the-unknown-path)
- Fallback using the [viewport attribute](./viewports.md#specify-a-fallback-component-for-a-viewport)

## Checking or using the current route while navigating

Sometimes, when navigating, you'll want to compare the route you're navigating to with the current one. This can help skip redundant navigations, read query parameters, or handle special cases. You can inject `ICurrentRoute` from `@aurelia/router` and compare it:

```typescript
import { IRouter, ICurrentRoute } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class MyApp {
  private readonly router = resolve(IRouter);
  private readonly currentRoute = resolve(ICurrentRoute);

  public navigateToAbout() {
    if (this.currentRoute.path === 'about') {
      console.log('Already on "about" page');
      return;
    }
    this.router.load('/about');
  }

  public logParams() {
    // For example, you might want the existing query:
    console.log('Query string is:', this.currentRoute.url.split('?')[1]);
  }
}
```

## Advanced Navigation Patterns

### Error Handling and Navigation Guards Integration

When using programmatic navigation, you should handle potential failures and integrate with navigation guards:

```typescript
import { IContextRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class UserManagementComponent {
  private readonly router = resolve(IContextRouter);

  async navigateToUser(userId: string) {
    try {
      // An absolute path does not depend on where this component sits in the route tree
      const success = await this.router.load(`/user/${userId}`);
      if (!success) {
        // Navigation was blocked by guards
        console.log('Navigation was blocked');
        this.showErrorMessage('Unable to access user profile');
      }
    } catch (error) {
      console.error('Navigation error:', error);
      this.router.load('/error');
    }
  }

  private showErrorMessage(message: string) {
    // Your error handling logic
  }
}
```

### Conditional Navigation with Permissions

```typescript
import { IRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class NavigationService {
  private readonly router = resolve(IRouter);

  async navigateWithPermissionCheck(route: string, requiredPermission: string) {
    if (!this.hasPermission(requiredPermission)) {
      await this.router.load('/unauthorized');
      return false;
    }

    try {
      return await this.router.load(route);
    } catch {
      await this.router.load('/error');
      return false;
    }
  }

  private hasPermission(permission: string): boolean {
    // Your permission checking logic
    return true;
  }
}
```

### Navigation with State Preservation

```typescript
import { IContextRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class SearchComponent {
  private readonly router = resolve(IContextRouter);
  private searchTerm: string = '';
  private currentPage: number = 1;

  async search(term: string) {
    this.searchTerm = term;
    this.currentPage = 1;

    // Preserve search state in URL
    await this.router.load('/search', {
      queryParams: {
        q: term,
        page: this.currentPage.toString(),
      },
    });

    // Persist per-entry UI state by extending the current history entry.
    // Always merge with the existing state so the router-managed `au-nav-id` stays intact.
    window.history.replaceState(
      {
        ...(window.history.state ?? {}),
        searchTerm: term,
        timestamp: Date.now(),
      },
      document.title,
    );
  }

  async nextPage() {
    this.currentPage++;
    await this.router.load('/search', {
      queryParams: {
        q: this.searchTerm,
        page: this.currentPage.toString(),
      },
      historyStrategy: 'replace' // Don't create new history entry
    });
  }
}
```

### Dynamic Navigation Menu

```typescript
import { IContextRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

interface NavigationItem {
  label: string;
  route: string;
  permission?: string;
  params?: Record<string, string>;
}

export class NavigationMenuComponent {
  private readonly router = resolve(IContextRouter);

  private menuItems: NavigationItem[] = [
    { label: 'Dashboard', route: '/dashboard' },
    { label: 'Users', route: '/users', permission: 'users.read' },
    { label: 'Settings', route: '/settings', permission: 'admin' },
  ];

  get visibleMenuItems() {
    return this.menuItems.filter(item =>
      !item.permission || this.hasPermission(item.permission)
    );
  }

  async navigateToItem(item: NavigationItem) {
    // Skip if already on this route
    if (this.isActive(item.route)) {
      return;
    }

    await this.router.load(item.route, {
      queryParams: item.params,
      title: item.label
    });
  }

  isActive(route: string): boolean {
    return this.router.isActive(route);
  }

  private hasPermission(permission: string): boolean {
    // Your permission checking logic
    return true;
  }
}
```

### Navigation with Loading States

```typescript
import { resolve } from '@aurelia/kernel';
import { IRouter } from '@aurelia/router';

export class AppComponent {
  private readonly router = resolve(IRouter);
  private isNavigating = false;
  private navigationError: string | null = null;

  async navigateWithLoadingState(route: string) {
    this.isNavigating = true;
    this.navigationError = null;

    try {
      const success = await this.router.load(route);
      if (!success) {
        this.navigationError = 'Navigation was blocked';
      }
    } catch (error) {
      this.navigationError = `Navigation failed: ${error.message}`;
    } finally {
      this.isNavigating = false;
    }
  }
}
```

### Bulk Navigation Operations

For applications that need to perform multiple navigation operations:

```typescript
import { resolve } from '@aurelia/kernel';
import { IRouter } from '@aurelia/router';

export class NavigationBatchService {
  private readonly router = resolve(IRouter);
  private navigationQueue: Array<{ route: string; options?: any }> = [];

  queueNavigation(route: string, options?: any) {
    this.navigationQueue.push({ route, options });
  }

  async processNavigationQueue() {
    const operations = this.navigationQueue.splice(0); // Clear queue

    for (const operation of operations) {
      try {
        await this.router.load(operation.route, operation.options);
        // Small delay to prevent overwhelming the router
        await new Promise(resolve => setTimeout(resolve, 50));
      } catch (error) {
        console.error(`Failed to navigate to ${operation.route}:`, error);
      }
    }
  }
}
```

## Path generation
The router supports generating paths eagerly for a given route or navigation instruction. Paths can be generated using the router as well as the route context.

### Router API

A simple example looks like as follows.

```typescript
const path = await router.generatePath({ route: 'route-id' });
```

This will generate the path for the route with the route id `route-id`.
A string is a path here as well, so name a route by its route id with `route` ([Navigate by route id](#navigate-by-route-id)).

If the route has parameters, then the parameters can be passed as an object.

```typescript
const path = await router.generatePath({ route: 'route-id', params: { id: '42' } });
```

For a route with the route path `items/:id?`, the first call returns `items` and the second `items/42`.
Such a path starts at the root, without a leading `/`; in hash mode (`useUrlFragmentHash: true`) it starts with `/#/`, as in `/#/items/42`.

Other than route id, one can also use the custom element class or the custom element definition.

{% hint style="warning" %}
Note that path generation does not support a component that is a promise (e.g. `import()`) or an instance of [navigation strategy](./configuring-routes.md#using-a-navigation-strategy), as those are inherently of lazy nature.
{% endhint %}

A route configured with a factory can still be named by its route id or its component type. Looking up a type may invoke pending factories to discover its configured path. Generating a nested path may also resolve a parent factory to read its child route configuration, even when the instructions use route ids.

Path generation is supported for hierarchical routing configurations.
For sibling viewports, the generated path names by default only the first of them, because a plain path cannot carry the others, and a development build warns about it; see [Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url).
With [`LegacyUrlSyntax`](./router-configuration.md#legacy-url-syntax) registered, it names all of them, joined with `+`, and nothing is logged.
Following are few examples.

```typescript
// parent/42/child-one, where 'parent' has the route path 'parent/:id' and 'child1' the route path 'child-one'
const childRoutePath = await router.generatePath({
  route: 'parent',
  params: { id: '42' },
  children: [{ route: 'child1' }]
});
// by default, the generated path names sibling1 only
const siblingRoutePath = await router.generatePath([
  { route: 'sibling1', viewport: 'vp1' },
  { route: 'sibling2', viewport: 'vp2' },
]);
```

Note that all routes are resolved from the root routing context, unless said otherwise.
To generate path relative to a specific routing context, the `context` (the second argument) can be used.

```typescript
const path = await router.generatePath({ route: 'child-route-id' }, this /* context */);
```

With a `context`, the route id is looked up from that component, and the generated path is relative to the routing context in which the route is found: for a child route of `this` with the route path `child-two`, the result is `child-two`.
The `generatePath` method of `IContextRouter` does the same with the routing context of the component that injected it.

A link reads its `href` from the component that owns it, so a generated path that starts at the root leads elsewhere in a link below the root. With the routes of [Navigate by route id](#navigate-by-route-id), `generatePath({ route: 'order', params: { orderId: '7' }, children: [{ route: 'invoice' }] })` gives `orders/7/invoice`, from `IRouter` and from the `IContextRouter` of `OrderItems` alike; kept as `invoicePath` and bound to the `href` of a link in `OrderItems` at `/orders/42/items`, it renders `/orders/42/items/orders/7/invoice`, and a click fails ([AUR3401](../developer-guides/error-messages/router/aur3401.md)).
In history mode, put `/` before it (`href.bind="'/' + invoicePath"`; in hash mode the path starts with `/#/` and works as it is), or give `load` the instruction itself, which needs no generated path: `load.bind="{ route: 'order', params: { orderId: '7' }, children: [{ route: 'invoice' }] }"`.

{% hint style="info" %}
For more information on the `context` argument, please refer the other examples ([href](#navigate-in-current-and-ancestor-routing-context), [load](#customize-the-routing-context), [router API](#using-navigation-options)) in this documentation.
{% endhint %}

### RouteContext API

Using the `RouteContext` API, you can generate paths relative to a given routing context as well as produce a rooted path (relative to root routing context).
To this end, you can use the `generateRelativePath` and `generateRootedPath` methods respectively.

#### Generate relative path using `generateRelativePath`

This method generates a path relative to the routing context in which the route is found; for a child route, that is the current routing context.

```typescript
private readonly routeContext: IRouteContext = resolve(IRouteContext);

//...

const path = await this.routeContext.generateRelativePath({ route: 'child' });
```

This example generates a path to the `child` route, relative to the current context: `child`.

Using the `../` prefix, one can also generate path to a sibling route.

```typescript
private readonly routeContext: IRouteContext = resolve(IRouteContext);

//...

const path = await this.routeContext.generateRelativePath({ path: '../sibling' });
```

The result is `sibling`: it is relative to the routing context that `../` leads to, the parent of the current one.
In the same way, a route id that is found in a component above gives a path relative to that component.
In hash mode, a route that is found at the root gives a path that starts with `/#/`, as `generatePath` does: `{ route: 'other' }` for a route `other` of the root gives `/#/other`.

#### Generated rooted path using `generateRootedPath`

This method generates a rooted path; that is a path relative to the root routing context.

```typescript
private readonly routeContext: IRouteContext = resolve(IRouteContext);

//...

const path = await this.routeContext.generateRootedPath({ route: 'child' });
```

This example generates a path to the `child` route, relative to the root context; assuming that the current node is `/p1/p2/c1` and the `this` is `p2`, result would be `p1/p2/child`.

#### Thumb rule

- The path generated by the `generateRelativePath` can be used as it is with the `href` or the `load` attribute of the same component only when it leads to a child route of that component, such as `child` above, or starts with `/#/`. The `href` and the `load` attribute read a path from the component that owns the link, so the `sibling` that `{ path: '../sibling' }` gives leads to `/p1/p2/sibling` in the template of `p2`; write `../sibling` there instead.
- A rooted path, generated by the `generateRootedPath`, has no leading `/`. At non-root descendant components (child, grandchild etc.), put `/` in front of it (`/p1/p2/child`), or use the `load` attribute with [`context.bind: null` (indicates root context)](#customize-the-routing-context) to navigate to the path. If you use it as it is with the `href` attribute, then the path is treated relative to the component that owns the link: `p1/p2/child` in the template of `p2` leads to `/p1/p2/p1/p2/child`, which matches no route.
- In hash mode, the rooted path is `/#/p1/p2/child`, which works as it is in an `href`.

{% hint style="info" %}
Note that using parameters and/or nested children for path generation instructions are also supported by the `RouteContext` API, similar to the [`generatePath` method](#router-api).
Those examples are avoided here for brevity.
{% endhint %}

#### Aggregate parameters with `getRouteParameters`

When a deeply nested component needs the value of the route parameters that were captured by parent routes, call `getRouteParameters()` on the resolved `IRouteContext`. The helper walks up the active route hierarchy, returning a frozen object where the nearest definition wins for duplicate keys. Pass `{ includeQueryParams: true }` to merge in any query-string values as well.

```ts
import { resolve } from '@aurelia/kernel';
import { IRouteContext } from '@aurelia/router';

export class ProjectView {
  private readonly ctx = resolve(IRouteContext);

  binding() {
    const allParams = this.ctx.getRouteParameters({ mergeStrategy: 'parent-first', includeQueryParams: true });
  }
}
```

```ts
import { resolve } from '@aurelia/kernel';
import { IRouteContext } from '@aurelia/router';

export class DetailsView {
  private readonly params = resolve(IRouteContext)
    .getRouteParameters<{ companyId: string; projectId: string; userId: string; detailId: string }>();
}
```

Use `mergeStrategy: 'parent-first'` if you'd rather let ancestor segments win when duplicate parameter names show up.

Need the full lineage instead of a single winning value? Switch to `mergeStrategy: 'append'` for ordered arrays or `mergeStrategy: 'by-route'` to keep a per-route map of values keyed by the configured route id (for a route without an `id`, its first route path).

```ts
const allValues = routeContext.getRouteParameters({ mergeStrategy: 'append' });
// allValues.id -> ['parent', 'child']

const byRoute = routeContext.getRouteParameters({ mergeStrategy: 'by-route' });
// byRoute.id -> { 'company-route': 'parent', 'details-route': 'child' }
```

The returned object holds the values at the time of the call and is not updated later. By default, the router creates a component again when a parameter of its route or of a route above it changes, so you can cache the route parameters on the instance (as above). The component stays when only the query changes, or when the [transition plan](./transition-plans.md) is `invoke-lifecycles`. In these cases, call `getRouteParameters()` again to get the new values, but not in `canUnload` or `unloading`: there it can already [return values of the next page](./route-parameters.md#id-2.-access-parent-and-child-parameters-together).

## Best Practices and Common Patterns

### When to Use Each Navigation Method

**Use `href` custom attribute when:**
- Creating simple navigation links
- The link is a plain path
- Building static navigation menus

**Use `load` custom attribute when:**
- You navigate by route id or component class instead of by path
- You need to bind parameters from your view model
- You bind an object, or an array for sibling viewports
- You want to use the `active` property for styling

**Use the `load()` method when:**
- Navigation depends on business logic
- You need error handling
- Working with complex navigation flows
- Implementing programmatic redirects

Call it on `IContextRouter` in a component, and on `IRouter` in the root component and in code that belongs to no component ([Using the Router API](#using-the-router-api)).
`IRouter` also takes a path from the root that is held in a variable, such as `ICurrentRoute.path`, which has no leading `/`.

### Navigation Error Handling

Always handle navigation failures gracefully:

```typescript
import { resolve } from '@aurelia/kernel';
import { IRouter } from '@aurelia/router';

export class NavigationService {
  private readonly router = resolve(IRouter);

  async safeNavigate(route: string, options?: any): Promise<boolean> {
    try {
      const result = await this.router.load(route, options);

      if (!result) {
        // Navigation was blocked by guards
        this.handleNavigationBlocked(route);
        return false;
      }

      return true;
    } catch (error) {
      this.handleNavigationError(error, route);
      return false;
    }
  }

  private handleNavigationBlocked(route: string) {
    console.warn(`Navigation to ${route} was blocked`);
    // Show user-friendly message or redirect to appropriate page
  }

  private handleNavigationError(error: any, route: string) {
    console.error(`Navigation to ${route} failed:`, error);
    // Log error, show error page, or attempt recovery
  }
}
```

### Performance Considerations

1. **Prefer `href` for simple links** - Less overhead than programmatic navigation
2. **Cache generated paths** when generating many URLs:

```typescript
import { resolve } from '@aurelia/kernel';
import { IRouter } from '@aurelia/router';

export class LinkGeneratorService {
  private readonly router = resolve(IRouter);
  private readonly pathCache = new Map<string, string>();

  async getPath(route: string, params?: any): Promise<string> {
    const cacheKey = `${route}:${JSON.stringify(params)}`;

    if (this.pathCache.has(cacheKey)) {
      return this.pathCache.get(cacheKey)!;
    }

    const path = await this.router.generatePath({ route, params });
    this.pathCache.set(cacheKey, path);
    return path;
  }
}
```

3. **Batch multiple navigation operations** when possible to avoid router overwhelm

### Accessibility Considerations

When implementing custom navigation, maintain accessibility:

```typescript
import { IContextRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class AccessibleNavigationComponent {
  private readonly router = resolve(IContextRouter);

  async navigateWithAccessibility(route: string, announcement?: string) {
    const success = await this.router.load(route);

    if (success && announcement) {
      // Announce navigation to screen readers
      this.announceToScreenReader(announcement);
    }
  }

  private announceToScreenReader(message: string) {
    const announcement = document.createElement('div');
    announcement.setAttribute('aria-live', 'polite');
    announcement.setAttribute('aria-atomic', 'true');
    announcement.className = 'sr-only'; // Screen reader only class
    announcement.textContent = message;

    document.body.appendChild(announcement);
    setTimeout(() => document.body.removeChild(announcement), 1000);
  }
}
```

### Testing Navigation

When testing components with navigation:

```typescript
import { IContextRouter } from '@aurelia/router';

describe('NavigationComponent', () => {
  let mockRouter: jasmine.SpyObj<IContextRouter>;
  let component: NavigationComponent;

  beforeEach(() => {
    mockRouter = jasmine.createSpyObj('IContextRouter', ['load', 'generatePath']);
    // Set up component with mock router
  });

  it('should navigate to user profile', async () => {
    mockRouter.load.and.returnValue(Promise.resolve(true));

    await component.navigateToUser('123');

    expect(mockRouter.load).toHaveBeenCalledWith('/user/123');
  });

  it('should handle navigation failure', async () => {
    mockRouter.load.and.returnValue(Promise.resolve(false));
    spyOn(component, 'showErrorMessage');

    await component.navigateToUser('123');

    expect(component.showErrorMessage).toHaveBeenCalled();
  });
});
```
