# Fluent API for `createFixture`

You can pass a template, a root component and its dependencies to `createFixture` in one call, or supply them one at a time with the fluent API. Both give you the same fixture.

## Understanding the Fluent API

Use the [Jest and DOM setup](./README.md). Put all the examples on this page in one spec file, starting with these imports and classes:

```typescript
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';
import { bindable, customElement } from 'aurelia';

class Order {
  status = 'Packed';
}

@customElement({
  name: 'order-status',
  template: '<span>${value}</span>',
})
class OrderStatus {
  @bindable value = '';
}
```

`Order` is the fixture's root component. Its template uses the `<order-status>` custom element to display the current status.

### Legacy Approach vs. Fluent API

The direct call takes the template first, followed by the root component and an array of registrations:

```typescript
it('shows the initial order status', async () => {
  const fixture = createFixture(
    '<order-status value.bind="status"></order-status>',
    Order,
    [OrderStatus],
  );

  try {
    await fixture.startPromise;
    fixture.assertText('order-status span', 'Packed');
  } finally {
    await fixture.stop(true);
  }
});
```

With the fluent API, `.component(Order)` supplies the root and `.deps(OrderStatus)` registers the child. Call `.build()` to create the fixture and start the app. You don't need a separate call to `start()`.

### Available Fluent API Methods

| Method | What it supplies |
| --- | --- |
| `.html(...)` | The root template, as a string or a [tagged template literal](#using-tagged-template-literals). |
| `.component(...)` | The root class or object you'll access through `fixture.component`. |
| `.deps(...)` | Registrations, passed as separate arguments. |
| `.config(...)` | [Options for the app](#with-configuration-options). |
| `.build()` | The fixture. Await `fixture.startPromise` before checking the DOM. |

### Fluent API in Action: Example Test

Change `status` on the order and check the child's `<span>`. Checking `fixture.component.status` would only tell you that your assignment worked.

```typescript
it('updates the displayed status when the order ships', async () => {
  const fixture = createFixture
    .deps(OrderStatus)
    .component(Order)
    .html('<order-status value.bind="status"></order-status>')
    .build();

  try {
    await fixture.startPromise;
    fixture.assertText('order-status span', 'Packed');

    fixture.component.status = 'Shipped';
    await tasksSettled();
    fixture.assertText('order-status span', 'Shipped');
  } finally {
    await fixture.stop(true);
  }
});
```

## Advantages of the Fluent API

The direct call works well for a short template and a root class. The chain lets you add options without counting argument positions. For example, you can configure a form with `.config()` and `.html()` alone. In either style, TypeScript infers the type of `fixture.component` from the root you supply.

## Advanced Fluent API Examples

### Using Tagged Template Literals

JavaScript evaluates `${label}` when you call the `.html` tag. Escape the dollar sign in `\${status}` so Aurelia receives `${status}` and binds it to the order. The label stays the same when the status changes.

```typescript
it('keeps the label and updates the bound status', async () => {
  const label = 'Status';
  const fixture = createFixture
    .component(Order)
    .html`<p>${label}: \${status}</p>`
    .build();

  try {
    await fixture.startPromise;
    fixture.assertText('p', 'Status: Packed');

    fixture.component.status = 'Shipped';
    await tasksSettled();
    fixture.assertText('p', 'Status: Shipped');
  } finally {
    await fixture.stop(true);
  }
});
```

### With Custom Element Definition

To supply a partial definition for the root, start with `.html()` and pass the definition as the second argument to the chained `.component()`. The `createFixture.component(...)` entry point takes only the component.

Here the root declares `OrderStatus` as a dependency, so you can leave out `.deps()`.

```typescript
it('finds the child through the root definition', async () => {
  const fixture = createFixture
    .html('<order-status value.bind="status"></order-status>')
    .component(Order, { dependencies: [OrderStatus] })
    .build();

  try {
    await fixture.startPromise;
    fixture.assertText('order-status span', 'Packed');
  } finally {
    await fixture.stop(true);
  }
});
```

### With Configuration Options

By default, Aurelia prevents a form without an `action` from submitting. Pass `allowActionlessForm: true` to let the browser handle it. You can test whether Aurelia cancels the event without navigating away.

```typescript
it.each([
  { allowActionlessForm: false, canceled: true },
  { allowActionlessForm: true, canceled: false },
])('cancels submit: $canceled', async ({ allowActionlessForm, canceled }) => {
  const fixture = createFixture
    .config({ allowActionlessForm })
    .html('<form></form>')
    .build();

  try {
    await fixture.startPromise;
    const event = new Event('submit', { bubbles: true, cancelable: true });
    fixture.getBy('form').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(canceled);
  } finally {
    await fixture.stop(true);
  }
});
```

### Alternative Entry Points

You can start the chain with `.deps()`, `.component()`, `.html()` or `.config()`, as the examples above do. Only `.html()` and `.build()` are required. If you omit `.component()`, Aurelia supplies an empty root component, as in the form test.
