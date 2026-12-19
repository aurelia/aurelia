# Testing Components

A component can show the right name at startup and still miss an update. Give the component a name, change it through the parent, and check the text after each step.

## Testing Strategy

Choose the root of your fixture based on the action you want to test:

- To change a bindable, render the custom element inside a parent and change the parent's data.
- To call a view-model method directly, pass that view model as the second argument to `createFixture`.

In both cases, `fixture.component` is the **root** view model. Registering a child in the third argument makes it available to the template. It doesn't make that child the root.

### Example Component

The examples use a single `components.spec.ts` file. Start with these imports and add the tests below. The inline template lets you run the example without an HTML loader.

{% code title="components.spec.ts" %}
```typescript
import { bindable, customElement, INode } from 'aurelia';
import { DI, IEventAggregator, Registration, resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

@customElement({
  name: 'person-detail',
  template: '<p>${name} is ${age} years old.</p>',
})
class PersonDetail {
  @bindable name = '';
  @bindable age = 0;
}
```
{% endcode %}

### Writing the Test

#### Test Setup

Follow the [Jest and JSDOM setup](README.md#getting-started) to initialize the Aurelia testing platform. The TypeScript examples use standard decorators. The [state example](#testing-state-management-integration) also needs `@aurelia/state`.

#### Test Implementation

{% code title="components.spec.ts" %}
```typescript
it('updates the displayed name when the parent selects someone else', async () => {
  const fixture = createFixture(
    '<person-detail name.bind="personName" age.bind="age"></person-detail>',
    class Parent {
      personName = 'Alice';
      age = 30;
    },
    [PersonDetail],
  );

  try {
    await fixture.startPromise;
    fixture.assertText('p', 'Alice is 30 years old.');

    fixture.component.personName = 'Bob';
    await tasksSettled();
    fixture.assertText('p', 'Bob is 30 years old.');
  } finally {
    await fixture.stop(true);
  }
});
```
{% endcode %}

Try replacing `name.bind="personName"` with `name="Alice"`. The first assertion still passes. The second catches the broken binding.

`createFixture` starts the app by default. Await `startPromise` before checking the initial view and `tasksSettled()` after changing the parent so Aurelia can update the DOM. The `finally` block stops and disposes the fixture even if an assertion fails.

## Testing Components with Dependencies

### Example with a Dependency

To check that the view uses a formatter, give the formatter a distinctive return value. Test both the arguments it receives and the text the view displays.

```typescript
class PersonFormatter {
  format(name: string, age: number) {
    return `${name}, ${age}`;
  }
}

class Profile {
  private formatter = resolve(PersonFormatter);
  name = 'Bob';
  age = 40;

  get details() {
    return this.formatter.format(this.name, this.age);
  }
}

it('displays the details returned by the formatter', async () => {
  const format = jest.fn(() => 'Bob (40)');
  const fixture = createFixture('<p>${details}</p>', Profile, [
    Registration.instance(PersonFormatter, { format }),
  ]);

  try {
    await fixture.startPromise;
    expect(format).toHaveBeenCalledWith('Bob', 40);
    fixture.assertText('p', 'Bob (40)');
  } finally {
    await fixture.stop(true);
  }
});
```

## Advanced Testing Patterns

### Testing Component Lifecycle

To check the order of lifecycle hooks, record each call. Check the list once while the view is attached and again after stopping the fixture.

```typescript
it('detaches the component only when the fixture stops', async () => {
  class Panel {
    calls: string[] = [];

    created() {
      this.calls.push('created');
    }

    attached() {
      this.calls.push('attached');
    }

    detaching() {
      this.calls.push('detaching');
    }
  }

  const fixture = createFixture('<section></section>', Panel);
  try {
    await fixture.startPromise;
    expect(fixture.component.calls).toEqual(['created', 'attached']);
  } finally {
    await fixture.stop(true);
  }
  expect(fixture.component.calls).toEqual(['created', 'attached', 'detaching']);
});
```

### Testing Component Events and Communication

If a button publishes a message through `IEventAggregator`, subscribe through the fixture's container and click the button. A [DOM event](#testing-custom-events) needs a different listener.

```typescript
it('publishes the selected item when clicked', async () => {
  class ItemPicker {
    private events = resolve(IEventAggregator);
    item = { id: 1, name: 'Coffee' };

    select() {
      this.events.publish('item-selected', this.item);
    }
  }

  const fixture = createFixture('<button click.trigger="select()">Select</button>', ItemPicker);
  const receive = jest.fn();
  const subscription = fixture.container.get(IEventAggregator).subscribe('item-selected', receive);
  try {
    await fixture.startPromise;
    expect(receive).not.toHaveBeenCalled();
    fixture.trigger.click('button');
    expect(receive).toHaveBeenCalledWith(fixture.component.item, 'item-selected');
  } finally {
    subscription.dispose();
    await fixture.stop(true);
  }
});
```

### Testing Async Operations

Hold the request open until you've checked the loading message. `tasksSettled()` waits for Aurelia's queued work. It doesn't resolve the service's promise for you.

```typescript
const IProfileService = DI.createInterface<{ fetchName(): Promise<string> }>('IProfileService');

class ProfileLoader {
  private service = resolve(IProfileService);
  loading = false;
  name = '';
  error = '';

  async load() {
    this.loading = true;
    this.error = '';
    try {
      this.name = await this.service.fetchName();
    } catch {
      this.error = 'Could not load profile';
    } finally {
      this.loading = false;
    }
  }
}

function createProfileFixture(fetchName: () => Promise<string>) {
  return createFixture(
    `<p if.bind="loading">Loading...</p>
     <p if.bind="error" role="alert">\${error}</p>
     <strong>\${name}</strong>`,
    ProfileLoader,
    [Registration.instance(IProfileService, { fetchName })],
  );
}

it('shows a loading message until the name arrives', async () => {
  let finish!: (name: string) => void;
  const request = new Promise<string>(resolveName => {
    finish = resolveName;
  });
  const fixture = createProfileFixture(() => request);

  try {
    await fixture.startPromise;
    expect(fixture.queryBy('p')).toBeNull();

    const loading = fixture.component.load();
    await tasksSettled();
    fixture.assertText('p', 'Loading...');

    finish('Alice');
    await loading;
    await tasksSettled();
    expect(fixture.queryBy('p')).toBeNull();
    fixture.assertText('strong', 'Alice');
  } finally {
    await fixture.stop(true);
  }
});
```

Keep `createProfileFixture` for the [retry test](#error-testing-patterns).

### Testing State Management Integration

Register the state plugin with initial data and an action handler. Reading the initial name checks the binding at startup. Dispatching `sign-out` checks that `@fromState` also receives updates.

```typescript
import { fromState, IStore, StateDefaultConfiguration } from '@aurelia/state';

@customElement({ name: 'user-badge', template: '<p>${name}</p>' })
class UserBadge {
  @fromState((state: { name: string }) => state.name)
  name = '';
}

it('replaces the signed-in name after sign-out', async () => {
  const state = StateDefaultConfiguration.init(
    { name: 'Alice' },
    (current, action) => action === 'sign-out' ? { name: 'Guest' } : current,
  );
  const fixture = createFixture('<user-badge></user-badge>', class App {}, [UserBadge, state]);

  try {
    await fixture.startPromise;
    fixture.assertText('p', 'Alice');

    await fixture.container.get(IStore).dispatch('sign-out');
    await tasksSettled();
    fixture.assertText('p', 'Guest');
  } finally {
    await fixture.stop(true);
  }
});
```

### Testing Conditional Rendering

Check the hidden, empty, and populated states separately. Looking only for the item count would miss a stale “No items found” message.

```typescript
it('shows the empty message only while the open list is empty', async () => {
  const fixture = createFixture(
    `<section if.bind="open">
       <p if.bind="items.length">Found \${items.length} items</p>
       <p else>No items found</p>
     </section>`,
    class Results {
      open = false;
      items: string[] = [];
    },
  );

  try {
    await fixture.startPromise;
    expect(fixture.queryBy('section')).toBeNull();

    fixture.component.open = true;
    await tasksSettled();
    fixture.assertText('p', 'No items found');

    fixture.component.items = ['Coffee', 'Tea'];
    await tasksSettled();
    fixture.assertText('p', 'Found 2 items');
  } finally {
    await fixture.stop(true);
  }
});
```

`assertText('p', ...)` requires exactly one match. It fails if the old paragraph is still there alongside the new one.

### Testing Component Performance

Use a representative list to check that the component renders all its rows. If the binding breaks and renders nothing, a test that checks only elapsed time can still pass.

```typescript
it('renders every row in a large list', async () => {
  const fixture = createFixture(
    '<ul><li repeat.for="item of items">${item}</li></ul>',
    class ItemList {
      items = Array.from({ length: 1_000 }, (_, i) => `Item ${i + 1}`);
    },
  );

  try {
    await fixture.startPromise;
    expect(fixture.getAllBy('li')).toHaveLength(1_000);
    fixture.assertText('li:last-child', 'Item 1000');
  } finally {
    await fixture.stop(true);
  }
});
```

[Measure rendering](advanced-testing.md#render-performance-testing) in a browser on the devices you support. A JSDOM test can't tell you when the browser paints the list. To investigate a leak, compare heap snapshots after repeated mount and disposal cycles and look for retained components. A missing heap measurement isn't evidence of zero growth.

## Complete Fixture API Reference

For the full set of signatures, see `IFixture` in `@aurelia/testing`. The next three tests share this editor so you can compare the helpers on the same form.

```typescript
function createEditor() {
  return createFixture(
    `<h1>Edit profile</h1>
     <label>Name
       <input type="text" autocomplete="name" value.bind="name" keydown.trigger="onKey($event)">
     </label>
     <label><input type="checkbox" checked.bind="notify"> Send updates</label>
     <button class="btn primary" click.trigger="save()">Save</button>
     <output>\${saved}</output>`,
    class Editor {
      name = 'Alice';
      notify = true;
      saved = '';

      onKey(event: KeyboardEvent) {
        if (event.key === 'Enter') this.save();
      }

      save() {
        this.saved = this.name;
      }
    },
  );
}
```

### Query Methods

Use `getBy` when exactly one element must exist. Use `queryBy` for an optional element: it returns `null` if nothing matches. Both throw on multiple matches. Use `getAllBy` for a collection.

```typescript
it('offers one save button and two input fields', async () => {
  const fixture = createEditor();
  try {
    await fixture.startPromise;
    expect(fixture.getBy('button').disabled).toBe(false);
    expect(fixture.getAllBy('input')).toHaveLength(2);
    expect(fixture.queryBy('[role="alert"]')).toBeNull();
  } finally {
    await fixture.stop(true);
  }
});
```

### Assertion Methods

`assertValue` and `assertChecked` read the current control properties. `assertAttr` reads a markup attribute. For example, typing in a text box changes the `value` property without changing the `value` attribute.

```typescript
it('opens the editor with updates enabled', async () => {
  const fixture = createEditor();
  try {
    await fixture.startPromise;
    fixture.assertText('h1', 'Edit profile');
    fixture.assertTextContain('Send updates');
    fixture.assertAttr('input[type="text"]', 'autocomplete', 'name');
    fixture.assertValue('input[type="text"]', 'Alice');
    fixture.assertChecked('input[type="checkbox"]', true);
    fixture.assertClass('button', 'primary');
    fixture.assertClassStrict('button', 'btn', 'primary');
  } finally {
    await fixture.stop(true);
  }
});
```

`assertClass` allows extra classes. `assertClassStrict` rejects them. Use `assertHtml` for inner HTML, `assertStyles` for inline styles, and `assertAttrNS` for namespaced attributes.

### Event Triggering

`type` sets the control's value and dispatches an `input` event. It doesn't simulate individual keystrokes, so send Enter separately.

```typescript
it('saves the current name with Enter or a click', async () => {
  const fixture = createEditor();
  try {
    await fixture.startPromise;
    const field = 'input[type="text"]';
    fixture.type(field, 'Bob');
    fixture.trigger.keydown(field, { key: 'Tab' });
    await tasksSettled();
    fixture.assertText('output', '');

    fixture.trigger.keydown(field, { key: 'Enter' });
    await tasksSettled();
    fixture.assertText('output', 'Bob');

    fixture.type(field, 'Carla');
    fixture.trigger.click('button');
    await tasksSettled();
    fixture.assertText('output', 'Carla');
  } finally {
    await fixture.stop(true);
  }
});
```

For other events, supply the name directly, as in `fixture.trigger('button', 'mousedown', { clientX: 100 })`. Testing actual scroll positions with `fixture.scrollBy` requires an environment that implements element scrolling.

### Utility Methods

- `fixture.printHtml()` logs and returns the app host's inner HTML. Check it when a selector fails.
- `fixture.createEvent('item-selected', { detail: 1 })` creates a custom event. Call `dispatchEvent` on the target to send it.
- `fixture.hJsx('span', { class: 'badge' }, 'New')` creates a detached element in the fixture's document.

### Error Testing Patterns

Reuse [the profile loader](#testing-async-operations). Have the service reject once, then return a name. The second call should remove the alert as well as display the result.

```typescript
it('clears the error when the user retries successfully', async () => {
  const fetchName = jest.fn<Promise<string>, []>()
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce('Alice');
  const fixture = createProfileFixture(fetchName);

  try {
    await fixture.startPromise;
    await fixture.component.load();
    await tasksSettled();
    fixture.assertText('[role="alert"]', 'Could not load profile');
    expect(fixture.component.loading).toBe(false);

    await fixture.component.load();
    await tasksSettled();
    expect(fixture.queryBy('[role="alert"]')).toBeNull();
    fixture.assertText('strong', 'Alice');
  } finally {
    await fixture.stop(true);
  }
});
```

### Testing Custom Events

Listen on the parent, then click the child's button. Dispatching the event yourself from the test would skip the behavior you're trying to check.

```typescript
@customElement({
  name: 'item-button',
  template: '<button click.trigger="select()">Select</button>',
})
class ItemButton {
  private host = resolve(INode);
  @bindable itemId = 0;

  select() {
    this.host.dispatchEvent(new CustomEvent('item-selected', {
      bubbles: true,
      detail: this.itemId,
    }));
  }
}

it('sends the selected ID to the parent', async () => {
  const fixture = createFixture(
    '<item-button item-id.bind="id"></item-button>',
    class Parent { id = 42; },
    [ItemButton],
  );
  const receive = jest.fn();
  try {
    await fixture.startPromise;
    fixture.appHost.addEventListener('item-selected', receive);
    fixture.trigger.click('button');
    expect(receive).toHaveBeenCalledTimes(1);
    expect(receive).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'item-selected', detail: 42 }),
    );
  } finally {
    fixture.appHost.removeEventListener('item-selected', receive);
    await fixture.stop(true);
  }
});
```

Remove `bubbles: true` and the parent no longer receives the event. A listener on `item-button` itself would miss that regression.

## Best Practices for Advanced Testing

### 1. **Test Organization**

Group tests by the behavior someone can observe. Name the action and its expected result so a failed assertion points to a specific interaction.

### 2. **Async Testing**

Await the operation that produces the data, then let Aurelia update the view. If the operation is still pending, check its loading state before completing it.

### 3. **Mocking Strategies**

Register replacements in the third argument to `createFixture`. Check that the component uses the replacement, not just that the mock returns the expected value.

### 4. **Performance Testing**

Check the rendered output before comparing timings. Keep browser measurements separate from functional tests.

### 5. **Error Handling**

If the component handles a failure, test the resulting view. If it passes the error to the caller, assert the rejection instead, for example `await expect(request).rejects.toThrow('Offline')`.

## Conclusion

If a method is missing on `fixture.component`, check the second argument to `createFixture`. If you passed `class Parent {}`, you're testing through the parent. Use the child's UI or make its view model the fixture root.

## Next Steps

- [Advanced Testing Techniques](advanced-testing.md)
- [Testing Attributes](testing-attributes.md)
- [Testing Value Converters](testing-value-converters.md)
- [Mocks and Spies](mocks-spies.md)
