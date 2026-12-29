# Testing Quick Reference ("How Do I...")

Practical answers to common testing questions in Aurelia 2.

## Table of Contents

- [Getting Started](#getting-started)
- [Basic Component Testing](#basic-component-testing)
- [DOM Interaction & Assertions](#dom-interaction-and-assertions)
- [Testing with Dependencies](#testing-with-dependencies)
- [Async Testing](#async-testing)
- [Events & User Interaction](#events-and-user-interaction)
- [Router Testing](#router-testing)
- [Forms & Input Testing](#forms-and-input-testing)
- [Lifecycle Testing](#lifecycle-testing)
- [Mocking & Spies](#mocking-and-spies)
- [Common Patterns](#common-patterns)
- [Troubleshooting](#troubleshooting)

---

## Getting Started

### How do I set up my test environment?

These examples use Aurelia 2, Jest with JSDOM and TypeScript with standard decorators. Use matching versions of `aurelia`, `@aurelia/testing`, `@aurelia/platform-browser`, `@aurelia/kernel` and `@aurelia/runtime`. Install `jest-environment-jsdom` and `@types/jest` for your Jest version. Add the options below to your existing Jest configuration with its TypeScript transform.

In `test-setup.ts`, register the platform and clean up fixtures after each test, even when an assertion fails:

```typescript
import { BrowserPlatform } from '@aurelia/platform-browser';
import { type IFixture, onFixtureCreated, setPlatform } from '@aurelia/testing';

export function bootstrapTestEnvironment() {
  if (!(globalThis as any).__aureliaTestPlatform__) {
    const platform = new BrowserPlatform(window);
    setPlatform(platform);
    BrowserPlatform.set(globalThis, platform);
    (globalThis as any).__aureliaTestPlatform__ = platform;
  }
}

// Call once globally
bootstrapTestEnvironment();

// Dispose fixtures even when an assertion fails.
const fixtures: IFixture<object>[] = [];
onFixtureCreated(fixture => fixtures.push(fixture));
afterEach(async () => {
  for (const fixture of fixtures.splice(0)) {
    if (!fixture.torn) await fixture.stop(true);
  }
});
```

**Configure Jest** (`jest.config.js`):
```javascript
module.exports = {
  setupFilesAfterEnv: ['<rootDir>/test-setup.ts'],
  testEnvironment: 'jsdom',
};
```

**Configure Mocha** (`test/setup.ts`): load the same setup after the DOM and test hooks are available, and substitute your assertion and mocking libraries for Jest’s.

### How do I create a simple test fixture?

Here’s a complete test. For each of the other recipes, put any imports and shared declarations at the top of the file. Paste the rest inside its own async `it` block. The setup above handles cleanup if a test doesn't call `stop(true)` itself.

```typescript
import { queueTask, tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

it('renders a message', async () => {
  const { appHost, startPromise, stop } = createFixture(
    '<div>${message}</div>',
    class App { message = 'Hello World'; }
  );

  await startPromise;
  expect(appHost.textContent).toBe('Hello World');
  await stop(true);
});
```

### How do I test a component with a template file?

Register the component from your template loader in the third argument. Without a loader, use this equivalent inline component at the top of your spec file:

```typescript
import { bindable, customAttribute, customElement } from 'aurelia';

@customElement({ name: 'my-component', template: '<span>${value}</span>' })
class MyComponent {
  @bindable value = '';
}
```

In your test:

```typescript
const { appHost, startPromise, stop } = createFixture(
  '<my-component value.bind="testValue"></my-component>',
  class App { testValue = 'test'; },
  [MyComponent] // Register your component
);

await startPromise;
expect(appHost.textContent).toContain('test');
await stop(true);
```

### How do I use the builder pattern for fixtures?

Escape `${...}` in a tagged template so Aurelia receives the expression.

```typescript
const fixture = await createFixture
  .component(class App { items = [1, 2, 3]; })
  .html`<div repeat.for="i of items">\${i}</div>`
  .build()
  .started;

fixture.assertText('123');
await fixture.stop(true);
```

---

## Basic Component Testing

### How do I test that a component renders correctly?

```typescript
const { assertText } = await createFixture
  .html`<div>\${message}</div>`
  .component(class { message = 'Hello'; })
  .build()
  .started;

assertText('Hello');
```

### How do I test bindable properties?

Use `MyComponent` from the [template example](#how-do-i-test-a-component-with-a-template-file).

```typescript
const { component, getBy } = await createFixture
  .html`<my-component value.bind="testValue"></my-component>`
  .component(class App { testValue = 'initial'; })
  .deps(MyComponent)
  .build()
  .started;

expect(getBy('my-component')!.textContent).toContain('initial');

// Change the value
component.testValue = 'updated';
await tasksSettled();
expect(getBy('my-component')!.textContent).toContain('updated');
```

### How do I test computed properties?

```typescript
const { component, assertText } = await createFixture
  .html`<div>\${fullName}</div>`
  .component(class {
    firstName = 'John';
    lastName = 'Doe';
    get fullName() { return `${this.firstName} ${this.lastName}`; }
  })
  .build()
  .started;

assertText('John Doe');

component.firstName = 'Jane';
await tasksSettled();
assertText('Jane Doe');
```

### How do I test conditional rendering?

```typescript
const { component, assertText, queryBy } = await createFixture
  .html`<div if.bind="show">Visible</div>`
  .component(class { show = true; })
  .build()
  .started;

assertText('Visible');

component.show = false;
expect(queryBy('div')).toBeNull();
```

### How do I test repeat.for?

```typescript
const { component, assertText } = await createFixture
  .html`<div repeat.for="item of items">\${item}</div>`
  .component(class { items = ['a', 'b', 'c']; })
  .build()
  .started;

assertText('abc');

// Test array mutation
component.items.push('d');
assertText('abcd');

// Test array replacement
component.items = ['x', 'y'];
assertText('xy');
```

---

## DOM Interaction & Assertions

### How do I assert text content?

```typescript
const fixture = await createFixture('<span class="my-class">Expected text</span>').started;
const { assertText, assertTextContain } = fixture;

// Assert text of root element
assertText('Expected text');

// Assert text of specific element
assertText('.my-class', 'Expected text');

// Assert text contains substring
assertTextContain('Expected');
```

### How do I assert HTML content?

```typescript
const fixture = await createFixture('<div class="container"><span>Content</span></div>').started;
const { assertHtml } = fixture;

// Assert innerHTML of root
assertHtml('<div class="container"><span>Content</span></div>');

// Assert innerHTML of specific element
assertHtml('.container', '<span>Content</span>');

// With options
assertHtml('.container', '<span>Content</span>', { compact: true });
```

### How do I query DOM elements?

```typescript
const fixture = await createFixture('<button>Save</button><i class="item"></i><i class="item"></i><i class="item"></i>').started;
const { getBy, getAllBy, queryBy } = fixture;

// Get single element (throws if not found or multiple)
const button = getBy('button');
expect(button.textContent).toBe('Save');

// Get all matching elements
const items = getAllBy('.item');
expect(items.length).toBe(3);

// Query (returns null if not found)
const optional = queryBy('.optional');
expect(optional).toBeNull();
```

### How do I assert CSS classes?

```typescript
const fixture = await createFixture('<div id="my-element" class="active selected"></div>').started;
const { assertClass, assertClassStrict } = fixture;

// Check element has classes (can have others)
assertClass('#my-element', 'active', 'selected');

// Check element has ONLY these classes
assertClassStrict('#my-element', 'active', 'selected');
```

### How do I assert attributes?

```typescript
const fixture = await createFixture('<input type="text"><a href="/home">Home</a><svg><use xlink:href="#icon"></use></svg>').started;
const { assertAttr, assertAttrNS } = fixture;

// Assert attribute value
assertAttr('input', 'type', 'text');
assertAttr('a', 'href', '/home');

// Assert namespaced attribute
assertAttrNS('use', 'http://www.w3.org/1999/xlink', 'href', '#icon');
```

### How do I assert computed styles?

`assertStyles` checks inline styles. Use `getComputedStyle` for computed values.

```typescript
const fixture = await createFixture('<div class="my-element" style="display: flex; color: red; font-size: 16px"></div>').started;
const { assertStyles, getBy } = fixture;

assertStyles('.my-element', {
  display: 'flex',
  color: 'red',
  fontSize: '16px'
});

expect(getComputedStyle(getBy('div')).display).toBe('flex');
```

### How do I assert form values?

```typescript
const fixture = await createFixture('<input name="username" value="john"><input type="checkbox" checked>').started;
const { assertValue, assertChecked } = fixture;

// Assert input value
assertValue('input[name="username"]', 'john');

// Assert checkbox state
assertChecked('input[type="checkbox"]', true);
```

---

## Testing with Dependencies

### How do I inject a service into my test component?

Use this service for the following examples. Declare it at the top of your spec file:

```typescript
import { Registration, resolve } from '@aurelia/kernel';

class MyService {
  getData(key?: string) { return key ?? 'real data'; }
}
```

In your test:

```typescript
const { component, assertText } = await createFixture
  .component(class App {
    private service = resolve(MyService);
    get data() { return this.service.getData(); }
  })
  .html`<div>\${data}</div>`
  .deps(MyService)
  .build()
  .started;

expect(component.data).toBe('real data');
assertText('real data');
```

### How do I mock a service?

Use the same `MyService` key as in the [previous example](#how-do-i-inject-a-service-into-my-test-component).

```typescript
class MockMyService {
  getData() { return 'mock data'; }
}

const { assertText } = await createFixture
  .component(class App {
    service = resolve(MyService);
  })
  .html`<div>\${service.getData()}</div>`
  .deps(
    Registration.instance(MyService, new MockMyService())
  )
  .build()
  .started;

assertText('mock data');
```

### How do I test with custom elements/attributes?

Use `MyComponent` from the [template example](#how-do-i-test-a-component-with-a-template-file). Import `customAttribute` from `aurelia`.

```typescript
@customAttribute('highlight')
class HighlightAttribute {
  private host = resolve(HTMLElement);
  binding() { this.host.style.backgroundColor = 'yellow'; }
}

const fixture = await createFixture
  .html`<my-component highlight value="Click"></my-component>`
  .deps(MyComponent, HighlightAttribute)
  .build()
  .started;

fixture.assertText('my-component', 'Click');
fixture.assertStyles('my-component', { backgroundColor: 'yellow' });
```

### How do I test with value converters?

Declare the converter in your spec file:

```typescript
import { valueConverter } from 'aurelia';

@valueConverter('uppercase')
class UppercaseValueConverter {
  toView(value: string) { return value.toUpperCase(); }
}
```

In your test:

```typescript
const fixture = await createFixture
  .html`<div>\${message | uppercase}</div>`
  .component(class { message = 'hello'; })
  .deps(UppercaseValueConverter)
  .build()
  .started;

fixture.assertText('HELLO');
```

### How do I register multiple dependencies?

Use `MyComponent`, `MyService` and `UppercaseValueConverter` from the examples above.

```typescript
const fixture = await createFixture
  .html`<my-component value.bind="data | uppercase"></my-component>`
  .component(class App { data = resolve(MyService).getData(); })
  .deps(
    MyComponent,
    MyService,
    UppercaseValueConverter
  )
  .build()
  .started;

fixture.assertText('my-component', 'REAL DATA');
```

---

## Async Testing

### How do I wait for component initialization?

Use `MyComponent` from the [template example](#how-do-i-test-a-component-with-a-template-file).

```typescript
const fixture = createFixture(
  '<my-component></my-component>',
  class App {},
  [MyComponent]
);

// Wait for startup to complete
await fixture.startPromise;
expect(fixture.getBy('my-component')).toBeTruthy();

// OR use .started
const startedFixture = await createFixture
  .html`<my-component></my-component>`
  .deps(MyComponent)
  .build()
  .started;

expect(startedFixture.getBy('my-component')).toBeTruthy();
```

### How do I test async lifecycle hooks?

```typescript
let bindingComplete = false;

const { component } = await createFixture
  .component(class {
    async binding() {
      await new Promise(resolve => setTimeout(resolve, 100));
      bindingComplete = true;
    }
  })
  .html`<div>Ready</div>`
  .build()
  .started;

// By the time .started resolves, binding() has completed
expect(bindingComplete).toBe(true);
```

### How do I test data loading?

```typescript
const { component, assertText } = await createFixture
  .component(class {
    data = '';

    async attached() {
      // Simulate API call
      await new Promise(resolve => setTimeout(resolve, 50));
      this.data = 'Loaded';
    }
  })
  .html`<div>\${data}</div>`
  .build()
  .started;

// After .started, attached() has completed
assertText('Loaded');
```

### How do I test task queue operations?

Import `queueTask` and `tasksSettled` from `@aurelia/runtime`.

```typescript
const { component, assertText } = await createFixture
  .component(class {
    message = 'initial';

    updateMessage() {
      queueTask(() => {
        this.message = 'updated';
      });
    }
  })
  .html`<div>\${message}</div>`
  .build()
  .started;

component.updateMessage();
assertText('initial'); // Not updated yet

await tasksSettled();
assertText('updated'); // Now updated
```

---

## Events & User Interaction

### How do I trigger a click event?

```typescript
const { trigger, component } = await createFixture(
  '<button click.trigger="handleClick()">Save</button>',
  class {
    clicks = 0;
    handleClick() { this.clicks++; }
  }
).started;

trigger.click('button');
expect(component.clicks).toBe(1);

// With event init options
trigger.click('button', { bubbles: true, cancelable: true });
expect(component.clicks).toBe(2);
```

### How do I type into an input?

```typescript
const { type, assertValue, component } = await createFixture(
  '<input name="username" value.bind="username">',
  class { username = ''; }
).started;

// Type into input (sets value and triggers 'input' event)
type('input[name="username"]', 'john_doe');

// Verify value was set
assertValue('input[name="username"]', 'john_doe');

// Verify binding updated
expect(component.username).toBe('john_doe');
```

### How do I trigger keyboard events?

```typescript
const { trigger, component } = await createFixture(
  '<input keydown.trigger="down = $event.key" keyup.trigger="up = $event.code">',
  class { down = ''; up = ''; }
).started;

trigger.keydown('input', { key: 'Enter', code: 'Enter' });
expect(component.down).toBe('Enter');
trigger.keydown('input', { key: 'Escape', code: 'Escape' });
expect(component.down).toBe('Escape');
trigger.keyup('input', { key: 'a', code: 'KeyA' });
expect(component.up).toBe('KeyA');
```

### How do I trigger form submission?

```typescript
const { trigger, component } = await createFixture(
  '<form submit.trigger="submitted = true"></form>',
  class { submitted = false; }
).started;

trigger('form', 'submit');
expect(component.submitted).toBe(true);
```

### How do I trigger custom events?

```typescript
const { trigger, component } = await createFixture(
  '<div custom-event.trigger="receivedData = $event.detail.data"></div>',
  class { receivedData = ''; }
).started;

trigger('div', 'custom-event', { detail: { data: 'test' } });
expect(component.receivedData).toBe('test');
```

### How do I test two-way binding with events?

```typescript
const { component, type, assertValue } = await createFixture
  .html`<input value.two-way="name">`
  .component(class { name = 'initial'; })
  .build()
  .started;

assertValue('input', 'initial');

// User types
type('input', 'updated');
expect(component.name).toBe('updated');

// Programmatic change
component.name = 'changed';
await tasksSettled();
assertValue('input', 'changed');
```

---

## Router Testing

### How do I test router navigation?

Add `@aurelia/router`, import `customElement` from `aurelia`, and put these routes and the shared `startRouter` helper in your spec file:

```typescript
import { IRouter, type Params, RouterConfiguration } from '@aurelia/router';

@customElement({ name: 'index-page', template: 'Index' })
class IndexPage {}

@customElement({ name: 'home-page', template: 'Home' })
class HomePage {}

@customElement({ name: 'user-detail', template: 'User ${userId}' })
class UserDetail {
  userId = '';
  canLoad(params: Params) { return params.id !== 'forbidden'; }
  loading(params: Params) { this.userId = params.id ?? ''; }
}

function startRouter() {
  return createFixture(
    '<au-viewport></au-viewport>',
    class App {
      static routes = [
        { path: '', component: IndexPage },
        { path: 'home', component: HomePage },
        { path: 'users/:id', component: UserDetail },
      ];
    },
    [RouterConfiguration.customize({ historyStrategy: 'none' })]
  ).started;
}
```

In your test:

```typescript
const fixture = await startRouter();
fixture.assertText('Index');

await fixture.container.get(IRouter).load('home');
fixture.assertText('Home');
```

### How do I test route parameters?

Use the [router setup above](#how-do-i-test-router-navigation).

```typescript
const fixture = await startRouter();
await fixture.container.get(IRouter).load('users/123');

fixture.assertText('user-detail', 'User 123');
```

### How do I test route hooks?

The `canLoad` hook in the [router setup above](#how-do-i-test-router-navigation) rejects this ID.

```typescript
const fixture = await startRouter();
const loaded = await fixture.container.get(IRouter).load('users/forbidden');

expect(loaded).toBe(false);
fixture.assertText('Index');
expect(fixture.queryBy('user-detail')).toBeNull();
```

---

## Forms & Input Testing

### How do I test text input binding?

```typescript
const { component, type, assertValue } = await createFixture
  .html`<input value.bind="username">`
  .component(class { username = ''; })
  .build()
  .started;

type('input', 'john_doe');
expect(component.username).toBe('john_doe');
assertValue('input', 'john_doe');
```

### How do I test checkbox binding?

```typescript
const { component, getBy, trigger } = await createFixture
  .html`<input type="checkbox" checked.bind="accepted">`
  .component(class { accepted = false; })
  .build()
  .started;

expect(component.accepted).toBe(false);

trigger.click('input[type="checkbox"]');
expect(component.accepted).toBe(true);
expect(getBy('input').checked).toBe(true);
```

### How do I test radio button binding?

```typescript
const { component, trigger } = await createFixture
  .html`
    <input type="radio" value="a" checked.bind="choice">
    <input type="radio" value="b" checked.bind="choice">
  `
  .component(class { choice = 'a'; })
  .build()
  .started;

expect(component.choice).toBe('a');

trigger.click('input[value="b"]');
expect(component.choice).toBe('b');
```

### How do I test select dropdown binding?

```typescript
const { component, getBy, trigger } = await createFixture
  .html`
    <select value.bind="selected">
      <option value="1">One</option>
      <option value="2">Two</option>
    </select>
  `
  .component(class { selected = '1'; })
  .build()
  .started;

const select = getBy('select') as HTMLSelectElement;
select.value = '2';
trigger.change('select');

expect(component.selected).toBe('2');
```

### How do I test form validation?

Install `@aurelia/validation` and `@aurelia/validation-html` at your app’s Aurelia version. This example uses `resolve` from `@aurelia/kernel`.

```typescript
import { newInstanceForScope } from '@aurelia/kernel';
import { IValidationRules } from '@aurelia/validation';
import { IValidationController, ValidationHtmlConfiguration } from '@aurelia/validation-html';

class Signup {
  username = '';
  controller = resolve(newInstanceForScope(IValidationController));

  constructor() {
    resolve(IValidationRules).on(this).ensure('username').required();
  }
}

const { component, type } = await createFixture(
  '<input value.bind="username & validate">',
  Signup,
  [ValidationHtmlConfiguration]
).started;

expect((await component.controller.validate()).valid).toBe(false);

type('input', 'john');
expect((await component.controller.validate()).valid).toBe(true);
```

---

## Lifecycle Testing

### How do I test lifecycle hooks?

```typescript
const calls: string[] = [];

const { component } = await createFixture
  .component(class {
    binding() { calls.push('binding'); }
    bound() { calls.push('bound'); }
    attaching() { calls.push('attaching'); }
    attached() { calls.push('attached'); }
  })
  .html`<div>Test</div>`
  .build()
  .started;

expect(calls).toEqual(['binding', 'bound', 'attaching', 'attached']);
```

### How do I test detaching/unbinding?

```typescript
const calls: string[] = [];

const fixture = await createFixture
  .component(class {
    detaching() { calls.push('detaching'); }
    unbinding() { calls.push('unbinding'); }
  })
  .html`<div>Test</div>`
  .build()
  .started;

await fixture.stop(true);

expect(calls).toEqual(['detaching', 'unbinding']);
```

### How do I test @observable?

```typescript
import { observable } from 'aurelia';

const { component } = await createFixture
  .component(class {
    @observable count = 0;
    countChanged(newValue: number, oldValue: number) {
      this.changeLog = { newValue, oldValue };
    }
    changeLog = { newValue: 0, oldValue: 0 };
  })
  .html`<div>\${count}</div>`
  .build()
  .started;

component.count = 5;

expect(component.changeLog).toEqual({ newValue: 5, oldValue: 0 });
```

### How do I test component dispose?

```typescript
let disposed = false;

const fixture = await createFixture
  .component(class {
    dispose() {
      disposed = true;
    }
  })
  .html`<div>Test</div>`
  .build()
  .started;

await fixture.stop(true); // true = dispose

expect(disposed).toBe(true);
```

---

## Mocking & Spies

### How do I create a spy function?

```typescript
import { createSpy } from '@aurelia/testing';

const spy = createSpy();

spy('arg1', 'arg2');
spy('arg3');

expect(spy.calls.length).toBe(2);
expect(spy.calls[0]).toEqual(['arg1', 'arg2']);
expect(spy.calls[1]).toEqual(['arg3']);
```

### How do I spy on a method?

Use [`MyService`](#how-do-i-inject-a-service-into-my-test-component) for the next three tests.

```typescript
const service = new MyService();
const originalMethod = service.getData;
const calls: any[] = [];

service.getData = (...args: [string?]) => {
  calls.push(args);
  return originalMethod.call(service, ...args);
};

service.getData('test');
expect(calls.length).toBe(1);
expect(calls[0]).toEqual(['test']);
```

### How do I use mock objects?

```typescript
import { MockServiceLocator } from '@aurelia/testing';

class MyMockService extends MyService {}
const mockLocator = new MockServiceLocator(new Map([[MyService, new MyMockService()]]));

const service = mockLocator.get(MyService);
expect(service).toBeInstanceOf(MyMockService);
```

### How do I verify method calls?

```typescript
import { CallCollection, recordCalls, stopRecordingCalls } from '@aurelia/testing';

const calls = new CallCollection();
recordCalls(MyService, calls);
try {
  const service = new MyService();
  service.getData('param1');
  service.getData('param2');
} finally {
  stopRecordingCalls(MyService);
}

expect(calls.calls.length).toBe(2);
expect(calls.calls[0].args).toEqual(['param1']);
expect(calls.calls[1].args).toEqual(['param2']);
```

---

## Common Patterns

### How do I test error handling?

```typescript
const fetchData = jest.fn().mockRejectedValue(new Error('Offline'));
const { component, assertText } = await createFixture
  .component(class {
    error = '';
    data = '';

    async loadData() {
      try {
        this.data = await fetchData();
      } catch (e) {
        this.error = e instanceof Error ? e.message : 'Unknown error';
      }
    }
  })
  .html`<div>\${error}</div>`
  .build()
  .started;

// Trigger error
await component.loadData();

await tasksSettled();
expect(component.error).toBe('Offline');
assertText('Offline');
```

### How do I test conditional display?

```typescript
const { component, assertText } = await createFixture
  .component(class {
    loading = true;
    data: string | null = null;
  })
  .html`
    <div if.bind="loading">Loading...</div>
    <div if.bind="data">Data: \${data}</div>
  `
  .build()
  .started;

assertText('Loading...', { compact: true });

component.loading = false;
component.data = 'Ready';
assertText('Data: Ready', { compact: true });
```

### How do I test promise templates?

```typescript
let finish!: (value: string) => void;
const request = new Promise<string>(resolve => { finish = resolve; });

const { assertText } = await createFixture
  .component(class { dataPromise = request; })
  .html`<div promise.bind="dataPromise">
    <span pending>Loading...</span>
    <span then.from-view="data">\${data}</span>
  </div>`
  .build()
  .started;

await tasksSettled();
assertText('Loading...', { compact: true });

finish('async data');
await request;
await tasksSettled();
assertText('async data', { compact: true });
```

### How do I test dynamic composition?

Import `customElement` from `aurelia`.

```typescript
@customElement({ name: 'result-card', template: '<span>${data}</span>' })
class ResultCard {
  data = '';
  activate(model: { data: string }) { this.data = model.data; }
}

const fixture = await createFixture
  .component(class {
    currentView = ResultCard;
    currentModel = { data: 'test' };
  })
  .html`<au-compose component.bind="currentView" model.bind="currentModel"></au-compose>`
  .deps(ResultCard)
  .build()
  .started;

fixture.assertText('result-card', 'test');
```

---

## Troubleshooting

### Why is an "AUR0012" error for `IPlatform` appearing?

**Problem:** Test runs before platform initialization.

**Solution:** Ensure `bootstrapTestEnvironment()` runs in [the setup file](#how-do-i-set-up-my-test-environment) before `createFixture()`.

### Why is my component not updating after property change?

**Problem:** Async task queue hasn't flushed.

**Solution:** Wait for task queue:

```typescript
const { component, assertText } = await createFixture(
  '<span>${value}</span>', class { value = 'old'; }
).started;

component.value = 'new';

await tasksSettled();

assertText('new');
```

### Why is "window is not defined" error appearing?

**Problem:** Test environment doesn't provide browser APIs.

**Solution:** [Configure the test runner](#how-do-i-set-up-my-test-environment) to use jsdom.

### Why is my test fixture not cleaning up?

**Problem:** The fixture hasn't been disposed.

**Solution:** Always use `stop(true)`:

```typescript
const fixture = await createFixture('<div>Test</div>').started;
expect(fixture.testHost.isConnected).toBe(true);

await fixture.stop(true);
expect(fixture.testHost.isConnected).toBe(false);
```

### Why can't I find my element with getBy()?

**Problem:** Element not rendered yet or selector is wrong.

**Solution:** Verify element exists and check selector:

```typescript
const fixture = await createFixture(
  '<button class="my-class" id="my-id" data-test="value">Save</button>'
).started;
const { getBy, queryBy, printHtml } = fixture;

// Use queryBy to check if element exists
const el = queryBy('.my-class');
if (!el) {
  // Debug: print HTML to see what's rendered
  printHtml();
}

// Use correct selector
getBy('.my-class'); // Class selector
getBy('#my-id'); // ID selector
getBy('button'); // Tag selector
getBy('[data-test="value"]'); // Attribute selector
```

### Why are my lifecycle hooks not firing?

**Problem:** Fixture not started or component not activated.

**Solution:** Await `.started` for automatic startup. For manual startup, await `fixture.start()`:

```typescript
const fixture = await createFixture
  .component(class {
    attached() {
      this.ready = true;
    }
    ready = false;
  })
  .html`<div>Test</div>`
  .build()
  .started; // Important!

expect(fixture.component.ready).toBe(true);
```

### How do I debug what's rendered?

Use `printHtml()` to log current DOM state:

```typescript
const fixture = await createFixture('<button>Save</button>').started;
const { printHtml } = fixture;

printHtml(); // Logs innerHTML to console

// Or manually inspect
console.log(fixture.appHost.innerHTML);
console.log(fixture.testHost.innerHTML);
expect(fixture.appHost.textContent).toBe('Save');
```

### Why is my mock not being used?

**Problem:** Service registered incorrectly or after component creation.

**Solution:** Register mock before building fixture:

```typescript
const mockService = { getData: jest.fn(() => 'mock data') };

// Correct order
const fixture = await createFixture
  .component(class App {
    data = resolve(MyService).getData();
  })
  .html`<div></div>`
  .deps(
    Registration.instance(MyService, mockService) // Register first!
  )
  .build()
  .started;

expect(fixture.component.data).toBe('mock data');
expect(mockService.getData).toHaveBeenCalledTimes(1);
```

---

## See Also

- [Testing Components](testing-components.md) - Detailed component testing guide
- [Testing Attributes](testing-attributes.md) - Custom attribute testing
- [Testing Value Converters](testing-value-converters.md) - Value converter testing
- [Fluent API](fluent-api.md) - Advanced fixture builder API
- [Mocks and Spies](mocks-spies.md) - Detailed mocking strategies
- [Advanced Testing](advanced-testing.md) - Advanced techniques
