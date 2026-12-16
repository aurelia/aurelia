---
description: Access information about the active route via ICurrentRoute.
---

# Current route

`ICurrentRoute` is a dependency injection token that exposes details of the route that is currently active. The instance is updated whenever navigation finishes so that you can inspect the active path, URL and query information from any component or service.

The instance is created when it is first resolved, and from then on it is updated at the end of each navigation. If nothing resolves it before the first navigation of the application has ended, it is empty until the next navigation ends: `path` and `url` are `''`, and `query` has no entries. Resolve it in the root component, or in the page that the application starts with, and it has the values of the start page.

`ICurrentRoute` has the following shape:

```ts
interface ICurrentRoute {
  readonly path: string;
  readonly url: string;
  readonly title: string;
  readonly query: URLSearchParams;
  readonly parameterInformation: readonly ParameterInformation[];
}

interface ParameterInformation {
  readonly config: RouteConfig | null;
  readonly viewport: string | null;
  readonly params: Readonly<Params> | null;
  readonly children: readonly ParameterInformation[];
}
```

To use it, inject the token and read its properties:

```ts
import { ICurrentRoute } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class MyApp {
  private readonly currentRoute = resolve(ICurrentRoute);

  // ⚠️ Note: accessing in lifecycle hooks shows previous route
  // See "Timing Considerations" below for proper solutions
}
```

## Timing Considerations

**Important:** `ICurrentRoute` is updated by the router **after** navigation completes, which happens after **all** component lifecycle hooks complete. This means:

- ❌ **Avoid in lifecycle hooks** - `binding()`, `bound()`, `attaching()`, and `attached()` all show previous route information  
- ✅ **Use router events instead** - Subscribe to `au:router:navigation-end` for immediate access

### Component Lifecycle vs Router Timing

The exact sequence is:
1. `binding()` hook → **previous route**
2. `bound()` hook → **previous route**  
3. `attaching()` hook → **previous route**
4. `attached()` hook → **previous route**
5. `au:router:navigation-end` event fires → **current route updated**

### Incorrect Timing Examples

```ts
// ❌ All lifecycle hooks show the previous route, not the current one
export class AboutPage {
  private readonly currentRoute = resolve(ICurrentRoute);

  bound() {
    // Shows previous route due to timing
    console.log('Active path:', this.currentRoute.path);
  }

  attached() {
    // Also shows previous route due to timing
    console.log('Active path:', this.currentRoute.path);
  }
}
```

### Correct Timing Solutions

**Option 1: Use `navigation-start` event (Recommended)**

```ts
import { IRouterEvents, NavigationStartEvent, IRouter } from '@aurelia/router';
import { IDisposable } from '@aurelia/kernel';
import { resolve } from '@aurelia/kernel';

export class AboutPage implements IDisposable {
  private readonly subscription: IDisposable;

  constructor() {
    const events = resolve(IRouterEvents);
    const router = resolve(IRouter);
    
    this.subscription = events.subscribe('au:router:navigation-start', (event: NavigationStartEvent) => {
      // Access route information immediately from the event
      console.log('Navigating to path:', event.instructions.toPath());
      console.log('Navigating to URL:', event.instructions.toUrl(false, router.options._urlParser, true));
      console.log('Navigation ID:', event.id);
      console.log('Trigger:', event.trigger);
    });
  }

  dispose(): void {
    this.subscription?.dispose();
  }
}
```

For a navigation that starts in a component, the two lines differ. For a path that the call writes from a component, `toPath()` is that path without its leading `./` or `../` and without its query, and `toUrl(false, ...)` is the path from the root, with the query: for `load('../admins')` from the page `members` of the layout `users`, they log `admins` and `users/admins`. For a navigation that opens a route in each of two sibling viewports, both write one route only (`about` for `about` and `notes`), and a development build warns with AUR3411.

**Option 2: Use `navigation-end` event**

```ts
import { IRouterEvents, NavigationEndEvent } from '@aurelia/router';
import { IDisposable } from '@aurelia/kernel';
import { resolve } from '@aurelia/kernel';

export class AboutPage implements IDisposable {
  private readonly currentRoute = resolve(ICurrentRoute);
  private readonly subscription: IDisposable;

  constructor() {
    const events = resolve(IRouterEvents);
    this.subscription = events.subscribe('au:router:navigation-end', (event: NavigationEndEvent) => {
      // ICurrentRoute is now updated and can be used
      console.log('Navigation completed to:', this.currentRoute.path);
      console.log('Current URL:', this.currentRoute.url);
    });
  }

  dispose(): void {
    this.subscription?.dispose();
  }
}
```

**Option 3: Use `setTimeout` as a workaround (Not recommended)**

```ts
// ⚠️ Workaround only - prefer Option 1 above
export class AboutPage {
  private readonly currentRoute = resolve(ICurrentRoute);

  attached() {
    // Force execution after navigation completes
    setTimeout(() => {
      console.log('Active path:', this.currentRoute.path);
      console.log('Active url:', this.currentRoute.url);
    }, 0);
  }
}
```

**Option 4: Access current route outside of lifecycle hooks**

```ts
export class AboutPage {
  private readonly currentRoute = resolve(ICurrentRoute);

  // ✅ Works correctly when called after navigation
  public getCurrentRoute(): string {
    return this.currentRoute.path;
  }

  // ✅ Works correctly in event handlers
  onButtonClick(): void {
    console.log('Current path:', this.currentRoute.path);
  }
}
```

The `parameterInformation` array mirrors the hierarchy of viewport instructions of the current navigation. It allows you to inspect route parameters and nested routes programmatically. When sibling viewports each show a route, `parameterInformation` has an entry for each viewport, while `path` and `url` hold only the route that the URL carries (see below).

## What `path`, `url` and `query` hold

After `router.load('items/42', { queryParams: { tab: 'notes' }, fragment: 'top' })` opens `/items/42?tab=notes#top`:

| Property | Value |
|----------|-------|
| `path` | `'items/42'` |
| `url` | `'items/42?tab=notes#top'` |
| `query` | a `URLSearchParams` with `tab=notes` |

- `path` is the path of the URL without its leading `/`, its query and its fragment. At a route with the empty route path it is `''`.
- `url` is the path with the query and the fragment. With `useUrlFragmentHash`, `url` starts with `/#/` (`'/#/items/42?tab=notes#top'`), and `path` is the same as in history mode.
- Neither has the name of a viewport: with `<au-viewport name="main">`, `path` is `'items/42'`.
- When sibling viewports each show a route, the URL carries one of them, and `path` and `url` hold that route: `'about'` while `about` and `notes` are shown side by side. A development build warns with AUR3407 that the URL does not carry the other one. Read `parameterInformation`, or `router.routeTree.root.children`, for what each viewport shows.
- With `LegacyUrlSyntax` registered, `path` and `url` are written in the legacy URL syntax, as the URL is: `'about+notes'` for `about` and `notes` in two sibling viewports.

A string that starts with `?` names no route. It keeps the page that is open and replaces its query. The whole page stays as it is, with everything that its viewports show: no component is created again and no `canLoad`, `loading`, `canUnload` or `unloading` hook runs. The components that are shown can read the new query from `ICurrentRoute`. After `router.load('?page=3')` at `/users/admins`, `path` is `'users/admins'`, `url` is `'users/admins?page=3'`, and `query.get('page')` is `'3'`.
