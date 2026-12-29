---
description: Low-level and advanced APIs for @aurelia/router (router-lite).
---

# Advanced router API reference

This page documents low-level router APIs that are useful for diagnostics, dynamic link generation, and advanced integrations.

The examples on this page that name `users` use this route, configured in the root component:

```ts
{ id: 'users', path: 'users/:id?', component: Users }
```

**On 2.0.0-rc.2**, `router.generatePath('/users/42')` works, but `{ route: 'users', params: { id: '42' } }` doesn't. For the `isActive` example below, RC.2 needs `{ component: 'users', params: { id: '42' } }`. It doesn't export `LegacyUrlSyntax`.

## Instruction trees (`ViewportInstructionTree`)

Many advanced APIs revolve around the `ViewportInstructionTree` type (often abbreviated as “VIT”). Router events expose instruction trees, and you can also create them yourself.

### Create an instruction tree

```ts
import { IRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class InstructionBuilder {
  private readonly router = resolve(IRouter);

  public usersInstructions() {
    return this.router.createViewportInstructions('/users', null, null);
  }
}
```

### Convert an instruction tree to a path or URL

`ViewportInstructionTree` has two key helpers:

- `toPath()` returns a path (no leading `/`, one route for each level). A path has room for one route at each level, so where an instruction tree that no navigation has placed yet (one that you create, or the `instructions` of a navigation-start event) names routes for sibling viewports, `toPath()` has the first of them that has a path, and a development build warns ([AUR3411](../developer-guides/error-messages/router/aur3411.md)). With `LegacyUrlSyntax` registered, it writes all of them in the legacy URL syntax. The `finalInstructions` of a navigation give the path of its URL.
- `toUrl(isFinalInstruction, parser, isRooted)` returns a URL string.

```ts
import { IRouter, IRouterEvents, fragmentUrlParser, pathUrlParser, type NavigationEndEvent } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class NavigationLogger {
  private readonly router = resolve(IRouter);

  public constructor() {
    resolve(IRouterEvents).subscribe('au:router:navigation-end', (event: NavigationEndEvent) => {
      // Path (example: 'users/42')
      console.log('toPath:', event.finalInstructions.toPath());

      // URL string (example: 'users/42', or '/#/users/42' with useUrlFragmentHash)
      const parser = this.router.options.useUrlFragmentHash ? fragmentUrlParser : pathUrlParser;
      console.log(
        'toUrl:',
        event.finalInstructions.toUrl(true, parser, true),
      );
    });
  }
}
```

`toUrl` parameters:

- `isFinalInstruction`: pass `true` when the instruction tree starts at the root, as the `finalInstructions` of a `NavigationEndEvent` do; pass `false` to include parent segments when the instruction tree is relative to a routing context. In a `navigation-start` subscriber, use `toPath()` instead: after a failed navigation, `toUrl(false, ...)` can throw there, and then the previous page doesn't come back.
- `parser`: use `pathUrlParser`, or `fragmentUrlParser` when `useUrlFragmentHash` is on, to match your router configuration (hash vs pushState).
- `isRooted`: with `fragmentUrlParser`, pass `true` to start the URL with `/#/`. `pathUrlParser` ignores it and writes no leading `/`.

## Path generation (`router.generatePath`)

Use `generatePath` when you want a URL string **without navigating**.

```ts
import { IRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class LinkBuilder {
  private readonly router = resolve(IRouter);

  public userHref(userId: string) {
    // 'users/42' for userHref('42'); '/#/users/42' with useUrlFragmentHash
    return this.router.generatePath({ route: 'users', params: { id: userId } });
  }
}
```

Notes:

- The **first** argument is a navigation instruction (or instruction array).
- The **second** argument (optional) is a **routing context** for relative path generation (for example an `IRouteContext`, a routeable component instance, or an `HTMLElement` inside a routed component). Without it, the path starts at the root: a `../` at its start has no effect, and a development build warns ([AUR3415](../developer-guides/error-messages/router/aur3415.md)).

In a component, inject `IContextRouter`, so that a path in your code means what the same path means in the component's template. `IRouter` is the router of the application. Use it in the root component and in code that belongs to no component, such as a service, and give it paths that start with `/`. The `generatePath` of `IContextRouter` takes no context argument.

```ts
import { IContextRouter, IRouteContext } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class ChildViewModel {
  private readonly router = resolve(IContextRouter);
  private readonly context = resolve(IRouteContext);

  public siblingPath() {
    // `../` moves up one routing context: `sibling` is a route of the parent component.
    // The path is relative to the parent component: 'sibling'.
    return this.router.generatePath('../sibling');
  }

  public siblingRootedPath() {
    // The path from the root: 'parent/sibling' ('/#/parent/sibling' with useUrlFragmentHash).
    return this.context.generateRootedPath('../sibling');
  }
}
```

The path that `generatePath` returns is relative to the routing context in which the instruction is resolved: the one that a `../` or `/` at its start selects, or the one in which a route id is found. In the example that is the parent component, so the path is `'sibling'`, and it does not lead to the sibling from the child component. `generateRootedPath` of the component's `IRouteContext` writes the path from the root.

## Active state checks (`router.isActive`)

To determine whether a link/instruction is currently active, use `isActive`. `IRouter.isActive` takes the routing context as its second argument; `IContextRouter.isActive` takes none.

A link with the `load` attribute is active while the routes that its target names are shown, with the values that the target has for their parameters. The `href` attribute does not track this: use `load` for a link that shows where the user is.

The target of a link is read as the link itself is read, from the component that owns it. A path names one route for each level that it crosses, and all of them have to be shown. What is shown below the last of them does not matter, so a link to a layout is active on every page of that layout.

`isActive` of `IContextRouter` answers the same question in code, from the component that injected it:

```ts
import { IContextRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

// A component in the root component's template
export class NavBar {
  private readonly router = resolve(IContextRouter);

  public isUsersActive() {
    // true at /users; false at /users/42
    return this.router.isActive('users');
  }
}
```

`'users'` names the route `users/:id?` without a value for `id`, so it is not active at `/users/42`. To ask for a user, give the value: `this.router.isActive({ route: 'users', params: { id: '42' } })` is true at `/users/42`.

If you are building navigation menus, also see the navigation model (`IRouteContext.routeConfigContext.navigationModel`) and the router's `activeClass` option.

## Route tree and transitions

The router keeps a live route tree and transition state for diagnostics:

- `router.routeTree` is the active `RouteTree`.
- `router.currentTr` is the current `Transition`.
- `router.isNavigating` indicates whether a transition is currently running.

```ts
import { IRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class RouterDebugPanel {
  private readonly router = resolve(IRouter);

  public log() {
    console.log('isNavigating:', this.router.isNavigating);
    console.log('currentTr:', this.router.currentTr);
    console.log('routeTree:', this.router.routeTree);
  }
}
```

## Managed browser history state (`AuNavId` / `ManagedState`)

When the router writes to the browser history, it stores a small managed state object containing an `au-nav-id` field (exported as `AuNavId`). This lets the router detect back/forward navigations later.

To store data with the entry that a navigation creates, pass it as the `state` option (`router.load('items', { state: { source: 'menu' } })`); the router stores a copy next to `au-nav-id`. To add data to the current entry later, extend it with `window.history.replaceState`, and always merge with existing state so `au-nav-id` remains intact:

```ts
import { IRouterEvents, type NavigationEndEvent } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class HistoryMetadataService {
  public constructor() {
    resolve(IRouterEvents).subscribe('au:router:navigation-end', (_event: NavigationEndEvent) => {
      window.history.replaceState(
        {
          ...(window.history.state ?? {}),
          lastVisitedAt: Date.now(),
        },
        document.title,
      );
    });
  }
}
```

On a later Back/Forward navigation, the restored state is surfaced via `NavigationStartEvent.managedState`. With `useUrlFragmentHash` it is `null`, and the navigation removes the data from the entry.

**On 2.0.0-rc.2**, `load()` doesn't write the `state` option to the history entry. You can add data with `replaceState` as above, but a reload loses it.

In the newer router the state also survives a page reload, with or without `useUrlFragmentHash`. When the application starts on an entry that holds such data, the first navigation surfaces it the same way and keeps it in `history.state`.

