---
description: Add primary routes, a Projects layout, and nested child routes.
---

# Step 2: Routing + nested layouts

In this step you will create the root pages and a Projects layout that hosts child routes.

## 1. Create the dashboard

Create `src/pages/dashboard-page.ts`:

```typescript
export class DashboardPage {}
```

Create `src/pages/dashboard-page.html`:

```html
<import from="../components/app-shell"></import>

<app-shell>
  <h1 au-slot="title">Dashboard</h1>
  <a au-slot="actions" load="../projects">View Projects</a>

  <p>Welcome to Project Pulse. Use the Projects page to manage tasks.</p>
</app-shell>
```

A path that starts with `/` starts at the root of your application, wherever you write it.

Every other path is relative. A relative path starts at the component that owns it, never at the current URL. In a page, a routed component that has no child routes and no `<au-viewport>`, a path that starts with a name starts one level up, at the component that hosts the page. Which component owns a path depends only on where the path is written:

| Where the path is written | The component that owns it |
|---------------------------|----------------------------|
| An `href` or `load` attribute | The routed component whose template has the link |
| A call on `IContextRouter` | The component that injected it |
| A call that passes the `context` [navigation option](../../router/navigating.md#using-navigation-options) | The component that you pass |
| A call on `IRouter` without `context` | The root component, so `router.load('reports')` is the same as `router.load('/reports')` |

**Note:** The link `../projects` is in the template of the Dashboard page, so the Dashboard page owns it. `../` goes up one level, to the root component, and `projects` is a route of the root component, which you add at the end of this step. The Dashboard page has no child routes and no `<au-viewport>`, so `load="projects"` there leads to the same route: a name written in such a page is resolved from the component that hosts it. This tutorial writes `../`, which keeps its meaning if the page gets child routes later.

## 2. Create placeholder child pages

We will build these pages in later steps, but we need the files now so the routes can resolve.

Create `src/pages/projects-overview-page.ts`:

```typescript
export class ProjectsOverviewPage {}
```

Create `src/pages/projects-overview-page.html`:

```html
<p>Projects overview goes here.</p>
```

Create `src/pages/projects-activity-page.ts`:

```typescript
export class ProjectsActivityPage {}
```

Create `src/pages/projects-activity-page.html`:

```html
<p>Activity summary goes here.</p>
```

## 3. Create the Projects layout with child routes

Create `src/pages/projects-page.ts`:

```typescript
import { route } from '@aurelia/router';
import { ProjectsActivityPage } from './projects-activity-page';
import { ProjectsOverviewPage } from './projects-overview-page';

@route({
  routes: [
    { path: ['', 'overview'], component: ProjectsOverviewPage, title: 'Overview' },
    { path: 'activity', component: ProjectsActivityPage, title: 'Activity' }
  ]
})
export class ProjectsPage {}
```

Create `src/pages/projects-page.html`:

```html
<import from="../components/app-shell"></import>

<app-shell>
  <h1 au-slot="title">Projects</h1>
  <a au-slot="actions" load="../dashboard">Back to Dashboard</a>

  <nav class="projects-subnav">
    <a load="overview">Overview</a>
    <a load="activity">Activity</a>
  </nav>

  <au-viewport></au-viewport>
</app-shell>
```

The nested `<au-viewport>` is where the Overview and Activity pages render.

The links of the tabs belong to the Projects layout. `overview` and `activity` are its child routes. `../dashboard` goes up one level, to the routes of the root component, which you configure next. Because the owning component does not change while you navigate, a link keeps its destination: a link in a layout leads to the same page whichever page the layout shows.

## 4. Wire up the root routes

Update `src/my-app.ts`:

```typescript
import { route } from '@aurelia/router';
import { DashboardPage } from './pages/dashboard-page';
import { ProjectsPage } from './pages/projects-page';

@route({
  routes: [
    { path: ['', 'dashboard'], component: DashboardPage, title: 'Dashboard' },
    { path: 'projects', component: ProjectsPage, title: 'Projects' }
  ]
})
export class MyApp {}
```

Update `src/my-app.html`:

```html
<nav class="main-nav">
  <a load="dashboard">Dashboard</a>
  <a load="projects">Projects</a>
</nav>

<au-viewport></au-viewport>
```

The links in the root component are bare names, because `dashboard` and `projects` are its own child routes. With these routes in place, the Projects tabs open `/projects/overview` and `/projects/activity`.

Notice the `is-active` class when you navigate between Dashboard and Projects.

A link with the `load` attribute is active while the routes that its target names are shown, with the values that the target has for their parameters. The `href` attribute does not track this: use `load` for a link that shows where the user is.

A route with several route paths is one route, so the Dashboard link is active at `/` and at `/dashboard`, and the Overview tab at `/projects` and at `/projects/overview`. A link to a layout is active on every page of that layout: Projects stays active while either tab is open.

Next step: [Step 3: Overview page + filters + events](step-3-projects-overview.md)
