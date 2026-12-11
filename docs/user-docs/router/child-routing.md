---
description: Build deeply nested navigation trees with Aurelia's router, including layouts, sibling viewports, and relative navigation.
---

# Child Routing Playbook

Child routing lets each routed component own its own navigation tree. Use it to build dashboards with nested layouts, multi-step forms, or resource detail pages that include tabs or auxiliary panels. This guide walks through the patterns you will use most often.

## 1. Define parent and child routes

Every routed component can declare a `routes` array inside the `@route` decorator. Parent components stay slim—most of the structure lives in the child components.

```typescript
import { route } from '@aurelia/router';
import { UsersPage } from './users/users-page';
import { ReportsPage } from './reports/reports-page';

@route({
  routes: [
    { path: '', component: UsersPage, title: 'Users' },
    { path: 'reports', component: ReportsPage, title: 'Reports' },
  ]
})
export class AdminLayout {}
```

Each child component can keep nesting:

```typescript
import { route } from '@aurelia/router';
import { UserOverview } from './user-overview';
import { UserSettings } from './user-settings';

@route({
  routes: [
    { path: 'user/:id', component: UserOverview, title: 'Overview' },
    { path: 'user/:id/settings', component: UserSettings, title: 'Settings' },
  ]
})
export class UsersPage {}
```

When the router loads `AdminLayout`, it automatically instantiates the nested layout components and surfaces their routes inside the `<au-viewport>` declared in each template.

## 2. Render child viewports in parent templates

Every component that declares child routes must include at least one `<au-viewport>` in its view:

```html
<!-- admin-layout.html -->
<nav>
  <a load="./">Users</a>
  <a load="reports">Reports</a>
</nav>

<au-viewport></au-viewport>
```

Both links are paths that start at `AdminLayout`, the component that owns them. `./` is the layout itself: nothing follows it, so its viewport shows the child route with the empty route path, `UsersPage`. `reports` is one of the layout's child routes.

A link with the `load` attribute is active while the routes that its target names are shown, with the values that the target has for their parameters. The `href` attribute does not track this: use `load` for a link that shows where the user is.

With `AdminLayout` at `/admin` and an [active class](./router-configuration.md#configure-active-class) configured, `Reports` is active at `/admin/reports`. `Users` is active while `UsersPage` is shown with nothing below it, at `/admin`, and not at `/admin/reports` or at `/admin/user/42`, where a page of `UsersPage` is open.

```html
<!-- users-page.html -->
<section class="users">
  <aside>
    <user-list></user-list>
  </aside>
  <main>
    <au-viewport></au-viewport>
  </main>
</section>
```

You can name child viewports to run siblings in parallel:

```html
<au-viewport name="main"></au-viewport>
<au-viewport name="details"></au-viewport>
```

Then target them with an array that holds one instruction for each viewport. With `Orders` and `Profile` among the child routes of the component that declares these viewports, call `load()` on its `IContextRouter`: `router.load([{ route: Orders, viewport: 'main' }, { route: Profile, viewport: 'details' }])`. From outside that component, name its route in `route` and put the array into `children`: `router.load({ route: 'account', children: [{ route: 'orders', viewport: 'main' }, { route: 'profile', viewport: 'details' }] })`, where `account` is the route of the component and `orders` and `profile` are its child routes.

Both calls show `Orders` and `Profile`, but the URL names only the route of the first viewport (`/account/orders`): opened again, it shows `Orders` and leaves the `details` viewport empty, and a development build warns about it (AUR3407). [Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url) explains what survives a reload. See [Viewports](./viewports.md#sibling-viewports) for more combinations.

## 3. Share layout data across child routes

Load shared data once in the parent and expose it through a service that both parent and children resolve from DI.

```typescript
import { singleton } from '@aurelia/kernel';

type AdminSummary = {
  totalUsers: number;
  activeUsers: number;
};

@singleton()
export class AdminStatsStore {
  private readonly fallback: AdminSummary = { totalUsers: 0, activeUsers: 0 };
  private _value: AdminSummary | null = null;

  set(summary: AdminSummary) {
    this._value = summary;
  }

  get value() {
    return this._value ?? this.fallback;
  }
}
```

```typescript
import { IRouteViewModel, Params } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class AdminLayout implements IRouteViewModel {
  private readonly store = resolve(AdminStatsStore);

  async loading(_params: Params) {
    const summary = await fetch('/api/admin/summary').then(res => res.json());
    this.store.set(summary);
  }
}
```

```typescript
import { resolve } from '@aurelia/kernel';

export class UsersPage {
  private readonly store = resolve(AdminStatsStore);

  get stats() {
    return this.store.value;
  }
}
```

Because the store is a singleton, each child route can read the latest summary without manually passing data down the tree.

## 4. Navigate within the current hierarchy

Relative navigation keeps nested layouts decoupled from the root of your application. In a component, inject `IContextRouter`, so that a path in your code means what the same path means in the component's template.

```typescript
import { IContextRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class UserTabs {
  private readonly router = resolve(IContextRouter);

  openSettings(id: string) {
    return this.router.load(`user/${id}/settings`);
  }
}
```

Here `UserTabs` is a custom element that the template of `UsersPage` uses. A custom element that no route loads, such as a menu that a layout uses in its template, owns nothing. Its links, and an `IContextRouter` that it injects, belong to the routed component that it sits in, or to the root component when there is none. So `user/${id}/settings` matches the `user/:id/settings` child route of `UsersPage`.

You can achieve the same thing in templates. These two links are written in `user-overview.html`, a page that is routed under `UsersPage`:

```html
<!-- user-overview.html -->
<a href="../">Back to list</a>
<a href="../user/${user.id}/settings">Settings</a>
```

The `../` prefix climbs up one routing context before evaluating the rest of the path. The `user/:id/settings` route is not a child route of `UserOverview` but of `UsersPage`, the level above it, and `../user/${user.id}/settings` names it from there. `../` with nothing after it is `UsersPage` itself: with `AdminLayout` at `/admin`, "Back to list" leads to `/admin`, where `UsersPage` shows its list and its viewport stays empty, because `UsersPage` has no child route with an empty route path. See [Path syntax](./route-expression-syntax.md) for all the forms a path can take.

In a component with child routes, a name without `../` is looked up among its child routes. `UserOverview` is a page: it has no child routes and no `<au-viewport>`. In a page, a path that starts with a name is resolved from the component that hosts the page, here `UsersPage`. So `<a href="user/${user.id}/settings">` in `user-overview.html`, and `this.router.load('user/42/settings')` on the `IContextRouter` of `UserOverview`, open `/admin/user/42/settings` for the user `42`, as the link with `../` does. A name that `UsersPage` does not have is handled by `UsersPage`: the navigation fails with [AUR3401](../developer-guides/error-messages/router/aur3401.md) for `UsersPage`, or, when `UsersPage` has a `fallback`, the fallback is shown, and a development build logs [AUR3410](../developer-guides/error-messages/router/aur3410.md) when a component further up has a route of that name, as `AdminLayout` has `reports`. When `UserOverview` gets child routes and an `<au-viewport>` of its own, a name in it is one of its child routes again: `user/${user.id}/settings` then fails with AUR3401, and the link with `../` keeps its meaning. See [Bare names in a page without child routes](./route-expression-syntax.md#bare-names-in-a-page-without-child-routes) for the rules.

## 5. Combine child routes with parameters

Child routes can declare their own parameters and still reuse parent parameters. The router merges them automatically when you call `IRouteContext.getRouteParameters({ includeQueryParams: true })` or receive the `Params` argument in lifecycle hooks. See the [Route parameters guide](./route-parameters.md) for a complete walkthrough.

## 6. Lazy-load nested modules

You can reference dynamic imports inside any `component` slot. The router will `await` the module before instantiating the component.

```typescript
@route({
  routes: [
    {
      path: 'reports',
      component: () => import('./reports/reports-index').then(m => m.ReportsIndex),
      title: 'Reports',
    },
  ],
})
export class AdminLayout {}
```

This works at every level of the tree, so you pay the cost only when users actually navigate there.

## 7. Test nested layouts in isolation

Create the parent component via the testing harness, call `router.load` with a path that exercises the child routes, and then assert against the rendered DOM. Because every child route uses a real component (not a string lookup), you get high-confidence integration coverage:

```typescript
import { createFixture } from '@aurelia/testing';
import { RouterConfiguration, IRouter } from '@aurelia/router';

const { appHost, container, startPromise, stop } = createFixture(
  '<au-viewport></au-viewport>',
  AdminLayout,
  [RouterConfiguration],
);
await startPromise;

const router = container.get(IRouter);
await router.load('reports/daily');
expect(appHost.querySelector('reports-daily')).not.toBeNull();

await stop(true);
```

## Scenario recipes

### Tabs inside a detail page

**Outcome:** `/users/:id` loads a layout with tabs (`overview`, `activity`, `settings`) without re-rendering the outer chrome.

```typescript
import { route } from '@aurelia/router';

@route({
  routes: [
    { path: ['', 'overview'], component: OverviewTab },
    { path: 'activity', component: ActivityTab },
    { path: 'settings', component: SettingsTab },
  ],
})
export class UserDetail {}

@route({
  routes: [
    { path: 'users/:id', component: UserDetail },
  ],
})
export class MyApp {}
```

```html
<!-- user-detail.html -->
<nav>
  <a load="overview">Overview</a>
  <a load="activity">Activity</a>
  <a load="settings">Settings</a>
</nav>

<au-viewport></au-viewport>
```

The tab links are written in the template of `UserDetail`, so each name is a child route of the layout and keeps the user that the layout shows: at `/users/42`, `activity` leads to `/users/42/activity`.

The links use `load`, so the link of the tab that is shown is active, as section 2 describes. `OverviewTab` has the empty route path, so it opens at the URL of the layout, `/users/42`. Its link is active there and at `/users/42/overview`.

Store the selected tab in a store or read it from the fragment of `ICurrentRoute.url` if you also want anchor links.

Validation checklist:
- Navigating from `overview` to `settings` preserves the `:id` value.
- Browser back button cycles tabs without losing the parent layout.
- A deep link to `/users/42/settings` opens the settings tab immediately.
- A deep link to `/users/42` opens the overview tab, and its link is active.

### Protected admin area with nested guards

**Outcome:** Block access to admin child routes unless the parent layout validates the session, while letting each child enforce its own role.

1. Implement `canLoad` on the parent layout to check authentication. Return `'/login'` to redirect unauthorized users; a string returned from a guard is a path from the root.
2. Register additional router hooks (or per-view-model `canLoad`) on children for permissions such as `reports:read`.
3. Use `IRouterEvents` to show a toast whenever a guard cancels navigation.

Validation checklist:
- Visiting `/admin/reports` while logged out redirects to `/login`.
- Visiting `/admin/users` with insufficient role triggers the child guard and surfaces an error message.
- Successful navigation still shows the admin shell.

### Multi-pane dashboards

**Outcome:** A dashboard shows a list in the left viewport and detail in the right viewport, both driven by routing.

1. Parent template declares `<au-viewport name="list" default="reports">` and `<au-viewport name="detail">`.
2. The parent's routes name the viewport they belong to: `{ path: 'reports', component: ReportsList, viewport: 'list' }` and `{ path: 'report/:id', component: ReportsDetail, viewport: 'detail' }`.
3. A row in `ReportsList` links to the detail with `load="../report/${report.id}"`. The `report/:id` route is not a child route of `ReportsList` but of the dashboard, the level above it, so the path starts with `../`. `ReportsList` has no child routes and no `<au-viewport>`, so `load="report/${report.id}"` without `../` is resolved from the dashboard as well and opens the same detail; the `../` spelling keeps its meaning if `ReportsList` gets child routes of its own. The detail route goes to the `detail` viewport, and `ReportsList` stays in the `list` viewport as it is.
4. Route instructions can load both panes at once on the dashboard's `IContextRouter`, e.g. `router.load([{ route: ReportsList, viewport: 'list' }, { route: ReportsDetail, params: { id }, viewport: 'detail' }])`. In this configuration it leads to the same URL as the link of step 3, `/dashboard/report/weekly` for the weekly report: the URL names the detail route, which declares its viewport, and the list comes from the `default` of the `list` viewport.

Validation checklist:
- Loading `/dashboard` shows the default list and an empty detail viewport.
- Clicking a row changes the detail viewport, and the list stays in place.
- Sharing `/dashboard/report/weekly` opens the same detail for other users, with the list next to it. See [Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url).

## Related resources

- [Configuring routes](./configuring-routes.md)
- [Viewports](./viewports.md)
- [Routing lifecycle](./routing-lifecycle.md)
- [Route parameters](./route-parameters.md)
- [Navigating](./navigating.md#navigate-in-current-and-ancestor-routing-context)
