# Migrating to Aurelia 2

This page is for applications that run on Aurelia 1. If yours already runs on a beta or a release candidate of Aurelia 2, read [Upgrading from a release candidate](from-release-candidates.md) instead.

Aurelia 2 is a complete rewrite of Aurelia that shares many of the same loved and familiar features of Aurelia 1. Understandably, in the spirit of progress, not everything is the same. In this section, we are going to guide you through what has changed and how you can migrate over your Aurelia 1 applications to Aurelia 2.

## MIGRATION WORKFLOW

### Option 1: Quick Start with Compat Package (Recommended for Initial Migration)

The compatibility package keeps some Aurelia 1 syntax working, such as `.delegate`, `.call`, `<au-compose view-model.bind>`, and `@computedFrom`, so you can change it later. It doesn't make an Aurelia 1 application run unchanged. The component hooks, the imports from `aurelia-framework`, the router, and `<compose>` have to change first. Search for `aurelia-framework` to find the imports. [What Aurelia 2 doesn't report](#what-aurelia-2-doesnt-report) shows how to find the rest.

**Step 1: Create a new AU2 project**

Choose the default TypeScript app and npm. Keep the generated `<my-app>` in `index.html`. Use the same version of `@aurelia/compat-v1` as `aurelia`.
```bash
npx makes aurelia new-project
cd new-project
npm install @aurelia/compat-v1
```

**Step 2: Copy your AU1 source files**
- Copy your `src/` directory from your AU1 project
- Copy any custom configuration files (excluding `aurelia_project/`), but keep the `tsconfig.json` of the new project. Aurelia 1 needed `experimentalDecorators: true`. Aurelia 2 doesn't start with that option, because decorators such as `@bindable` fail

**Step 3: Update your main.ts**
```typescript
import { Aurelia } from 'aurelia';
import { compatRegistration } from '@aurelia/compat-v1';
import { App } from './app'; // the root component that you copied

Aurelia
  .register(compatRegistration)
  .app({ host: document.querySelector<HTMLElement>('my-app')!, component: App })
  .start();
```

**Step 4: Update package.json dependencies**
Remove AU1 dependencies and ensure you have the AU2 equivalents:
- Remove: `aurelia-framework`, `aurelia-bootstrapper`, etc., and change every import from them. The common decorators, such as `bindable`, `customElement`, and `inject`, now come from `aurelia`, and `noView`, `computedFrom`, and `BindingEngine` from `@aurelia/compat-v1`. `autoinject` is gone: use [`resolve()`](side-by-side-comparison.md#dependency-injection)
- Add: `aurelia`, `@aurelia/compat-v1`

**What the package doesn't cover**

- **Hooks:** `bind()`, `unbind()`, and `detached()` are never called. [Component hooks](#component-hooks) has the new names.
- **`<compose>`** stays empty. Rename it to `<au-compose>`, and pass a class or the name of a registered component. A path such as `view-model="./user-card"` isn't loaded.
- **The router:** `<router-view>` stays empty, a link with `route-href` has no `href`, and `configureRouter()` is never called.
- **`.call`** passes no named arguments. With `select.call="pick(item)"` and `this.select({ item })`, `pick` receives `undefined`. Write `select.call="pick($event.item)"`.
- **`@inlineView`:** in a project that uses the conventions, as a new project does, the element stays empty, or the application stops with [AUR0757](../error-messages/runtime-html/aur0757.md). Write `@customElement({ name: 'user-card', template: '...' })` instead.
- **`replaceable` and `replace-part`** do nothing, and the content that the parent passes is lost. Use [`<au-slot>`](../../components/shadow-dom-and-slots.md).

The package also brings back the automatic `preventDefault()` of Aurelia 1. Test links, checkboxes, and forms again when you remove the package.

### Option 2: Manual Migration (For New AU2 Features)

If you want to fully embrace AU2 features from the start:

**Step 1: Project Structure**
```
src/
  main.ts          # Entry point (same location as AU1)
  my-app.ts        # Root component (skeleton default)
  my-app.html      # Root template (skeleton default)
  components/      # Your components
  resources/       # Custom elements, attributes, etc.
```

**Step 2: Bootstrapping Migration**

AU1 main.ts:
```typescript
import { Aurelia } from 'aurelia-framework';
import { PLATFORM } from 'aurelia-pal';

export function configure(aurelia: Aurelia): void {
  aurelia.use
    .standardConfiguration()
    .feature(PLATFORM.moduleName('resources/index'));

  aurelia.start().then(() => aurelia.setRoot(PLATFORM.moduleName('app')));
}
```

AU2 main.ts:
```typescript
import { Aurelia } from 'aurelia';
import { MyApp } from './my-app';

Aurelia
  .app(MyApp)
  .start();
```

**Step 3: Router Migration**

AU1 router config:
```typescript
import { Router, RouterConfiguration } from 'aurelia-router';

export class App {
  router: Router;

  configureRouter(config: RouterConfiguration, router: Router): void {
    config.title = 'My App';
    config.map([
      { route: ['', 'home'], name: 'home', moduleId: PLATFORM.moduleName('./home') }
    ]);
    this.router = router;
  }
}
```

AU2 router config:
```typescript
import type { Routeable } from '@aurelia/router';

export class MyApp {
  static routes: Routeable[] = [
    { id: 'home', path: ['', 'home'], component: () => import('./home') }
  ];
}
```

The route `id` takes the place of the AU1 route `name`. Register the router in `main.ts`, with `.register(RouterConfiguration)` before `.app(MyApp)`. `RouterConfiguration` comes from `@aurelia/router`. In the template, `<au-viewport></au-viewport>` takes the place of `<router-view></router-view>`. Without the registration, the viewport stays empty, and nothing is logged.

**Navigation in AU2:**
```typescript
import { resolve } from '@aurelia/kernel';
import { IContextRouter } from '@aurelia/router';

export class MyComponent {
  private readonly router = resolve(IContextRouter);

  async navigateToHome() {
    await this.router.load('/home');
  }
}
```

A string passed to `load()` is a path, never a route id. A path that starts with `/` starts at the root of your application, wherever you write it. To navigate by route id, as `navigateToRoute('home')` did by route name, pass the route id in `route`: `this.router.load({ route: 'home' })`. The route id is looked up among the routes of the component that owns the call, then among the routes of each component above it, nearest first, so `MyComponent` finds the `home` route of `App`.

In a component, inject `IContextRouter`, so that a path in your code means what the same path means in the component's template. `IRouter` is the router of the application. Use it in the root component and in code that belongs to no component, such as a service, and give it paths that start with `/`.

[Navigating](side-by-side-comparison.md#navigating) in the side-by-side comparison maps `router.navigate()`, `navigateToRoute()`, `route-href` and `viewPorts` to Aurelia 2. If your application already runs on an Aurelia 2 release candidate, see [Migrating the router from a release candidate](router-from-release-candidates.md).

### Critical Breaking Changes That Require Code Changes

#### 1. Compose Element - MAJOR BREAKING CHANGE

**AU1 compose:**
```html
<!-- AU1 - used module paths -->
<compose view-model.bind="'./components/user-card'" model.bind="user"></compose>
<compose view.bind="'./templates/user-template.html'" view-model.bind="user"></compose>
```

**AU2 au-compose - DOES NOT WORK WITH MODULE PATHS:**
```html
<!-- AU2 - takes a component class, the name of a registered component, or a template string -->
<au-compose component.bind="userCard" model.bind="user"></au-compose>
<au-compose template.bind="userTemplate" component.bind="user"></au-compose>
```

**Migration Required:**
```typescript
// AU1 - Dynamic module loading with strings
export class MyComponent {
  componentPath = './components/user-card';
}

// AU2 - Use a component class, the name of a registered component, or a template string
import { UserCard } from './components/user-card';

export class MyComponent {
  userCard = UserCard;  // Component class
  // OR
  userTemplate = '<div>${name}</div>';  // Template string
}
```

**To load a component on demand, bind a promise of its class:**
```typescript
import type { Constructable } from '@aurelia/kernel';

const components: Record<string, () => Promise<Constructable>> = {
  'user-card': () => import('./components/user-card').then(m => m.UserCard),
  'admin-panel': () => import('./components/admin-panel').then(m => m.AdminPanel),
};

export class MyComponent {
  component = components['user-card']();

  show(name: string) {
    this.component = components[name]();
  }
}
```

```html
<au-compose component.bind="component"></au-compose>
```

#### 2. Module Loading - No More PLATFORM.moduleName

**AU1:**
```typescript
config.map([
  { route: 'users', moduleId: PLATFORM.moduleName('./pages/users') }
]);
```

**AU2:**
```typescript
static routes: Routeable[] = [
  { path: 'users', component: () => import('./pages/users') }
];
```

**AU1 feature loading:**
```typescript
aurelia.use.feature(PLATFORM.moduleName('resources/index'));
```

**AU2 - Create a resources array to register globally:**
```typescript
// resources/index.ts - AU2 pattern
import { MyCustomElement } from './my-custom-element';
import { MyValueConverter } from './my-value-converter';
import { MyBindingBehavior } from './my-binding-behavior';

export const GlobalResources = [
  MyCustomElement,
  MyValueConverter,
  MyBindingBehavior,
];
```

```typescript
// main.ts
import { Aurelia } from 'aurelia';
import { GlobalResources } from './resources/index';
import { MyApp } from './my-app';

Aurelia
  .register(...GlobalResources)
  .app(MyApp)
  .start();
```

#### 3. Other Critical Changes

1. **Binding commands**: Replace `.delegate` with `.trigger`
2. **Replaceable parts**: Replace with `<au-slot>` elements  
3. **View decorators**: Replace `@noView`/`@inlineView` with `template` property
4. **Event preventDefault**: No longer automatic - use `.trigger:prevent` when needed

## What Aurelia 2 doesn't report

Aurelia 2 ignores hooks, elements, and attributes that it doesn't know, and nothing is logged. Search for the old ones before you start the application for the first time. These are commands for a POSIX shell, so on Windows, run them in Git Bash or WSL:

```bash
# hooks and change handlers
grep -rnE '^\s*((public|protected|private)\s+)?(async\s+)?(created|bind|attached|unbind|detached|canActivate|activate|canDeactivate|deactivate|configureRouter|\w+Changed)\s*\(' src --include='*.ts' --include='*.js'

# elements and attributes
grep -rnE '<(compose|router-view|slot)\b|route-href|replaceable|replace-part|(^|\s)slot\s*=|\.call\s*=' src --include='*.html'
```

### Component hooks

| Aurelia 1 | Aurelia 2 | What is different |
| --- | --- | --- |
| `created(owningView, myView)` | `created(controller)` | It gets the controller of the component. |
| `bind(bindingContext, overrideContext)` | `binding(initiator, parent)` | The parameters are controllers. The old `bindingContext` is `parent.scope.bindingContext`. The bindable properties are set. An element with `ref` in the component's own template isn't available yet: use `bound()` for that. |
| `attached()` | `attached(initiator)` | The name is the same, but it now runs in the children before the parent. If you return a promise, the parent and the start of the application wait for it. |
| `detached()` | `detaching(initiator, parent)` | It runs while the element is still in the document. |
| `unbind()` | `unbinding(initiator, parent)` | It runs after the element has been removed. |
| `canActivate(params, routeConfig, instruction)` | `canLoad(params, next, current)` | |
| `activate(params, routeConfig, instruction)` | `loading(params, next, current)` | This is for components that the router loads. In `<au-compose>`, `activate(model)` keeps its name. |
| `canDeactivate()` | `canUnload(next, current)` | |
| `deactivate()` | `unloading(next, current)` | |

Aurelia 1 didn't wait for an `async bind()` or an `async attached()`. Aurelia 2 does, and a component stays empty until its `binding()` is done. If nothing has to wait for the work, call an async method from the hook without returning its promise.

### Change handlers

Aurelia 1 called `nameChanged()` for the first value if the class had no `bind()` method. Aurelia 2 never does. If you rely on that first call, make it yourself in `binding()`. In a custom attribute, Aurelia 2 only calls `valueChanged()` if `value` is declared with `@bindable`:

```typescript
import { bindable, customAttribute, INode, resolve } from 'aurelia';

@customAttribute('tint')
export class TintCustomAttribute {
  @bindable value = '';
  private readonly host = resolve(INode) as HTMLElement;

  binding() {
    this.valueChanged(this.value);
  }

  valueChanged(newValue: string) {
    this.host.style.color = newValue;
  }
}
```

### Slots

Without shadow DOM, `<slot>` stops the application with [AUR0717](../error-messages/0088-to-0723/aur0717.md). Write `<au-slot>`, and in the parent `au-slot="header"` instead of `slot="header"`. A `slot="header"` that you forget isn't reported. Its content ends up in the default slot, or disappears if there is none.

### Class names

In Aurelia 1, a class got the HTML file next to it, whatever the class was called. In Aurelia 2, the class name has to match the file name: `UserList` or `UserListCustomElement` in `user-list.ts`, next to `user-list.html`. With any other name, the HTML file isn't used and the element stays empty, even if `@customElement('user-list')` is above the class.

### Another object for `with`

In Aurelia 1, everything inside `with.bind="selected"` followed when `selected` changed. In Aurelia 2, some parts [keep the first object](../../templates/with.md#gotchas): the content of an `if` or an `else`, the content for an `<au-slot>`, and in the rows of a `repeat`, everything except the items. An input in one of them shows and changes the wrong object. If `selected` is loaded later, they stay empty. Write the whole path there, such as `selected.name`, or pass the object to a component.

### Validation rules for nested objects

In Aurelia 1, a rule for the class `Address` also ran for a field with `value.bind="person.address.street & validate"`. In Aurelia 2, a field only uses [the rules of the first object in its path](../../aurelia-packages/validation/defining-rules.md#specify-validation-target-using-.on), here `person`. With the rule only on `Address`, the field can look valid even though validating the address itself would fail. Define the rule on `Person` instead:

```typescript
resolve(IValidationRules).on(Person).ensure(p => p.address.street).required();
```

A component that gets the address and has `address.street` in its own template still uses the rules of `Address`.

## COMPAT PACKAGE

[Option 1](#option-1-quick-start-with-compat-package-recommended-for-initial-migration) shows how to install and register `@aurelia/compat-v1`, and what it doesn't cover.

## BREAKING CHANGES

### Event

In v2, `preventDefault` is no longer called by default. This breaking change could show up in unexpected places:
- click events: in v1, clicking on a button inside a form will not submit the form, while it will in v2, as the click event default behavior is no longer prevented
    {% hint style="info" %}
    Even though clicking default behavior is not prevented, form submission without an action will not reload the page as this default behavior is still prevented in v2, so you don't need to add `:prevent` to every button `click`, or form `submit` listener.
    {% endhint %}

- drag events: in v1, implementing drag/drop will have `preventDefault` called automatically, but in v2, they will need to be explicitly called by the application

Sometimes, if it's desirable to call `preventDefault` in an event binding, use `prevent` modifier, like the following example:

```html
<button click.trigger:prevent="doWork()">Submit manually</button>

<div draggable="true" dragstart.trigger="prepareDragdrop()">Drag me</div>
<div dragover.trigger:prevent="true" drop.trigger:prevent="onDrop()">Drop here</div>
```

Read more about modifiers in [event modifier doc here](../../templates/template-syntax/event-binding.md#event-modifiers-enhancing-event-handling)

### Scope selection

In v2, when trying to bind with a non-existent property, the closest boundary scope (scope of the owning custom element) will be selected, instead of the immediate scope of the binding (v1 behavior).

### Internal binding property `observeProperty` has been renamed to `observe`

In v1, if you happen to use `.observeProperty` method from bindings in your application/library, then change it to `observe` instead. The parameters of the signature remain the same.

### Internal binding property `sourceExpression` has been renamed to `ast`

In v1, if you happen to use `.sourceExpression` property from bindings in your application/library, then change it to `ast` instead. The type has changed as well: the expression is a plain object without `evaluate`, `assign`, `bind` and `unbind`. Use `astEvaluate`, `astAssign`, `astBind` and `astUnbind` from `@aurelia/runtime`, and `astVisit` from `@aurelia/expression-parser` instead of `accept`.

### Enhance API changes:

In v1, `enhance` method on an `Aurelia` instance has the signature:

```typescript
class Aurelia {
  ...

  enhance(elementOrConfig: Element | IEnhancementConfig): View;
}
```

In v2, `enhance` method on an `Aurelia` instance has the signature:

```typescript
interface IAurelia {
  ...

  enhance<T extends object>(config: IEnhancementConfig<T>): IAppRoot<T> | Promise<IAppRoot<T>>;
}
```

The config takes `host`, `component`, and an optional `container`. If the enhanced part needs its own resources, pass a container that has them registered: `au.container.createChild().register(MyElement)`. `enhance` returns the application root, or a promise of it. To stop the enhanced part, call `await root.deactivate()`.

### View model ref binding (view-model.ref="...")

In v2, in order to get a reference to the underlying component view model, use `component.ref` instead of view-model.ref
This is to make terminologies consistent as we are moving towards component oriented terms.

### If attribute (if.bind="...")

* The primary property of `If` has been renamed from `condition` to `value`. If you are using `if.bind`, you are not affected. If you are using the multi prop binding syntax, the template looks like this:

```html
<div if="condition.bind: yes">
```

Change it to:

```html
<div if="value.bind: yes">
```

## Binding Engine

* `BindingEngine` has been removed in v2, but can still be imported from `@aurelia/compat-v1` package for ease of migration. The `collectionObserver` method on the compat package of `BindingEngine` is not the same with v1, per the follow comparison:
  v2
  ```ts
  collectionObserver(collection): { subscribe: (callback: (collection, indexMap)) => { dispose(): void } }
  ```
  v1
  ```ts
  collectionObserver(collection): { subscribe: (callback: (collection, splices)) => { dispose(): void } }
  ```

## Binding commands

- `.delegate` command has been removed, use `.trigger` instead. With shadow DOM, even though `.delegate` works, it doesn't feel as natural as `.trigger`, and the performance benefits `.delegate` command used to give when browsers were slow adding many event listeners is no longer as big.
- `.call` command has been removed, use lambda functions instead to create function that preserves the `this` context. Refer to [lambda expression](../../templates/lambda-expressions.md)
- `.one-way` command has been removed, use `.to-view` instead.

## Compose

- `<compose>` has been renamed to `<au-compose>`. The bindable properties of this component have also been changed:
  - viewModel -> component
  - view -> template
  - model remains the same

- Examples migration fix:
  ```html
  v1:
  <compose view.bind="...">
  <compose view-model.bind="...">

  v2:
  <au-compose template.bind="...">
  <au-compose component.bind="...">
  ```

- In Aurelia 2, all bindings are passed through to the underlying custom element
composition, so `component.ref` (`view-model.ref` in v1) no longer means getting a reference to the composer, but the composed view model instead.

Read more about dynamic composition in v2 in this [dynamic composition doc](../../getting-to-know-aurelia/dynamic-composition.md).

## Replaceable & replaceable part

If you are using `replaceable`/`part`/`repaceable-part` combo in your v1 applications, you'll need to replace them with `<au-slot>` elements and `au-slot` attributes.
Refer to the [au slot doc](../../components/shadow-dom-and-slots.md#au-slot) for more information.

## View decorators

When migrating from v1, it is possible to encounter the `@noView` and `@inlineView` decorators. These decorators are no longer available from the core packages in v2. Instead, use the [`template` property](../../components/components.md) of the custom element decorator.

Replace `@inlineView` with that property. `@noView` is still available from the `@aurelia/compat-v1` package.

- Use the `template` property to define the template of a custom element.

  ```typescript
  import { customElement } from 'aurelia';

  @customElement({ name: 'app-loader', template: 'foo-bar' })
  export class AppLoader {
    //...
  }
  ```
- Use the `@noView` decorator to define a custom element without a view.

  ```typescript
  import { customElement } from 'aurelia';
  import { noView } from '@aurelia/compat-v1';

  @noView
  @customElement('loading-indicator')
  export class LoadingIndicator {
    // ...
  }
  ```

## General changes

* Custom attributes are no longer considered to have a binding to the primary bindable when their template usage is with an empty string, like the following examples:
    ```html
    <div my-attr>
    <div my-attr="">
    ```
    Both of the above usages will be considered as "plain" usage, to avoid overriding the defaul value in the custom attribute component instance.
* Templates no longer need to have `<template>` tags as the start and ending tags. Templates can be pure HTML with enhanced Aurelia markup but `<template>` doesn't need to be explicitly defined.
* `PLATFORM.moduleName` is gone. This was to address a limitation in Aurelia 1. Aurelia 2 now works well with all bundlers and does not require the addition of this code to use code splitting or tell the bundler where template code is.
* Better intellisense support for TypeScript applications. Using the new injection interfaces, you can now inject strongly typed Aurelia packages such as Fetch Client, Router or Internationalization. These packages are prefixed with an "I" such as `IHttpClient`, `IRouter` and so on.
* empty binding expressions are automatically inferred based on the target of the binding, like the following example:
    ```html
    <input value.bind>
    <input value.bind="">
    ```
    means:
    ```html
    <input value.bind="value">
    ```
    This is automatically applied to `.bind`/`.one-time`/`.to-view`/`.from-view`/`.two-way`/`.attr` binding commands.
* `@computedFrom` decorator should be imported from `@aurelia/compat-v1` package, though dependencies of getters are tracked automatically via Proxy, it's not necessary to use `@computedFrom` unless an application wants to control how to track.
* During the deactivation of a template, like a custom element, an if, or repeat view etc..., the bindings inside will not react to changes, which could mean that DOM will not be updated during the deactivation cycles. 

## Plugins:

### Web-Components plugin

* Remove automatic `au-` prefix
* Remove auto-conversion of Aurelia element -> WC element. Applications need to explicitly define this. This should make mix-matching & controlling things easier.
