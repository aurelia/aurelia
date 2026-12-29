# Router Architecture Diagrams

These diagrams describe the router after RC.2. On RC.2, calls such as `router.load({ route: 'products' })` give AUR3400. Use a path such as `router.load('/products/42')` instead.

## Table of Contents
1. [Route Matching Pipeline](#id-1.-route-matching-pipeline)
2. [Navigation Flow](#id-2.-navigation-flow)
3. [Lifecycle Hook Execution Order](#id-3.-lifecycle-hook-execution-order)
4. [Component vs Router Hooks](#id-4.-component-vs-router-hooks)
5. [Viewport Hierarchy](#id-5.-viewport-hierarchy)
6. [History Strategy](#id-6.-history-strategy)
7. [Transition Plans](#id-7.-transition-plans)
8. [Route Parameter Flow](#id-8.-route-parameter-flow)

---

## 1. Route Matching Pipeline

How the router resolves a URL to components:

```
┌──────────────────────────────────────────────────────────┐
│ User opens: /products/42/reviews?sort=date#section2      │
└──────────────────┬───────────────────────────────────────┘
                   ↓
        ┌──────────────────────┐
        │ 1. Parse URL         │
        │ Path: /products/42/  │
        │       reviews        │
        │ Fragment: #section2  │
        │ Query: ?sort=date    │
        └──────────┬───────────┘
                   ↓
        ┌──────────────────────┐
        │ 2. Match Routes      │
        │ - Check path pattern │
        │ - Extract params     │
        │ - Apply constraints  │
        └──────────┬───────────┘
                   ↓
        ┌──────────────────────┐
        │ 3. Build Route Tree  │
        │ Root                 │
        │  └─ Products (:id)   │
        │      └─ Reviews      │
        └──────────┬───────────┘
                   ↓
        ┌──────────────────────┐
        │ 4. Execute Hooks     │
        │ - canUnload (prev)   │
        │ - canLoad (guard)    │
        │ - loading (data)     │
        └──────────┬───────────┘
                   ↓
        ┌──────────────────────┐
        │ 5. Render Components │
        │ - Swap viewports     │
        │ - loaded hooks       │
        │ - Update title       │
        └──────────────────────┘

Route Configuration Match Example:

routes: [
  {
    path: 'products/:id',           ✓ Matches /products/42
    component: ProductDetail,
    routes: [
      { path: 'reviews', ... }      ✓ Matches /reviews
    ]
  },
  {
    path: 'orders/:id{{^\\d+$}}',   ✓ Only if :id is numeric
    component: OrderDetail
  }
]
```

**Key Points**:
- The most specific route wins, whatever its place in the configuration: `products/new` before `products/:id`
- Parameters are extracted during matching
- Constraints (`{{regex}}`) are validated
- Hierarchical routes build a route tree

[Route matching documentation →](./configuring-routes.md)

---

## 2. Navigation Flow

How different navigation methods work:

```
┌─────────────────────────────────────────────────────────────┐
│                     NAVIGATION METHODS                      │
└─────────────────────────────────────────────────────────────┘

METHOD 1: href attribute (Declarative)
─────────────────────────────────────────
<a href="products/42">             ┌──────────────┐
    ──────────────────────────────>│ href handler │
                                   └──────┬───────┘
                                          ↓
                               ┌──────────────────────┐
                               │ Read the string as a │
                               │ path from the        │
                               │ component that owns  │
                               │ the link             │
                               └──────────┬───────────┘
                                          ↓
                                   Navigate to path

Starts at: The routed component whose template has the link
Path:  name or ./name = a child route of that component
       ../name        = a route next to that component (a sibling)
       ../            = one level up, per ../
       /              = the root of the application
Href:  Rendered absolute, updated after each navigation that ends


METHOD 2: load attribute (Path or route id)
───────────────────────────────────────────
<a load="products/42">             ┌──────────────┐
    ──────────────────────────────>│ load handler │
<a load="route: products;          │              │
         params.bind: {id: 42}">──>│              │
                                   └──────┬───────┘
                                          ↓
                               ┌──────────────────────┐
                               │ Plain value: a path, │
                               │ read exactly as href │
                               │                      │
                               │ route: a route id,   │
                               │ looked up among the  │
                               │ routes of the        │
                               │ component that owns  │
                               │ the link, then of    │
                               │ each one above it    │
                               └──────────┬───────────┘
                                          ↓
                                   Navigate to route

Starts at: Same as href, can bind custom context
Route id:  products is the route id of the route
           { id: 'products', path: 'products/:id' }
Active:    Supports .active bindable for styling


METHOD 3: load() (Programmatic)
────────────────────────────────────────────
In a component:                      In a service or router hook:
contextRouter.load('products/42', {  router.load('/products/42', {
  queryParams: { ... }                 queryParams: { ... }
});                                  });
          │                                    │
┌─────────┴───────────┐              ┌─────────┴───────────┐
│ IContextRouter.load │              │ IRouter.load        │
│ Starts at: the      │              │ Starts at: the root │
│ component           │              │ component           │
└─────────┬───────────┘              └─────────┬───────────┘
          └──────────────────┬─────────────────┘
                             ↓
                  ┌──────────────────────┐
                  │ Full JavaScript API  │
                  │ - Error handling     │
                  │ - Async/await        │
                  │ - Options object     │
                  └──────────┬───────────┘
                             ↓
                      Navigate to route

IContextRouter: Bound to the component that resolves it; reads a
                string like a link in that component's template
IRouter:        Without a context option, starts at the root.
                Use a leading / to make that explicit.
Returns: Promise<boolean>. A guard refusal resolves to false;
         a successful redirect resolves to true. A failure rejects.


ALL METHODS CONVERGE
────────────────────────────────────────────
                    ↓
         ┌────────────────────┐
         │ Router Core Engine │
         └──────────┬─────────┘
                    ↓
         ┌────────────────────┐
         │ Route Matching     │
         │ Hook Execution     │
         │ Component Loading  │
         └────────────────────┘
```

**Decision Guide**:
- Use `href` for simple, static links; `href` and `load` read a path the same way
- Use `load` when you need a route id with bound parameters (`route:`) or active state
- Use `IContextRouter.load()` for conditional/programmatic navigation in a component
- Use `IRouter.load()` in services and router hooks, with a path from the root or a route id in `route`

[Navigation documentation →](./navigating.md)

---

## 3. Lifecycle Hook Execution Order

This example swaps ComponentA for ComponentB in a single viewport. It shows when each hook starts. A nested layout can attach before the router calls its child’s `canLoad`.

```
┌────────────────────────────────────────────────────────┐
│ Navigation: /page-a  →  /page-b                        │
└────────────────────────────────────────────────────────┘

PHASE 1: CAN UNLOAD (Current Component)
════════════════════════════════════════
ComponentA (current)
  ↓
┌─────────────────────────────────┐
│ 1. canUnload()                  │ → Return false to cancel navigation
│    - Check unsaved changes      │   Return true to allow
│    - User confirmation          │
└─────────────────┬───────────────┘
                  ↓
         [Navigation Cancelled?] ─── No ──→ Continue
                  │
                 Yes
                  ↓
            Stay on page A


PHASE 2: CAN LOAD (Next Component)
══════════════════════════════════════
ComponentB (next)
  ↓
┌─────────────────────────────────┐
│ 2. Router hooks: canLoad()      │ → Return false to block
│    - Authentication checks       │   Return NavigationInstruction to redirect
│    - Authorization               │   Return true to allow
└─────────────────┬───────────────┘
                  ↓
┌─────────────────────────────────┐
│ 3. Component: canLoad()         │ → Component-level validation
│    - Parameter validation        │
│    - Conditional logic           │
└─────────────────┬───────────────┘
                  ↓
         [Navigation Allowed?] ─── No ──→ Stay on page A or redirect
                  │
                 Yes
                  ↓
            Continue to load


PHASE 3: UNLOADING (Current Component)
═══════════════════════════════════════
ComponentA (current)
  ↓
┌─────────────────────────────────┐
│ 4. Router hooks: unloading()    │
│    - Global cleanup             │
└─────────────────┬───────────────┘
                  ↓
┌─────────────────────────────────┐
│ 5. Component: unloading()       │
│    - Save drafts                │
│    - Cleanup subscriptions      │
│    - Log analytics              │
└─────────────────────────────────┘


PHASE 4: LOADING (Next Component)
══════════════════════════════════════
ComponentB (next)
  ↓
┌─────────────────────────────────┐
│ 6. Router hooks: loading()      │
│    - Shared data loading        │
└─────────────────┬───────────────┘
                  ↓
┌─────────────────────────────────┐
│ 7. Component: loading()         │
│    - Fetch component data       │
│    - Initialize state           │
│    - Page A is still shown      │
└─────────────────┬───────────────┘
                  ↓
         Swap viewport content
         (ComponentA → ComponentB)
                  ↓
┌─────────────────────────────────┐
│ 8. ComponentA detached          │ ← Standard Aurelia lifecycle
│    - DOM removal                │
└─────────────────┬───────────────┘
                  ↓
┌─────────────────────────────────┐
│ 9. ComponentB attached          │ ← Standard Aurelia lifecycle
│    - DOM insertion              │
└─────────────────┬───────────────┘
                  ↓
┌─────────────────────────────────┐
│ 10. Component: loaded()         │
│     - Post-render effects       │
│     - Scroll to top             │
│     - Track page view           │
└─────────────────┬───────────────┘
                  ↓
┌─────────────────────────────────┐
│ 11. Update browser history      │
│     Update document title       │
└─────────────────────────────────┘
                  ↓
           Navigation Complete


TIMING DIAGRAM (with async operations)
═══════════════════════════════════════════

Time  ComponentA              ComponentB
────  ──────────              ──────────
  0ms canUnload() ────────┐
                          │
100ms                     └─> [approved]
                              canLoad() ──────┐
                                              │
200ms                                         └─> [approved]
      unloading() ───────┐
                         │
250ms                    └─> [cleanup done]
                             loading() ──────┐
                                             │ ← async data fetch
400ms                                        └─> [data loaded]
      [detached]
                             [attached]
                             loaded() ───────┐
                                             │
410ms                                        └─> [done]
      ████████ (visible)    ░░░░░░░░ (hidden)
      ░░░░░░░░ (hidden)     ████████ (visible)
```

**Important Notes**:
1. All hooks can be async (return Promise)
2. Router waits for all hooks of a step before it starts the next step. Within `unloading`, `loading`, and `loaded`, the component hook does not wait for an async router hook
3. Returning `false` from guard hooks stops navigation
4. Router hooks run before component hooks
5. `loading` of the next component starts when `unloading` of the current one has finished

[Lifecycle hooks documentation →](./routing-lifecycle.md)

---

## 4. Component vs Router Hooks

Two ways to implement lifecycle logic:

```
┌─────────────────────────────────────────────────────────────┐
│               COMPONENT HOOKS (Local)                       │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│  export class ProductDetail implements IRouteViewModel {    │
│    canLoad(params: Params): boolean {                       │
│      // 'this' refers to component instance                 │
│      return this.validateProduct(params.id);                │
│    }                                                         │
│  }                                                           │
│                                                              │
│  ✓ Use for component-specific logic                         │
│  ✓ Direct access to component state via 'this'              │
│  ✓ Runs only for this component                             │
│  ✗ Cannot share logic across components                     │
└─────────────────────────────────────────────────────────────┘

                              ↓↑

┌─────────────────────────────────────────────────────────────┐
│              ROUTER HOOKS (Shared/Global)                   │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│  @lifecycleHooks()                                           │
│  export class AuthHook {                                     │
│    canLoad(                                                  │
│      viewModel: IRouteViewModel,  ← component instance      │
│      params: Params,                                         │
│      next: RouteNode                                         │
│    ): boolean {                                              │
│      // 'this' is the hook instance, not the component      │
│      // The login page needs data: { public: true }         │
│      return next.data?.public === true                      │
│        || this.authService.isAuthenticated();               │
│    }                                                         │
│  }                                                           │
│                                                              │
│  // Register globally                                        │
│  Aurelia.register(RouterConfiguration, AuthHook)             │
│    .app(MyApp).start();                                      │
│                                                              │
│  ✓ Share logic across all components                        │
│  ✓ Centralized cross-cutting concerns                       │
│  ✓ Access component via viewModel parameter                 │
│  ✗ Extra indirection to access component state              │
└─────────────────────────────────────────────────────────────┘


EXECUTION ORDER (both registered)
══════════════════════════════════════════════════════════════

Navigation triggered
        ↓
┌─────────────────────┐
│ 1. Router Hooks     │ ← Runs first (global checks)
│    canLoad()        │
└──────────┬──────────┘
           ↓
    [return false?] ─── Yes ──→ Navigation blocked
           │
          No
           ↓
┌─────────────────────┐
│ 2. Component Hook   │ ← Runs second (local checks)
│    canLoad()        │
└──────────┬──────────┘
           ↓
    [return false?] ─── Yes ──→ Navigation blocked
           │
          No
           ↓
   Navigation continues


COMMON PATTERNS
═══════════════════════════════════════════════════════════

Pattern 1: Authentication (Router Hook)
────────────────────────────────────────
@lifecycleHooks()
class AuthHook {
  canLoad(vm, params, next) {
    if (!next.data?.public && !isLoggedIn) return 'login';
    return true;
  }
}
→ Applies to all routes without data: { public: true }
→ The login page has to be public
→ Centralized auth logic


Pattern 2: Data Loading (Component Hook)
─────────────────────────────────────────
class ProductDetail implements IRouteViewModel {
  async loading(params: Params) {
    this.product = await fetchProduct(params.id);
  }
}
→ Component-specific data
→ Direct state access


Pattern 3: Mixed Approach (Both)
─────────────────────────────────────────
@lifecycleHooks()
class PermissionHook {
  canLoad(vm, params, next) {
    const requiredPermission = next.data?.permission;
    return this.hasPermission(requiredPermission);
  }
}

class AdminPanel implements IRouteViewModel {
  canLoad(params) {
    // Additional component-specific checks
    return this.validateContext(params);
  }
}
→ Global permission check first
→ Then component-specific validation
```

**Decision Guide**:
- **Router hooks** for: Authentication, authorization, logging, analytics
- **Component hooks** for: Data fetching, validation, component state
- **Both** when you need layered checks (global + local)

[Router hooks →](./router-hooks.md) | [Component hooks →](./routing-lifecycle.md)

---

## 5. Viewport Hierarchy

How viewports nest and relate to each other:

```
SIMPLE (SINGLE VIEWPORT)
════════════════════════════════════

<my-app>
  <nav>...</nav>
  <au-viewport></au-viewport>  ← Single viewport
</my-app>

Route: /products
         ↓
┌────────────────┐
│ <my-app>       │
│   <nav>        │
│   ┌──────────┐ │
│   │ Products │ │ ← Loaded into viewport
│   └──────────┘ │
│ </my-app>      │
└────────────────┘


HIERARCHICAL (NESTED VIEWPORTS)
═══════════════════════════════════════════════

<my-app>
  <au-viewport></au-viewport>        ← Root viewport
    ↓
    <products-page>
      <au-viewport></au-viewport>    ← Child viewport
        ↓
        <product-detail>
          <au-viewport></au-viewport> ← Viewport for the reviews
        </product-detail>
    </products-page>
</my-app>

Route: /products/42/reviews
         ↓
┌─────────────────────────────────────┐
│ Root Component (my-app)             │
│ ┌─────────────────────────────────┐ │
│ │ Products (viewport: default)    │ │
│ │ ┌─────────────────────────────┐ │ │
│ │ │ Product 42 (viewport: deflt)│ │ │
│ │ │ ┌─────────────────────────┐ │ │ │
│ │ │ │ Reviews (viewport: def) │ │ │ │
│ │ │ └─────────────────────────┘ │ │ │
│ │ └─────────────────────────────┘ │ │
│ └─────────────────────────────────┘ │
└─────────────────────────────────────┘

Route Tree:
Root
 └─ products
     └─ 42 (product-detail)
         └─ reviews


SIBLING VIEWPORTS (MULTIPLE VIEWPORTS)
═══════════════════════════════════════════════

<my-app>
  <div class="layout">
    <au-viewport name="left" default="products"></au-viewport>
    <au-viewport name="right"></au-viewport>
  </div>
</my-app>

URL: /details/42
         ↓
┌───────────────────────────────────────┐
│ Root Component                        │
│ ┌───────────────┬─────────────────┐   │
│ │ Products      │ Product Details │   │
│ │ (left)        │ (right)         │   │
│ │               │ ID: 42          │   │
│ │ - Item 1      │                 │   │
│ │ - Item 2      │ Description...  │   │
│ │ - Item 3      │                 │   │
│ └───────────────┴─────────────────┘   │
└───────────────────────────────────────┘

Route Configuration:
routes: [
  { id: 'products', path: 'products', component: ProductList },
  { id: 'details', path: 'details/:id', component: ProductDetail,
    viewport: 'right' }
]

How the plain path /details/42 fills both viewports:
right: details/42, because its route declares viewport: 'right'
left:  products, the default of that viewport (not in the URL)

Navigation:
router.load({ route: 'details', params: { id: '42' } });
→ URL: /details/42 (a reload restores both viewports)

Array form, one object for each viewport:
router.load([
  { route: 'products', viewport: 'left' },
  { route: 'details', params: { id: '42' }, viewport: 'right' }
]);
→ URL: /details/42 (products is the default of left, so the URL
  names details; a reload restores both viewports)

By default the URL is a plain path: it contains no viewport
name, and it names the content of one sibling viewport at most.
Content that the URL does not name comes back after a reload
or Back only if it is the default of its viewport. Without
default="products", the array form writes /products, a
development build warns, and the details are lost on a reload.


COMPLEX (NESTED + SIBLING)
═══════════════════════════════════════════════

<my-app>
  <au-viewport></au-viewport>           ← Root
    ↓
    <dashboard>
      <au-viewport name="main"></au-viewport>
      <au-viewport name="sidebar"></au-viewport>
        ↓                    ↓
        <content>       <sidebar-content>
          <au-viewport></au-viewport>  ← Nested in main
        </content>
    </dashboard>
</my-app>

Route Configuration:
my-app:    routes: [{ path: 'dashboard', component: Dashboard }]
dashboard: routes: [
             { path: 'content', component: Content },
             { path: 'sidebar', component: SidebarContent }
           ]
content:   routes: [{ path: 'nested', component: NestedComp }]

Navigation (a route that has no id is known by its first route path):
router.load({
  route: 'dashboard',
  children: [
    { route: 'content', viewport: 'main',
      children: [{ route: 'nested' }] },
    { route: 'sidebar', viewport: 'sidebar' }
  ]
});
→ URL: /dashboard/content/nested (a reload does not
  restore the sidebar)
         ↓
┌──────────────────────────────────────────┐
│ Root (my-app)                            │
│ ┌──────────────────────────────────────┐ │
│ │ Dashboard                            │ │
│ │ ┌─────────────────┬────────────────┐ │ │
│ │ │ Main            │ Sidebar        │ │ │
│ │ │ ┌─────────────┐ │                │ │ │
│ │ │ │ Nested Comp │ │ Sidebar Content│ │ │
│ │ │ └─────────────┘ │                │ │ │
│ │ └─────────────────┴────────────────┘ │ │
│ └──────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

**Key Concepts**:
- **Default viewport**: `<au-viewport></au-viewport>` (no name)
- **Named viewport**: `<au-viewport name="aside"></au-viewport>`
- **Target viewport**: Set `viewport` on the route, or pass `{ route, viewport }` or `{ path, viewport }` when navigating
- **Hierarchical**: Nested components each have their own viewport
- **Sibling**: Multiple viewports at the same level
- **URL**: A plain path without viewport names. Content of sibling viewports that a plain path cannot carry is left out of the URL; `LegacyUrlSyntax` writes sibling viewports into the URL

[Viewports documentation →](./viewports.md) | [Sibling viewports and the URL →](./viewports.md#sibling-viewports-and-the-url)

---

## 6. History Strategy

How router interacts with browser history:

```
STRATEGY: 'push' (default)
══════════════════════════════════════════

User Journey:
  /home  →  /about  →  /contact

Browser History Stack:
┌─────────────┐
│  /contact   │ ← Current (length: 3)
├─────────────┤
│  /about     │   [Back button goes here]
├─────────────┤
│  /home      │
└─────────────┘

Code:
router.load('contact', { historyStrategy: 'push' });

✓ Each navigation adds new entry
✓ Back button works as expected
✓ Forward button available after going back
✗ History grows unbounded


STRATEGY: 'replace'
══════════════════════════════════════════

User Journey:
  /home  →  /about  →  /contact (replace)

Browser History Stack:
┌─────────────┐
│  /contact   │ ← Current (length: 2)
├─────────────┤
│  /home      │   [Back button goes here]
└─────────────┘
     ↑
 /about was replaced by /contact

Code:
router.load('contact', { historyStrategy: 'replace' });

✓ No history pollution
✓ Good for redirects/corrections
✓ Prevents "back" to intermediate states
✗ Can't navigate back to replaced pages


STRATEGY: 'none'
══════════════════════════════════════════

User Journey:
  /home  →  /about  →  /contact (none)

Browser History Stack:
┌─────────────┐
│  /about     │ ← Current (length: 2)
├─────────────┤
│  /home      │   [Back button goes here]
└─────────────┘

URL bar shows: /about
But the page shows: contact

Code:
router.load('contact', { historyStrategy: 'none' });

✓ No history interaction at all
✓ Good for modal-style navigation
✗ Back button goes to previous app page, not /about
✗ URL and page out of sync


COMPARISON
══════════════════════════════════════════════════════════

Use Case                           | Strategy
─────────────────────────────────────────────────────────
Normal navigation                  | 'push'
Redirect after login               | 'replace'
Fixing invalid route               | 'replace'
Multi-step form (same logical page)| 'replace'
Modal / overlay content            | 'none'
Wizard steps (want back to work)   | 'push'
Correcting user typos in URL       | 'replace'


REAL-WORLD EXAMPLE: Login Flow
═══════════════════════════════════

// User tries to access protected route
canLoad() {
  if (!isLoggedIn) {
    // Redirect to login, which adds an entry for /login
    return 'login';
  }
}

// After successful login
login() {
  authenticate();
  // Navigate to dashboard WITH replace
  // So "back" from dashboard doesn't go to login
  router.load('dashboard', { historyStrategy: 'replace' });
}

History progression:
1. User at /home
2. Clicks a link to /admin → redirected to /login
   History: [/home, /login]
3. After login → /dashboard (replace)
   History: [/home, /dashboard]
4. Back button → goes to /home (skips /login)


REAL-WORLD EXAMPLE: Wizard
═══════════════════════════════════

// Multi-step form
wizard.nextStep() {
  currentStep++;
  // Use push so back button works
  router.load(`wizard/step${currentStep}`, {
    historyStrategy: 'push'
  });
}

History: /wizard/step1 → /wizard/step2 → /wizard/step3
Back button goes through steps correctly


REAL-WORLD EXAMPLE: Search Filters
══════════════════════════════════════

// User adjusts filters
applyFilters() {
  // Use replace to update URL without history spam
  router.load('search', {
    queryParams: { ...filters },
    historyStrategy: 'replace'
  });
}

Without replace:
/search → /search?cat=A → /search?cat=A&sort=price
         → /search?cat=A&sort=price&page=2
         → /search?cat=A&sort=price&page=3
[User hits back 4 times to go back!]

With replace:
/search → /search?cat=A&sort=price&page=3
[User hits back once to go back!]
```

**Decision Guide**:
- **push**: Normal navigation, want history
- **replace**: Redirects, corrections, interim states
- **none**: Modals, overlays, no history needed

[History strategy documentation →](./router-configuration.md#configure-browser-history-strategy)

---

## 7. Transition Plans

What happens when navigating to the same component with different parameters:

```
Scenario: Navigate from /users/1 to /users/2
(Same component, different parameter)


TRANSITION PLAN: 'replace' (default)
════════════════════════════════════════

/users/1 (ComponentA, id=1)
    ↓
router.load('/users/2')
    ↓
┌──────────────────────────────┐
│ 1. Check both instances      │
│    - Old: canUnload() called │
│    - New component instance  │
│    - New: canLoad() called   │
└────────────┬─────────────────┘
             ↓
┌──────────────────────────────┐
│ 2. Prepare the change        │
│    - Old: unloading() called │
│    - New: loading() called   │
└────────────┬─────────────────┘
             ↓
┌──────────────────────────────┐
│ 3. Swap the instances        │
│    - Old: detaching() called │
│    - Old component destroyed │
│    - New: attached() called  │
│    - New: loaded() called    │
└────────────┬─────────────────┘
             ↓
/users/2 (ComponentA, id=2) ← Different instance

Timeline:
ComponentA(id=1)  ComponentA(id=2)
  canUnload()
                  canLoad()
  unloading()
                  loading()
  detaching()
  [destroyed]
                  attached()
                  loaded()

✓ Clean slate, no stale state
✓ Simple mental model
✗ Slower (full recreation)
✗ Loses component state
✗ Re-runs constructor, bound, etc.


TRANSITION PLAN: 'invoke-lifecycles'
════════════════════════════════════════

/users/1 (ComponentA, id=1)
    ↓
router.load('/users/2')
    ↓
┌──────────────────────────────┐
│ 1. Keep existing instance    │
│    - Same component object   │
│    - No destruction          │
└────────────┬─────────────────┘
             ↓
┌──────────────────────────────┐
│ 2. Re-invoke hooks           │
│    - canUnload() called      │
│    - canLoad() called        │
│    - unloading() called      │
│    - loading() called        │
│    - loaded() called         │
│    (NO attach/detach)        │
└────────────┬─────────────────┘
             ↓
/users/2 (ComponentA, id=2) ← Same instance!

Timeline:
ComponentA(id=1)
  canUnload()
  canLoad(id=2)
  unloading()
  loading(id=2)
  loaded(id=2)
ComponentA(id=2)

✓ Faster (reuses instance)
✓ Can preserve component state
✓ Smoother transitions/animations
✗ Must handle state updates correctly
✗ Potential for stale data bugs


COMPARISON
══════════════════════════════════════════════════════════

Aspect                  | replace          | invoke-lifecycles
────────────────────────────────────────────────────────────────
Instance                | New              | Reused
Speed                   | Slower           | Faster
State                   | Fresh            | Preserved*
Lifecycle hooks         | All              | Subset
DOM                     | Removed/readded  | Stays
Use for                 | Default behavior | Param-only changes

* Preserved state can be a pro or con depending on use case


CONFIGURATION
═══════════════════════════════════════════════════════════

Global configuration:
@route({
  transitionPlan: 'invoke-lifecycles',  ← All routes written as objects
  routes: [...]
})

Per-route configuration:
{
  path: 'users/:id',
  component: UserDetail,
  transitionPlan: 'invoke-lifecycles'   ← Just this route
}

Per-navigation override:
router.load('users/2', {
  transitionPlan: 'invoke-lifecycles'   ← Just this navigation
});


REAL-WORLD EXAMPLE: User Profile Tabs
═══════════════════════════════════════════════════════════

Component:
class UserProfile implements IRouteViewModel {
  userId: string;
  userData: User;
  selectedTab = 'overview';  ← Component state

  async loading(params: Params) {
    if (this.userId !== params.id) {
      // Different user - fetch new data
      this.userId = params.id;
      this.userData = await fetchUser(params.id);
    }
    // Update tab from URL
    this.selectedTab = params.tab || 'overview';
  }
}

Routes:
{
  path: 'users/:id/:tab?',
  component: UserProfile,
  transitionPlan: 'invoke-lifecycles'  ← Preserve state
}

Navigation:
/users/123/overview → /users/123/posts
└─ Same user, keep loaded data, just update tab

/users/123/posts → /users/456/posts
└─ Different user, fetch new data in loading()


WHEN TO USE EACH
═══════════════════════════════════════════════════════════

Use 'replace' when:
✓ You want clean state each time
✓ Component has complex initialization
✓ Different params mean completely different data
✓ You don't trust yourself to handle reuse correctly

Use 'invoke-lifecycles' when:
✓ Only parameters change (same logical entity)
✓ You want to preserve UI state (scroll, selections)
✓ Performance matters (frequent navigation)
✓ You have good loading() logic that handles updates


COMMON PITFALL
═══════════════════════════════════════════════════════════

// ✗ BAD: Doesn't update when params change
class ProductDetail implements IRouteViewModel {
  product: Product;

  constructor() {
    this.product = fetchProduct(params.id);  ← params not available!
  }
}

// ✓ Updates when the router invokes loading for the new parameters
class ProductDetail implements IRouteViewModel {
  product: Product;

  async loading(params: Params) {
    this.product = await fetchProduct(params.id);  ← Correct!
  }
}
```

**Rule of Thumb**:
- Default (`replace`): Safe, always works
- `invoke-lifecycles`: Optimize when parameters drive content, not fundamentally different pages

[Transition plans documentation →](./transition-plans.md)

---

## 8. Route Parameter Flow

How parameters flow from URL to component:

```
URL: /products/42/reviews?sort=date&page=2#reviews-section
     \_______/\__/\______/\__________________/\_____________/
         │     │     │            │                 │
      path   param  path      query            fragment


PARSING
═══════════════════════════════════════════════════════════

Router processes URL:
┌────────────────────────────────┐
│ Path segments: [products, 42,  │
│                 reviews]        │
│ Path params:   {id: '42'}      │
│ Query params:  {sort: 'date',  │
│                 page: '2'}     │
│ Fragment:      'reviews-section'│
└────────────────────────────────┘


ROUTE MATCHING
═══════════════════════════════════════════════════════════

Configuration:
{
  id: 'products',
  path: 'products/:id',
  component: ProductDetail,
  routes: [
    { path: 'reviews', component: Reviews }
  ]
}

Match result:
┌─────────────────────────────────────────┐
│ Route Tree:                             │
│   products (:id = '42')                 │
│     └─ reviews                          │
│                                         │
│ Params object:                          │
│   { id: '42' }                          │
│                                         │
│ Query object:                           │
│   { sort: 'date', page: '2' }          │
└─────────────────────────────────────────┘


ACCESS IN COMPONENT
═══════════════════════════════════════════════════════════

Method 1: Lifecycle hooks
──────────────────────────────────────────
class ProductDetail implements IRouteViewModel {
  productId: string;

  canLoad(params: Params, next: RouteNode) {
    // Path parameters
    this.productId = params.id;  // '42'

    // Query parameters
    const sort = next.queryParams.get('sort');  // 'date'
    const page = next.queryParams.get('page');  // '2'

    // Fragment
    const fragment = next.fragment;  // 'reviews-section'

    return true;
  }
}


Method 2: ICurrentRoute
──────────────────────────────────────────
import { ICurrentRoute } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

class ProductDetail {
  private readonly currentRoute = resolve(ICurrentRoute);

  // Call this after the navigation, for example when a button is clicked.
  // In attached(), the values are still those of the previous page.
  showRoute() {
    // Current path
    console.log(this.currentRoute.path);  // 'products/42/reviews'

    // Parameters of the first level
    const params = this.currentRoute.parameterInformation[0].params;
    console.log(params?.id);  // '42'

    // Query string
    const queryString = this.currentRoute.query.toString();  // 'sort=date&page=2'
  }
}


Method 3: getRouteParameters (aggregates hierarchy)
────────────────────────────────────────────────────
import { IRouteContext } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

class NestedComponent {
  private readonly context = resolve(IRouteContext);

  attached() {
    // Read this route and its ancestors. Use loading for changes on reuse.
    const allParams = this.context.getRouteParameters<{
      companyId: string;    // From /companies/:companyId
      projectId: string;    // From /projects/:projectId
      userId: string;       // From /users/:userId
    }>({
      includeQueryParams: true  // Also include ?foo=bar
    });

    console.log(allParams.companyId);  // Nearest definition wins
  }
}


PARAMETER TYPES
═══════════════════════════════════════════════════════════

URL parameter values are strings
─────────────────────────────────────────
URL: /products/42?count=10&active=true

const query = next.queryParams;

params.id            // '42' (string, not number!)
query.get('count')   // '10' (string, not number!)
query.get('active')  // 'true' (string, not boolean!)

Always convert:
const id = Number(params.id);
const count = Number(query.get('count'));
const active = query.get('active') === 'true';


PARAMETER BINDING WITH load
═══════════════════════════════════════════════════════════

route: takes a route id. The route id is a name for the route
that does not appear in the URL. A route that has no id is known
by its first route path.

Route:
{ id: 'products', path: 'products/:id', component: ProductDetail }

Template:
<a load="route: products; params.bind: {id: productId}">
  View Product
</a>

Component:
productId = 42;

Generated URL:
/products/42

With multiple params:
Route:
{ id: 'items', path: 'items/:id/:category?', component: ItemDetail }

Template:
<a load="route: items;
         params.bind: {
           id: itemId,
           category: itemCategory,
           extra: 'value'
         }">
  View Item
</a>

Generated: /items/42/electronics?extra=value
                 │        │           └─ query (not in path)
                 │        └─ matches :category
                 └─ matches :id


PROGRAMMATIC WITH OPTIONS
═══════════════════════════════════════════════════════════

router.load('products/42', {
  queryParams: {
    sort: 'price',
    page: '1'
  },
  fragment: 'reviews'
});

Generated URL:
/products/42?sort=price&page=1#reviews


Or with a route id in route:
router.load({
  route: 'products',
  params: { id: '42' },
  children: [
    { route: 'reviews' }
  ]
}, {
  queryParams: { sort: 'date' }
});

Generated URL:
/products/42/reviews?sort=date


PARAMETER CONSTRAINTS
═══════════════════════════════════════════════════════════

Validate during routing:
{
  path: 'products/:id{{^\\d+$}}',  // Only digits
  component: ProductDetail
}

URL: /products/42      ✓ Matches
URL: /products/abc     ✗ Doesn't match: shows the fallback, or fails if there is none

Custom validation in component:
canLoad(params: Params) {
  const id = Number(params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return 'not-found';  // Redirect to 404
  }

  return true;
}
```

**Key Points**:
- Values read from these URL segments and query.get() are strings when present
- Path params come from URL segments
- Query params come from `?key=value`
- Access via lifecycle hooks or ICurrentRoute
- Always validate and convert types

[Path parameters →](./configuring-routes.md#path-and-parameters) | [Query parameters →](./navigating.md#using-navigation-options)

---

## Summary

These diagrams cover the core architectural concepts of Aurelia 2's router:

1. **Route Matching** - How URLs become components
2. **Navigation** - Three ways to navigate and their differences
3. **Lifecycle** - Complete hook execution sequence
4. **Hooks** - Component vs Router hooks
5. **Viewports** - Nested and sibling viewport patterns
6. **History** - Push vs Replace vs None strategies
7. **Transitions** - Replace vs invoke-lifecycles behavior
8. **Parameters** - How data flows from URL to component

For more details, see the complete [Router Documentation](./README.md).
