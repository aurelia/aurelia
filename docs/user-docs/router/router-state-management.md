---
description: Track current route details and persist per-entry UI state with @aurelia/router.
---

# Router state management

This page covers router-provided state services and patterns for keeping UI state in sync with navigation.

## Current route (`ICurrentRoute`)

`ICurrentRoute` exposes the active path, URL, title, query params, and hierarchical parameter information.

Important notes:

- `ICurrentRoute` is updated on `au:router:navigation-end`, so reading it inside `binding()`, `bound()`, `attaching()`, or `attached()` of a newly routed component will show the **previous** route. See [Current route](./current-route.md#timing-considerations) for details.
- `currentRoute.path` is a **plain path** without a leading `/` and without viewport names, for example `users/42/settings`. It holds the path of the URL, so when sibling viewports show more than one route, it names only the routes that the URL names; see [Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url). With [`LegacyUrlSyntax`](./router-configuration.md#legacy-url-syntax) registered, it is the path of the legacy URL, which names the sibling routes (`users/42/(settings+help)`) and can name a viewport (`details/42@side`); a viewport that shows its `default` is left out.
- `currentRoute.url` is the URL as the router writes it (includes query + fragment): `users/42/settings?x=1#top`, without a leading `/`, and `/#/users/42/settings?x=1#top` with `useUrlFragmentHash`. It does **not** include the origin (and it does not include any `base#href` prefix).

```ts
import { ICurrentRoute } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class MyComponent {
  public readonly currentRoute = resolve(ICurrentRoute);
}
```

## Managed History Entries (`AuNavId` and `ManagedState`)

Every time the router writes to the browser history it attaches an `au-nav-id` marker under the exported `AuNavId` constant. The router uses these ids to estimate direction on `popstate`. Treat `options.isBack` as a hint. It can be `true` on Forward after a reload, and on both Back and Forward in hash mode. Because the managed state flows through the router events API, you can read (or extend) it for diagnostics and per-entry state.

### Inspect managed state during navigation

```ts
import { IRouterEvents, type NavigationStartEvent } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class NavigationCorrelationService {
  public constructor() {
    resolve(IRouterEvents).subscribe('au:router:navigation-start', (event: NavigationStartEvent) => {
      if (event.managedState) {
        console.log('History entry id:', event.managedState['au-nav-id']);
        console.log('Restored filters:', event.managedState['filters']);
      }
    });
  }
}
```

- An ordinary `router.load()` call starts with an empty managed state (`null`). On RC.2, the router does not save the `state` option. In 2.0.0, use history mode to read it back. To store state of your own with the new history entry, pass the `state` navigation option (`router.load('/inbox', { state: { filters: 'unread' } })`), whose values are strings; it comes back as `managedState` when the user returns to that entry.
- Browser-driven navigations (Back/Forward) reuse whatever was stored in `history.state` and surface it via `NavigationStartEvent.managedState`. In [hash mode](./route-expression-syntax.md#hash-mode), `managedState` is `null` for them, and the router overwrites the stored state when the navigation ends.

### Persist extra metadata in history entries

You may attach your own keys to the active history entry as long as you keep the `au-nav-id` field intact. A common pattern is to listen for `NavigationEndEvent`, merge your metadata, and call `window.history.replaceState`:

```ts
import { IRouterEvents, type NavigationEndEvent } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class HistoryMetadataService {
  public constructor() {
    resolve(IRouterEvents).subscribe('au:router:navigation-end', (_event: NavigationEndEvent) => {
      window.history.replaceState(
        {
          ...(window.history.state ?? {}),
          filters: { tab: 'inbox' },
          updatedAt: Date.now(),
        },
        document.title,
      );
    });
  }
}
```

In history mode, when the user later taps the browser buttons, the router emits a `NavigationStartEvent` whose `managedState` contains the same metadata, allowing you to restore filter selections, scroll positions, or analytics context.

## Preserve Scroll Positions

When the router creates a fresh instance of a page, its scroll offsets start at `0`. Save an offset in `unloading`, while the page is still on screen, and set it again in `loaded`, when the new page is.

### Component-level usage

```html
<!-- article-list.html -->
<div ref="scroller" style="height: 100vh; overflow: auto">...</div>
```

```ts
import type { IRouteViewModel } from '@aurelia/router';

export class ArticleList implements IRouteViewModel {
  private static scrollTop = 0;
  private readonly scroller!: HTMLElement;

  unloading() {
    ArticleList.scrollTop = this.scroller.scrollTop;
  }

  loaded() {
    this.scroller.scrollTop = ArticleList.scrollTop;
  }
}
```

### Share scroll persistence across multiple routes

The template of each page puts `ref="scroller"` on the element that scrolls. This example stores offsets by path, not by history entry or query. Use it for top-level article routes such as `articles/:id`.

```ts
import type { IRouteViewModel, Params, RouteNode } from '@aurelia/router';

export abstract class ScrollAwareRoute implements IRouteViewModel {
  private static readonly positions = new Map<string, number>();
  protected readonly scroller!: HTMLElement;

  unloading(_next: RouteNode | null, current: RouteNode) {
    ScrollAwareRoute.positions.set(current.computeAbsolutePath(), this.scroller.scrollTop);
  }

  loaded(_params: Params, next: RouteNode) {
    this.scroller.scrollTop = ScrollAwareRoute.positions.get(next.computeAbsolutePath()) ?? 0;
  }
}

export class ArticleList extends ScrollAwareRoute {}
export class ArticleDetail extends ScrollAwareRoute {}
```

