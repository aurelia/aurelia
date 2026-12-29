# Aurelia 1 to Aurelia 2: side-by-side comparison

Find a piece of your Aurelia 1 app below and compare it with the Aurelia 2 version. For example, you can [keep a constructor that your tests call](#dependency-injection), but you need to [rename component hooks](#component-lifecycle) even if you use the compatibility package.

[Plan a migration from Aurelia 1](README.md) · [Check what you need to change](#migration-checklist) · [Upgrade from an Aurelia 2 release candidate](from-release-candidates.md)

---

## Table of Contents

1. [Application Bootstrapping](#application-bootstrapping)
2. [Components and Templates](#components-and-templates)
3. [Component Lifecycle](#component-lifecycle)
4. [Dependency Injection](#dependency-injection)
5. [Logging System](#logging-system)
6. [Router and Navigation](#router-and-navigation)
7. [Data Binding](#data-binding)
8. [What's New in Aurelia 2](#whats-new-in-aurelia-2)
9. [Migration Checklist](#migration-checklist)

---

## Application Bootstrapping

### The HTML Entry Point

Both examples start the app from `src/main.ts`. The first uses an Aurelia 1 bundle with `aurelia-bootstrapper`. The second uses the Aurelia 2 Vite starter. Keep the script path and host that match your build.

{% tabs %}
{% tab title="Aurelia 1" %}
```html
<!-- index.html -->
<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <title>My Aurelia App</title>
  </head>
  <body>
    <my-app aurelia-app="main"></my-app>
    <script src="scripts/vendor-bundle.js" data-main="aurelia-bootstrapper"></script>
  </body>
</html>
```

Here `aurelia-app="main"` tells the bootstrapper which element to use and where to find `configure`.
{% endtab %}

{% tab title="Aurelia 2" %}
```html
<!-- index.html -->
<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <base href="/">
    <title>My Aurelia App</title>
  </head>
  <body>
    <my-app></my-app>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

Vite loads `src/main.ts` as a module. Keep `<base href="/">` for an app served at the root. Without it, opening a nested URL can show the home page instead. Set the base to the path where you serve the app. The Aurelia 2 starter's `MyApp` uses `<my-app>` as its host. If you keep the class `App` from Aurelia 1, [specify the host when you start the app](README.md#migration-workflow).
{% endtab %}
{% endtabs %}

### Application Configuration and Startup

Start the shell once. Register the resources it needs before you start it. The examples below assume the app has a navigation bar and a group of shared resources. The [next section](#registering-global-resources) shows how to port those registrations.

{% tabs %}
{% tab title="Aurelia 1" %}
This app has an `environment` object with `debug` and `testing` flags.

```typescript
// src/main.ts
import type { Aurelia } from 'aurelia-framework';
import { PLATFORM } from 'aurelia-pal';
import environment from './environment';

export function configure(aurelia: Aurelia): void {
  aurelia.use
    .standardConfiguration()
    .feature(PLATFORM.moduleName('resources/index'))
    .globalResources(PLATFORM.moduleName('./shared/nav-bar'));

  aurelia.use.developmentLogging(environment.debug ? 'debug' : 'warn');

  if (environment.testing) {
    aurelia.use.plugin(PLATFORM.moduleName('aurelia-testing'));
  }

  aurelia.start()
    .then(() => aurelia.setRoot(PLATFORM.moduleName('app')));
}
```

**Key concepts in v1:**
- **`PLATFORM.moduleName`**: Made module references visible to the v1 bundler
- **`standardConfiguration()`**: Loaded default framework features
- **`globalResources()`**: Made components available app-wide
- **`feature()`**: Loaded grouped functionality
- **`plugin()`**: Added third-party packages
- **`setRoot()`**: Defined the root component
{% endtab %}

{% tab title="Aurelia 2" %}
For the [shell below](#component-structure), install `@aurelia/router` at the same version as `aurelia`. The shell imports `nav-bar` in its template. If the shell doesn't need the other global resources, start it like this:

```typescript
// src/main.ts
import Aurelia from 'aurelia';
import { RouterConfiguration } from '@aurelia/router';
import { MyApp } from './my-app';

Aurelia
  .register(RouterConfiguration)
  .app(MyApp)
  .start();
```

Register the router before starting the shell. Without that registration, the viewport can stay empty, and a shell that injects `IRouter` can fail to start.

**To keep the v1 app's global registrations and console logging**, use this version of `main.ts` instead. Register the bar here instead of importing it in the shell. Export the shared resources from `resources/index.ts` as shown below. This example uses path URLs and debug logging. Choose the [logging level and sinks](#logging-system) for your environment.

```typescript
import Aurelia, { ConsoleSink, LoggerConfiguration, LogLevel } from 'aurelia';
import { RouterConfiguration } from '@aurelia/router';
import { MyApp } from './my-app';
import { NavBar } from './shared/nav-bar';
import * as resources from './resources/index';

Aurelia
  .register(
    RouterConfiguration.customize({ useUrlFragmentHash: false }),
    NavBar,
    resources,
    LoggerConfiguration.create({ level: LogLevel.debug, sinks: [ConsoleSink] })
  )
  .app(MyApp)
  .start();
```

**If you need to keep the application instance**, use this startup instead, with the imports from the first example. Here the host is explicit.

```typescript
const au = new Aurelia();
au.register(RouterConfiguration);
au.app({
  host: document.querySelector<HTMLElement>('my-app')!,
  component: MyApp
});
au.start();
```

Move the v1 testing setup into your [test environment](../testing/README.md#how-do-i-set-up-my-test-environment). You don't need to load `aurelia-testing` in the v2 application.
{% endtab %}
{% endtabs %}

### Registering Global Resources

To make a date converter and a loading indicator available throughout the app, register them in `main.ts` or group them in a module. Choose one of the following approaches.

{% tabs %}
{% tab title="Aurelia 1" %}
```typescript
// In configure(aurelia) in main.ts
aurelia.use.globalResources([
  PLATFORM.moduleName('./shared/value-converters/date-format'),
  PLATFORM.moduleName('./shared/components/loading-spinner')
]);
```

Or group the registrations in a feature loaded with `.feature(PLATFORM.moduleName('resources/index'))`:

```typescript
// src/resources/index.ts
import type { FrameworkConfiguration } from 'aurelia-framework';
import { PLATFORM } from 'aurelia-pal';

export function configure(config: FrameworkConfiguration) {
  config.globalResources([
    PLATFORM.moduleName('../shared/value-converters/date-format'),
    PLATFORM.moduleName('../shared/components/loading-spinner')
  ]);
}
```
{% endtab %}

{% tab title="Aurelia 2" %}
For just two resources, import the classes in `main.ts` in place of `resources`. Keep your other registrations. For example:

```typescript
import Aurelia from 'aurelia';
import { RouterConfiguration } from '@aurelia/router';
import { MyApp } from './my-app';
import { NavBar } from './shared/nav-bar';
import { DateFormatValueConverter } from './shared/value-converters/date-format';
import { LoadingSpinnerComponent } from './shared/components/loading-spinner';

Aurelia
  .register(RouterConfiguration, NavBar, DateFormatValueConverter, LoadingSpinnerComponent)
  .app(MyApp)
  .start();
```

For a group of resources, export them together. This is the module that the [startup example with global registrations](#application-configuration-and-startup) imports as `resources`:

```typescript
// src/resources/index.ts
export { DateFormatValueConverter } from '../shared/value-converters/date-format';
export { LoadingSpinnerComponent } from '../shared/components/loading-spinner';
```

If you need control over how the resources are registered, you can supply a registry instead:

```typescript
// src/shared/shared-plugin.ts
import type { IContainer } from 'aurelia';
import { DateFormatValueConverter } from './value-converters/date-format';
import { LoadingSpinnerComponent } from './components/loading-spinner';

export const SharedPlugin = {
  register(container: IContainer) {
    container.register(DateFormatValueConverter, LoadingSpinnerComponent);
  }
};
```

Import `SharedPlugin` in `main.ts` and use it in place of `resources` in the same `register` call. This registry needs no options. For a plugin that takes a setting from the application, see [the configurable tooltip](for-plugin-authors.md#an-example-before-and-after).
{% endtab %}
{% endtabs %}

---

## Components and Templates

### Component Structure

Both shells pass the application router to a `nav-bar` with a `router` input, display the same heading and leave a place for the current page. Here the shell imports the bar locally. The bar's implementation and the [route table](#router-and-navigation) are separate. Check the [navigation calls](#navigating) inside the bar as well.

The Aurelia 1 example uses TypeScript with decorator metadata. In the Aurelia 2 starter, [register the router](#application-configuration-and-startup) in `main.ts` and keep the generated `<my-app>` host.

{% tabs %}
{% tab title="Aurelia 1" %}
```html
<!-- src/app.html -->
<template>
  <require from="./shared/nav-bar"></require>
  <require from="./app.css"></require>
  <nav-bar router.bind="router"></nav-bar>
  <div class="content">
    <h1>${message}</h1>
    <router-view></router-view>
  </div>
</template>
```

```typescript
// src/app.ts
import { autoinject } from 'aurelia-framework';
import { Router } from 'aurelia-router';

@autoinject
export class App {
  message = 'Orders';

  constructor(public router: Router) {}
}
```

```css
/* src/app.css */
.content {
  padding: 20px;
}
```
{% endtab %}

{% tab title="Aurelia 2" %}
```html
<!-- src/my-app.html -->
<import from="./shared/nav-bar"></import>

<nav-bar router.bind="router"></nav-bar>
<div class="content">
  <h1>${message}</h1>
  <au-viewport></au-viewport>
</div>
```

```typescript
// src/my-app.ts
import { resolve } from 'aurelia';
import { IRouter } from '@aurelia/router';

export class MyApp {
  message = 'Orders';
  router = resolve(IRouter);
}
```

```css
/* src/my-app.css */
.content {
  padding: 20px;
}
```

The starter pairs `my-app.css` with `my-app.html` by name. The outer `<template>` is optional here. TypeScript infers `IRouter` from `resolve(IRouter)`. If you pass a router to `new` in tests, see [Dependency Injection](#dependency-injection) for the constructor option.
{% endtab %}
{% endtabs %}

### Template Syntax Enhancements

The same card can keep its bindings, its conditional details and its alternating row classes. The Aurelia 2 example uses `.class` to toggle `active`; the class interpolation also works.

{% tabs %}
{% tab title="Aurelia 1" %}
```html
<template>
  <!-- Basic binding -->
  <div class="user-card ${isActive ? 'active' : ''}">
    <img src.bind="user.avatar" alt="Avatar">
    <span>${user.name}</span>
  </div>

  <!-- Conditional rendering -->
  <div if.bind="showDetails">
    <p>${user.bio}</p>
  </div>

  <!-- Repeating -->
  <ul>
    <li repeat.for="item of items" class="${$index % 2 === 0 ? 'even' : 'odd'}">
      ${item.name}
    </li>
  </ul>
</template>
```
{% endtab %}

{% tab title="Aurelia 2" %}
```html
<!-- No <template> wrapper needed -->
<div class="user-card" active.class="isActive">
  <img src.bind="user.avatar" alt="Avatar">
  <span>${user.name}</span>
</div>

<div if.bind="showDetails">
  <p>${user.bio}</p>
</div>

<ul>
  <li repeat.for="item of items" class="${$index % 2 === 0 ? 'even' : 'odd'}">
    ${item.name}
  </li>
</ul>
```

**Optional:** You can use the same class syntax for several flags on a button, or an arrow function to filter a list of users:

```html
<button
  class="btn"
  primary.class="isPrimary"
  loading.class="isLoading"
  disabled.class="isDisabled">
  ${buttonText}
</button>

<!-- Lambda expressions in templates -->
<ul>
  <li repeat.for="user of users.filter(u => u.isActive)">
    ${user.name}
  </li>
</ul>
```
{% endtab %}
{% endtabs %}

---

## Component Lifecycle

**Rename your hooks first.** Aurelia 2 silently skips `bind()`, `unbind()` and `detached()`, even with the compatibility package. Move their work to `binding()`, `unbinding()` and `detaching()` respectively. Check the [arguments and timing](README.md#component-hooks) before copying the method bodies.

The excerpts show a `UserProfile` component, not a routed page. They assume your app's `UserService` and methods for initialization, loading data, animations, listeners and cleanup. You don't need to add the other hooks just to migrate.

{% tabs %}
{% tab title="Aurelia 1" %}
```typescript
export class UserProfile {
  // Component lifecycle hooks
  constructor() {
    // Basic initialization only
  }

  created() {
    // Called after the component is created
    this.initializeDefaults();
  }

  bind() {
    // Called when binding begins
    this.loadUserData();
  }

  attached() {
    // Called when added to DOM
    this.setupEventListeners();
  }

  detached() {
    // Called when removed from DOM
    this.removeEventListeners();
  }

  unbind() {
    // Called when unbinding
    this.cleanup();
  }
}
```

**V1 Lifecycle Order:**
constructor → created → bind → attached → detached → unbind
{% endtab %}

{% tab title="Aurelia 2" %}
The controller types come from `@aurelia/runtime-html`. If you use those annotations, add that package at the same version as `aurelia`.

```typescript
import { Registration } from 'aurelia';
import type { ICustomElementController, IHydratedController } from '@aurelia/runtime-html';

export class UserProfile {
  constructor() {
    // Basic initialization - same as v1
  }

  // Optional: register a service for this component's children
  hydrating(controller: ICustomElementController) {
    controller.container.register(Registration.singleton(UserService, UserService));
  }

  hydrated(controller: ICustomElementController) {
    // The view has been compiled.
  }

  created(controller: ICustomElementController) {
    // The parameter is the component's own controller, not the owning view
    this.initializeDefaults();
  }

  async binding(initiator: IHydratedController, parent: IHydratedController | null) {
    // Here the children wait for the data before they bind.
    await this.loadUserData();
  }

  // Called after binding
  bound(initiator: IHydratedController, parent: IHydratedController | null) {
    // Values from let, from-view, and ref bindings are now available
    this.processBindingData();
  }

  // Runs before attached
  async attaching(initiator: IHydratedController, parent: IHydratedController | null) {
    // Can return Promise for entrance animations
    return this.animateIn();
  }

  attached(initiator: IHydratedController) {
    // The children are attached first, and a returned Promise is awaited
    this.setupEventListeners();
  }

  // Takes the place of detached()
  async detaching(initiator: IHydratedController, parent: IHydratedController | null) {
    this.removeEventListeners();
    return this.animateOut();
  }

  unbinding(initiator: IHydratedController, parent: IHydratedController | null) {
    this.cleanup();
  }

  // Final cleanup when the instance is discarded
  dispose() {
    this.finalCleanup();
  }
}
```

**V2 Lifecycle Order:**
constructor → hydrating → hydrated → created → binding → bound → attaching → attached → detaching → unbinding → dispose

Here `binding` waits for the data before the children bind. The v1 example started the load without waiting for it.
{% endtab %}
{% endtabs %}

Remove listeners in `detaching` if you added them in `attached`. A cached view can be shown again without being disposed. Make removal safe even if setup didn't run: [a component can start leaving before it finishes attaching](from-release-candidates.md#smaller-changes).

For a routed page, the router removes the element before `detaching`. Start an exit animation in [`unloading`](../../router/routing-lifecycle.md#unloading) instead.

---

## Dependency Injection

If your tests already call `new UserManager(users, client)`, keep the constructor. In v2 you can tell Aurelia which arguments to supply without changing your callers. These examples use your application's `UserService` and `ApiClient` classes.

{% tabs %}
{% tab title="Aurelia 1" %}
The `@autoinject` example uses TypeScript decorator metadata.

```typescript
import { autoinject } from 'aurelia-framework';
import { UserService } from './user-service';
import { ApiClient } from './api-client';

@autoinject
export class UserManager {
  constructor(
    private userService: UserService,
    private apiClient: ApiClient
  ) {}
}
```

If you already specify `static inject = [UserService, ApiClient]` on the class instead, you can keep that declaration in Aurelia 2.
{% endtab %}

{% tab title="Aurelia 2" %}
Replace `@autoinject` with the list of dependencies, in constructor order:

```typescript
import { UserService } from './user-service';
import { ApiClient } from './api-client';

export class UserManager {
  static inject = [UserService, ApiClient];

  constructor(
    private userService: UserService,
    private apiClient: ApiClient
  ) {}
}
```

You can also use `@inject(UserService, ApiClient)` from `aurelia` instead of `static inject`.

**If Aurelia constructs the class**, you can use field initializers instead:

```typescript
import { resolve } from 'aurelia';
import { UserService } from './user-service';
import { ApiClient } from './api-client';

export class UserManager {
  private userService = resolve(UserService);
  private apiClient = resolve(ApiClient);
}
```

These fields need an active injection context. Calling `new UserManager()` outside one gives [AUR0016](../error-messages/0001-to-0023/aur0016.md).
{% endtab %}
{% endtabs %}

**Keep the service lifetimes.** Use the container that creates your components. The following excerpts assume your app's service classes and its `IConfig` key.

**Aurelia 1**

```typescript
container.registerSingleton(UserService);
container.registerTransient(ApiClient);
container.registerInstance(IConfig, { apiUrl: '/api' });
```

**Aurelia 2**

```typescript
import { Registration } from 'aurelia';

container.register(
  Registration.singleton(UserService, UserService),
  Registration.transient(ApiClient, ApiClient),
  Registration.instance(IConfig, { apiUrl: '/api' })
);
```

Ask the same container for `UserService` twice. You should get the same instance. Ask for `ApiClient` twice and you should get different instances.

**Alternative: declare the lifetime on the service.** In Aurelia 2 you can put the decorators on the classes instead of supplying the singleton and transient registrations above:

```typescript
import { singleton, transient } from 'aurelia';

@singleton()
export class UserService {
  // ...
}

@transient()
export class ApiClient {
  // ...
}
```

**Optional: use a separate key.** You don't need an interface token to inject an existing class. If you want callers to depend on a key with a default implementation, create one with `DI.createInterface`. This example assumes the `UserService` class from your app:

```typescript
import { DI } from 'aurelia';
import { UserService } from './user-service';

export const IUserService = DI.createInterface<IUserService>(
  'IUserService',
  x => x.singleton(UserService) // Default implementation
);
export type IUserService = UserService;
```

You can also define the contract independently of the class. Here `ToastNotificationService` implements both methods:

```typescript
import { DI } from 'aurelia';
import { ToastNotificationService } from './toast-notification-service';

export const INotificationService = DI.createInterface<INotificationService>(
  'INotificationService',
  x => x.singleton(ToastNotificationService)
);

export interface INotificationService {
  notify(message: string): void;
  error(message: string): void;
}
```

**Resolvers.** If the application asks for a service lazily, all plugins or an optional service, keep that distinction. These excerpts use the application's `ExpensiveService` class and its `IPlugin` and `IOptionalService` keys.

**Aurelia 1**

```typescript
import { Lazy, All, Optional } from 'aurelia-framework';

export class ComplexService {
  static inject = [Lazy.of(ExpensiveService), All.of(IPlugin), Optional.of(IOptionalService)];

  constructor(
    private expensiveService: () => ExpensiveService,
    private plugins: IPlugin[],
    private optionalService: IOptionalService | null
  ) {}
}
```

**Aurelia 2**

```typescript
import { all, lazy, optional, resolve } from 'aurelia';

export class ComplexService {
  private expensiveService = resolve(lazy(ExpensiveService));
  private plugins = resolve(all(IPlugin));
  private optionalService = resolve(optional(IOptionalService));
}
```

If the optional service isn't registered, Aurelia 1 supplies `null` and Aurelia 2 supplies `undefined`. Check any code that compares the result with `null` using `===` or `!==`.

Call `this.expensiveService()` when you need the instance. For a factory, use `resolve(factory(SomeService))`. For a fresh instance, use `resolve(newInstanceOf(SomeService))`. Both resolvers come from `aurelia`. See [the resolver reference](../../getting-to-know-aurelia/dependency-injection-di/resolvers.md) for the differences, including when to use `newInstanceForScope`.

---

## Logging System

Start by matching the console output. Both examples log a debug message when the service loads a user. The first example in each tab configures console logging. The other excerpts show an optional custom destination and a service that writes to the log. Add the configuration to your existing startup code before anything requests a logger. These examples show logging alone. In the Orders shell, keep `RouterConfiguration` and add the logger to the same `register` call.

{% tabs %}
{% tab title="Aurelia 1" %}
```typescript
// main.ts
import type { Aurelia } from 'aurelia-framework';
import * as LogManager from 'aurelia-logging';
import { ConsoleAppender } from 'aurelia-logging-console';

export function configure(aurelia: Aurelia) {
  aurelia.use.standardConfiguration();
  LogManager.addAppender(new ConsoleAppender());
  LogManager.setLevel(LogManager.logLevel.debug);

  aurelia.start().then(() => aurelia.setRoot());
}
```

**Optional custom appender.** Pass an instance to `LogManager.addAppender` in `configure`.

```typescript
import type { Logger } from 'aurelia-logging';
export class CustomAppender {
  debug(logger: Logger, ...rest: unknown[]) {
    console.debug(`DEBUG [${logger.id}]`, ...rest);
  }

  info(logger: Logger, ...rest: unknown[]) {
    console.info(`INFO [${logger.id}]`, ...rest);
  }

  warn(logger: Logger, ...rest: unknown[]) {
    console.warn(`WARN [${logger.id}]`, ...rest);
  }

  error(logger: Logger, ...rest: unknown[]) {
    console.error(`ERROR [${logger.id}]`, ...rest);
  }
}
```

**In a service:**

```typescript
import { getLogger } from 'aurelia-logging';

export class UserService {
  private logger = getLogger('UserService');

  loadUser(id: string) {
    this.logger.debug(`Loading user ${id}`);
  }
}
```
{% endtab %}

{% tab title="Aurelia 2" %}
```typescript
// main.ts
import Aurelia, { LoggerConfiguration, LogLevel, ConsoleSink } from 'aurelia';
import { MyApp } from './my-app';

Aurelia
  .register(LoggerConfiguration.create({
    level: LogLevel.debug,
    sinks: [ConsoleSink]
  }))
  .app(MyApp)
  .start();
```

**Optional second sink.** To send warnings and errors to your own endpoint as well, use this setup instead. It assumes `@aurelia/kernel` is a direct dependency. The request illustrates the payload, not how to handle failures at that endpoint.

```typescript
import Aurelia, { LoggerConfiguration, LogLevel, ConsoleSink } from 'aurelia';
import type { ISink, ILogEvent } from '@aurelia/kernel';
import { MyApp } from './my-app';

export class RemoteLogSink implements ISink {
  handleEvent(event: ILogEvent): void {
    // Warnings and errors only
    if (event.severity < LogLevel.warn) return;

    // Send to remote logging service
    fetch('/api/logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        severity: event.severity,
        message: event.getFormattedLogInfo().join(' '),
        timestamp: new Date().toISOString()
      })
    });
  }
}

Aurelia
  .register(LoggerConfiguration.create({
    level: LogLevel.debug,
    sinks: [ConsoleSink, RemoteLogSink]
  }))
  .app(MyApp)
  .start();
```

**In a service:** Use a scoped logger for the same debug message.

```typescript
import { ILogger, resolve } from 'aurelia';

export class UserService {
  private logger = resolve(ILogger).scopeTo('UserService');

  loadUser(id: string) {
    this.logger.debug(`Loading user ${id}`);
  }
}
```

**Optional:** If the service loads the user through your app's `this.api`, you can log the result too. Replace the method above with this one:

```typescript
async loadUser(id: string) {
  this.logger.debug(`Loading user ${id}`);

  try {
    const user = await this.api.getUser(id);
    this.logger.info(`User ${id} loaded successfully`);
    return user;
  } catch (error) {
    this.logger.error(`Failed to load user ${id}`, error);
    throw error;
  }
}
```
{% endtab %}
{% endtabs %}

---

## Router and Navigation

The Aurelia 2 examples here target 2.0.0. On 2.0.0-rc.2 an instruction such as `{ route: 'login' }` gives AUR3400. Use a path such as `'/login'` instead.

These two apps have the same routes. The user detail page redirects signed-out visitors to login, loads the requested user and asks before discarding edits.

The route table and the page are separate files. The excerpts omit imports for your other pages and assume the app's `User` type, authentication and user services, `hasUnsavedChanges()` and `cleanup()`. In v2, [register the router at startup](#application-configuration-and-startup).

{% tabs %}
{% tab title="Aurelia 1" %}
```typescript
// src/app.ts
import type { Router, RouterConfiguration } from 'aurelia-router';

export class App {
  router!: Router;

  configureRouter(config: RouterConfiguration, router: Router) {
    config.title = 'My App';
    config.map([
      { route: ['', 'home'], name: 'home', moduleId: 'pages/home', nav: true, title: 'Home' },
      { route: 'users/:id', name: 'user', moduleId: 'pages/user-detail', title: 'User' },
      { route: 'admin/*path', name: 'admin', moduleId: 'areas/admin/index', title: 'Admin' },
      { route: 'login', name: 'login', moduleId: 'pages/login', title: 'Login' }
    ]);

    this.router = router;
  }
}
```

```typescript
// src/pages/user-detail.ts
import { Redirect } from 'aurelia-router';
import type { NavigationInstruction, RouteConfig } from 'aurelia-router';

export class UserDetail {
  user!: User;

  canActivate(params: any, routeConfig: RouteConfig, navigationInstruction: NavigationInstruction) {
    // Check if user can access this route
    if (!this.authService.isAuthenticated()) {
      return new Redirect('login');
    }
    return true;
  }

  activate(params: any, routeConfig: RouteConfig, navigationInstruction: NavigationInstruction) {
    // Load data for the route
    return this.userService.getUser(params.id).then(user => {
      this.user = user;
    });
  }

  canDeactivate() {
    // Check if user can leave
    if (this.hasUnsavedChanges()) {
      return confirm('You have unsaved changes. Are you sure you want to leave?');
    }
    return true;
  }

  deactivate() {
    // Cleanup when leaving
    this.cleanup();
  }
}
```
{% endtab %}

{% tab title="Aurelia 2" %}
```typescript
// src/my-app.ts
import { route } from '@aurelia/router';
import { UserDetailPage } from './pages/user-detail-page';

@route({
  routes: [
    // `id` takes the place of the Aurelia 1 route `name`
    { id: 'home', path: ['', 'home'], component: HomePage, title: 'Home' },
    { id: 'user', path: 'users/:id', component: UserDetailPage, title: 'User' },
    { id: 'admin', path: 'admin/*', component: AdminArea, title: 'Admin' },
    { id: 'login', path: 'login', component: LoginPage, title: 'Login' }
  ]
})
export class MyApp {}
```

The example below also sends the requested path and query to the login page as `returnUrl` and sets a title after the user loads. Neither is required for a redirect. To redirect without the return address, use `return '/login'`. This page uses `IPlatform` for the confirmation dialog.

```typescript
// src/pages/user-detail-page.ts
import { IPlatform, resolve } from 'aurelia';
import type { IRouteViewModel, NavigationInstruction, Params, RouteNode } from '@aurelia/router';

export class UserDetailPage implements IRouteViewModel {
  private readonly platform = resolve(IPlatform);
  user!: User;

  canLoad(
    params: Params,
    next: RouteNode,
    current: RouteNode | null
  ): boolean | NavigationInstruction | Promise<boolean | NavigationInstruction> {

    if (!this.authService.isAuthenticated()) {
      // The route id is looked up among the routes of the root component. `returnUrl` is
      // not a parameter of the route path `login`, so it goes into the query:
      // /login?returnUrl=users%2F42 for the URL /users/42.
      // A path works too: return '/login';
      const query = next.queryParams.toString();
      return { route: 'login', params: { returnUrl: next.computeAbsolutePath() + (query ? `?${query}` : '') } };
    }
    return true;
  }

  async loading(params: Params, next: RouteNode, current: RouteNode | null): Promise<void> {
    // This route always has an id: users/:id.
    this.user = await this.userService.getUser(params.id!);

    // Set this route node's title part based on loaded data
    next.title = `User: ${this.user.name}`;
  }

  canUnload(next: RouteNode | null, current: RouteNode): boolean | Promise<boolean> {
    if (this.hasUnsavedChanges()) {
      return this.platform.window.confirm(
        'You have unsaved changes. Are you sure you want to leave?'
      );
    }
    return true;
  }

  unloading(next: RouteNode | null, current: RouteNode): void {
    this.cleanup();
  }
}
```

**Optional routes.** The dashboard loads on demand. The `data` values don't restrict access. A guard has to check them. To add these entries, import your `UserEditPage` and append the following two objects inside the existing `routes` array:

```typescript
{
  path: 'dashboard',
  component: () => import('./pages/dashboard'),  // Lazy loading
  title: 'Dashboard',
  data: { requiresAuth: true }  // Route metadata
},
{
  path: 'users/:id/edit',
  component: UserEditPage,
  title: 'Edit User',
  data: { requiresPermission: 'users:edit' }
}
```
{% endtab %}
{% endtabs %}

In the place of `nav: true` and `router.navigation`, Aurelia 2 has the [navigation model](../../router/navigation-model.md): `resolve(IRouteContext).routeConfigContext.navigationModel` lists the routes of a component with their `id`, `path`, `title` and `isActive`, for a menu. In the root component the context does not exist yet when the class is created: write `routeContext = resolve(lazy(IRouteContext))` there, and read `this.routeContext().routeConfigContext.navigationModel` in a getter. Every route is in it, except a redirect and a route with `nav: false`.

### Navigating

Aurelia 1 kept URLs and route names apart: `router.navigate()` took a URL fragment, and `router.navigateToRoute()` and `route-href` took a route name. In Aurelia 2.0.0, a string is always a path. It is never a route id. The **route id** is a name for the route that does not appear in the URL. You navigate to a route by its route id with `route`, and give the values for the parameters of its route path in `params`: `{ route, params }` in code, `load="route: ...; params.bind: ..."` in a template.

{% hint style="info" %}
If your application already runs on an Aurelia 2 release candidate, see [Migrating the router from a release candidate](router-from-release-candidates.md).
{% endhint %}

The next examples use a different route table. Here `users/:id` spans two levels: `UsersLayout` handles `users` and its child handles `:id`. The excerpts omit the page imports. Keep these routes for the navigation examples unless stated otherwise.

{% tabs %}
{% tab title="Aurelia 1" %}
```typescript
// src/app.ts
import type { Router, RouterConfiguration } from 'aurelia-router';

export class App {
  configureRouter(config: RouterConfiguration, router: Router) {
    config.map([
      { route: ['', 'home'], name: 'home', moduleId: 'pages/home' },
      { route: 'about', name: 'about', moduleId: 'pages/about' },
      { route: 'users', name: 'users', moduleId: 'pages/users/users-layout' }
    ]);
  }
}
```

```typescript
// src/pages/users/users-layout.ts
import type { Router, RouterConfiguration } from 'aurelia-router';

export class UsersLayout {
  router!: Router;

  configureRouter(config: RouterConfiguration, router: Router) {
    config.map([
      { route: ['', 'members'], name: 'members', moduleId: 'pages/users/members' },
      { route: 'admins', name: 'admins', moduleId: 'pages/users/admins' },
      { route: ':id', name: 'user', moduleId: 'pages/users/user-detail' }
    ]);

    this.router = router;
  }
}
```
{% endtab %}

{% tab title="Aurelia 2" %}
```typescript
// src/my-app.ts
import { route } from '@aurelia/router';

@route({
  routes: [
    { id: 'home', path: ['', 'home'], component: Home },
    { id: 'about', path: 'about', component: About },
    { id: 'users', path: 'users', component: UsersLayout }
  ]
})
export class MyApp {}
```

```typescript
// src/pages/users/users-layout.ts
import { route } from '@aurelia/router';

@route({
  routes: [
    { id: 'members', path: ['', 'members'], component: Members },
    { id: 'admins', path: 'admins', component: Admins },
    { id: 'user', path: ':id', component: UserDetail }
  ]
})
export class UsersLayout {}
```

`UsersLayout` has child routes and an `<au-viewport>`: it is a layout. `Home`, `About`, `Members`, `Admins` and `UserDetail` have no child routes: they are pages.

The route `members` has the empty route path and an `id`. On 2.0.0, `{ route: 'members' }` and `load="route: members"` reach it by its route id, and its URL is the URL of `UsersLayout`, `/users`.
{% endtab %}
{% endtabs %}

#### Navigating to a Path

In both versions, `Members` opens the sibling page `Admins` or the top-level page `About`. The separate `open` method belongs to the existing `UsersLayout` class above.

{% tabs %}
{% tab title="Aurelia 1" %}
```typescript
import { autoinject } from 'aurelia-framework';
import { Router } from 'aurelia-router';

// A page without configureRouter is handed the router of the section that shows it
@autoinject
export class Members {
  constructor(private router: Router) {}

  showAdmins() {
    this.router.navigate('admins');  // /users/admins
  }

  showAbout() {
    this.router.navigate('/about');  // /about
  }
}
```

In `UsersLayout`, use the child router assigned by `configureRouter`:

```typescript
  open(id: number) {
    this.router.navigate(`${id}`);   // /users/42
  }
```
{% endtab %}

{% tab title="Aurelia 2" %}
```typescript
import { resolve } from 'aurelia';
import { IContextRouter } from '@aurelia/router';

// A page: the path starts at the page itself, so a sibling page is one level up
export class Members {
  private readonly router = resolve(IContextRouter);

  showAdmins() {
    return this.router.load('../admins');  // /users/admins
  }

  showAbout() {
    return this.router.load('/about');     // /about
  }
}
```

In `UsersLayout`, keep the route table. Add these members to the class, using the same two imports as `Members`:

```typescript
  private readonly router = resolve(IContextRouter);

  open(id: number) {
    return this.router.load(`${id}`);      // /users/42
  }
```

**What changes:**
- **`router.navigate(fragment)` becomes `load(path)` on `IContextRouter`**: A relative path starts at the component that owns it, never at the current URL. In a component, inject `IContextRouter`, so that a path in your code means what the same path means in the component's template.
- **`IRouter` is not the `Router` that Aurelia 1 injected**: `IRouter` is the router of the application. Use it in the root component and in code that belongs to no component, such as a service, and give it paths that start with `/`.
- **A page writes `../sibling`**: In Aurelia 1, `navigate('admins')` in `Members` went through the router of the `users` section. In Aurelia 2, a name is looked up among the child routes of the component that owns the call. `Members` is a page and has none, so `load('admins')` in `Members` fails with [AUR3401](../error-messages/router/aur3401.md), and a `fallback` does not answer it. In a 2.0.0 development build the error suggests writing `../admins` instead. RC.2 doesn't give that hint. Each `../` at the start goes up one level before the lookup begins, so `Members` reaches `Admins` with `load('../admins')`.
- **A layout writes the name of its child route**: Because the owning component does not change while you navigate, a link keeps its destination: a link in a layout leads to the same page whichever page the layout shows.
- **`/x` starts at the root**: A path that starts with `/` starts at the root of your application, wherever you write it, as in Aurelia 1.
{% endtab %}
{% endtabs %}

#### Navigating to a Named Route

**On RC.2**, open this user with `this.router.load('/users/42')` from `Members` or `UsersLayout`. The `{ route: 'user', ... }` instruction below is for **2.0.0**. On RC.2 it gives AUR3400.

{% tabs %}
{% tab title="Aurelia 1" %}
```typescript
// In Members or in UsersLayout
this.router.navigateToRoute('user', { id: 42 });  // /users/42
```

Aurelia 1 looked the name up in the router that the component was handed, and then in its parent routers.
{% endtab %}

{% tab title="Aurelia 2" %}
```typescript
// In Members or in UsersLayout, through IContextRouter
this.router.load({ route: 'user', params: { id: '42' } });  // /users/42
```

From another branch, such as `About`, or from a service using `IRouter`, give the chain of routes:

```typescript
this.router.load({ route: 'users', children: [{ route: 'user', params: { id: '42' } }] });
```

Or use the absolute path instead:

```typescript
this.router.load('/users/42');
```

**What changes:**
- **`name` becomes `id`**: A route that has no `id` is known by its first route path. Without its `id`, the route `path: ['', 'members']` would be known by the empty route path, so `{ route: 'members' }` would find nothing: give such a route an `id`, or navigate to it by its path.
- **Same lookup order**: A route id is looked up among the routes of the component that owns the link or the call, then among the routes of each component above it, nearest first. The lookup goes up and never down or sideways. A route elsewhere in the application is reached by a path, or through a route that the lookup does find, with `children`. `IRouter` is the router of the application, so a route id that you give to it without the `context` option is looked up among the routes of the root component only.
- **A route is never read as a path**: An unknown route id, a missing parameter and a route id that two routes of one component declare are errors ([AUR3405](../error-messages/router/aur3405.md), [AUR3166](../error-messages/router/aur3166.md), [AUR3406](../error-messages/router/aur3406.md)). A `fallback` route does not catch them.
{% endtab %}
{% endtabs %}

#### Links to Named Routes

**On 2.0.0**, the named link to a user works in `UsersLayout` and in `Members`. **On RC.2**, keep that link in the layout. In `Members`, for a numeric id, write `load="../${user.id}"` instead.

{% tabs %}
{% tab title="Aurelia 1" %}
```html
<template>
  <a route-href="route: user; params.bind: { id: user.id }">${user.name}</a>
</template>
```
{% endtab %}

{% tab title="Aurelia 2" %}
```html
<a load="route: user; params.bind: { id: user.id }">${user.name}</a>
```

To track the active page in `users-layout.html`, you can also bind `active` to a property on the layout:

```html
<a load="route: admins; active.bind: isAdminsActive" active.class="isAdminsActive">Admins</a>
```

**What changes:**
- **`route-href` becomes `load` with `route:`**: The route id is looked up as in `load({ route })`, starting at the component that owns the link. A number in `user.id` is written into the URL as text (`/users/42`).
- **Other target attribute**: `load` writes the URL to `href`. Like `route-href`, it has an `attribute` option that names another attribute.
- **Active state**: A link with the `load` attribute is active while the routes that its target names are shown, with the values that the target has for their parameters. The `href` attribute does not track this: use `load` for a link that shows where the user is. `load` has an `active` bindable, and the router's `activeClass` option adds a CSS class to active links.
- **The plain value of `load` is a path, not a name**: `load="members"` is the path `members`, resolved like a string passed to `IContextRouter.load()`. An `href` with a path leads where `load` with that path leads.
- **Unknown route ids**: A link with an unknown id in `route` logs the error and has no `href`. A path can have an `href` even if it matches no route.
{% endtab %}
{% endtabs %}

#### Viewports

This example stands on its own: a root component with a list and a details pane.

The named link in `ProductList` and the URL without viewport names are for 2.0.0. On RC.2, use `load="/products/${product.id}"` for a numeric id. The router can include the viewport names in the URL.

{% tabs %}
{% tab title="Aurelia 1" %}
```html
<!-- src/app.html -->
<template>
  <router-view name="list"></router-view>
  <router-view name="details"></router-view>
</template>
```

```typescript
// src/app.ts - one route fills both view ports
config.map([
  {
    route: 'products/:id',
    name: 'product',
    viewPorts: {
      list: { moduleId: 'pages/products/product-list' },
      details: { moduleId: 'pages/products/product-details' }
    }
  }
]);
```
{% endtab %}

{% tab title="Aurelia 2" %}
```html
<!-- src/my-app.html -->
<au-viewport name="list" default="products"></au-viewport>
<au-viewport name="details"></au-viewport>
```

```typescript
// src/my-app.ts - each route names the viewport that its component is loaded into
import { route } from '@aurelia/router';

@route({
  routes: [
    { id: 'products', path: 'products', component: ProductList, viewport: 'list' },
    { id: 'product', path: 'products/:id', component: ProductDetails, viewport: 'details' }
  ]
})
export class MyApp {}
```

```html
<!-- src/pages/products/product-list.html -->
<a repeat.for="product of products" load="route: product; params.bind: { id: product.id }">${product.name}</a>
```

**What changes:**
- **`<router-view>` becomes `<au-viewport>`**: The `name` attribute keeps its meaning.
- **No `viewPorts` map**: A route has one `component`. The `viewport` option of a route names the viewport that its component is loaded into.
- **`default` fills the other viewport**: The `list` viewport shows `products` from the start. The link above loads the `product` route into `details`, and the `list` viewport keeps the list. The URL is `/products/7`, with no viewport name in it, and opening that URL shows both.
- **Several viewports in one navigation**: Pass an array with one entry for each viewport, `load([...])` in code or `load.bind="[...]"` in a template.
- **Parts that always appear together**: Use one route whose component places both parts in its own template. No second viewport is needed.
- **Reload and Back**: Read [Viewports](../../router/viewports.md), and [Sibling viewports and the URL](../../router/viewports.md#sibling-viewports-and-the-url) in particular, before you rely on reloading or sharing a page that fills more than one viewport.
{% endtab %}
{% endtabs %}

#### Generating Paths

{% tabs %}
{% tab title="Aurelia 1" %}
```typescript
const href = this.router.generate('user', { id: 42 });
```
{% endtab %}

{% tab title="Aurelia 2" %}
The counterpart of `router.generate()` is `generatePath()`, on `IContextRouter` and on `IRouter`. See [Navigating](../../router/navigating.md) for its arguments and its result.
{% endtab %}
{% endtabs %}

---

## Data Binding

Keep the inputs, the list and both buttons. With `compatRegistration`, you can keep `click.delegate` on Delete for now. Without compat, use `click.trigger` and [check which events need `preventDefault()`](README.md#event). Both examples use `type="button"` so neither action submits a form.

These template excerpts assume your app's fields, handlers, converters and binding behaviors. The TypeScript examples compare a getter that joins two names.

{% tabs %}
{% tab title="Aurelia 1" %}
```html
<template>
  <!-- Basic binding -->
  <input value.bind="name" />
  <input value.two-way="email" />
  <span textcontent.bind="message"></span>

  <!-- Event binding -->
  <button type="button" click.trigger="save()">Save</button>
  <button type="button" click.delegate="remove($event)">Delete</button>

  <!-- Class binding -->
  <div class="card ${isActive ? 'active' : ''}">Content</div>

  <!-- Style binding -->
  <div style="color: ${textColor}; background: ${bgColor}">Styled</div>

  <!-- Conditional rendering -->
  <div if.bind="showDetails">Details here</div>
  <div show.bind="isVisible">Visible content</div>

  <!-- Repeating -->
  <ul>
    <li repeat.for="item of items">${item.name}</li>
  </ul>

  <!-- Value converters -->
  <span>${date | dateFormat:'MM/dd/yyyy'}</span>
  <input value.bind="amount | number:'2.0-2'">

  <!-- Binding behaviors -->
  <input value.bind="query & debounce:500">
  <div scroll.trigger="onScroll($event.target) & throttle:100"></div>
</template>
```

```typescript
import { computedFrom } from 'aurelia-framework';

export class UserProfile {
  firstName = 'Ada';
  lastName = 'Lovelace';

  @computedFrom('firstName', 'lastName')
  get fullName() {
    return `${this.firstName} ${this.lastName}`;
  }
}
```
{% endtab %}

{% tab title="Aurelia 2" %}
```html
<!-- Basic binding -->
<input value.bind="name" />
<input value.two-way="email" />
<span textcontent.bind="message"></span>

<!-- Event binding -->
<button type="button" click.trigger="save()">Save</button>
<button type="button" click.trigger="remove($event)">Delete</button>

<!-- Class binding -->
<div class="card" active.class="isActive">Content</div>

<!-- Style binding - same syntax -->
<div style="color: ${textColor}; background: ${bgColor}">Styled</div>

<!-- Conditional rendering - same -->
<div if.bind="showDetails">Details here</div>
<div show.bind="isVisible">Visible content</div>

<!-- Repeating -->
<ul>
  <li repeat.for="item of items">${item.name}</li>
</ul>

<!-- Value converters - same syntax -->
<span>${date | dateFormat:'MM/dd/yyyy'}</span>
<input value.bind="amount | number:'2.0-2'">

<!-- Binding behaviors - same syntax -->
<input value.bind="query & debounce:500">
<div scroll.trigger="onScroll($event.target) & throttle:100"></div>
```

If you also want a total or references to an input and a component, you can add these separately. The total assumes each item has a numeric `price`. Use a custom element you've registered in place of `custom-component`.

```html
<p>Total: ${items.reduce((sum, item) => sum + item.price, 0)}</p>
<input ref="emailInput" value.bind="email">
<custom-component component.ref="myComponent">
</custom-component>
```

Aurelia 2 tracks the reads of `firstName` and `lastName` in this getter. If you're keeping `@computedFrom` during the migration, import `computedFrom` from `@aurelia/compat-v1`. Change each name independently and check the displayed result before removing the decorator.

```typescript
export class UserProfile {
  firstName = 'Ada';
  lastName = 'Lovelace';

  get fullName() {
    return `${this.firstName} ${this.lastName}`;
  }
}
```

For a getter that also sorts a list, spread the array before sorting so Aurelia tracks what the comparison reads:

```typescript
export class ItemList {
  items: { name: string; isActive: boolean }[] = [];

  get filteredItems() {
    return [...this.items]
      .filter(item => item.isActive)
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
```
{% endtab %}
{% endtabs %}

---

## What's New in Aurelia 2

The following examples are optional. You don't need to adopt shadow DOM, define an attribute pattern or add a watcher to complete the migration. Each example is independent. Add the packages it imports at the version of `aurelia` your app uses.

### Shadow DOM Support

```typescript
import { customElement, shadowCSS } from '@aurelia/runtime-html';

@customElement({
  name: 'isolated-component',
  template: '<div class="content"><slot></slot></div>',
  shadowOptions: { mode: 'open' },
  dependencies: [shadowCSS('.content { padding: 20px; color: blue; }')]
})
export class IsolatedComponent {}
```

### Custom Attribute Patterns

This pattern makes `[disabled]="isDisabled"` a `to-view` binding.

```typescript
import { attributePattern, AttrSyntax } from '@aurelia/template-compiler';

// Register the class: Aurelia.register(AngularStyleBinding).app(MyApp).start();

// Enable Angular-like syntax: <input [disabled]="isDisabled">
@attributePattern({ pattern: '[PART]', symbols: '[]' })
export class AngularStyleBinding {
  ['[PART]'](rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'to-view');
  }
}
```

### Enhanced Custom Elements

```typescript
import { customElement, processContent, shadowCSS } from '@aurelia/runtime-html';

@customElement({
  name: 'enhanced-card',
  template: `
    <div class="card">
      <header class="card-header">
        <slot name="header">Default Header</slot>
      </header>
      <div class="card-body">
        <slot>Default Content</slot>
      </div>
    </div>
  `,
  shadowOptions: { mode: 'open' },
  dependencies: [shadowCSS(`
    .card { border: 1px solid #ccc; border-radius: 4px; }
    .card-header { background: #f5f5f5; padding: 1rem; }
    .card-body { padding: 1rem; }
  `)]
})
@processContent((node) => {
  // Runs before the content between the tags is compiled
  (node as Element).querySelector('h2')?.setAttribute('slot', 'header');
})
export class EnhancedCard {
  // Advanced component features
}
```

### Watch Decorator for Advanced Observation

This excerpt assumes the application's `SearchResult` type and a `searchService` on the component. It illustrates the watch, not how to handle responses that arrive out of order.

```typescript
import { watch } from '@aurelia/runtime-html';

export class SearchComponent {
  searchTerm: string = '';
  results: SearchResult[] = [];

  @watch((x: SearchComponent) => x.searchTerm)
  async searchTermChanged(newValue: string, oldValue: string) {
    if (newValue.length > 2) {
      this.results = await this.searchService.search(newValue);
    } else {
      this.results = [];
    }
  }
}
```

---

## Migration Checklist

Use the sections that apply to your application. [Search for old hooks and markup](README.md#what-aurelia-2-doesnt-report) before the first run. If you're using [`@aurelia/compat-v1`](README.md#compat-package), some of the work can wait until you remove it.

### Project Setup

- [ ] Keep the working v1 build, source, manifest and lockfile. Check the plugins you need before porting the rest of the app.
- [ ] Match the [entry point and host](#the-html-entry-point) to your build. Update imports and keep the v2 packages on the same version, including build and test dependencies.
- [ ] Port your registrations to the v2 startup code. Replace `PLATFORM.moduleName` with imports. If you use TypeScript, start with the v2 project's decorator settings.

### Components

- [ ] With conventions, [match the component class to the filename](README.md#class-names). Check that its template and any styles load in the production build.
- [ ] Rename `bind` → `binding`, `unbind` → `unbinding` and `detached` → `detaching`, even with compat. Check [arguments and timing](README.md#component-hooks).
- [ ] If a change handler needs the initial value, call it in `binding()`. Declare `value` with `@bindable` on custom attributes that rely on `valueChanged()`.
- [ ] Replace `@inlineView` with a `template` on `@customElement`. If you use [`@noView`](README.md#view-decorators), keep the compat import or use `template: null`.

### Data Binding

- [ ] Replace `.one-way` with `.to-view`, even with compat.
- [ ] **With compat**, check the arguments of [`.call`](README.md#binding-commands) now. You can keep `.delegate` and import `computedFrom` from `@aurelia/compat-v1`.
- [ ] **Without compat, or before removing it**, replace `.delegate` with `.trigger` and `.call` with `.bind` and a lambda. A remaining `.delegate` can stop the application with AUR0713 (AUR0009 on RC.2). Retest the [default action](README.md#event) on links, checkboxes and forms.
- [ ] If you remove `@computedFrom`, change each dependency and check the result in the view.

### Routing

- [ ] Register `RouterConfiguration` and replace `<router-view>` with `<au-viewport>`. Move the routes from `configureRouter` to [`static routes`](README.md#migration-workflow) or [`@route`](#router-and-navigation).
- [ ] For routed pages, move `canActivate` → `canLoad`, `activate` → `loading`, `canDeactivate` → `canUnload` and `deactivate` → `unloading`. In `<au-compose>`, keep `activate(model)`.
- [ ] Replace `router.navigate()` and `router.navigateToRoute()` with [`load()`](#navigating). Use `IContextRouter` in a page or layout and `IRouter` at the root or in a service. Check relative paths: a sibling of a page is `../sibling`.
- [ ] Replace `route-href` with [`load="route: ...; params.bind: ..."`](#links-to-named-routes). Give a route an explicit `id` if you refer to it by a name other than its first path. Check the RC.2 exceptions before copying the 2.0.0 examples.
- [ ] Follow a link, reload its address and try Back. Check which page opens and which parameter values it receives. If a guard refuses navigation, check the page you stay on.

### Dependency Injection

- [ ] Replace `@autoinject`. For callers that pass dependencies to `new`, keep the constructor and specify `static inject` or `@inject` with the keys. For classes Aurelia constructs, you can use `resolve()` in a field.
- [ ] Check registrations and resolvers. Verify which consumers share an instance and which need a fresh one. You don't need a new interface token for every service.

### Logging

- [ ] If you use `LogManager`, register `LoggerConfiguration` and inject `ILogger`. Convert custom appenders to sinks and check which messages reach their destination in production.

### Templates and Features

- [ ] Check the resources your templates use, including converters and binding behaviors. The [v2 example](#component-structure) uses `<import>`; a new CSS file and removal of the outer `<template>` are not migration requirements.
- [ ] Replace `<compose>` with [`<au-compose>`](README.md#compose). Check the component and the model it receives.
- [ ] Replace `replaceable` and `replace-part` with `<au-slot>` and `au-slot`. Outside shadow DOM, [replace `<slot>`](README.md#slots) too. Keep native slots inside shadow DOM.

### Testing

- [ ] Update the [test setup](../testing/README.md#how-do-i-set-up-my-test-environment) and run the component and integration tests for the feature you ported.
- [ ] If the form changes selection inside [`with`](README.md#another-object-for-with), switch from A to B and edit B. Check B's new value and A's original value in the saved data.
- [ ] Try invalid input in a [nested field](README.md#validation-rules-for-nested-objects). A rule that rejects the object might not run for that field.

### Advanced Features

[Shadow DOM, custom attribute patterns, `processContent` and `@watch`](#whats-new-in-aurelia-2) are separate choices. You can also keep your current approach to state management if it works with the migrated application.

---

## Conclusion

Repeat the same task on the production build with test data. Open a saved link, try invalid input, then make a valid edit and reopen the record. Compare the result with your v1 build. If the wrong record changed or an essential plugin still has no working replacement, keep the v1 build in service while you investigate.
