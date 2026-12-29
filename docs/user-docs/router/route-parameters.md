---
description: Declare, read, and validate route parameters in Aurelia's router, including required, optional, wildcard, and constrained segments.
---

# Route Parameters Guide

Route parameters let you map dynamic pieces of a URL to runtime data. This guide covers how to declare each parameter style, consume values inside components, and coordinate parent/child segments.

## 1. Declare parameterized paths

Use the `path` field inside `@route` (or route configs) to describe parameters.

| Syntax | Meaning | Example |
| --- | --- | --- |
| `:id` | Required segment | `/users/42` |
| `:id?` | Optional segment | `/users` and `/users/42` |
| `*rest` | Wildcard remainder | `/files/src/app/main.ts` |
| `:id{{^\\d+$}}` | Constrained segment (regex) | `/orders/1001` (numbers only) |

```typescript
import { route } from '@aurelia/router';
import { FileViewer } from './file-viewer';
import { ProjectDetail } from './project-detail';
import { UserDetail } from './user-detail';
import { UserEditor } from './user-editor';

@route({
  routes: [
    { id: 'user-detail', path: 'users/:id', component: UserDetail },
    { id: 'user-edit', path: 'users/:id/edit', component: UserEditor },
    { id: 'company-project-detail', path: 'companies/:companyId/projects/:projectId', component: ProjectDetail },
    { id: 'file-viewer', path: 'files/*path', component: FileViewer },
  ]
})
export class AdminLayout {}
```

### Destructure params inside lifecycle hooks

The `canLoad`, `loading`, and `loaded` hooks receive a `Params` object. The router always supplies a string value (or `undefined` if optional and missing), so add your own parsing as needed.

```typescript
import { IRouteViewModel, Params } from '@aurelia/router';

export class UserDetail implements IRouteViewModel {
  userId = '';

  canLoad(params: Params) {
    this.userId = params.id ?? '';
    return !!this.userId;
  }
}
```

For asynchronous preparation, use `loading` and throw to fail the navigation (or return `false` from `canLoad`) if something looks wrong.

## 2. Access parent and child parameters together

Nested routes often need both parent and child IDs (for example `/companies/10/projects/17`). Resolve `IRouteContext` and use `getRouteParameters` to aggregate values.

```typescript
import { IRouteContext } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class ProjectDetail {
  private readonly routeContext = resolve(IRouteContext);

  get identifiers() {
    return this.routeContext.getRouteParameters({
      mergeStrategy: 'parent-first',
    });
  }
}
```

Don't call it while the page is left. In `canUnload` and `unloading`, `getRouteParameters()` can already return values of the next page: when the user goes from `/companies/10/projects/17` to `/companies/20/projects/18`, it returns company 20. To save a draft for company 10, for example, read the ID in `loading()` and keep it in a field:

```typescript
private companyId = '';

loading() {
  this.companyId = this.routeContext.getRouteParameters().companyId ?? '';
}

unloading() {
  localStorage.setItem(`draft-${this.companyId}`, this.draft);
}
```

If a [transition plan](./transition-plans.md) keeps the project page while only the company changes, `loading()` of the page may not run again. The field can then still hold company 10 when the user leaves company 20. In that case, resolve [`ICurrentRoute`](./current-route.md) in a field of the project page and read its `parameterInformation` in `canUnload` or `unloading`. It describes the last completed navigation.

Callers can opt in to query parameters too:

```typescript
this.routeContext.getRouteParameters({ includeQueryParams: true });
```

## 3. Work with query parameters alongside path params

Even though query parameters are not part of the path definition, you can treat them as a cohesive set.

On RC.2 a query-only call from a layout or the root can leave the page. For a single path, use the example with `queryParams` below.

In the newer router, a string that starts with `?` names no route. It keeps the page that is open and replaces its query:

```typescript
import { IContextRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class FilterPanel {
  private readonly router = resolve(IContextRouter);

  apply(filters: Record<string, string>) {
    return this.router.load('?' + new URLSearchParams(filters));
  }
}
```

The whole page stays as it is, with everything that its viewports show: no component is created again and no `canLoad`, `loading`, `canUnload` or `unloading` hook runs. The components that are shown can read the new query from `ICurrentRoute`. It does not matter which component makes the call, or whether it uses `IRouter` or `IContextRouter`: a query belongs to the URL, not to a level.

For an empty `filters` object the string is a bare `?`, which removes the query. If the page has to run its hooks for the new query, for example because it reads the query in `loading`, pass the `transitionPlan: 'invoke-lifecycles'` navigation option with the call.

Each such navigation adds an entry to the browser history, like any other, so the Back button returns to the query before it. One that leaves the URL as it is adds none: it replaces the entry.

You can also navigate to the current path and pass the query through the `queryParams` navigation option. `ICurrentRoute.path` has no leading `/`, so add one: a path that starts with `/` starts at the root of your application.

```typescript
import { IContextRouter, ICurrentRoute } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class FilterPanel {
  private readonly router = resolve(IContextRouter);
  private readonly current = resolve(ICurrentRoute);

  apply(filters: Record<string, string>) {
    return this.router.load('/' + this.current.path, {
      queryParams: filters,
    });
  }
}
```

This call navigates to a path. The component of the page stays, because its route and parameters are the same, but content that a path cannot carry, such as a route in a sibling viewport, is not kept; see [Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url).

Use `ICurrentRoute` to observe query changes reactively (see [Router state management](./router-state-management.md#current-route-icurrentroute)).

## 4. Generate links with parameters

On RC.2 a route id is not looked up in the parent and the call below with `route: ProjectDetail` throws AUR3400. From `UserEditor`, write `load="../users/42"` for the profile and `this.router.load('../companies/10/projects/17')` for the project.

The `load` attribute on `<a>` elements handles interpolation for you. Bind `params` to an object so that the router formats the URL consistently. When you use `route: ...` with `params.bind`, the value must be a **route id** (not a path pattern).

```html
<a load="route: user-detail; params.bind: { id: user.id }">Open profile</a>
<a load="route: company-project-detail; params.bind: { companyId, projectId }">Open project</a>
```

The router writes the URL from the route path of that route, so the link and the call keep working when you change the route path. The values end up in the URL as text, and in TypeScript `params` is typed with string values. A template may bind a number: `params.bind: { id: 42 }` writes `42` into the URL, and the component receives the string `'42'`. A value in `params` that no parameter of the route path takes goes into the query: `{ route: 'user-detail', params: { id: '42', tab: 'notes' } }` ends in `users/42?tab=notes`.

To change only the query, see [section 3](#id-3.-work-with-query-parameters-alongside-path-params): a string that starts with `?` names no route. It keeps the page that is open and replaces its query.

A route id is looked up among the routes of the component that owns the link or the call, then among the routes of each component above it, nearest first. These links therefore work in the template of `AdminLayout` and in every component routed below it. A route id that is not found is logged as [AUR3405](../developer-guides/error-messages/router/aur3405.md) when the link binds, and the link gets no `href`.

While a required parameter has no value, for example because `user` is not loaded yet, the link has no `href` either: the router reports nothing and resolves the link again when the value of `params.bind` changes. An object literal such as `{ id: user.id }` changes when `user` or `user.id` does. An object that you bind by name (`params.bind: userParams`) changes only when you assign a new object: a property that you set on it is not seen. Two cases are reported as [AUR3166](../developer-guides/error-messages/router/aur3166.md): a link with no `params` for a route path that needs values, and, in a development build, a link whose `params` lacks a required key but has a key that no parameter takes, such as `userId` in place of `id`.

If you prefer to write a literal path, skip `route:` and provide the full string yourself. A relative path starts at the component that owns it, never at the current URL (see [Where a path starts](./route-expression-syntax.md#where-a-path-starts)). This one belongs in the template of `AdminLayout`, whose child routes it names:

```html
<!-- admin-layout.html -->
<a load="users/${user.id}">Open profile</a>
```

In a page routed under `AdminLayout`, such as `UserEditor`, write `../users/${user.id}` instead. A bare path names a child route of the component that owns the link, and the `users/:id` route is not a child route of `UserEditor` but its sibling, so the link starts with `../`.

In code, pass `params` alongside the `route`. `route` also takes the component of the route in place of its route id. The lookup is the same as for a link, so inject `IContextRouter` in `AdminLayout` or in a component routed below it:

```typescript
import { IContextRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';
import { ProjectDetail } from './project-detail';

export class UserDetail {
  private readonly router = resolve(IContextRouter);

  openProject() {
    return this.router.load({ route: ProjectDetail, params: { companyId: '10', projectId: '17' } });
  }
}
```

If the route is not found or a required parameter is missing, `load()` returns a rejected promise ([AUR3405](../developer-guides/error-messages/router/aur3405.md), [AUR3166](../developer-guides/error-messages/router/aur3166.md)).

## 5. Validate and coerce parameters

Guard logic belongs in the `canLoad` hook. You can redirect by returning a path string or a `ViewportInstruction`. A string returned from a guard is a path from the root of your application, wherever the component is routed.

```typescript
import { IRouteViewModel, Params } from '@aurelia/router';

export class ReportLoader implements IRouteViewModel {
  canLoad(params: Params) {
    const date = params.date;
    if (!date || Number.isNaN(Date.parse(date))) {
      // Give /reports a route of its own, next to reports/:date. If one route with an
      // optional date (reports/:date?) covered both, this would redirect to itself forever.
      return '/reports';
    }

    return true;
  }
}
```

For stricter validation, pair regex-constrained paths with `canLoad` type checks so users get feedback before hitting your backend.

## 6. Test parameterized routes

Unit tests can render a component, navigate to a parameterized path, and assert how parameters flow through the lifecycle.

```typescript
import { customElement } from '@aurelia/runtime-html';
import { createFixture, assert } from '@aurelia/testing';
import { RouterConfiguration, IRouter, IRouteViewModel, Params, route } from '@aurelia/router';

@customElement({ name: 'user-detail', template: 'User ${userId}' })
class UserDetail implements IRouteViewModel {
  userId = '';

  canLoad(params: Params) {
    this.userId = params.id ?? '';
    return true;
  }
}

@route({
  routes: [{ path: 'users/:id', component: UserDetail }],
})
class App {}

const { appHost, container, startPromise, stop } = createFixture(
  '<au-viewport></au-viewport>',
  App,
  [RouterConfiguration],
);
await startPromise;

const router = container.get(IRouter);
await router.load('/users/10');
assert.html.textContent(appHost, 'User 10');

await stop(true);
```

You can also mock `IRouteContext` or `ICurrentRoute` to simulate specific parameter sets without spinning up the full router.

## Outcome recipes

### Bookmarkable search filters

Goal: encode search term, page number, and filter chips in the URL so users can share the view.

1. Define the base route `/search` and keep filters in the query string (`?q=aurelia&page=2&tag=forms`).
2. Use `next.queryParams` to read the current filters in `loading(params, next)` and hydrate your form.
3. When filters change, call `router.load('?' + new URLSearchParams(newFilters))` to replace the query and keep the page that is open. `router.load('/' + this.current.path, { queryParams: newFilters })` also updates the URL without reloading the whole app, by navigating to the current path.

Checklist:
- Refreshing `/search?q=router&page=3` shows the same filter state.
- Each change of the filters adds a history entry. To avoid polluting history, pass `historyStrategy: 'replace'` with the call when only filters change: `router.load('?' + new URLSearchParams(newFilters), { historyStrategy: 'replace' })`.

### Parent + child identifiers

Goal: show `/companies/:companyId/projects/:projectId` and display both IDs in deeply nested children.

1. Parent route declares `companies/:companyId` and renders a `<au-viewport>` for projects.
2. Child route declares `projects/:projectId`.
3. Inside any descendant component call `routeContext.getRouteParameters({ mergeStrategy: 'parent-first' })` to get both IDs.

Checklist:
- Navigating between different projects preserves the company context.
- `routeContext.getRouteParameters()` returns `{ companyId: '10', projectId: '17' }` in the project page and at every depth below it.

### Redirect invalid params

Goal: keep `/reports/:date` constrained to valid ISO dates.

1. Constrain the route with `:date{{^\\d{4}-\\d{2}-\\d{2}$}}` to block obviously bad paths.
2. Inside `canLoad`, parse the date and return `'/reports'` if invalid. Give `/reports` a route of its own, for example to a page that lists the reports.
3. Emit a toast notification through a shared service to explain the redirect.

Checklist:
- `/reports/2024-13-01` never renders the detail view; users land on `/reports`.
- Valid dates continue to the report screen.

## Related resources

- [Configuring routes](./configuring-routes.md#path-and-parameters)
- [Routing lifecycle](./routing-lifecycle.md#canload)
- [Navigating](./navigating.md#using-navigation-options)
- [Child routing playbook](./child-routing.md)
