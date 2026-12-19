# Testing Quick Reference ("How Do I...")

Find the action you want to test, then copy the example and its [shared imports](#how-do-i-create-a-simple-test-fixture). The [Jest setup](#how-do-i-set-up-my-test-environment) cleans up fixtures after each test.

## Table of Contents

- [Getting Started](#getting-started)
- [Basic Component Testing](#basic-component-testing)
- [DOM Interaction & Assertions](#dom-interaction--assertions)
- [Testing with Dependencies](#testing-with-dependencies)
- [Async Testing](#async-testing)
- [Events & User Interaction](#events--user-interaction)
- [Router Testing](#router-testing)
- [Forms & Input Testing](#forms--input-testing)
- [Lifecycle Testing](#lifecycle-testing)
- [Mocking & Spies](#mocking--spies)
- [Common Patterns](#common-patterns)
- [Troubleshooting](#troubleshooting)

---

## Getting Started

### How do I set up my test environment?

Start with a Jest project that transforms TypeScript with standard decorators and includes DOM types. The examples use Jest’s global `it`, `afterEach`, `expect` and `jest.fn`. Install `@types/jest` and `jest-environment-jsdom` for your Jest version.

These examples use Aurelia 2 RC.2. Install `@aurelia/testing`, `@aurelia/platform-browser`, `@aurelia/kernel` and `@aurelia/runtime` at the same version as `aurelia` in your app. The router and validation examples also need the plugins listed in those sections.

Add these options to your Jest config (here, `jest.config.cjs`). Keep your existing TypeScript transform and any other setup files.

```javascript
module.exports = {
  setupFilesAfterEnv: ['<rootDir>/test-setup.ts'],
  testEnvironment: 'jsdom',
};
```

In `test-setup.ts`, register the platform before the first fixture. Track fixtures so Jest can clean them up even when an assertion fails.

```typescript
import { BrowserPlatform } from '@aurelia/platform-browser';
import { type IFixture, onFixtureCreated, setPlatform } from '@aurelia/testing';

setPlatform(BrowserPlatform.getOrCreate(window));

const fixtures: IFixture<object>[] = [];
onFixtureCreated(fixture => fixtures.push(fixture));

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) {
    if (!fixture.torn) await fixture.stop(true);
  }
});
```

With Mocha, load the setup after the DOM and test hooks are available, and substitute your own assertion and mocking libraries for Jest’s.

### How do I create a simple test fixture?

The examples from here on form one test file. The first test needs only `createFixture`. The other imports here are shared by later tests.

```typescript
import { customElement } from 'aurelia';
import { resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { createFixture, createSpy } from '@aurelia/testing';

it('renders a greeting', async () => {
  const fixture = await createFixture(
    '<div>${message}</div>',
    class App { message = 'Hello World'; }
  ).started;

  fixture.assertText('Hello World');
});
```

### How do I test a component with a template file?

If your test setup bundles `my-component.html` with `my-component.ts`, replace the class below with `import { MyComponent } from './my-component';`. The inline version works without an HTML loader. Either way, register the element in the third argument.

```typescript
import { bindable } from 'aurelia';

@customElement({ name: 'my-component', template: '<span>${value}</span>' })
class MyComponent {
  @bindable value = '';
}

it('renders a nested component', async () => {
  const fixture = await createFixture(
    '<my-component value.bind="testValue"></my-component>',
    class App { testValue = 'test'; },
    [MyComponent]
  ).started;

  fixture.assertText('my-component', 'test');
});
```

`fixture.component` is the root `App`, not the nested `MyComponent`. Check the child’s output on its host.

### How do I use the builder pattern for fixtures?

Escape `${...}` inside a JavaScript template literal so Aurelia receives the expression. In a single-quoted string, no escape is needed.

```typescript
it('renders a list with the fixture builder', async () => {
  const fixture = await createFixture
    .component(class App { items = [1, 2, 3]; })
    .html`<div repeat.for="i of items">\${i}</div>`
    .build()
    .started;

  fixture.assertText('123');
});
```

---

## Basic Component Testing

### How do I test that a component renders correctly?

```typescript
it('renders the initial message', async () => {
  const { assertText } = await createFixture
    .html`<div>\${message}</div>`
    .component(class { message = 'Hello'; })
    .build()
    .started;

  assertText('Hello');
});
```

### How do I test bindable properties?

Use `MyComponent` from the [template example](#how-do-i-test-a-component-with-a-template-file). Change the parent property, then let Aurelia finish any queued work before checking the child.

```typescript
it('updates a child when its parent changes', async () => {
  const { component, assertText } = await createFixture
    .html`<my-component value.bind="testValue"></my-component>`
    .component(class App { testValue = 'initial'; })
    .deps(MyComponent)
    .build()
    .started;

  assertText('my-component', 'initial');

  component.testValue = 'updated';
  await tasksSettled();
  assertText('my-component', 'updated');
});
```

### How do I test computed properties?

The outer template literal needs an escape. The getter uses ordinary JavaScript interpolation.

```typescript
it('renders a computed full name', async () => {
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
});
```

### How do I test conditional rendering?

Test for the element’s absence. The host can still contain marker comments.

```typescript
it('removes the element when show is false', async () => {
  const { component, assertText, queryBy } = await createFixture
    .html`<div if.bind="show">Visible</div>`
    .component(class { show = true; })
    .build()
    .started;

  assertText('Visible');

  component.show = false;
  await tasksSettled();
  expect(queryBy('div')).toBeNull();
});
```

### How do I test repeat.for?

```typescript
it('updates the list on mutation and replacement', async () => {
  const { component, assertText } = await createFixture
    .html`<div repeat.for="item of items">\${item}</div>`
    .component(class { items = ['a', 'b', 'c']; })
    .build()
    .started;

  assertText('abc');

  // Test array mutation
  component.items.push('d');
  await tasksSettled();
  assertText('abcd');

  // Test array replacement
  component.items = ['x', 'y'];
  await tasksSettled();
  assertText('xy');
});
```

---

## DOM Interaction & Assertions

### How do I assert text content?

```typescript
it('checks all text, one element or a substring', async () => {
  const { assertText, assertTextContain } = await createFixture(
    '<span>Hello</span> <b>Sam</b>'
  ).started;

  assertText('Hello Sam');
  assertText('b', 'Sam');
  assertTextContain('Hello');
});
```

### How do I assert HTML content?

```typescript
it('checks the HTML inside the host or a child', async () => {
  const { assertHtml } = await createFixture('<div><span>Hello  Sam</span></div>').started;

  assertHtml('<div><span>Hello  Sam</span></div>');
  assertHtml('div', '<span>Hello  Sam</span>');
  assertHtml('div', '<span>Hello Sam</span>', { compact: true });
});
```

### How do I query DOM elements?

`getBy` throws if it finds no match. `queryBy` returns `null` in that case. Both throw on multiple matches, so use `getAllBy` for a list.

```typescript
it('finds one button, three items and no warning', async () => {
  const { getBy, getAllBy, queryBy } = await createFixture(
    '<button>Save</button><ul><li>A</li><li>B</li><li>C</li></ul>'
  ).started;

  expect(getBy('button').textContent).toBe('Save');
  expect(getAllBy('li')).toHaveLength(3);
  expect(queryBy('.warning')).toBeNull();
});
```

### How do I assert CSS classes?

```typescript
it('checks for a subset or an exact set of classes', async () => {
  const { assertClass, assertClassStrict } = await createFixture(
    '<button class="active selected">Save</button>'
  ).started;

  assertClass('button', 'active');
  assertClassStrict('button', 'active', 'selected');
});
```

### How do I assert attributes?

For a namespaced attribute such as `xlink:href`, pass the namespace URI and the local name `href`.

```typescript
it('checks regular and namespaced attributes', async () => {
  const { assertAttr, assertAttrNS } = await createFixture(
    '<input type="text"><a href="/home">Home</a><svg><use xlink:href="#icon"></use></svg>'
  ).started;

  assertAttr('input', 'type', 'text');
  assertAttr('a', 'href', '/home');
  assertAttrNS('use', 'http://www.w3.org/1999/xlink', 'href', '#icon');
});
```

### How do I assert computed styles?

`assertStyles` reads inline styles. Use `getComputedStyle` to include stylesheet rules. For layout measurements, run in a browser.

```typescript
it('checks both inline and computed styles', async () => {
  const fixture = await createFixture(
    '<style>.banner { display: flex }</style><div class="banner" style="font-size: 16px">Text</div>'
  ).started;

  fixture.assertStyles('div', { fontSize: '16px' });
  expect(getComputedStyle(fixture.getBy('div')).display).toBe('flex');
});
```

### How do I assert form values?

```typescript
it('checks the value and checked state of form controls', async () => {
  const { assertValue, assertChecked } = await createFixture(
    '<input name="username" value="john"><input type="checkbox" checked>'
  ).started;

  assertValue('input[name="username"]', 'john');
  assertChecked('input[type="checkbox"]', true);
});
```

---

## Testing with Dependencies

### How do I inject a service into my test component?

```typescript
class MyService {
  getData() { return 'real data'; }
}

it('renders data from a service', async () => {
  const fixture = await createFixture
    .component(class App {
      private service = resolve(MyService);
      get data() { return this.service.getData(); }
    })
    .html`<div>\${data}</div>`
    .deps(MyService)
    .build()
    .started;

  fixture.assertText('real data');
});
```

### How do I mock a service?

Use the same key that the component resolves. Here it’s `MyService` from the [service example](#how-do-i-inject-a-service-into-my-test-component).

```typescript
import { Registration } from '@aurelia/kernel';

it('renders data from the registered instance', async () => {
  const mock = { getData: jest.fn(() => 'mock data') };
  const fixture = await createFixture(
    '<div>${data}</div>',
    class App {
      data = resolve(MyService).getData();
    },
    [Registration.instance(MyService, mock)]
  ).started;

  expect(mock.getData).toHaveBeenCalledTimes(1);
  fixture.assertText('mock data');
});
```

### How do I test with custom elements/attributes?

Register both resources. This uses `MyComponent` from the [template example](#how-do-i-test-a-component-with-a-template-file).

```typescript
import { customAttribute } from 'aurelia';

it('applies the highlight attribute to the custom element', async () => {
  @customAttribute('highlight')
  class HighlightAttribute {
    private host = resolve(HTMLElement);
    binding() { this.host.classList.add('highlighted'); }
  }

  const fixture = await createFixture
    .html`<my-component highlight value="Text"></my-component>`
    .deps(MyComponent, HighlightAttribute)
    .build()
    .started;

  fixture.assertText('my-component', 'Text');
  fixture.assertClass('my-component', 'highlighted');
});
```

### How do I test with value converters?

```typescript
import { valueConverter } from 'aurelia';

@valueConverter('uppercase')
class UppercaseValueConverter {
  toView(value: string) { return value.toUpperCase(); }
}

it('renders an uppercase message', async () => {
  const fixture = await createFixture
    .html`<div>\${message | uppercase}</div>`
    .component(class { message = 'hello'; })
    .deps(UppercaseValueConverter)
    .build()
    .started;

  fixture.assertText('HELLO');
});
```

### How do I register multiple dependencies?

Pass each dependency to `.deps(...)` or put them in the third argument of `createFixture` as an array. This combines the service and converter above.

```typescript
it('converts the service result to uppercase', async () => {
  const fixture = await createFixture
    .html`<div>\${data | uppercase}</div>`
    .component(class App { data = resolve(MyService).getData(); })
    .deps(MyService, UppercaseValueConverter)
    .build()
    .started;

  fixture.assertText('REAL DATA');
});
```

---

## Async Testing

### How do I wait for component initialization?

`await fixture.startPromise` waits for automatic startup. Use `await fixture.started` instead to get the started fixture back. If you pass `false` as the fourth argument, call and await `fixture.start()` yourself.

```typescript
it('waits for automatic startup', async () => {
  const fixture = createFixture('<span>${message}</span>', class {
    message = '';
    async binding() {
      this.message = await Promise.resolve('Ready');
    }
  });

  await fixture.startPromise;
  fixture.assertText('Ready');
});
```

### How do I test async lifecycle hooks?

Return the work from the hook. Aurelia can’t wait for a promise the hook starts and forgets.

```typescript
it('waits for binding before calling bound', async () => {
  const calls: string[] = [];
  await createFixture('<div>Ready</div>', class {
    async binding() {
      await Promise.resolve();
      calls.push('binding complete');
    }

    bound() { calls.push('bound'); }
  }).started;

  expect(calls).toEqual(['binding complete', 'bound']);
});
```

### How do I test data loading?

```typescript
it('renders data loaded in attached', async () => {
  const load = jest.fn().mockResolvedValue('Loaded');
  const fixture = await createFixture('<div>${data}</div>', class {
    data = '';

    async attached() {
      this.data = await load();
    }
  }).started;

  expect(load).toHaveBeenCalledTimes(1);
  fixture.assertText('Loaded');
});
```

### How do I test task queue operations?

`tasksSettled()` waits for Aurelia’s queued work. Await unrelated async operations, such as a fetch, separately.

```typescript
import { queueTask } from '@aurelia/runtime';

it('waits for the queued update', async () => {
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
});
```

---

## Events & User Interaction

### How do I trigger a click event?

```typescript
it('handles both clicks', async () => {
  const { trigger, component } = await createFixture(
    '<button click.trigger="handleClick()">Save</button>',
    class {
      clicks = 0;
      handleClick() { this.clicks++; }
    }
  ).started;

  trigger.click('button');
  expect(component.clicks).toBe(1);

  trigger.click('button', { bubbles: true, cancelable: true });
  expect(component.clicks).toBe(2);
});
```

### How do I type into an input?

`type` sets the input or textarea value and dispatches an `input` event. It doesn’t send individual keystrokes.

```typescript
it('updates the username from the input', async () => {
  const { type, assertValue, component } = await createFixture(
    '<input name="username" value.bind="username">',
    class { username = ''; }
  ).started;

  type('input[name="username"]', 'john_doe');
  assertValue('input', 'john_doe');
  expect(component.username).toBe('john_doe');
});
```

### How do I trigger keyboard events?

```typescript
it('passes the key and code to the handlers', async () => {
  const { trigger, component } = await createFixture(
    '<input keydown.trigger="down = $event.key" keyup.trigger="up = $event.code">',
    class { down = ''; up = ''; }
  ).started;

  trigger.keydown('input', { key: 'Enter', code: 'Enter' });
  expect(component.down).toBe('Enter');
  trigger.keyup('input', { key: 'a', code: 'KeyA' });
  expect(component.up).toBe('KeyA');
});
```

### How do I trigger form submission?

Dispatch the event to test the listener. This doesn’t run native form validation.

```typescript
it('runs the submit handler', async () => {
  const { trigger, component } = await createFixture(
    '<form submit.trigger="submitted = true"></form>',
    class { submitted = false; }
  ).started;

  trigger('form', 'submit');
  expect(component.submitted).toBe(true);
});
```

### How do I trigger custom events?

Pass the event name and options to `trigger`. If you already have an event object, call the element’s `dispatchEvent` method instead.

```typescript
it('reads the detail of a custom event', async () => {
  const { trigger, component } = await createFixture(
    '<div custom-event.trigger="receivedData = $event.detail.data"></div>',
    class { receivedData = ''; }
  ).started;

  trigger('div', 'custom-event', { detail: { data: 'test' } });
  expect(component.receivedData).toBe('test');
});
```

### How do I test two-way binding with events?

```typescript
it('updates both the model and the input', async () => {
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
});
```

---

## Router Testing

### How do I test router navigation?

Install `@aurelia/router`. These tests use a viewport and real routes so they can check what a visitor sees. Start at `/` in JSDOM and disable history updates to keep the next test at the same URL.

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

it('navigates from the index to home', async () => {
  const fixture = await startRouter();
  fixture.assertText('Index');

  await fixture.container.get(IRouter).load('home');
  fixture.assertText('Home');
});
```

### How do I test route parameters?

Use [`startRouter`](#how-do-i-test-router-navigation) above. The `loading` hook copies the route parameter to the view model.

```typescript
it('shows the user ID from the route', async () => {
  const fixture = await startRouter();
  await fixture.container.get(IRouter).load('users/123');

  fixture.assertText('user-detail', 'User 123');
});
```

### How do I test route hooks?

Navigate to a URL the `canLoad` hook in [the same fixture](#how-do-i-test-router-navigation) rejects.

```typescript
it('stays on the index when canLoad rejects the user', async () => {
  const fixture = await startRouter();
  const loaded = await fixture.container.get(IRouter).load('users/forbidden');

  expect(loaded).toBe(false);
  fixture.assertText('Index');
  expect(fixture.queryBy('user-detail')).toBeNull();
});
```

---

## Forms & Input Testing

### How do I test text input binding?

```typescript
it('binds a username from a text field', async () => {
  const { component, type, assertValue } = await createFixture
    .html`<input value.bind="username">`
    .component(class { username = ''; })
    .build()
    .started;

  type('input', 'john_doe');
  expect(component.username).toBe('john_doe');
  assertValue('input', 'john_doe');
});
```

### How do I test checkbox binding?

```typescript
it('updates accepted when clicked', async () => {
  const { component, getBy, trigger } = await createFixture
    .html`<input type="checkbox" checked.bind="accepted">`
    .component(class { accepted = false; })
    .build()
    .started;

  expect(component.accepted).toBe(false);

  trigger.click('input[type="checkbox"]');
  expect(component.accepted).toBe(true);
  expect(getBy('input').checked).toBe(true);
});
```

### How do I test radio button binding?

```typescript
it('selects the second radio button', async () => {
  const { component, trigger } = await createFixture
    .html`
      <input type="radio" name="choice" value="a" checked.bind="choice">
      <input type="radio" name="choice" value="b" checked.bind="choice">
    `
    .component(class { choice = 'a'; })
    .build()
    .started;

  expect(component.choice).toBe('a');

  trigger.click('input[value="b"]');
  expect(component.choice).toBe('b');
});
```

### How do I test select dropdown binding?

```typescript
it('binds the selected option on change', async () => {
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

  const select = getBy('select');
  select.value = '2';
  trigger.change('select');

  expect(component.selected).toBe('2');
});
```

### How do I test form validation?

Install `@aurelia/validation` and `@aurelia/validation-html`. Bind the input with `& validate` and add a rule. An empty string alone won’t make validation fail.

```typescript
import { newInstanceForScope } from '@aurelia/kernel';
import { IValidationRules } from '@aurelia/validation';
import { IValidationController, ValidationHtmlConfiguration } from '@aurelia/validation-html';

it('requires a username', async () => {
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
});
```

---

## Lifecycle Testing

### How do I test lifecycle hooks?

```typescript
it('runs startup hooks in order', async () => {
  const calls: string[] = [];

  await createFixture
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
});
```

### How do I test detaching/unbinding?

```typescript
it('detaches before unbinding', async () => {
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
});
```

### How do I test @observable?

```typescript
import { observable } from 'aurelia';

it('reports the old and new observable values', async () => {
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
});
```

### How do I test component dispose?

```typescript
it('disposes the component when requested', async () => {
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

  expect(disposed).toBe(false);
  await fixture.stop(true);

  expect(disposed).toBe(true);
});
```

---

## Mocking & Spies

### How do I create a spy function?

```typescript
it('records the arguments of each call', () => {
  const spy = createSpy();

  spy('arg1', 'arg2');
  spy('arg3');

  expect(spy.calls.length).toBe(2);
  expect(spy.calls[0]).toEqual(['arg1', 'arg2']);
  expect(spy.calls[1]).toEqual(['arg3']);
});
```

### How do I spy on a method?

The third argument, `true`, calls through to the method on [`MyService`](#how-do-i-inject-a-service-into-my-test-component). An empty argument list appears as `[]`.

```typescript
it('records a call and returns the original result', () => {
  const service = new MyService();
  const spy = createSpy(service, 'getData', true);

  try {
    expect(service.getData()).toBe('real data');
    expect(spy.calls).toEqual([[]]);
  } finally {
    spy.restore();
  }
});
```

### How do I use mock objects?

Use a mock locator for code that takes a locator directly. Here, the key is [`MyService`](#how-do-i-inject-a-service-into-my-test-component). For a component that calls `resolve`, [register the mock in the fixture](#how-do-i-mock-a-service).

```typescript
import { MockServiceLocator } from '@aurelia/testing';

it('returns the mock for the requested key', () => {
  const mock = { getData: () => 'mock data' };
  const locator = new MockServiceLocator(new Map([[MyService, mock]]));

  expect(locator.get(MyService)).toBe(mock);
  expect(locator.calls).toEqual([['get', MyService]]);
});
```

### How do I verify method calls?

`recordCalls` wraps methods on the prototype, so restore them when the test ends.

```typescript
import { CallCollection, recordCalls, stopRecordingCalls } from '@aurelia/testing';

it('records method arguments in order', () => {
  class Lookup {
    getData(key: string) { return key.toUpperCase(); }
  }

  const calls = new CallCollection();
  recordCalls(Lookup, calls);

  try {
    const service = new Lookup();
    service.getData('param1');
    service.getData('param2');
    expect(calls.calls.map(call => call.args)).toEqual([['param1'], ['param2']]);
  } finally {
    stopRecordingCalls(Lookup);
  }
});
```

---

## Common Patterns

### How do I test error handling?

```typescript
it('shows the error from a failed load', async () => {
  const fetchData = jest.fn().mockRejectedValue(new Error('Offline'));
  const fixture = await createFixture('<span>${error}</span>', class {
    data = '';
    error = '';

    async loadData() {
      try {
        this.data = await fetchData();
      } catch (error) {
        this.error = error instanceof Error ? error.message : 'Load failed';
      }
    }
  }).started;

  fixture.assertText('');
  await fixture.component.loadData();
  await tasksSettled();
  fixture.assertText('Offline');
});
```

### How do I test conditional display?

```typescript
it('replaces the loading message with data', async () => {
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
  await tasksSettled();
  assertText('Data: Ready', { compact: true });
});
```

### How do I test promise templates?

Control when the promise resolves so you can check both states without guessing how long to wait.

```typescript
it('shows pending text until the data arrives', async () => {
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
});
```

### How do I test dynamic composition?

Check the model’s value in the composed view. Finding a host element alone won’t tell you if `activate` received the model.

```typescript
it('passes a model to the composed component', async () => {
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
});
```

---

## Troubleshooting

### Why is "Platform not set" error appearing?

Make sure [your setup file](#how-do-i-set-up-my-test-environment) runs in the test environment before the first `createFixture` call. With Jest, check `setupFilesAfterEnv`.

### Why is my component not updating after property change?

If the property has changed but the DOM still shows the previous value, wait for queued updates with [`tasksSettled`](#how-do-i-test-task-queue-operations). If the property itself is stale, check the event or async operation that should change it.

```typescript
it('waits for the queued render', async () => {
  const fixture = await createFixture('<span>${value}</span>', class {
    value = 'old';
  }).started;

  fixture.assertText('old');
  fixture.component.value = 'new';
  await tasksSettled();
  fixture.assertText('new');
});
```

### Why is "window is not defined" error appearing?

Jest’s Node environment doesn’t provide a DOM. Install `jest-environment-jsdom` and [configure Jest](#how-do-i-set-up-my-test-environment) with `testEnvironment: 'jsdom'`.

### Why is my test fixture not cleaning up?

`stop()` stops the app. `stop(true)` also disposes it and removes the test host. The [`afterEach` hook](#how-do-i-set-up-my-test-environment) skips fixtures you’ve already disposed.

```typescript
it('removes the fixture host on disposal', async () => {
  const fixture = await createFixture('<div>Test</div>').started;
  expect(fixture.testHost.isConnected).toBe(true);

  await fixture.stop(true);
  expect(fixture.testHost.isConnected).toBe(false);
});
```

### Why can't I find my element with getBy()?

Check the number of matches with `getAllBy`. If it’s zero, [inspect the rendered DOM](#how-do-i-debug-whats-rendered). If it’s more than one, narrow the selector.

```typescript
it('locates the button with a unique selector', async () => {
  const { getBy, queryBy, getAllBy } = await createFixture(
    '<button>Cancel</button><button data-test="save">Save</button>'
  ).started;

  expect(queryBy('.save')).toBeNull();
  expect(getAllBy('button')).toHaveLength(2);
  expect(getBy('[data-test="save"]')?.textContent).toBe('Save');
});
```

### Why are my lifecycle hooks not firing?

The fourth argument controls automatic startup. When it’s `false`, reading `.started` won’t start the app.

```typescript
it('runs attached on manual startup', async () => {
  const fixture = createFixture('<div>Test</div>', class {
    ready = false;
    attached() { this.ready = true; }
  }, [], false);

  expect(fixture.component.ready).toBe(false);
  await fixture.start();
  expect(fixture.component.ready).toBe(true);
});
```

### How do I debug what's rendered?

`printHtml()` logs and returns the app host’s inner HTML. To inspect without logging, read `fixture.appHost.innerHTML`.

```typescript
it('prints the app host contents', async () => {
  const fixture = await createFixture('<button>Save</button>').started;
  const html = fixture.printHtml();
  expect(html).toBe('<button>Save</button>');
});
```

### Why is my mock not being used?

Check which key the component passes to `resolve`, then register your mock under that key **before** the component is created. For `createFixture`, registrations go in the third argument. With the builder, call `.deps(...)` before `.build()`. [Assert that the mock was called](#how-do-i-mock-a-service) as well as checking the output.

---

## See Also

- [Testing Components](testing-components.md) - Detailed component testing guide
- [Testing Attributes](testing-attributes.md) - Custom attribute testing
- [Testing Value Converters](testing-value-converters.md) - Value converter testing
- [Fluent API](fluent-api.md) - Advanced fixture builder API
- [Mocks and Spies](mocks-spies.md) - Detailed mocking strategies
- [Advanced Testing](advanced-testing.md) - Advanced techniques
