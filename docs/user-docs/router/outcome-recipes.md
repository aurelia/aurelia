---
description: Advanced routing patterns for authentication, data preloading, guards, and complex navigation scenarios using @aurelia/router.
---

# Router Outcome Recipes

These recipes solve complex routing challenges like authentication flows, data preloading, and navigation state management using `@aurelia/router`. Use them when you need more than basic routing.

Use matching versions of `aurelia` and the packages these examples import, including `@aurelia/router` and, for the data examples, `@aurelia/fetch-client`. Supply your application’s pages, viewports and API endpoints.

## 1. Global authentication guard for all routes

**Goal:** Implement centralized authentication checks that run automatically for all routes using the `@lifecycleHooks()` decorator.

### Steps

1. Create an authentication service to track user state:
   ```typescript
   import { observable } from '@aurelia/runtime';

   export interface User {
     id: string;
     name: string;
     email: string;
     roles: string[];
   }

   export class AuthService {
     @observable isAuthenticated = false;
     currentUser: User | null = null;
     // Resolves when the stored token has been checked
     readonly ready: Promise<void>;

     constructor() {
       const token = localStorage.getItem('auth_token');
       this.ready = token ? this.validateToken(token) : Promise.resolve();
     }

     async login(email: string, password: string): Promise<boolean> {
       try {
         const response = await fetch('/api/auth/login', {
           method: 'POST',
           headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify({ email, password })
         });

         if (!response.ok) {
           return false;
         }

         const { token, user } = await response.json();
         localStorage.setItem('auth_token', token);
         this.currentUser = user;
         this.isAuthenticated = true;

         return true;
       } catch {
         return false;
       }
     }

     logout() {
       localStorage.removeItem('auth_token');
       this.currentUser = null;
       this.isAuthenticated = false;
     }

     hasRole(role: string): boolean {
       return this.currentUser?.roles.includes(role) ?? false;
     }

     private async validateToken(token: string) {
       try {
         const response = await fetch('/api/auth/validate', {
           headers: { 'Authorization': `Bearer ${token}` }
         });

         if (response.ok) {
           const user = await response.json();
           this.currentUser = user;
           this.isAuthenticated = true;
         } else {
           localStorage.removeItem('auth_token');
         }
       } catch {
         localStorage.removeItem('auth_token');
       }
     }
   }
   ```

2. Create a global lifecycle hook with `@lifecycleHooks()` decorator:
   ```typescript
   import { lifecycleHooks } from '@aurelia/runtime-html';
   import type { IRouteViewModel, Params, RouteNode, NavigationInstruction } from '@aurelia/router';
   import { resolve } from '@aurelia/kernel';
   import { AuthService } from './auth-service';

   @lifecycleHooks()
   export class GlobalAuthGuard {
     private auth = resolve(AuthService);

     async canLoad(
       viewModel: IRouteViewModel,
       params: Params,
       next: RouteNode,
       current: RouteNode | null
     ): Promise<boolean | NavigationInstruction> {
       // The route of a public page has data: { public: true }, and so has the route of a layout around it
       if (next.data?.public) {
         return true;
       }

       // Wait until the stored token has been checked. Otherwise, a reload leads to the login page
       await this.auth.ready;

       // Check authentication for protected routes
       if (!this.auth.isAuthenticated) {
         // Store the path of this route from the root, with the query
         const query = next.queryParams.toString();
         sessionStorage.setItem('returnUrl', next.computeAbsolutePath() + (query ? `?${query}` : ''));

         // Redirect to login
         return 'login';
       }

       // Check role-based access if route has role requirements
       const requiredRole = next.data?.requiredRole as string | undefined;
       if (requiredRole && !this.auth.hasRole(requiredRole)) {
         return 'unauthorized';
       }

       return true;
     }
   }
   ```

3. Register the global guard in your app startup:
   ```typescript
   import Aurelia from 'aurelia';
   import { RouterConfiguration } from '@aurelia/router';
   import { GlobalAuthGuard } from './global-auth-guard';
   import { AuthService } from './auth-service';
   import { MyApp } from './my-app';

   Aurelia
     .register(
       RouterConfiguration,
       AuthService,
       GlobalAuthGuard  // Registered globally - runs for ALL routes
     )
     .app(MyApp)
     .start();
   ```

4. Configure your routes with role metadata:
   ```typescript
   import { route } from '@aurelia/router';

   @route({
     routes: [
       {
         path: '',
         component: () => import('./pages/home'),
         title: 'Home',
         data: { public: true }
       },
       {
         path: 'login',
         component: () => import('./pages/login'),
         title: 'Login',
         data: { public: true }
       },
       {
         path: 'dashboard',
         component: () => import('./pages/dashboard'),
         title: 'Dashboard'
         // No role needed - just requires authentication
       },
       {
         path: 'admin',
         component: () => import('./pages/admin'),
         title: 'Admin Panel',
         data: { requiredRole: 'admin' }
       },
       {
         path: 'unauthorized',
         component: () => import('./pages/unauthorized'),
         title: 'Unauthorized'
       }
     ]
   })
   export class MyApp {}
   ```

5. Implement post-login redirect:
   ```typescript
   import { IContextRouter } from '@aurelia/router';
   import { resolve } from '@aurelia/kernel';
   import { AuthService } from '../auth-service';

   export class Login {
     private router = resolve(IContextRouter);
     private auth = resolve(AuthService);

     email = '';
     password = '';
     error = '';

     async submit() {
       const success = await this.auth.login(this.email, this.password);

       if (success) {
         // Redirect to intended destination or home
         const returnUrl = sessionStorage.getItem('returnUrl') || 'dashboard';
         sessionStorage.removeItem('returnUrl');
         // The stored path has no leading slash: add one.
         await this.router.load(`/${returnUrl}`);
       } else {
         this.error = 'Invalid credentials';
       }
     }
   }
   ```

   The guard stores `next.computeAbsolutePath()`, the path of the route from the root without a leading `/`, such as `items/42` for the route path `items/:id?`. `next.path` would be the route path itself, `items/:id?`. A path that starts with `/` starts at the root of your application, wherever you write it. So the return URL opens the same route wherever `Login` is routed.

   The guard runs first for the outermost route that is not shown yet. If that route is a layout, the guard stores the path of the layout: a user who asked for `/users/7/settings` while the layout at `users/:id` was not shown returns to `/users/7`. If the layout is shown already, the guard runs for the page, and the user returns to the page.

### Checklist

- Global guard runs automatically for ALL routes
- No need to extend base class or add guard to each component
- Public routes are whitelisted and bypass auth
- Protected routes redirect to login when unauthenticated
- Role-based access works via route metadata
- Single source of truth for authentication logic
- After login, check the page and query. If the guard ran on a new layout first, the example stored the layout’s path, not its child’s.

### When to use this approach

**Use global lifecycle hooks when:**
- Most routes require authentication (only a few public routes)
- You want centralized auth logic in one place
- You need consistent behavior across the entire app
- You want to avoid repeating guard code in components

**Use component-level hooks when:**
- Only specific routes need protection
- Each route has unique authorization logic
- You want fine-grained control per component
- You need access to component-specific data

## 2. Data preloading with loading states

**Goal:** Load required data before showing a route, display loading state during fetch, and handle errors gracefully using the `loading` lifecycle hook.

### Steps

1. Create a component with data preloading in `loading` hook:
   ```typescript
   import type { IRouteViewModel, Params, RouteNode } from '@aurelia/router';
   import { IHttpClient } from '@aurelia/fetch-client';
   import { resolve } from '@aurelia/kernel';
   import { observable } from '@aurelia/runtime';

   interface Product {
     id: string;
     name: string;
     price: number;
     description: string;
   }

   interface Review {
     id: string;
     rating: number;
     comment: string;
   }

   export class ProductDetail implements IRouteViewModel {
     private http = resolve(IHttpClient);

     @observable loadingState: 'loading' | 'loaded' | 'error' = 'loading';
     loadError: string | null = null;

     product: Product | null = null;
     reviews: Review[] = [];
     relatedProducts: Product[] = [];
     private params: Params = {};

     async loading(params: Params, next: RouteNode, current: RouteNode | null) {
       this.params = params;
       this.loadingState = 'loading';
       this.loadError = null;

       try {
         // Load all data in parallel
         const [productRes, reviewsRes, relatedRes] = await Promise.all([
           this.http.fetch(`/api/products/${params.id}`),
           this.http.fetch(`/api/products/${params.id}/reviews`),
           this.http.fetch(`/api/products/${params.id}/related`)
         ]);

         if (!productRes.ok || !reviewsRes.ok || !relatedRes.ok) {
           throw new Error('Failed to load product data');
         }

         this.product = await productRes.json();
         this.reviews = await reviewsRes.json();
         this.relatedProducts = await relatedRes.json();

         this.loadingState = 'loaded';
       } catch (error) {
         this.loadError = error instanceof Error ? error.message : 'Failed to load product details';
         // Don't throw the error again, or the router won't show this page
         this.loadingState = 'error';
       }
     }

     async retryLoad() {
       await this.loading(this.params, null as any, null);
     }
   }
   ```

2. Show loading state in the template. The router shows the page after `loading` has finished, so the overlay below appears only during a retry. For an indicator while the page is being opened, use a [global loading indicator](./router-events.md#global-loading-indicator).
   ```html
   <div class="product-detail">
     <!-- The product links below assume numeric ids. -->
     <div if.bind="loadingState === 'loading'" class="loading-overlay">
       <div class="spinner"></div>
       <p>Loading product details...</p>
     </div>

     <div if.bind="loadingState === 'error'" class="error">
       <p>${loadError}</p>
       <button click.trigger="retryLoad()">Retry</button>
     </div>

     <div if.bind="loadingState === 'loaded'">
       <h1>${product.name}</h1>
       <p class="price">$${product.price}</p>
       <p>${product.description}</p>

       <section class="reviews">
         <h2>Reviews (${reviews.length})</h2>
         <div repeat.for="review of reviews" class="review">
           <span class="rating">${review.rating} stars</span>
           <p>${review.comment}</p>
         </div>
       </section>

       <section class="related">
         <h2>You May Also Like</h2>
         <div class="product-grid">
           <div repeat.for="item of relatedProducts" class="product-card">
             <a load="/products/${item.id}">
               ${item.name}
             </a>
           </div>
         </div>
       </section>
     </div>
   </div>
   ```

   The link to a related product names the route by its route id, in `route`. A route id is looked up among the routes of the component that owns the link or the call, then among the routes of each component above it, nearest first. The link is in the template of `ProductDetail`, which has no routes of its own, so the router finds `product-detail` among the routes of `MyApp`, the component above it:

   ```typescript
   import { route } from '@aurelia/router';
   import { ProductDetail } from './product-detail';

   @route({
     routes: [
       { id: 'product-detail', path: 'products/:id', component: ProductDetail }
     ]
   })
   export class MyApp {}
   ```

3. Create a reusable preloading base class for consistency:
   ```typescript
   import type { IRouteViewModel, Params, RouteNode } from '@aurelia/router';
   import { observable } from '@aurelia/runtime';

   export type LoadState = 'idle' | 'loading' | 'loaded' | 'error';

   export abstract class PreloadingViewModel implements IRouteViewModel {
     @observable loadState: LoadState = 'idle';
     loadError: string | null = null;

     // Override this to define what data to preload
     protected abstract fetchData(params: Params, next: RouteNode): Promise<void>;

     async loading(params: Params, next: RouteNode, current: RouteNode | null) {
       this.loadState = 'loading';
       this.loadError = null;

       try {
         await this.fetchData(params, next);
         this.loadState = 'loaded';
       } catch (error) {
         this.loadError = error instanceof Error ? error.message : 'Failed to load data';
         this.loadState = 'error'; // Don't throw the error again, or the router won't show the page
       }
     }

     protected async retry(params: Params, next: RouteNode) {
       await this.loading(params, next, null);
     }
   }
   ```

   ```typescript
   // Use the base class
   import { PreloadingViewModel } from './preloading-viewmodel';
   import { resolve } from '@aurelia/kernel';
   import { IHttpClient } from '@aurelia/fetch-client';
   import type { Params, RouteNode } from '@aurelia/router';

   export class Dashboard extends PreloadingViewModel {
     private http = resolve(IHttpClient);

     dashboardData: any = null;

     protected async fetchData(params: Params, next: RouteNode) {
       const response = await this.http.fetch('/api/dashboard');
       if (!response.ok) {
         throw new Error('Failed to load dashboard data');
       }
       this.dashboardData = await response.json();
     }
   }
   ```

### Checklist

- Data loads before route is fully activated
- Loading indicator shows during a retry, and a global one while the page is being opened
- Failed data loads show the page with the error
- Users can retry failed loads
- Multiple data sources can be loaded in parallel
- Throwing errors in `loading` prevents navigation, so the page can't show them

## 3. Preventing navigation with unsaved changes

**Goal:** Warn users before navigating away from forms with unsaved changes using the `canUnload` lifecycle hook.

### Steps

1. Create a form component with change tracking. Return the load promise so the user can't type into an empty form while the request is in flight. This example edits three strings and assumes the server saves the submitted values without changing them.
   ```typescript
   import type { IRouteViewModel, RouteNode } from '@aurelia/router';
   import { observable, resolve } from 'aurelia';
   import { IHttpClient } from '@aurelia/fetch-client';

   export class EditProfile implements IRouteViewModel {
     private http = resolve(IHttpClient);

     @observable hasUnsavedChanges = false;
     saving = false;
     private originalData: any = null;

     user = {
       name: '',
       email: '',
       bio: ''
     };

     loading() {
       return this.loadUserData();
     }

     private async loadUserData() {
       const response = await this.http.fetch('/api/user/profile');
       if (!response.ok) throw new Error('Could not load the profile');
       this.user = await response.json();
       this.originalData = { ...this.user };
     }

     // Track changes
     userChanged() {
       this.hasUnsavedChanges = JSON.stringify(this.user) !== JSON.stringify(this.originalData);
     }

     canUnload(next: RouteNode, current: RouteNode): boolean | Promise<boolean> {
       if (this.hasUnsavedChanges) {
         return confirm('You have unsaved changes. Are you sure you want to leave?');
       }
       return true;
     }

     async save() {
       if (this.saving) return false;
       this.saving = true;
       try {
         const submitted = { ...this.user };
         const response = await this.http.fetch('/api/user/profile', {
           method: 'PUT',
           headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify(submitted)
         });

         if (!response.ok) {
           return false;
         }

         // Edits made while the save was in flight are still unsaved.
         this.originalData = submitted;
         this.userChanged();

         return true;
       } catch {
         return false;
       } finally {
         this.saving = false;
       }
     }
   }
   ```

2. Bind form inputs to track changes:
   ```html
   <form class="edit-profile">
     <div class="unsaved-indicator" if.bind="hasUnsavedChanges">
       You have unsaved changes
     </div>

     <div class="form-group">
       <label for="name">Name</label>
       <input
         id="name"
         value.bind="user.name"
         input.trigger="userChanged()"
       >
     </div>

     <div class="form-group">
       <label for="email">Email</label>
       <input
         id="email"
         type="email"
         value.bind="user.email"
         input.trigger="userChanged()"
       >
     </div>

     <div class="form-group">
       <label for="bio">Bio</label>
       <textarea
         id="bio"
         value.bind="user.bio"
         input.trigger="userChanged()"
       ></textarea>
     </div>

     <button type="button" disabled.bind="saving" click.trigger="save()">Save Changes</button>
   </form>
   ```

3. **Optional:** To share the check, use this decorator **instead of** the `canUnload` method above. Keeping both would ask twice when the user agrees to leave. Save it as `unsaved-changes-guard.ts`:
   ```typescript
   import type { IRouteViewModel, RouteNode } from '@aurelia/router';

   export interface UnsavedChangesOptions {
     message?: string;
     checkChanges: () => boolean;
   }

   export function withUnsavedChangesGuard(
     options: UnsavedChangesOptions
   ) {
     return function <T extends { new(...args: any[]): IRouteViewModel }>(target: T) {
       const originalCanUnload = target.prototype.canUnload;

       target.prototype.canUnload = function(next: RouteNode, current: RouteNode) {
         const hasChanges = options.checkChanges.call(this);

         if (hasChanges) {
           const message = options.message || 'You have unsaved changes. Are you sure you want to leave?';
           const userConfirmed = confirm(message);

           if (!userConfirmed) {
             return false;
           }
         }

         // Call original canUnload if it exists
         if (originalCanUnload) {
           return originalCanUnload.call(this, next, current);
         }

         return true;
       };

       return target;
     };
   }
   ```

   ```typescript
   // Keep the rest of EditProfile, including loading() and the original imports.
   import { withUnsavedChangesGuard } from './unsaved-changes-guard';

   @withUnsavedChangesGuard({
     checkChanges: function(this: EditProfile) {
       return this.hasUnsavedChanges;
     },
     message: 'Discard unsaved changes?'
   })
   export class EditProfile implements IRouteViewModel {
     hasUnsavedChanges = false;
     // ... rest of implementation
   }
   ```

### Checklist

- Users are warned before navigating away with unsaved changes
- Confirmation dialog is shown on navigation attempt
- A successful save clears the warning only if there are no newer edits. Try editing while a save is pending and check that a failed save leaves the warning in place.
- Cancelling a link keeps the form. If the user cancels **Back**, the form can stay while the address shows the previous page.
- Separately, refuse a link and then press Back to that same destination. [Check both the address and the record on screen](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md#what-the-console-does-not-report): the address can change without another prompt.

## 4. Query parameter state management

**Goal:** Sync component state with URL query parameters using router state management for shareable, bookmarkable views.

### Steps

1. Create a component that reads and writes query parameters. This example updates the query from the product list itself. On RC.2, issuing the call from a layout or the root instead can leave that page. To update the URL, it loads a [query-only string](./route-expression-syntax.md#query-only-and-fragment-only-strings). A string that starts with `?` names no route. It keeps the page that is open and replaces its query:

   ```html
   <!-- product-list.html, while /products?page=1 is open -->
   <a load="?page=2">Next</a>      <!-- /products?page=2 -->
   <a load="?">All</a>             <!-- /products -->
   ```

   In the newer router, with the default transition plan, the whole page stays as it is, with everything that its viewports show: no component is created again and no `canLoad`, `loading`, `canUnload` or `unloading` hook runs. The components that are shown can read the new query from `ICurrentRoute`. It does not matter which component makes the call, or whether it uses `IRouter` or `IContextRouter`: a query belongs to the URL, not to a level.

   So `loading` runs once, when the list opens, and `updateFilters` loads the products itself:

   ```typescript
   import { type IRouteViewModel, type Params, type RouteNode, IContextRouter } from '@aurelia/router';
   import { resolve } from '@aurelia/kernel';
   import { IHttpClient } from '@aurelia/fetch-client';
   import { observable } from '@aurelia/runtime';

   export class ProductList implements IRouteViewModel {
     private router = resolve(IContextRouter);
     private http = resolve(IHttpClient);

     products: any[] = [];

     @observable filters = {
       search: '',
       category: 'all',
       minPrice: 0,
       maxPrice: 1000,
       sortBy: 'name',
       page: 1
     };

     loading(params: Params, next: RouteNode) {
       // Initialize from query parameters
       const query = next.queryParams;
       this.filters.search = query.get('q') || '';
       this.filters.category = query.get('category') || 'all';
       this.filters.minPrice = Number(query.get('minPrice')) || 0;
       this.filters.maxPrice = Number(query.get('maxPrice') ?? 1000);
       this.filters.sortBy = query.get('sortBy') || 'name';
       this.filters.page = Number(query.get('page')) || 1;
     }

     async attached() {
       await this.loadProducts();
     }

     async updateFilters(updates: Partial<typeof this.filters>) {
       // Update local state
       Object.assign(this.filters, updates);

       // Reset to page 1 when filters change
       if (!('page' in updates)) {
         this.filters.page = 1;
       }

       // Sync to URL
       await this.syncToUrl();

       // Reload data
       await this.loadProducts();
     }

     private async syncToUrl() {
       const params: any = {};

       // Only include non-default values in URL
       if (this.filters.search) params.q = this.filters.search;
       if (this.filters.category !== 'all') params.category = this.filters.category;
       if (this.filters.minPrice > 0) params.minPrice = this.filters.minPrice;
       if (this.filters.maxPrice < 1000) params.maxPrice = this.filters.maxPrice;
       if (this.filters.sortBy !== 'name') params.sortBy = this.filters.sortBy;
       if (this.filters.page > 1) params.page = this.filters.page;

       // Build query string
       const queryString = new URLSearchParams(params).toString();

       // Keep the page and replace its query; a bare `?` removes the query.
       // Replace the current history entry instead of pushing one per filter change.
       await this.router.load(`?${queryString}`, { historyStrategy: 'replace' });
     }

     private async loadProducts() {
       const queryString = new URLSearchParams(this.filters as any).toString();
       const response = await this.http.fetch(`/api/products?${queryString}`);
       this.products = await response.json();
     }

     getShareableUrl(): string {
       return window.location.href;
     }

     async copyUrlToClipboard() {
       await navigator.clipboard.writeText(this.getShareableUrl());
       // Show success notification
     }
   }
   ```

   Each such navigation adds an entry to the browser history, like any other, so the Back button returns to the query before it. `syncToUrl` passes `historyStrategy: 'replace'` to replace the current entry instead.

   Whether a link with `load` is [active](./navigating.md#active-status) depends on the routes that it names. The query and the fragment of a path do not count: `load="reports?year=2024"` is active at `/reports`, with any query. A link whose target is only a query is the exception, because the query is all that it names: `load="?page=2"` is active while the query of the page is exactly `page=2`, and not at `?page=2&sort=name`. The query that `params` adds to a link with `route` does not count either: `load="route: products; params.bind: { page: 3 }"` leads to `/products?page=3` and is active at `/products` with any query.

2. Create a template with filter controls:
   ```html
   <div class="product-list">
     <div class="filters">
       <input
         type="text"
         value.bind="filters.search"
         input.trigger="updateFilters({ search: filters.search }) & debounce:500"
         placeholder="Search products..."
       >

       <select
         value.bind="filters.category"
         change.trigger="updateFilters({ category: filters.category })"
       >
         <option value="all">All Categories</option>
         <option value="electronics">Electronics</option>
         <option value="clothing">Clothing</option>
         <option value="books">Books</option>
       </select>

       <select
         value.bind="filters.sortBy"
         change.trigger="updateFilters({ sortBy: filters.sortBy })"
       >
         <option value="name">Name</option>
         <option value="price-asc">Price: Low to High</option>
         <option value="price-desc">Price: High to Low</option>
       </select>

       <button click.trigger="copyUrlToClipboard()">
         Share Filters
       </button>
     </div>

     <div class="product-grid">
       <div repeat.for="product of products" class="product-card">
         <h3>${product.name}</h3>
         <span class="price">$${product.price}</span>
       </div>
     </div>

     <div class="pagination">
       <button
         click.trigger="updateFilters({ page: filters.page - 1 })"
         disabled.bind="filters.page === 1"
       >
         Previous
       </button>

       <span>Page ${filters.page}</span>

       <button
         click.trigger="updateFilters({ page: filters.page + 1 })"
       >
         Next
       </button>
     </div>
   </div>
   ```

### Checklist

- Component state syncs to URL query parameters
- Filter changes replace the current history entry, so Back leaves the list instead of stepping through each change
- Users can bookmark filtered views
- Query parameters can be shared via URL
- Default values are omitted from URL
- URL updates without full page reload

## Router pattern cheat sheet

| Pattern | Key Hook | Use When |
| --- | --- | --- |
| Global authentication | `@lifecycleHooks()` + `canLoad` | Protecting most/all routes from unauthenticated access |
| Data preloading | `loading` hook with Promise.all | Data must be ready before showing component |
| Unsaved changes | `canUnload` hook with confirmation | Preventing data loss from navigation |
| Relative nested navigation | `router = resolve(IContextRouter)` in a field, then `this.router.load(target)` | Programmatic sibling/parent navigation from a child component; a sibling is `../name` |
| Restore per-entry UI state | `IRouterEvents` + `window.history.replaceState` | Check Back in [history mode](./router-state-management.md). In hash mode, Back and Forward can lose the data |
| Multi-panel dashboards | Named `<au-viewport>` + `router.load([...])` with one path for each viewport, or `router.load({ path, viewport })` | Keep sidebar, main, and overlay panes in sync. A pane that a plain path cannot express is not written to the URL by default, so it is lost on reload and on Back; see [Sibling viewports and the URL](./viewports.md#sibling-viewports-and-the-url) |
| Conditional fallback routing | `fallback()` returning route ids | Redirect unknown/disabled paths to supported components |
| Route-driven menus | `resolve(IRouteContext).routeConfigContext.navigationModel` | Auto-build nav bars from configured routes |
| Query parameters | `loading` hook + router.load | Shareable/bookmarkable filtered views |

## Best practices

1. **Use `historyStrategy: 'replace'` for filter updates**: Prevents excessive browser history entries
2. **Preload in parallel**: Load multiple data sources with `Promise.all` in `loading` hook
3. **Throw errors to prevent navigation**: In `loading` hook, throw to stop navigation on data load failure. If the page itself shows the error, don't throw, as in recipe 2
4. **Return a path from `canLoad`**: Redirect by returning a string path instead of calling `router.load()`; the router resolves it from the root of your application
5. **Store return URLs**: Use sessionStorage for post-login redirects
6. **Debounce query parameter updates**: Prevent excessive URL changes from text input
7. **Use route metadata**: Store auth requirements in `data` property of routes
8. **Handle async properly**: All lifecycle hooks can return Promises

## See also

- [Router hooks reference](./router-hooks.md) - Complete lifecycle hook documentation
- [Router events](./router-events.md) - Subscribe to navigation events
- [Routing lifecycle](./routing-lifecycle.md) - Understanding the routing lifecycle
- [Error handling patterns](../advanced-scenarios/error-handling-patterns.md) - Navigation error handling
- [Testing guide](./testing-guide.md) - Testing router hooks
