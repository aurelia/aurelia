---
description: Common router issues, debugging techniques, and solutions for troubleshooting Aurelia router problems.
---

# Router Troubleshooting Guide

This guide covers common router issues, debugging techniques, and solutions to help you quickly resolve routing problems in your Aurelia applications.

If your application ran on a release candidate of Aurelia 2, start with the [router migration guide](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md): it lists what changes, how each change shows up, and what to write instead. The examples below target 2.0.0. RC.2 doesn't have the new path suggestions or the same route-id lookup.

## Common Issues and Solutions

### 1. Routes Not Matching

**Problem**: Configured routes are not being matched or components not loading.

**Symptoms**:
- Blank viewport
- No component loaded
- The error [AUR3401](../developer-guides/error-messages/router/aur3401.md)

**Solutions**:

#### Check Route Configuration
```typescript
// ❌ Common mistake - Missing quotes around path
@route({
  routes: [
    { path: home, component: Home } // Missing quotes
  ]
})

// ✅ Correct
@route({
  routes: [
    { path: 'home', component: Home }
  ]
})
```

#### Verify Route Registration
```typescript
// ✅ Ensure routes are properly registered
@route({
  routes: [
    { path: ['', 'home'], component: Home }, // Multiple paths
    { path: 'about', component: About }
  ]
})
export class App {}

// ✅ Or using static routes
export class App {
  static routes = [
    { path: 'home', component: Home }
  ];
}
```

#### Debug Route Matching
```typescript
// Enable router debugging in main.ts
// For debugging only. RC.2 needs an explicit sink.
// Chrome hides the debug messages until the level "Verbose" is selected there
import Aurelia from 'aurelia';
import { ConsoleSink, LoggerConfiguration, LogLevel } from '@aurelia/kernel';
import { RouterConfiguration } from '@aurelia/router';
import { MyApp } from './my-app';

Aurelia
  .register(
    RouterConfiguration,
    LoggerConfiguration.create({ level: LogLevel.trace, sinks: [ConsoleSink] })
  )
  .app(MyApp)
  .start();
```

### 2. Component Not Loading

**Problem**: Route matches but component doesn't appear.

**Debugging Steps**:

#### 1. Check Viewport Configuration
```html
<!-- ❌ Missing viewport -->
<nav>
  <a href="home">Home</a>
</nav>
<!-- No au-viewport! -->

<!-- ✅ Correct -->
<nav>
  <a href="home">Home</a>
</nav>
<au-viewport></au-viewport>
```

#### 2. Verify Component Registration
```typescript
// ✅ Register components if using string references
// main.ts
au.register(
  HomeComponent,
  AboutComponent
);

// ✅ Or use direct component references
@route({
  routes: [
    { path: 'home', component: HomeComponent } // Direct reference
  ]
})
```

#### 3. Check Component Lifecycle
```typescript
import type { IRouteViewModel, Params } from '@aurelia/router';

export class MyComponent implements IRouteViewModel {
  canLoad(params: Params): boolean | Promise<boolean> {
    console.log('canLoad called', params);
    return true; // Make sure this returns true
  }

  loading(params: Params): void | Promise<void> {
    console.log('loading called', params);
    // Check for errors here
  }
}
```

### 3. Navigation Not Working

**Problem**: Clicking links or calling router.load() doesn't navigate.

**Common Causes and Fixes**:

#### 1. External Links Blocking Router
```html
<!-- ❌ External attribute blocks router -->
<a href="internal-route" external>Link</a>

<!-- ✅ Remove external for internal links -->
<a href="internal-route">Link</a>

<!-- ✅ Use external only for external links -->
<a href="https://example.com" external>External Link</a>
```

#### 2. Href vs Load Attribute Conflicts
```html
<!-- ❌ Don't mix href and load -->
<a href="route1" load="route2">Conflicting</a>

<!-- ✅ Use one or the other -->
<a href="route1">With Href</a>
<a load="route2">With Load</a>
```

#### 3. Router Configuration Issues
```typescript
// ❌ RouterConfiguration not registered: the router handles no link, and every viewport stays empty
Aurelia.app(MyApp).start();

// ✅ Proper router startup
Aurelia
  .register(RouterConfiguration.customize({
    // Your config
  }))
  .app(MyApp)
  .start();

// The router starts with the application. Don't call `router.start(true)` yourself
```

#### 4. A relative path in code starts at the root component

**Symptom**: `await this.router.load('../1')` or `await this.router.load('details')`, called on `IRouter` in a component, goes to a route of the root component or fails with [AUR3401](../developer-guides/error-messages/router/aur3401.md), yet `<a load="../1">` in the same component's template works.

**Why it happens**: A relative path starts at the component that owns it, never at the current URL. Which component that is depends only on where the path is written:

| Where the path is written | The component that owns it |
|---------------------------|----------------------------|
| An `href` or `load` attribute | The routed component whose template has the link |
| A call on `IContextRouter` | The component that injected it |
| A call that passes the `context` [navigation option](./navigating.md#using-navigation-options) | The component that you pass |
| A call on `IRouter` without `context` | The root component, so `router.load('reports')` is the same as `router.load('/reports')` |

Each `../` at the start goes up one level before the lookup begins. At the root, a further `../` changes nothing. In a development build, a path that starts with `../` and is passed to `IRouter` without a `context` option logs the warning [AUR3415](../developer-guides/error-messages/router/aur3415.md), which names `IContextRouter` and the `context` option.

**Fix**: In a component, inject `IContextRouter`, so that a path in your code means what the same path means in the component's template. `IRouter` is the router of the application. Use it in the root component and in code that belongs to no component, such as a service, and give it paths that start with `/`.

```typescript
import { resolve } from '@aurelia/kernel';
import { IContextRouter } from '@aurelia/router';

export class StepNavigator {
  private readonly router = resolve(IContextRouter);

  async previousStep() {
    // One level up: the route `1` next to this step
    await this.router.load('../1');
  }
}
```

`IRouter` is the router of the application, so a route id that you give to it without the `context` option is looked up among the routes of the root component only.

#### 5. A link from a page to a route next to it

**Symptom**: `<a load="billing">` in the template of `Settings` opens `billing`, one of its child routes. A page of `Settings`, such as `Profile`, needs a link or a call that opens the same route. The same `<a load="billing">` in the template of `Profile` keeps the page when it is clicked and logs [AUR3401](../developer-guides/error-messages/router/aur3401.md), also where a `fallback` is configured, and `this.router.load('billing')` in `Profile` is rejected with it.

**Why it happens**: A relative path starts at the component that owns it, never at the current URL. The link in `Profile` belongs to `Profile`, and `billing` is a route of `Settings`, one level above the page. `billing` is looked up among the child routes of `Profile`, which has none and no `<au-viewport>`, and no `fallback` is asked for it. In a development build the message of AUR3401 names `../billing`. Each `../` at the start goes up one level before the lookup begins.

**Fix**: Write `../billing` to name the route next to the page, or write a path from the root. [Moving a link from a layout into a page](./route-expression-syntax.md#moving-a-link-from-a-layout-into-a-page) shows how to find out which route a link opens.

```typescript
// my-app.ts
@route({
  routes: [
    { path: 'settings', component: Settings },
  ],
})
export class MyApp {}

// settings.ts
@route({
  routes: [
    { path: 'profile', component: Profile },
    { path: 'billing', component: Billing },
  ],
})
export class Settings {}
```

```html
<!-- profile.html: Profile has no child routes -->

<!-- Works: one level up, among the routes of Settings -->
<a load="../billing">Billing</a>

<!-- Works: from the root -->
<a load="/settings/billing">Billing</a>
```

In code, `IContextRouter` of `Profile` takes the same paths: `this.router.load('../billing')`.

In `settings.html`, `<a load="billing">` opens the same route, because `billing` is a child route of `Settings`.

#### 6. A `route:` value is a path

On RC.2, a `route` value can still be read as a path. The object call below can throw AUR3400 there. Use `load="/orders/42"` and `router.load('/orders/42')` on either version.

**Symptom**: `<a load="route: orders/42">` logs [AUR3405](../developer-guides/error-messages/router/aur3405.md) and renders no `href`. In code, `load({ route: 'orders/42' })` rejects with the same error. In a development build, the message says that the value looks like a path, and that `route` takes a route id or a component.

**Why it happens**: `route:` takes a route id or a component, never a path. A route id is looked up among the routes of the component that owns the link or the call, then among the routes of each component above it, nearest first. So a page reaches a route of its layout, and a route of the root, by the route id alone.

**Fix**: Move a path to the plain value of `load`, or name the route by its route id.

```typescript
// my-app.ts
@route({
  routes: [
    { path: 'orders', component: OrderList },
    { id: 'order', path: 'orders/:id', component: OrderDetail },
  ],
})
export class MyApp {}
```

```html
<!-- order-list.html: OrderList has no child routes -->

<!-- Fails with AUR3405 -->
<a load="route: orders/42">Order 42</a>

<!-- Works: the route id `order` is found one level up, among the routes of MyApp -->
<a load="route: order; params.bind: { id: 42 }">Order 42</a>

<!-- Works: a path. `../` goes up to the routes of MyApp -->
<a load="../orders/42">Order 42</a>
<a load="/orders/42">Order 42</a>
```

If this appeared after an upgrade from a release candidate, see the [router migration guide](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md).

#### 7. A route id is not found from this component

**Symptom**: `<a load="route: invoice; params.bind: { id: 7 }">` logs [AUR3405](../developer-guides/error-messages/router/aur3405.md) and renders no `href`, or `load({ route: 'invoice', params: { id: '7' } })` rejects with it, although a route with that route id exists elsewhere in the application. In a development build, the message lists the routing contexts that were searched, nearest first, with the route ids that each one knows, and says how a route elsewhere in the application is reached.

**Why it happens**: A route id is looked up among the routes of the component that owns the link or the call, then among the routes of each component above it, nearest first. The lookup goes up and never down or sideways. A route id that is not found is never retried as a path and never lands on a `fallback` route.

**Fix**: A route elsewhere in the application is reached by a path, or through a route that the lookup does find, with `children`.

```typescript
// my-app.ts
@route({
  routes: [
    { path: 'orders', component: Orders },
    { path: 'billing', component: Billing },
  ],
})
export class MyApp {}

// billing.ts
@route({
  routes: [
    { id: 'invoice', path: 'invoices/:id', component: Invoice },
  ],
})
export class Billing {}
```

```html
<!-- orders.html: `invoice` is a route of Billing, and Billing is not above Orders -->

<!-- Fails with AUR3405 -->
<a load="route: invoice; params.bind: { id: 7 }">Invoice 7</a>

<!-- Works: `billing` is a route of MyApp, and `invoice` is a child route of Billing -->
<a load.bind="{ route: 'billing', children: [{ route: 'invoice', params: { id: 7 } }] }">Invoice 7</a>

<!-- Works: a path -->
<a load="/billing/invoices/7">Invoice 7</a>
```

A route that has no `id` is known by its first route path, which is why `route: 'billing'` finds the route `billing` here.

#### 8. Two routes of one component share a route id

**Symptom**: `<a load="route: details; params.bind: { id: 42 }">` logs [AUR3406](../developer-guides/error-messages/router/aur3406.md) and renders no `href`, or `load({ route: 'details', params: { id: '42' } })` rejects with it. The message names the route paths of both routes.

**Why it happens**: A route id names one route, and the routes of the component in which the route id was found give it to two.

**Fix**: Give each route of a component its own `id`.

```typescript
// my-app.ts, conflict: two routes of MyApp have the route id `details`
@route({
  routes: [
    { id: 'details', path: 'orders/:id', component: OrderDetail },
    { id: 'details', path: 'products/:id', component: ProductDetail },
  ],
})
export class MyApp {}
```

```typescript
// my-app.ts, fixed: each route has its own route id
@route({
  routes: [
    { id: 'order', path: 'orders/:id', component: OrderDetail },
    { id: 'product', path: 'products/:id', component: ProductDetail },
  ],
})
export class MyApp {}
```

The same route id among the routes of two different components is not a conflict. Where two levels have a route with the same route id, the nearer one is found.

#### 9. A link uses a route id as a string

**Symptom**: `<a load="home">`, `<a href="home">`, or `load('home')` fails with [AUR3401](../developer-guides/error-messages/router/aur3401.md) or shows the `fallback` route, where `home` is the `id` of a route but not one of its route paths. In a development build, the router also logs the warning [AUR3413](../developer-guides/error-messages/router/aur3413.md), which gives the path to the route and its route id in `route`, even when a `fallback` route handles the path. In that build, AUR3401 names the same two.

**Why it happens**: A string is a path. It is matched against the route paths of the configured routes and never against their route ids.

**Fix**: Write the route's path, or name the route by its route id with `route:`.

```typescript
// my-app.ts
@route({
  routes: [
    { id: 'home', path: 'welcome', component: Home },
  ],
})
export class MyApp {}
```

```html
<!-- my-app.html -->

<!-- Fails: no route has the route path `home` -->
<a load="home">Home</a>

<!-- Works: the path -->
<a load="welcome">Home</a>

<!-- Works: the route id -->
<a load="route: home">Home</a>
```

If this appeared after an upgrade from a release candidate, see the [router migration guide](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md).

### 4. Parameters Not Available

**Problem**: Route parameters are undefined or not accessible.

**Debugging**:

#### 1. Check Parameter Definition
```typescript
// ❌ Incorrect parameter syntax
@route({
  routes: [
    { path: 'product/id', component: ProductComponent } // Missing :
  ]
})

// ✅ Correct parameter syntax
@route({
  routes: [
    { path: 'product/:id', component: ProductComponent }
  ]
})
```

#### 2. Access Parameters Correctly
```typescript
import { resolve } from '@aurelia/kernel';
import { ICurrentRoute, type IRouteViewModel, type Params } from '@aurelia/router';

export class ProductComponent implements IRouteViewModel {
  private productId?: string;

  canLoad(params: Params): boolean {
    console.log('All params:', params); // Debug output
    this.productId = params.id; // Access parameter
    return true;
  }

  // ✅ Alternative: Use ICurrentRoute
  private currentRoute = resolve(ICurrentRoute);

  // Call this after the navigation, for example when a button is clicked.
  // In `attached()`, the values are still those of the previous page.
  logParameters() {
    const paramInfo = this.currentRoute.parameterInformation[0];
    console.log('Parameter info:', paramInfo?.params);
  }
}
```

### 5. Query Parameters Issues

**Problem**: Query parameters not working or not accessible.

**Solutions**:

#### 1. Setting Query Parameters
```typescript
// ✅ Recommended: let the router stringify query parameters for you
await this.router.load('search', {
  queryParams: {
    q: 'search term',
    page: '1'
  }
});

// ✅ Also supported: include query (and fragment) directly in the instruction string
await this.router.load('search?q=term#results');

// Change only the query: a string that starts with `?` keeps the page that is open
await this.router.load('?page=2');
```

A string that starts with `?` names no route. It keeps the page that is open and replaces its query.

On 2.0.0, with the default transition plan, a query-only navigation keeps the page and its viewports. On RC.2 it can take you back to the start page instead. In the newer router, no component is created again and no `canLoad`, `loading`, `canUnload` or `unloading` hook runs. The components that are shown can read the new query from `ICurrentRoute`. It does not matter which component makes the call, or whether it uses `IRouter` or `IContextRouter`: a query belongs to the URL, not to a level.

#### 2. Reading Query Parameters
```typescript
import { resolve } from '@aurelia/kernel';
import { ICurrentRoute } from '@aurelia/router';

export class SearchComponent {
  private currentRoute = resolve(ICurrentRoute);

  // ✅ Read from URLSearchParams
  // In `attached()`, the query is still that of the previous page
  get searchTerm() {
    return this.currentRoute.query.get('q');
  }

  get page() {
    return parseInt(this.currentRoute.query.get('page') || '1');
  }
}
```

### 6. Hash Routing Issues

**Problem**: Hash routing not working correctly.

Register this configuration in `main.ts` instead of `RouterConfiguration`:

```typescript
RouterConfiguration.customize({
  useUrlFragmentHash: true
})
```

In the `head` of `index.html`, for an app served at the root:

```html
<base href="/">
```

In hash mode the router keeps its path behind the `#` of the URL, so a string that starts with `#` is a path there and not a fragment. `#/products/42` in a link or in a `load()` call is the path `/products/42`.

### 7. Push State Routing Issues

**Problem**: Push state routing not working, especially on refresh.

**Solutions**:

#### 1. Server Configuration
```typescript
// ✅ Configure your server for SPA routing
// Example: Express.js
app.get(/.*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});
```

#### 2. Base Tag Configuration
```html
<!-- ✅ Correct base tag -->
<base href="/">

<!-- ❌ Incorrect - empty base href breaks URL resolution -->
<base href="">
```

### 8. A Pane Is Missing After Reload

**Symptom**: After a navigation, two sibling viewports show content. After a reload or the Back button, one of them is empty or shows its default again. In a development build, the navigation logs the warning [AUR3407](../developer-guides/error-messages/router/aur3407.md), which names the viewport.

**Why it happens**: The URL is a plain path and contains no viewport names. What a plain path cannot carry of sibling viewports is not part of the URL, so it is lost on reload and on Back.

**Fix**: Make the layout follow from the route configuration, so that a plain path is enough to restore it. Declare `viewport` on the route, and let the other viewport show its `default`.

```typescript
// my-app.ts
@route({
  routes: [
    { path: 'products', component: ProductList },
    { path: 'details/:id', component: ProductDetail, viewport: 'right' },
  ],
})
export class MyApp {}
```

```html
<!-- my-app.html -->
<au-viewport name="left" default="products"></au-viewport>
<au-viewport name="right"></au-viewport>
```

The URL `/details/42` now opens `ProductDetail` in `right`, because its route declares that viewport, and `ProductList` in `left`, because it is the default of that viewport.

If the viewports are independent of each other and all of them must be in the URL, register [`LegacyUrlSyntax`](./router-configuration.md#legacy-url-syntax). See [Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url).

### 9. Old URLs That Contain `@name` or `+`

Use the following registration only after upgrading all your Aurelia packages together. `LegacyUrlSyntax` is not exported by RC.2.

The examples in this section use these routes. In the legacy URL syntax, `items(id=42)` names the route by its route id, `items`, and `@main` names the viewport `main`.

```typescript
// my-app.ts
@route({
  routes: [
    { path: 'about', component: About },
    { path: 'home', component: Home },
    { path: 'chat', component: Chat },
    { id: 'items', path: 'items/:id', component: Item },
  ],
})
export class MyApp {}
```

```html
<!-- my-app.html -->
<au-viewport name="main"></au-viewport>
<au-viewport name="side"></au-viewport>
```

**Symptom**: A bookmark or shared link whose URL contains `@name`, `+`, or parameters in parentheses, such as `/about@main`, `/home+chat@side`, or `/items(id=42)`, does not open the page it was saved for. It fails with [AUR3401](../developer-guides/error-messages/router/aur3401.md), whose message then names `LegacyUrlSyntax`, or it shows the `fallback` route, and then a development build logs the warning [AUR3414](../developer-guides/error-messages/router/aur3414.md), which names it too. When the last segment is a route parameter, it opens the page with a wrong parameter value and no error: `/items/42@main` opens the item with the id `42@main`.

In a production build, the code of such an error ends with the parameter `LegacyUrlSyntax`, as in `AUR3401:about@main:my-app:default:about@main:my-app:LegacyUrlSyntax`. Where a `fallback` route answers, a production build prints nothing.

**Why it happens**: URLs are plain paths, and `+`, `@`, and parentheses are ordinary characters in a path. URLs that were saved in the legacy URL syntax use these characters to name sibling viewports, a viewport, and parameters.

**Fix**: Register `LegacyUrlSyntax` next to `RouterConfiguration`. The router then reads a URL in the legacy URL syntax first and rewrites it to the URL that it writes itself: `/about@main` becomes `/about`, and `/items(id=42)` becomes `/items/42`.

```typescript
import Aurelia from 'aurelia';
import { RouterConfiguration, LegacyUrlSyntax } from '@aurelia/router';
import { MyApp } from './my-app';

Aurelia
  .register(RouterConfiguration, LegacyUrlSyntax)
  .app(MyApp)
  .start();
```

See [Legacy URL syntax](./router-configuration.md#legacy-url-syntax). If the URLs were written by a release candidate of Aurelia 2, the [router migration guide](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md) has the rest of what changes.

`LegacyUrlSyntax` applies to URLs only. A string in a template or in code is always a path, so `load="details/42@right"` is the path `details/42@right` with or without the registration. When such a string matches no route, a development build logs the warning [AUR3414](../developer-guides/error-messages/router/aur3414.md), which says what to write in its place. Pass parameters with `params`, name a viewport with `viewport`, and give the routes of several viewports as an array. See [Navigating](./navigating.md).

## Debugging Techniques

### 1. Enable Router Logging

```typescript
// main.ts - Enable detailed router logging
// For debugging only. RC.2 needs an explicit sink.
// Chrome hides the debug messages until the level "Verbose" is selected there
import Aurelia from 'aurelia';
import { ConsoleSink, LoggerConfiguration, LogLevel } from '@aurelia/kernel';
import { RouterConfiguration } from '@aurelia/router';
import { MyApp } from './my-app';

Aurelia
  .register(
    RouterConfiguration,
    LoggerConfiguration.create({
      level: LogLevel.trace,
      sinks: [ConsoleSink],
      colorOptions: 'colors'
    })
  )
  .app(MyApp)
  .start();
```

### 2. Router Event Monitoring

```typescript
// Debug navigation with events
// Create it in the root component: routerDebugger = resolve(RouterDebugger);
import { resolve } from '@aurelia/kernel';
import { IRouterEvents } from '@aurelia/router';

export class RouterDebugger {
  constructor() {
    const routerEvents = resolve(IRouterEvents);
    
    routerEvents.subscribe('au:router:navigation-start', (event) => {
      console.log('🚀 Navigation started:', event);
    });
    
    routerEvents.subscribe('au:router:navigation-end', (event) => {
      console.log('✅ Navigation completed:', event);
    });
    
    routerEvents.subscribe('au:router:navigation-error', (event) => {
      console.error('❌ Navigation failed:', event);
    });
    
    routerEvents.subscribe('au:router:navigation-cancel', (event) => {
      console.warn('⚠️ Navigation cancelled:', event);
    });
  }
}
```

### 3. Route State Inspection

```typescript
// Inspect current router state
// Create it in the root component: routerInspector = resolve(RouterInspector);
import { resolve } from '@aurelia/kernel';
import { ICurrentRoute, IRouter } from '@aurelia/router';

export class RouterInspector {
  private router = resolve(IRouter);
  private currentRoute = resolve(ICurrentRoute);

  inspectState() {
    console.log('=== Router State ===');
    console.log('Is navigating:', this.router.isNavigating);
    console.log('Current path:', this.currentRoute.path);
    console.log('Current URL:', this.currentRoute.url);
    console.log('Route tree:', this.router.routeTree);
    console.log('Parameter info:', this.currentRoute.parameterInformation);
    console.log('Query params:', Array.from(this.currentRoute.query.entries()));
  }
}
```

### 4. Component Lifecycle Debugging

```typescript
import type { IRouteViewModel, Params, RouteNode } from '@aurelia/router';

export class DebugComponent implements IRouteViewModel {
  canLoad(params: Params, next: RouteNode, current: RouteNode | null): boolean {
    console.log('canLoad:', { params, next: next.path, current: current?.path });
    return true;
  }

  loading(params: Params, next: RouteNode, current: RouteNode | null): void {
    console.log('loading:', { params, next: next.path, current: current?.path });
  }

  canUnload(next: RouteNode | null, current: RouteNode): boolean {
    console.log('canUnload:', { next: next?.path, current: current.path });
    return true;
  }

  unloading(next: RouteNode | null, current: RouteNode): void {
    console.log('unloading:', { next: next?.path, current: current.path });
  }
}
```

## Performance Issues

### 1. Slow Route Loading

**Causes and Solutions**:

#### 1. Large Component Bundles
```typescript
// ❌ Large synchronous imports
import { HugeComponent } from './huge-component';

@route({
  routes: [
    { path: 'huge', component: HugeComponent }
  ]
})

// ✅ Use dynamic imports for large components
@route({
  routes: [
    { path: 'huge', component: () => import('./huge-component') }
  ]
})
```

#### 2. Heavy Lifecycle Operations
```typescript
export class OptimizedComponent implements IRouteViewModel {
  // ❌ Heavy operations in canLoad
  async canLoad(params: Params): Promise<boolean> {
    await this.loadHeavyData(); // Blocks navigation
    return true;
  }

  // ✅ Move heavy operations to loading
  canLoad(params: Params): boolean {
    return true; // Quick validation only
  }

  async loading(params: Params): Promise<void> {
    // Heavy operations here don't block navigation decision,
    // but the page still appears only when the data is there.
    // To show the page first, start them without `await` and catch their errors
    await this.loadHeavyData();
  }
}
```

### 2. Memory Leaks

**Common Causes**:

#### 1. Event Subscriptions Not Cleaned Up
```typescript
import { type IDisposable, resolve } from '@aurelia/kernel';
import { IRouterEvents, NavigationEndEvent } from '@aurelia/router';

export class ComponentWithSubscription {
  private routerEvents = resolve(IRouterEvents);
  private subscription?: IDisposable;

  // An arrow function keeps `this`
  private handleNavigation = (event: NavigationEndEvent) => {
    console.log('Navigation completed:', event.id);
  };

  attached() {
    this.subscription = this.routerEvents.subscribe(
      'au:router:navigation-end',
      this.handleNavigation
    );
  }

  // ✅ Always clean up subscriptions
  detaching() {
    this.subscription?.dispose();
  }
}
```

#### 2. Large Route Trees
```typescript
// ✅ Monitor route tree size
import { resolve } from '@aurelia/kernel';
import { IRouter, RouteNode } from '@aurelia/router';

export class RouteTreeMonitor {
  private router = resolve(IRouter);

  inspectRouteTree() {
    const routeTree = this.router.routeTree;
    const nodeCount = this.countNodes(routeTree.root);
    
    if (nodeCount > 100) {
      console.warn('Large route tree detected:', nodeCount, 'nodes');
    }
  }

  private countNodes(node: RouteNode): number {
    return 1 + node.children.reduce((sum, child) => sum + this.countNodes(child), 0);
  }
}
```

## Development vs Production Issues

### 1. Works in Development but Not Production

**Common Causes**:

#### 1. Build Configuration
```typescript
// ✅ Check dynamic imports are supported
// webpack.config.js
module.exports = {
  output: {
    chunkFilename: '[name].[chunkhash].js'
  }
};
```

#### 2. Base Path Configuration
```typescript
// ✅ Environment-specific base paths
const basePath = process.env.NODE_ENV === 'production' 
  ? '/my-app/' 
  : '/';

RouterConfiguration.customize({
  basePath
});
```

### 2. Different Behavior Between Hash and Push State

```typescript
// ✅ Test both modes during development
// Use environment variable to switch (Vite passes only variables that start with VITE_)
RouterConfiguration.customize({
  useUrlFragmentHash: import.meta.env.VITE_USE_HASH_ROUTING === 'true'
});
```

## Error Messages and Solutions

### Common Error Messages

1. **[AUR3401](../developer-guides/error-messages/router/aur3401.md): "Neither the route ... matched any configured route"**
   - Check route configuration
   - Verify fallback routes
   - Enable route logging

2. **[AUR3552](../developer-guides/error-messages/router/aur3552.md): "Could not find a CustomElement named ..."**
   - Verify component registration
   - Check import statements
   - Confirm component exports

3. **The event [`au:router:navigation-cancel`](./router-events.md)**
   - Check lifecycle hooks
   - Verify canLoad/canUnload return values
   - Look for thrown exceptions

4. **[AUR3174](../developer-guides/error-messages/router/aur3174.md): "Failed to resolve ..."**
   - Ensure `<au-viewport>` is present
   - Check viewport names match
   - Verify viewport hierarchy

5. **"... `.loading is not a function`", or another name of a [router hook](./routing-lifecycle.md#hook-summary)**
   - The page has a field with the name of a hook, such as `loading = false`
   - Rename the field, for example to `isLoading`

## Quick Debugging Checklist

### ✅ Router Setup
- [ ] RouterConfiguration registered
- [ ] No call to `router.start(true)`: the router starts with the application
- [ ] Base tag configured correctly
- [ ] Server configured for SPA (if using push state)

### ✅ Route Configuration
- [ ] Routes properly defined
- [ ] Paths have correct syntax
- [ ] Components imported/registered
- [ ] Fallback routes configured

### ✅ Navigation
- [ ] Viewports present in templates
- [ ] Links don't have conflicting attributes
- [ ] External links marked as external
- [ ] Navigation calls handle errors

### ✅ Components
- [ ] Lifecycle hooks return correct values
- [ ] Parameters accessed correctly
- [ ] Subscriptions cleaned up
- [ ] Error handling implemented

This troubleshooting guide provides practical solutions for the most common router issues, helping developers quickly identify and resolve routing problems.
