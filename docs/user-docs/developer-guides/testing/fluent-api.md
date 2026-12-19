# Fluent API for `createFixture`

Aurelia's testing library enhances the developer experience by offering a Fluent API for creating test fixtures. This API provides a more readable, flexible, and chainable way to set up component tests. With the Fluent API, you can incrementally build your test fixture, making the configuration of your tests more intuitive and maintainable.

## Understanding the Fluent API

The Fluent API for `createFixture` comprises a series of chainable methods that allow you to configure each aspect of your test fixture in a step-by-step manner. This methodical approach to building test fixtures is particularly beneficial when dealing with complex setups or when you need to express the configuration in a more descriptive way.

Use the [Jest setup](README.md#how-do-i-set-up-my-test-environment), which disposes of fixtures after each test. Put the examples in one spec file, starting with these imports and classes:

```typescript
import { bindable, customElement } from 'aurelia';
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

class AppRoot {
  message = 'Expected content';
}

@customElement({ name: 'my-element', template: '<span>${message}</span>' })
class MyCustomElement {
  @bindable message = 'Hello';
}
```

### Legacy Approach vs. Fluent API

Previously, creating a test fixture required passing all configuration parameters to the `createFixture` function in a single call, which could become unwieldy as the number of configurations grew:

```typescript
// Legacy approach - still works
const direct = () => createFixture(
  '<my-element></my-element>',
  AppRoot,
  [MyCustomElement]
);
```

With the introduction of the Fluent API, you can now configure your test fixture using several self-explanatory methods, each responsible for a specific part of the setup:

```typescript
// Fluent API approach
const fluent = () => createFixture
  .component(AppRoot)
  .deps(MyCustomElement)
  .html('<my-element></my-element>')
  .build(); // build() must be called to create the fixture

it('renders the same element either way', async () => {
  for (const create of [direct, fluent]) {
    const { appHost, startPromise, stop } = create();
    await startPromise; // Wait for the fixture to be ready
    expect(appHost.textContent).toBe('Hello');
    await stop(true);
  }
});
```

### Available Fluent API Methods

The Fluent API provides the following methods, which can be chained together to configure your test fixture:

- `.component(component)`: Specifies the root component class for the test fixture. The entry point takes one argument. When chained after another method, `.component()` optionally accepts a custom element definition.
- `.deps(...dependencies: unknown[])`: Registers additional dependencies required by the test or the components under test.
- `.html(template: string)`: Sets the HTML template for the test as a string.
- `.html(template: TemplateStringsArray, ...values: TemplateValues<T>[])`: Sets the HTML template using tagged template literals with interpolation.
- `.config(config: IFixtureConfig)`: Sets fixture configuration options.
- `.build()`: **Required** - Finalizes the configuration and builds the test fixture. Returns an `IFixture<T>` object.

**Note**: The `.build()` method is required to create the fixture. The fixture starts automatically.

### Fluent API in Action: Example Test

Consider the `MyCustomElement` that we registered as a dependency of `AppRoot`. The following example demonstrates how to use the Fluent API to create a test fixture for this component:

```typescript
describe('MyCustomElement', () => {
  it('renders correctly', async () => {
    // Incrementally configure the test fixture using the Fluent API
    const { appHost, component, startPromise, stop } = createFixture
      .component(AppRoot)
      .deps(MyCustomElement)
      .html('<my-element message.bind="message"></my-element>')
      .build(); // build() is required

    // Await the startPromise to ensure the component is fully initialized
    await startPromise;

    // Perform assertions on appHost to verify the correct rendering of MyCustomElement
    expect(appHost.querySelector('my-element')).not.toBeNull();
    expect(appHost.textContent).toContain('Expected content');

    component.message = 'Updated content';
    await tasksSettled();
    expect(appHost.textContent).toContain('Updated content');

    // Always clean up
    await stop(true);
  });
});
```

In this example, the Fluent API clearly outlines each step of the test fixture setup. It begins by defining the root component, registers the child as a dependency, and sets the HTML template. Finally, the fixture is built and started, and the test awaits the `startPromise` before performing assertions.

## Advantages of the Fluent API

The Fluent API offers several advantages over the traditional approach:

- **Readability**: The step-by-step configuration makes the test setup easier to read and understand.
- **Maintainability**: It's easier to update and maintain tests as configurations can be changed independently without affecting the entire setup.
- **Flexibility**: The API allows for dynamic adjustments to the test setup, accommodating various testing scenarios.
- **Type Safety**: The fluent API provides TypeScript support with proper type inference for components.
- **Template Interpolation**: Support for tagged template literals with component property access.

By employing the Fluent API, developers can write more coherent and expressive tests, enhancing the overall testing experience in Aurelia 2 applications.

## Advanced Fluent API Examples

### Using Tagged Template Literals

```typescript
it('interpolates the component message', async () => {
  const { appHost, startPromise, stop } = createFixture
    .component(class App { message = 'Hello'; })
    .html`<div>\${message} World</div>`
    .build();

  await startPromise;
  expect(appHost.textContent).toBe('Hello World');
  await stop(true);
});
```

### With Custom Element Definition

```typescript
it('uses the dependencies in the root definition', async () => {
  const { assertText } = await createFixture
    .html('<my-element></my-element>')
    .component(class MyComponent {}, { dependencies: [MyCustomElement] })
    .build()
    .started;

  assertText('my-element', 'Hello');
});
```

### With Configuration Options

```typescript
it.each([false, true])('sets allowActionlessForm to %s', async allowActionlessForm => {
  const { getBy } = await createFixture
    .component(class FormComponent {})
    .config({ allowActionlessForm })
    .html('<form><button type="submit">Submit</button></form>')
    .build()
    .started;

  const event = new Event('submit', { bubbles: true, cancelable: true });
  getBy('form').dispatchEvent(event);
  expect(event.defaultPrevented).toBe(!allowActionlessForm);
});
```

### Alternative Entry Points

The fluent API can be started from different methods:

```typescript
// Start with HTML
const fixture1 = () => createFixture
  .html('<div>Test</div>')
  .component(AppRoot)
  .build();

// Start with component
const fixture2 = () => createFixture
  .component(AppRoot)
  .html('<div>${message}</div>')
  .build();

// Start with dependencies
const fixture3 = () => createFixture
  .deps(MyCustomElement)
  .component(AppRoot)
  .html('<my-element></my-element>')
  .build();

it('renders each fixture', async () => {
  const { appHost: first } = await fixture1().started;
  const { appHost: second } = await fixture2().started;
  const { appHost: third } = await fixture3().started;

  expect(first.textContent).toBe('Test');
  expect(second.textContent).toBe('Expected content');
  expect(third.textContent).toBe('Hello');
});
```

**Important**: You must call `.html()` and `.build()` to create a valid fixture. Other methods are optional and can appear in any order.
