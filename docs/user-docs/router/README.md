# Router Quick Reference

These examples target 2.0.0. On 2.0.0-rc.2, use paths such as `'/users/42'` in calls to `load()`. The `{ route: ... }` and `{ path: ... }` instructions below were added later.

If your application uses a release candidate of the router, read [Migrating from the release candidates](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md) first: it lists what changes in your templates and code, and how to find it.

## Table of Contents
- [Getting Started](#getting-started)
- [Navigation](#navigation)
- [Route Parameters](#route-parameters)
- [Route Protection](#route-protection)
- [Lifecycle Hooks](#lifecycle-hooks)
- [Advanced Topics](#advanced-topics)
- [Troubleshooting](#troubleshooting)

---

## Getting Started

### How do I install and configure the router?
Use the same version of `@aurelia/router` as `aurelia`. Check with `npm ls aurelia`. If your app uses the latest version, run:

```bash
npm i @aurelia/router
```

Otherwise specify the version, for example `npm i @aurelia/router@2.0.0-rc.2` for an RC.2 app. If the matching router is already installed, skip this step.

In `main.ts`, register the router before starting the app. Keep your existing registrations.

```typescript
import Aurelia from 'aurelia';
import { RouterConfiguration } from '@aurelia/router';
import { MyApp } from './my-app';

Aurelia
  .register(RouterConfiguration.customize({
    useUrlFragmentHash: false,  // Clean URLs (default)
    historyStrategy: 'push',     // Browser history
  }))
  .app(MyApp)
  .start();
```
[Full configuration options →](./router-configuration.md)

### How do I define routes?
Add the route table to your root component. Import your `Home`, `About` and `UserDetail` page classes first.

```typescript
import { route } from '@aurelia/router';

@route({
  routes: [
    { path: ['', 'home'], component: Home, title: 'Home' },
    { path: 'about', component: About, title: 'About' },
    { id: 'user', path: 'users/:id', component: UserDetail }
  ]
})
export class MyApp {}
```
[Configuring routes →](./configuring-routes.md)

### How do I set up a viewport?
```html
<!-- In your root component template -->
<nav>
  <a href="home">Home</a>
  <a href="about">About</a>
</nav>

<au-viewport></au-viewport>
```
[Viewports documentation →](./viewports.md)

### How do I use hash-based routing instead of clean URLs?
```typescript
RouterConfiguration.customize({
  useUrlFragmentHash: true  // URLs like /#/about
})
```
[Hash vs PushState routing →](./router-configuration.md#choose-between-hash-and-pushstate-routing-using-useurlfragmenthash)

---

## Navigation

### How do I create navigation links?
```html
<!-- href and load take a path -->
<a href="about">About</a>
<a load="users/42">User 42</a>

<!-- load also takes a route id, in route, with the values of its parameters in params -->
<a load="route: user; params.bind: { id: userId }">User Profile</a>
```
A path that starts with `/` starts at the root of your application, wherever you write it. Every other path is relative. A relative path starts at the component that owns it, never at the current URL. The links above are in the template of the root component.

The **route id** is a name for the route that does not appear in the URL. You navigate to a route by its route id with `route`, and give the values for the parameters of its route path in `params`.

[Navigation methods →](./navigating.md) | [Path syntax →](./route-expression-syntax.md)

### How do I navigate programmatically?

With the routes above, this method opens `/users/42` when you pass `'42'`:

```typescript
import { IContextRouter } from '@aurelia/router';
import { resolve } from 'aurelia';

export class MyComponent {
  private readonly router = resolve(IContextRouter);

  navigateToUser(id: string) {
    return this.router.load(`/users/${encodeURIComponent(id)}`);
  }
}
```

**On 2.0.0**, to use the route id and open the profile tab, replace the `return` statement with this one. On RC.2, keep the path above: the object below gives AUR3400.

```typescript
return this.router.load(
  { route: 'user', params: { id } },
  { queryParams: { tab: 'profile' } }
);
```

A caller can `await` the returned promise in a `try` block. Returning it from a click handler doesn't handle a rejection. See [Handling navigation errors](./error-handling.md).

In a component, inject `IContextRouter`, so that a path in your code means what the same path means in the component's template. `IRouter` is the router of the application. Use it in the root component and in code that belongs to no component, such as a service, and give it paths that start with `/`.

[Using the Router API →](./navigating.md#using-the-router-api)

### How do I highlight the active link?
On RC.2 use the second link below, `load="home"`. That release has no `path:` binding on `load` and can mark a different path of the same route as inactive.

```typescript
// Configure active class globally
RouterConfiguration.customize({
  activeClass: 'active'
})
```
```html
<!-- Bind the active state with the active property of load -->
<a load="path: home; active.bind: isHomeActive">Home</a>

<!-- Or use the configured active class -->
<a load="home">Home</a>  <!-- Gets 'active' class automatically -->
```
A link with the `load` attribute is active while the routes that its target names are shown, with the values that the target has for their parameters. The `href` attribute does not track this: use `load` for a link that shows where the user is. On 2.0.0, with the routes above, `load="home"` is active at `/` and at `/home`.

[Active CSS class →](./router-configuration.md#configure-active-class)

### How do I navigate to parent routes from nested components?
For a sibling page, go up one level with `../`. On RC.2 use the first link below. The second looks up a route id on the parent in 2.0.0. See [Which link to write](./route-expression-syntax.md#which-link-to-write).

```html
<!-- Each ../ at the start goes up one level before the lookup begins -->
<a href="../sibling">Go to sibling route</a>

<!-- A route id is looked up among the routes of the component that owns the link or the call,
     then among the routes of each component above it, nearest first -->
<a load="route: sibling">Sibling</a>
```
[Ancestor navigation →](./navigating.md#navigate-in-current-and-ancestor-routing-context)

### How do I pass query parameters?
```typescript
// Programmatically
router.load('/search', {
  queryParams: { q: 'aurelia', page: '1' }
});
// Result: /search?q=aurelia&page=1
```

To replace the query later on 2.0.0, use a query-only string. On RC.2 include the path, as in the first example: a call from the root with only a query can leave the search page.

```typescript
router.load('?q=aurelia&page=2');
// Result, while /search is open: /search?q=aurelia&page=2
```
[Query parameters →](./navigating.md#using-navigation-options)

### How do I handle external links?

**Good news**: External links work automatically! The router automatically ignores:

```html
<!-- These automatically bypass the router (no special attributes needed!) -->
<a href="https://example.com">External site</a>
<a href="mailto:test@example.com">Email</a>
<a href="tel:+1234567890">Phone</a>
<a href="//cdn.example.com/file.pdf">Protocol-relative</a>
<a href="ftp://files.example.com">FTP</a>

<!-- Also bypassed: -->
<a href="/internal" target="_blank">New tab</a>
<a href="/internal" target="other">Named target</a>
```

**Only use `external` attribute for edge cases:**
```html
<!-- When URL looks internal but should bypass router -->
<a href="/api/download" external>API endpoint</a>
<a href="/old-page.html" external>Legacy HTML page</a>
```

**How it works**: The router uses the `URL` constructor to check if a link is external. Any URL that can be parsed without a base (like `https://`, `mailto:`, etc.) is automatically treated as external.

[Bypassing the router →](./navigating.md#bypassing-the-href-custom-attribute)

---

## Route Parameters

### How do I define route parameters?
```typescript
@route({
  routes: [
    { path: 'users/:id', component: UserDetail },           // Required
    { path: 'posts/:id?', component: PostDetail },          // Optional
    { path: 'files/*path', component: FileViewer },         // Wildcard
    { path: 'items/:id{{^\\d+$}}', component: ItemDetail }, // Constrained
  ]
})
```
[Path and parameters →](./configuring-routes.md#path-and-parameters)

### How do I access route parameters in my component?
```typescript
import type { IRouteViewModel, Params } from '@aurelia/router';

export class UserDetail implements IRouteViewModel {
  userId: string | undefined;

  canLoad(params: Params) {
    this.userId = params.id;
    return true;
  }
}
```
[Lifecycle hooks →](./routing-lifecycle.md)

### How do I get all parameters including from parent routes?
```typescript
import { IRouteContext } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class NestedComponent {
  private readonly routeContext = resolve(IRouteContext);

  attached() {
    const allParams = this.routeContext.getRouteParameters<{
      companyId: string;
      projectId: string;
      userId: string;
    }>({ includeQueryParams: true });
  }
}
```
[Aggregate parameters →](./navigating.md#aggregate-parameters-with-getrouteparameters)
[Route parameters guide →](./route-parameters.md)

### How do I constrain parameters with regex?
```typescript
{
  path: 'users/:id{{^\\d+$}}',  // Only numbers
  component: UserDetail
}
```
[Constrained parameters →](./configuring-routes.md#constrained-parameters)

---

## Route Protection

### How do I protect routes (authentication)?
Save this example as `auth-hook.ts`. Import `AuthHook` in `main.ts` and [register it alongside the router](./router-hooks.md#quick-start-guide) before `.app(MyApp)`. Defining the class alone doesn’t run it. This example only checks for a stored value. For an asynchronous check, [wait for the result on reload](./outcome-recipes.md#id-1.-global-authentication-guard-for-all-routes).

```typescript
import { lifecycleHooks } from '@aurelia/runtime-html';
import type { IRouteViewModel, Params, RouteNode } from '@aurelia/router';

@lifecycleHooks()
export class AuthHook {
  canLoad(viewModel: IRouteViewModel, params: Params, next: RouteNode) {
    const isLoggedIn = !!localStorage.getItem('authToken');

    // Every page needs a signed-in user, unless its route has data: { public: true }
    if (!next.data?.public && !isLoggedIn) {
      return '/login';  // Redirect to the path /login
    }

    return true;  // Allow navigation
  }
}
```
Mark the login page as public, or it redirects to itself forever: `{ path: 'login', component: Login, data: { public: true } }`. If it's inside a layout, mark the route of the layout as well, because the hook runs for both.

A string that a hook returns is a path and never a route id ([Redirect from canLoad](./routing-lifecycle.md#redirect-to-another-view-from-canload)).

[Router hooks →](./router-hooks.md)

### How do I implement authorization (role-based access)?
Use the same imports as above and register `AuthorizationHook` with the router. **Replace `hasPermission` before relying on this hook.** The stub allows everyone through. Define a `forbidden` route that doesn’t require the permission.

```typescript
@lifecycleHooks()
export class AuthorizationHook {
  canLoad(viewModel: IRouteViewModel, params: Params, next: RouteNode) {
    const requiredPermission = next.data?.permission as string | undefined;

    if (requiredPermission && !this.hasPermission(requiredPermission)) {
      return 'forbidden';
    }

    return true;
  }

  private hasPermission(permission: string): boolean {
    // Check user permissions
    return true;
  }
}
```
```typescript
// In route configuration
{
  path: 'admin',
  component: AdminPanel,
  data: { permission: 'admin' }
}
```
[Router hooks example →](./router-hooks.md#example-1-authentication-and-authorization)

### How do I prevent navigation away from unsaved forms?
Set `isDirty` when the user edits the form and reset it after a successful save. For a working example and the limits of Back, see [the unsaved changes recipe](./outcome-recipes.md#id-3.-preventing-navigation-with-unsaved-changes).

```typescript
import type { IRouteViewModel, RouteNode } from '@aurelia/router';

export class EditForm implements IRouteViewModel {
  private isDirty = false;

  canUnload(next: RouteNode | null, current: RouteNode) {
    if (this.isDirty) {
      return confirm('You have unsaved changes. Leave anyway?');
    }
    return true;
  }
}
```
[canUnload hook →](./routing-lifecycle.md#canunload)

### How do I redirect based on conditions?
This guard uses your application's `authService` and assumes the destination routes exist at the root.
```typescript
export class Dashboard implements IRouteViewModel {
  canLoad(params: Params) {
    const userRole = this.authService.getRole();

    if (userRole === 'admin') {
      return 'admin/dashboard';
    } else if (userRole === 'user') {
      return 'user/dashboard';
    }

    return 'login';
  }
}
```
[Redirect from canLoad →](./routing-lifecycle.md#redirect-to-another-view-from-canload)

---

## Lifecycle Hooks

### How do I load data before showing a component?
```typescript
import { IRouteViewModel, Params } from '@aurelia/router';

export class UserDetail implements IRouteViewModel {
  user: User | null = null;

  async loading(params: Params) {
    this.user = await fetch(`/api/users/${params.id}`)
      .then(r => r.json());
  }
}
```
[loading hook →](./routing-lifecycle.md#loading)

### How do I run code after a component is fully loaded?
```typescript
export class Dashboard implements IRouteViewModel {
  loaded(params: Params) {
    // Track page view
    analytics.track('page_view', { page: 'dashboard' });

    // Scroll to top
    window.scrollTo(0, 0);
  }
}
```
[loaded hook →](./routing-lifecycle.md#loaded)

### When do lifecycle hooks run?
| Hook | When | Use For |
|------|------|---------|
| `canLoad` | Before activation | Guards, redirects, param validation |
| `loading` | After approval, before render | Data fetching, state setup |
| `loaded` | After render | Analytics, scroll, post-render effects |
| `canUnload` | Before deactivation | Unsaved changes warnings |
| `unloading` | Before removal | Cleanup, save drafts |

[Hook summary →](./routing-lifecycle.md#hook-summary)

### What's the difference between component hooks and router hooks?
- **Component hooks** (`IRouteViewModel`): Implemented on the component itself
- **Router hooks** (`@lifecycleHooks()`): Shared across multiple components

```typescript
// Component hook
export class MyComponent implements IRouteViewModel {
  canLoad(params: Params) {
    // Runs only for this component
    return true;
  }
}

// Router hook (shared)
@lifecycleHooks()
export class AuthHook {
  canLoad(viewModel: IRouteViewModel, params: Params) {
    // Runs for all components where this is registered
  }
}
```
[Router hooks vs component hooks →](./router-hooks.md#anatomy-of-a-lifecycle-hook)

---

## Advanced Topics

### How do I handle 404 / unknown routes?
```typescript
@route({
  routes: [
    { path: 'home', component: Home },
    { path: 'about', component: About },
    { path: 'not-found', component: NotFound }
  ],
  fallback: 'not-found'  // Shown for a path that no route matches; a path that starts with a name in a page is AUR3401
})
export class MyApp {}
```
[Fallback configuration →](./configuring-routes.md#fallback-redirecting-the-unknown-path)

### How do I create route aliases / redirects?
```typescript
@route({
  routes: [
    { path: '', redirectTo: 'home' },
    { path: 'about-us', redirectTo: 'about' },
    { path: 'home', component: Home },
    { path: 'about', component: About }
  ]
})
```
[Redirects →](./configuring-routes.md#redirect-to-another-path)

### How do I work with multiple viewports (sibling routes)?
These instructions and the plain URL below are for 2.0.0. On RC.2 use the [sibling viewport example](./viewports.md#sibling-viewports) with the relative link.

```html
<au-viewport name="left"></au-viewport>
<au-viewport name="right"></au-viewport>
```
```html
<!-- Load components into both viewports -->
<a load.bind="[{ path: 'products', viewport: 'left' }, { path: 'details/42', viewport: 'right' }]">Products + Details</a>
```
```typescript
// Programmatically
router.load([
  { route: Products, viewport: 'left' },
  { route: Details, params: { id: '42' }, viewport: 'right' }
]);
```
The URL is a plain path and carries only `products`, so after a reload the right viewport is empty. A development build warns about it (AUR3411 when the link binds, AUR3407 at the navigation): see [Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url).

[Sibling viewports →](./viewports.md#sibling-viewports)

### How do I implement nested/child routes?
```typescript
@route({
  routes: [
    {
      path: 'users/:id',
      component: UserLayout,
      // Child routes defined in UserLayout
    }
  ]
})
export class MyApp {}

// In UserLayout
@route({
  routes: [
    { path: '', component: UserProfile },
    { path: 'posts', component: UserPosts },
    { path: 'settings', component: UserSettings }
  ]
})
export class UserLayout {}
```
```html
<!-- UserLayout template -->
<h2>User: ${userId}</h2>
<nav>
  <a href="posts">Posts</a>
  <a href="settings">Settings</a>
</nav>
<au-viewport></au-viewport>
```
[Hierarchical routing →](./viewports.md#hierarchical-routing)
[Child routing playbook →](./child-routing.md)

### How do I lazy load routes?
```typescript
@route({
  routes: [
    { path: 'home', component: Home },
    // Dynamic import for lazy loading
    { path: 'admin', component: () => import('./admin/admin-panel') }
  ]
})
```

On RC.2 the import can start as soon as the routes are configured. In the newer router, with the default `useEagerLoading: false`, a route configured with a path and a component factory is registered without invoking the factory. Navigation by ID or path loads the selected route. If its import fails, that navigation rejects through the router's error handling, and a later navigation can try again.

Put the `id` and menu metadata (`title`, `nav`, and `data`) needed before loading in the parent route config. Parent values take precedence; the loaded component's `@route` can supply omitted values. An ID declared only on the component is unavailable until its factory resolves.

Looking up a component type with `router.load(Type)`, `generatePath(Type)`, or `load.bind` can invoke pending factories to find its configured path, even before navigation. Generating a nested path may also load a parent to inspect its child routes. See [component-type links](./navigating.md#using-the-route-view-model-class-as-route) and [path generation](./navigating.md#path-generation).

[Using inline import() →](./configuring-routes.md#using-inline-import)

### How do I set/change the page title?
These are separate excerpts: the route config, a call, a page hook and the router configuration.
```typescript
// Set a route node title part in route configuration
{
  path: 'about',
  component: About,
  title: 'About Us'
}

// Set a document title override for one navigation (used only when no buildTitle is configured)
router.load('/about', { title: 'Custom Title' });

// Set a route node title part after loading data
loading(params, next) {
  next.title = `About ${params.id}`;
}

// Custom title building
RouterConfiguration.customize({
  buildTitle(transition) {
    const title = transition.routeTree.root.getTitle(' - ');
    return title ? `${title} | My App` : 'My App';
  }
})
```
[Setting titles →](./configuring-routes.md#setting-the-title) | [Customizing titles →](./router-configuration.md#customizing-title)

### How do I generate URLs without navigating?
On RC.2, pass a path such as `'/users/42'` to `generatePath()`. The object below gives AUR3404 on that version.

```typescript
import { IRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class MyApp {
  private readonly router = resolve(IRouter);
  userPath = '';

  async attached() {
    // Generate path
    this.userPath = await this.router.generatePath({
      route: 'user',
      params: { id: '42' }
    });
    // Result: "users/42", a path from the root without a leading / ("/#/users/42" with useUrlFragmentHash)
  }
}
```
```html
<!-- In the template of the root component -->
<a href.bind="userPath">View User</a>
```
[Path generation →](./navigating.md#path-generation)

### How do I work with base paths (multi-tenant apps)?
```typescript
RouterConfiguration.customize({
  basePath: '/tenant1/app'  // All routes will be prefixed
})
```
```html
<base href="/tenant1/app">
```
[Base path configuration →](./router-configuration.md#configuring-basepath)

### How do I handle browser back/forward buttons?
If a guard can refuse to leave, [check the address and the page](./outcome-recipes.md#id-3.-preventing-navigation-with-unsaved-changes) after Back.
```typescript
// The router handles this automatically with historyStrategy

// To control history behavior per navigation:
router.load('/page', {
  historyStrategy: 'replace'  // Don't create history entry
});
```

Or, to add an entry instead:

```typescript
router.load('/page', {
  historyStrategy: 'push'  // Create history entry (default)
});
```
[History strategy →](./router-configuration.md#configure-browser-history-strategy)

### How do I access the current route information?
```typescript
import { ICurrentRoute } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class MyComponent {
  private readonly currentRoute = resolve(ICurrentRoute);

  // Use in bindings or read it after navigation (for example in event handlers).
  logCurrentRoute() {
    console.log('Current path:', this.currentRoute.path);
    console.log('Parameters:', this.currentRoute.parameterInformation);
  }
}
```
[Current route →](./current-route.md)

---

## Troubleshooting

### My routes don't work with clean URLs (no hash)
**Problem**: Getting 404 errors when refreshing or accessing routes directly

**Solution**:
1. Ensure `<base href="/">` is in your HTML
2. Configure server for SPA routing (return index.html for all routes)
3. Or use hash routing: `useUrlFragmentHash: true`

[PushState configuration →](./router-configuration.md#choose-between-hash-and-pushstate-routing-using-useurlfragmenthash)

### External links are triggering the router (rare)
**Problem**: External links somehow being handled by router

**This should NOT happen** - the router automatically ignores external links like `https://`, `mailto:`, `tel:`, etc.

**If it's happening:**
1. Check your link format - is it truly external?
2. You probably don't need the `external` attribute anymore
3. Links with protocol (`https://`, `mailto:`) are automatically bypassed

**Only needed for edge cases:**
```html
<!-- Internal-looking URLs that should bypass router -->
<a href="/api/download" external>API endpoint</a>
<a href="/static/old-page.html" external>Legacy page</a>
```

[Bypassing href →](./navigating.md#bypassing-the-href-custom-attribute)

### Navigation isn't working from nested components
**Problem**: Links to sibling routes not working. A sibling route is not a child route of the component that owns the link.

**Solution**: Use `../` prefix for parent context. In a development build of the newer router, AUR3401 can suggest the path with `../`. RC.2 doesn't give that hint.
```html
<a href="../sibling">Sibling Route</a>
```
[Ancestor navigation →](./navigating.md#navigate-in-current-and-ancestor-routing-context) | [AUR3401 →](../developer-guides/error-messages/router/aur3401.md)

### My lifecycle hooks aren't being called
**Problem**: `canLoad`, `loading`, etc. not executing

**Solution**: Make sure that a route shows the component. The router doesn't call these hooks on a component that is used as an element in a template. The `IRouteViewModel` interface is optional: it only adds type checks
```typescript
import { IRouteViewModel, Params } from '@aurelia/router';

export class MyComponent implements IRouteViewModel {
  canLoad(params: Params) { /* ... */ return true; }
}
```
[Lifecycle hooks →](./routing-lifecycle.md)

### Route parameters aren't updating when navigating between same routes
**Problem**: Navigating from `/users/1` to `/users/2` doesn't update component

**Solution**: By default, the router creates the component again when a parameter changes, unless it has the transition plan `none`, set on its route or inherited from a component above it. Remove that plan, or use `invoke-lifecycles` to keep the component and run its hooks again
```typescript
{
  path: 'users/:id',
  component: UserDetail,
  transitionPlan: 'invoke-lifecycles'  // Re-invoke hooks
}
```
[Transition plans →](./transition-plans.md)

### How do I debug routing issues?
```typescript
import { IRouterEvents } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class MyApp {
  constructor() {
    const events = resolve(IRouterEvents);

    events.subscribe('au:router:navigation-start', (evt) => {
      console.log('Navigation started:', evt);
    });

    events.subscribe('au:router:navigation-end', (evt) => {
      console.log('Navigation ended:', evt);
    });

    events.subscribe('au:router:navigation-error', (evt) => {
      console.error('Navigation error:', evt);
    });
  }
}
```
[Router events →](./router-events.md)

---

## Complete Documentation

### Getting Started
- [Getting Started](./getting-started.md)
- [Router Configuration](./router-configuration.md)

### Routes and Navigation
- [Configuring Routes](./configuring-routes.md)
- [Route Parameters Guide](./route-parameters.md)
- [Path syntax](./route-expression-syntax.md)
- [Navigation](./navigating.md)
- [Viewports](./viewports.md)
- [Child Routing Playbook](./child-routing.md)

### Lifecycle and Guards
- [Lifecycle Hooks](./routing-lifecycle.md)
- [Router Hooks](./router-hooks.md)
- [Transition Plans](./transition-plans.md)

### State and Events
- [Current Route](./current-route.md)
- [Navigation Model](./navigation-model.md)
- [Router Events](./router-events.md)

### Advanced Topics
- [Error Handling](./error-handling.md)
- [Testing Guide](./testing-guide.md)

### Reference
- [API Reference](./api-reference.md)
- [Troubleshooting](./troubleshooting.md)
