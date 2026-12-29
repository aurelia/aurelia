---
description: Learn about viewports in Aurelia router and how to create complex layouts with hierarchical and sibling viewports.
---

# Viewports

{% hint style="info" %}
**Bundler note:** These examples import '.html' files as raw strings (showing '?raw' for Vite). Configure your bundler as described in [Importing external HTML templates with bundlers](../components/components.md#importing-external-html-templates-with-bundlers) so the imports resolve to strings on Webpack, Parcel, etc.
{% endhint %}

Viewports are the foundation of Aurelia's routing system. The `<au-viewport>` element serves as the "outlet" where the router renders routed components. Understanding viewports is essential for creating complex application layouts with multiple content areas, nested routing, and dynamic UI structures.

## Viewport Concepts Overview

| Concept | Description | Use Case |
|---------|-------------|----------|
| **Single Viewport** | One content area | Simple page navigation |
| **Hierarchical Viewports** | Parent-child relationships | Master-detail layouts, nested navigation |
| **Sibling Viewports** | Multiple viewports at same level | Multi-panel dashboards, split layouts |
| **Named Viewports** | Explicitly named outlets | Target specific content areas |

## Viewport Configuration Options

The `<au-viewport>` element supports several configuration attributes:

```html
<!-- Viewport identifier -->
<au-viewport name="main"></au-viewport>

<!-- Reserve for specific component -->
<au-viewport used-by="specific-component"></au-viewport>

<!-- Default route to load -->
<au-viewport default="home"></au-viewport>

<!-- Fallback for unknown routes -->
<au-viewport fallback="not-found"></au-viewport>
```

| Attribute | Type | Description |
|-----------|------|-------------|
| `name` | `string` | Unique identifier for targeting this viewport |
| `used-by` | `string` | Restricts viewport to specific component type |
| `default` | `string` | Route to load when viewport is empty |
| `fallback` | `string \| function` | Handles unknown routes or components |

## Hierarchical routing

As seen in the ["Getting started"-tutorial](./getting-started.md), a component can define a set of children routes (using [either the `@route` decorator or the static properties](./configuring-routes.md#route-configuration-basics)).
The child routes can also in turn define children routes of there own.
Such route configuration are commonly known as hierarchical route configuration.

To understand it better, let us consider an example.
We want to show a list of products, as links, and when a product link is clicked, we display the details of the product.

```
+--------------------------------------------------------------------+
|                                                                    |
|   Root-Viewport                                                    |
|   +                                                                |
|   |                                                                |
|   |  +---------------------------------------------------------+   |
|   +->+                                                         |   |
|      |   Products                                              |   |
|      |                                                         |   |
|      |   +-------------+     Child-Viewport                    |   |
|      |                       +                                 |   |
|      |   +-------------+     |                                 |   |
|      |                       |  +--------------------------+   |   |
|      |   +-------------+     +->+                          |   |   |
|      |                          |    Product details       |   |   |
|      |   +-------------+        |                          |   |   |
|      |                          |                          |   |   |
|      |   +-------------+        |                          |   |   |
|      |                          |                          |   |   |
|      |   +-------------+        |                          |   |   |
|      |                          |                          |   |   |
|      |   +-------------+        |                          |   |   |
|      |                          +--------------------------+   |   |
|      +---------------------------------------------------------+   |
+--------------------------------------------------------------------+

```

To this end we want a viewport on the root component which is used to host the list component.
The list component itself houses anther viewport, or more accurately a child viewport, which is then used to host the product details.

{% tabs %}
{% tab title="my-app.ts" %}
```typescript
import { customElement } from '@aurelia/runtime-html';
import { route } from '@aurelia/router';
import template from './my-app.html?raw';
import { Products } from './products';

@route({
  routes: [
    { path: '', redirectTo: 'products' },
    {
      path: 'products',
      component: Products,
    },
  ],
})
@customElement({ name: 'my-app', template })
export class MyApp {}
```
{% endtab %}
{% tab title="my-app.html" %}
```html
<nav>
  <a load="products">Products</a>
</nav>

<au-viewport></au-viewport> <!-- the root viewport -->
```
{% endtab %}
{% endtabs %}

The route configuration for the root component consists of a single root for the list component and it also houses a single viewport.
The `Products` component defines its own child route configuration and houses a child viewport.
This is shown below.

{% tabs %}
{% tab title="products.ts" %}
```typescript
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';
import { resolve } from '@aurelia/kernel';
import { Product } from './product';
import { IProductService, ProductDetail } from './product-service';
import template from './products.html?raw';

// child route configuration
@route({
  routes: [
    {
      id: 'product',
      path: ':id/details',
      component: Product,
    },
  ],
})
@customElement({ name: 'pro-ducts', template })
export class Products {
  promise: Promise<ProductDetail[]> = resolve(IProductService).getAll();
}
```
{% endtab %}
{% tab title="products.html" %}
```html
<style>
  div.content {
    display: flex;
    gap: 1rem;
    padding: 1rem;
  }
</style>

<div class="content">
  <div promise.bind="promise">
    <span pending>Fetching products...</span>
    <div then.bind="data">
      Fetched ${data.length} products
      <ul>
        <li repeat.for="item of data">
          <a href="${item.id}/details">${item.title}</a>
        </li>
      </ul>
    </div>
  </div>

  <au-viewport></au-viewport> <!-- the child viewport -->
</div>
```
{% endtab %}
{% endtabs %}

The `IProductService` injected to the `Products` is some service used to populate the product list and has very little relevance to the discussion related to the router.
And the extra style is added to display the list and the details side by side.
And that's pretty much all you need for a simple hierarchical routing configuration.
You can see this in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/hierarchical-viewport?file=src/my-app.ts" %}

The address bar above the running example shows how the URL paths are constructed.
For example, when you click the second product, the URL is `/products/2/details`.
This also means that when you try to navigate to that URL directly, the product details will be loaded from the start.
It essentially creates shareable URLs.

## Sibling viewports

Two viewports are called siblings if they are under one parent routing hierarchy.
Let us recreate the previous example but using sibling viewports this time.

```
+--------------------------------------------------------------------+
|                                                                    |
|   Viewport#1                      Viewport#2                       |
|   +                               +                                |
|   |                               |                                |
|   |  +------------------------+   |  +------------------------+    |
|   +->+                        |   +->+                        |    |
|      |   Products' List       |      |    Product details     |    |
|      |                        |      |                        |    |
|      |                        |      |                        |    |
|      |   +-------------+      |      |                        |    |
|      |                        |      |                        |    |
|      |   +-------------+      |      |                        |    |
|      |                        |      |                        |    |
|      |   +-------------+      |      |                        |    |
|      |                        |      |                        |    |
|      |   +-------------+      |      |                        |    |
|      |                        |      |                        |    |
|      +------------------------+      +------------------------+    |
+--------------------------------------------------------------------+
```

To this end, we want to viewports, housed side-by-side on the root component.
We show the products' list on one viewport and the details of the selected product on the other one.

To this end, let us start with the routing configuration on the root component.

{% code title="my-app.ts" %}
```typescript
import { customElement } from '@aurelia/runtime-html';
import { route } from '@aurelia/router';
import template from './my-app.html?raw';
import { Products } from './products';
import { Product } from './product';

@route({
  routes: [
    {
      id: 'products',
      path: ['', 'products'],
      component: Products,
    },
    {
      id: 'details',
      path: 'details/:id',
      component: Product,
    },
  ],
})
@customElement({ name: 'my-app', template })
export class MyApp {}
```
{% endcode %}

Two routes, one for the list another for the details, are configured on the route.
Next we need 2 viewports to on the root component.
Let us get that done.

{% code title="my-app.html" %}
```html
<style>
  div.content {
    display: flex;
    gap: 1rem;
    padding: 1rem;
  }
</style>

<nav>
  <a load="products">Products</a>
</nav>

<div class="content">
  <au-viewport></au-viewport>
  <au-viewport></au-viewport>
</div>
```
{% endcode %}

Even though we are not yet done, you can check out our work so far in the live example below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/sibling-viewports-duplicate?file=src/my-app.html" %}

If you run the example, you can immediately see a "problem" that both the viewports are loading the products' list.
Although it is not an error per se, with natural use-case in mind, you probably like to avoid that.
Let us fix this "problem" first.

This is happening due to the default value of the [`default` attribute](#specify-a-default-component-for-a-viewport) of the `<au-viewport>` that is set to `''` (empty string).
This default value enables loading the component associated with the empty route path without any additional configuration.
This default behavior makes sense as the usage of a single viewport at every routing hierarchy might be prevalent.

However, we need a way to prevent this duplication.
To this end, we can bind `null` to the `default` attribute of a viewport, which instructs the router that this particular viewport should be left out when it is empty (that is no component is targeted to be loaded in this viewport).

{% code title="my-app.html" %}
```diff
  <div class="content">
-   <au-viewport></au-viewport>
-   <au-viewport></au-viewport>
+   <!-- instruct the router to load the products component by default -->
+   <au-viewport default="products"></au-viewport>
+   <au-viewport default.bind="null"></au-viewport>
  </div>
```
{% endcode %}

This fixes the duplication issue: the products' list is shown once, and the second viewport is empty.
You can try the change in the live example above.

We still need a way to load the product details on the second viewport.
Note that till now, the two viewports cannot be referentially differentiated from one another; that is if you want to load a component specifically on the first or on the second viewport, there is no way to do this for now.
To this end, we need to [name the viewports](#named-viewports).

{% code title="my-app.html" %}
```diff
  <div class="content">
-   <!-- instruct the router to load the products component by default -->
-   <au-viewport default="products"></au-viewport>
-   <au-viewport default.bind="null"></au-viewport>
+   <au-viewport name="list" default="products"></au-viewport>
+   <au-viewport name="details" default.bind="null"></au-viewport>
  </div>
```
{% endcode %}

Although we name the viewports semantically, it is not necessary, and you are free to choose viewport names, as you like.
Now that the viewports have names, we can configure which route is loaded into which viewport.
To this end, we use the [`viewport` option](#specifying-a-viewport-name-on-a-route) of the route configuration in the root component.

{% code title="my-app.ts" %}
```diff
  @route({
    routes: [
      {
        id: 'products',
        path: ['', 'products'],
        component: Products,
+       viewport: 'list',
      },
      {
        id: 'details',
        path: 'details/:id',
        component: Product,
+       viewport: 'details',
      },
    ],
  })
```
{% endcode %}

**On RC.2**, use `load="../details/${item.id}"` for these numeric ids, as in the live demo. A named link in `Products` can't find the parent route on RC.2. The diff below uses the lookup in 2.0.0.

Lastly, we need to use the [`load` attribute](./navigating.md#using-the-load-custom-attribute) in the `Products` component to link every product to its details.

{% code title="products.html" %}
```diff
  <ul>
    <li repeat.for="item of data">
-     <a href="#">${item.title}</a>
+     <a load="route: details; params.bind: { id: item.id }">${item.title}</a>
    </li>
  </ul>
```
{% endcode %}

Using the `load` attribute we are instructing the router to load the route with the route id `details`, with the `id` parameter of the route set to the `id` of the current `item` in the repeater.
The `viewport` option of that route makes the router load the `Product` component into the `details` viewport.
The link is written in the `Products` component, whereas the `details` route is configured in the root component.
A route id is looked up among the routes of the component that owns the link or the call, then among the routes of each component above it, nearest first.
The router therefore finds the `details` route among the routes of the root component (refer [the documentation](./navigating.md#using-the-load-custom-attribute) for the `load` attribute for more details).

{% hint style="info" %}
A path can be used for this link as well.
A relative path starts at the component that owns it, never at the current URL. Here that is `Products`, and the `details` route is one level up, among the routes of the root component.
Write `load="../details/${item.id}"`, as the live example below does, where `../` moves up to the routes of the root component, or the absolute path `load="/details/${item.id}"`.
Refer to [Path syntax](./route-expression-syntax.md) for the rules.
{% endhint %}

Now, when someone clicks a product link the associated details are loaded in the `details` viewport.
You can see this in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/sibling-viewports?file=src/my-app.html" %}

Click **Notebook** in the live example. Its price is 9. On RC.2 the router writes `/details/2@details+products@list`.
With the plain paths described below, the URL is `/details/2`. It names neither a viewport nor the products' list.
When you reload the page or open that URL directly, the `viewport` option of the `details` route puts the product details back into the `details` viewport, and the `list` viewport shows the products' list by `default`.

## Sibling viewports and the URL

This section describes 2.0.0. RC.2 already writes the older URL syntax, including viewport names. It has no `LegacyUrlSyntax` export. [Compare the saved URL with the clicked link](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md#old-urls) before you migrate.

By default, the URL that the router writes after a navigation is a plain path.
It contains no viewport name and no `+`, and of the routes that are loaded side by side in the viewports of one component, it names at most one.
When the URL is opened again, after a reload, from a bookmark, or when the user goes back to it, everything else has to come from the configuration.

The router leaves out of the URL what the configuration restores:

- By default, a viewport name is not written. A route from the URL is loaded into the viewport that its [`viewport` option](#specifying-a-viewport-name-on-a-route) names. Without that option, it is loaded into the first viewport that accepts it.
- A component that the [`default`](#specify-a-default-component-for-a-viewport) of its viewport shows is left out in favor of a sibling that a navigation loaded. The `default` shows it again when the URL is opened.

The URL `/details/2` of the example above relies on both.
A link in the root component that loads both routes, `<a load.bind="['products', 'details/2']">`, gives the same plain path.

A plain path has no room for a second sibling that the configuration does not restore.
Take two viewports without a `default`, the routes `{ path: 'reports', component: ReportsPage }` and `{ path: 'notes', component: NotesPage }`, which name no viewport, and a link that loads one into each viewport:

```html
<a load.bind="['reports', 'notes']">Reports and notes</a>

<au-viewport name="left"></au-viewport>
<au-viewport name="right"></au-viewport>
```

A click shows the reports in `left` and the notes in `right`, and the URL is `/reports`, the route of the first viewport.
The routes of an array are placed in their order: a route whose `viewport` option or instruction names a viewport goes into that viewport, and any other route goes into the first viewport of the template that no earlier route of the array has taken.
So with `viewport: 'left'` on the `notes` route, or with `['reports', { path: 'notes', viewport: 'left' }]`, the navigation fails with [AUR3174](../developer-guides/error-messages/router/aur3174.md), because `reports` has already taken `left`; `['notes', 'reports']` shows both.
After a reload, in a bookmark, or when the user comes back to this page with the Back button, `/reports` shows the reports and an empty `right` viewport.

The same happens to a component that only the instruction puts into its viewport.
`{ path: 'details/42', viewport: 'details' }`, for a route without a `viewport` option, shows the details in the `details` viewport, and the URL leaves them out where a plain path would load the route into another viewport.

A development build logs a warning that names each viewport that the URL leaves out ([AUR3407](../developer-guides/error-messages/router/aur3407.md)), once for each set of viewports and components. For the link above:

```
AUR3407: The URL '/reports' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:
- viewport 'right' of 'my-app', showing 'notes-page': a plain path cannot carry the component. Register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to write the routes of sibling viewports into the URL.
```

There are two remedies:

- Declare the `viewport` on the route and let the other viewport show its component by `default`, as in the example above. The `default` names a route, by its route path or its route id, and not a component: for `{ path: 'inbox', component: MailList, viewport: 'list' }`, write `<au-viewport name="list" default="inbox">`. Here that is `{ path: 'notes', component: NotesPage, viewport: 'right' }` and `<au-viewport name="right" default="notes">`: the URL `/reports` then shows both viewports, and a link to `reports` alone does too.
- Register [`LegacyUrlSyntax`](./router-configuration.md#legacy-url-syntax) next to `RouterConfiguration`. It is a supported option, for an application whose URLs have to carry the routes of sibling viewports. The router then writes those routes into the URL with `+`, and with a viewport name where one is needed, and reads them from such a URL: the link above gives `/reports+notes`, and opening `/reports+notes` shows both. A few routes cannot be placed in the URL even then, and a development build still warns for them; the page of AUR3407 names the cases.

{% hint style="warning" %}
A navigation sets every viewport of the component that it lands in.
A viewport that the navigation loads nothing into shows its [`default`](#specify-a-default-component-for-a-viewport), and is left empty when it has none; a component that the `default` shows already stays as it is.
To change two viewports, pass a path for each of them in one array.
In the component that has the viewports, write `load.bind="['products', 'details/42']"` in the template, or call `load(['products', 'details/42'])` in code.
By default, the `href` that the router renders on such a link is a plain path as well and has only the first path, so the other viewport is not loaded when the link is opened in a new tab. A development build says so when the link is bound ([AUR3411](../developer-guides/error-messages/router/aur3411.md)).
{% endhint %}

{% hint style="info" %}
**Forms of earlier versions.** Earlier versions of the router read viewports and siblings from a string and wrote them into the URL. In a path, `+` and `@` are now ordinary text. Write the form on the right in place of the one on the left. The [migration guide](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md) has the details.

| Earlier form | Write instead |
|--------------|---------------|
| `a+b`, as in `load="products+details/3"` | An array: `load.bind="['products', 'details/3']"`, `router.load(['products', 'details/3'])` |
| `a@name`, as in `load="details/42@details"` | `viewport: 'details'` on the route and `load="details/42"`, or `load.bind="{ path: 'details/42', viewport: 'details' }"` |
| A URL that an earlier version wrote, such as `/details/42@details+products@list` | Register [`LegacyUrlSyntax`](./router-configuration.md#legacy-url-syntax) to have such URLs read |

A string with `+`, or with `@name` behind a route that takes no parameter, matches no route, and a development build says what to write ([AUR3414](../developer-guides/error-messages/router/aur3414.md)). A `@name` behind a parameter is taken into the value of the parameter without a word: `load="details/42@details"` opens the details of `42@details`, and, while `LegacyUrlSyntax` is not registered, the URL `/details/42@details+products@list` opens the details of `42@details+products@list`.
{% endhint %}

## Named viewports

As seen in [the sibling viewports example](#sibling-viewports), viewports can be named.
It is particularly useful when there are multiple [sibling viewports](#sibling-viewports) present.
Note that specifying a value for the `name` attribute of viewport is optional, and the default value is `'default'`.

In the following example, we have the `main` viewport for our main content and then another viewport called `sidebar` for our sidebar content.

```html
<main>
    <au-viewport name="main"></au-viewport>
</main>
<aside>
    <au-viewport name="sidebar"></au-viewport>
</aside>
```

### Using viewport name for routing instructions

The `path` instruction below is for 2.0.0. **On RC.2**, use the form in the live demo, for example `load.bind="{ component: 'details', params: { id }, viewport: 'details' }"`. It names the route by id. RC.2 rejects the `path` object with AUR3400.

The names can be used to instruct the router to load a specific component to a specific named viewport.
To this end, the instruction is an object with the path and the name of the viewport:

```typescript
{ path: 'details/42', viewport: 'details' }
```

The live example below uses the same viewports.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/named-viewports?file=src/my-app.html" %}

In 2.0.0 you can write these two links with paths:

```html
<a load.bind="[{ path: 'products', viewport: 'list' }, { path: `details/${id}`, viewport: 'details' }]">Load products and details/${id}</a>
<a load.bind="{ path: `details/${id}`, viewport: 'details' }">Load details/${id}</a>
```

In the example, clicking the first anchor loads the `products` component in the `list` viewport and the details of the product with #{`id`} into the `details` viewport.
To load more than one viewport, bind an array with one instruction for every viewport.
The second anchor loads the details of the product with #{`id`} into the `details` viewport.
As it loads nothing into the `list` viewport, that viewport shows its [`default`](#specify-a-default-component-for-a-viewport), and is left empty when it has none.

The URL does not contain viewport names.
If only the instruction names the viewport, and a plain path would load the component into a different viewport, the component is left out of the URL and is gone after a reload.
Refer to [Sibling viewports and the URL](#sibling-viewports-and-the-url) for the details.
To avoid this, [specify the viewport name on the route](#specifying-a-viewport-name-on-a-route).

{% hint style="info" %}
For more details about navigating and instructions for router, please refer the [documentation](./navigating.md).
{% endhint %}

### Specifying a viewport name on a route

By default, the routes/components are loaded into the first available viewport, when there is no viewport instruction is present.
However, the routes can also be configured, such that a configured route is allowed to be loaded only in a certain viewport.
This is useful when you know that a certain component needs to be loaded in a certain viewport, because in that case a plain path is enough, and a URL can restore the component in its viewport.
To this end, use the `viewport` option of the [route configuration](./configuring-routes.md).

```typescript
import { route } from '@aurelia/router';
import { Products } from './products';
import { Product } from './product';

@route({
  routes: [
    {
      id: 'products',
      path: 'products',
      component: Products,
      viewport: 'list',
    },
    {
      id: 'details',
      path: 'details/:id',
      component: Product,
      viewport: 'details',
    },
  ],
})
export class MyApp {}
```

In this example, we are specifying that the `Products` component needs to be loaded into the `list` viewport and the `Product` component need to be loaded into the `details` viewport.
A path never tries such a route in another viewport, neither at the start nor in an array: when the component has no free viewport of that name, the navigation fails with [AUR3174](../developer-guides/error-messages/router/aur3174.md); only an instruction that names another viewport, or the `default` of another viewport, puts the route there.
You can also see this in the live example below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/viewport-on-route?file=src/my-app.ts" %}

Note the `anchor`s in the example that show that the viewport names can now be dropped from the links.

```html
<nav>
  <!-- clicking this will load the products into the 'list' viewport -->
  <a load="products">products</a>
  <!-- clicking this will load the products into the 'list' viewport and the details of product #3 into the 'details' viewport -->
  <a load.bind="['products', 'details/3']">products and details/3</a>
</nav>

<au-viewport name="list"></au-viewport>
<au-viewport name="details"></au-viewport>
```

The order of the paths in the array does not matter, as every route names its viewport.
The example has a third link that shows this: `load.bind="['details/2', 'products']"`.

The second link loads both viewports explicitly, and a URL names only one of them.
As `list` is the first viewport, the URL is `/products`, and the details of product #3 are gone after a reload (refer to [Sibling viewports and the URL](#sibling-viewports-and-the-url)).
To get a URL that restores both viewports, let the `list` viewport show the products by `default`: with `<au-viewport name="list" default="products">`, the second link gives the URL `/details/3`, and so does `<a load="details/3">`. Opening `/details/3` shows both viewports.

## Reserve viewports for components using `used-by`

The `used-by` attribute on the `au-viewport` component can be thought of as (almost) the parallel of the [`viewport` configuration option](#specifying-a-viewport-name-on-a-route) on route configuration.
Using this property on a viewport, you can "reserve" a viewport for particular component(s).
In other words, you are instructing the router that no other components apart from those specified can be loaded into a viewport with `used-by` set.

```html
<au-viewport used-by="ce-two"></au-viewport>
<au-viewport used-by="ce-one"></au-viewport>
```

In this example, we are instructing the router to reserve the first viewport for `ce-two` custom element and the reserve the second viewport for `ce-one` custom element.
You can see this in the live example at the end of this section, under "One component", by clicking the links and observing how the components are loaded into the reserved viewports.

You can reserve a viewport for more than one component.
To this end, you can use comma-separated values for the `used-by` attribute.

```html
<au-viewport used-by="ce-one,ce-two"></au-viewport>
<au-viewport used-by="ce-one"></au-viewport>
```

The live example shows this under "Two components".

Although the `used-by` attribute feels like a markup alternative of the [`viewport` configuration option](#specifying-a-viewport-name-on-a-route) on route configuration, there is a subtle difference.
Having the `used-by` property on a particular viewport set to `X` component, does not prevent a preceding viewport without any value for the `used-by` property to load the `X` component.
This is shown in action in the example below, under "Not reserved".

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/viewport-used-by?file=src/one-component.html" %}

Note how clicking the links load the components also in the first viewport without any value for the `used-by`.

## Specify a default component for a viewport

When no route is loaded into a viewport, a 'default' route is loaded into the viewport.
For every viewport, such defaults can be configured using the `default` attribute.
It is optional to specify a value for this attribute and the empty string (`''`) is used as the default value for this property.
This explains why the route with the empty route path (when exists) is loaded into a viewport without the `default` attribute set, as seen in the [sibling viewports example](#sibling-viewports).

Another path can be used to override the default value of the `default` attribute.
The value is matched against the route paths of the component that has the viewport; a value that matches no route path is looked up as a route id.
It names a route, not a component: for `{ path: 'inbox', component: MailList }`, write `default="inbox"`, not the element name `mail-list`.
When a `default` other than the empty string names no route, every navigation that loads nothing into that viewport fails with [AUR3401](../developer-guides/error-messages/router/aur3401.md), the start of the application included.
The following example shows four viewports with varied values for the `default` attribute.
Whereas the first viewport might be the usual viewport with the empty route path, the other three specifies different default values.
These components are loaded into the viewport, by default when the application is started.

```html
<div class="content">

  <!-- loads the empty route -->
  <au-viewport></au-viewport>

  <!-- loads the ce-two with parameter -->
  <au-viewport default="foo/42"></au-viewport>

  <!-- loads the ce-one -->
  <au-viewport default="ce-one"></au-viewport>

  <!-- loads the ce-two without parameter -->
  <au-viewport default="foo"></au-viewport>

</div>
```

The example below shows this in action.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/viewport-default?file=src/my-app.html" %}

Note that `default` attribute can also be bound to `null`, to instruct the router not to load any component into ths viewport when no component is scheduled (either by explicit instruction of implicit availability check) to be loaded into the viewport.
This is useful when you have more than one viewports and you want to load the route with the empty route path (assuming it is configured) in a particular viewport.
In that case, you can bind `null` to the `default` attribute of the other viewport.
To see examples of this, please refer to the [sibling viewport](#sibling-viewports) section.

The `viewport` option of a route does not change this: a route with the empty route path and `viewport: 'list'` is loaded into the `list` viewport and into every other viewport without a `default`.
To show it once, bind `null` to the `default` of the other viewports, or give the route a route path that is not empty and name it in the `default` of its viewport: with `{ path: 'inbox', component: MailList, viewport: 'list' }` and `<au-viewport name="list" default="inbox">`, no route with the empty route path is needed, and the URL at the start is `/inbox`.

## Specify a fallback component for a viewport

If a route cannot be recognized, a fallback route is looked for and loaded (when configured) into the viewport.
For a path that starts with a name and is written in a page, a routed component that has no child routes and no `<au-viewport>`, no fallback is looked for, also not the `fallback` attribute of the viewport that shows the page: the router reports [AUR3401](../developer-guides/error-messages/router/aur3401.md).
Such fallback can be configured using the `fallback` property of the [route configuration](./configuring-routes.md#fallback-redirecting-the-unknown-path).
`au-viewport` also offers a similar `fallback` attribute, using which a fallback component can be configured for a particular viewport.
The `fallback` attribute is similar to its route configuration counterpart, with two differences.
The `fallback` attribute in the `au-viewport`, when configured, takes precedence over the `fallback` route configuration option.
The `fallback` of a viewport that has a `name` is used only for an instruction that names this viewport. For a plain path, the router uses the `fallback` of a viewport without a name, or else that of the route configuration.
This is shown in the live example below: both of its pages have a `fallback` in the route configuration, and the second one has a `fallback` on its viewport as well.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/viewport-fallback?file=src/route-and-viewport.html" %}

A function for the value of `fallback` is also supported.
An example looks like as follows, where the example redirects the user to `NF1` component if an attempt to load a path `/foo` is made.
Every other attempt to load an unknown path is results loading the `NF2` component.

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
})
@customElement({
  name: 'my-app',
  template: `<nav>
  <a href="a">A</a>
  <a href="foo">Foo</a>
  <a href="bar">Bar</a>
</nav>

<au-viewport fallback.bind></au-viewport>`
})
export class MyApp {
  fallback(vi: ViewportInstruction, _rn: RouteNode, _ctx: IRouteContext): string {
    return (vi.component as ITypedNavigationInstruction_string).value === 'foo' ? 'r2' : 'r3';
  }
}
```

You can also see this in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/viewport-fallback-function?file=src/my-app.ts" %}

## Advanced Viewport Patterns

### Multi-Panel Dashboard Layout

The following layouts are separate root components. Register the router and supply the components named by the imports. The URLs shown here use 2.0.0’s plain paths.

For a dashboard with several content areas:

```typescript
// dashboard.ts
import { route } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@route({
  routes: [
    { path: 'overview', component: import('./overview'), viewport: 'main' },
    { path: 'analytics', component: import('./analytics'), viewport: 'main' },
    { path: 'settings', component: import('./settings'), viewport: 'main' },

    // Sidebar components
    { path: 'nav', component: import('./navigation'), viewport: 'sidebar' },
    { path: 'user-info', component: import('./user-info'), viewport: 'sidebar' },

    // Modal/overlay components
    { path: 'notifications', component: import('./notifications'), viewport: 'overlay' },
    { path: 'help', component: import('./help-overlay'), viewport: 'overlay' },
  ]
})
@customElement({
  name: 'dashboard',
  template: `
    <div class="dashboard-layout">
      <main class="main-content">
        <au-viewport name="main" default="overview"></au-viewport>
      </main>

      <aside class="sidebar">
        <au-viewport name="sidebar" default="nav"></au-viewport>
      </aside>

      <div class="overlay-container">
        <au-viewport name="overlay" fallback=""></au-viewport>
      </div>
    </div>
  `
})
export class Dashboard {}
```

```css
/* dashboard.css */
.dashboard-layout {
  display: grid;
  grid-template-columns: 250px 1fr;
  grid-template-rows: 1fr;
  height: 100vh;
  position: relative;
}

.sidebar {
  grid-column: 1;
  grid-row: 1;
  background: #f5f5f5;
  border-right: 1px solid #ddd;
}

.main-content {
  grid-column: 2;
  grid-row: 1;
  padding: 1rem;
  overflow-y: auto;
}

.overlay-container {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  pointer-events: none;
  z-index: 1000;
}

.overlay-container > * {
  pointer-events: auto;
}
```

The `main` viewport comes first in the template, so that the URL at the start is `/overview`: of the routes that the `default`s show, the URL names the one in the first viewport.
The grid still puts the sidebar on the left.
Refer to [Sibling viewports and the URL](#sibling-viewports-and-the-url).

### Conditional Viewport Rendering

Show different viewport configurations based on application state. Register your service under the `UserService` key below and supply a `currentUser` value and a `hasPermission` method:

```typescript
import { DI, resolve } from '@aurelia/kernel';
import { customElement } from '@aurelia/runtime-html';
import { route, IRouter } from '@aurelia/router';

interface UserService {
  currentUser: { role: string; permissions: string[] } | null;
  hasPermission(permission: string): boolean;
}
const UserService = DI.createInterface<UserService>('UserService');

@route({
  routes: [
    { path: 'admin', component: import('./admin-panel'), viewport: 'admin' },
    { path: 'user', component: import('./user-panel'), viewport: 'user' },
    { path: 'public', component: import('./public-content'), viewport: 'main' },
  ]
})
@customElement({
  name: 'conditional-app',
  template: `
    <div class="app-container">
      <nav>
        <a href="public">Public</a>
        <a href="user" if.bind="isLoggedIn">User Area</a>
        <a href="admin" if.bind="isAdmin">Admin</a>
      </nav>

      <!-- Conditional layouts using switch -->
      <template switch.bind="layout">
        <!-- Admin layout -->
        <div case="admin" class="admin-layout">
          <au-viewport name="admin" default="admin"></au-viewport>
          <au-viewport name="user" default.bind="null"></au-viewport>
          <au-viewport name="main" default.bind="null"></au-viewport>
        </div>

        <!-- User layout -->
        <div case="user" class="user-layout">
          <au-viewport name="user" default="user"></au-viewport>
          <au-viewport name="main" default.bind="null"></au-viewport>
        </div>

        <!-- Public layout -->
        <div default-case class="public-layout">
          <au-viewport name="main" default="public"></au-viewport>
        </div>
      </template>
    </div>
  `
})
export class ConditionalApp {
  private readonly userService: UserService = resolve(UserService);
  private readonly router: IRouter = resolve(IRouter);

  get isLoggedIn(): boolean {
    return this.userService.currentUser !== null;
  }

  get isAdmin(): boolean {
    return this.userService.hasPermission('admin');
  }

  get layout(): string {
    return this.isAdmin ? 'admin' : this.isLoggedIn ? 'user' : 'public';
  }
}
```

{% hint style="warning" %}
A viewport that appears without a navigation, for example in an `if`, a `switch`, or a `repeat`, stays empty until the next navigation, even when it has a `default`.
When the user signs in or out in this example, the layout changes. Wait until the new layout is in the page, with `await tasksSettled()` from `@aurelia/runtime`, and then load a path, for example `await this.router.load('user')`.
{% endhint %}

### Dynamic Viewport Creation

Create viewports dynamically based on configuration or user preferences:

```typescript
import { resolve } from '@aurelia/kernel';
import { observable, tasksSettled } from '@aurelia/runtime';
import { customElement } from '@aurelia/runtime-html';
import { IRouter, route } from '@aurelia/router';

interface PanelConfig {
  id: string;
  name: string;
  component: string;
  defaultSize: number;
}

@route({
  routes: [
    { path: 'main-content', component: import('./main-content'), viewport: 'main' },
    { path: 'sidebar-content', component: import('./sidebar-content'), viewport: 'sidebar' },
    { path: 'details-panel', component: import('./details-panel'), viewport: 'details' },
    { path: 'tools-panel', component: import('./tools-panel'), viewport: 'tools' },
  ]
})
@customElement({
  name: 'dynamic-layout',
  template: `
    <div class="dynamic-container">
      <div class="panel-controls">
        <button repeat.for="config of availablePanels"
                click.trigger="togglePanel(config)"
                class="\${activePanels.includes(config.id) ? 'active' : ''}">
          \${config.name}
        </button>
      </div>

      <div class="panels-container"
           style="grid-template-columns: \${gridTemplate}">
        <div repeat.for="panelId of activePanels"
             class="panel">
          <au-viewport name="\${panelId}"
                       default="\${getPanelComponent(panelId)}">
          </au-viewport>
        </div>
      </div>
    </div>
  `
})
export class DynamicLayout {
  private readonly router: IRouter = resolve(IRouter);
  @observable activePanels: string[] = ['main'];

  availablePanels: PanelConfig[] = [
    { id: 'main', name: 'Main Content', component: 'main-content', defaultSize: 2 },
    { id: 'sidebar', name: 'Sidebar', component: 'sidebar-content', defaultSize: 1 },
    { id: 'details', name: 'Details', component: 'details-panel', defaultSize: 1 },
    { id: 'tools', name: 'Tools', component: 'tools-panel', defaultSize: 1 },
  ];

  get gridTemplate(): string {
    return this.activePanels
      .map(id => this.getPanelSize(id) + 'fr')
      .join(' ');
  }

  async togglePanel(config: PanelConfig): Promise<void> {
    const index = this.activePanels.indexOf(config.id);
    if (index === -1) {
      this.activePanels.push(config.id);
    } else if (this.activePanels.length > 1) { // Keep at least one panel
      this.activePanels.splice(index, 1);
    }

    // Load the panels once the new viewport is in the page
    await tasksSettled();
    await this.router.load(
      this.activePanels.map(id => this.getPanelComponent(id)),
      { context: this, historyStrategy: 'none' } // The open panels are not part of the URL
    );
  }

  getPanelComponent(panelId: string): string {
    return this.availablePanels.find(p => p.id === panelId)?.component || '';
  }

  getPanelSize(panelId: string): number {
    return this.availablePanels.find(p => p.id === panelId)?.defaultSize || 1;
  }
}
```

### Layout with Auxiliary Content Areas

Create layouts with auxiliary content areas that can show contextual information or tools:

```typescript
import { resolve } from '@aurelia/kernel';
import { observable } from '@aurelia/runtime';
import { customElement } from '@aurelia/runtime-html';
import { route, IRouter } from '@aurelia/router';

@route({
  routes: [
    // Main content routes
    { path: 'documents', component: import('./documents'), viewport: 'main' },
    { path: 'projects', component: import('./projects'), viewport: 'main' },

    // Auxiliary content routes
    { path: 'document-tools', component: import('./document-tools'), viewport: 'tools' },
    { path: 'project-tools', component: import('./project-tools'), viewport: 'tools' },
    { path: 'inspector', component: import('./property-inspector'), viewport: 'sidebar' },
    { path: 'outline', component: import('./document-outline'), viewport: 'sidebar' },
  ]
})
@customElement({
  name: 'workspace-app',
  template: `
    <div class="workspace-layout">
      <header class="toolbar">
        <nav>
          <a href="documents">Documents</a>
          <a href="projects">Projects</a>
        </nav>
        <div class="tool-controls">
          <button click.trigger="showTools('document-tools')">Doc Tools</button>
          <button click.trigger="showSidebar('inspector')">Inspector</button>
          <button click.trigger="showSidebar('outline')">Outline</button>
        </div>
      </header>

      <main class="main-content">
        <au-viewport name="main" default="documents"></au-viewport>
      </main>

      <aside class="tools-panel \${showToolsPanel ? 'visible' : 'hidden'}">
        <au-viewport name="tools" fallback=""></au-viewport>
      </aside>

      <aside class="sidebar-panel \${showSidebarPanel ? 'visible' : 'hidden'}">
        <au-viewport name="sidebar" fallback=""></au-viewport>
      </aside>
    </div>
  `
})
export class WorkspaceApp {
  // WorkspaceApp is the root component, so IRouter resolves the paths below among its routes.
  private readonly router: IRouter = resolve(IRouter);
  @observable showToolsPanel: boolean = false;
  @observable showSidebarPanel: boolean = false;

  async showTools(toolsRoute: string): Promise<void> {
    await this.router.load(toolsRoute);
    this.showToolsPanel = true;
  }

  async showSidebar(sidebarRoute: string): Promise<void> {
    await this.router.load(sidebarRoute);
    this.showSidebarPanel = true;
  }

  async hideTools(): Promise<void> {
    this.showToolsPanel = false;
  }

  async hideSidebar(): Promise<void> {
    this.showSidebarPanel = false;
  }
}
```

{% hint style="warning" %}
A navigation sets every viewport of the component that it lands in.
Each `router.load()` call in this example loads one route, so it resets the two viewports that the route does not belong to: opening the sidebar empties the `tools` viewport, and the `main` viewport shows its `default` again.
To keep several of these viewports loaded, pass a path for each of them in one call, for example `this.router.load(['projects', 'project-tools', 'outline'])`.
The URL names only one of these routes; refer to [Sibling viewports and the URL](#sibling-viewports-and-the-url).
{% endhint %}

### Responsive Viewport Layouts

Adapt viewport layouts based on screen size:

```typescript
import { observable } from '@aurelia/runtime';
import { customElement } from '@aurelia/runtime-html';
import { route } from '@aurelia/router';

@route({
  routes: [
    { path: 'content', component: import('./main-content'), viewport: 'main' },
    { path: 'sidebar', component: import('./sidebar'), viewport: 'sidebar' },
    { path: 'mobile-menu', component: import('./mobile-menu'), viewport: 'mobile' },
  ]
})
@customElement({
  name: 'responsive-layout',
  template: `
    <div class="responsive-container \${layoutClass}">
      <!-- Desktop/Tablet only -->
      <aside show.bind="!isMobile" class="sidebar">
        <au-viewport name="sidebar" default="sidebar"></au-viewport>
      </aside>

      <!-- Mobile only -->
      <header show.bind="isMobile" class="mobile-header">
        <button click.trigger="toggleMobileMenu()" class="menu-btn">
          ☰ Menu
        </button>
      </header>

      <main class="main-content">
        <au-viewport name="main" default="content"></au-viewport>
      </main>

      <!-- Mobile only -->
      <div show.bind="isMobile" class="mobile-menu \${showMobileMenu ? 'open' : 'closed'}">
        <au-viewport name="mobile" default="mobile-menu"></au-viewport>
      </div>
    </div>
  `
})
export class ResponsiveLayout {
  @observable isMobile: boolean = false;
  @observable showMobileMenu: boolean = false;

  private readonly onResize = (): void => this.checkScreenSize();

  binding(): void {
    this.checkScreenSize();
    window.addEventListener('resize', this.onResize);
  }

  unbinding(): void {
    window.removeEventListener('resize', this.onResize);
  }

  get layoutClass(): string {
    return this.isMobile ? 'mobile' : 'desktop';
  }

  private checkScreenSize(): void {
    this.isMobile = window.innerWidth < 768;
    if (!this.isMobile) {
      this.showMobileMenu = false;
    }
  }

  toggleMobileMenu(): void {
    this.showMobileMenu = !this.showMobileMenu;
  }
}
```

## Best Practices for Viewports

### Viewport Naming Conventions

Use consistent, descriptive names for your viewports:

```typescript
// ✅ Good naming
<au-viewport name="main-content"></au-viewport>
<au-viewport name="sidebar-navigation"></au-viewport>
<au-viewport name="modal-overlay"></au-viewport>
<au-viewport name="user-profile-details"></au-viewport>

// ❌ Avoid generic names when you have multiple viewports
<au-viewport name="viewport1"></au-viewport>
<au-viewport name="content"></au-viewport>
<au-viewport name="area"></au-viewport>
```

### Performance Considerations

1. **Lazy load viewport content** when possible:
```typescript
// Use dynamic imports for non-critical viewports
{ path: 'admin', component: () => import('./admin-panel'), viewport: 'admin' }
```

2. **Limit active viewports** to prevent memory issues:
```typescript
// Use default.bind="null" for optional viewports
<au-viewport name="optional-panel" default.bind="null"></au-viewport>
```

3. **Use appropriate transition plans** to control re-rendering:
```typescript
// Prevent unnecessary re-creation of components
{ path: 'cached-content', component: CachedComponent, transitionPlan: 'invoke-lifecycles' }
```

### Error Handling

Always provide appropriate fallbacks for viewports:

```typescript
import { customElement } from '@aurelia/runtime-html';
import { ITypedNavigationInstruction_string, route, RouteNode, ViewportInstruction } from '@aurelia/router';

@route({
  routes: [
    { path: 'home-component', component: import('./home-component') },
    { path: 'admin-error', component: import('./admin-error') },
    { path: 'general-error', component: import('./general-error') },
  ]
})
@customElement({
  name: 'robust-app',
  template: `
    <au-viewport fallback.bind="getFallback"
                 default="home-component">
    </au-viewport>
  `
})
export class RobustApp {
  // Fallback function for unknown paths
  getFallback(instruction: ViewportInstruction, node: RouteNode): string {
    const path = (instruction.component as ITypedNavigationInstruction_string).value;
    console.error('No route found for:', path);

    // Different fallbacks based on the unknown path
    return path.includes('admin') ? 'admin-error' : 'general-error';
  }
}
```
