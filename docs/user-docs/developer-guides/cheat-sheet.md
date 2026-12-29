# Cheat Sheet

{% hint style="info" %}
**Bundler note:** These examples import '.html' files as raw strings (showing '?raw' for Vite). Configure your bundler as described in [Importing external HTML templates with bundlers](../components/components.md#importing-external-html-templates-with-bundlers) so the imports resolve to strings on Webpack, Parcel, etc.
{% endhint %}

## Cheat Sheet

A quick reference for different aspects of Aurelia with minimal explanation.

### Migration quick reference

| Concern | Aurelia 1 idiom | Aurelia 2 equivalent | Notes |
| --- | --- | --- | --- |
| Bootstrapping | `aurelia.use.standardConfiguration().feature(...).start().then(() => aurelia.setRoot())` | `Aurelia.register(...).app(AppRoot).start()` | The `aurelia` package already registers `StandardConfiguration` plus a `BrowserPlatform`-backed `IPlatform`. Call `app()` with a component type or `{ host, component }`. |
| Router | `<router-view>` + `configureRouter` | `<au-viewport>` + `static routes`/`@route` + `RouterConfiguration` | Router resources (viewport element, `load`/`href` attributes) live in `@aurelia/router`. Route lifecycle hooks are instance methods (`canLoad`, `loading`, `canUnload`, `unloading`). |
| Compose | `<compose view-model="'./path'" ...>` | `<au-compose component.bind="ImportedType">` or `<au-compose template.bind="htmlString">` | String-based module IDs and `PLATFORM.moduleName` are gone. Import classes directly or bind a promise such as `import('./module').then(m => m.MyComponent)`. |
| Task queue | `TaskQueue` from `aurelia-task-queue` | `queueTask` + `queueAsyncTask` + `queueRecurringTask` + `runTasks` | `runTasks` doesn't run a recurring task before its interval has passed, and doesn't stop it from running in the next interval |
| Compatibility gap | `.delegate`, `.call`, `BindingEngine`, `@computedFrom` | `Aurelia.register(compatRegistration)` | `compatRegistration` turns on `.delegate`, `.call`, and the names `view-model` and `view` for `<au-compose>`. `BindingEngine` and `computedFrom` are imports from `@aurelia/compat-v1`. AU1 templates still need some changes: see [Migrating to Aurelia 2](migrating-to-aurelia-2/README.md). |

## Bootstrapping

### Simple

**src/main.ts**

```typescript
import { Aurelia } from 'aurelia';
import { AppRoot } from './app-root';

const app = new Aurelia();
await app.app({
  component: AppRoot,
  host: document.querySelector('app-root'),
}).start();
```

### Browser without a build step

For plain HTML files, CodePen demos, and script-module startup examples, use [Run Aurelia in the browser without a build step](../getting-started/browser-no-build.md). That page is the canonical place for CDN URLs, version pinning, plugin registration, `CustomElement.define(...)`, and `enhance(...)` examples.

### Multi-root

Note: the sample below mainly demonstrates stopping an existing instance of Aurelia and starting a new one with a different root and host. Do not consider this a complete example of a proper way to separate a private app root from public view, which is a topic of its own.

**src/main.ts**

```typescript
import { Aurelia } from 'aurelia';
import { LoginWall } from './login-wall';

const app = new Aurelia();
await app.app({
  component: LoginWall,
  host: document.querySelector('login-wall'),
}).start();
```

**src/login-wall.ts**

```typescript
import { Aurelia, IAurelia, resolve } from 'aurelia';
import { AppRoot } from './app-root';

export class LoginWall {
  private readonly aurelia = resolve(IAurelia);

  async login() {
    await this.aurelia.stop();

    const newApp = new Aurelia();
    await newApp.app({
      component: AppRoot,
      host: document.querySelector('app-root'),
    }).start();
  }
}
```

### Advanced (low-level)

When you need more control over the wireup and/or want to override some of the defaults wrapped by the 'aurelia' package and/or maximize tree-shaking of unused parts of the framework:

```typescript
import { DI, Registration } from '@aurelia/kernel';
import { ExpressionParser } from '@aurelia/expression-parser';
import { DirtyChecker } from '@aurelia/runtime';
import {
  RefAttributePattern,
  DotSeparatedAttributePattern,

  DefaultBindingCommand,
  OneTimeBindingCommand,
  FromViewBindingCommand,
  ToViewBindingCommand,
  TwoWayBindingCommand,
  ForBindingCommand,
  RefBindingCommand,
  TriggerBindingCommand,
} from '@aurelia/template-compiler';
import {
  Aurelia,
  IPlatform,

  RuntimeTemplateCompilerImplementation,
  NodeObserverLocator,
  EventModifierRegistration,

  DebounceBindingBehavior,
  OneTimeBindingBehavior,
  If,
  Else,
  Repeat,

  PropertyBindingRenderer,
  IteratorBindingRenderer,
  RefBindingRenderer,
  CustomElementRenderer,
  TemplateControllerRenderer,
  ListenerBindingRenderer,
  TextBindingRenderer,
} from '@aurelia/runtime-html';
import { BrowserPlatform } from '@aurelia/platform-browser';
import { AppRoot } from './app-root';

const container = DI.createContainer();
container.register(
  Registration.instance(IPlatform, BrowserPlatform.getOrCreate(globalThis)),

  // Default framework components
  ExpressionParser,
  RuntimeTemplateCompilerImplementation,
  DirtyChecker,
  NodeObserverLocator,
  EventModifierRegistration, // used by .trigger

  // Commonly used framework resources (only a small selection)
  DebounceBindingBehavior, // &debounce
  OneTimeBindingBehavior, // &oneTime
  If, // if (if.bind)
  Else, // else
  Repeat, // repeat (repeat.for)

  // Aurelia binding syntax
  RefAttributePattern, // ref
  DotSeparatedAttributePattern, // target.command (e.g. value.two-way, if.bind)

  // Commonly used Aurelia binding commands (only a small selection)
  DefaultBindingCommand, // .bind
  OneTimeBindingCommand, // .one-time
  FromViewBindingCommand, // .from-view
  ToViewBindingCommand, // .to-view
  TwoWayBindingCommand, // .two-way
  ForBindingCommand, // .for
  RefBindingCommand, // ref
  TriggerBindingCommand, // .trigger

  // Commonly used Aurelia renderers (only a small selection)
  PropertyBindingRenderer, // .bind, .one-time, .to-view, .from-view, .two-way bindings
  IteratorBindingRenderer, // .for bindings
  RefBindingRenderer, // ref bindings
  CustomElementRenderer, // custom element hydration
  TemplateControllerRenderer, // template controller hydration (if, repeat)
  ListenerBindingRenderer, // .trigger, .capture bindings
  TextBindingRenderer, // ${} text bindings
);

await new Aurelia(container).app({
  component: AppRoot,
  host: document.querySelector('app-root'),
}).start();
```

### AppTask lifecycle hooks and deterministic teardown

```typescript
import { Aurelia, AppTask, IWindow } from 'aurelia';
import { tasksSettled } from '@aurelia/runtime';
import { IRouter, RouterConfiguration } from '@aurelia/router';
import { AppRoot } from './app-root';

const au = new Aurelia();

await au
  .register(
    RouterConfiguration.customize({ historyStrategy: 'push', useUrlFragmentHash: false, activeClass: 'is-active' }),
    AppTask.creating(IWindow, (win) => {
      console.debug('App booting at', win.location.href);
    }),
    AppTask.activated(IRouter, (router) => router.load('/home')),
  )
  .app({ host: document.querySelector('app-root')!, component: AppRoot })
  .start();

await tasksSettled();
await au.stop(true);
```

`AppTask` is implemented in `packages/runtime-html/src/app-task.ts` and exposes the same lifecycle slots that `RouterConfiguration` uses internally. `tasksSettled` waits for all tasks to be run first, so tests can flush work deterministically. `tasksSettled` is exported by `@aurelia/runtime`, not by `aurelia`.

### compat-v1 bridge while migrating

```typescript
import { Aurelia, customElement } from 'aurelia';
import { compatRegistration, BindingEngine, computedFrom } from '@aurelia/compat-v1';
import { AppRoot } from './app-root';

Aurelia
  .register(compatRegistration)
  .app(AppRoot)
  .start();

export class LegacyPanel {
  static inject = [BindingEngine];

  items: unknown[] = [];

  constructor(private readonly engine: BindingEngine) {}

  @computedFrom('items.length')
  get count() {
    return this.items.length;
  }
}

@customElement({
  name: 'legacy-shell',
  template: '<div>\n  <au-compose view-model.bind="childComponent" model.bind="params"></au-compose>\n</div>',
})
export class LegacyShell {}
```

The `compatRegistration` bundle turns on the `.call` binding command, delegate syntax, and the names `view-model` and `view` for `<au-compose>`, so you can port these parts of your Aurelia 1 templates to native Aurelia 2 patterns later. `BindingEngine` and `computedFrom` only need the import. [Migrating to Aurelia 2](migrating-to-aurelia-2/README.md) lists what the package doesn't cover, such as `<compose>` and `<router-view>`.


## Custom elements

### With conventions

```typescript
import { bindable, resolve } from 'aurelia';
import { IHttpClient } from '@aurelia/fetch-client';
export class ProductDetailCustomElement {
  static dependencies = [ImageViewerCustomElement, CurrencyValueConverter];
  static containerless = true;
  @bindable product: Product;
  readonly http: IHttpClient = resolve(IHttpClient);
}
```

### Without conventions

```typescript
import { customElement, bindable, resolve } from 'aurelia';
import { IHttpClient } from '@aurelia/fetch-client';
import template from './product-detail.html?raw';
@customElement({
  name: 'product-detail',
  template,
  dependencies: [ImageViewerCustomElement, CurrencyValueConverter],
  shadowOptions: { mode: 'open' },
})
export class ProductDetail {
  @bindable product: Product;
  readonly http: IHttpClient = resolve(IHttpClient);
}
```

### Vanilla JS

```typescript
import { CustomElement } from 'aurelia';
import { IHttpClient } from '@aurelia/fetch-client';
export const ProductDetail = CustomElement.define({
  name: 'product-detail',
  template: '<div>...</div>',
  dependencies: [ImageViewerCustomElement, CurrencyValueConverter],
  shadowOptions: { mode: 'open' },
  bindables: ['product'],
}, class {
  static inject = [IHttpClient];
  constructor(http) { this.http = http; }
});
```

## Custom attributes

### With conventions

```typescript
import { bindable } from 'aurelia';
export class RippleCustomAttribute {
  @bindable color: string;
}
```

### Without conventions

```typescript
import { bindable, customAttribute } from 'aurelia';
@customAttribute('ripple')
export class Ripple {
  @bindable color: string;
}
```

### Vanilla JS

```typescript
import { CustomAttribute } from 'aurelia';
export const Ripple = CustomAttribute.define({
  name: 'ripple',
  bindables: ['color'],
}, class {

});
```

## Template controllers

### With conventions

```typescript
import { IViewFactory, IRenderLocation, resolve } from 'aurelia';
import type { ISyntheticView } from '@aurelia/runtime-html';
export class NoopTemplateController {
  view: ISyntheticView = resolve(IViewFactory)
    .create()
    .setLocation(resolve(IRenderLocation));
}
```

### Without conventions

```typescript
import { templateController, IViewFactory, IRenderLocation, resolve } from 'aurelia';
import type { ISyntheticView } from '@aurelia/runtime-html';
@templateController('noop')
export class Noop {
  view: ISyntheticView = resolve(IViewFactory)
    .create()
    .setLocation(resolve(IRenderLocation));
}
```

### Vanilla JS

```typescript
import { CustomAttribute, IViewFactory, IRenderLocation } from 'aurelia';
export const Noop = CustomAttribute.define({
  name: 'noop',
  isTemplateController: true,
}, class {
  static inject = [IViewFactory, IRenderLocation];
  constructor(factory, location) {
    this.view = factory.create().setLocation(location);
  }
});
```

## Binding behaviors

### With conventions

```typescript
import { ILogger, resolve } from 'aurelia';
export class LogBindingBehavior {
  constructor(
    readonly logger: ILogger = resolve(ILogger),
  ) {}
  bind(...args) {
    this.logger.debug('bind', ...args);
  }
  unbind(...args) {
    this.logger.debug('unbind', ...args);
  }
}
```

### Without conventions

```typescript
import { ILogger, bindingBehavior, resolve } from 'aurelia';
@bindingBehavior('log')
export class Log {
  constructor(
    readonly logger: ILogger = resolve(ILogger),
  ) {}
  bind(...args) {
    this.logger.debug('bind', ...args);
  }
  unbind(...args) {
    this.logger.debug('unbind', ...args);
  }
}
```

### Vanilla JS

```typescript
import { ILogger, BindingBehavior } from 'aurelia';
export const Log = BindingBehavior.define({
  name: 'log',
}, class {
  static inject = [ILogger];
  constructor(logger) { this.logger = logger; }
  bind(...args) {
    this.logger.debug('bind', ...args);
  }
  unbind(...args) {
    this.logger.debug('unbind', ...args);
  }
});
```

## Value converters

### With conventions

```typescript
export class JsonValueConverter {
  toView(value) {
    return JSON.stringify(value);
  }
}
```

### Without conventions

```typescript
import { valueConverter } from 'aurelia';
@valueConverter('json')
export class Json {
  toView(value) {
    return JSON.stringify(value);
  }
}
```

### Vanilla JS

```typescript
import { ValueConverter } from 'aurelia';
export const Json = ValueConverter.define({
  name: 'json',
}, class {
  toView(value) {
    return JSON.stringify(value);
  }
});
```

## Attribute patterns

```typescript
import { attributePattern, AttrSyntax } from '@aurelia/template-compiler';

@attributePattern({ pattern: '[(PART)]', symbols: '[()]' })
export class BananaInBox {
  '[(PART)]'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'two-way');
  }
}
```

## Binding commands / instruction renderer

## CSS Classes & Styles

```html
<!-- Dynamic classes -->
<div class="base-class" class.bind="dynamicClass">
<div class="nav-item" active.class="isActive">
<div class.bind="isSelected ? 'selected' : 'normal'">

<!-- Dynamic styles -->
<div style.bind="{ color: textColor, fontSize: size + 'px' }">
<div background-color.style="bgColor">
<div style.bind="`width: ${width}px; height: ${height}px`">
```

## Observable Properties

```typescript
import { observable } from '@aurelia/runtime';

export class MyComponent {
  @observable searchText = '';
  @observable selectedItem = null;

  // Automatically called when searchText changes
  searchTextChanged(newValue, oldValue) {
    this.filterItems(newValue);
  }

  // Automatically called when selectedItem changes  
  selectedItemChanged(newItem) {
    if (newItem) {
      this.onItemSelected(newItem);
    }
  }
}
```

## Templating syntax

```html
<!-- Render the 'firstName' and 'lastName' properties interpolated with some static text (reactive) -->
<div>Hello, ${firstName} ${lastName}</div>
<!-- Render the 'bgColor' property as a class name, interpolated with some static text (reactive) -->
<div class="col-md-4 bg-${bgColor}">

<!-- Bind the `someProp` property of the declaring component to the `prop` property of the declared component -->
<my-component prop.bind="someProp">
<!-- prop.bind is shorthand for prop.bind="prop" (when attr value is omitted, the left side of the dot is used as the value) -->
<my-component prop.bind>
<!-- This is another flavor of interpolation but in normal JS syntax, using .bind -->
<div class.bind="`col-md-4 bg-${bgColor}`">
<!-- Conditionally add the 'active' class using explicit class binding -->
<li class.bind="isActive ? 'active' : ''">
<!-- Conditionally add the 'active' class (the cleaner way) -->
<li active.class="isActive">
<!-- Bind to the 'style' attribute (the "old-fashioned" way) -->
<li style="background: ${bg}">
<!-- Bind to the 'style' attribute (the cleaner way) -->
<li background.style="bg">
<!-- Listen to the 'blur' event using a direct event listener on the element -->
<input blur.trigger="onBlur()">
<!-- Listen to the 'click' event using a event listener (also catches clicks on child elements) -->
<button click.trigger="onClick()">
<!-- Directly work with the event using the `$event` magic property -->
<form submit.trigger="$event.preventDefault()">
<!-- Set this html element to the 'nameInput' property on the declaring component -->
<input ref="nameInput">
<!-- Set the component instance of this <my-component> custom element
     to the 'myComponentViewModel' property on the declaring component -->
<my-component component.ref="myComponentViewModel">
<!-- Automatic two-way binding to an input (convention, equivalent to value.two-way) -->
<input value.bind="name">
<!-- Manual two-way binding to an input -->
<input value.to-view="name" change.trigger="handleNameChange($event.target.value)">

<!-- Debounce the notification when input value change for 200ms -->
<input value.bind="name & debounce">
<!-- Debounce the notification when input value change for 500ms -->
<input value.bind="name & debounce:500">
<!-- Throttle the notification when input value change for 200ms -->
<input value.bind="name & throttle">
<!-- Throttle the notification when input value change for 500ms -->
<input value.bind="name & throttle:500">

<!-- Render the 'message' property (non-reactive) -->
<div>${message & oneTime}</div>
<!-- Render the 'message' property (reactive, and also again when the 'update' signal is sent manually) -->
<div>${message & signal:'update'}</div>
<!-- Render the 'timestamp' property formatted by the 'formatDate' ValueConverter -->
<div>${timestamp | formatDate}</div>
```

## Built-in custom attributes & template controllers (AKA directives)

```html
<!-- Conditionally render this nav-link (element is not created and will not exist in DOM if false) -->
<nav-link if.bind="isLoggedIn">
<!-- Conditionally display this nav-link (element is only hidden via CSS if false, and will always be created and exist in DOM) -->
<nav-link show.bind="isLoggedIn">
<!-- Conditionally hide this nav-link (element is only hidden via CSS if true, and will always be created and exist in DOM) -->
<nav-link hide.bind="isAnonymous">
<!-- Conditionally render one thing or the other -->
<p if.bind="product.stockQty > 0">${product.stockQty}</p>
<p else>Out of stock!</p>
<!-- Conditionally render one or more out of several things based on a condition -->
<template switch.bind="status">
  <span case="received">Order received.</span>
  <span case="dispatched">On the way.</span>
  <span case="processing">Processing your order.</span>
  <span case="delivered">Delivered.</span>
</template>
<!-- Render a list of items -->
<div repeat.for="item of items">${item}</div>
<!-- Render something on a different location in the DOM -->
<modal-dialog portal="app-root">
<!-- Project content into the slots (<au-slot>) of a component -->
<my-component>
  <div au-slot="header">Header content</div>
  <div au-slot="footer">Footer content</div>
  <div au-slot>Default slot content</div>
</my-component>
<!-- Create a new binding scope with a specific object -->
<div with.bind="user">
  <p>${firstName} ${lastName}</p>
  <p>${email}</p>
</div>
```


## Lifecycle hooks

### Migrating from v1

* Rename `bind` to `binding`
  * If you had timing issues in `bind` and used the `queueMicroTask` to add some delay (or used `attached` for things that really _should_ be in `bind`), you could try using `bound` instead (and remove the `queueMicroTask`). This hook was added to address some edge cases where you need information that's not yet available in `bind`, such as `from-view` bindings and `ref`s.
  * If you used `CompositionTransaction` in the `bind` hook to await async work, you can remove that and simply return a promise (or use `async`/`await`) in `binding` instead. The promise will be awaited by the framework before rendering the component or binding and of its children.
* Rename `attached` to `attaching`
  * If you had timing issues in `attached` and used `queueMicroTask` or even `queueTask` to add some delay, you can probably remove the `queueMicroTask` / `queueTask` and keep your logic in the `attached` hook. Where `attaching` is the new "called as soon as _this_ thing is added to the DOM", `attached` now runs much later than it did in v1 and guarantees that all child components have been attached as well.
* Rename `unbind` to `unbinding` (there is no `unbound`)
* Rename `detached` to `detaching` (there is no more `detached`)
  * If you _really_ need to run logic _after_ the component is removed from the DOM, use `unbinding` instead.
* If you need the `owningView`, consider the interface shown below: what was "view" in v1 is now called "controller", and what was called "owningView" in v1 is now called "parentController" (or simply parent in this case). You can inject it via DI using `resolve(IController)`, therefore it's no longer passed-in as an argument to `created`.

### The view model interfaces

You can import and implement these in your components as a type-checking aid, but this is optional. All of their methods are optional too.

```typescript
interface ICustomElementViewModel {
  hydrating(controller: IContextualCustomElementController): void;
  hydrated(controller: ICompiledCustomElementController): void;
  created(controller: ICustomElementController): void;

  binding(initiator: IHydratedController, parent: IHydratedController | null): void | Promise<void>;
  bound(initiator: IHydratedController, parent: IHydratedController | null): void | Promise<void>;
  attaching(initiator: IHydratedController, parent: IHydratedController | null): void | Promise<void>;
  attached(initiator: IHydratedController): void | Promise<void>;

  detaching(initiator: IHydratedController, parent: IHydratedController | null): void | Promise<void>;
  unbinding(initiator: IHydratedController, parent: IHydratedController | null): void | Promise<void>;

  dispose(): void;

  accept(visitor: ControllerVisitor): void | true;
}

interface ICustomAttributeViewModel {
  link(
    controller: IHydratableController,
    childController: ICustomAttributeController,
    target: INode,
    instruction: IInstruction): void;
  created(controller: ICustomAttributeController): void;

  binding(initiator: IHydratedController, parent: IHydratedController): void | Promise<void>;
  bound(initiator: IHydratedController, parent: IHydratedController): void | Promise<void>;
  attaching(initiator: IHydratedController, parent: IHydratedController): void | Promise<void>;
  attached(initiator: IHydratedController): void | Promise<void>;

  detaching(initiator: IHydratedController, parent: IHydratedController): void | Promise<void>;
  unbinding(initiator: IHydratedController, parent: IHydratedController): void | Promise<void>;

  dispose(): void;

  accept(visitor: ControllerVisitor): void | true;
}

interface IRouteViewModel extends ICustomElementViewModel {
  canLoad(
    params: Params,
    next: RouteNode,
    current: RouteNode | null): boolean | NavigationInstruction | NavigationInstruction[] | Promise<boolean | NavigationInstruction | NavigationInstruction[]>;
  loading(
    params: Params,
    next: RouteNode,
    current: RouteNode | null): void | Promise<void>;
  loaded(
    params: Params,
    next: RouteNode,
    current: RouteNode | null): void | Promise<void>;
  canUnload(
    next: RouteNode | null,
    current: RouteNode): boolean | Promise<boolean>;
  unloading(
    next: RouteNode | null,
    current: RouteNode): void | Promise<void>;
}
```

## Dependency Injection

### Migrating from v1

Most stuff from v1 will still work as-is, but we do recommend that you consider using `DI.createInterface` liberally to create injection tokens, both within your app as well as when authoring plugins.

Consumers can pass these to `resolve(...)`, `.get(...)`, or `static inject = [...]`.

The benefit of `resolve(...)` is that it also works in Vanilla JS and natively in browsers (without any tooling).

It is, therefore, generally the more forward-compatible and consumer-friendly option.

### Creating an interface

Note: this is an "injection token" that is used as a plain value (also in VanillaJS)

#### Strongly-typed with default

Useful when you want the token and don't need to write the interface yourself.

```typescript
import { DI } from 'aurelia';

export class ApiClient {
  async getProducts(filter) { /* ... */ }
}
export interface IApiClient extends ApiClient {}
export const IApiClient = DI.createInterface<IApiClient>('IApiClient', x => x.singleton(ApiClient));
```

#### No default (more loosely coupled)

```typescript
import { DI, Registration } from 'aurelia';

export interface IApiClient {
  getProducts(filter): Promise<Product[]>;
}
export const IApiClient = DI.createInterface<IApiClient>('IApiClient');

// Needs to be explicitly registered with the container when no default is provided
container.register(Registration.singleton(IApiClient, ApiClient));
```

### Injecting an interface

```typescript
import { resolve } from 'aurelia';

export class MyComponent {
  private api: IApiClient = resolve(IApiClient);
}
```

### Registration types

#### Creating resolvers explicitly

This is more loosely coupled (keys can be declared independently of their implementations) but results in more boilerplate. More typical for plugins that want to allow effective tree-shaking, and less typical in apps.

These can be provided directly to e.g. `au.register(dep1, dep2)` as global dependencies (available in all components) or to the `static dependencies = [dep1, dep2]` of components as local dependencies. The component's child components can `resolve()` these, but the component itself can't, because its fields and constructor run first. It can call `get()` on its container (`resolve(IContainer)`) in a lifecycle hook, such as `binding`.

```typescript
Registration.singleton(key, SomeClass); // Single container-wide instance
Registration.transient(key, SomeClass); // New instance per injection
Registration.callback(key, (container) => /* some factory fn */); // Callback invoked each time
Registration.cachedCallback(key, (container) => /* some factory fn */); // Callback invoked only once and then cached
Registration.aliasTo(originalKey, aliasKey);
Registration.instance(key, someInstance);
```

#### Decorating classes

```typescript
import { singleton, transient } from 'aurelia';

// Registers in the root container
@singleton
export class SomeClass {}

// Registers in the requesting container
@singleton({ scoped: true })
export class SomeClass {}

@transient
export class SomeClass {}
```

### Customizing injection

```typescript
import { all, IWindow, lazy, newInstanceOf, optional, resolve } from 'aurelia';

export class MyLogger {
  // Resolve all dependencies associated with a key (zero to many)
  private sinks: ISink[] = resolve(all(ISink));
}

export class MyComponent {
  // Resolve a factory function that returns the dependency when called
  private getFoo: () => IFoo = resolve(lazy(IFoo));

  doStuff() {
    const foo = this.getFoo();
  }
}

export class MyComponent {
  // Use class properties with default values instead of constructor parameters
  private name: string = 'my-component';
}

export class MyComponent {
  // Yield undefined (instead of throwing) if no registration exists
  private foo: IFoo = resolve(optional(IFoo));
}

export class MyComponent {
  // Explicitly create a new instance, even if the key is already registered as a singleton
  private foo: IFoo = resolve(newInstanceOf(IFoo));
}

// Extend Window type for custom added properties or e.g. third party libraries like Redux DevTools which do so, yet inject the actual window object
export interface IReduxDevTools extends Window {
  devToolsExtension?: DevToolsExtension;
  __REDUX_DEVTOOLS_EXTENSION__?: DevToolsExtension;
}

export class MyComponent {
  // Note that the type itself is not responsible for resolving the proper key but `resolve(IWindow)`
  private window: IReduxDevTools = resolve(IWindow);
}
```

### Using lifecycle hooks in a non-blocking fashion but keeping things awaitable

#### Example that blocks rendering (but is simplest to develop)

```html
<div>${data}</div>
```

```typescript
export class MyComponent {
  data: any;

  async loading(params) {
    this.data = await loadData(params.id);
  }
}
```

#### Example that does not block rendering and avoids race conditions (without task queue)

```html
<div if.bind="loadDataPromise">Loading...</div>
<div else>...</div>
```

```typescript
export class MyComponent {
  data: any;
  loadDataPromise: Promise<void> | null = null;

  loading(params) {
    this.loadDataPromise = loadData(params.id).then(data => {
      this.data = data;
    }).finally(() => {
      this.loadDataPromise = null;
    });
  }
  unloading() {
    return this.loadDataPromise;
  }
}
```

#### Example that does not block rendering and avoids race conditions (_with_ task queue)

```html
<div if.bind="loadDataTask">Loading...</div>
<div else>...</div>
```

```typescript
import { resolve } from '@aurelia/kernel';
import { queueAsyncTask, runTasks } from '@aurelia/runtime';
import { IPlatform } from '@aurelia/runtime-html';

export class MyComponent {
  private readonly platform = resolve(IPlatform);

  data: any;
  loadDataTask: any = null;

  loading(params) {
    this.loadDataTask = queueAsyncTask(async () => {
      this.data = await loadData(params.id);
      this.loadDataTask = null;
    });
  }
}
```

**Apply the practices above consistently, and you'll reap the benefits**:

```typescript
import { resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { IPlatform } from '@aurelia/runtime-html';

// Await all pending tasks (useful in unit, integration and e2e tests)
// This includes `loadDataTask`, but not `loadDataPromise`, which is an ordinary promise
await tasksSettled();
```

## Router & Navigation

### Route Configuration

```typescript
import { resolve } from '@aurelia/kernel';
import { IRouter, route } from '@aurelia/router';

@route({
  routes: [
    { path: '', component: () => import('./home'), title: 'Home' },
    { path: 'products', component: () => import('./products'), title: 'Products' },
    { id: 'product', path: 'products/:id', component: () => import('./product-detail'), title: 'Product' },
    { path: 'about', component: () => import('./about'), title: 'About' },
  ]
})
export class AppRoot {
  constructor(private router: IRouter = resolve(IRouter)) {}
}
```

### Navigation

```typescript
import { resolve } from '@aurelia/kernel';
import { IContextRouter } from '@aurelia/router';

export class MyComponent {
  private readonly router = resolve(IContextRouter);

  // Navigate to a path; a leading slash starts at the root of the application
  goToProduct(id: string) {
    return this.router.load(`/products/${id}`);
  }

  // Navigate with a query string
  goToProductWithQuery(id: string) {
    return this.router.load(`/products/${id}`, { queryParams: { tab: 'reviews' } });
  }

  // Navigate by route id; params fill the parameters of its route path
  goToProductByRoute(id: string) {
    return this.router.load({ route: 'product', params: { id } });
  }

  // Check if a path is active, read from this component's routing context
  isActive(path: string): boolean {
    return this.router.isActive(path);
  }
}
```

`IContextRouter` is the router of the component that injects it. Relative paths, including the ones passed to `isActive`, start at that component, exactly like a `load` link in its template. A custom element that no route loads, such as a menu that a layout uses in its template, owns nothing. Its links, and an `IContextRouter` that it injects, belong to the routed component that it sits in, or to the root component when there is none. A route id is looked up among the routes of the component that owns the link or the call, then among the routes of each component above it, nearest first.

In a component, inject `IContextRouter`, so that a path in your code means what the same path means in the component's template. `IRouter` is the router of the application. Use it in the root component and in code that belongs to no component, such as a service, and give it paths that start with `/`. `IRouter.isActive` takes the routing context to compare against as its second argument.


### Router Viewports

```html
<!-- Default viewport -->
<au-viewport></au-viewport>

<!-- Named viewport -->
<au-viewport name="sidebar"></au-viewport>

<!-- Multiple viewports -->
<au-viewport name="main"></au-viewport>
<au-viewport name="aside"></au-viewport>
```

### Router Links in Templates

```html
<!-- In the template of AppRoot: a plain value is a path, looked up among the routes of AppRoot -->
<a load="products">Products</a>

<!-- Link by route id with route: and supply the parameters of its route path with params.bind -->
<a load="route: product; params.bind: { id: product.id }">View Product</a>

<!-- Highlight active routes by binding to the 'active' property provided by load -->
<a load="path: products; active.bind: isProductsActive" active.class="isProductsActive">Products</a>
```
Configure `RouterConfiguration.customize({ activeClass: 'active' })` to have the `load` custom attribute toggle that class automatically, or bind `active` inside the `load` value as above for fine-grained control. `path` is the default property of `load`; the third link writes it out because its value binds `active` as well. `load` writes an absolute `href` that includes the base of the application.

A link with the `load` attribute is active while the routes that its target names are shown, with the values that the target has for their parameters. The `href` attribute does not track this: use `load` for a link that shows where the user is.

A path that starts with `/` starts at the root of your application, wherever you write it. Every other path is relative. A relative path starts at the component that owns it, never at the current URL. `products` in the template of `AppRoot` is looked up among the routes of `AppRoot`. Each `../` at the start goes up one level before the lookup begins. If the About page has no child routes, the route next to it is `load="../products"`. When the router reports [AUR3401](error-messages/router/aur3401.md) for a link whose path belongs to a route above, the newer router can suggest the path in a development build, such as `../products`. On RC.2, count the levels yourself.


## Validation

Register `ValidationHtmlConfiguration` from `@aurelia/validation-html` first, as in [Validation](../aurelia-packages/validation/README.md).

### Basic Validation Rules

```typescript
import { resolve } from '@aurelia/kernel';
import { IValidationRules } from '@aurelia/validation';

export class UserForm {
  name: string = '';
  email: string = '';
  age: number = 0;

  private readonly validationRules = resolve(IValidationRules);

  constructor() {
    this.validationRules
      .on(this)
      .ensure('name')
        .required()
        .minLength(2)
        .maxLength(50)
      .ensure('email')
        .required()
        .email()
      .ensure('age')
        .required()
        .min(18)
        .max(120);
  }
}
```

### Validation Controller

```typescript
import { newInstanceForScope, resolve } from '@aurelia/kernel';
import { IValidationController } from '@aurelia/validation-html';

export class UserForm {
  private readonly validationController = resolve(newInstanceForScope(IValidationController));

  async submit() {
    const result = await this.validationController.validate();
    if (result.valid) {
      // Submit form
    }
  }
}
```

### Template Validation Display

```html
<form>
  <input type="text" value.bind="name & validate">
  <div class="error" repeat.for="error of validationController.results" if.bind="!error.valid && error.propertyName === 'name'">
    <span>${error.message}</span>
  </div>

  <button type="submit" click.trigger="submit()">Submit</button>
</form>
```

## Animation

### CSS Animations

```typescript
export class FadeInOut {
  enter(element: Element): void {
    element.classList.add('fade-in');
  }

  leave(element: Element): Promise<void> {
    return new Promise(resolve => {
      element.classList.add('fade-out');
      element.addEventListener('animationend', () => resolve(), { once: true });
    });
  }
}
```

### Web Animations API

```typescript
export class SlideAnimation {
  enter(element: Element): Animation {
    return element.animate([
      { transform: 'translateX(-100%)' },
      { transform: 'translateX(0)' }
    ], {
      duration: 300,
      easing: 'ease-out'
    });
  }

  leave(element: Element): Animation {
    return element.animate([
      { transform: 'translateX(0)' },
      { transform: 'translateX(100%)' }
    ], {
      duration: 300,
      easing: 'ease-in'
    });
  }
}
```

### Router Transition Animations

```typescript
import { resolve } from '@aurelia/kernel';
import { INode } from '@aurelia/runtime-html';

// A component that a route loads. The router waits for both animations
export class Page1 {
  private readonly host = resolve(INode) as HTMLElement;

  attaching() {
    // Transforms have no effect on an inline element
    this.host.style.display = 'block';
    return this.host.animate([
      { transform: 'translateX(100%)' },
      { transform: 'translateX(0)' }
    ], { duration: 300, easing: 'ease-out' }).finished;
  }

  unloading() {
    return this.host.animate([
      { transform: 'translateX(0)' },
      { transform: 'translateX(-100%)' }
    ], { duration: 300, easing: 'ease-in', fill: 'forwards' }).finished;
  }
}
```

### Programmatic Animations

```typescript
export class MyComponent {
  async animateElement() {
    const element = document.querySelector('.my-element');
    await element.animate([
      { opacity: 0, transform: 'scale(0.5)' },
      { opacity: 1, transform: 'scale(1)' }
    ], { duration: 500 }).finished;
  }
}
```

## UI Composition

### au-compose

```html
<!-- Compose with component -->
<au-compose component.bind="MyComponent" model.bind="data"></au-compose>

<!-- Compose with view-model -->
<au-compose component.bind="viewModel" model.bind="data"></au-compose>

<!-- Compose with template -->
<au-compose template.bind="htmlTemplate" component.bind="data"></au-compose>
```

### Programmatic Composition

```html
<au-compose component.bind="component" model.bind="model"></au-compose>
```

```typescript
import { MyDynamicComponent } from './my-dynamic-component';

export class MyComponent {
  component: typeof MyDynamicComponent | null = null;
  model: unknown;

  composeComponent() {
    // Set the model first, so that activate() receives it
    this.model = { data: 'example' };
    this.component = MyDynamicComponent;
  }
}
```

## Synthetic Views

### Creating Synthetic Views

```typescript
import { resolve } from '@aurelia/kernel';
import { templateController, IViewFactory, IRenderLocation } from '@aurelia/runtime-html';
import type { ICustomAttributeController, IHydratedController } from '@aurelia/runtime-html';

// <p my-view>...</p>
@templateController('my-view')
export class MyView {
  readonly $controller!: ICustomAttributeController<this>;

  private view = resolve(IViewFactory)
    .create()
    .setLocation(resolve(IRenderLocation));

  attaching(initiator: IHydratedController) {
    return this.view.activate(initiator, this.$controller, this.$controller.scope);
  }

  detaching(initiator: IHydratedController) {
    return this.view.deactivate(initiator, this.$controller);
  }

  dispose() {
    this.view.dispose();
  }
}
```

### Template Controllers with Synthetic Views

```typescript
import { onResolveAll, resolve } from '@aurelia/kernel';
import { Scope } from '@aurelia/runtime';
import { bindable, templateController, IViewFactory, IRenderLocation } from '@aurelia/runtime-html';
import type { ICustomAttributeController, IHydratedController, ISyntheticView } from '@aurelia/runtime-html';

// <p my-repeat.bind="products">${item.name}</p>
@templateController({ name: 'my-repeat', defaultProperty: 'items' })
export class MyRepeat {
  @bindable items: any[] = [];

  readonly $controller!: ICustomAttributeController<this>;

  private views: ISyntheticView[] = [];
  private readonly viewFactory = resolve(IViewFactory);
  private readonly renderLocation = resolve(IRenderLocation);

  attaching(initiator: IHydratedController) {
    return this.addViews(initiator);
  }

  detaching(initiator: IHydratedController) {
    return this.removeViews(initiator);
  }

  // Called when another array is assigned, not for push()
  itemsChanged() {
    if (this.$controller.isActive) {
      void this.removeViews();
      void this.addViews();
    }
  }

  private addViews(initiator?: IHydratedController) {
    // Create a view for each item
    this.views = this.items.map(() => this.viewFactory.create().setLocation(this.renderLocation));
    return onResolveAll(...this.views.map((view, i) => view.activate(
      initiator ?? view,
      this.$controller,
      Scope.fromParent(this.$controller.scope, { item: this.items[i] }),
    )));
  }

  private removeViews(initiator?: IHydratedController) {
    return onResolveAll(...this.views.map(view => view.deactivate(initiator ?? view, this.$controller)));
  }
}
```

## Shadow DOM & Slots

### Shadow DOM Setup

```typescript
import { customElement } from '@aurelia/runtime-html';

@customElement({
  name: 'my-card',
  template: `
    <div class="card">
      <div class="header">
        <au-slot name="header">Default Header</au-slot>
      </div>
      <div class="content">
        <au-slot>Default Content</au-slot>
      </div>
    </div>
  `,
  shadowOptions: { mode: 'open' }
})
export class MyCard {}
```

### Using Slots

```html
<my-card>
  <div au-slot="header">
    <h2>Custom Header</h2>
  </div>
  <div au-slot>
    <p>Custom content goes here</p>
  </div>
</my-card>
```

### Replaceable Parts

```typescript
import { bindable, customElement } from '@aurelia/runtime-html';

@customElement({
  name: 'data-table',
  template: `
    <table>
      <thead>
        <tr>
          <th repeat.for="column of columns">
            <au-slot name="header">
              \${column.title}
            </au-slot>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr repeat.for="row of rows">
          <td repeat.for="column of columns">
            <au-slot name="cell">
              \${row[column.key]}
            </au-slot>
          </td>
        </tr>
      </tbody>
    </table>
  `
})
export class DataTable {
  @bindable columns: Column[] = [];
  @bindable rows: any[] = [];
}
```

## UI Virtualization

Register `DefaultVirtualizationConfiguration` from `@aurelia/ui-virtualization` first, as in [UI Virtualization](ui-virtualization.md).

### Virtual Repeat

```html
<!-- Basic virtual repeat -->
<div style="height: 500px; overflow: auto;">
  <div virtual-repeat.for="item of items" style="height: 50px;">
    ${item.name}
  </div>
</div>

<!-- Virtual repeat with custom item height -->
<div style="height: 500px; overflow: auto;">
  <div virtual-repeat.for="item of items; item-height: 75" style="height: 75px;">
    <div class="item">${item.name}</div>
  </div>
</div>
```

### Virtual Repeat Configuration

```typescript
export class VirtualList {
  items: any[] = [];
}
```

```html
<!-- The options are fixed values. buffer-size is a multiplier with the default 2 -->
<div style="height: 500px; overflow: auto;">
  <div virtual-repeat.for="item of items; item-height: 60; buffer-size: 3" style="height: 60px;">
    ${item.name}
  </div>
</div>
```

## Testing

### Component Testing

```typescript
import { createFixture } from '@aurelia/testing';
import { MyComponent } from './my-component';

describe('MyComponent', () => {
  it('should render correctly', async () => {
    const { assertText, startPromise, stop } = createFixture(
      '<my-component name.bind="name"></my-component>',
      class App { name = 'Test'; },
      [MyComponent],
    );

    await startPromise;

    assertText('my-component', 'Test');

    await stop(true);
  });
});
```

### Integration Testing

```typescript
import { createFixture } from '@aurelia/testing';
import { IRouter, IRouteContext, RouterConfiguration } from '@aurelia/router';
import { AppRoot } from './app-root';

describe('App Integration', () => {
  it('should navigate between routes', async () => {
    const { container, startPromise, stop } = createFixture(
      '<au-viewport></au-viewport>',
      AppRoot,
      [RouterConfiguration],
    );

    await startPromise;

    // Test navigation
    const router = container.get(IRouter);
    const routeContext = container.get(IRouteContext);
    await router.load('/products');

    expect(router.isActive('/products', routeContext)).toBe(true);

    await stop(true);
  });
});
```

## Internationalization (i18n)

### Basic Setup

Register `I18nConfiguration` from `@aurelia/i18n` with your translations first, as in [Internationalization](../aurelia-packages/internationalization.md).

```typescript
import { resolve } from '@aurelia/kernel';
import { I18N } from '@aurelia/i18n';

export class MyComponent {
  constructor(private i18n: I18N = resolve(I18N)) {}

  created() {
    this.i18n.setLocale('en');
  }
}
```

### Template Usage

```html
<!-- Simple translation -->
<p>${'hello' | t}</p>

<!-- Translation with parameters -->
<p>${'welcome' | t: { name: user.name }}</p>

<!-- Translation with attributes -->
<input type="text" placeholder="${'enter_name' | t}">

<!-- Date/number formatting -->
<p>${date | df}</p>
<p>${amount | nf}</p>
```

### Programmatic Usage

```typescript
import { resolve } from '@aurelia/kernel';
import { I18N } from '@aurelia/i18n';

export class MyComponent {
  constructor(private i18n: I18N = resolve(I18N)) {}

  getTranslation() {
    const message = this.i18n.tr('hello');
    const parameterized = this.i18n.tr('welcome', { name: 'John' });
    return { message, parameterized };
  }

  changeLanguage(locale: string) {
    this.i18n.setLocale(locale);
  }
}
```

## State Management

### Observable State

```typescript
import { observable } from '@aurelia/runtime';

export class AppState {
  @observable user: User | null = null;
  @observable isLoading: boolean = false;
  @observable items: Item[] = [];

  userChanged(newUser: User | null) {
    // React to user changes
    console.log('User changed:', newUser);
  }
}
```

### Store Pattern

```typescript
import { resolve, IEventAggregator } from '@aurelia/kernel';
import { UserService } from './user-service';

export class UserStore {
  private users: User[] = [];

  constructor(
    private eventAggregator: IEventAggregator = resolve(IEventAggregator),
    private userService: UserService = resolve(UserService)
  ) {}

  async loadUsers() {
    this.users = await this.userService.getUsers();
    this.eventAggregator.publish('users:loaded', this.users);
  }

  addUser(user: User) {
    this.users.push(user);
    this.eventAggregator.publish('user:added', user);
  }

  getUsers(): User[] {
    return [...this.users];
  }
}
```

```typescript
import { resolve, IDisposable, IEventAggregator } from '@aurelia/kernel';
import { UserStore } from './user-store';

export class UserList {
  users: User[] = [];
  private subscription: IDisposable;

  constructor(
    private userStore: UserStore = resolve(UserStore),
    private eventAggregator: IEventAggregator = resolve(IEventAggregator)
  ) {}

  binding() {
    this.users = this.userStore.getUsers();
    this.subscription = this.eventAggregator.subscribe('users:loaded', (users: User[]) => {
      this.users = users;
    });
  }

  unbinding() {
    this.subscription.dispose();
  }
}
```

## Dialog & Modal

### Dialog Setup

Register `DialogConfigurationStandard` from `@aurelia/dialog` first, as in [Dialog](../aurelia-packages/dialog.md#installing-the-plugin).

```typescript
import { resolve } from '@aurelia/kernel';
import { IDialogService } from '@aurelia/dialog';

export class MyComponent {
  constructor(private dialogService: IDialogService = resolve(IDialogService)) {}

  async openDialog() {
    const { status, value } = await this.dialogService.open({
      component: () => import('./my-dialog').then(m => m.MyDialog),
      model: { title: 'Confirm Action' }
    }).whenClosed();

    if (status === 'ok') {
      console.log('Dialog result:', value);
    }
  }
}
```

### Dialog Component

```typescript
import { resolve } from '@aurelia/kernel';
import { customElement } from '@aurelia/runtime-html';
import { IDialogController } from '@aurelia/dialog';

@customElement({
  name: 'my-dialog',
  template: `
    <div class="dialog">
      <h2>\${model.title}</h2>
      <p>Are you sure you want to continue?</p>
      <button click.trigger="cancel()">Cancel</button>
      <button click.trigger="confirm()">Confirm</button>
    </div>
  `
})
export class MyDialog {
  model: any;

  constructor(private controller: IDialogController = resolve(IDialogController)) {}

  activate(model: any) {
    this.model = model;
  }

  cancel() {
    this.controller.cancel();
  }

  confirm() {
    this.controller.ok('confirmed');
  }
}
```

## HTTP Client

### Basic Setup

```typescript
import { resolve } from '@aurelia/kernel';
import { IHttpClient } from '@aurelia/fetch-client';

export class ApiService {
  constructor(private http: IHttpClient = resolve(IHttpClient)) {}

  async getUsers(): Promise<User[]> {
    const response = await this.http.fetch('/users');
    return response.json();
  }

  async createUser(user: User): Promise<User> {
    const response = await this.http.fetch('/users', {
      method: 'POST',
      body: JSON.stringify(user),
      headers: { 'Content-Type': 'application/json' }
    });
    return response.json();
  }
}
```

### Service Usage

```typescript
import { resolve } from '@aurelia/kernel';
import { ApiService } from './api-service';

export class UserManager {
  users: User[] = [];

  constructor(private apiService: ApiService = resolve(ApiService)) {}

  async loadUsers() {
    try {
      this.users = await this.apiService.getUsers();
    } catch (error) {
      console.error('Failed to load users:', error);
    }
  }

  async addUser(userData: Partial<User>) {
    try {
      const newUser = await this.apiService.createUser(userData as User);
      this.users.push(newUser);
    } catch (error) {
      console.error('Failed to create user:', error);
    }
  }
}
```

### HTTP Client Configuration

```typescript
import { Aurelia, AppTask } from 'aurelia';
import { IHttpClient } from '@aurelia/fetch-client';
import { AppRoot } from './app-root';

Aurelia.register(
  AppTask.creating(IHttpClient, http => {
    http.configure(config => config
      .useStandardConfiguration()
      .withBaseUrl('/api')
      .withDefaults({
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
      })
      .withInterceptor({
        request(request) {
          console.log('Request:', request);
          return request;
        },
        response(response) {
          console.log('Response:', response);
          return response;
        },
      }));
  }),
).app(AppRoot).start();
```

## Integration (plugins, shared components, etc)

### Migrating from v1

One of the biggest differences compared to Aurelia v1 is the way integrations work.

In v1, you would have a `configure` function like so:

**index.ts** (producer)

```typescript
export function configure(config: FrameworkConfiguration) {
  config.globalResources(['./my-component', './my-component-2']);
}
```

Which would then be consumed as either a `plugin` or a `feature` like so:

**main.ts** (consumer)

#### consumer

```typescript
aurelia.use.plugin('producer');
// or
aurelia.use.feature('./producer');
```

In v2 the string-based conventions are no longer a thing. We use native ES modules now. And there are no more different APIs for resources, plugins and features. Instead, everything is a dependency that can be registered to a container, its behavior may be altered by specific metadata that's added by framework decorators.

The most literal translation from v1 to v2 of the above, would be as follows:

**index.ts** (producer)

```typescript
import { IContainer } from '@aurelia/kernel';
import { MyComponent } from './my-component';
import { MyComponent2 } from './my-component-2';
export const Producer = {
  register(container: IContainer) {
    container.register(MyComponent, MyComponent2);
  },
};
```

**main.ts** (consumer)

#### consumer

```typescript
au.register(Producer);
```

### The `register` method

In Aurelia v2, everything (including the framework itself) is glued together via DI. The concept is largely the same whether you're building a plugin, a shared component or a service class.

The producer (or the `export`ing side) exposes an object with a `register` method, and the consumer (the `import`ing side) passes that object into its `au.register` call (for global registration) or into the `dependencies` array of a custom element (for local registration).

The DI container calls that `register` method and passes itself in as the only argument. The producer can then register resources / components / tasks to that container. Internally, things like resources and tasks have special metadata associated with them which allows the framework to discover and consume them at the appropriate times.

Below are some examples of how integrations can be produced and consumed:

#### 1.1 Simple object literal with a register method

**index.ts** (producer)

```typescript
export const MyPluginConfiguration = {
  register(container: IContainer) {
    container.register(
      ...PluginResources,
      ...PluginComponents,
    );
  },
};
```

**main.ts** (consumer)

```typescript
import { Aurelia } from 'aurelia';

new Aurelia().register(MyPluginConfiguration).app(...).start();
```

#### 1.2 A function that returns an object literal with a register method (to pass in e.g. plugin options)

**index.ts** (producer)

```typescript
function configure(container: IContainer, config: MyPluginConfig) {
  switch (config.storageType) {
    case 'localStorage':
      container.register(LocalStorageProvider);
      break;
    case 'indexedDB':
    default:
      container.register(IndexedDBProvider);
      break;
  }
}
export const MyPluginConfiguration = {
  register(container: IContainer) {
    configure(container, MyPluginConfig.DEFAULT);
  },
  customize(config: MyPluginConfig) {
    return {
      register(container: IContainer) {
        configure(container, config);
      },
    };
  },
};
```

**main.ts** (consumer)

```typescript
import { Aurelia } from 'aurelia';

new Aurelia().register(MyPluginConfiguration).app(...).start();
// OR
new Aurelia().register(MyPluginConfiguration.customize({ storageType: 'localStorage' })).app(...).start();
```

#### 1.3 An interface

**index.ts** (producer)

```typescript
export const IStorageClient = DI.createInterface<IStorageClient>('IStorageClient', x => x.singleton(LocalStorageClient));
```

Interfaces with a default implementation, like this one, and classes do not need to be registered explicitly. They can immediately be injected. The container will "jit register" them the first time they are requested.

#### 1.4 A class (typically a resource)

**index.ts** (producer)

```typescript
import { bindable, customElement } from '@aurelia/runtime-html';

@customElement({ name: 'name-tag', template: `<span>\${name}</span>` })
export class NameTag {
  @bindable name = '';
}
```

**main.ts** (consumer)

To register it as a global resource (available in all components)

```typescript
import { Aurelia } from 'aurelia';

new Aurelia().register(NameTag).app(...).start();
```

OR:

**name-list.ts** (consumer)

To register it as a local resource (available only in that specific custom element)

```typescript
export class NameListCustomElement {
  static dependencies = [NameTag];
}
// OR
@customElement({ ..., dependencies: [NameTag] })
export class NameListCustomElement {}
```

#### 1.5 A (module-like) object with any of the above as its properties

**resources/index.ts** (producer)

```typescript
export * from './my-button';
export * from './my-input';
export * from './my-nav';
```

**main.ts** (consumer)

```typescript
import { Aurelia } from 'aurelia';
import * as GlobalResources from './resources';

new Aurelia().register(GlobalResources).app(...).start();
```
