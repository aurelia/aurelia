# Migrating to Aurelia 2

This page is for applications that run on Aurelia 1. If yours already runs on a beta or a release candidate of Aurelia 2, read [Upgrading from a release candidate](from-release-candidates.md) instead.

Before you estimate the whole migration, try one edit your users make. Keep a working build of the Aurelia 1 app, its source and its lockfile. Pick a page you can open from a saved link. Try invalid input, then make a valid edit and check which record was saved.

Port that page in a separate Aurelia 2 project. Include the plugins it depends on. If an essential plugin has no working replacement, find that out before you port the other pages. Account for the shell and shared services once, then use the [migration checklist](side-by-side-comparison.md#migration-checklist) to see which changes apply to the rest of the app.

Two checks are easy to miss: [switch records in a form that uses `with`](#another-object-for-with) and [try invalid input in a nested field](#validation-rules-for-nested-objects). A form can look right and still edit the old record or accept a value that fails validation on the object.

## MIGRATION WORKFLOW

Choose whether to use `@aurelia/compat-v1` based on what you want to postpone. You can use Aurelia 2 features either way.

**Check the version first.** Run `npm view aurelia version`. If it still lists a release candidate, installing `latest` won't give you 2.0.0. Keep `aurelia` and the `@aurelia/*` packages you use on the same version. The [router changes](router-from-release-candidates.md) matter if you're trying the examples on RC.2.

### Option 1: Quick Start with Compat Package (Recommended for Initial Migration)

The compatibility package lets you keep `.delegate`, `.call`, `<au-compose view-model.bind>` and `@computedFrom` while you migrate. Import `computedFrom` from `@aurelia/compat-v1` and [check what your `.call` bindings pass](#binding-commands). It doesn't make an Aurelia 1 application run unchanged. The component hooks, the imports from `aurelia-framework`, the router, and `<compose>` have to change first. Search for `aurelia-framework` to find the imports. [What Aurelia 2 doesn't report](#what-aurelia-2-doesnt-report) shows how to find the rest.

**Step 1: Create a new AU2 project**

Choose the default TypeScript app and npm. Keep the generated `<my-app>` in `index.html`. Use the same version of `@aurelia/compat-v1` as `aurelia`.
```bash
npx makes aurelia new-project
cd new-project
npm install @aurelia/compat-v1
```

**Step 2: Copy your AU1 source files**
- Copy the files you need from your AU1 `src/` directory into the new project. These steps assume you're keeping the root component `App` in `app.ts`. The startup change alone won't make the copied files run. Check [the old hooks and markup](#what-aurelia-2-doesnt-report) before you start the app.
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
- Remove: `aurelia-framework`, `aurelia-bootstrapper`, etc., and change every import from them. The common decorators, such as `bindable`, `customElement`, and `inject`, now come from `aurelia`, and `noView`, `computedFrom`, and `BindingEngine` from `@aurelia/compat-v1`. Replace `@autoinject` with [explicit constructor dependencies or `resolve()`](side-by-side-comparison.md#dependency-injection).
- Add: `aurelia`, `@aurelia/compat-v1`

**What the package doesn't cover**

- **Hooks:** `bind()`, `unbind()`, and `detached()` are never called. [Component hooks](#component-hooks) has the new names.
- **`<compose>`** stays empty. Rename it to `<au-compose>`, and pass a class or the name of a registered component. A path such as `view-model="./user-card"` isn't loaded.
- **The router:** `<router-view>` stays empty, a link with `route-href` has no `href`, and `configureRouter()` is never called.
- **`.call`** passes no named arguments. With `select.call="pick(item)"` and `this.select({ item })`, `pick` receives `undefined`. Write `select.call="pick($event.item)"`.
- **`@inlineView`:** in a project that uses the conventions, as a new project does, the element stays empty, or the application stops with [AUR0757](../error-messages/runtime-html/aur0757.md). Write `@customElement({ name: 'user-card', template: '...' })` instead.
- **`replaceable` and `replace-part`** do nothing, and the content that the parent passes is lost. Use [`<au-slot>`](../../components/shadow-dom-and-slots.md).

The package also brings back the automatic `preventDefault()` of Aurelia 1. Test links, checkboxes, and forms again when you remove the package.

### Option 2: Manual Migration Without Compat

If you don't need the compatibility package, make the [binding changes](#binding-commands) as you port each component. This version keeps the starter's `MyApp` and the `<my-app>` host. If you're keeping `App` from v1, use the explicit host in step 3 above, without the compat registration.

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

AU2 `main.ts` for the starter shell, without the router or global resources:

```typescript
import { Aurelia } from 'aurelia';
import { MyApp } from './my-app';

Aurelia
  .app(MyApp)
  .start();
```

If your app uses the router, install `@aurelia/router` at the same version as `aurelia`. Import `RouterConfiguration` from it and add `.register(RouterConfiguration)` before `.app(MyApp)`. Without that registration, the `<au-viewport>` in this example stays empty. A component that also injects the router can fail to start. For the resources registered by the v1 feature above, see the `GlobalResources` example under **Module Loading** below.

**Step 3: Router Migration**

AU1 router config in `app.ts` (with the app's `home` module):
```typescript
import { PLATFORM } from 'aurelia-pal';
import type { Router, RouterConfiguration } from 'aurelia-router';

export class App {
  router!: Router;

  configureRouter(config: RouterConfiguration, router: Router): void {
    config.title = 'My App';
    config.map([
      { route: ['', 'home'], name: 'home', moduleId: PLATFORM.moduleName('./home') }
    ]);
    this.router = router;
  }
}
```

AU2 router config in `my-app.ts`:
```typescript
import type { Routeable } from '@aurelia/router';

export class MyApp {
  static routes: Routeable[] = [
    { id: 'home', path: ['', 'home'], component: () => import('./home') }
  ];
}
```

The route `id` takes the place of the AU1 route `name`. Here the routes are a static property of `MyApp`; you don't also need a `@route` decorator. In the template, `<au-viewport></au-viewport>` takes the place of `<router-view></router-view>`.

**Navigation in AU2:** The absolute path below works on RC.2 and 2.0.0.
```typescript
import { resolve } from 'aurelia';
import { IContextRouter } from '@aurelia/router';

export class MyComponent {
  private readonly router = resolve(IContextRouter);

  async navigateToHome() {
    await this.router.load('/home');
  }
}
```

**On 2.0.0**, a string passed to `load()` is a path, never a route id. A path that starts with `/` starts at the root of your application. To navigate by route id, as `navigateToRoute('home')` did by route name, use `this.router.load({ route: 'home' })`. The router looks for the id in the routes of the component that owns the call, then in each ancestor, nearest first. Here `MyComponent` finds the `home` route of `MyApp`. **On RC.2**, the object form gives AUR3400. Use `this.router.load('/home')` instead.

In a component, inject `IContextRouter`, so that a path in your code means what the same path means in the component's template. `IRouter` is the router of the application. Use it in the root component and in code that belongs to no component, such as a service, and give it paths that start with `/`.

[Navigating](side-by-side-comparison.md#navigating) in the side-by-side comparison maps `router.navigate()`, `navigateToRoute()`, `route-href` and `viewPorts` to Aurelia 2. If your application already runs on an Aurelia 2 release candidate, see [Migrating the router from a release candidate](router-from-release-candidates.md).

### Critical Breaking Changes That Require Code Changes

#### 1. Compose Element - MAJOR BREAKING CHANGE

**AU1 compose:** Both examples use the same `user` object with a `name` property. The first loads a component by its module path. The second uses a separate HTML view to show the user's name.

```html
<compose view-model.bind="componentPath" model.bind="user"></compose>
<compose view.bind="'./templates/user-template.html'" view-model.bind="user"></compose>
```

**AU2:** Use the component class in the first case and the template string in the second. Neither binding loads a module path.

```html
<au-compose component.bind="userCard" model.bind="user"></au-compose>
<au-compose template.bind="userTemplate" component.bind="user"></au-compose>
```

**AU1 view model:** Keep your existing `user` property in both versions. These excerpts show only the fields that change.

```typescript
export class MyComponent {
  componentPath = './components/user-card';
}
```

**AU2 view model:**

```typescript
import { UserCard } from './components/user-card';

export class MyComponent {
  userCard = UserCard;
  userTemplate = '<div>${name}</div>';
}
```

**To load a component on demand, bind a promise of its class.** This alternative assumes both modules export the named classes and `@aurelia/kernel` is a direct dependency.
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

AU1, inside `configureRouter`:
```typescript
config.map([
  { route: 'users', moduleId: PLATFORM.moduleName('./pages/users') }
]);
```

AU2, inside the root class with the `Routeable` type imported as in step 3:
```typescript
static routes: Routeable[] = [
  { path: 'users', component: () => import('./pages/users') }
];
```

AU1 feature loading, inside `configure`:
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

In `main.ts`, add the registration alongside any plugins, such as the router. This version shows just the resources:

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

Without compat, or before removing it:

1. Replace [`.delegate` and `.call`](#binding-commands).
2. Replace [`@noView`](#view-decorators) with `template: null` in the custom element definition.
3. [Check the default action](#event) on links, checkboxes and forms.

Even with compat, replace `replaceable` and `replace-part` with `<au-slot>`, replace `@inlineView` with a `template` and change `.one-way` to `.to-view`.

## What Aurelia 2 doesn't report

Aurelia 2 ignores some hooks, elements and attributes it doesn't know, and nothing is logged. These searches give you a starting point, not a complete list. Run them before starting the application for the first time. They use a POSIX shell; on Windows, run them in Git Bash or WSL:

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
| `detached()` | `detaching(initiator, parent)` | Usually runs before DOM removal. The router removes a page's element first. For a page's exit animation, use [`unloading`](../../router/routing-lifecycle.md#unloading). |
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

See [how the rule syntax changed](../../aurelia-packages/validation/migration-guide.md#rules-are-defined-differently-using-validationrules). If two buttons need to check different parts of a form, see [Add line or Save order?](../../aurelia-packages/validation/outcome-recipes.md#add-line-or-save-order).

## COMPAT PACKAGE

[Option 1](#option-1-quick-start-with-compat-package-recommended-for-initial-migration) shows how to install and register `@aurelia/compat-v1`, and what it doesn't cover.

## BREAKING CHANGES

### Event

In Aurelia 1 and with `compatRegistration`, a click or drag handler prevents the default action unless it returns `true`. Without compat, returning `false` doesn't prevent it.

- A submit button can now submit the form. If the button shouldn't submit it, use `type="button"` or prevent the click.
- To allow a drop, prevent the default action of `dragover`.

{% hint style="info" %}
Aurelia 2 still prevents the browser from reloading the page when you submit a form without an `action`. That's separate from whether the button triggers a submit event.
{% endhint %}

Use the `prevent` modifier where you need it:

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

- With `@aurelia/compat-v1` registered, you can postpone replacing `.delegate` with `.trigger`. Without it, use `.trigger` and [check the default action](#event).
- Compat also supports `.call`, but check the arguments now. If the component calls `this.select({ item })`, write `select.call="pick($event.item)"`. With `select.call="pick(item)"`, `pick` receives `undefined` in this example. Without compat, use a [lambda expression](../../templates/lambda-expressions.md).
- Replace `.one-way` with `.to-view` even if you use compat.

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

If you use `replaceable`, `part` and `replace-part` in v1, replace them with `<au-slot>` elements and `au-slot` attributes.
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
* Replace `PLATFORM.moduleName` with `import()` for modules you load on demand. Check that the component and its template load in your production build.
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
* If you use `@computedFrom`, import `computedFrom` from `@aurelia/compat-v1` to keep it. Before removing it, check that the view updates when each dependency changes. Aurelia 2 can track reads in getters automatically.
* During the deactivation of a template, like a custom element, an if, or repeat view etc..., the bindings inside will not react to changes, which could mean that DOM will not be updated during the deactivation cycles. 

## Plugins:

### Web-Components plugin

* Remove automatic `au-` prefix
* Remove auto-conversion of Aurelia element -> WC element. Applications need to explicitly define this. This should make mix-matching & controlling things easier.
