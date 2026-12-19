# Advanced Testing Techniques

A click can change the view model before the DOM catches up. The examples below show when to check each one, how to control event order, and how to verify cleanup.

Run each example in its own TypeScript test file with [Jest and JSDOM configured for Aurelia](README.md#getting-started). The examples use Jest globals and standard decorators.

## Comprehensive Fixture API Reference

`createFixture(template, App, registrations, autoStart)` uses `App` as the root. `fixture.component` is that root, even if the template contains only one custom element. Pass dependencies in the third argument. The fourth argument defaults to `true`. Set it to `false` to prepare the root before Aurelia runs its lifecycle hooks.

### Complete Fixture Interface

Use the exported `IFixture<T>` type from `@aurelia/testing` for helpers that accept a fixture. For the full set of overloads, open its definition in your editor. Let TypeScript infer the root type at the call site.

| Task | Fixture members |
| --- | --- |
| Inspect the app | `component`, `appHost` (the app element), `testHost` (the wrapper), `au` |
| Reach services and test utilities | `container`, `ctx`, `platform`, `observerLocator`, `logger` |
| Find descendants of `appHost` | `getBy` for exactly one, `queryBy` for zero or one, `getAllBy` for an array |
| Check content | `assertText`, `assertTextContain`, `assertHtml` on the host or a single match |
| Check attributes and styles | `assertAttr`, `assertAttrNS`, `assertClass` (includes), `assertClassStrict` (no extras), `assertStyles` (inline styles) |
| Check form controls | `assertValue`, `assertChecked` |
| Interact | `trigger`, `type`, `createEvent`, `scrollBy` (requires DOM support for scrolling) |
| Build or inspect markup | `hJsx` creates an element. `printHtml()` logs and returns the app host's inner HTML. |

`getBy` throws if nothing matches, even though its general string overload can include `null` in TypeScript. To assert absence, use `expect(fixture.queryBy('.error')).toBeNull()`. Both methods throw on multiple matches.

With automatic startup, `await fixture.started` gives you the fixture. You can also `await fixture.startPromise`, which is `void` for a synchronous start. With automatic startup disabled, await `fixture.start()` itself. Neither `started` nor `startPromise` waits for a manual start.

```typescript
import { createFixture } from '@aurelia/testing';

it('greets the name supplied before startup', async () => {
  class App {
    name = 'Guest';
    greeting = '';
    async binding() {
      this.greeting = await Promise.resolve('Hello, ' + this.name);
    }
  }
  const fixture = createFixture('<h1>${greeting}</h1>', App, [], false);
  fixture.component.name = 'Sam';
  await fixture.start();
  try {
    fixture.assertText('h1', 'Hello, Sam');
  } finally {
    await fixture.stop(true);
  }
});
```

`start()` and `stop()` can finish synchronously or return a promise. These examples use `await fixture.stop(true)` in `finally` to dispose the app and remove the test host even if an assertion fails. The shared Jest setup skips fixtures already marked `torn`. Calling `stop()` alone stops the app without disposing it.

### Event Triggering Interface

`fixture.trigger` takes a CSS selector. Use `fixture.trigger.click('button')` or `fixture.trigger('button', 'click')`. You can pass event options, such as `{ bubbles: true }`, then an optional object of property overrides. For the exact signatures, see `IFixture<T>['trigger']`.

- Mouse shortcuts include `click`, `mousedown`, `mouseup`, `mousemove`, and `contextmenu`. Keyboard shortcuts are `keydown`, `keyup`, and `keypress`.
- `change`, `input`, and `scroll` dispatch custom events. To set the value of an input or textarea and send a bubbling `input` event, call `fixture.type(selector, text)`.
- For an application event, use `fixture.trigger('button', 'save', { detail: 42 })`. Use `fixture.createEvent` if you need the custom event object before dispatch.

Watch the spelling for double-clicks: the `dbclick` shortcut in RC.2 sends `dbclick`, so a `dblclick.trigger` listener won't run. Dispatch a `MouseEvent` with the DOM event name:

```typescript
import { createFixture } from '@aurelia/testing';

it('opens a file on double-click', async () => {
  const fixture = await createFixture(
    '<button dblclick.trigger="open = true">Notes</button>',
    class App { open = false; },
  ).started;
  try {
    fixture.trigger.click('button');
    expect(fixture.component.open).toBe(false);

    fixture.getBy('button').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(fixture.component.open).toBe(true);
  } finally {
    await fixture.stop(true);
  }
});
```

## Built-in Mock Utilities

### Available Mock Classes

Import these helpers from `@aurelia/testing`:

- Bindings and expressions: `MockBinding`, `MockBindingBehavior`, `MockValueConverter`, `MockTracingExpression`.
- Notifications: `MockPropertySubscriber`, `SpySubscriber`, `MockSignaler`.
- Services and test state: `MockServiceLocator`, `MockBrowserHistoryLocation`, `MockContext`.

### Using Built-in Mocks

`IBinding` is a TypeScript type, not a dependency injection key. To check whether a button signals a binding to refresh, register a `MockBinding` as a listener on the app's signaler. Click the button and inspect the calls the signaler made.

```typescript
import { resolve } from '@aurelia/kernel';
import { ISignaler } from '@aurelia/runtime-html';
import { createFixture, MockBinding } from '@aurelia/testing';

it('signals the clock binding when Refresh is clicked', async () => {
  class App {
    private signaler = resolve(ISignaler);
    refresh() { this.signaler.dispatchSignal('clock'); }
  }

  const fixture = await createFixture(
    '<button click.trigger="refresh()">Refresh</button>', App,
  ).started;
  const signaler = fixture.container.get(ISignaler);
  const binding = new MockBinding();
  signaler.addSignalListener('clock', binding);
  try {
    expect(binding.calls).toHaveLength(0);
    fixture.trigger.click('button');
    expect(binding.calls.map(([method]) => method)).toEqual(['handleChange']);
  } finally {
    signaler.removeSignalListener('clock', binding);
    await fixture.stop(true);
  }
});
```

### Spy Subscriber for Observable Testing

Subscribe to the observer for the property, not the property's current value. `SpySubscriber` records changes in `changes`. Its `handleChange` method isn't a Jest spy.

```typescript
import { createFixture, SpySubscriber } from '@aurelia/testing';

it('notifies subscribers when the user edits the title', async () => {
  const fixture = await createFixture(
    '<input value.bind="title">', class App { title = 'Draft'; },
  ).started;
  const observer = fixture.observerLocator.getObserver(fixture.component, 'title');
  const spy = new SpySubscriber();
  observer.subscribe(spy);
  try {
    fixture.type('input', 'Report');
    expect(spy.changes).toHaveLength(1);
    expect(spy.changes[0]).toMatchObject({ oldValue: 'Draft', newValue: 'Report' });
  } finally {
    observer.unsubscribe(spy);
    spy.dispose();
    await fixture.stop(true);
  }
});
```

## Advanced Assertion Patterns

### Custom Assertion Helpers

If several tests check the same interaction, name the helper after the state a user can recognize. For a disclosure button, check that its `aria-expanded` value agrees with the presence of the panel.

### Using Custom Assertions

Use the same helper before and after the click. This checks both states of the disclosure, not the accessibility of the entire page.

```typescript
import { tasksSettled } from '@aurelia/runtime';
import { createFixture, type IFixture } from '@aurelia/testing';

function expectDetails(fixture: IFixture<{ open: boolean }>, open: boolean) {
  expect(fixture.component.open).toBe(open);
  fixture.assertAttr('button', 'aria-expanded', String(open));
  expect(fixture.queryBy('#details') !== null).toBe(open);
}

it('reveals details and updates the button state', async () => {
  const fixture = await createFixture(
    `<button aria-expanded.bind="open" click.trigger="open = !open">Details</button>
     <p id="details" if.bind="open">Order 42</p>`,
    class App { open = false; },
  ).started;
  try {
    expectDetails(fixture, false);
    fixture.trigger.click('button');
    await tasksSettled();
    expectDetails(fixture, true);
  } finally {
    await fixture.stop(true);
  }
});
```

## Complex Event Simulation

### Drag and Drop Testing

To test a drop handler in JSDOM, supply the data the handler reads. Pass the same object to both events as a property override. This checks the payload that reaches the drop zone. Use a browser test for hit testing, drag permissions, and native `DataTransfer` behavior.

```typescript
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

it('copies the dragged file name to the drop zone', async () => {
  const fixture = await createFixture(
    `<button draggable="true"
             dragstart.trigger="$event.dataTransfer.setData('text/plain', file)">Drag</button>
     <div dragover.trigger="$event.preventDefault()"
          drop.trigger="received = $event.dataTransfer.getData('text/plain')">\${received}</div>`,
    class App { file = 'report.csv'; received = ''; },
  ).started;
  const data = new Map<string, string>();
  const dataTransfer = {
    setData(type: string, value: string) { data.set(type, value); },
    getData(type: string) { return data.get(type) ?? ''; },
  };

  try {
    fixture.trigger('button', 'dragstart', {}, { dataTransfer });
    fixture.assertText('div', '');
    fixture.trigger('div', 'drop', {}, { dataTransfer });
    await tasksSettled();
    fixture.assertText('div', 'report.csv');
  } finally {
    await fixture.stop(true);
  }
});
```

### Keyboard Navigation Testing

Call the element's `focus()` method to move focus. Dispatching a `focus` event alone won't do that. Here the app handles the ArrowDown key; the test checks focus before and after the key press.

```typescript
import { createFixture } from '@aurelia/testing';

it('moves to the next item only on ArrowDown', async () => {
  const fixture = await createFixture(
    `<button keydown.trigger="$event.key === 'ArrowDown' && next.focus()">First</button>
     <button ref="next">Second</button>`,
  ).started;
  try {
    const [first, second] = fixture.getAllBy('button');
    first.focus();
    fixture.trigger.keydown('button:first-child', { key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
    fixture.trigger.keydown('button:first-child', { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
  } finally {
    await fixture.stop(true);
  }
});
```

## Form Testing Patterns

### Complex Form Validation

This form uses `novalidate` so that even an empty submission reaches the handler. The handler reads the input's native validity. Test an empty submission, an invalid address on blur, and a valid submission.

```typescript
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

it('marks an invalid email and accepts a corrected address', async () => {
  const fixture = await createFixture(
    `<form novalidate submit.trigger="submit($event, email)">
       <input ref="email" type="email" required
              blur.trigger="invalid = !email.validity.valid" invalid.class="invalid">
       <button type="submit">Subscribe</button>
     </form>`,
    class App {
      invalid = false;
      submitted = '';
      submit(event: Event, email: HTMLInputElement) {
        event.preventDefault();
        this.invalid = !email.validity.valid;
        if (!this.invalid) this.submitted = email.value;
      }
    },
  ).started;
  try {
    const input = fixture.getBy('input');
    const submit = fixture.getBy('button');
    submit.click();
    await tasksSettled();
    fixture.assertClass('input', 'invalid');
    expect(fixture.component.submitted).toBe('');

    input.focus();
    fixture.type(input, 'sam@example.com');
    input.blur();
    await tasksSettled();
    expect(input.classList.contains('invalid')).toBe(false);

    input.focus();
    fixture.type(input, 'invalid-email');
    input.blur();
    await tasksSettled();
    fixture.assertClass('input', 'invalid');

    fixture.type(input, 'sam@example.com');
    submit.click();
    await tasksSettled();
    expect(input.classList.contains('invalid')).toBe(false);
    expect(fixture.component.submitted).toBe('sam@example.com');
  } finally {
    await fixture.stop(true);
  }
});
```

### Multi-step Form Testing

Check the value after navigating back. With `if.bind`, the input leaves the DOM during review. Query the current input instead of checking a reference to a detached element that might still hold the old value.

```typescript
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

it('keeps the name when returning from review', async () => {
  const fixture = await createFixture(
    `<section if.bind="!review">
       <input value.bind="name">
       <button click.trigger="review = true">Next</button>
     </section>
     <section if.bind="review">
       <p>\${name}</p>
       <button click.trigger="review = false">Back</button>
     </section>`,
    class App { name = ''; review = false; },
  ).started;
  try {
    fixture.type('input', 'Sam');
    fixture.trigger.click('button');
    await tasksSettled();
    expect(fixture.queryBy('input')).toBeNull();
    fixture.assertText('p', 'Sam');

    fixture.trigger.click('button');
    await tasksSettled();
    fixture.assertValue('input', 'Sam');
  } finally {
    await fixture.stop(true);
  }
});
```

## Performance and Memory Testing

### Render Performance Testing

Before timing a list update, prove that the list actually grew. A broken binding can make a benchmark look fast by skipping the render entirely.

```typescript
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

it('renders the appended rows', async () => {
  const fixture = await createFixture(
    '<ul><li repeat.for="item of items">${item}</li></ul>',
    class App { items = Array.from({ length: 100 }, (_, i) => i); },
  ).started;
  try {
    expect(fixture.getAllBy('li')).toHaveLength(100);
    fixture.component.items.push(...Array.from({ length: 100 }, (_, i) => i + 100));
    await tasksSettled();
    expect(fixture.getAllBy('li')).toHaveLength(200);
    fixture.assertText('li:last-child', '199');
  } finally {
    await fixture.stop(true);
  }
});
```

For a browser benchmark, prepare the rows first. Take `performance.now()` readings just before `push` and after `await tasksSettled()` to measure the update through Aurelia's queued work. Measure startup separately, from fixture creation through `await fixture.started`. Neither interval tells you when the browser painted. Compare repeated runs in the same environment instead of setting a universal time limit in JSDOM.

### Memory Leak Detection

Look for a resource the app should release. If an event subscriber outlives its component, one message can run the same handler twice after a remount. Keep the publisher alive, stop the fixture, and publish again.

```typescript
import { type IDisposable, IEventAggregator, resolve } from '@aurelia/kernel';
import { createFixture } from '@aurelia/testing';

it('stops receiving messages after teardown', async () => {
  class App {
    count = 0;
    private messages = resolve(IEventAggregator);
    private subscription!: IDisposable;
    binding() {
      this.subscription = this.messages.subscribe('saved', () => this.count++);
    }
    unbinding() { this.subscription.dispose(); }
  }

  const fixture = await createFixture('<span>${count}</span>', App).started;
  const messages = fixture.container.get(IEventAggregator);
  try {
    messages.publish('saved');
    expect(fixture.component.count).toBe(1);
  } finally {
    await fixture.stop(true);
  }
  messages.publish('saved');
  expect(fixture.component.count).toBe(1);
});
```

This verifies one subscription's cleanup. To investigate retained objects, compare browser heap snapshots after repeated mount and teardown cycles and inspect what still references the detached components.

## Integration Testing Patterns

### Multi-Component Integration

Register both children in the fixture. Type into one child and check the other. The editor must write back to the parent for the preview to change.

```typescript
import { tasksSettled } from '@aurelia/runtime';
import { bindable, customElement } from 'aurelia';
import { createFixture } from '@aurelia/testing';

@customElement({ name: 'title-editor', template: '<input value.bind="title">' })
class TitleEditor {
  @bindable title = '';
}

@customElement({ name: 'title-preview', template: '<h1>${title}</h1>' })
class TitlePreview {
  @bindable title = '';
}

it('previews edits through the parent', async () => {
  const fixture = await createFixture(
    `<title-editor title.two-way="name"></title-editor>
     <title-preview title.bind="name"></title-preview>`,
    class App { name = 'Draft'; },
    [TitleEditor, TitlePreview],
  ).started;
  try {
    fixture.assertText('h1', 'Draft');
    fixture.type('input', 'Report');
    await tasksSettled();
    fixture.assertText('h1', 'Report');
  } finally {
    await fixture.stop(true);
  }
});
```

### Service Integration Testing

Get the service from the fixture's container. Creating another instance in your test would update a different session.

```typescript
import { resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

it('shows the signed-in user from the shared session', async () => {
  class Session {
    user = 'Guest';
    signIn(name: string) { this.user = name; }
  }

  const fixture = await createFixture(
    '<span>${session.user}</span>',
    class App { session = resolve(Session); },
    [Session],
  ).started;
  try {
    fixture.assertText('span', 'Guest');
    fixture.container.get(Session).signIn('Sam');
    await tasksSettled();
    fixture.assertText('span', 'Sam');
  } finally {
    await fixture.stop(true);
  }
});
```

## Async Testing Advanced Patterns

### Testing Race Conditions

If two searches finish out of order, the latest query should still win. Hold the first response until the second result is visible, then release it. Waiting for both promises without controlling their order could miss the bug.

```typescript
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

it('ignores a late response from an earlier search', async () => {
  class Search {
    result = '';
    private latest = 0;

    async search(response: Promise<string>) {
      const request = ++this.latest;
      const result = await response;
      if (request === this.latest) this.result = result;
    }
  }

  const fixture = await createFixture('<p>${result}</p>', Search).started;
  try {
    let finishFirst!: (result: string) => void;
    const slow = new Promise<string>(resolve => { finishFirst = resolve; });
    const first = fixture.component.search(slow);
    await fixture.component.search(Promise.resolve('New result'));
    await tasksSettled();
    fixture.assertText('p', 'New result');

    finishFirst('Old result');
    await first;
    await tasksSettled();
    fixture.assertText('p', 'New result');
  } finally {
    await fixture.stop(true);
  }
});
```

### Testing Timeout Scenarios

Use fake timers to check both sides of the deadline without waiting in real time. Advancing the clock fires the timer. Await the operation to let its continuation run, then wait for the DOM update.

```typescript
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

it('shows a timeout only after five seconds', async () => {
  class App {
    status = 'Loading';

    async load(request: Promise<string>) {
      let timer: number | undefined;
      const timeout = new Promise<string>(resolve => {
        timer = window.setTimeout(() => resolve('Timed out'), 5000);
      });
      try {
        this.status = await Promise.race([request, timeout]);
      } finally {
        window.clearTimeout(timer);
      }
    }
  }

  const fixture = await createFixture('<p>${status}</p>', App).started;
  jest.useFakeTimers();
  try {
    const operation = fixture.component.load(new Promise<string>(() => {}));
    await jest.advanceTimersByTimeAsync(4999);
    await tasksSettled();
    fixture.assertText('p', 'Loading');

    await jest.advanceTimersByTimeAsync(1);
    await operation;
    await tasksSettled();
    fixture.assertText('p', 'Timed out');
  } finally {
    jest.useRealTimers();
    await fixture.stop(true);
  }
});
```

## Best Practices Summary

### 1. **Test Organization**

Name the behavior that would break, such as “keeps the name when returning from review.” Give each test its own fixture.

### 2. **Assertion Strategies**

Check the initial state, perform the action, and verify the effect. If a click should change the view, check the rendered result as well as any relevant component state.

### 3. **Mock Management**

Mock the dependency, then drive the component that calls it. Remove listeners and restore Jest timers or spies in `finally`.

### 4. **Async Handling**

Await startup, then await the operation your test starts. Use `tasksSettled()` for Aurelia's queued work. It won't finish an unrelated pending request for you.

### 5. **Performance Considerations**

Verify the amount of work done before comparing timings. If repeated mounting makes a page slower, check for duplicate event handlers and subscriptions that survive teardown.
