---
description: >-
  Learn about the different routing hooks and how to leverage those
  in terms of dis/allow loading or unloading as well as performing
  setup and teardown of a view.
---

# Routing lifecycle hooks

Inside your routable components which implement the `IRouteViewModel` interface, there are certain methods that are called at different points of the routing lifecycle. These lifecycle hooks allow you to run code inside of your components such as fetch data or change the UI itself.

{% hint style="info" %}
Router lifecycle hook methods are all completely optional. You only have to implement the methods you require. The router will only call a method if it has been specified inside of your routable component. The names of the hooks are reserved: call a flag `isLoading`, for example, not `loading`, because the router calls whatever has the name of a hook. All lifecycle hook methods also support returning a promise and can be asynchronous.
{% endhint %}

If you are working with components you are rendering, implementing `IRouteViewModel` will ensure that your code editor provides you with intellisense to make working with these lifecycle hooks in the appropriate way a lot easier.

## Hook summary

| Hook | When it runs | Common uses | Return type |
| --- | --- | --- | --- |
| `canLoad` | Before the component is activated | Gate routes, redirect, hydrate parameters | `boolean`/`NavigationInstruction`/`Promise` |
| `loading` | After navigation is approved but before render | Fetch data, set up state, start animations | `void`/`Promise<void>` |
| `loaded` | After the component is activated and swapped into view | Fire analytics, scroll, kick off post-render effects | `void`/`Promise<void>` |
| `canUnload` | Before the current component is deactivated | Prevent leaving, confirm unsaved changes | `boolean`/`Promise<boolean>` |
| `unloading` | Before the component is removed | Persist drafts, dispose resources, log analytics | `void`/`Promise<void>` |

> This page covers component-scoped hooks implemented on `IRouteViewModel`. For cross-cutting logic that applies to many components, see [Router hooks](./router-hooks.md).

```typescript
import {
  IRouteViewModel,
  INavigationOptions,
  Params,
  RouteNode,
  NavigationInstruction,
} from '@aurelia/router';

export class MyComponent implements IRouteViewModel {
  canLoad?(
    params: Params,
    next: RouteNode,
    current: RouteNode | null,
    options: INavigationOptions
  ): boolean
    | NavigationInstruction
    | NavigationInstruction[]
    | Promise<boolean | NavigationInstruction | NavigationInstruction[]>;
  loading?(params: Params, next: RouteNode, current: RouteNode | null, options: INavigationOptions): void | Promise<void>;
  loaded?(params: Params, next: RouteNode, current: RouteNode | null, options: INavigationOptions): void | Promise<void>;
  canUnload?(next: RouteNode | null, current: RouteNode, options: INavigationOptions): boolean | Promise<boolean>;
  unloading?(next: RouteNode | null, current: RouteNode, options: INavigationOptions): void | Promise<void>;
}
```

Using the `canLoad` and `canUnload` hooks you can determine whether to allow or disallow navigation to and from a route respectively.
The `loading`, `loaded`, and `unloading` hooks are meant to be used for performing setup, post-activation work, and clean up activities respectively for a view.
Note that all of these hooks can return a promise, which will be awaited by the router pipeline.
In `canLoad`, `loading`, and `loaded`, `current` isn't the page you came from. For a new component it's the same node as `next`. When the router reuses a component and calls its hooks again, `current` describes the previous activation. Read the incoming parameters from `params`.
These hooks are discussed in details in the following section.

{% hint style="info" %}
In case you are looking for the global/shared routing hooks, there is a separate [documentation section](./router-hooks.md) dedicated for that.
{% endhint %}

## `canLoad`

The `canLoad` method is called upon attempting to load the component.
It allows you to determine if the component should be loaded or not.
If your component relies on some precondition being fulfilled before being allowed to render, this is the method you would use.

To disallow loading the component you can return a `boolean` `false`.
You can also return a navigation instruction to navigate the user to a different view.
These are discussed in the following sections.

### Allow or disallowed loading components

The examples of this section use these routes of the root component:

```typescript
import { route } from '@aurelia/router';
import { ChildOne } from './child1';
import { ChildTwo } from './child2';
import { Workaround } from './workaround';

@route({
  routes: [
    { path: 'c1/:id?', component: ChildOne },
    { id: 'r2', path: 'c2/:id?', component: ChildTwo },
    { path: 'workaround', component: Workaround },
  ],
})
export class MyApp {}
```

The following example shows that a parameterized route, such as `/c1/:id?`, can only be loaded if the value of `id` is an even number.
Note that the value of the `id` parameter can be grabbed from the the first argument (`params`) to the `canLoad` method.

```typescript
import { Params } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@customElement({
  name: 'c-one',
  template: `c1 \${id}`,
})
export class ChildOne {
  private id!: number;
  public canLoad(params: Params): boolean {
    const id = Number(params.id);
    if (!Number.isInteger(id) || id % 2 != 0) return false;
    this.id = id;
    return true;
  }
}
```

You can also see this example in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/can-load?file=src/child1.ts" %}

### Redirect to another view from `canLoad`

Not only can we allow or disallow the component to be loaded, but we can also redirect.
The simplest way is to return a string path from `canLoad`.
In the following example, we re-write the [previous example](#allow-or-disallowed-loading-components), but instead of returning `false`, we return a path, where the user will be redirected.
The string is a [path](./route-expression-syntax.md#where-a-path-starts), never a route id.
It starts at the root of your application, whichever component returns it: `/c1/43` leads to `/c2/43`, also when `ChildOne` is a page of a layout.

```typescript
import { NavigationInstruction, Params } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@customElement({
  name: 'c-one',
  template: `c1 \${id}`,
})
export class ChildOne {
  private id!: number;
  public canLoad(params: Params): boolean | NavigationInstruction {
    const id = Number(params.id);
    // If the id is not an even number then redirect to c2
    if (!Number.isInteger(id) || id % 2 != 0) return `c2/${params.id}`;
    this.id = id;
    return true;
  }
}
```

The following [objects](./navigating.md) are for the router after RC.2. On RC.2, returning an object with `route` or `path` gives AUR3400. Use the string path above instead.
Following is the same example using a route id and a parameters object.
`r2` is the route id of this route of the root component:

```typescript
{ id: 'r2', path: 'c2/:id?', component: ChildTwo },
```

An object returned from `canLoad` names a route of the root component by its route id in `route`, here `r2`, whichever component returns it.
The values in `params` fill the parameters of that route's route path, so `/c1/43` leads to `/c2/43` again; a value that no parameter takes goes into the query.
A route id that the root component does not have fails the navigation, and the current page stays.
An object with `path` in place of `route`, such as `{ path: 'c2/:id', params: { id: params.id } }`, holds a path, which starts at the root as a string does.

```typescript
import { NavigationInstruction, Params } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@customElement({
  name: 'c-one',
  template: `c1 \${id}`,
})
export class ChildOne {
  private id!: number;
  public canLoad(params: Params): boolean | NavigationInstruction {
    const id = Number(params.id);
    if (!Number.isInteger(id) || id % 2 != 0)
      return { route: 'r2', params: { id: params.id } };
    this.id = id;
    return true;
  }
}
```

`params` is optional. For a route without parameters, such as `{ path: 'login', component: Login }` of the root component, return `{ route: 'login' }`, which leads to `/login`.
A route that has no `id` is known by its first route path.

Whichever form `canLoad` returns, the URL becomes the path of the route that it names, and a link or a call to `/c1/43` adds one entry to the history, for `/c2/43`, and none for `/c1/43`.

Note that you can also choose to return a sibling navigation instructions.
This can be done by returning an array of navigation instructions.
Each object in the array names a route of the root component in the same way.
`route` also takes the component of the route in place of its route id: `Workaround` here is the component of the route `workaround`.
The template of the root component needs a second viewport for this, such as `<au-viewport name="right"></au-viewport>` next to its `<au-viewport></au-viewport>`.

```typescript
import { NavigationInstruction, Params } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';
import { Workaround } from './workaround';

@customElement({
  name: 'c-one',
  template: `c1 \${id}`,
})
export class ChildOne {
  private id!: number;
  public canLoad(params: Params): boolean | NavigationInstruction {
    const id = Number(params.id);
    if (!Number.isInteger(id) || id % 2 != 0)
      return [
        { route: Workaround },
        { route: 'r2', params: { id: params.id } },
      ];
    this.id = id;
    return true;
  }
}
```

The two components are loaded side by side, in two viewports of the root component.
The URL carries only the first of them (`/workaround`), and a development build warns about the other ([AUR3407](../developer-guides/error-messages/router/aur3407.md)).
See [Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url) for how to keep both in the URL.

The example below has all three forms side by side, each in a component of its own: a path, a route id, and an array.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/can-load-redirect?file=src/child1-path.ts" %}

### Accessing fragment and query

Apart from accessing the route parameter, the query and the fragment associated with the URL can also be accessed inside the `canLoad` hook.
To this end, you can use the second argument (`next`) to this method.

The following example shows that `id` query parameter is checked whether that is an even number or not.
If that condition does not hold, then user is redirected to a different view with the query and fragment.

```typescript
import { NavigationInstruction, Params, RouteNode } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@customElement({
  name: 'c-one',
  template: `c1 \${id} fragment: \${fragment}`,
})
export class ChildOne {
  private id!: number;
  private fragment: string | null = null;
  public canLoad(
    params: Params,
    next: RouteNode
  ): boolean | NavigationInstruction {
    this.fragment = next.fragment;
    const query = next.queryParams;
    const rawId = query.get('id');
    const redirectPath = `c2?${next.queryParams.toString()}${
      next.fragment ? `#${next.fragment}` : ''
    }`;
    if (rawId === null) return redirectPath;
    const id = Number(rawId);
    if (!Number.isInteger(id) || id % 2 != 0) return redirectPath;
    this.id = id;
    return true;
  }
}
```

You can also see the example in action below.
It passes the [transition plan](./transition-plans.md) `replace` with every navigation: when only the query or the fragment changes, the router keeps the component by default, and `canLoad` does not run.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/can-load-query?file=src/child1.ts" %}

## `loading`

The `loading` method is called when your component is navigated to. If your route has any parameters supplied, they will be provided to the `loading` method as an object with one or more parameters as the first argument.

In many ways, the `loading` method is the same as `canLoad` with the exception that `loading` cannot prevent the component from loading. Where `canLoad` can be used to redirect users away from the component, the `loading` method cannot.

This lifecycle hook can be utilized to perform setup; for example, fetching data from backend API etc.

The code examples for `canLoad` above also work with `loading`, except that `loading` can neither prevent the component from being loaded nor redirect.

The following example shows that you can assign `next.title` to dynamically set this route node's title part from the `loading` hook. The router still composes the document title from the route tree.

```typescript
import { IRouteViewModel, Params, RouteNode } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@customElement({
  name: 'c-one',
  template: `c1 \${msg}`,
})
export class ChildOne implements IRouteViewModel {
  private msg!: string;
  public loading(params: Params, next: RouteNode) {
    this.msg = `loaded with id: ${params.id}`;
    next.title = 'Child One';
  }
}
```

The same title assignment can be used from other lifecycle hooks that receive the next `RouteNode` before navigation commits, such as `canLoad` and `loaded`.

In the example below, `ChildOne` is the component above, and `ChildTwo` checks the parameter in `canLoad` and uses it in `loading`.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/loading?file=src/child1.ts" %}

### Accessing parent route parameters

If a child component needs to inspect parameters defined by its parent route, inject `IRouteContext` and use its `parent` property inside the `loading` hook.

```ts
import { resolve } from '@aurelia/kernel';
import { IRouteContext, type Params } from '@aurelia/router';

export class ChildTwo {
  private readonly ctx = resolve(IRouteContext);

  loading(params: Params) {
    console.log('child params', params);
    console.log('parent params', this.ctx.parent?.node.params);
  }
}
```

Nested routes frequently need identifiers that were captured higher in the URL such as `/company/:companyId/project/:projectId/user/:userId`. Instead of manually walking the `parent` chain, resolve `IRouteContext` and call the `getRouteParameters()` helper to get a merged, read-only view of every matched segment.

```ts
import { resolve } from '@aurelia/kernel';
import { IRouteContext, type Params } from '@aurelia/router';

export class ChildThree {
  private readonly ctx = resolve(IRouteContext);

  loading(params: Params) {
    const all = this.ctx.getRouteParameters<{
      companyId: string; projectId: string; userId: string;
    }>();
    console.log('child-only params', params);
    console.log('all params', all);
  }
}
```

The result is a snapshot. Read it again in `loading` when the router reuses the component.

`getRouteParameters()` automatically prefers the closest route's keys when there are duplicates. Pass `{ mergeStrategy: 'parent-first' }` to let ancestors win, `{ mergeStrategy: 'append' }` to receive arrays ordered from parent to child, or `{ mergeStrategy: 'by-route' }` to map each value to the route id that produced it. Combine any strategy with `includeQueryParams: true` to pull query-string data into the result—see the [`IRouteContext` API reference](./navigating.md#routecontext-api) for details.

See [Customize the routing context](./navigating.md#customize-the-routing-context) for more on working with `IRouteContext`.

## `loaded`

The `loaded` hook runs after the router has activated your component, swapped it into the viewport, and scheduled any nested children. At this stage the DOM for the route is in place, making it a safe spot to start animations, set focus, send analytics, or kick off work that depends on rendered layout.

```typescript
import { IRouteViewModel, Params, RouteNode, INavigationOptions } from '@aurelia/router';
import { customElement, type ICustomElementController } from '@aurelia/runtime-html';

@customElement({
  name: 'product-page',
  template: `...
    <button class="buy">Buy now</button>
  `
})
export class ProductPage implements IRouteViewModel {
  public readonly $controller!: ICustomElementController<this>;

  public loaded(params: Params, _next: RouteNode, _current: RouteNode | null, _options: INavigationOptions) {
    console.log('Product page fully loaded', params.id);
    this.$controller.host.querySelector<HTMLButtonElement>('button.buy')?.focus();
  }
}
```

Just like `loading`, returning a promise keeps the navigation paused until the hook resolves, ensuring that post-activation work completes before the router signals navigation end.

## `canUnload`

The `canUnload` method is called when a user attempts to leave a routed view.
The first argument (`next`) of this hook is a `RouteNode` which provides information about the next route.
It is `null` if no other route takes the place of this page, for example when the user leaves its layout. For a page inside a layout, it is also `null` when the user clicks Back, or when the navigation uses a path from the root, such as `/orders/5`, even if the next page is in the same layout.

When a parent layout changes from one record to another, `current.computeAbsolutePath()` can already include the **new** parent id on RC.2 and in some later builds. For the path you are leaving, read `ICurrentRoute.path` before the navigation ends. For saving a draft, see [unloading](#unloading).
You can return a `boolean false` from this method, to disallow the router to navigate away from the current component.

The following example shows that before navigating away, the user is shown a confirmation prompt.
If the user agrees to navigate way, then the navigation is performed.
The navigation is cancelled, if the user does not confirm.

```typescript
import { resolve } from '@aurelia/kernel';
import { ICurrentRoute, type IRouteViewModel, type RouteNode } from '@aurelia/router';
import { IPlatform } from '@aurelia/runtime-html';

export class ChildOne implements IRouteViewModel {
  private readonly platform = resolve(IPlatform);
  private readonly currentRoute = resolve(ICurrentRoute);

  public canUnload(next: RouteNode | null): boolean {
    const from = this.currentRoute.path;
    const to = next?.computeAbsolutePath() ?? 'another page';
    return this.platform.window.confirm(
      `Do you want to navigate from '${from}' to '${to}'?`
    );
  }
}
```

You can see this example in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/can-unload?file=src/child1.ts" %}

## `unloading`

The `unloading` hook is called when the user navigates away from the current component.
The first argument (`next`) of this hook is a `RouteNode` which provides information about the next route.
It is `null` if no other route takes the place of this page, for example when the user leaves its layout.

This hook is like the `loading` method but inverse.

If you save a draft in `canUnload` or `unloading`, take the page’s own ID from `current.params`. The ID of a layout above it isn't in there. If the page loads on every change of layout id, keep that id in a field in `loading()`. If the router can retain the page without calling `loading()`, read `ICurrentRoute.parameterInformation` instead. Don’t save under a key taken from the incoming route: [`getRouteParameters()`](./route-parameters.md#id-2.-access-parent-and-child-parameters-together) can already return the ID of the next page at this point.

The following example shows that a `unloading` hook logs the event of unloading the component.

```typescript
public unloading(next: RouteNode | null): void {
  console.log(
    `unloading for the next route: ${next?.computeAbsolutePath() ?? 'another page'}`
  );
}
```

This can also be seen in the live example below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/unloading?file=src/child2.ts" %}

## Navigation Direction Detection

To detect the direction of navigation, you can use the `isBack` property from the `options: INavigationOptions` parameter in the lifecycle hooks.
Treat `isBack` as a hint, not proof of the direction.
The router can't always tell the two apart. If the user goes back and then opens new pages, the next Back to one of these new pages reports `false`. The first Forward after a reload reports `true`. In [hash mode](./route-expression-syntax.md#hash-mode), Back and Forward both report `true`.

```typescript
import { IRouteViewModel, INavigationOptions, Params, RouteNode } from '@aurelia/router';
import { customElement } from '@aurelia/runtime-html';

@customElement({
  name: 'my-component',
  template: `<div class="page">My Component Content</div>`,
})
export class MyComponent implements IRouteViewModel {
  public loading(
    params: Params,
    next: RouteNode,
    current: RouteNode | null,
    options: INavigationOptions
  ): void {
    if (options.isBack) {
      console.log('User navigated back to this component');
      // Apply different logic for back navigation
    } else {
      console.log('User navigated forward to this component');
      // Apply logic for forward navigation
    }
  }

  public unloading(
    next: RouteNode | null,
    current: RouteNode,
    options: INavigationOptions
  ): void {
    if (options.isBack) {
      console.log('User is navigating back from this component');
    } else {
      console.log('User is navigating forward from this component');
    }
  }
}
```

Refer the [navigation direction-aware animations example](./router-hooks.md#example-5-navigation-direction-aware-animations) to see how this can be leveraged to animate the transition of pages during navigation.

## Order of invocations

For completeness it needs to be noted that the `canLoad` hook is invoked before `loading` and `canUnload` hook is invoked before `unloading`.
For a swap in one viewport, the order is as follows. A child of a new layout can still refuse to load after its parent has been attached.

- `canUnload` hook (when present) of the current component is invoked.
- `canLoad` hook (when present) of the next component (assuming that the `canUnload` returned `true`) is invoked.
- `unloading` hook (when present) of the current component is invoked.
- `loading` hook (when present) of the next component is invoked.

Each step waits for the one before it, even if the hooks are asynchronous: `loading` of the next component starts when `unloading` of the current component has finished.

## Order of invocations of component lifecycle hooks

The `attached` [lifecycle hook](../components/component-lifecycles.md) of the components is invoked bottom-up. As an example, let us assume that we have the following constellation of components.

```html
<app-root>
  <component-one>
    <component-two>
    </component-two>
  </component-one>
</app-root>
```

In this case, the component lifecycle hooks are invoked in the following order.

1. component-two `attached`.
2. component-one `attached`.
3. app-root `attached`.

This is also the same for the router, except for a component that hosts a viewport, such as the "application root" component: it is attached before the component that its viewport shows. Tweaking the example above slightly, let us assume that we have the following constellation of components.

```html
<app-root>
  <routed-view>
    <component-one>
      <component-two>
      </component-two>
    </component-one>
  </routed-view>
</app-root>
```

In this case, the component lifecycle hooks are invoked in the following order.

1. app-root `attached`.
2. component-two `attached`.
3. component-one `attached`.
4. routed-view `attached`.

Note that the application root is attached before any other components are attached. This happens because the router starts loading the first route only after the app-root, and thereby the viewport(s) it is hosting, are fully activated/attached. In order to load a route, the router needs registered viewports. The registration process of a viewport only happens during the `hydrated` phase of a viewport. More details on this topic, can be found in this [GitHub issue](https://github.com/aurelia/aurelia/issues/2019).

## Inspecting current route and query inside lifecycle hooks

Within lifecycle hooks like `canLoad`, `loading`, etc., you can also inspect the `RouteNode`:

```typescript
import { IRouteViewModel, RouteNode, Params } from '@aurelia/router';

export class Product implements IRouteViewModel {
  public loading(params: Params, next: RouteNode): void {
    const queryParam = next.queryParams.get('discount');
    const rawPath = next.computeAbsolutePath();
    console.log('Raw path is:', rawPath, 'and discount param is:', queryParam);
  }
}
```

You can also inject `ICurrentRoute` for a global view of the route, query, and title. It is updated when the navigation ends, so in `canLoad`, `loading`, and `loaded` it still describes the previous page. Use the `RouteNode` there. In `canUnload` and `unloading`, the previous page is the one that the user leaves, so `ICurrentRoute` is right.
