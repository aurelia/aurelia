# Testing Components

Testing components in Aurelia 2 is a straightforward process thanks to the framework's design and the utilities provided by the `@aurelia/testing` package. This guide will walk you through the steps to test your components effectively, ensuring they work as expected within the context of a view.

In Aurelia, a component typically consists of a view (HTML) and a view model (JavaScript or TypeScript). To ensure the quality and correctness of your components, you should write tests that cover both aspects. Testing components involves checking that the view renders correctly with given data and that the view model behaves as intended when interacting with the view.

## Testing Strategy

When testing components, we will focus on integration tests that involve both the view and view model. This approach allows us to verify the component as a whole, as it would function within an Aurelia application.

### Example Component

For demonstration purposes, we will use a simple `PersonDetail` component with bindable properties `name` and `age`.

Add the TypeScript examples on this page to the same `person-detail.spec.ts` file. The examples include the templates inline so Jest doesn't need an HTML loader.

{% code title="person-detail.spec.ts" %}
```typescript
import { bindable, customElement } from 'aurelia';

@customElement({
    name: 'person-detail',
    template: '<p>Person is called ${name} and is ${age} years old.</p>'
})
export class PersonDetail {
    @bindable name = '';
    @bindable age = 0;
}
```
{% endcode %}

### Writing the Test

We aim to test that the `PersonDetail` component renders the expected text when provided with `name` and `age` properties.

#### Test Setup

Before writing the test, ensure your environment is correctly set up for testing. Refer to the [Jest and JSDOM setup](README.md#getting-started) section for details on how to initialize the Aurelia testing platform.

#### Test Implementation

Create a test file for your component, such as `person-detail.spec.ts`, and implement your tests using the syntax of your chosen test runner. The following example uses Jest:

{% code title="person-detail.spec.ts" %}
```typescript
import { createFixture } from '@aurelia/testing';
import { tasksSettled } from '@aurelia/runtime';

describe('PersonDetail component', () => {
  it('renders the name and age correctly', async () => {
    const { appHost, component, startPromise, stop } = createFixture(
      '<person-detail name.bind="testName" age.bind="testAge"></person-detail>',
      class App {
        testName = 'Alice';
        testAge = 30;
      },
      [PersonDetail]
    );

    await startPromise;

    expect(appHost.textContent).toContain('Person is called Alice and is 30 years old.');

    component.testName = 'Bob';
    await tasksSettled();
    expect(appHost.textContent).toContain('Person is called Bob and is 30 years old.');

    // Use stop(true) instead of deprecated tearDown()
    await stop(true);
  });

  // Additional tests...
});
```
{% endcode %}

`component` is the root view model (`App`), not the nested `PersonDetail`. Try replacing `name.bind="testName"` with `name="Alice"`. The first assertion still passes, but the second catches the broken binding.

In this example, `createFixture` is used to instantiate the component with a test context, binding `name` and `age` to specified values. We then assert that the component's text content includes the correct information. After the test completes, `stop(true)` cleans up the component instance to avoid memory leaks and ensure test isolation.

## Testing Components with Dependencies

If your component has dependencies, such as services or other custom elements, you'll need to register these within the Aurelia testing container.

### Example with a Dependency

Assume `PersonDetail` depends on a `PersonFormatter` service. We'll call this version `FormattedPersonDetail` to keep both examples in the same file:

```typescript
import { resolve } from '@aurelia/kernel';

export class PersonFormatter {
    format(name: string, age: number) {
        return `${name}, ${age}`;
    }
}

@customElement({ name: 'person-detail', template: '<p>${formattedDetails}</p>' })
export class FormattedPersonDetail {
    private personFormatter = resolve(PersonFormatter);
    @bindable name = '';
    @bindable age = 0;

    get formattedDetails() {
        return this.personFormatter.format(this.name, this.age);
    }
}
```

To test this component, you can create a mock `PersonFormatter` and register it with the Aurelia container:

```typescript
import { Registration } from 'aurelia';

describe('PersonDetail with PersonFormatter dependency', () => {
  it('formats the details using PersonFormatter', async () => {
    const mockPersonFormatter = {
      format: jest.fn().mockImplementation((name, age) => `Formatted: ${name}, age ${age}`),
    };

    const { appHost, startPromise, stop } = createFixture(
      '<person-detail name.bind="testName" age.bind="testAge"></person-detail>',
      class App {
        testName = 'Bob';
        testAge = 40;
      },
      [FormattedPersonDetail, Registration.instance(PersonFormatter, mockPersonFormatter)]
    );

    await startPromise;

    expect(mockPersonFormatter.format).toHaveBeenCalledWith('Bob', 40);
    expect(appHost.textContent).toContain('Formatted: Bob, age 40');

    await stop(true);
  });
});
```

In the test above, we use Jest's `jest.fn()` to create a mock implementation of `PersonFormatter`. We then verify that the mock's `format` method is called with the correct arguments and that the component's text content includes the formatted details.

## Advanced Testing Patterns

### Testing Component Lifecycle

Components have lifecycle hooks that can be tested to ensure proper behavior:

```typescript
@customElement({ name: 'lifecycle-component', template: '' })
export class LifecycleComponent {
  created(): void {
    this.initializeData();
  }

  attached(): void {
    this.setupEventListeners();
  }

  detaching(): void {
    this.cleanupEventListeners();
  }

  initializeData(): void {
    // initialization logic
  }

  setupEventListeners(): void {
    // event setup logic
  }

  cleanupEventListeners(): void {
    // cleanup logic
  }
}
```

Test the lifecycle hooks:

```typescript
describe('LifecycleComponent', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('calls lifecycle hooks in correct order', async () => {
    const initializeSpy = jest.spyOn(LifecycleComponent.prototype, 'initializeData');
    const setupSpy = jest.spyOn(LifecycleComponent.prototype, 'setupEventListeners');
    const cleanupSpy = jest.spyOn(LifecycleComponent.prototype, 'cleanupEventListeners');

    const { startPromise, stop } = createFixture(
      '<lifecycle-component></lifecycle-component>',
      class App {},
      [LifecycleComponent]
    );

    await startPromise;

    expect(initializeSpy).toHaveBeenCalled();
    expect(setupSpy).toHaveBeenCalled();
    expect(initializeSpy.mock.invocationCallOrder[0]).toBeLessThan(setupSpy.mock.invocationCallOrder[0]);
    expect(cleanupSpy).not.toHaveBeenCalled();

    await stop(true);

    expect(cleanupSpy).toHaveBeenCalled();
  });
});
```

### Testing Component Events and Communication

Test components that publish messages through the event aggregator. For DOM events, see [Testing Custom Events](#testing-custom-events).

```typescript
import { IEventAggregator } from 'aurelia';

@customElement({
  name: 'event-component',
  template: '<button click.trigger="handleClick()">Select</button>'
})
export class EventComponent {
  private ea = resolve(IEventAggregator);

  @bindable item: any;

  handleClick(): void {
    this.ea.publish('item-selected', this.item);
  }
}
```

Test event publishing:

```typescript
describe('EventComponent', () => {
  it('publishes event when clicked', async () => {
    const mockEA = {
      publish: jest.fn()
    };

    const { appHost, startPromise, stop } = createFixture(
      '<event-component item.bind="testItem"></event-component>',
      class App {
        testItem = { id: 1, name: 'Test' };
      },
      [EventComponent, Registration.instance(IEventAggregator, mockEA)]
    );

    await startPromise;

    expect(mockEA.publish).not.toHaveBeenCalled();
    const button = appHost.querySelector('button')!;
    button.click();

    expect(mockEA.publish).toHaveBeenCalledWith('item-selected', { id: 1, name: 'Test' });

    await stop(true);
  });
});
```

### Testing Async Operations

Test components with async operations using task queue utilities:

```typescript
import { DI } from '@aurelia/kernel';

const DataService = DI.createInterface<{
  fetchData(): Promise<{ data: number[] }>;
}>('DataService');

export class AsyncComponent {
  @bindable loading = false;
  @bindable data: any[] = [];

  private dataService = resolve(DataService);

  async loadData(): Promise<void> {
    this.loading = true;
    try {
      const response = await this.dataService.fetchData();
      this.data = response.data;
    } finally {
      this.loading = false;
    }
  }
}
```

Test async operations:

```typescript
describe('AsyncComponent', () => {
  it('handles async data loading', async () => {
    let finish!: (response: { data: number[] }) => void;
    const request = new Promise<{ data: number[] }>(resolveRequest => {
      finish = resolveRequest;
    });
    const mockDataService = {
      fetchData: jest.fn().mockReturnValue(request)
    };

    const { appHost, component, startPromise, stop } = createFixture(
      '<span if.bind="loading">Loading...</span><span>${data.length} items</span>',
      AsyncComponent,
      [Registration.instance(DataService, mockDataService)]
    );

    await startPromise;

    // Access the component instance through the fixture's component property
    const componentInstance = component;
    // Start the async operation
    const loadPromise = componentInstance.loadData();
    // Verify loading state
    expect(componentInstance.loading).toBe(true);
    await tasksSettled();
    expect(appHost.textContent).toContain('Loading...');

    // Wait for completion
    finish({ data: [1, 2, 3] });
    await loadPromise;
    await tasksSettled();
    // Verify final state
    expect(componentInstance.loading).toBe(false);
    expect(componentInstance.data).toEqual([1, 2, 3]);
    expect(mockDataService.fetchData).toHaveBeenCalled();
    expect(appHost.textContent).not.toContain('Loading...');
    expect(appHost.textContent).toContain('3 items');

    await stop(true);
  });
});
```

### Testing State Management Integration

Test components that use state management:

```typescript
import { fromState, IStore, StateDefaultConfiguration } from '@aurelia/state';

interface State {
  user: { name: string; isLoggedIn: boolean };
}

export class StateComponent {
  @fromState((state: State) => state.user.name)
  userName = '';

  @fromState((state: State) => state.user.isLoggedIn)
  isLoggedIn = false;
}
```

Test state bindings:

```typescript
describe('StateComponent', () => {
  it('updates when state changes', async () => {
    const state = StateDefaultConfiguration.init(
      { user: { name: 'John', isLoggedIn: true } },
      (current, action) => action === 'sign-out'
        ? { user: { name: 'Guest', isLoggedIn: false } }
        : current
    );

    const { component, container, appHost, startPromise, stop } = createFixture(
      '<p>${userName}</p>',
      StateComponent,
      [state]
    );

    await startPromise;

    // Access component instance directly through fixture's component property
    expect(component.userName).toBe('John');
    expect(component.isLoggedIn).toBe(true);
    expect(appHost.textContent).toContain('John');

    await container.get(IStore).dispatch('sign-out');
    await tasksSettled();
    expect(component.isLoggedIn).toBe(false);
    expect(appHost.textContent).toContain('Guest');

    await stop(true);
  });
});
```

### Testing Conditional Rendering

Test components with conditional rendering logic:

```typescript
@customElement({
  name: 'conditional-component',
  template: `<div if.bind="showContent">
    <p if.bind="hasItems">Found \${items.length} items</p>
    <p else>No items found</p>
  </div>`
})
export class ConditionalComponent {
  @bindable showContent = false;
  @bindable items: any[] = [];

  get hasItems(): boolean {
    return this.items && this.items.length > 0;
  }
}
```

Test conditional rendering:

```typescript
describe('ConditionalComponent', () => {
  it('shows content based on conditions', async () => {
    const { appHost, component, startPromise, stop } = createFixture(
      '<conditional-component show-content.bind="show" items.bind="itemList"></conditional-component>',
      class App {
        show = false;
        itemList: any[] = [];
      },
      [ConditionalComponent]
    );

    await startPromise;

    // Initially hidden
    expect(appHost.textContent).not.toContain('Found');
    expect(appHost.textContent).not.toContain('No items');

    // Show content with no items - modify the app component, not the child
    component.show = true;
    await tasksSettled();

    expect(appHost.textContent).toContain('No items found');

    // Add items
    component.itemList = [1, 2, 3];
    await tasksSettled();

    expect(appHost.textContent).toContain('Found 3 items');
    expect(appHost.textContent).not.toContain('No items found');

    await stop(true);
  });
});
```

### Testing Component Performance

Check that the large data set actually renders and that stopping the fixture removes its host:

```typescript
@customElement({
  name: 'performance-component',
  template: '<ul><li repeat.for="item of items">${item.value}</li></ul>'
})
export class PerformanceComponent {
  @bindable items: { id: number; value: string }[] = [];
}

describe('PerformanceComponent', () => {
  it('renders the large data set', async () => {
    const { getAllBy, assertText, startPromise, stop } = createFixture(
      '<performance-component items.bind="largeDataSet"></performance-component>',
      class App {
        largeDataSet = Array.from({ length: 1000 }, (_, i) => ({ id: i, value: `Item ${i}` }));
      },
      [PerformanceComponent]
    );

    await startPromise;

    expect(getAllBy('li')).toHaveLength(1000);
    assertText('li:last-child', 'Item 999');

    await stop(true);
  });

  it('removes the host after each render', async () => {
    for (let i = 0; i < 10; i++) {
      const { testHost, startPromise, stop } = createFixture(
        '<performance-component></performance-component>',
        class App {},
        [PerformanceComponent]
      );

      await startPromise;
      expect(testHost.isConnected).toBe(true);
      await stop(true);
      expect(testHost.isConnected).toBe(false);
    }
  });
});
```

These checks don't measure paint time or prove there are no memory leaks. Measure rendering in a browser on the devices you support. Compare heap snapshots after repeated renders to check for retained components.

## Best Practices for Advanced Testing

### 1. **Test Organization**
- Group related tests using `describe` blocks
- Use descriptive test names that explain the behavior being tested
- Follow the AAA pattern: Arrange, Act, Assert

### 2. **Async Testing**
- Always use `await` with `startPromise` and `stop(true)`
- Await the operation you're testing, then use `tasksSettled()` to wait for queued view updates
- Handle promise rejections properly in tests
- Note: `tearDown()` is deprecated, use `stop(true)` instead

### 3. **Mocking Strategies**
- Mock external dependencies using `Registration.instance` from `@aurelia/kernel`
- Use Jest spies to verify method calls
- Mock only what's necessary for the test
- Register mocks in the third parameter of `createFixture`

### 4. **Performance Testing**
- Use `performance.now()` for timing measurements
- Test with realistic data sizes
- Monitor memory usage in long-running tests
- Always use `stop(true)` for proper cleanup

### 5. **Error Handling**
- Test both success and failure scenarios
- Verify error messages and error states
- Test error recovery mechanisms

## Next Steps

For more sophisticated testing scenarios, see:
- [Advanced Testing Techniques](advanced-testing.md) - Comprehensive fixture API, performance testing, integration patterns
- [Testing Attributes](testing-attributes.md) - Custom attribute testing
- [Testing Value Converters](testing-value-converters.md) - Value converter testing
- [Mocks and Spies](mocks-spies.md) - Dependency mocking strategies

## Conclusion

Testing Aurelia components involves setting up a test environment, creating fixtures, and writing assertions based on your expectations. By following these patterns and best practices, you can ensure that your components are reliable, performant, and maintainable. Remember to clean up after your tests to maintain a clean test environment and to avoid any side effects between tests.

The patterns shown here cover lifecycle testing, event handling, async operations, state management, conditional rendering, and basic performance testing. For more advanced testing techniques and comprehensive API coverage, refer to the Advanced Testing guide.

## Complete Fixture API Reference

The `createFixture` function returns a comprehensive fixture object with many utility methods for testing:

The next four examples use this form:

```typescript
function createFormFixture() {
  return createFixture(
    `<h1>Expected heading</h1>
     <div class="content" style="color: red; font-size: 16px"><span>Expected</span></div>
     <input type="text" autocomplete="name" value.bind="name" keydown.trigger="onKey($event)">
     <input type="checkbox" checked>
     <button class="btn btn-primary" click.trigger="save()"><svg><use xlink:href="#save"></use></svg>Save</button>
     <output>\${saved}</output>`,
    class App {
      name = 'test-value';
      saved = '';

      onKey(event: KeyboardEvent) {
        if (event.key === 'Enter') this.save();
      }

      save() {
        this.saved = this.name;
      }
    }
  );
}
```

### Query Methods

```typescript
it('finds the form controls', async () => {
  const fixture = createFormFixture();
  await fixture.startPromise;

  // Get a single element (throws if multiple or none found)
  const button = fixture.getBy('button');
  const input = fixture.getBy<HTMLInputElement>('input[type="text"]');
  expect(button.disabled).toBe(false);
  expect(input?.value).toBe('test-value');

  // Get all matching elements
  const allButtons = fixture.getAllBy('button');
  expect(allButtons).toHaveLength(1);

  // Get single element or null (throws if multiple found)
  const optionalElement = fixture.queryBy('.optional-class');
  expect(optionalElement).toBeNull();
  await fixture.stop(true);
});
```

### Assertion Methods

```typescript
it('checks the initial form', async () => {
  const fixture = createFormFixture();
  await fixture.startPromise;

  // Text and HTML content assertions
  fixture.assertText('Expected heading Expected Save', { compact: true }); // Whole app
  fixture.assertText('h1', 'Expected heading');
  fixture.assertTextContain('Save');
  fixture.assertHtml('.content', '<span>Expected</span>');

  // Attribute assertions
  fixture.assertAttr('input[type="text"]', 'autocomplete', 'name');
  fixture.assertAttrNS('use', 'http://www.w3.org/1999/xlink', 'href', '#save');

  // CSS class assertions
  fixture.assertClass('button', 'btn', 'btn-primary'); // Has these classes
  fixture.assertClassStrict('button', 'btn', 'btn-primary'); // Has only these classes

  // Style assertions
  fixture.assertStyles('div', { color: 'red', fontSize: '16px' });

  // Form element assertions
  fixture.assertValue('input[type="text"]', 'test-value');
  fixture.assertChecked('input[type="checkbox"]', true);
  await fixture.stop(true);
});
```

For an input, `assertValue` checks its current value, which can differ from the HTML `value` attribute.

### Event Triggering

```typescript
it('saves the typed value with Enter or a click', async () => {
  const fixture = createFormFixture();
  await fixture.startPromise;

  // Input simulation
  const inputElement = fixture.getBy<HTMLInputElement>('input[type="text"]')!;
  fixture.type('input[type="text"]', 'Hello World');

  // Specific event methods
  fixture.trigger.keydown('input[type="text"]', { key: 'Tab' });
  await tasksSettled();
  fixture.assertText('output', '');
  fixture.trigger.keydown('input[type="text"]', { key: 'Enter' });
  await tasksSettled();
  fixture.assertText('output', 'Hello World');

  // Generic event triggering
  fixture.type(inputElement, 'Direct element typing');
  fixture.trigger('button', 'click');
  await tasksSettled();
  fixture.assertText('output', 'Direct element typing');
  await fixture.stop(true);
});
```

Other examples include `fixture.trigger.click('button')` and `fixture.trigger.mousedown('button', { clientX: 100, clientY: 50 })`. In a browser with a scrollable element, use `fixture.scrollBy('.scrollable', 100)` or `fixture.scrollBy('.scrollable', { top: 50, left: 25 })`. JSDOM doesn't implement element scrolling.

### Utility Methods

```typescript
it('creates elements and events in the fixture document', async () => {
  const fixture = createFormFixture();
  await fixture.startPromise;

  // Debug output
  const html = fixture.printHtml(); // Logs and returns innerHTML
  expect(html).toBe(fixture.appHost.innerHTML);

  // Event creation
  const customEvent = fixture.createEvent('my-event', { detail: { data: 'test' } });

  // JSX-like element creation (for complex setups)
  const element = fixture.hJsx('div', { class: 'test' }, 'Content');
  const listener = jest.fn();
  element.addEventListener('my-event', listener);
  element.dispatchEvent(customEvent);
  expect(listener).toHaveBeenCalledWith(expect.objectContaining({ detail: { data: 'test' } }));
  await fixture.stop(true);
});
```

### Error Testing Patterns

Test error conditions and recovery:

```typescript
class ErrorComponent extends AsyncComponent {
  error = '';

  async loadData() {
    this.error = '';
    try {
      await super.loadData();
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Unknown error';
    }
  }
}

describe('ErrorComponent', () => {
  it('handles service errors gracefully', async () => {
    const mockService = {
      fetchData: jest.fn()
        .mockRejectedValueOnce(new Error('Service unavailable'))
        .mockResolvedValueOnce({ data: [1, 2, 3] })
    };

    const { appHost, component, assertClass, startPromise, stop } = createFixture(
      '<p if.bind="error" class="error-message visible">Error loading data: ${error}</p>',
      ErrorComponent,
      [Registration.instance(DataService, mockService)]
    );

    await startPromise;

    // Trigger the error condition
    await component.loadData();
    await tasksSettled();

    // Verify error state
    expect(component.error).toBe('Service unavailable');
    expect(appHost.textContent).toContain('Error loading data');
    expect(component.loading).toBe(false);

    // Verify UI shows error state
    assertClass('.error-message', 'visible');

    await component.loadData();
    await tasksSettled();
    expect(appHost.querySelector('.error-message')).toBeNull();
    expect(component.data).toEqual([1, 2, 3]);

    await stop(true);
  });
});
```

### Testing Custom Events

```typescript
import { INode } from 'aurelia';

@customElement({
  name: 'custom-event-component',
  template: '<button class="trigger-button" click.trigger="select()">Select</button>'
})
class CustomEventComponent {
  private host = resolve(INode);

  select() {
    this.host.dispatchEvent(new CustomEvent('custom-event', {
      bubbles: true,
      detail: { id: 1 }
    }));
  }
}

describe('CustomEventComponent', () => {
  it('emits custom events', async () => {
    const eventSpy = jest.fn();

    const { appHost, trigger, startPromise, stop } = createFixture(
      '<custom-event-component></custom-event-component>',
      class App {},
      [CustomEventComponent]
    );

    await startPromise;

    // Listen for custom events
    appHost.addEventListener('custom-event', eventSpy);

    // Trigger the event
    trigger.click('.trigger-button');
    await tasksSettled();

    // Verify event was emitted
    expect(eventSpy).toHaveBeenCalledTimes(1);
    expect(eventSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'custom-event',
        detail: { id: 1 }
      })
    );

    appHost.removeEventListener('custom-event', eventSpy);
    await stop(true);
  });
});
```
