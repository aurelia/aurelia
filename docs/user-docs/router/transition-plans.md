---
description: Learn how Router handles the re-entrance of the same component and how to override the default behavior.
---

# Transition plan

The transition plan in router is meant for deciding how to process a navigation instruction that intends to load the same component that is currently loaded/active, but with different parameters.
As the router uses a sensible default based on the user-voice, probably you never need to touch this area.
However, it is still good to know how to change those defaults, whenever you are in need to do that (and we all know that such needs will arise from time to time).

Transition plan can be configured using the `transitionPlan` property in the [routing configuration](./configuring-routes.md#advanced-route-configuration-options).
The allowed values are `replace`, `invoke-lifecycles`, `none` or a function that returns one of these values.

- `replace`: This instructs the router to completely remove the current component and create a new one, behaving as if the component is changed. This is the default behavior if the parameters are changed.
- `invoke-lifecycles`: This instructs the router to call the lifecycle hooks (`canUnload`, `canLoad`, `unloading`, `loading`, and `loaded`) of the component.
- `none`: Does nothing. This is the default behavior, when nothing is changed.

A plan that you pass with a call, in the `transitionPlan` [navigation option](./navigating.md#using-navigation-options), is used for that navigation over the plan of the route, with `IRouter` and with the `IContextRouter` of a component: with the routes of the first example below, `router.load('ce1/1', { transitionPlan: 'replace' })` at `/ce1/1` creates `CeOne` again, and `router.load('ce1/2', { transitionPlan: 'none' })` keeps it and runs none of its hooks. The plan applies to every level that the path names, from the component that owns the call: for a layout with the route path `shop` and a page with the route path `c/:id` below it, `load('/shop/c/2', { transitionPlan: 'replace' })` on `IRouter` unloads and loads the layout as well, and `load('c/2', { transitionPlan: 'replace' })` on the `IContextRouter` of the layout unloads and loads only the page.

## How does it work

To inherit the parent's `transitionPlan`, list the child as `{ component: Child }`. A class listed directly, as in `routes: [Child]`, doesn't inherit the plan.

When the `transitionPlan` property in the [routing configuration](./configuring-routes.md#advanced-route-configuration-options) is not configured, router uses `replace` when the route path or the parameters are changed and `none` otherwise.

{% hint style="info" %}
It might be normal to think that the default selection of the `replace` transition plan when the parameter changes, to be an overkill and the default selection should have been `invoke-lifecycles` instead.
`replace` is the default because it causes fewer surprises than `invoke-lifecycles`.
{% endhint %}

On 2.0.0-rc.2, include the path when changing the query. For example, use `router.load('/shop/c/1?page=2')` at `/shop/c/1`. A call to `IRouter.load('?page=2')` can leave that page.

In the newer router, a string that starts with `?` names no route. It keeps the page that is open and replaces its query. The whole page stays as it is, with everything that its viewports show: no component is created again and no `canLoad`, `loading`, `canUnload` or `unloading` hook runs. A configured transition plan is not read for such a navigation. A plan that you pass with the call, in the `transitionPlan` [navigation option](./navigating.md#using-navigation-options), applies to every level of the page: in a page below a layout, `router.load('?page=2', { transitionPlan: 'invoke-lifecycles' })` runs the hooks of the layout and of the page, and `'replace'` creates both again.

## Transition plans are inherited

Transition plans defined on the root are inherited by the children.
The example below shows that the `transitionPlan` on the root is configured to `replace` and this transition plan is inherited by the child route configuration.
Each click on the link whose path is not the URL that is shown creates the component new, and the view reflects that as well. A click on the link whose path is the URL that is shown keeps the component, because the route path and the parameters stay the same, and then the router uses `none`, whatever plan is configured. The same holds for the first click on `ce-one` after the start at `/`, because the empty route path counts as the same route path.

```typescript
import { customElement } from '@aurelia/runtime-html';
import { IRouteViewModel, route } from '@aurelia/router';

@customElement({ name: 'ce-one', template: 'ce1 ${id1} ${id2}' })
class CeOne implements IRouteViewModel {
  private static id1: number = 0;
  private static id2: number = 0;
  // Every instance gets a new id.
  private readonly id1: number = ++CeOne.id1;
  private id2: number;
  public canLoad(): boolean {
    // Every time the lifecycle hook is called, a new id is generated.
    this.id2 = ++CeOne.id2;
    return true;
  }
}

@route({
  transitionPlan: 'replace',
  routes: [
    {
      id: 'ce1',
      path: ['', 'ce1', 'ce1/:id'],
      component: CeOne,
    },
  ],
})
@customElement({
  name: 'my-app',
  template: `<a load="ce1">ce-one</a> <a load="ce1/1">ce-one/1</a><br><au-viewport></au-viewport>`,
})
export class MyApp {}
```

See this example in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/inherited-transition-plan?file=src/my-app.ts" %}

## Use a function to dynamically select transition plan

You can use a function to dynamically select transition plan based on route nodes.
The following example shows that, where for every components, apart from the root component, `invoke-lifecycles` transition plan is selected.

```typescript
import { customElement } from '@aurelia/runtime-html';
import { IRouteViewModel, route, RouteNode } from '@aurelia/router';

@customElement({ name: 'ce-one', template: 'ce1 ${id1} ${id2}' })
class CeOne implements IRouteViewModel {
  private static id1: number = 0;
  private static id2: number = 0;
  // Every instance gets a new id.
  private readonly id1: number = ++CeOne.id1;
  private id2: number;
  public canLoad(): boolean {
    // Every time the lifecycle hook is called, a new id is generated.
    this.id2 = ++CeOne.id2;
    return true;
  }
}

@route({
  transitionPlan(_current: RouteNode, next: RouteNode) {
    return next.component.Type === MyApp ? 'replace' : 'invoke-lifecycles';
  },
  routes: [
    {
      id: 'ce1',
      path: ['', 'ce1', 'ce1/:id'],
      component: CeOne,
    },
  ],
})
@customElement({
  name: 'my-app',
  template: `<a load="ce1">ce-one</a> <a load="ce1/1">ce-one/1</a><br><au-viewport></au-viewport>`,
})
export class MyApp {}
```

The behavior can be validated by alternatively clicking the links multiple times and observing that the `CeOne#id2` increases, whereas `CeOne#id1` remains constant.
This shows that every attempt to load the `CeOne` only invokes the lifecycle hooks without re-instantiating the component every time.
You can try out this example below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/transition-plan-function?file=src/my-app.ts" %}

This can be interesting when dealing with [sibling viewports](./viewports.md#sibling-viewports), as you can select different transition plan for different siblings.

```typescript
import { customElement } from '@aurelia/runtime-html';
import { IRouteViewModel, route, RouteNode } from '@aurelia/router';

@customElement({ name: 'ce-two', template: 'ce2 ${id1} ${id2}' })
class CeTwo implements IRouteViewModel {
  private static id1: number = 0;
  private static id2: number = 0;
  private readonly id1: number = ++CeTwo.id1;
  private id2: number;
  public canLoad(): boolean {
    this.id2 = ++CeTwo.id2;
    return true;
  }
}

@customElement({ name: 'ce-one', template: 'ce1 ${id1} ${id2}' })
class CeOne implements IRouteViewModel {
  private static id1: number = 0;
  private static id2: number = 0;
  private readonly id1: number = ++CeOne.id1;
  private id2: number;
  public canLoad(): boolean {
    this.id2 = ++CeOne.id2;
    return true;
  }
}

@route({
  transitionPlan(current: RouteNode, next: RouteNode) {
    return next.component.Type === CeTwo ? 'invoke-lifecycles' : 'replace';
  },
  routes: [
    {
      id: 'ce1',
      path: ['ce1', 'ce1/:id'],
      component: CeOne,
    },
    {
      id: 'ce2',
      path: ['ce2', 'ce2/:id'],
      component: CeTwo,
    },
  ],
})
@customElement({
  name: 'ro-ot',
  template: `
<a load.bind="[{ path: 'ce1/1', viewport: '$1' }, { path: 'ce2/1', viewport: '$2' }]">ce1/1 and ce2/1</a>
<a load.bind="[{ path: 'ce1/2', viewport: '$1' }, { path: 'ce2/2', viewport: '$2' }]">ce1/2 and ce2/2</a>
<div id="content">
  <au-viewport name="$1"></au-viewport>
  <au-viewport name="$2"></au-viewport>
</div>
`,
})
export class MyApp {}
```

The example above selects `invoke-lifecycles` for the `CeTwo` and `replace` for everything else.
When you alternatively click the links multiple times, you can see that `CeOne` is re-instantiated every time whereas for `CeTwo` only the lifecycles hooks are invoked and the instance is reused.
You can see the example in action below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/router/transition-plan-siblings?file=src/my-app.ts" %}

{% hint style="info" %}
Each link loads both viewports in one navigation, with an array that has one instruction for each viewport.
The URL names only the route of the first viewport (`/ce1/1`), and a development build warns about it: AUR3411 for the `href` of each link, and AUR3407 for the URL at the first click. Refer to [Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url).
{% endhint %}
