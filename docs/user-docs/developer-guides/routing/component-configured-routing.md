---
description: >-
  Working with the hybrid approach to routing, configure routing from within
  components.
---

# Component configured routing

{% hint style="info" %}
**Bundler note:** These examples import '.html' files as raw strings (showing '?raw' for Vite/esbuild). Configure your bundler as described in [Importing external HTML templates with bundlers](../../components/components.md#importing-external-html-templates-with-bundlers) so the imports resolve to strings on Webpack, Parcel, etc.
{% endhint %}

If direct routing isn't verbose enough for you and configured routing is too verbose, component configured routing is a mix between the two and falls somewhere in the middle. Using decorators to configure your components and router options, still requires very little code.

This approach works wonders for situations where you want a section inside your application with its own viewport and subset of routes. For example, a profile page with child routes for pages within that section, a section for the user's profile information, and a view for their items.

**Your view model might look like the following:**

```typescript
import { customElement } from '@aurelia/runtime-html';
import { IRouteViewModel, route } from '@aurelia/router';


import template from './user-profile.html?raw';

@route({
  routes: [
    { id: 'info', path: '', component: UserInfoCustomElement, title: 'Profile' },
    { path: 'items', component: UserItemsCustomElement, title: 'Profile' },
  ],
})
@customElement({ name: 'user-profile', template })
export class UserProfileCustomElement implements IRouteViewModel {

}
```

**Your view might be something basic like this:**

```html
<div class="user-profile-container">
    <ul>
      <li class="nav-item">
        <a class="nav-link" load="route: info">
          My Info
        </a>
      </li>
      <li class="nav-item">
        <a class="nav-link" load="route: items">
          My Items
        </a>
      </li>
    </ul>

    <au-viewport></au-viewport>
</div>
```

Notice how we import the `route` decorator and supply an object containing a `routes` property? You can define your routes and pass in the component for the router to instantiate.

One line of code of notable interest is our first route has an empty path, denoted by the empty single quotes, `path: ''` this tells the router that this is our default route for this view. We are loading the user info component if no other route is specified.

Both links name a route by its route id, with `route`. `info` is the `id` of the first route. A route that has no `id` is known by its first route path, so `route: items` finds the second route. Without `route`, the value of `load` is a path. A path that you navigate with is matched against route paths, level by level: `load="items"` reaches the same route. A string is always such a path. It is never a route id: `load="info"` looks for a route with the route path `info`, finds none, and fails, although a route has that route id. A development build tells you both ways to write what you meant.

