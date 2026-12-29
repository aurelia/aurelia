---
description: Bring a plugin from Aurelia 1 or from a release candidate to Aurelia 2.0, find what silently stops working, and check that it works in other people's applications.
---

# For plugin authors

This page helps you bring an existing plugin to Aurelia 2.0. Which part you need depends on the version it works with today:

| Your plugin | Start here |
| --- | --- |
| Works with Aurelia 1 | [Port a plugin from Aurelia 1](#port-a-plugin-from-aurelia-1) |
| Works with a beta or a release candidate of Aurelia 2 | [Update a plugin to 2.0](#update-a-plugin-to-2.0) |
| Doesn't exist yet | [Building plugins](../building-plugins.md) |

## Port a plugin from Aurelia 1

This Aurelia 1 plugin exports a function called `configure`. Its Aurelia 2 counterpart exports an object with a `register` method. The resources in it, such as attributes and value converters, keep most of their code.

The hard part is something else. Aurelia 2 ignores the hooks and settings that it doesn't recognize, and it doesn't report them. So your plugin can load without an error and still do only half of its work. Change the code first, as in the example below. Then go through [what fails silently](#what-fails-silently).

### An example, before and after

This plugin has a tooltip attribute, a value converter, and one option. The position sets a CSS class; your stylesheet places the tooltip. The Aurelia 1 example uses its existing TypeScript decorators and class-name conventions. For Aurelia 2, put the four files in `src/` and use standard decorators, without `experimentalDecorators` or `emitDecoratorMetadata`. Both versions share this class for the option:

```typescript
// tooltip-config.ts
export class TooltipConfig {
  position = 'top';
}
```

{% tabs %}
{% tab title="Aurelia 1" %}
```typescript
// index.ts
import type { FrameworkConfiguration } from 'aurelia-framework';
import { ShortenValueConverter } from './shorten';
import { TooltipCustomAttribute } from './tooltip';
import { TooltipConfig } from './tooltip-config';

export { TooltipConfig };

export function configure(aurelia: FrameworkConfiguration, callback?: (config: TooltipConfig) => void) {
  callback?.(aurelia.container.get(TooltipConfig));
  aurelia.globalResources([TooltipCustomAttribute, ShortenValueConverter]);
}
```

```typescript
// tooltip.ts
import { bindable, inject } from 'aurelia-framework';
import { TooltipConfig } from './tooltip-config';

@inject(Element, TooltipConfig)
export class TooltipCustomAttribute {
  @bindable({ primaryProperty: true }) declare text: string;
  @bindable declare position: string;

  private readonly tip = document.createElement('div');

  constructor(private readonly element: Element, config: TooltipConfig) {
    this.position = config.position;
  }

  textChanged(text: string) {
    this.tip.textContent = text;
  }

  attached() {
    this.element.addEventListener('mouseenter', this.show);
    this.element.addEventListener('mouseleave', this.hide);
  }

  detached() {
    this.hide();
    this.element.removeEventListener('mouseenter', this.show);
    this.element.removeEventListener('mouseleave', this.hide);
  }

  private readonly show = () => {
    this.tip.className = `tooltip tooltip-${this.position}`;
    document.body.appendChild(this.tip);
  };

  private readonly hide = () => this.tip.remove();
}
```

```typescript
// shorten.ts
export class ShortenValueConverter {
  toView(text: string, length = 10) {
    return text.length > length ? `${text.slice(0, length)}…` : text;
  }
}
```
{% endtab %}

{% tab title="Aurelia 2" %}
```typescript
// index.ts
import type { IContainer } from 'aurelia';
import { ShortenValueConverter } from './shorten.js';
import { TooltipCustomAttribute } from './tooltip.js';
import { TooltipConfig } from './tooltip-config.js';

export { TooltipConfig };

function createPlugin(callback?: (config: TooltipConfig) => void) {
  return {
    register(container: IContainer) {
      callback?.(container.get(TooltipConfig));
      return container.register(TooltipCustomAttribute, ShortenValueConverter);
    },
    customize: createPlugin,
  };
}

export const TooltipPlugin = createPlugin();
```

```typescript
// tooltip.ts
import { bindable, customAttribute, INode, resolve } from 'aurelia';
import { TooltipConfig } from './tooltip-config.js';

@customAttribute({ name: 'tooltip', defaultProperty: 'text' })
export class TooltipCustomAttribute {
  @bindable text = '';
  @bindable position = resolve(TooltipConfig).position;

  private readonly element = resolve(INode) as Element;
  private readonly tip = document.createElement('div');

  binding() {
    this.textChanged(this.text);
  }

  textChanged(text: string) {
    this.tip.textContent = text;
  }

  attached() {
    this.element.addEventListener('mouseenter', this.show);
    this.element.addEventListener('mouseleave', this.hide);
  }

  detaching() {
    this.hide();
    this.element.removeEventListener('mouseenter', this.show);
    this.element.removeEventListener('mouseleave', this.hide);
  }

  private readonly show = () => {
    this.tip.className = `tooltip tooltip-${this.position}`;
    document.body.appendChild(this.tip);
  };

  private readonly hide = () => this.tip.remove();
}
```

```typescript
// shorten.ts
import { valueConverter } from 'aurelia';

@valueConverter('shorten')
export class ShortenValueConverter {
  toView(text: string, length = 10) {
    return text.length > length ? `${text.slice(0, length)}…` : text;
  }
}
```
{% endtab %}
{% endtabs %}

An application used the old plugin with `aurelia.use.plugin('aurelia-tooltip', config => { ... })`. Select the **Aurelia 2** tab to see how `TooltipPlugin` is defined. In the Aurelia 2 app, register it before startup. Replace `aurelia2-tooltip` with the name of the package you built and installed:

```typescript
import { Aurelia } from 'aurelia';
import { TooltipPlugin } from 'aurelia2-tooltip';
import { MyApp } from './my-app';

Aurelia
  .register(TooltipPlugin.customize(config => { config.position = 'bottom'; }))
  .app(MyApp)
  .start();
```

Set `help` to `'Save item changes'` in `MyApp`. Use the same template in both versions:

```html
<button tooltip.bind="help">Save</button>
<button tooltip="text.bind: help; position: left">Left</button>
<p>${help | shorten:9}</p>
```

Hover over Save and inspect the tooltip. Its class is `tooltip-bottom` with the option above and `tooltip-top` without it. On the second button, `position: left` overrides the option: look for `tooltip-left`. The converter shows `Save item…`.

What changed in the code:

- **The plugin imports Aurelia APIs from `'aurelia'`.** The test below also needs `@aurelia/runtime`.
- **Export a registry instead of `configure`.** `register` gets the container, and `customize` takes the callback for the options. The registration and the attribute get the same `TooltipConfig` instance from the application container.
- **`globalResources(...)` becomes `container.register(...)`.** Pass the classes. If your plugin passes paths with `PLATFORM.moduleName`, import the classes instead.
- **Each resource has a decorator,** such as `@valueConverter('shorten')`. In Aurelia 1, the name of the class was enough.
- **`Element` becomes `INode`.** This example uses `resolve()` in fields. If callers use `new`, you can [keep the constructor](side-by-side-comparison.md#dependency-injection).
- **`primaryProperty: true` becomes `defaultProperty: 'text'`,** and it's set on the attribute.
- **`detached()` becomes `detaching()`.**
- **`binding()` calls `textChanged()`,** because Aurelia 2 doesn't do that for the first value.

If the Aurelia 2 port still uses `experimentalDecorators`, it can fail while it loads: `Cannot read properties of undefined (reading 'addInitializer')`.

### What fails silently

Some of these mistakes give no warning even in development. Others are type errors, or fail when the application uses the resource. Check the types and run the plugin in an application.

**In the plugin's entry point:**

| If this is still there | What happens |
| --- | --- |
| `export function configure`, and the application registers your module | The function never runs, so every option keeps its default. Only the resources exported by the module are registered |
| A callback next to the plugin: `register(TooltipPlugin, config => { ... })` | It's ignored. Options go into `customize()` |
| `register` returns a promise | Nothing waits for it. Put the work into `AppTask.creating`, which the application waits for |
| A listener for the `aurelia-composed` event | The event never fires. Use `AppTask.activated` |

**In attributes and elements:**

| If this is still there | What happens |
| --- | --- |
| `bind()`, `unbind()`, or `detached()` | They never run, so your listeners and timers stay after the element is gone. Write `binding()`, `unbinding()`, and `detaching()`. `binding(initiator, parent)` receives controllers. When there's a parent, its binding context is `parent.scope.bindingContext` |
| A change handler that expects the first value | The value is missing until it first changes. Call the handler in `binding()` |
| `valueChanged()` in an attribute without any `@bindable` | It never runs, not even for later changes. Declare `@bindable value` |
| `@bindable({ primaryProperty: true })` | `tooltip="Save"` sets a property called `value`, not `text` |
| `@bindable({ defaultBindingMode, changeHandler, defaultValue })` | All three are ignored. Write `mode` and `callback`, and initialize the property |
| A resource that the application hasn't registered | An attribute does nothing. An element stays empty. Value converters, binding behaviors, and binding commands fail with an error |
| `@inject` with the class of another attribute, or of the element that your attribute is on | You get a new object, not the one on the page. In `binding()`, use `CustomAttribute.closest(element, 'name')?.viewModel` or `CustomElement.for(element).viewModel` |
| `if (element.au)` | It's never true. Use `CustomElement.for(element, { optional: true })`, or `CustomAttribute.for(element, 'name')` for an attribute |
| `<compose>` in a template | Nothing appears. Write `<au-compose component.bind="...">` |
| `<require>` or `<import>` in a template string the build didn't preprocess | The elements from it stay empty. List the classes in the component's `dependencies` |

**Everywhere else:**

| If this is still there | What happens |
| --- | --- |
| `EventAggregator` as the key for injection | Your plugin and an application that injects `IEventAggregator` get different objects. Inject `IEventAggregator` in both. It has the same methods |
| A binding behavior with `bind(binding, scope)` | The order is `bind(scope, binding)` now, so your code uses the wrong object |

### Test what an application does

Test the attribute as an application uses it. Set an option that isn't the default, check the first value, change it and remove the element.

Put this file in `test/`, alongside the `src/` directory. Add Vitest, jsdom, `@aurelia/testing`, `@aurelia/platform-browser` and `@aurelia/runtime` as development dependencies. Match the Aurelia versions to the one you're testing. The test imports `tasksSettled` directly; that alone doesn't make `@aurelia/runtime` a peer of the published plugin.

Use the [Vitest setup](../testing/overview.md#mocha-vitest-setup) in `setupFiles` and set `environment: 'jsdom'`. If your project already sets up the Aurelia test platform, keep that setup.

```typescript
// tooltip.test.ts
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';
import { expect, it } from 'vitest';
import { TooltipPlugin } from '../src';

it('shows the tooltip as configured, and removes it with its element', async () => {
  const fixture = await createFixture(
    '<button if.bind="open" tooltip.bind="help">Save</button>',
    class { open = true; help = 'Save'; },
    [TooltipPlugin.customize(config => { config.position = 'bottom'; })],
  ).started;

  try {
    const { component, getBy } = fixture;
    getBy('button').dispatchEvent(new MouseEvent('mouseenter'));
    const tooltip = document.querySelector('.tooltip-bottom');
    expect(tooltip?.textContent).toBe('Save');

    component.help = 'Saved';
    expect(tooltip?.textContent).toBe('Saved');

    component.open = false;
    await tasksSettled();
    expect(document.querySelector('.tooltip')).toBeNull();
  } finally {
    await fixture.stop(true);
  }
});
```

Which line fails if you forget to rename `detached()`? And which one if `binding()` is missing? The last `expect` catches the old `detached()`, because the tooltip stays. The first catches the missing `binding()`, because the tooltip is empty. It also fails if the options get lost.

Run `npx vitest run test/tooltip.test.ts` to check this port separately from any starter tests. This test covers the attribute, not the converter. Check both again in an application that installs the packed plugin.

### What was renamed or replaced

These are easier. TypeScript reports each missing import, and the methods fail when called. In a JavaScript plugin, a missing import may only show up when an application is built with it.

| Aurelia 1 | Aurelia 2 |
| --- | --- |
| `container.registerInstance(Key, value)` | `container.register(Registration.instance(Key, value))` |
| `bindingMode.twoWay` | `BindingMode.twoWay` |
| `LogManager.getLogger('tooltip')` | `resolve(ILogger).scopeTo('tooltip')` in a class field. At module level, it throws |
| `TaskQueue` | `queueTask(callback)` queues a synchronous callback. To read the DOM after a change, import `tasksSettled` from `@aurelia/runtime` and `await tasksSettled()`. It waits for Aurelia's task queue, not arbitrary asynchronous work |
| `ObserverLocator`, `BindingEngine` | `IObserverLocator`. A subscriber is an object, not a function, with a `handleChange` method, or `handleCollectionChange` for an array |
| `BoundViewFactory` and `ViewSlot` | `IViewFactory` and `IRenderLocation`, as in [this template controller](../../getting-to-know-aurelia/template-controllers.md) |
| `TemplatingEngine.enhance()` | [`resolve(IAurelia).enhance()`](../../getting-to-know-aurelia/enhance.md). The static `Aurelia.enhance()` doesn't know the application's resources |
| `element.au.controller.viewModel` | `CustomElement.for(element).viewModel` |
| `config.postTask()` | [`AppTask.creating`](../building-plugins.md#working-with-app-tasks). Both run before the root component is created |

For the rest of your code, the pages for applications have the details: [Migrating to Aurelia 2](README.md) and the [side-by-side comparison](side-by-side-comparison.md).

## Update a plugin to 2.0

These changes are for 2.0.0, not RC.2. [Check which version you're installing](from-release-candidates.md) before trying the replacements. Compile the plugin and check the types it exposes, especially if it calls the template compiler or `preprocess()` or reads router instructions. Run your tests on each version you support.

| If your plugin… | In 2.0 |
| --- | --- |
| has components in a `repeat` or a `with` that is inside an `if` or a `switch` | A reopened form can retain state from another record. A cached `with` can keep its components. A `repeat` keeps a row for the same item at the same position, not just the same id. For a retained component, `binding()` and `attached()` run again, not the constructor or `created()` |
| has a base class with `@watch` | Every subclass inherits it. If you repeated the `@watch` in a subclass, both methods run. If a subclass overrides the method, the one in the base class still runs, unless `@watch` is on the class and names the method: `@watch('value', 'onValue')`. A bindable already calls `valueChanged` without a watch |
| adds bindables to a subclass | The base class and its other subclasses don't get them anymore |
| logs with `ILogger` | In a standard application, warnings and errors go to the console by default during development. A custom sink replaces that default. Production needs a sink |
| uses the router | A string is a path, never a route id. See [Router: from the 2.0 release candidates](router-from-release-candidates.md) |

See [when components keep their state](from-release-candidates.md#lists-and-with-keep-their-components) and [where errors go](from-release-candidates.md#errors-in-the-console-and-in-your-error-tracker) for examples.

**Coming from beta.27 or earlier?** `tooltip="Save"` now sets a property called `value`, unless you name another one: `@customAttribute({ name: 'tooltip', defaultProperty: 'text' })`. The settings `primary: true` and `defaultBindingMode` no longer do anything. Set `mode` on each `@bindable` instead. For two-way binding on `value`, declare `@bindable({ mode: 'twoWay' }) value`. TypeScript reports both settings, but in JavaScript, there's no message.

## Before you publish

A passing test in the plugin project doesn't tell you what another application loads. Test the package that application will install.

### Two copies of Aurelia

Take a package that exports this element. Import `AcmeHello` in the host app and pass it to `Aurelia.register` before starting the app. `name` has a default value:

```typescript
import { bindable, customElement } from 'aurelia';

@customElement({ name: 'acme-hello', template: 'Hello ${name}!' })
export class AcmeHello {
  @bindable name = 'World';
}
```

To try it, you install the plugin's folder in an application, with `npm install ../acme-hello`. The application uses the element twice. You build it for production and open it. What do you see?

```html
<acme-hello></acme-hello>
<acme-hello name="Ada"></acme-hello>
```

You should see `Hello World!` and `Hello Ada!`. In a linked development folder the plugin can have its own `node_modules`. If the build includes both copies of Aurelia, you can get `Hello World!` and `Hello !` instead. The element appears but loses the value you passed it. The tooltip can fail with [AUR0016](../error-messages/0001-to-0023/aur0016.md) even though its `resolve()` calls are in the right place.

Run `npm ls @aurelia/kernel --all` in the application to check installed versions. One version doesn't prove the application loaded one copy. Check the bundle for a second installation, bundled framework code or both the CommonJS and ES module files.

Build the plugin and run `npm pack` in its package directory. Install the resulting `.tgz` in a fresh application, build it for production and try the same example. Check the values, not just whether the build passed. In a Vite starter, [check the production settings](from-release-candidates.md#building-your-application). With `useDev: true`, even a production build uses the development files.

### Let the application choose the version

Use `aurelia` as a peer rather than installing a private copy. Check what the published JavaScript and public type declarations import, including imports added by your build.

Choose the range you test. The examples below use `^2.0.0` for stable 2.x releases. That range **excludes RC.2**. If you also support RC.2, use `>=2.0.0-rc.2 <3` for each Aurelia peer instead. This includes later release candidates of 2.0.0, not RC.1. Keep the application's Aurelia packages on the same version.

For the tooltip, the only Aurelia package imported by the published code and types is `aurelia`:

```json
{
  "peerDependencies": {
    "aurelia": "^2.0.0"
  }
}
```

If the **published plugin** imports `tasksSettled` from `@aurelia/runtime`, list that package too. The following example is for stable 2.x. For RC.2 support, change **both** ranges as above. The `aurelia` package already depends on the matching runtime. Marking the peer optional tells npm not to install it separately; it doesn't make the import optional.

An isolated install can make `@aurelia/runtime` available to `aurelia` but not to your plugin. Check in a fresh host. If the plugin can't resolve it, have the application install `@aurelia/runtime` directly at the same version as `aurelia`.

```json
{
  "peerDependencies": {
    "aurelia": "^2.0.0",
    "@aurelia/runtime": "^2.0.0"
  },
  "peerDependenciesMeta": {
    "@aurelia/runtime": { "optional": true }
  }
}
```

For a required package that doesn't come with `aurelia`, such as `@aurelia/router`, use a required peer.

For your own build and tests, also put the packages you use in `devDependencies`. Test-only imports don't belong in the published peer list.

### Publish JavaScript that every bundler understands

Build the plugin before you distribute it. With Vite, mark `aurelia` and the `@aurelia/...` imports as `external` so the bundle doesn't include the framework. A library build with `@aurelia/vite-plugin` can compile the decorators and turn `./tooltip.html?raw` and `./tooltip.css?inline` into strings. For `?raw`, TypeScript needs the types from `vite/client`.

The TypeScript plugin starter from `npx makes aurelia` supplies a library build. Check its output before setting peers. A template can add an import from `@aurelia/runtime-html` even if your own imports all come from `aurelia`. Remove unused dependencies such as `@aurelia/router` if you don't use it. Keep build tools and test packages in `devDependencies`, not in peers.

If you only compile with TypeScript, check these points:

- **ES modules:** provide an ES module entry for applications that use `import`. If the plugin calls `require('aurelia')` while the application imports Aurelia as an ES module, the build can include both sets of files even with one installed version. A plugin that calls `resolve()` can then fail with AUR0016.
- **Decorators:** don't set `"target": "ESNext"` in `tsconfig.json`. TypeScript then leaves the decorators in the file, and webpack stops at the first `@`.
- **Relative imports:** write the extension, as in `'./shorten.js'`. Check relative imports in the published declarations too. With `"type": "module"`, a TypeScript consumer using `NodeNext` can reject an extensionless import there.
- **Templates, and styles for Shadow DOM:** put them into strings in your code. `import template from './tooltip.html'` breaks the build of an application that uses Vite.
- **Names:** give every resource one, as in `@customAttribute('tooltip')`. The conventions that take it from the class only work where Aurelia's build plugin compiles the file.
