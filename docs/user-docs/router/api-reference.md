---
description: API reference for @aurelia/router exports, interfaces, classes, and types.
---

# API Reference

Use this page to look up types, interfaces, classes and functions from `@aurelia/router`.

**On 2.0.0-rc.2**, pass a string path such as `'/products/123'` to `router.load()`. The `{ route: ... }` and `{ path: ... }` instruction objects below were added later. RC.2 doesn't export `LegacyUrlSyntax` or the type `NavigationInstructionType`.

## Core Router

### IRouter / Router

The router of the application.

In a component, inject [`IContextRouter`](#icontextrouter), so that a path in your code means what the same path means in the component's template. `IRouter` is the router of the application. Use it in the root component and in code that belongs to no component, such as a service, and give it paths that start with `/`.

A relative path that you give to `IRouter` without the `context` option starts at the root component (see [NavigationInstruction](#navigationinstruction)). A `../` at its start has no effect there, and a development build warns about it ([AUR3415](../developer-guides/error-messages/router/aur3415.md)). A route id that you give to it without the `context` option is looked up among the routes of the root component only.

```typescript
interface IRouter {
  /** Current route tree representing active routes */
  readonly routeTree: RouteTree;

  /** Current transition (navigation in progress or last completed) */
  readonly currentTr: Transition;

  /** Whether a navigation is currently in progress */
  readonly isNavigating: boolean;

  /** Router configuration options */
  readonly options: Readonly<RouterOptions>;

  /**
   * Navigate to a route.
   * A relative path starts at the root component unless `options.context` is set.
   * @returns Promise resolving to true if navigation succeeded, false if cancelled
   */
  load(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[],
    options?: INavigationOptions
  ): boolean | Promise<boolean>;

  /**
   * Check if a given instruction is currently active.
   */
  isActive(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[],
    context: RouteContextLike
  ): boolean;

  /**
   * Generate a URL path from navigation instructions without navigating.
   */
  generatePath(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[],
    context?: RouteContextLike
  ): string | Promise<string>;

  /**
   * Create the instructions of a navigation without navigating. Pass `null` for `parentRoutePath`:
   * the router uses the value only when `useEagerLoading` is on, and computes it itself when given `null`.
   */
  createViewportInstructions(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[],
    options: INavigationOptions | null,
    parentRoutePath: string | null
  ): ViewportInstructionTree;

  /**
   * Manually update the document title based on current route tree.
   */
  updateTitle(tr?: Transition): string;

  /**
   * Start the router. Called automatically by RouterConfiguration.
   * @param performInitialNavigation Whether to navigate to current URL
   */
  start(performInitialNavigation: boolean): void | Promise<boolean>;

  /**
   * Stop the router and cease listening for location changes.
   */
  stop(): void;
}
```

`generatePath` writes the path without navigating. A path from the root has no leading `/` in history mode (`'products'`, `'settings/billing'`), and starts with `/#/` in hash mode. For an array of instructions, only the first one that has text is written, and a development build warns about the rest ([AUR3411](../developer-guides/error-messages/router/aur3411.md)).

**Usage:**

```typescript
import { IRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class NavigationService {
  private readonly router = resolve(IRouter);

  async goToProducts() {
    await this.router.load('/products');
  }
}
```

---

### IContextRouter

The router of a component. A path that you give it starts at the component that injected it, as a path in that component's template does.

The root component and every component that a route loads are one level each. A relative path is read from the level of the component that owns it:

- A name, such as `items` or `./items`, is looked up among the child routes of that component.
- Each `../` at the start goes up one level before the lookup begins. A level counts once, however many segments its route has in the URL: `orders/:orderId` is one level, and so is a layout whose route path is empty. At the root, a further `../` changes nothing.

A custom element that no route loads, such as a menu that a layout uses in its template, owns nothing. Its links, and an `IContextRouter` that it injects, belong to the routed component that it sits in, or to the root component when there is none.

See [Path syntax](./route-expression-syntax.md). Unlike on `IRouter`, `isActive` and `generatePath` take no `context` argument.

```typescript
interface IContextRouter {
  /**
   * Navigate to a route.
   * A relative path starts at the component that injected this router.
   * @returns Promise resolving to true if navigation succeeded, false if cancelled
   */
  load(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[],
    options?: INavigationOptions
  ): boolean | Promise<boolean>;

  /**
   * Check if a given instruction is currently active, asked from the component that injected this router.
   */
  isActive(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[]
  ): boolean;

  /**
   * Generate a URL path from navigation instructions without navigating.
   */
  generatePath(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[]
  ): string | Promise<string>;

  /**
   * Create the instructions of a navigation without navigating. Pass `null` for `parentRoutePath`:
   * the router uses the value only when `useEagerLoading` is on, and computes it itself when given `null`.
   */
  createViewportInstructions(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[],
    options: INavigationOptions | null,
    parentRoutePath: string | null
  ): ViewportInstructionTree;
}
```

**Usage:**

```typescript
import { IContextRouter } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

// Settings is routed at /settings and has the child routes 'profile' and 'billing'.
export class Settings {
  private readonly router = resolve(IContextRouter);

  async showBilling() {
    await this.router.load('billing');   // a child route of Settings: /settings/billing
  }

  async goToProducts() {
    await this.router.load('/products'); // from the root: /products
  }
}
```

The root component injects `IRouter`. `resolve(IContextRouter)` in the constructor of the root component fails when the application starts (AUR0012), because the root component is created before its routing context. Where the root component needs `IContextRouter`, resolve it with `lazy` and call it later:

```typescript
import { lazy, resolve } from '@aurelia/kernel';
import { IContextRouter } from '@aurelia/router';

export class MyApp {
  private readonly getRouter = resolve(lazy(IContextRouter));

  async goToProducts() {
    await this.getRouter().load('products');
  }
}
```

---

### Transition

Represents an in-progress or completed navigation transition. Access via `router.currentTr`.

```typescript
class Transition {
  /** Unique identifier for this transition */
  readonly id: number;

  /** Instructions before this navigation */
  readonly prevInstructions: ViewportInstructionTree;

  /** Original instructions for this navigation */
  readonly instructions: ViewportInstructionTree;

  /** Final instructions after redirects/guards */
  finalInstructions: ViewportInstructionTree;

  /** Whether instructions changed from previous navigation */
  readonly instructionsChanged: boolean;

  /** What triggered this navigation */
  readonly trigger: 'api' | 'popstate' | 'hashchange';

  /** Navigation options for this transition */
  readonly options: NavigationOptions;

  /** Browser history state if available */
  readonly managedState: ManagedState | null;

  /** Route tree before this navigation */
  readonly previousRouteTree: RouteTree;

  /** Route tree for this navigation */
  routeTree: RouteTree;

  /** Promise that resolves when navigation completes */
  readonly promise: Promise<boolean> | null;

  /** Settle `promise` */
  readonly resolve: ((success: boolean) => void) | null;
  readonly reject: ((err: unknown) => void) | null;

  /** Whether this transition failed due to unknown route */
  readonly erredWithUnknownRoute: boolean;

  /** Error that occurred during navigation, if any */
  error: unknown;

  /** Result of guard checks: true, false, or redirect instructions */
  guardsResult: boolean | ViewportInstructionTree;
}
```

---

### isManagedState / toManagedState

Utility functions for working with router-managed browser history state.

```typescript
/**
 * Check if a history state object was created by the router.
 */
function isManagedState(state: {} | null): state is ManagedState;

/**
 * Convert a state object to router-managed state by adding navigation ID.
 */
function toManagedState(state: {} | null, navId: number): ManagedState;

type ManagedState = {
  [k: string]: unknown;
  [AuNavId]: number;
};

/** Constant key used to identify router-managed state */
const AuNavId = 'au-nav-id';
```

---

## Configuration

### RouterConfiguration

Static object for registering and customizing the router.

```typescript
const RouterConfiguration: {
  /**
   * Register router with default settings.
   */
  register(container: IContainer): IContainer;

  /**
   * Register router with custom options.
   */
  customize(options?: IRouterConfigurationOptions): IRegistry;
};

interface IRouterConfigurationOptions extends IRouterOptions {
  /** Custom routing base path (overrides document.baseURI) */
  basePath?: string | null;
}
```

**Usage:**

```typescript
import Aurelia from 'aurelia';
import { RouterConfiguration } from '@aurelia/router';
import { MyApp } from './my-app';

Aurelia
  .register(
    RouterConfiguration.customize({
      useUrlFragmentHash: false,
      activeClass: 'active',
    })
  )
  .app(MyApp)
  .start();
```

---

### LegacyUrlSyntax

Registration for the legacy URL syntax, in which a URL can name the routes of sibling viewports (`a+b`), a viewport (`@name`), and parameters in parentheses (`(key=value)`). It is a supported part of the router, for applications whose users have such URLs saved. It is not part of the default registrations; register it next to `RouterConfiguration`.

When it is registered, a URL that the browser brings, at startup or when the user goes back or forward, is read in the legacy URL syntax first, and the router then replaces it with the URL that it writes for the page. That URL has the routes of sibling viewports, joined with `+`. A string that you pass to `load()`, `load` or `href` is a path, with or without this registration.

**Usage:**

```typescript
import Aurelia from 'aurelia';
import { RouterConfiguration, LegacyUrlSyntax } from '@aurelia/router';
import { MyApp } from './my-app';

Aurelia
  .register(RouterConfiguration, LegacyUrlSyntax)
  .app(MyApp)
  .start();
```

See [Legacy URL syntax](./router-configuration.md#legacy-url-syntax).

---

### RouterOptions / IRouterOptions

Configuration options for the router.

```typescript
interface IRouterOptions {
  /** Use hash-based routing (#/path) instead of pushState. Default: false */
  useUrlFragmentHash?: boolean;

  /**
   * Whether the router handles the `href` attribute. Default: true
   * With false, every `href` stays as written, and the router does not handle clicks on it.
   * Links with `load` are not affected.
   */
  useHref?: boolean;

  /** History interaction strategy. Default: 'push' */
  historyStrategy?: HistoryStrategy | ((instructions: ViewportInstructionTree) => HistoryStrategy);

  /** Custom document title builder function. Return null to skip document title updates */
  buildTitle?: ((transition: Transition) => string | null) | null;

  /** Generate navigation model for menus. Default: true */
  useNavigationModel?: boolean;

  /** CSS class for active routes (used by load attribute). Default: null */
  activeClass?: string | null;

  /** Restore previous route tree on navigation error. Default: true */
  restorePreviousRouteTreeOnError?: boolean;

  /**
   * Treat query params as route params. Default: false
   * @deprecated Will be removed in next major version
   */
  treatQueryAsParameters?: boolean;

  /** Load all route configurations when the application starts, instead of when they are needed. Default: false */
  useEagerLoading?: boolean;
}

type HistoryStrategy = 'none' | 'replace' | 'push';
```

---

### NavigationOptions / INavigationOptions

Options for individual navigation calls.

```typescript
interface INavigationOptions {
  /** Override router's history strategy for this navigation */
  historyStrategy?: HistoryStrategy | ((instructions: ViewportInstructionTree) => HistoryStrategy);

  /** Document title override for this navigation when no custom buildTitle is configured */
  title?: string | ((node: RouteNode) => string | null) | null;

  /** Separator between hierarchical titles. Default: ' | ' */
  titleSeparator?: string;

  /** Navigation context for relative navigation */
  context?: RouteContextLike | null;

  /** Query string parameters */
  queryParams?: Params | null;

  /** URL hash fragment */
  fragment?: string;

  /** History state object. On RC.2, this option does not write the data to the history entry. */
  state?: Params | null;

  /** Override route's transition plan */
  transitionPlan?: TransitionPlan | null;

  /** Mark as back navigation, for the hooks to read. The router itself does not use the value */
  isBack?: boolean;
}
```

In hash mode, leave out `fragment`: it is written after the path (`/#/users/42#top`), and when that URL is opened again the router reads `top` as a path and the navigation fails ([Hash mode](./route-expression-syntax.md#hash-mode)).

---

## Route Configuration

### @route Decorator

Decorator for configuring routes on a component class.

```typescript
function route(config: IRouteConfig): RouteDecorator;
function route(path: string | string[]): RouteDecorator;

// Not exported by @aurelia/router
type RouteDecorator = <T extends Constructable>(Type: T, context: ClassDecoratorContext<T>) => T;
```

**Usage:**

```typescript
import { route } from '@aurelia/router';

@route({
  routes: [
    { path: '', component: Home },
    { path: 'about', component: About },
  ]
})
export class MyApp {}

// Or simple path-only usage:
@route('products/:id')
export class ProductDetail {}
```

---

### RouteConfig / IRouteConfig

Route configuration interface and class.

```typescript
interface IRouteConfig {
  /** Route id, for `route` (`{ route: id }`, `load="route: id"`). Defaults to the first route path */
  id?: string | null;

  /** URL path pattern(s) to match */
  path?: string | string[] | null;

  /** Title part when route is active */
  title?: string | ((node: RouteNode) => string | null) | null;

  /** Redirect to another route when matched */
  redirectTo?: string | null;

  /** Case-sensitive path matching. Default: false */
  caseSensitive?: boolean;

  /** Component reentry behavior */
  transitionPlan?: TransitionPlan | TransitionPlanOrFunc | null;

  /** Target viewport name */
  viewport?: string | null;

  /** Custom route metadata */
  data?: Record<string, unknown>;

  /** Child routes */
  routes?: readonly Routeable[];

  /** Fallback for unknown child routes */
  fallback?: Routeable | FallbackFunction | null;

  /** Include in navigation model. Default: true */
  nav?: boolean;
}

interface IChildRouteConfig extends IRouteConfig {
  /** Component to load (required for child routes) */
  component: Routeable;
}

// Not exported by @aurelia/router: IRedirectRouteConfig, TransitionPlan, TransitionPlanOrFunc
interface IRedirectRouteConfig extends Pick<IRouteConfig, 'caseSensitive' | 'redirectTo' | 'path'> {}

type TransitionPlan = 'none' | 'replace' | 'invoke-lifecycles';
type TransitionPlanOrFunc = TransitionPlan | ((current: RouteNode, next: RouteNode) => TransitionPlan);
```

`RouteConfig` is the class of a route configuration as the router holds it, with the fields of `IRouteConfig` and `component` read-only (`id` a string, `path` a `string[]`). `Route` reads and sets the route configuration of a class:

```typescript
const Route: {
  /** Whether the class has a route configuration (`@route`, or static properties once `getConfig` has read them) */
  isConfigured(Type: RouteType): boolean;

  /** Set the route configuration of the class, replacing what it has */
  configure<T extends RouteType>(configOrPath: IRouteConfig | IChildRouteConfig | string | string[], Type: T): T;

  /** The `RouteConfig` of the class, created if it has none */
  getConfig(Type: RouteType): RouteConfig;
};
```

---

### Routeable

Union type for anything that can be loaded as a route.

```typescript
type Routeable = string | IChildRouteConfig | IRedirectRouteConfig | RouteableComponent;
```

---

### RouteableComponent

Union type for component references in routes.

```typescript
type RouteableComponent =
  | RouteType                              // Class reference
  | (() => RouteType)                      // Factory function
  | Promise<IModule>                       // Dynamic import
  | CustomElementDefinition                // Element definition
  | IRouteViewModel;                       // Component instance
```

---

### FallbackFunction

Function signature for dynamic fallback resolution.

```typescript
type FallbackFunction = (
  viewportInstruction: IViewportInstruction,
  routeNode: RouteNode,
  context: IRouteContext
) => Routeable | null;
```

The function gets the instruction for the path that matched no route. Its `component` holds the whole rest of that path as one value, with no `children`: for `nowhere/at/all`, `(vi.component as ITypedNavigationInstruction_string).value` is `'nowhere/at/all'`. `route` and `path` are not set.

---

## Navigation Instructions

### NavigationInstruction

Union type for all navigation instruction formats.

```typescript
type NavigationInstruction =
  | string                    // A path
  | IViewportInstruction      // An object: a route by its route id or its component, or a path
  | RouteableComponent        // A component, which names its route
  | NavigationStrategy;       // Only in the component of a route configuration
```

A string is a path, except in the `children` of an instruction object, where it is a route id. A path is matched against route paths, never against route ids, and `+`, `@`, `(` and `)` are ordinary characters in it.

A path that starts with `/` starts at the root of your application, wherever you write it.

Every other path is relative. A relative path starts at the component that owns it, never at the current URL. Which component that is depends only on where the path is written:

| Where the path is written | The component that owns it |
|---------------------------|----------------------------|
| An `href` or `load` attribute | The routed component whose template has the link |
| A call on `IContextRouter` | The component that injected it |
| A call that passes the `context` [navigation option](./navigating.md#using-navigation-options) | The component that you pass |
| A call on `IRouter` without `context` | The root component, so `router.load('reports')` is the same as `router.load('/reports')` |

A string that starts with `?` names no route. It keeps the page that is open and replaces its query.

In history mode, a string that starts with `#` does the same for the fragment: `href="#totals"` keeps the page and its query, and sets the fragment. A string with both, `?page=4#totals`, sets both.

In hash mode the router keeps its path behind the `#` of the URL, so a `#` in a string starts a path there and not a fragment: `#totals` is the path `totals`, and so is what follows the `#` in `?page=4#totals`. A string that starts with `?` and has no `#` works as in history mode.

See [Path syntax](./route-expression-syntax.md).

To load several viewports in one navigation, pass an array of instructions. The URL carries the first of them only, unless [`LegacyUrlSyntax`](#legacyurlsyntax) is registered.

---

### IViewportInstruction / ViewportInstruction

What to navigate to, as an object. It has one of two shapes:

| Shape | What it names |
|-------|---------------|
| `{ route, params?, viewport?, children? }` | A route, by its route id or by its component. `component` is another name for `route`. |
| `{ path, params?, viewport? }` | A path, with values for the parameters that it names and a viewport to go to. |

The type does not enforce the two shapes: `route`, `component` and `path` are all optional in it. An object with none of them, or with more than one, is an error where it is used ([AUR3400](../developer-guides/error-messages/router/aur3400.md)).

```typescript
interface IViewportInstruction {
  /**
   * The route, by its route id or by its component: a class, a definition, an instance,
   * a function that returns the class, or the promise of an import() of its module.
   *
   * A run of `./` and `../` before a route id (`'../users'`) is still read: it says
   * at which routing context the lookup starts. It is deprecated; write the route id alone.
   */
  readonly route?: string | RouteableComponent;

  /** Another name for `route` */
  readonly component?: string | RouteableComponent;

  /** A path. With `params`, its `:name`, `:name?` and `*name` segments are filled from them */
  readonly path?: string;

  /** Target viewport name */
  readonly viewport?: string | null;

  /** Values for the parameters of the route or of the path; what they do not take goes into the query */
  readonly params?: Params | null;

  /** Child navigation instructions. A string is a route id here, not a path */
  readonly children?: readonly NavigationInstruction[];

  /** Filled by the router */
  readonly recognizedRoute: $RecognizedRoute | null;
}
```

`component` is optional, so code that reads it from an instruction, such as a [fallback function](#fallbackfunction), has to allow for `undefined`. The type requires `recognizedRoute`, so a variable of the type `IViewportInstruction` cannot hold an object that you write: pass the object to `load()` as it is, or give the variable the type `NavigationInstruction`.

**A route.** A route id is looked up among the routes of the component that owns the link or the call, then among the routes of each component above it, nearest first. Where two levels have a route with the same route id, the nearer one is found. The lookup goes up and never down or sideways. A route elsewhere in the application is reached by a path, or through a route that the lookup does find, with `children`. Children are looked up among the child routes of that route. A route that has no `id` is known by its first route path.

What stands in `route` is never read as a path, and no `fallback` answers for it. The router writes the URL from the route path of that route, so the link and the call keep working when you change the route path. The values end up in the URL as text, and in TypeScript `params` is typed with string values. A value in `params` that no parameter of the route path takes goes into the query.

**A path.** `path` is read like a path that is given as a string. With `params`, each `:name`, `:name?` and `*name` segment is replaced by the value of that name, and what the path does not take goes into the query. Without `params`, the path is taken as it is written: `{ path: '/products/:id' }` opens `/products/:id`.

These are errors:

| Case | Error |
|------|-------|
| No route has the route id or the component, at the component that owns the call or above it. | [AUR3405](../developer-guides/error-messages/router/aur3405.md) |
| `route` holds a path that is no route id, such as `products/:id`. | [AUR3405](../developer-guides/error-messages/router/aur3405.md) |
| Two routes of the component where the route id is found have that route id. | [AUR3406](../developer-guides/error-messages/router/aur3406.md) |
| A value that the route path needs is missing from `params`. | [AUR3166](../developer-guides/error-messages/router/aur3166.md) |
| The object has none of `route`, `component` and `path`, or more than one. | [AUR3400](../developer-guides/error-messages/router/aur3400.md) |

These errors are found before a navigation starts: `load()` returns a rejected promise, and no router event is published. A child whose routes are known only once its parent is loaded, and an object that a guard returns, are looked up during the navigation: `load()` rejects with the same error, `au:router:navigation-start` and `au:router:navigation-cancel` are published (for an error other than AUR3405, `au:router:navigation-error` comes between them), and the previous page is restored ([Router events](./router-events.md)). A `load` link does not throw these errors; see [LoadCustomAttribute](#loadcustomattribute). An object with `query`, `queryParams`, `fragment`, `hash` or `parameters` is used without that key, and a development build warns about it ([AUR3417](../developer-guides/error-messages/router/aur3417.md)).

**Usage:**

```typescript
// Routes of the root component, which has <au-viewport name="main">:
//   { id: 'product-detail', path: 'products/:id', component: ProductDetail }
//   { id: 'users', path: 'users/:id', component: User }
// Route of User:
//   { path: 'settings', component: UserSettings }

// A route, by its route id or by its component
router.load({ route: 'product-detail', params: { id: '123' } });                   // /products/123
router.load({ route: ProductDetail, params: { id: '123' }, viewport: 'main' });    // /products/123

// A route with children: the settings of user 42
router.load({ route: 'users', params: { id: '42' }, children: [{ route: 'settings' }] });   // /users/42/settings

// A path with values for its parameters, and a viewport
router.load({ path: '/products/:id', params: { id: '123' }, viewport: 'main' });  // /products/123
```

---

### NavigationStrategy

Class for programmatic component selection. A navigation strategy goes in the `component` of a route configuration, and chooses the component each time that the route is navigated to. Passed to `load()`, it is rejected ([AUR3400](../developer-guides/error-messages/router/aur3400.md)).

```typescript
class NavigationStrategy {
  constructor(
    getComponent: (
      viewportInstruction: IViewportInstruction,
      ctx: IRouteContext,
      node: RouteNode,
      route: RecognizedRoute<unknown>
    ) => string | RouteType | Promise<IModule> | CustomElementDefinition
  );
}
```

**Usage:**

```typescript
import { NavigationStrategy, route } from '@aurelia/router';

@route({
  routes: [
    {
      path: 'dashboard',
      component: new NavigationStrategy(() =>
        authService.isAdmin ? AdminDashboard : UserDashboard
      ),
    },
  ],
})
export class MyApp {}
```

---

### Params

Type for route parameters.

```typescript
type Params = Record<string, string | undefined>;
```

---

## Route Context

### IRouteContext / RouteContext

Context for a routed component, providing access to route information and navigation.

```typescript
interface IRouteContext {
  /** Parent route context (null for root) */
  readonly parent: IRouteContext | null;

  /** Root route context */
  readonly root: IRouteContext;

  /** Whether this is the root context */
  readonly isRoot: boolean;

  /** Current route node */
  readonly node: RouteNode;

  /** Viewport agent managing this context */
  readonly vpa: ViewportAgent;

  /** DI container for this route */
  readonly container: IContainer;

  /** Route configuration context (the type is not exported by @aurelia/router) */
  readonly routeConfigContext: IRouteConfigContext;

  /**
   * Get aggregated route parameters from this context and ancestors.
   * RouteParametersResult is not exported by @aurelia/router: it is Readonly<TParams>,
   * and for 'append' and 'by-route' a record of RouteParameterValue arrays or of records.
   */
  getRouteParameters<TParams extends Record<string, unknown> = Params>(): RouteParametersResult<'child-first', TParams>;
  getRouteParameters<
    TParams extends Record<string, unknown> = Params,
    TStrategy extends RouteParameterMergeStrategy = RouteParameterMergeStrategy
  >(options: RouteParametersOptions<TStrategy>): RouteParametersResult<TStrategy, TParams>;

  /**
   * Generate a path from the root of the application, written as `generatePath` writes it
   * (no leading `/` in history mode).
   */
  generateRootedPath(
    instructions: NavigationInstruction | readonly NavigationInstruction[]
  ): string | Promise<string>;

  /**
   * Generate a path relative to this routing context, or to the one in which the
   * instructions are resolved: the one that a `../` or `/` selects, or the one where a route id is found.
   */
  generateRelativePath(
    instructions: NavigationInstruction | readonly NavigationInstruction[]
  ): string | Promise<string>;
}
```

**Usage:**

```typescript
import { IRouteContext } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class MyComponent {
  private readonly context = resolve(IRouteContext);

  get allParams() {
    return this.context.getRouteParameters({
      mergeStrategy: 'parent-first',
      includeQueryParams: true
    });
  }
}
```

---

### RouteParametersOptions

Options for `getRouteParameters()`.

```typescript
type RouteParameterMergeStrategy = 'child-first' | 'parent-first' | 'append' | 'by-route';

type RouteParametersOptions<TStrategy extends RouteParameterMergeStrategy = 'child-first'> = {
  /** Include query string parameters */
  includeQueryParams?: boolean;
} & (TStrategy extends 'child-first'
  ? { mergeStrategy?: 'child-first' }
  : { mergeStrategy: TStrategy });
```

| Strategy | Description |
|----------|-------------|
| `'child-first'` | Child parameters override parent (default) |
| `'parent-first'` | Parent parameters override child |
| `'append'` | Collect all values as arrays |
| `'by-route'` | For each parameter, its values by route id: `{ id: { company: '1', user: '2' } }` |

---

### RouteContextLike

Union type for values that can resolve to a route context: the type of the `context` argument of `IRouter` and of the `context` navigation option. `@aurelia/router` does not export it under this name.

```typescript
type RouteContextLike =
  | IRouteContext
  | ICustomElementViewModel
  | ICustomElementController
  | HTMLElement;
```

---

## Route Tree

### RouteTree

Immutable tree representing the current route state.

```typescript
class RouteTree {
  /** Root route node */
  readonly root: RouteNode;

  /** Navigation options used for this tree */
  readonly options: NavigationOptions;

  /** Current query parameters */
  readonly queryParams: URLSearchParams;

  /** Current URL fragment */
  readonly fragment: string | null;
}
```

---

### RouteNode

A node in the route tree representing a single route segment.

```typescript
class RouteNode {
  /** Route path of the route, with the names of its parameters: 'users/:id'. Ends in '/*$$residue' when the path goes on to a child route. After a redirect, it is the route path of the target */
  readonly path: string;

  /** Same value as `path` */
  readonly finalPath: string;

  /** Route context for this node */
  readonly context: IRouteContext;

  /** Original viewport instruction */
  readonly instruction: ViewportInstruction | null;

  /** Route parameters */
  readonly params: Readonly<Params>;

  /** Query parameters */
  readonly queryParams: Readonly<URLSearchParams>;

  /** URL fragment */
  readonly fragment: string | null;

  /** Custom route data */
  readonly data: Readonly<Record<string, unknown>>;

  /** This route node's title part */
  title: string | ((node: RouteNode) => string | null) | null;

  /** Compose this node and its children into a title string */
  getTitle(separator: string): string | null;

  /** Component definition */
  readonly component: CustomElementDefinition;

  /** Child route nodes */
  readonly children: RouteNode[];

  /** Root node reference */
  readonly root: RouteNode;
}
```

---

## Current Route

### ICurrentRoute / CurrentRoute

Singleton tracking the currently active route. Inject `ICurrentRoute`: `@aurelia/router` does not export the class `CurrentRoute`. Updated after each navigation completes, from the moment it is first resolved. Resolved first after the application has started, it holds an empty `path` and `url`, and a `query` with no entries, until the next navigation ends ([Current route](./current-route.md)).

```typescript
interface ICurrentRoute {
  /** Current path, without query and fragment, and without a leading `/`: 'users/42/settings' */
  readonly path: string;

  /** Current URL, with query and fragment: 'users/42/settings?x=1' in history mode, '/#/users/42/settings?x=1' in hash mode */
  readonly url: string;

  /** Current page title */
  readonly title: string;

  /** Current query parameters */
  readonly query: URLSearchParams;

  /** Hierarchical parameter information */
  readonly parameterInformation: ParameterInformation[];
}

interface ParameterInformation {
  /** Route configuration for this segment */
  readonly config: RouteConfig | null;

  /** Viewport name */
  readonly viewport: string | null;

  /** Route parameters for this segment */
  readonly params: Readonly<Params> | null;

  /** Child parameter information */
  readonly children: ParameterInformation[];
}
```

**Important timing note:** `ICurrentRoute` is updated **after** all lifecycle hooks complete. Use router events for immediate access during navigation.

---

## Navigation Model

### INavigationModel / INavigationRoute

View-friendly route information for building navigation menus.

```typescript
interface INavigationModel {
  /** Collection of navigation routes */
  readonly routes: readonly INavigationRoute[];

  /** Wait for async route configurations to resolve */
  resolve(): Promise<void> | void;
}

interface INavigationRoute {
  /** Route identifier */
  readonly id: string | null;

  /** Route path(s) */
  readonly path: string[];

  /** Route title */
  readonly title: string | ((node: RouteNode) => string | null) | null;

  /** Custom route data */
  readonly data: Record<string, unknown>;

  /** Whether this route is currently active */
  readonly isActive: boolean;
}
```

**Usage:**

```typescript
import { IRouteContext, INavigationModel } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class NavBar {
  private readonly navModel: INavigationModel =
    resolve(IRouteContext).routeConfigContext.navigationModel;

  async binding() {
    await this.navModel.resolve();
  }
}
```

---

## Router Events

### IRouterEvents / RouterEvents

Event publisher for router lifecycle events. Inject `IRouterEvents`: `@aurelia/router` does not export the class `RouterEvents`.

```typescript
interface IRouterEvents {
  /** Publish an event */
  publish(event: RouterEvent): void;

  /** Subscribe to an event */
  subscribe<T extends RouterEvent['name']>(
    event: T,
    callback: (message: NameToEvent[T]) => void
  ): IDisposable;
}

// Not exported by @aurelia/router: maps each event name to its class
type NameToEvent = { 'au:router:navigation-end': NavigationEndEvent; /* ... */ };

type RouterEvent =
  | LocationChangeEvent
  | NavigationStartEvent
  | NavigationEndEvent
  | NavigationCancelEvent
  | NavigationErrorEvent;
```

---

### Event Types

```typescript
class LocationChangeEvent {
  readonly name: 'au:router:location-change';
  readonly id: number;
  readonly url: string;
  readonly trigger: 'popstate' | 'hashchange';
  readonly state: {} | null;
}

class NavigationStartEvent {
  readonly name: 'au:router:navigation-start';
  readonly id: number;
  readonly instructions: ViewportInstructionTree;
  readonly trigger: 'api' | 'popstate' | 'hashchange';
  readonly managedState: ManagedState | null;
}

class NavigationEndEvent {
  readonly name: 'au:router:navigation-end';
  readonly id: number;
  readonly instructions: ViewportInstructionTree;
  readonly finalInstructions: ViewportInstructionTree;
}

class NavigationCancelEvent {
  readonly name: 'au:router:navigation-cancel';
  readonly id: number;
  readonly instructions: ViewportInstructionTree;
  readonly reason: unknown;
}

class NavigationErrorEvent {
  readonly name: 'au:router:navigation-error';
  readonly id: number;
  readonly instructions: ViewportInstructionTree;
  readonly error: unknown;
}
```

**Usage:**

```typescript
import { IRouterEvents, NavigationEndEvent } from '@aurelia/router';
import { resolve } from '@aurelia/kernel';

export class Analytics {
  constructor() {
    resolve(IRouterEvents).subscribe(
      'au:router:navigation-end',
      (event: NavigationEndEvent) => {
        trackPageView(event.finalInstructions.toPath());
      }
    );
  }
}
```

`event.finalInstructions.toPath()` is the path of the URL that the navigation wrote, without a leading `/` and without the query (`'users/42/settings'`). The order in which the events are published, also for a navigation that fails, is on [Router events](./router-events.md).

---

## Lifecycle Hooks

### IRouteViewModel

Interface for routed components with lifecycle hooks.

```typescript
interface IRouteViewModel extends ICustomElementViewModel {
  /**
   * Provide the child routes from code, as `routes`. In a component that a route loads, the hook is
   * called only when the class has no `routes` in `@route` or as a static property, and other fields
   * of the result, such as `title`, `data` and `fallback`, are not used.
   * Called once per class, after its first instance is created and before canLoad. The router keeps the result.
   */
  getRouteConfig?(
    parentConfig: IRouteConfig | null,
    routeNode: RouteNode | null
  ): IRouteConfig | Promise<IRouteConfig>;

  /**
   * Guard: Can this component be loaded?
   * Return false to cancel, string/instruction to redirect.
   * A returned string is a path from the application root.
   */
  canLoad?(
    params: Params,
    next: RouteNode,
    current: RouteNode | null,
    options: INavigationOptions
  ): boolean | NavigationInstruction | NavigationInstruction[] | Promise<...>;

  /**
   * Pre-activation hook. Fetch data, prepare state.
   */
  loading?(
    params: Params,
    next: RouteNode,
    current: RouteNode | null,
    options: INavigationOptions
  ): void | Promise<void>;

  /**
   * Post-activation hook. Track analytics, trigger effects.
   */
  loaded?(
    params: Params,
    next: RouteNode,
    current: RouteNode | null,
    options: INavigationOptions
  ): void | Promise<void>;

  /**
   * Guard: Can this component be unloaded?
   * Return false to prevent navigation away.
   */
  canUnload?(
    next: RouteNode | null,
    current: RouteNode,
    options: INavigationOptions
  ): boolean | Promise<boolean>;

  /**
   * Pre-deactivation hook. Cleanup, save state.
   */
  unloading?(
    next: RouteNode | null,
    current: RouteNode,
    options: INavigationOptions
  ): void | Promise<void>;
}
```

---

## Custom Elements & Attributes

### ViewportCustomElement

The `<au-viewport>` custom element that renders routed components.

```typescript
class ViewportCustomElement {
  /** Viewport name (default: 'default') */
  name: string;

  /** Comma-separated component names that can use this viewport */
  usedBy: string;

  /** Route to load when viewport is empty: a path or a route id */
  default: string;

  /** Fallback for unknown routes */
  fallback: Routeable | FallbackFunction;
}
```

**Usage:**

```html
<au-viewport></au-viewport>
<au-viewport name="sidebar" default="side-menu"></au-viewport>
<au-viewport name="modal" fallback="not-found"></au-viewport>
```

---

### LoadCustomAttribute

The `load` custom attribute for declarative navigation.

```typescript
class LoadCustomAttribute {
  /** Default property: a path; when bound, also an instruction object, a component, or an array */
  path: unknown;

  /**
   * A route, by its route id or by its component. Uses `params`.
   *
   * A run of `./` and `../` before a route id (`'../users'`) is still read: it says
   * at which routing context the lookup starts. It is deprecated; write the route id alone.
   */
  route: unknown;

  /** Values for the parameters of `route`, or of the parameters that `path` names; a frozen empty object while nothing is bound */
  params?: Params;

  /** Attribute to set on host element (default: 'href') */
  attribute: string;

  /** Whether the link is active; set by the attribute */
  active: boolean;

  /** Navigation context for relative navigation; when not bound, the routing context of the link */
  context?: IRouteContext;
}
```

The plain value of `load` is a path, and means what the same path means in `href`: it starts at the routed component whose template has the link, or at the root with `/`. When the default property is bound, it also takes an instruction object, a component, or an array (one instruction per viewport).

`route` names a route by its route id or by its component, and takes the values for its parameters from `params`. It is looked up as the `route` of an `IViewportInstruction` is. A path in `route`, an object or an array in `route`, and a link with both a path and `route` are errors ([AUR3405](../developer-guides/error-messages/router/aur3405.md), [AUR3412](../developer-guides/error-messages/router/aur3412.md)).

When what a link names is an error, such as a route id that no route has, or a route whose route path needs a value while the link has no `params` at all ([AUR3166](../developer-guides/error-messages/router/aur3166.md)), the link logs the error once, renders no `href`, and a click on it is left to the browser. While `params` lacks a value that the route path needs, or has `undefined`, `null` or `''` for it, the link renders no `href` and logs nothing, but a development build warns about a key in `params` that no parameter takes; when a binding gives it the value, the link gets its `href`. A value written into the bound `params` object in place does not reach the link: bind a new object. A function bound to `load` that throws, or a module that does not load, fails the navigation to the page that binds the link.

The rendered `href` is an absolute URL. It is written again after every navigation that succeeds, and when a bindable changes.

A link with the `load` attribute is active while the routes that its target names are shown, with the values that the target has for their parameters. The `href` attribute does not track this: use `load` for a link that shows where the user is. The target of a link is read as the link itself is read, from the component that owns it. A path names one route for each level that it crosses, and all of them have to be shown. What is shown below the last of them does not matter, so a link to a layout is active on every page of that layout. The query and the fragment of a path do not count: `load="reports?year=2024"` is active at `/reports`, with any query. A link whose target is only a query is the exception, because the query is all that it names: `load="?page=2"` is active while the query of the page is exactly `page=2`, and not at `?page=2&sort=name`.

Bind `active` to a property of your own to read it, or set the `activeClass` router option to have a CSS class toggled on the element.

**Usage:**

```html
<!-- my-app.html: `products` and `dashboard` are route paths of the root component, `product-detail` is a route id -->
<a load="products">Products</a>
<a load="route: product-detail; params.bind: { id: item.id }">View</a>
<!-- active at /dashboard and on every page below it -->
<a load="path: dashboard; active.bind: isDashboardActive" is-active.class="isDashboardActive">Dashboard</a>
```

---

### HrefCustomAttribute

The `href` custom attribute for link interception.

```typescript
class HrefCustomAttribute {
  /** A path; when bound, also an instruction object or a component, which names a route as it does for `load` */
  value: unknown;

  /** Can return a promise, which keeps the page waiting while the route of the link loads */
  binding(): void | Promise<void>;
}
```

A string is a path, with the same meaning as the plain value of `load`. Anything else that `href.bind` gets names a route, as it does for `load`: `href.bind="{ route: 'product-detail', params: { id: '3' } }"` or a component class. To bind parameters next to a route id, or to show where the user is, use `load`. The rendered `href` is an absolute URL, and it is written again after every navigation that succeeds. With the router option `useHref: false`, the router does not resolve the value or handle a click on the link: a string stays in the `href` as written, and any other value is written as text, so bind a route to `load`.

**Usage:**

```html
<!-- my-app.html: `products` is a route path of the root component -->
<a href="products">Products</a>
<a href="mailto:test@example.com" external>Email</a>
```

---

## Location Management

### ILocationManager

Interface for browser location interaction. Override for custom environments.

```typescript
interface ILocationManager {
  startListening(): void;
  stopListening(): void;
  handleEvent(event: PopStateEvent | HashChangeEvent): void;
  pushState(state: {} | null, title: string, url: string): void;
  replaceState(state: {} | null, title: string, url: string): void;
  getPath(): string;
  addBaseHref(path: string): string;
  removeBaseHref(path: string): string;
}
```

`ServerLocationManager` is an implementation for rendering on the server, where the browser APIs are missing: it returns the path that it is given, and its navigation methods do nothing.

```typescript
import { Registration } from '@aurelia/kernel';
import { ILocationManager, ServerLocationManager } from '@aurelia/router';

// constructor(path: string, baseHref?: string), baseHref defaulting to '/'
container.register(Registration.instance(ILocationManager, new ServerLocationManager(req.url, '/')));
```

---

## State Management

### IStateManager

Interface for scroll state persistence during navigation.

```typescript
interface IStateManager {
  /** Save scroll positions for a component */
  saveState(controller: ICustomElementController): void;

  /** Restore scroll positions for a component */
  restoreState(controller: ICustomElementController): void;
}
```

The router does not call this service. The default implementation (`ScrollStateManager`, which `@aurelia/router` does not export) scrolls the same elements that it saved. When the user comes back to a page, the router creates the page with new elements, so their scroll positions are not restored.

---

## URL Parsing

### IUrlParser

Interface for URL parsing and stringification.

```typescript
interface IUrlParser {
  /** Parse a URL string into components */
  parse(value: string): ParsedUrl;

  /** Build a URL string from components */
  stringify(
    path: string,
    query: Readonly<URLSearchParams>,
    fragment: string | null,
    isRooted: boolean
  ): string;
}

// Not exported by @aurelia/router
class ParsedUrl {
  readonly path: string;
  readonly query: Readonly<URLSearchParams>;
  readonly fragment: string | null;
  toString(): string;
}
```

### pathUrlParser / fragmentUrlParser

Built-in URL parser implementations.

```typescript
/** Parser for pushState routing (/path/to/route) */
const pathUrlParser: IUrlParser;

/** Parser for hash routing (#/path/to/route) */
const fragmentUrlParser: IUrlParser;
```

---

## Route Expression (Advanced)

These classes model the legacy URL syntax, in which a URL can name the routes of sibling viewports (`a+b`), a viewport (`@name`), and parameters in parentheses (`(a=1,b=2)`). The router uses them only when [`LegacyUrlSyntax`](#legacyurlsyntax) is registered. Strings that you pass to `load()`, `load`, or `href` are never parsed with them.

```typescript
class RouteExpression { /* Root expression */ }
class CompositeSegmentExpression { /* Multiple sibling segments (a+b) */ }
class ScopedSegmentExpression { /* Parent/child segments (a/b) */ }
class SegmentGroupExpression { /* Grouped segments ((a+b)) */ }
class SegmentExpression { /* Single segment */ }
class ComponentExpression { /* Component reference */ }
class ViewportExpression { /* Viewport reference (@name) */ }
class ParameterListExpression { /* Parameter list ((a=1,b=2)) */ }
class ParameterExpression { /* Single parameter */ }

/** All of the classes above, by name */
const AST: Readonly<{ RouteExpression: typeof RouteExpression; /* ... */ }>;

type ExpressionKind = 'Route' | 'CompositeSegment' | 'ScopedSegment' | 'SegmentGroup' | 'Segment'
  | 'Component' | 'Action' | 'Viewport' | 'ParameterList' | 'Parameter';
```

---

## Type Exports

Additional type exports for TypeScript users:

```typescript
// Typed navigation instructions
type NavigationInstructionType // The kind of an instruction, as `type` holds it
interface ITypedNavigationInstruction<TInstruction extends NavigationInstruction, TType> {
  readonly type: TType;
  readonly value: TInstruction;
  equals(other: ITypedNavigationInstruction_T): boolean;
  toUrlComponent(): string;
}
type ITypedNavigationInstruction_string
type ITypedNavigationInstruction_ViewportInstruction
type ITypedNavigationInstruction_CustomElementDefinition
type ITypedNavigationInstruction_Promise
type ITypedNavigationInstruction_IRouteViewModel

// Route types
type RouteType = CustomElementType & { ... }

// A value of a route parameter, as getRouteParameters returns it
type RouteParameterValue = string | readonly string[];

// The routes of a component: a configuration, one that is still loading, or a lazy route
type RouteTableEntry = RouteConfig | Promise<RouteConfig> | LazyRoute;

// A route whose configuration is loaded when it is first needed
class LazyRoute {
  readonly id: string;
  readonly path: string[];
  readonly title: string | ((node: RouteNode) => string | null) | null;
  readonly data: Record<string, unknown>;
  readonly nav: boolean;
  readonly redirectTo: null;
}

// The input of RouteNode.create
interface IRouteNodeInitializationOptions { path: string; finalPath: string; context: IRouteContext; /* ... */ }

// The agent of a viewport, as IRouteContext.vpa returns it
class ViewportAgent {
  readonly viewport: IViewport;
  readonly hostController: ICustomElementController;
  /* ... */
}

// Viewport interface
interface IViewport {
  readonly name: string;
  readonly usedBy: string;
  readonly default: string;
  readonly fallback: Routeable | FallbackFunction;
}
```

---

## Default Registrations

```typescript
/** Router singleton registration */
const RouterRegistration: IRegistry;

/** Default component registrations */
const DefaultComponents: IRegistry[];

/** Default resource registrations (viewport, load, href) */
const DefaultResources: IRegistry[];

/** Each resource on its own */
const ViewportCustomElementRegistration: IRegistry;
const LoadCustomAttributeRegistration: IRegistry;
const HrefCustomAttributeRegistration: IRegistry;
```
