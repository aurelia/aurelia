---
description: Learn how to handle navigation errors, implement error recovery patterns, and create robust routing experiences.
---

# Router Error Handling

Navigation errors are inevitable in complex applications. The Aurelia router provides error handling mechanisms to help you create resilient routing experiences. This section covers error types, recovery patterns, and best practices for handling routing failures.

## Types of Router Errors

### Navigation Errors
Errors that occur while a navigation runs, such as a guard that throws or a component that cannot be loaded:

```typescript
import { IRouterEvents, NavigationErrorEvent } from '@aurelia/router';
import { type IDisposable, resolve } from '@aurelia/kernel';

export class ErrorHandler {
  private routerEvents = resolve(IRouterEvents);
  private subscription?: IDisposable;

  attached() {
    this.subscription = this.routerEvents.subscribe('au:router:navigation-error', (event: NavigationErrorEvent) => {
      console.error('Navigation failed:', event.error);
      console.log('Failed instructions:', event.instructions);
      console.log('Navigation ID:', event.id);
      
      this.handleNavigationError(event.error);
    });
  }

  detaching() {
    this.subscription?.dispose();
  }

  private handleNavigationError(error: unknown) {
    if (error instanceof Error) {
      // Handle specific error types
      switch (error.name) {
        case 'NetworkError':
          this.showRetryDialog();
          break;
        default:
          this.showGenericError(error.message);
      }
    }
  }
}
```

`event.error` is the error that the guard or the loading of the component threw, as it was thrown, and `load()` rejects with the same error. A path that matches no route, and an error in what a link or a call names, do not reach this event: the next section has them.

### Errors in the target of a link
The following diagnostics describe the 2.0.0 router. On RC.2, `load({ route: 'order', params: { orderId } })` can throw AUR3400 before navigation. Use a path such as `load('/orders/42')` for the route `orders/:orderId`. A failed link click on RC.2 can also produce an unhandled rejection. See [the router migration guide](../developer-guides/migrating-to-aurelia-2/router-from-release-candidates.md).

| Error | Cause |
| --- | --- |
| [AUR3401](../developer-guides/error-messages/router/aur3401.md) | A path matches no route, and no `fallback` applies. A bare name is a child route of the component that owns the link or the call. In a page, which has no child routes and no `<au-viewport>`, a bare name such as `orders` therefore names no route, and no `fallback` is asked for it, also where a component above the page configures one; a route next to the page is `../orders`. When the router knows a path that resolves, such as `../orders`, a development build names it in the message. |
| [AUR3405](../developer-guides/error-messages/router/aur3405.md) | `route` names a route id or a component that is not found where a route id is looked up (below). |
| [AUR3406](../developer-guides/error-messages/router/aur3406.md) | More than one route of the component in which the route id is found has that route id. |
| [AUR3166](../developer-guides/error-messages/router/aur3166.md) | A required parameter of the route that `route` names, or of a `{ path, params }` object, has no value, or its value does not fit: a constraint of the route path rejects it, or it is `.` or `..`, which cannot appear in a URL. |

A route id is looked up among the routes of the component that owns the link or the call, then among the routes of each component above it, nearest first. `IRouter` is the router of the application, so a route id that you give to it without the `context` option is looked up among the routes of the root component only.

What the router does with an error depends on when it finds it:

- An error in what a call names (AUR3405, AUR3406, AUR3166, and [AUR3400](../developer-guides/error-messages/router/aur3400.md) and [AUR3408](../developer-guides/error-messages/router/aur3408.md) for an instruction or a path that cannot be read) is found when the call is read: `load()` rejects, and no router event is published.
- A path that matches no route (AUR3401): `load()` rejects, and the router publishes `au:router:navigation-start` and `au:router:navigation-cancel`, then the navigation that restores the page. It does not publish `au:router:navigation-error`. A guard that returns a route id that names no route (AUR3405) ends the same way. So does a route id in `children` of a route whose component is loaded with `import()`: its routes are known only once it is loaded.
- An error while the navigation runs, such as a guard that throws or a component that cannot be loaded: `load()` rejects with that error, and the router publishes `au:router:navigation-error`; then, while `restorePreviousRouteTreeOnError` is on, `au:router:navigation-cancel` and the navigation that restores the page.

[Router events](./router-events.md) has the order of the events.

So handle an error in what a call names where you make the call. The message of a router error starts with its code, in a development and in a production build, so read the code from the message:

```typescript
try {
  await this.router.load({ route: 'order', params: { orderId } });
} catch (error) {
  const code = error instanceof Error ? /^AUR\d{4}/.exec(error.message)?.[0] : undefined;
  if (code === 'AUR3401' || code === 'AUR3405') {
    this.showNotFound();
  } else {
    this.showError(error);
  }
}
```

This holds for a call in an event handler of a template, such as `click.trigger="open()"`, too: await the call in `open()` and catch the error there. The router does not log an error in what a call names (AUR3405, AUR3166), and the template does not handle a promise that `open()` returns, so without a `catch` the error is only an unhandled rejection of the promise.

A link with a path gets its `href` unless the path cannot be read (AUR3408), and a path that matches no route fails when the link is clicked (AUR3401). A link with `route` whose route is not found, or whose path cannot be written, renders no `href` and logs the error. While a required parameter has no value yet (`null`, `undefined` or an empty string, or `params` bound to a value that is still `undefined`), the link logs nothing, and it gets its `href` once the value is there. For a route that needs a parameter, a link with no `params` at all logs AUR3166. If `params` lacks a required key and has one that no parameter takes, a development build logs a warning.

A `route` in a link or an object is never read as a path, and no `fallback` answers for it.

### Component Loading Errors
Errors that occur when loading route components:

```typescript
// Handle dynamic import failures
async function loadComponentSafely(importFn: () => Promise<any>) {
  try {
    return await importFn();
  } catch (error) {
    console.error('Component loading failed:', error);
    // Return fallback component
    return { default: FallbackComponent };
  }
}

// In route configuration
@route({
  routes: [
    {
      path: 'lazy-route',
      component: () => loadComponentSafely(() => import('./lazy-component'))
    }
  ]
})
export class MyApp {}
```

### Hook Validation Errors
Errors thrown by lifecycle hooks:

```typescript
export class ProtectedComponent implements IRouteViewModel {
  async canLoad(params: Params): Promise<boolean> {
    try {
      await this.validateAccess(params);
      return true;
    } catch (error) {
      console.error('Access validation failed:', error);
      // Redirect to login or show error
      this.router.load('/login');
      return false;
    }
  }

  private async validateAccess(params: Params): Promise<void> {
    const hasPermission = await this.authService.checkPermission(params.id);
    if (!hasPermission) {
      throw new Error('Insufficient permissions');
    }
  }
}
```

## Error Recovery Configuration

### Automatic Route Tree Restoration

Configure the router to automatically restore the previous route tree on errors:

```typescript
// main.ts
RouterConfiguration.customize({
  restorePreviousRouteTreeOnError: true, // Default behavior
})
```

With this setting enabled (default), the router tries to restore the previous working route state after a navigation failure. `load()` can reject before the previous page is back. If the previous page fails to load as well, the viewport can stay empty until the next navigation:

```typescript
import { resolve } from '@aurelia/kernel';
import { IRouter } from '@aurelia/router';

export class NavigationService {
  private router = resolve(IRouter);

  async navigateWithFallback(route: string) {
    try {
      const success = await this.router.load(route);
      if (!success) {
        console.log('Navigation did not complete');
      }
    } catch (error) {
      console.error('Navigation failed:', error);
      // An invalid instruction can reject before there is anything to restore.
    }
  }
}
```

### Strict Error Handling

For applications requiring stricter error handling, disable automatic restoration. Don't combine the following recovery handlers with the default restoration: a second navigation can compete with recovery, particularly on RC.2.

```typescript
RouterConfiguration.customize({
  restorePreviousRouteTreeOnError: false
})
```

Register the customized configuration instead of `RouterConfiguration`. In the root component, create the handler once with `handler = resolve(StrictErrorHandler)`. Supply your own `handleError` and an `/error` route. If recovery fails, report it without navigating again:

```typescript
import { IRouter, IRouterEvents, NavigationErrorEvent } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class StrictErrorHandler {
  private recovering = false;
  private readonly router = resolve(IRouter);
  private readonly routerEvents = resolve(IRouterEvents);

  public constructor() {
    this.routerEvents.subscribe('au:router:navigation-error', (event: NavigationErrorEvent) => {
      // Manual error handling required
      this.handleError(event.error);
      
      if (this.recovering) return;
      this.recovering = true;

      // Manually restore or navigate to error page
      void this.router.load('/error', {
        queryParams: { from: event.instructions.toPath() },
      }).catch(error => console.error('Recovery failed:', error))
        .finally(() => { this.recovering = false; });
    });
  }
}
```

## Error Handling Patterns

### Global Error Boundary

This is an alternative to the handler above. It also assumes `restorePreviousRouteTreeOnError: false`. Call `resolve(GlobalRouterErrorHandler).initialize()` once in the root component's constructor. Supply your own error checks, cancellation handler and retry dialog. Don't report a failure twice if a log sink already forwards it.

```typescript
import { ILogger, resolve, singleton } from '@aurelia/kernel';
import { IRouter, IRouterEvents, NavigationErrorEvent, pathUrlParser } from '@aurelia/router';

@singleton
export class GlobalRouterErrorHandler {
  private router = resolve(IRouter);
  private routerEvents = resolve(IRouterEvents);
  private logger = resolve(ILogger);

  initialize() {
    this.routerEvents.subscribe('au:router:navigation-error', (event) => {
      this.handleNavigationError(event);
    });

    this.routerEvents.subscribe('au:router:navigation-cancel', (event) => {
      this.handleNavigationCancel(event);
    });
  }

  private recovering = false;

  private async recover(target: string, queryParams?: Record<string, string>) {
    if (this.recovering) return;
    this.recovering = true;
    try {
      await this.router.load(target, { queryParams });
    } catch (error) {
      this.logger.error('Recovery failed:', error);
    } finally {
      this.recovering = false;
    }
  }

  private handleNavigationError(event: NavigationErrorEvent) {
    if (this.recovering) return;
    this.logger.error('Navigation error:', event.error);

    // Categorize and handle different error types
    if (this.isNetworkError(event.error)) {
      this.handleNetworkError(event);
    } else if (this.isAuthError(event.error)) {
      this.handleAuthError(event);
    } else {
      this.handleGenericError(event);
    }
  }

  private handleNetworkError(event: NavigationErrorEvent) {
    // Show retry dialog
    const url = event.instructions.toUrl(event.instructions.isAbsolute, pathUrlParser, true);
    this.showRetryDialog(() => {
      void this.recover(url);
    });
  }

  private handleAuthError(event: NavigationErrorEvent) {
    // Redirect to login with return URL
    void this.recover('/login', {
      returnUrl: event.instructions.toUrl(event.instructions.isAbsolute, pathUrlParser, true)
    });
  }

  private handleGenericError(event: NavigationErrorEvent) {
    // Navigate to generic error page
    // If you need to pass error details to the error page, store them in a service/store.
    void this.recover('/error', { from: event.instructions.toPath() });
  }
}
```

`event.instructions.toPath()` is the path of the navigation, without a leading `/` and without the query, from the routing context of the call: a path from the root for a call on `IRouter` without a `context`, and a path from the component for a call on the `IContextRouter` of a component (`reports` for a call in a layout at `/admin`). `event.instructions.toUrl(event.instructions.isAbsolute, pathUrlParser, true)` is the path from the root, with the query and the fragment. `handleNetworkError` repeats the navigation with it, and `handleAuthError` keeps it for later. If `useUrlFragmentHash` is on, import and pass `fragmentUrlParser` instead of `pathUrlParser`. The `from` that `handleGenericError` keeps is a path from the root when you call `IRouter` without a `context`.

### Component-Level Error Handling

Handle errors at the component level for fine-grained control:

```typescript
export class ProductListComponent implements IRouteViewModel {
  private readonly router = resolve(IRouter);
  private readonly currentRoute = resolve(ICurrentRoute);
  private products: Product[] = [];
  private error: string | null = null;
  private isLoading = false;

  async canLoad(params: Params): Promise<boolean> {
    try {
      this.isLoading = true;
      this.error = null;
      
      // Validate parameters
      if (!params.categoryId || !this.isValidCategory(params.categoryId)) {
        throw new Error('Invalid category');
      }

      // Pre-load critical data
      await this.loadCriticalData(params.categoryId);
      return true;
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Unknown error';
      
      // Decide whether to allow navigation
      if (this.isCriticalError(error)) {
        return false; // Prevent navigation
      }
      
      return true; // Allow navigation with error state
    } finally {
      this.isLoading = false;
    }
  }

  async loading(params: Params) {
    try {
      // Load non-critical data
      this.products = await this.productService.getProducts(params.categoryId);
    } catch (error) {
      // Handle non-critical errors gracefully
      this.error = 'Failed to load products. Please try again.';
      this.products = [];
    }
  }

  retry() {
    // Retry current navigation
    void this.router.load(this.currentRoute.url, { transitionPlan: 'invoke-lifecycles' })
      .catch(() => { this.error = 'Could not reopen the page.'; });
  }
}
```

### Fallback Routes and Components

Configure fallback handling for unknown routes:

```typescript
import { route, ITypedNavigationInstruction_string } from '@aurelia/router';

@route({
  routes: [
    { path: 'products', component: ProductList },
    { path: 'users', component: UserList },
    { path: 'login', component: Login },
    { path: 'not-found', component: NotFound },
  ],
  fallback: (instruction, routeNode, context) => {
    // The path that matched no route, such as 'admin/users'
    const path = (instruction.component as ITypedNavigationInstruction_string).value;
    
    if (path.startsWith('admin/')) {
      // Show the login page for the paths under admin/
      return 'login';
    }
    
    // Default fallback
    return 'not-found';
  }
})
export class AppRoot {}
```

The function gets the whole path that matched no route as one value: for `/admin/users`, `admin/users`. The URL stays `/admin/users`, and the login page is shown there.

## Error Recovery Strategies

### Retry with Exponential Backoff

Implement retry logic for transient errors:

```typescript
export class RetryNavigationService {
  async navigateWithRetry(
    route: string, 
    options?: INavigationOptions,
    maxRetries = 3
  ): Promise<boolean> {
    let attempt = 0;
    
    while (attempt < maxRetries) {
      try {
        return await this.router.load(route, options);
      } catch (error) {
        attempt++;
        
        if (attempt >= maxRetries) {
          throw error;
        }
        
        // Exponential backoff
        const delay = Math.pow(2, attempt) * 1000;
        await this.delay(delay);
        
        console.log(`Retry attempt ${attempt} for route: ${route}`);
      }
    }
    
    return false;
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
```

### Graceful Degradation

Use a fallback only if the primary navigation rejects. A guard may have refused to leave, or another navigation may be taking over. In those cases `load()` can resolve to `false`: don't start another navigation.

```typescript
import { IEventAggregator, resolve } from 'aurelia';
import { IRouter } from '@aurelia/router';

export class ResilientNavigationService {
  private readonly router = resolve(IRouter);
  private readonly eventAggregator = resolve(IEventAggregator);

  async navigateOrDegrade(primaryRoute: string, fallbackRoute: string) {
    try {
      await this.router.load(primaryRoute);
      return;
    } catch (error) {
      console.warn('Primary navigation failed:', error);
    }

    // Try fallback route
    try {
      await this.router.load(fallbackRoute);
    } catch (error) {
      console.error('Fallback navigation also failed:', error);
      // Show inline error message instead of navigating
      this.showInlineError();
    }
  }

  private showInlineError() {
    // Show error UI without changing route
    this.eventAggregator.publish('show-error-toast', {
      message: 'Navigation failed. Please try again.',
      type: 'warning'
    });
  }
}
```

## Error Monitoring and Logging

### Comprehensive Error Tracking

This monitor covers **only** `au:router:navigation-error`. A call rejected before navigation and a path that matches no route can both bypass this event. Handle the call where you make it. For failed clicks and production reporting, [configure a log sink and avoid reporting the same failure twice](../developer-guides/migrating-to-aurelia-2/from-release-candidates.md#errors-in-the-console-and-in-your-error-tracker).

Call `resolve(RouterErrorMonitor).initialize()` once in the root component’s constructor. Supply your own `alertHighErrorRate` method and `errorReportingService`. The counter below counts failures, not failures per minute.

```typescript
import { resolve, singleton } from 'aurelia';
import { IRouterEvents, type NavigationErrorEvent } from '@aurelia/router';

@singleton
export class RouterErrorMonitor {
  private errorCounts = new Map<string, number>();
  private routerEvents = resolve(IRouterEvents);

  initialize() {
    this.routerEvents.subscribe('au:router:navigation-error', (event) => {
      this.trackError(event);
      this.reportError(event);
    });
  }

  private trackError(event: NavigationErrorEvent) {
    const route = event.instructions.toPath();
    const count = this.errorCounts.get(route) || 0;
    this.errorCounts.set(route, count + 1);

    // Alert after five failures on this path
    if (count > 5) {
      console.warn(`High error rate for route: ${route}`);
      this.alertHighErrorRate(route, count);
    }
  }

  private reportError(event: NavigationErrorEvent) {
    // Send to error reporting service
    this.errorReportingService.captureException(event.error, {
      tags: {
        component: 'router',
        route: event.instructions.toPath(),
        navigationId: event.id.toString()
      },
      extra: {
        instructions: event.instructions.toString(),
        userAgent: navigator.userAgent,
        timestamp: new Date().toISOString()
      }
    });
  }
}
```

## Best Practices

### 1. Always Handle Navigation Errors
```typescript
// ✅ Good - Handle potential errors
try {
  await this.router.load('/dashboard');
} catch (error) {
  this.handleNavigationError(error);
}

// ❌ Avoid - Ignoring potential errors
this.router.load('/dashboard'); // Could throw unhandled errors
```

### 2. Provide User Feedback
```typescript
// ✅ Good - Inform users about errors
export class NavigationService {
  async navigate(route: string) {
    try {
      this.showLoading();
      await this.router.load(route);
    } catch (error) {
      this.showError('Navigation failed. Please try again.');
    } finally {
      this.hideLoading();
    }
  }
}
```

### 3. Use Appropriate Error Recovery
```typescript
// ✅ Good - Context-appropriate recovery
if (error.name === 'AuthenticationError') {
  this.router.load('/login');
} else if (error.name === 'NetworkError') {
  this.showRetryOption();
} else {
  this.router.load('/error');
}

// ❌ Avoid - Generic error handling for all cases
this.router.load('/error'); // Not always appropriate
```
