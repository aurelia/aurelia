---
description: Learn about configuring routes in Router.
---

# Configuring Routes

{% hint style="info" %}
**Bundler note:** When an example imports a template as a string, it uses `?raw` for Vite. Don't add `?raw` to an HTML-only component. Configure your bundler as described in [Importing external HTML templates with bundlers](../components/components.md#importing-external-html-templates-with-bundlers) so those template imports resolve to strings on Webpack, Parcel, etc.
{% endhint %}

The router takes your routing instructions and matches the URL to one of the configured Routes to determine which components to render.
To register routes you can either use the `@route` decorator or you can use the `static routes` property to register one or more routes in your application.
This section describes the route configuration options in details.

## Route configuration basics

The routing configuration syntax for router is similar to that of other routers you might have worked with before. If you have worked with Express.js routing, then the syntax will be very familiar to you.

A route is an object containing a few required properties that tell the router what component to render, what URL it should match on and other route-specific configuration options.

The most usual case of defining a route configuration is by specifying the `path` and the `component` properties.
The idea is to use the `path` property to define a pattern, which when seen in the URL path, the view model defined using the `component` property is activated by the router.
Put briefly, a routing configuration is a mapping between one or more path patterns to components.
Below is the simple example (from the [getting started](./getting-started.md) section) of this.

```typescript
import { route } from '@aurelia/router';
import { Home } from './home';
import { About } from './about';

@route({
  title: 'Aurelia',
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

For the example above, when the router sees either the path `/` or `/home`, it loads the `Home` component and if it sees the `/about` path it loads the `About` component.

{% hint style="info" %}
Note that you can map multiple paths to a single component.
Although these paths can be thought of as aliases, multiple paths, in combination with [path parameters](#path-and-parameters) gets interesting.
Another way of creating aliases is to use the [`redirectTo`](#redirect-to-another-path) configuration option.
{% endhint %}

Note that the example above uses the `@route` decorator.
In case you cannot use the decorator, you can use the static properties instead.
The example shown above can be rewritten as follows.

```typescript
import { Routeable } from '@aurelia/router';
import { Home } from './home';
import { About } from './about';

export class MyApp {
  // corresponds to the `title` property in the options object used in the @route decorator.
  static title: string = 'Aurelia';

  // corresponds to the `routes` property in the options object used in the @route decorator.
  static routes: Routeable[] = [
    {
      path: ['', 'home'],
      component: Home,
    },
    {
      path: 'about',
      component: About,
    },
  ];
}
```

As the re-written example shows, you can convert the properties in the options object used for the `@route` decorator into `static` properties in the view model class.

Apart from the static API including the `@route` decorator, there is also an instance-level hook named `getRouteConfig` that you can use to configure your routes.
This is shown in the example below.

```typescript
import { IRouteConfig, RouteNode } from '@aurelia/router';
import { Home } from './home';
import { About } from './about';

export class MyApp {
  public getRouteConfig(_parentConfig: IRouteConfig | null, _routeNode: RouteNode | null): IRouteConfig {
    return {
      routes: [
        {
          path: ['', 'home'],
          component: Home,
          title: 'Home',
        },
        {
          path: 'about',
          component: About,
          title: 'About',
        },
      ],
    };
  }
}
```

Note that the hook is also supplied with a parent route configuration, and the new route node.
These values can be nullable; for example, for root node there is no parent route configuration.

The `getRouteConfig` can also be `async`.
This is shown in the example below.

```typescript
import { IRouteConfig, RouteNode } from '@aurelia/router';

export class MyApp {
  public async getRouteConfig(_parentConfig: IRouteConfig | null, _routeNode: RouteNode | null): Promise<IRouteConfig> {
    return {
      routes: [
        {
          path: ['', 'home'],
          component: await import('./home').then((x) => x.Home),
          title: 'Home',
        },
        {
          path: 'about',
          component: await import('./about').then((x) => x.About),
          title: 'About',
        },
      ],
    };
  }
}
```

See this in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/get-route-config?file=src/my-app.ts" %}

## `path` and parameters

The route path defines one or more patterns, which are used by the router to evaluate whether or not a URL matches a route.
A path can be either a static string (empty string is also allowed, and is considered as the default route) without any additional dynamic parts in it, or it can contain parameters.
The paths defined on every routing hierarchy (note that routing configurations can be hierarchical) must be unique.

### Required parameters

Required parameters are prefixed with a colon.
The following example shows how to use a required parameter in the `path`.

```typescript
import { route } from '@aurelia/router';
import { Product } from './product';

@route({
  routes: [
    {
      path: 'products/:id',
      component: Product,
    },
  ],
})
export class MyApp {}
```

When a given URL matches one such route, the parameter value is made available in the `canLoad`, and `loading` [routing hooks](./routing-lifecycle.md).

```typescript
import { IRouteViewModel, Params } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';
import template from './product.html?raw';

@customElement({ name: 'pro-duct', template })
export class Product implements IRouteViewModel {
  public canLoad(params: Params): boolean {
    console.log(params.id);
    return true;
  }
}
```

Note that the value of the `id` parameter as defined in the route configuration (`:id`) is available via the `params.id`.
Check out the live example to see this in action.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/required-parameter?file=src/my-app.ts" %}

### Optional parameters

Optional parameters start with a colon and end with a question mark.
The following example shows how to use an optional parameter in the `path`.

```typescript
import { route } from '@aurelia/router';
import { Product } from './product';

@route({
  routes: [
    {
      path: 'product/:id?',
      component: Product,
    },
  ],
})
export class MyApp {}
```

In the example, shown above, the `Product` component is loaded when the router sees paths like `/product` or `/product/some-id`, that is irrespective of a value for the `id` parameter.
You can see the live example below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/optional-parameter?file=src/my-app.ts" %}

Note that there is an additional link added to the `products.html` to fetch a random product.

```html
<li>
  <a href="../product">Random product</a>
</li>
```

As the `id` parameter is optional, even without a value for the `id` parameter, clicking the link loads the `Product` component.
Depending on whether or not there is a value present for the `id` parameter, the `Product` component generates a random id and loads that.

```typescript
public canLoad(params: Params): boolean {
  let id = Number(params.id);
  if (Number.isNaN(id)) {
    id = Math.ceil(Math.random() * 3);
  }

  this.promise = this.productService.get(id);
  return true;
}
```

### Wildcard parameters

The wildcard parameters, start with an asterisk instead of a colon, act as a catch-all, capturing everything provided after it.
The following example shows how to use a wildcard parameter in the `path`.

```typescript
import { route } from '@aurelia/router';
import { Product } from './product';

@route({
  routes: [
    {
      id: 'foo',
      path: ['product/:id', 'product/:id/*rest'],
      component: Product,
    },
  ],
})
export class MyApp {}
```

In the example, shown above, the `Product` component is loaded when the router sees paths like `/product/some-id` or `/product/some-id/foo/bar`.
You can see the live example below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/wildcard-parameter?file=src/my-app.ts" %}

The example utilizes a wildcard parameter named `rest`, and when the value of `rest` is `'image'`, an image for the product is shown.
To this end, the `canLoad` hook of the `Product` view-model reads the `rest` parameter.

```typescript
public canLoad(params: Params): boolean {
  const id = Number(params.id);
  this.promise = this.productService.get(id);
  this.showImage = params.rest == 'image';
  return true;
}
```

### Constrained parameters

Any required and optional parameters can be constrained by using a regular expression.

The following example shows how to use a constrained parameter in the `path`.

```typescript
import { route } from '@aurelia/router';
import { Product } from './product';

@route({
  routes: [
    {
      id: 'foo',
      path: ['product/:id{{^\\d+$}}'],
      component: Product,
    },
  ],
})
export class MyApp {}
```

Note that the syntax to define a parameter constraint is as follows.

```
:PARAM_NAME{{REGEX_CONSTRAINT}}
```

For an optional parameter, the question mark comes after the constraint: `:PARAM_NAME{{REGEX_CONSTRAINT}}?`.

The example above shows that the `Product` component is loaded when the router sees paths like `/product/123`, but not `/product/abc`.

You can see the live example below, where `/product/abc` shows the [`fallback`](#fallback-redirecting-the-unknown-path).

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/constrained-parameter?file=src/my-app.ts" %}

{% hint style="info" %}
Note that `^` and `$` implies that the value of complete path segment must match the regular expression.
You are however free to choose any regular expression that fits your needs.
For example, `'product/:id{{^\\d+}}'` is also a valid constraint and will match paths like `/product/123`, `/product/123abc` etc.
{% endhint %}


## Setting the title

You can configure the title for the routes while you are configuring the routes.
The title can be configured in the root level, as well as in the individual route level.
This can be seen in the following example using the `@route` decorator.

```typescript
import { route, IRouteViewModel } from '@aurelia/router';
@route({
    title: 'Aurelia', // <-- this is the base title
    routes: [
      {
        path: ['', 'home'],
        component: import('./components/home-page'),
        title: 'Home',
      }
    ]
})
export class MyApp implements IRouteViewModel {}
```

If you prefer using the static `routes` property, the title can be set using a static `title` property in the class.
The following example has exactly the same effect as of the previous example.

```typescript
import type { IRouteViewModel, Routeable } from '@aurelia/router';
export class MyApp implements IRouteViewModel {
  static title: string = 'Aurelia'; // <-- this is the base title
  static routes: Routeable[] = [
    {
      path: ['', 'home'],
      component: import('./components/home-page'),
      title: 'Home',
    }
  ];
}
```

With this configuration in place, the default-built title will be `Home | Aurelia` when user is navigated to `/` or `/home` route.
That is, the titles of the child routes precedes the base title.
You can customize this default behavior by using a [custom `buildTitle` function](./router-configuration.md#customizing-title) when customizing the router configuration.

Note that, instead of a string, a function can also be used for `title` to lazily set the title.

There are a few supported title entry points, and they apply at different levels:

- Route configuration titles (`@route`, static `title`, and child `routes[].title`) set title parts for matching route nodes.
- A route title can be a function: `(node: RouteNode) => string | null`. The router evaluates it when composing the title.
- Lifecycle hooks and router hooks that receive the next `RouteNode` can assign `next.title` to replace that node's title part during the current navigation.
- `router.load(instruction, { title })` provides a document title override for that navigation when no custom `buildTitle` is configured.
- `buildTitle` takes over document title generation globally. Use `router.updateTitle()` to recompute the current title when external state used by `buildTitle` changes, such as the active locale.

Directly assigning `document.title` is outside the router pipeline. The router may overwrite it on the next navigation, and `ICurrentRoute.title` will not be updated from that direct assignment.

## Redirect to another path

By specifying the `redirectTo` property on our route, we can create route aliases. Give it a path, not a URL with a query or fragment. A suffix such as `?tab=info` can become part of the id. A redirect from the empty path with a query can even prevent startup. See [the upgrade checks](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md#other-changes).
These allow us to redirect to other routes.
In the following example, we redirect our default route to the `home` page and the `about-us` to `about` page.

```typescript
@route({
  routes: [
    { path: '', redirectTo: 'home' },
    { path: 'about-us', redirectTo: 'about' },
    {
      path: 'home',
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

Note that redirection also works when there are multiple paths/aliases defined for the same component.

```typescript
@route({
  routes: [
    { path: 'foo', redirectTo: 'home' },
    { path: 'bar', redirectTo: 'about' },
    { path: 'fizz', redirectTo: 'about-us' },
    {
      path: ['', 'home'],
      component: Home,
      title: 'Home',
    },
    {
      path: ['about', 'about-us'],
      component: About,
    },
  ],
})
export class MyApp {}
```

You can see this action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/redirect-to-alias?file=src/my-app.ts" %}

You can use route parameters for `redirectTo`.
The following example shows that the parameters from the `about-us` path is rearranged to the `about` path.

```typescript
import { route } from '@aurelia/router';
import { About } from './about';

@route({
  routes: [
    { path: 'about-us/:foo/:bar', redirectTo: 'about/:bar/:foo' },
    {
      path: 'about/:p1?/:p2?',
      component: About,
      title: 'About',
    },
  ],
})
export class MyApp {}
```

You can see this action below, together with the redirects of the first example.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/redirect?file=src/my-app.ts" %}

## Fallback: redirecting the unknown path

A `fallback` lets the router show another component for an unknown path. Unlike `redirectTo`, it doesn't replace the requested path with the fallback component's path.
To this end, we can use the `fallback` configuration option.
A path that starts with a name and is written in a page, a routed component that has no child routes and no `<au-viewport>`, is the exception: no `fallback` is asked for it, not the page's own and not one inherited from a component above it, and the router reports [AUR3401](../developer-guides/error-messages/router/aur3401.md).
The same applies to the rest of a URL below such a page, for example `x` in `/about/x`. On 2.0.0-rc.2 this can give AUR3174 instead.
Following example shows how to use this configuration option.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/fallback?file=src/my-app.ts" %}

As the example shows, the `fallback` is configured as follows.

```typescript
import { route } from '@aurelia/router';
import { Home } from './home';
import { About } from './about';
import { NotFound } from './not-found';

@route({
  routes: [
    {
      path: ['', 'home'],
      component: Home,
      title: 'Home',
    },
    {
      path: 'about',
      component: About,
      title: 'About',
    },
    {
      path: 'notfound',
      component: NotFound,
      title: 'Not found',
    },
  ],
  fallback: 'notfound', // <-- fallback configuration
})
export class MyApp {}
```

There is a custom element, named `NotFound`, which is meant to be loaded when any unknown/un-configured route is encountered.
As you can see in the above example, clicking the "Foo" link that is with un-configured `href`, leads to the `NotFound` view.


{% hint style="info" %}
It is recommended that you configure a `fallback` at the root to handle the navigation to un-configured routes gracefully.
{% endhint %}

Another way of defining the `fallback` is to use the [route id](#advanced-route-configuration-options).
This is convenient when the `NotFound` view can be reached via multiple aliases: instead of choosing one of these aliases, the route id is used to refer to the route.

The name of the custom element, meant to be displayed for any un-configured route can also be used to define `fallback`.
For example, `not-found`, the name of custom element `NotFound`, can be used to refer to the route.

An important point to note here is that when you are using the custom element name as fallback, you need to ensure that the custom element is registered to the DI container.
Note that in the example below, the `NotFound` component is registered to the DI container in `main.ts`. A route such as `:slug` can match a registered element's name as a path. If the name is ambiguous, pass the component class itself.

A `fallback` defined on parent is inherited by the children (to know more about hierarchical routing configuration, refer the [documentation](./viewports.md#hierarchical-routing)).
This works if the fallback is a class, the name of a registered custom element, or a function that returns one of them.
A route id is looked up only among the routes of the child, and so is a route path if the child has a route with an empty path. If nothing is found there, the navigation fails with [AUR3552](../developer-guides/error-messages/router/aur3552.md).
However, every child can override the fallback as needed.
A child that is listed as a class, as in `routes: [Child]`, doesn't inherit the fallback. Give it a `fallback` of its own, or list it as `{ component: Child }`.
The following example demonstrate this.
The root has two child components, and each of them defines its own child routing configuration.
The root defines a `fallback` with the name of a custom element, and one of the children overrides the `fallback` by defining one of its own with a route id.
With this configuration in place, when navigation to a un-configured route ('Foo') is attempted for each children, one loads the overridden version whereas the other loads the fallback inherited from the parent (in this case the root).

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/fallback-inheritance?file=src/my-app.ts" %}

A function can be used for `fallback`.
The function takes the following signature.

```typescript
fallback(viewportInstruction: IViewportInstruction, routeNode: RouteNode, context: IRouteContext): Routeable | null;
```

An example can look like below, where the example redirects the user to `NF1` component if an attempt to load a path `/foo` is made.
Every other attempt to load an unknown path is results loading the `NF2` component.
The function gets the whole path that matched no route as one value: for `/foo/x`, `vi.component.value` in the example below is `'foo/x'`, so that path loads `NF2` as well. On 2.0.0-rc.2 the function sees only `'foo'` for that URL and loads `NF1`.

```typescript
import { customElement } from '@aurelia/runtime-html';
import {
  IRouteContext,
  ITypedNavigationInstruction_string,
  route,
  RouteNode,
  ViewportInstruction,
} from '@aurelia/router';

@customElement({ name: 'ce-a', template: 'a' })
class A {}

@customElement({ name: 'n-f-1', template: 'nf1' })
class NF1 {}

@customElement({ name: 'n-f-2', template: 'nf2' })
class NF2 {}

@route({
  routes: [
    { id: 'r1', path: ['', 'a'], component: A },
    { id: 'r2', path: ['nf1'], component: NF1 },
    { id: 'r3', path: ['nf2'], component: NF2 },
  ],
  fallback(vi: ViewportInstruction, _rn: RouteNode, _ctx: IRouteContext): string {
    return (vi.component as ITypedNavigationInstruction_string).value === 'foo' ? 'r2' : 'r3';
  },
})
@customElement({
  name: 'my-app',
  template: `
  <nav>
  <a href="a">A</a>
  <a href="foo">Foo</a>
  <a href="bar">Bar</a>
</nav>

<au-viewport></au-viewport>`
})
export class MyApp {}
```

You can also see this in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/fallback-function?file=src/my-app.ts" %}

You can also use non-string fallbacks.
For example, you can use a class as the value for `fallback`; such as `fallback: NotFound`.
Or, if you are using a function, you choose to return a class instead of returning a string.
These combinations are also supported by router.

## Case sensitive routes

Routes can be marked as case-sensitive in the configuration, allowing the navigation to the component only when the case matches exactly the configured path.
See the example below where the navigation to the "about" page is only successful when the casing matches.

```typescript
import { route } from '@aurelia/router';
import { About } from './about';

@route({
  routes: [
    {
      path: 'AbOuT',
      component: About,
      caseSensitive: true,
    },
  ],
})
export class MyApp {}
```

Thus, only an attempt to the `/AbOuT` path loads the `About` component; any attempt with a different casing is navigated to the `fallback`, if there is one.
See this in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/case-sensitive-route?file=src/my-app.ts" %}

## Advanced route configuration options

There are few other routing configuration which aren't discussed above.
Our assumption is that these options are more involved and might not be used that often.
Moreover, to understand the utility of these options fully, knowledge of other parts of the route would be beneficial.
Therefore, this section only briefly introduces these options providing links to the sections with detailed examples.

* `id` — The route id of this route: a name for the route that does not appear in the URL. You navigate to a route by its route id with `route`, in the [`load` custom attribute](./navigating.md#using-the-load-custom-attribute) (`load="route: details"`) or with the [`Router#load` API](./navigating.md#using-the-router-api) (`{ route: 'details' }`). An explicit `id` is convenient when a route has several route paths, an empty route path or parameters, because it gives the route one name that does not change with its route paths. See [A route path and a route id](#a-route-path-and-a-route-id) below.
* `transitionPlan` — How to behave when the currently active component is scheduled to be loaded again in the same viewport. For more details, please refer the [documentation](./transition-plans.md).
* `viewport` — The name of the viewport this component should be loaded into. This demands a full fledged documentation of its own. Refer to the [viewport documentation](./viewports.md#specifying-a-viewport-name-on-a-route) for more details.
* `data` — Any custom data that should be accessible to matched components or hooks. The value of this configuration property must be an object and the object can take any shape (that is there is no pre-defined interface/class for this object). A typical use-case for the `data` property is to define the permissions, required by the users, when they attempt to navigate to this route. Refer [an example](./router-hooks.md#example-1-authentication-and-authorization) of this.
* `nav` - Set this flag to `false` (default value is `true`), to instruct the router not to add the route to the [navigation model](./navigation-model.md). This is typically useful to [exclude routes](./navigation-model.md#excluding-routes-from-the-navigation-model) from the public navigation menu.

### A route path and a route id

A route has a route path and can have a route id:

```typescript
{ id: 'order', path: 'orders/:orderId', component: OrderLayout }
```

The examples below use the newer router. On 2.0.0-rc.2, `router.load({ route: 'order', params: { orderId: '42' } })` gives AUR3400. Use `router.load('orders/42')` for this route on either version.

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

A route id is looked up among the routes of the component that owns the link or the call, then among the routes
of each component above it, nearest first. Where two levels have a route with the same route id, the nearer one is
found.

#### A route without an id

A route that has no `id` is known by its first route path. In the first example on this page, `{ route: 'about' }`
finds the route `about`. For `path: ['', 'home']` the first route path is the empty one, so `{ route: 'home' }`
finds nothing: give such a route an `id`, or navigate to it by its path. The empty route path of the root is the
path `/`: `<a load="/">` leads there from any component. A route that has several route paths and
an `id` gets its URL from the route path that takes most of the values, and from the first of those: `{ route: 'product', params: { id: '7' } }` opens `/product/7` for
`{ id: 'product', path: ['product/:id', 'item/:id'], component: Product }`.

#### One route id for one route

Give each route of a component a route id of its own. Where the same `id` is written on two routes of a component,
or two different components of its routes declare the same `id` in their `@route`, a navigation by that route id
fails with [AUR3406](../developer-guides/error-messages/router/aur3406.md):

```
AUR3406: The route id 'list' is given to more than one route in 'my-app': the routes with the route paths 'items' and 'archive'. A route id names one route, so give each of them a route id of its own.
```

A link by that route id logs the error and gets no `href`. Each of the routes is still reached by its route path.

A text can also be the route id of one route and the route path of another:

```typescript
@route({
  routes: [
    { id: 'reports', path: 'archive', component: Archive },
    { path: 'reports', component: Reports },
  ],
})
export class MyApp {}
```

As a path (`href="reports"`, `router.load('reports')`), `reports` opens `Reports` at `/reports`. In `route`
(`load="route: reports"`, `{ route: 'reports' }`), it opens `Archive` at `/archive`: `Reports` has no `id`, so its
first route path would be its route id, and the route id that you write wins. A development build warns about
such a text when the component that has the routes is first loaded, for these routes when the application starts
([AUR3180](../developer-guides/error-messages/router/aur3180.md)). Give `Archive` another route id, so that
each text names one route.

A [`fallback`](#fallback-redirecting-the-unknown-path) and the `default` of a viewport
(`<au-viewport default="...">`) take a route id as well as a route path, and they differ on such a text: with the
routes above, `fallback: 'reports'` shows `Archive` for a path that matches no route, and
`<au-viewport default="reports">` shows `Reports` at `/reports`.

## Specifying component

Before finishing the section on the route configuration, we need to discuss one last topic for completeness, and that is how many different ways you can configure the `component`.
Throughout various examples so far we have seen that components are configured by importing and using those in the routing configuration.
However, there are many other ways in which the components can be configured.
This section discusses those.

### Using inline `import()`

Components can be configured using the [`import()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import) or dynamic import.
Instead of statically importing the components, those can be imported using `import()`-syntax, as the example shows below.

```diff
  import { customElement } from '@aurelia/runtime-html';
  import { route } from '@aurelia/router';
  import template from './my-app.html?raw';
- import { About } from './about';
- import { Home } from './home';

  @route({
    routes: [
      {
        path: ['', 'home'],
-       component: Home,
+       component: import('./home'),
        title: 'Home',
      },
      {
        path: 'about',
-       component: About,
+       component: import('./about'),
        title: 'About',
      },
    ],
  })
@customElement({ name: 'my-app', template })
export class MyApp {}
```

You can see this in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/component-import?file=src/my-app.ts" %}

{% hint style="info" %}
If you are using TypeScript, ensure that the `module` property set to `esnext` in your `tsconfig.json` to support inline import statements.
{% endhint %}

### Using the name

Components can be configured using only the custom-element name of the component.

```diff
  import { customElement } from '@aurelia/runtime-html';
  import { route } from '@aurelia/router';
  import template from './my-app.html?raw';
- import { About } from './about';
- import { Home } from './home';

  @route({
    routes: [
      {
        path: ['', 'home'],
-       component: Home,
+       component: 'ho-me', // <-- assuming that Home component has the name 'ho-me'
        title: 'Home',
      },
      {
        path: 'about',
-       component: About,
+       component: 'ab-out', // <-- assuming that About component has the name 'ab-out'
        title: 'About',
      },
    ],
  })
@customElement({ name: 'my-app', template })
export class MyApp {}
```
However, when configuring the route this way, you need to register the components to the DI.

```typescript
// main.ts
import Aurelia from 'aurelia';
import { RouterConfiguration } from '@aurelia/router';
import { About } from './about';
import { Home } from './home';
import { MyApp } from './my-app';

Aurelia
  .register(
    RouterConfiguration,

    // component registrations
    Home,
    About,
  )
  .app(MyApp)
  .start();
```

You can see this configuration in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/component-name?file=src/my-app.ts" %}

### Using a function returning the class

Components can be configured using a function that returns a class.

```diff
  import { customElement } from '@aurelia/runtime-html';
  import { route } from '@aurelia/router';
  import template from './my-app.html?raw';
- import { About } from './about';
- import { Home } from './home';

  @route({
    routes: [
      {
        path: ['', 'home'],
-       component: Home,
+       component: () => {
+         @customElement({ name: 'ho-me', template: '<h1>${message}</h1>' })
+         class Home {
+           private readonly message: string = 'Welcome to Aurelia2 router!';
+         }
+         return Home;
+       },
        title: 'Home',
      },
      {
        path: 'about',
-       component: About,
+       component: () => {
+         @customElement({ name: 'ab-out', template: '<h1>${message}</h1>' })
+         class About {
+           private readonly message = 'Aurelia2 router is simple';
+         }
+         return About;
+       },
        title: 'About',
      },
    ],
  })
@customElement({ name: 'my-app', template })
export class MyApp {}
```

You can see this configuration in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/component-function?file=src/my-app.ts" %}

### Using custom element definition

Components can be configured using custom element definition.

```diff
- import { customElement } from '@aurelia/runtime-html';
+ import { CustomElement, customElement, CustomElementDefinition } from '@aurelia/runtime-html';
  import { route } from '@aurelia/router';
  import template from './my-app.html?raw';
- import { About } from './about';
- import { Home } from './home';

+ class Home {
+   private readonly message: string = 'Welcome to Aurelia2 router!';
+ }
+ const homeDefn = CustomElementDefinition.create(
+   { name: 'ho-me', template: '<h1>${message}</h1>' },
+   Home
+ );
+ CustomElement.define(homeDefn, Home);
+
+ class About {
+   private readonly message = 'Aurelia2 router is simple';
+ }
+ const aboutDefn = CustomElementDefinition.create(
+   { name: 'ab-out', template: '<h1>${message}</h1>' },
+   About
+ );
+ CustomElement.define(aboutDefn, About);

  @route({
    routes: [
      {
        path: ['', 'home'],
-       component: Home,
+       component: homeDefn,
        title: 'Home',
      },
      {
        path: 'about',
-       component: About,
+       component: aboutDefn,
        title: 'About',
      },
    ],
  })
@customElement({ name: 'my-app', template })
export class MyApp {}
```

You can see this configuration in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/component-definition?file=src/my-app.ts" %}

### Using custom element instance

Components can be configured using custom element instance.
The router uses only the class of the instance: it creates a new instance when it loads the component.

```diff
  import { customElement } from '@aurelia/runtime-html';
  import { route } from '@aurelia/router';
  import template from './my-app.html?raw';
- import { About } from './about';
- import { Home } from './home';

+ @customElement({ name: 'ho-me', template: '<h1>${message}</h1>' })
+ class Home {
+   private readonly message: string = 'Welcome to Aurelia2 router!';
+ }
+
+ @customElement({ name: 'ab-out', template: '<h1>${message}</h1>' })
+ class About {
+   private readonly message = 'Aurelia2 router is simple';
+ }

  @route({
    routes: [
      {
        path: ['', 'home'],
-       component: Home,
+       component: new Home(),
        title: 'Home',
      },
      {
        path: 'about',
-       component: About,
+       component: new About(),
        title: 'About',
      },
    ],
  })
@customElement({ name: 'my-app', template })
export class MyApp {}
```

You can see this configuration in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/component-instance?file=src/my-app.ts" %}

### Using conventional HTML-only custom element

You can use an HTML-only custom element as a route component.

**Vite:** With the default Aurelia conventions, the next two imports work in development but can fail at startup in the built app, including on RC.2 (AUR3554 for `import * as`, AUR3175 for `import()`). For both builds, use the third example: put `<require>` in the conventional `my-app.html` and use the component names in the routes.

```diff
  import { customElement } from '@aurelia/runtime-html';
  import { route } from '@aurelia/router';
  import template from './my-app.html?raw';
- import { About } from './about';
- import { Home } from './home';
+ import * as About from './about.html';
+ import * as Home from './home.html';

  @route({
    routes: [
      {
        path: ['', 'home'],
        component: Home,
        title: 'Home',
      },
      {
        path: 'about',
        component: About,
        title: 'About',
      },
    ],
  })
@customElement({ name: 'my-app', template })
export class MyApp {}
```

Using `import()` function directly is also supported.

```diff
  import { customElement } from '@aurelia/runtime-html';
  import { route } from '@aurelia/router';
  import template from './my-app.html?raw';
- import { About } from './about';
- import { Home } from './home';

  @route({
    routes: [
      {
        path: ['', 'home'],
-       component: Home,
+       component: import('./home.html'),
        title: 'Home',
      },
      {
        path: 'about',
-       component: About,
+       component: import('./about.html'),
        title: 'About',
      },
    ],
  })
@customElement({ name: 'my-app', template })
export class MyApp {}
```

When importing the HTML-only custom elements in the HTML file using `<require from="">` syntax, use the custom element name in the route configuration.
This works only in an HTML file that is found by convention, such as `my-app.html` for `my-app.ts`. In a template that is imported with `?raw`, the `<require>` elements are not processed.

```html
  <require from="./about.html"></require>
  <require from="./home.html"></require>

  <au-viewport></au-viewport>
```

```diff
- import { customElement } from '@aurelia/runtime-html';
  import { route } from '@aurelia/router';
- import template from './my-app.html?raw';
- import { About } from './about';
- import { Home } from './home';

  @route({
    routes: [
      {
        path: ['', 'home'],
-       component: Home,
+       component: 'home',
        title: 'Home',
      },
      {
        path: 'about',
-       component: About,
+       component: 'about',
        title: 'About',
      },
    ],
  })
- @customElement({ name: 'my-app', template })
export class MyApp {}
```

### Using a navigation strategy

Components can be configured using a navigation strategy.
A navigation strategy is an instance of `NavigationStrategy` class that takes a factory method to return a routable component.
The following example shows how to use a navigation strategy.

```diff
  import { customElement } from '@aurelia/runtime-html';
- import { route } from '@aurelia/router';
+ import { NavigationStrategy, route } from '@aurelia/router';
  import template from './my-app.html?raw';
  import { About } from './about';
  import { Home } from './home';

+ let dataLoaded = false;

  @route({
    routes: [
      {
        path: ['', 'home'],
        component: Home,
        title: 'Home',
      },
      {
        path: 'about',
        component: About,
        title: 'About',
      },
+     {
+      path: 'foo',
+      component: new NavigationStrategy(() => {
+        if (dataLoaded) return Home;
+
+        dataLoaded = true;
+        return About;
+      })
+     }
    ],
  })
  @customElement({ name: 'my-app', template })
  export class MyApp {}
```

The factory method takes has the following signature.

```typescript
type NavigationStrategyComponent = string | RouteType | Promise<IModule> | CustomElementDefinition;
function getComponent(viewportInstruction: IViewportInstruction, ctx: IRouteContext, node: RouteNode, route: RecognizedRoute<unknown>): string | RouteType | Promise<IModule> | CustomElementDefinition;
```

The parameters can be used further to determine which component to load.

## Using classes as routes

Using router it is also possible to use the routed view model classes directly as routes configuration.
While doing so, if no paths have been explicitly configured for a component, its custom element name and aliases are the route paths of the route.
The following example demonstrates that the `C1` and `C2` classes are used directly as the child routes for the `Root`.

```typescript
@customElement({ name: 'c-1', template: 'c1', aliases: ['c-a', 'c-one'] })
class C1 { }

@customElement({ name: 'c-2', template: 'c2', aliases: ['c-b', 'c-two'] })
class C2 { }

@route({
  routes: [C1, C2]
})
@customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
class Root { }
```

The example above implies that `router.load('/c-1')`, or `router.load('/c-a')` and `router.load('/c-2')`, `router.load('/c-two')` will load the `C1` and `C2` respectively.
These strings are ordinary paths: the router matches them against the route paths, which here are the element names and aliases.
The route id of such a route is its first route path, the element name: `{ route: 'c-1' }` loads `C1`, and `{ route: 'c-a' }` finds no route.

{% hint style="info" %}
To know more about the router API refer [this section](./navigating.md#using-the-router-api).
{% endhint %}

## Distributed routing configurations

The examples discussed so far demonstrate the classic use-cases of route configurations where the parents define the child routes.
Another aspect of these examples are that all the route configurations are centralized on the parent component.
This section provides some examples where that configuration is distributed across different components.

We start by noting that every component can define its own path.
This is shown in the following example.

{% tabs %}
{% tab title="my-app.ts" %}
```typescript
import { customElement } from '@aurelia/runtime-html';
import { route } from '@aurelia/router';
import { Home } from './home';
import { About } from './about';

@route({
  routes: [Home, About],
})
@customElement({
  name: 'my-app',
  template: `
<nav>
  <a href="home">Home</a>
  <a href="about">About</a>
</nav>

<au-viewport></au-viewport>
`
})
export class MyApp {}

```
{% endtab %}
{% tab title="home.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@route(['', 'home'])
@customElement({ name: 'ho-me', template: '<h1>${message}</h1>' })
export class Home {
  private readonly message: string = 'Welcome to Aurelia2 router!';
}
```
{% endtab %}
{% tab title="about.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@route('about')
@customElement({ name: 'ab-out', template: '<h1>${message}</h1>' })
export class About {
  private readonly message = 'Aurelia2 router is simple';
}
```
{% endtab %}
{% endtabs %}

The example shows that both `Home` and `About` uses the `@route` decorator to define their own paths.
This reduces the child-route configuration for `MyApp` to `@route({ routes: [Home, About] })`.

Note that other properties of route configuration can also be used in this way.

{% tabs %}
{% tab title="my-app.ts" %}
```typescript
import { customElement } from '@aurelia/runtime-html';
import { route } from '@aurelia/router';
import { Home } from './home';
import { About } from './about';

@route({
  routes: [Home, About],
})
@customElement({
  name: 'my-app',
  template: `
<nav>
  <a href="home">Home</a>
  <a href="about">About</a>
</nav>

<au-viewport></au-viewport>
`
})
export class MyApp {}

```
{% endtab %}
{% tab title="home.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@route({ path: ['', 'home'], title: 'Home' })
@customElement({ name: 'ho-me', template: '<h1>${message}</h1>' })
export class Home {
  private readonly message: string = 'Welcome to Aurelia2 router!';
}
```
{% endtab %}
{% tab title="about.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@route({ path: 'about', title: 'About' })
@customElement({ name: 'ab-out', template: '<h1>${message}</h1>' })
export class About {
  private readonly message = 'Aurelia2 router is simple';
}
```
{% endtab %}
{% endtabs %}

The previous example demonstrates that the `Home` and `About` components define the `title` for themselves.

While adapting to distributes routing configuration, the parent can still override the configuration for its children.
This makes sense, because even if a component defines its own `path`, `title` etc. the parent may choose to reach (route) the component via a different path or display a different title when the component is loaded.
This is shown below, where the `MyApp` overrides the routing configurations defined by `About`.

{% tabs %}
{% tab title="my-app.ts" %}
```typescript
import { customElement } from '@aurelia/runtime-html';
import { route } from '@aurelia/router';
import { Home } from './home';
import { About } from './about';

@route({
  routes: [
    Home,
    { path: 'about-us', component: About, title: 'About us' }
  ],
})
@customElement({
  name: 'my-app',
  template: `
<nav>
  <a href="home">Home</a>
  <a href="about-us">About</a>
</nav>

<au-viewport></au-viewport>
`
})
export class MyApp {}

```
{% endtab %}
{% tab title="home.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@route({ path: ['', 'home'], title: 'Home' })
@customElement({ name: 'ho-me', template: '<h1>${message}</h1>' })
export class Home {
  private readonly message: string = 'Welcome to Aurelia2 router!';
}
```
{% endtab %}
{% tab title="about.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@route({ path: 'about', title: 'About' })
@customElement({ name: 'ab-out', template: '<h1>${message}</h1>' })
export class About {
  private readonly message = 'Aurelia2 router is simple';
}
```
{% endtab %}
{% endtabs %}

This can be seen in action below, together with a `Contact` component that defines only its path, as in the first example.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/distributed-routes?file=src/my-app.ts" %}

You can also use the `@route` decorator and the `getRouteConfig` together.

{% tabs %}
{% tab title="my-app.ts" %}
```typescript
import { customElement } from '@aurelia/runtime-html';
import {
  IRouteConfig,
  IRouteViewModel,
  route,
  RouteNode,
} from '@aurelia/router';
import { Home } from './home';
import { About } from './about';

@route({ title: 'Aurelia2' })
@customElement({
  name: 'my-app',
  template: `
<nav>
  <a href="home">Home</a>
  <a href="about">About</a>
</nav>

<au-viewport></au-viewport>
`
})
export class MyApp implements IRouteViewModel {
  public getRouteConfig(
    parentConfig: IRouteConfig | null,
    routeNode: RouteNode | null
  ): IRouteConfig {
    return {
      routes: [Home, About],
    };
  }
}
```
{% endtab %}
{% tab title="home.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@route({ path: ['', 'home'], title: 'Home' })
@customElement({ name: 'ho-me', template: '<h1>${message}</h1>' })
export class Home {
  private readonly message: string = 'Welcome to Aurelia2 router!';
}
```
{% endtab %}
{% tab title="about.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@route({ path: 'about', title: 'About' })
@customElement({ name: 'ab-out', template: '<h1>${message}</h1>' })
export class About {
  private readonly message = 'Aurelia2 router is simple';
}
```
{% endtab %}
{% endtabs %}

This can be seen in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/route-decorator-and-hook?file=src/my-app.ts" %}

The advantage of this kind of distributed configuration is that the routing configuration of every component is defined by every component itself, thereby encouraging encapsulation, leaving the routing configuration at the parent level to merely listing out its child components.
On the other hand, highly distributed route configuration may prevent easy overview of the configured routes.
That's the trade-off.
Feel free to mix and match as per your need and aesthetics.

## Retrieving the current route and query parameters

Apart from configuring routes, you may also want to read which route is currently active and obtain any query parameters. If you only defined or named a few of them as route parameters, others might appear as query parameters. Here is a short example:

```typescript
import { ICurrentRoute } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class MyComponent {
  private currentRoute = resolve(ICurrentRoute);

  // Call this after the navigation, for example when a button is clicked.
  // In `attached()`, the values are still those of the previous page.
  logCurrentRoute() {
    console.log('Current path:', this.currentRoute.path);
    console.log('Query params:', this.currentRoute.query.toString() || 'no query');
    // Or, to see them as a structured object:
    console.log('Parsed query:', Object.fromEntries(this.currentRoute.query));
  }
}
```

You can inject `ICurrentRoute` in any routed view-model. For an elaborate approach, see additional references in the [navigation model](./navigation-model.md#using-the-isactive-property) and [navigation docs](./navigating.md).
