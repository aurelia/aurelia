# Advanced Testing Techniques

This guide covers advanced testing patterns, utilities, and techniques for comprehensive Aurelia 2 application testing. It builds upon the foundation provided in the basic testing guides and explores sophisticated testing scenarios.

The examples form one TypeScript test file. Start with the [Jest and JSDOM setup](README.md#getting-started), which also cleans up fixtures when an assertion fails. Use the same version of `@aurelia/runtime-html`.

## Comprehensive Fixture API Reference

The `createFixture` function returns a powerful fixture object with extensive testing utilities. Understanding all available methods enables more effective and expressive tests.

Pass the root component as the second argument and registrations as the third. `component` is the root instance, not a nested custom element.

### Complete Fixture Interface

The following reference shows the main members and general selector overloads, omitting `readonly` modifiers. Use `IFixture` from `@aurelia/testing` in your tests.

```typescript
import { type IContainer, type IDisposable, IEventAggregator, type ILogger, resolve } from '@aurelia/kernel';
import { type IObserverLocator, tasksSettled } from '@aurelia/runtime';
import { type Aurelia, type IPlatform, ISignaler } from '@aurelia/runtime-html';
import { createFixture, type IFixture, type TestContext } from '@aurelia/testing';

type ITextAssertOptions = Parameters<IFixture<object>['assertText']>[2];
type IHtmlAssertOptions = Parameters<IFixture<object>['assertHtml']>[2];

interface FixtureReference<T> {
  // Core properties
  appHost: HTMLElement;           // Root element containing your app
  startPromise: void | Promise<void>; // Result of automatic startup
  stop: (dispose?: boolean) => void | Promise<void>; // Cleanup function
  component: T;                   // Root component instance
  container: IContainer;          // DI container for registrations
  platform: IPlatform;            // Platform abstraction
  ctx: TestContext;               // Test context utilities
  testHost: HTMLElement;          // Wrapper element in the document body holding the app host
  au: Aurelia;                    // The Aurelia instance
  observerLocator: IObserverLocator; // Observer locator of the test context
  logger: ILogger;                // Logger resolved from the container
  torn: boolean;                  // Whether the fixture has been torn down
  start(): void | Promise<void>;  // Starts the app if it was not auto-started
  started: Promise<IFixture<T>>;  // Waits for automatic startup only

  // Query methods
  getBy<E extends HTMLElement = HTMLElement>(selector: string): E | null;
  getAllBy<E extends HTMLElement = HTMLElement>(selector: string): E[];
  queryBy<E extends HTMLElement = HTMLElement>(selector: string): E | null;

  // Assertion methods
  assertText(expectedText: string, options?: ITextAssertOptions): void;
  assertText(selector: string, expectedText: string, options?: ITextAssertOptions): void;
  assertTextContain(expectedText: string): void;
  assertTextContain(selector: string, expectedText: string): void;
  assertHtml(expectedHtml: string, options?: IHtmlAssertOptions): void;
  assertHtml(selector: string, expectedHtml: string, options?: IHtmlAssertOptions): void;
  assertAttr(selector: string, attr: string, expectedValue: string): void;
  assertAttrNS(selector: string, namespace: string, attr: string, expectedValue: string): void;
  assertClass(selector: string, ...expectedClasses: string[]): void;
  assertClassStrict(selector: string, ...expectedClasses: string[]): void;
  assertStyles(selector: string, expectedStyles: Partial<CSSStyleDeclaration>): void;
  assertValue(selector: string, expectedValue: unknown): void;
  assertChecked(selector: string, expectedChecked: boolean): void;

  // Event methods
  trigger: ITrigger;
  type(selector: string | Element, text: string): void;
  scrollBy(selector: string, options: number | ScrollToOptions): void;

  // Utility methods
  printHtml(): string;
  createEvent<T>(name: string, init?: CustomEventInit<T>): CustomEvent;
  hJsx(tag: string, attrs: Record<string, string> | null, ...children: (Node | string | (Node | string)[])[]): HTMLElement;
}
```

`getBy` throws if nothing matches, even though its general string overload includes `null`. Use `queryBy` to check for absence. Both throw on multiple matches.

For automatic startup, `await startPromise` or get the fixture with `await fixture.started`. To start manually, pass `false` as the fourth argument and await `start()` itself. Neither `started` nor `startPromise` waits for a manual start. `stop(true)` also disposes the app and removes the test host.

### Event Triggering Interface

```typescript
type ITrigger = {
  // Generic event triggering
  (selector: string, event: 'keydown' | 'keyup' | 'keypress', init?: KeyboardEventInit, overrides?: Record<string, unknown>): void;
  (selector: string, event: 'click' | 'mousedown' | 'mouseup' | 'mousemove' | 'dbclick' | 'contextmenu', init?: MouseEventInit, overrides?: Record<string, unknown>): void;
  (selector: string, event: string, init?: CustomEventInit, overrides?: Record<string, unknown>): void;
  
  // Specific event methods
  click(selector: string, init?: MouseEventInit, overrides?: Record<string, unknown>): void;
  mousedown(selector: string, init?: MouseEventInit, overrides?: Record<string, unknown>): void;
  mouseup(selector: string, init?: MouseEventInit, overrides?: Record<string, unknown>): void;
  mousemove(selector: string, init?: MouseEventInit, overrides?: Record<string, unknown>): void;
  dbclick(selector: string, init?: MouseEventInit, overrides?: Record<string, unknown>): void;
  contextmenu(selector: string, init?: MouseEventInit, overrides?: Record<string, unknown>): void;
  
  keydown(selector: string, init?: KeyboardEventInit, overrides?: Record<string, unknown>): void;
  keyup(selector: string, init?: KeyboardEventInit, overrides?: Record<string, unknown>): void;
  keypress(selector: string, init?: KeyboardEventInit, overrides?: Record<string, unknown>): void;
  
  change(selector: string, init?: CustomEventInit, overrides?: Record<string, unknown>): void;
  input(selector: string, init?: CustomEventInit, overrides?: Record<string, unknown>): void;
  scroll(selector: string, init?: CustomEventInit, overrides?: Record<string, unknown>): void;
}
```

The `dbclick` shortcut in RC.2 sends `dbclick`, not `dblclick`. Dispatch a `MouseEvent` with the DOM event name:

```typescript
it('opens a file on double-click', async () => {
  class App {
    file = '';
    open = false;
    async binding() { this.file = await Promise.resolve('Notes'); }
  }

  const { start, stop, component, trigger, assertText, getBy } = createFixture(
    '<button dblclick.trigger="open = true">${file}</button>', App, [], false
  ) satisfies FixtureReference<App>;

  await start();
  assertText('button', 'Notes');
  trigger.click('button');
  expect(component.open).toBe(false);
  getBy('button').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  expect(component.open).toBe(true);
  await stop(true);
});
```

## Built-in Mock Utilities

Aurelia's testing package provides sophisticated mock utilities for common testing scenarios.

### Available Mock Classes

```typescript
import {
  MockBinding,
  MockBindingBehavior,
  MockBrowserHistoryLocation,
  MockContext,
  MockPropertySubscriber,
  MockServiceLocator,
  MockSignaler,
  MockTracingExpression,
  MockValueConverter,
  SpySubscriber,
} from '@aurelia/testing';
```

### Using Built-in Mocks

`IBinding` is a TypeScript type, not a dependency injection key. Register a `MockBinding` as a listener on the app's signaler and click the button that sends the signal.

```typescript
describe('Component with Bindings', () => {
  it('handles binding changes correctly', async () => {
    const mockBinding = new MockBinding();

    const { container, trigger, startPromise, stop } = createFixture(
      '<button click.trigger="refresh()">Refresh</button>',
      class App {
        private signaler = resolve(ISignaler);
        refresh() { this.signaler.dispatchSignal('clock'); }
      }
    );

    await startPromise;

    const signaler = container.get(ISignaler);
    signaler.addSignalListener('clock', mockBinding);
    trigger.click('button');
    signaler.removeSignalListener('clock', mockBinding);

    // Verify binding interactions
    expect(mockBinding.calls.map(([method]) => method)).toEqual(['handleChange']);

    await stop(true);
  });
});
```

### Spy Subscriber for Observable Testing

```typescript
describe('Observable Component', () => {
  it('notifies subscribers of changes', async () => {
    const spy = new SpySubscriber();
    
    const { component, observerLocator, type, startPromise, stop } = createFixture(
      '<input value.bind="observableProperty">',
      class App { observableProperty = 'initial value'; }
    );

    await startPromise;

    // Subscribe spy to component's observable property
    const observer = observerLocator.getObserver(component, 'observableProperty');
    observer.subscribe(spy);

    // Change the observable value
    type('input', 'new value');

    // Verify notifications
    expect(spy.changes).toHaveLength(1);
    expect(spy.changes[0]).toMatchObject({ newValue: 'new value', oldValue: 'initial value' });
    observer.unsubscribe(spy);
    spy.dispose();

    await stop(true);
  });
});
```

## Advanced Assertion Patterns

### Custom Assertion Helpers

```typescript
// Create reusable assertion helpers
export class TestAssertions {
  static assertComponentState<T>(
    fixture: IFixture<T>, 
    expectedState: Partial<T>
  ): void {
    Object.entries(expectedState).forEach(([key, value]) => {
      expect(fixture.component[key as keyof T]).toEqual(value);
    });
  }

  static assertElementPresence(
    fixture: IFixture<any>,
    selectors: { present: string[]; absent: string[] }
  ): void {
    selectors.present.forEach(selector => {
      expect(fixture.queryBy(selector)).not.toBeNull();
    });
    
    selectors.absent.forEach(selector => {
      expect(fixture.queryBy(selector)).toBeNull();
    });
  }

  static assertAccessibility(
    fixture: IFixture<any>,
    requirements: {
      hasAriaLabels?: string[];
      hasTabIndex?: string[];
      hasRoles?: Array<{ selector: string; role: string }>;
    }
  ): void {
    requirements.hasAriaLabels?.forEach(selector => {
      const element = fixture.getBy(selector);
      expect(element?.getAttribute('aria-label')).toBeTruthy();
    });

    requirements.hasTabIndex?.forEach(selector => {
      const element = fixture.getBy(selector);
      expect(element?.hasAttribute('tabindex')).toBe(true);
    });

    requirements.hasRoles?.forEach(({ selector, role }) => {
      fixture.assertAttr(selector, 'role', role);
    });
  }
}
```

### Using Custom Assertions

Keep the fixture for the helpers. Object rest syntax (`...fixture`) would leave out its prototype methods. These checks cover specific attributes, not the accessibility of the entire page.

```typescript
describe('AccessibleComponent', () => {
  it('meets accessibility requirements', async () => {
    const fixture = createFixture(
      `<div class="navigation" role="navigation">
         <button class="main-button" aria-label="Show details"
                 aria-expanded.bind="open" click.trigger="open = true">Details</button>
       </div>
       <div class="content" role="main">
         <div class="focusable-div" tabindex="0">Order 42</div>
         <button if.bind="open" class="close-button" aria-label="Close details"
                 click.trigger="open = false">Close</button>
       </div>`,
      class App { open = false; }
    );
    const { startPromise, stop, trigger } = fixture;

    await startPromise;

    TestAssertions.assertElementPresence(fixture, { present: ['.main-button'], absent: ['.close-button'] });
    trigger.click('.main-button');
    await tasksSettled();
    TestAssertions.assertComponentState(fixture, { open: true });
    fixture.assertAttr('.main-button', 'aria-expanded', 'true');
    TestAssertions.assertAccessibility(fixture, {
      hasAriaLabels: ['.main-button', '.close-button'],
      hasTabIndex: ['.focusable-div'],
      hasRoles: [
        { selector: '.navigation', role: 'navigation' },
        { selector: '.content', role: 'main' }
      ]
    });

    await stop(true);
  });
});
```

## Complex Event Simulation

### Drag and Drop Testing

Pass the same data transfer object to both events as a property override. This checks the payload in JSDOM. Test native drag permissions and hit testing in a browser.

```typescript
describe('DragDropComponent', () => {
  it('handles drag and drop operations', async () => {
    const { startPromise, stop, trigger, assertText } = createFixture(
      `<button class="draggable-item" draggable="true"
               dragstart.trigger="$event.dataTransfer.setData('text/plain', file)">Drag</button>
       <div class="drop-zone" dragover.trigger="$event.preventDefault()"
            drop.trigger="received = $event.dataTransfer.getData('text/plain')">\${received}</div>`,
      class App { file = 'report.csv'; received = ''; }
    );

    await startPromise;

    const sourceElement = '.draggable-item';
    const targetElement = '.drop-zone';

    const data = new Map<string, string>();
    const dataTransfer = {
      setData(type: string, value: string) { data.set(type, value); },
      getData(type: string) { return data.get(type) ?? ''; }
    };

    trigger(sourceElement, 'dragstart', {}, { dataTransfer });
    assertText(targetElement, '');
    trigger(targetElement, 'drop', {}, { dataTransfer });
    await tasksSettled();

    // Verify drop operation completed
    assertText(targetElement, 'report.csv');

    await stop(true);
  });
});
```

### Keyboard Navigation Testing

```typescript
describe('KeyboardNavigationComponent', () => {
  it('handles keyboard navigation correctly', async () => {
    const { startPromise, stop, trigger, getBy } = createFixture(
      `<button class="nav-item" keydown.trigger="$event.key === 'ArrowDown' && next.focus()">First</button>
       <button class="nav-item" ref="next" keydown.trigger="activate($event)">Second</button>`,
      class App {
        activate(event: KeyboardEvent) {
          if (event.key === 'Enter') event.target?.dispatchEvent(new CustomEvent('activate'));
        }
      }
    );

    await startPromise;

    const firstItem = getBy('.nav-item:first-child')!;
    const secondItem = getBy('.nav-item:nth-child(2)')!;

    // Focus first item
    firstItem.focus();
    trigger.keydown('.nav-item:first-child', { key: 'ArrowUp' });
    expect(document.activeElement).toBe(firstItem);

    // Navigate with arrow keys
    trigger.keydown('.nav-item:first-child', { key: 'ArrowDown' });
    expect(document.activeElement).toBe(secondItem);

    // Test Enter key activation
    const activationSpy = jest.fn();
    secondItem.addEventListener('activate', activationSpy);
    
    trigger.keydown('.nav-item:nth-child(2)', { key: 'Enter' });
    expect(activationSpy).toHaveBeenCalled();

    await stop(true);
  });
});
```

## Form Testing Patterns

### Complex Form Validation

Use `novalidate` so even an empty submission reaches the handler. Here the handler reads the input's native validity. Verify that blurring the field can clear the error as well as show it.

```typescript
describe('ValidationFormComponent', () => {
  it('validates form fields correctly', async () => {
    const { component, startPromise, stop, type, trigger, getBy, assertClass } = createFixture(
      `<form novalidate submit.trigger="submit($event, email)">
         <input id="email-input" ref="email" type="email" required
                input.trigger="status = ''" blur.trigger="validate(email)" class.bind="status">
         <button id="submit-button" type="submit">Subscribe</button>
       </form>`,
      class App {
        status = '';
        isSubmitted = false;
        validate(email: HTMLInputElement) {
          this.status = email.validity.valid ? 'valid' : 'invalid';
        }
        submit(event: Event, email: HTMLInputElement) {
          event.preventDefault();
          this.validate(email);
          this.isSubmitted = this.status === 'valid';
        }
      }
    );

    await startPromise;

    // Test required field validation
    const emailInput = '#email-input';
    const submitButton = '#submit-button';
    const input = getBy('input');

    // Try to submit empty form
    trigger.click(submitButton);
    await tasksSettled();
    assertClass(emailInput, 'invalid');
    expect(component.isSubmitted).toBe(false);

    // Enter invalid email
    input.focus();
    type(emailInput, 'invalid-email');
    input.blur();
    await tasksSettled();
    assertClass(emailInput, 'invalid');

    // Enter valid email
    input.focus();
    type(emailInput, 'valid@example.com');
    input.blur();
    await tasksSettled();
    assertClass(emailInput, 'valid');

    // Submit valid form
    trigger.click(submitButton);
    expect(component.isSubmitted).toBe(true);

    await stop(true);
  });
});
```

### Multi-step Form Testing

```typescript
describe('MultiStepFormComponent', () => {
  it('navigates through form steps correctly', async () => {
    const { component, startPromise, stop, type, trigger, assertText, assertValue } = createFixture(
      `<p class="step-indicator">Step \${step} of 3</p>
       <section if.bind="step === 1">
         <input id="first-name" value.bind="firstName">
         <input id="last-name" value.bind="lastName">
       </section>
       <section if.bind="step === 2">
         <input id="email" value.bind="email">
         <input id="phone" value.bind="phone">
       </section>
       <button id="next-button" if.bind="step < 3" click.trigger="step = step + 1">Next</button>
       <section if.bind="step === 3">
         <p class="review-name">\${firstName} \${lastName}</p>
         <p class="review-email">\${email}</p>
         <button id="back-button" click.trigger="step = 2">Back</button>
         <button id="submit-button" click.trigger="isFormSubmitted = true">Submit</button>
       </section>`,
      class App {
        step = 1;
        firstName = '';
        lastName = '';
        email = '';
        phone = '';
        isFormSubmitted = false;
      }
    );

    await startPromise;

    // Step 1: Personal Information
    assertText('.step-indicator', 'Step 1 of 3');
    type('#first-name', 'John');
    type('#last-name', 'Doe');
    trigger.click('#next-button');
    await tasksSettled();

    // Step 2: Contact Information
    assertText('.step-indicator', 'Step 2 of 3');
    type('#email', 'john@example.com');
    type('#phone', '123-456-7890');
    trigger.click('#next-button');
    await tasksSettled();

    // Step 3: Review
    assertText('.step-indicator', 'Step 3 of 3');
    assertText('.review-name', 'John Doe');
    assertText('.review-email', 'john@example.com');

    // Test back navigation
    trigger.click('#back-button');
    await tasksSettled();
    assertText('.step-indicator', 'Step 2 of 3');

    assertValue('#email', 'john@example.com');
    assertValue('#phone', '123-456-7890');

    // Return to review and submit
    trigger.click('#next-button');
    await tasksSettled();
    trigger.click('#submit-button');

    expect(component.isFormSubmitted).toBe(true);

    await stop(true);
  });
});
```

## Performance and Memory Testing

### Render Performance Testing

These intervals include fixture startup or queued updates, not browser paint. For a performance budget, compare repeated runs in a consistent browser environment.

```typescript
describe('PerformanceComponent', () => {
  it('measures startup with a large dataset', async () => {
    const largeDataset = Array.from({ length: 1000 }, (_, i) => ({
      id: i,
      name: `Item ${i}`,
      description: `Description for item ${i}`
    }));

    const startTime = performance.now();

    const { startPromise, stop, getAllBy } = createFixture(
      '<div class="list-item" repeat.for="item of data">${item.name}</div>',
      class App { data = largeDataset; }
    );

    await startPromise;

    const renderTime = performance.now() - startTime;
    
    console.info('Startup (ms):', renderTime);

    // Verify all items are rendered
    const items = getAllBy('.list-item');
    expect(items).toHaveLength(1000);

    await stop(true);
  });

  it('measures a list update', async () => {
    const { component, startPromise, stop, getAllBy, assertText } = createFixture(
      '<div class="list-item" repeat.for="item of data">${item.name}</div>',
      class App { 
        data = Array.from({ length: 100 }, (_, i) => ({ id: i, name: `Item ${i}` }));
      }
    );

    await startPromise;

    expect(getAllBy('.list-item')).toHaveLength(100);

    // Measure update performance
    const updateStart = performance.now();
    
    // Add 100 more items
    component.data = [
      ...component.data,
      ...Array.from({ length: 100 }, (_, i) => ({ id: i + 100, name: `New Item ${i}` }))
    ];

    await tasksSettled();
    
    const updateTime = performance.now() - updateStart;
    
    console.info('Update (ms):', updateTime);
    
    // Verify correct number of items
    expect(getAllBy('.list-item')).toHaveLength(200);
    assertText('.list-item:last-child', 'New Item 99');

    await stop(true);
  });
});
```

### Memory Leak Detection

Keep the publisher alive and check that stopped components no longer receive messages. This verifies one subscription's cleanup. To investigate other retained objects, compare browser heap snapshots after repeated mount and teardown cycles.

```typescript
describe('MemoryLeakComponent', () => {
  it('removes subscriptions on repeated creation/destruction', async () => {
    // Create and destroy component multiple times
    for (let i = 0; i < 50; i++) {
      const { component, container, startPromise, stop } = createFixture(
        '<span>${count}</span>',
        class App {
          count = 0;
          private messages = resolve(IEventAggregator);
          private subscription!: IDisposable;
          binding() {
            this.subscription = this.messages.subscribe('saved', () => this.count++);
          }
          unbinding() { this.subscription.dispose(); }
        }
      );

      await startPromise;
      const messages = container.get(IEventAggregator);
      messages.publish('saved');
      expect(component.count).toBe(1);
      await stop(true);

      messages.publish('saved');
      expect(component.count).toBe(1);
    }
  });
});
```

## Integration Testing Patterns

### Multi-Component Integration

```typescript
import { bindable, customElement } from 'aurelia';

describe('ComponentIntegration', () => {
  it('integrates multiple components correctly', async () => {
    @customElement({
      name: 'child-component-a',
      template: '<button class="child-a-button">A</button><input class="child-a-input" value.bind="value">'
    })
    class ChildComponentA { @bindable value = ''; }

    @customElement({
      name: 'child-component-b',
      template: '<button class="child-b-button">B</button><span class="child-b-display">${value}</span>'
    })
    class ChildComponentB { @bindable value = ''; }

    const { startPromise, stop, trigger, type, assertText } = createFixture(
      `<p class="parent-status">\${status}</p>
       <child-component-a value.two-way="data" click.trigger="status = 'Child A clicked'"></child-component-a>
       <child-component-b value.bind="data" click.trigger="status = 'Child B clicked'"></child-component-b>`,
      class ParentComponent { status = ''; data = 'initial data'; },
      [ChildComponentA, ChildComponentB]
    );

    await startPromise;

    // Test component communication
    trigger.click('.child-a-button', { bubbles: true });
    await tasksSettled();
    assertText('.parent-status', 'Child A clicked');

    trigger.click('.child-b-button', { bubbles: true });
    await tasksSettled();
    assertText('.parent-status', 'Child B clicked');

    // Test cross-component data flow
    assertText('.child-b-display', 'initial data');
    type('.child-a-input', 'shared data');
    await tasksSettled();
    assertText('.child-b-display', 'shared data');

    await stop(true);
  });
});
```

### Service Integration Testing

```typescript
describe('ServiceIntegration', () => {
  it('integrates with real services', async () => {
    // Use real services instead of mocks for integration testing
    class AuthService {
      email = '';
      async login(email: string) { this.email = email; }
    }

    class DataService {
      private auth = resolve(AuthService);
      async fetchUserData() { return { email: this.auth.email }; }
    }

    const { component, container, startPromise, stop, assertText } = createFixture(
      '<p>${userData.email}</p>',
      class ServiceConsumer {
        private auth = resolve(AuthService);
        private data = resolve(DataService);
        userData = { email: '' };
        get isAuthenticated() { return this.auth.email !== ''; }
        async load() { this.userData = await this.data.fetchUserData(); }
      },
      [DataService, AuthService]
    );

    await startPromise;

    // Test actual service interactions
    const dataService = container.get(DataService);
    const authService = container.get(AuthService);

    // Simulate authentication
    expect(component.isAuthenticated).toBe(false);
    await authService.login('test@example.com');
    
    // Verify authenticated state affects component
    expect(component.isAuthenticated).toBe(true);

    // Test data loading
    await component.load();
    await tasksSettled();
    assertText('p', 'test@example.com');
    const data = await dataService.fetchUserData();
    expect(component.userData).toEqual(data);

    await stop(true);
  });
});
```

## Async Testing Advanced Patterns

### Testing Race Conditions

Hold the first response until the latest one is visible. Waiting for all the promises without controlling their order could miss a stale result overwriting the latest one.

```typescript
describe('AsyncComponent', () => {
  it('handles concurrent operations correctly', async () => {
    const { component, startPromise, stop, assertText } = createFixture(
      '<p>${data}</p>',
      class AsyncComponent {
        data = '';
        isLoading = false;
        private latest = 0;
        async loadData(response: Promise<string>) {
          this.isLoading = true;
          const request = ++this.latest;
          const result = await response;
          if (request === this.latest) {
            this.data = result;
            this.isLoading = false;
          }
        }
      }
    );

    await startPromise;

    // Start multiple async operations concurrently
    let finishFirst!: (result: string) => void;
    const slow = new Promise<string>(resolve => { finishFirst = resolve; });
    const promise1 = component.loadData(slow);
    const promise2 = component.loadData(Promise.resolve('New result'));
    await promise2;
    await tasksSettled();
    assertText('p', 'New result');

    // Wait for all to complete
    finishFirst('Old result');
    await promise1;
    await tasksSettled();

    // Verify final state is consistent
    expect(component.isLoading).toBe(false);
    assertText('p', 'New result');

    await stop(true);
  });
});
```

### Testing Timeout Scenarios

```typescript
describe('TimeoutComponent', () => {
  afterEach(() => { jest.useRealTimers(); });

  it('handles operation timeouts gracefully', async () => {
    const { component, startPromise, stop, assertText } = createFixture(
      '<p>${errorMessage}</p>',
      class TimeoutComponent {
        errorMessage = '';
        hasTimedOut = false;
        async performOperationWithTimeout(operation: Promise<void>) {
          let timer: number | undefined;
          const timeout = new Promise<void>(resolve => {
            timer = window.setTimeout(() => {
              this.hasTimedOut = true;
              this.errorMessage = 'Operation timeout';
              resolve();
            }, 30000);
          });
          try {
            await Promise.race([operation, timeout]);
          } finally {
            window.clearTimeout(timer);
          }
        }
      }
    );

    await startPromise;
    jest.useFakeTimers();

    // Start operation with timeout
    const operationPromise = component.performOperationWithTimeout(new Promise<void>(() => {}));

    // Fast-forward past timeout
    await jest.advanceTimersByTimeAsync(29999);
    expect(component.hasTimedOut).toBe(false);
    await jest.advanceTimersByTimeAsync(1);

    // Wait for timeout to be handled
    await operationPromise;
    await tasksSettled();

    // Verify timeout was handled
    expect(component.hasTimedOut).toBe(true);
    expect(component.errorMessage).toContain('timeout');
    assertText('p', 'Operation timeout');

    await stop(true);
  });
});
```

## Best Practices Summary

### 1. **Test Organization**

Example outline for grouping the tests above:

```typescript
describe('ComponentName', () => {
  describe('initialization', () => {
    // Test component setup and initial state
  });

  describe('user interactions', () => {
    // Test user-driven behaviors
  });

  describe('error scenarios', () => {
    // Test error handling and edge cases
  });

  describe('performance', () => {
    // Test performance characteristics
  });
});
```

### 2. **Assertion Strategies**
- Use the most specific assertion available
- Create custom assertions for domain-specific validations
- Test both positive and negative scenarios
- Verify side effects and state changes

### 3. **Mock Management**
- Use real implementations for integration tests
- Mock external dependencies and slow operations
- Prefer built-in mocks when available
- Clean up mock state between tests

### 4. **Async Handling**
- Await `startPromise` for automatic startup or `start()` for manual startup before assertions
- Await async operations directly, then use `tasksSettled()` for Aurelia's queued work
- Test timeout and error scenarios
- Handle race conditions explicitly

### 5. **Performance Considerations**
- Monitor render times for large datasets
- Test memory usage patterns
- Verify cleanup prevents memory leaks
- Use performance budgets in CI/CD

This advanced testing guide provides comprehensive patterns for testing sophisticated Aurelia 2 applications. Combine these techniques with the foundational testing guides to create robust, maintainable test suites that ensure application quality and reliability.
