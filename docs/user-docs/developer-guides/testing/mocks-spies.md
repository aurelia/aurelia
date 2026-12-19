# How to Mock, Stub, and Spy on DI Dependencies

A stock check fails. Should the customer see **Sold out**? A test that checks only whether you called the inventory service can pass even if the page treats a failed request as a stock count of zero.

Use dependency injection (DI) to give the component a different answer in each test. Start with a count of zero, then [reject the request and retry it](#testing-error-scenarios). Check both the product code the component sends and the result it displays.

## Understanding Mocks, Stubs, and Spies

- **Stub** a method to control its answer. Return zero to exercise the sold-out case.
- **Mock** a dependency to check how the component uses it. Did it request the right product?
- **Spy** on a method to record calls. If the result matters, make sure the spy still calls the implementation.

If you're testing an Aurelia feature itself, [use the real package](#testing-with-official-aurelia-packages) and control its inputs instead.

## Using Sinon for Mocking, Stubbing, and Spying

### Installing Sinon

Start with the [Jest and JSDOM setup](README.md#how-do-i-set-up-my-test-environment). The Sinon examples use Jest 29, TypeScript compiled to CommonJS and `@types/node` for `require`. Here are the versions of Sinon and its types used below:

```shell
npm install -D --save-exact sinon@19.0.5 @types/sinon@17.0.4
```

{% hint style="warning" %}
If you're using JavaScript, omit `@types/sinon`.
{% endhint %}

### Using Sinon in Your Tests

The TypeScript blocks on this page go in **one Jest spec file, in order**. Start with this shared setup. The package examples at the end include their own additional imports, so you can omit those sections if you don't use the packages.

Under JSDOM, Jest can select Sinon's browser ES module and fail on `export`. The `require` line below loads Sinon's bundled script instead. If you're only using Jest or Aurelia's built-in spy, omit that line and the two Sinon tests.

{% code title="stock.spec.ts" %}
```typescript
import { DI, ILogger, Registration, factory, inject, lazy, optional, resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { createFixture, createSpy } from '@aurelia/testing';

const { spy, stub }: typeof import('sinon') = require('sinon/pkg/sinon.js');

interface Inventory {
  available(sku: string): Promise<number>;
}

const IInventory = DI.createInterface<Inventory>('IInventory');

class StockPanel {
  sku = '';
  status = 'Not checked';

  constructor(private readonly inventory: Inventory = resolve(IInventory)) {}

  async check() {
    try {
      const count = await this.inventory.available(this.sku);
      this.status = count === 0 ? 'Sold out' : `${count} available`;
    } catch {
      this.status = 'Try again';
    }
  }
}

const stockView = '<input value.bind="sku"><output>${status}</output>';

function createPanel(inventory: Inventory) {
  return createFixture(
    stockView,
    StockPanel,
    [Registration.instance(IInventory, inventory)],
  );
}
```
{% endcode %}

`StockPanel` is the second argument to `createFixture`, so `fixture.component` is the panel. If you mounted a parent with `<stock-panel>` in its template, `fixture.component` would be the parent.

Put registrations in the **third** argument so Aurelia can resolve the inventory when it constructs the panel. The fourth argument, `autoStart`, controls startup.

The next helper enters `P4` through the input binding and calls the panel's `check()` method. Await the method to finish the lookup, then use `tasksSettled()` to let Aurelia update the DOM.

{% code title="stock.spec.ts" %}
```typescript
async function expectStock(inventory: Inventory, expected: string) {
  const fixture = createPanel(inventory);
  try {
    await fixture.started;
    fixture.assertText('output', 'Not checked');
    fixture.type('input', 'P4');
    await fixture.component.check();
    await tasksSettled();
    fixture.assertText('output', expected);
  } finally {
    await fixture.stop(true);
  }
}

class Warehouse implements Inventory {
  constructor(private readonly counts: Map<string, number>) {}

  async available(sku: string) {
    return this.counts.get(sku) ?? 0;
  }
}
```
{% endcode %}

### Stubbing Individual Methods

Suppose the warehouse has three units left. Stub just `available` to see what the panel displays when the last unit sells.

```typescript
it('shows Sold out when the warehouse returns zero', async () => {
  const warehouse = new Warehouse(new Map([['P4', 3]]));
  const available = stub(warehouse, 'available').resolves(0);
  try {
    await expectStock(warehouse, 'Sold out');
    expect(available.calledOnceWithExactly('P4')).toBe(true);
  } finally {
    available.restore();
  }
});
```

### Mocking an Entire Dependency

If you don't need the warehouse at all, pass an object that implements the panel's `Inventory` interface. `Registration.instance` in `createPanel` gives the panel that exact object, so you can inspect its calls afterward.

```typescript
it('asks for the selected product', async () => {
  const inventory: Inventory = { available: jest.fn().mockResolvedValue(2) };
  await expectStock(inventory, '2 available');
  expect(inventory.available).toHaveBeenCalledWith('P4');
});
```

### Spying on Methods

A Sinon spy records the arguments and still calls the original method. Put a second product in the warehouse so the result depends on the code the panel sends.

{% code title="stock.spec.ts" %}
```typescript
it('shows the count for P4, not the first product on the shelf', async () => {
  const warehouse = new Warehouse(new Map([['A1', 9], ['P4', 3]]));
  const available = spy(warehouse, 'available');
  try {
    await expectStock(warehouse, '3 available');
    expect(available.calledOnceWithExactly('P4')).toBe(true);
  } finally {
    available.restore();
  }
});
```
{% endcode %}

## Mocking Dependencies Directly in the Constructor

You can skip the fixture when you only need to test a method. `StockPanel` accepts an inventory in its constructor, so passing one explicitly bypasses the default `resolve(IInventory)` call.

{% code title="stock.spec.ts" %}
```typescript
it('can check a different product without mounting the view', async () => {
  const panel = new StockPanel(new Warehouse(new Map([['A1', 9]])));
  panel.sku = 'A1';
  await panel.check();
  expect(panel.status).toBe('9 available');
});
```
{% endcode %}

Don't call `new StockPanel()` without an argument in a standalone test. `resolve` needs an active container.

## Comprehensive Dependency Injection Mocking

### Testing Components with `@inject` Decorator

If you're testing an existing class with `@inject`, register the keys listed on the class just as you would for `resolve`. This component takes its inventory through the constructor and resolves the logger in a field initializer.

```typescript
@inject(IInventory)
class StockAudit {
  private readonly logger = resolve(ILogger);

  constructor(private readonly inventory: Inventory) {}

  async record(sku: string) {
    const count = await this.inventory.available(sku);
    this.logger.info('Stock checked', sku, count);
  }
}
```

### Testing Mixed DI Patterns

Don't replace `ILogger` with just `{ info: jest.fn() }`. Aurelia uses that logger too, and development builds can read `logger.root.config` while starting the app. Spy on the method of the actual logger instead.

```typescript
it('logs the result of the inventory lookup', async () => {
  const fixture = createFixture('', StockAudit, [
    Registration.instance(IInventory, new Warehouse(new Map([['P4', 3]]))),
  ]);
  try {
    await fixture.started;
    const logger = fixture.container.get(ILogger);
    const info = jest.spyOn(logger, 'info');
    try {
      await fixture.component.record('P4');
      expect(info).toHaveBeenCalledWith('Stock checked', 'P4', 3);
    } finally {
      info.mockRestore();
    }
  } finally {
    await fixture.stop(true);
  }
});
```

### Testing Interface-Based Dependency Injection

`Inventory` is a TypeScript interface. `IInventory` is the key used at runtime. Import the same key as the component. Creating another key with the same description won't replace it.

```typescript
it('resolves by key, not by the label on the key', () => {
  const container = DI.createContainer();
  try {
    const warehouse = new Warehouse(new Map());
    const otherKey = DI.createInterface<Inventory>('IInventory');
    container.register(Registration.instance(IInventory, warehouse));
    expect(container.get(IInventory)).toBe(warehouse);
    expect(container.get(optional(otherKey))).toBeUndefined();
  } finally {
    container.dispose();
  }
});
```

### Testing Optional Dependencies

Test both the missing registration and a present registration that returns zero. The difference matters to the customer.

```typescript
class StockBadge {
  private readonly inventory = resolve(optional(IInventory));

  async label() {
    if (!this.inventory) return 'Stock not tracked';
    return `In stock: ${await this.inventory.available('P4')}`;
  }
}

it('distinguishes an absent inventory from an empty warehouse', async () => {
  const container = DI.createContainer();
  try {
    const untracked = container.invoke(StockBadge);
    container.register(Registration.instance(IInventory, new Warehouse(new Map())));
    const tracked = container.invoke(StockBadge);

    expect(await untracked.label()).toBe('Stock not tracked');
    expect(await tracked.label()).toBe('In stock: 0');
  } finally {
    container.dispose();
  }
});
```

### Testing Conditional DI and Dynamic Registration

The first badge stays untracked even after you register the warehouse. Its field initializer ran when you created it. If your app chooses a registration based on configuration, make that choice **before** creating the component. To compare two configurations without changing the first one, use separate containers.

### Testing Scoped/Hierarchical DI

Register an override in a child container and request the same key from both containers. If you ask only the child, a test can pass even when you accidentally changed the parent.

```typescript
it('uses a different warehouse in the branch office', async () => {
  const parent = DI.createContainer();
  const branch = parent.createChild();
  try {
    parent.register(Registration.instance(IInventory, new Warehouse(new Map([['P4', 9]]))));
    branch.register(Registration.instance(IInventory, new Warehouse(new Map([['P4', 1]]))));

    expect(await branch.invoke(StockBadge).label()).toBe('In stock: 1');
    expect(await parent.invoke(StockBadge).label()).toBe('In stock: 9');
  } finally {
    branch.dispose();
    parent.dispose();
  }
});
```

### Testing Service Dependency Chains

How much of the chain do you want to exercise? If one unit stays on the showroom floor, the panel should show **two** available when the warehouse has three. Replacing the whole inventory with a stub that returns two would skip the calculation.

```typescript
class SaleableStock implements Inventory {
  private readonly warehouse = resolve(Warehouse);

  async available(sku: string) {
    return Math.max(0, await this.warehouse.available(sku) - 1);
  }
}

it('keeps the display unit out of the available stock', async () => {
  const warehouse = new Warehouse(new Map([['P4', 3]]));
  const fixture = createFixture(stockView, StockPanel, [
    Registration.singleton(IInventory, SaleableStock),
    Registration.instance(Warehouse, warehouse),
  ]);
  try {
    await fixture.started;
    fixture.type('input', 'P4');
    await fixture.component.check();
    await tasksSettled();
    fixture.assertText('output', '2 available');
  } finally {
    await fixture.stop(true);
  }
});
```

### Testing Factory and Transient Dependencies

When two pickers need separate lists, test what happens after one of them adds an item. Two empty lists can look identical even if both pickers have the same object.

```typescript
class PickList {
  items: string[] = [];
}

it('starts each picker with a separate list', () => {
  const container = DI.createContainer();
  try {
    container.register(Registration.transient(PickList, PickList));
    const first = container.get(PickList);
    const second = container.get(PickList);
    first.items.push('P4');
    expect(second.items).toEqual([]);
  } finally {
    container.dispose();
  }
});
```

Replacing `transient` with `singleton` would make this test fail. A transient gives you a new instance **per resolution**, not every time you read a field. If one component needs to start several lists, inject a factory and call it for each list.

```typescript
it('lets one picker start a second list', () => {
  class Picker {
    readonly startList = resolve(factory(PickList));
  }

  const container = DI.createContainer();
  try {
    const picker = container.invoke(Picker);
    const first = picker.startList();
    first.items.push('P4');
    expect(picker.startList().items).toEqual([]);
  } finally {
    container.dispose();
  }
});
```

### Testing Circular Dependencies and Complex DI Scenarios

If two services depend on each other, replacing both with mocks won't tell you whether Aurelia can construct them. Here the list requests its summary only after the list itself exists. Resolve the real pair and check that the summary reads the same list.

```typescript
it('defers the lookup until the list is ready', () => {
  class List extends PickList {
    readonly getSummary = resolve(lazy(Summary));
  }

  class Summary {
    private readonly list = resolve(List);

    get count(): number {
      return this.list.items.length;
    }
  }

  const container = DI.createContainer();
  try {
    container.register(Registration.singleton(List, List));
    const list = container.get(List);
    list.items.push('P4');
    expect(list.getSummary().count).toBe(1);
  } finally {
    container.dispose();
  }
});
```

Pass the key to `lazy`, not a function returning the key. Calling `getSummary()` in the list's constructor would bring back the circular lookup.

## Advanced Mocking Patterns

### Testing with Aurelia's Built-in Testing Utilities

Aurelia's `createSpy` records an array of arguments for each call. Use it when you need a record of the calls but don't need a mocking library.

```typescript
it('records each product lookup', async () => {
  const record = createSpy();
  const inventory: Inventory = {
    async available(sku) {
      record(sku);
      return 6;
    },
  };
  await expectStock(inventory, '6 available');
  expect(record.calls).toEqual([['P4']]);
});
```

### Mocking Complex Dependencies

Keep the contract as small as the component needs. Our panel only asks for `available`. A warehouse might also handle receiving and returns, but a stock lookup test doesn't need to implement either.

### Mocking Multiple Related Services

The [stock audit](#testing-mixed-di-patterns) controls the inventory and observes the logger. If the test replaced the audit itself, it could check that someone requested an audit but not that the log contained the right count.

### Testing Error Scenarios

A failed request isn't the same as a successful response with no stock. Use the same panel for the retry so you also check that the error disappears.

```typescript
it('offers a retry instead of reporting a failed lookup as sold out', async () => {
  const available = jest.fn(async (_sku: string) => 4)
    .mockRejectedValueOnce(new Error('Offline'));
  const fixture = createPanel({ available });
  try {
    await fixture.started;
    fixture.type('input', 'P4');
    await fixture.component.check();
    await tasksSettled();
    fixture.assertText('output', 'Try again');

    await fixture.component.check();
    await tasksSettled();
    fixture.assertText('output', '4 available');
    expect(available.mock.calls).toEqual([['P4'], ['P4']]);
  } finally {
    await fixture.stop(true);
  }
});
```

### Spy Verification Patterns

`toHaveBeenCalledWith('P4')` would pass after the first request. The assertion on `mock.calls` checks that the panel retried exactly once **and** requested the same product. If the order matters, check the calls in order rather than just counting them.

## Testing with Official Aurelia Packages

Use the packages your app uses, at matching versions. The following examples target Aurelia 2 RC.2. Each section adds its imports to the same spec file. The router, dialog and fetch tests replace only the methods the component calls. The validation, state and translation tests use real package registrations.

### Testing with @aurelia/validation

If you want to test a required field, don't stub `validate()` to return an error. Register the rule and check both sides: the same form should pass after the user supplies a product code. The rules come from `@aurelia/validation` and the [controller](../../aurelia-packages/validation/validation-controller.md) from `@aurelia/validation-html`.

```typescript
import { newInstanceForScope } from '@aurelia/kernel';
import { IValidationRules } from '@aurelia/validation';
import { IValidationController, ValidationHtmlConfiguration } from '@aurelia/validation-html';

it('requires a product code', async () => {
  class OrderForm {
    sku = '';
    readonly controller = resolve(newInstanceForScope(IValidationController));

    constructor() {
      resolve(IValidationRules).on(this).ensure('sku').required();
      this.controller.addObject(this);
    }
  }

  const fixture = createFixture('<input value.bind="sku">', OrderForm, [
    ValidationHtmlConfiguration,
  ]);
  try {
    await fixture.started;
    const { controller } = fixture.component;
    expect((await controller.validate()).valid).toBe(false);

    fixture.type('input', 'P4');
    await tasksSettled();
    expect((await controller.validate()).valid).toBe(true);
  } finally {
    await fixture.stop(true);
  }
});
```

### Testing with @aurelia/router

To check the path and navigation options a button sends, register a mock with the `IRouter` key. `load` returns a promise for a boolean, not the path you passed in.

```typescript
import { IRouter } from '@aurelia/router';

it('requests the product page with the search term in navigation state', async () => {
  class ProductLink {
    private readonly router = resolve(IRouter);

    open() {
      return this.router.load('/products/P4', { state: { search: 'paper' } });
    }
  }

  const load = jest.fn().mockResolvedValue(true);
  const fixture = createFixture('<button click.trigger="open()">Details</button>', ProductLink, [
    Registration.instance(IRouter, { load }),
  ]);
  try {
    await fixture.started;
    fixture.trigger.click('button');
    expect(load).toHaveBeenCalledWith('/products/P4', { state: { search: 'paper' } });
  } finally {
    await fixture.stop(true);
  }
});
```

This checks the request, not the history entry or destination. For a route parameter, a `canUnload` guard or the component that appears in the viewport, [start the router with real routes](../../router/testing-guide.md).

### Testing with @aurelia/state

To see whether a binding follows the store, dispatch an action rather than calling a change callback yourself. `StateDefaultConfiguration.init` registers the store and the binding behavior. Get the store after startup.

```typescript
import { IStore, StateDefaultConfiguration } from '@aurelia/state';

it('shows the remaining quantity after a reservation', async () => {
  const state = StateDefaultConfiguration.init(
    { quantity: 3 },
    (current, action) => action === 'reserve'
      ? { quantity: current.quantity - 1 }
      : current,
  );
  const fixture = createFixture('<output>${quantity & state}</output>', class App {}, [state]);
  try {
    await fixture.started;
    fixture.assertText('output', '3');
    await fixture.container.get(IStore).dispatch('reserve');
    await tasksSettled();
    fixture.assertText('output', '2');
  } finally {
    await fixture.stop(true);
  }
});
```

See [State](../../aurelia-packages/state.md) for binding to a named store.

### Testing with @aurelia/dialog

When you're testing a dialog's buttons, check which operation the component requests. You don't need to open a dialog to do this. Give the fixture the two methods it uses on `IDialogController`.

```typescript
import { DialogCloseResult, IDialogController } from '@aurelia/dialog';

class ConfirmOrder {
  private readonly dialog = resolve(IDialogController);

  confirm() {
    return this.dialog.ok('P4');
  }

  cancel() {
    return this.dialog.cancel();
  }
}

it.each(['confirm', 'cancel'])('handles the %s button', async button => {
  const controller = {
    ok: jest.fn(async (value?: unknown) => DialogCloseResult.create('ok', value)),
    cancel: jest.fn(async () => DialogCloseResult.create('cancel')),
  } satisfies Pick<IDialogController, 'ok' | 'cancel'>;
  const fixture = createFixture(
    '<button id="confirm" click.trigger="confirm()">Order</button>' +
    '<button id="cancel" click.trigger="cancel()">Cancel</button>',
    ConfirmOrder,
    [Registration.instance(IDialogController, controller)],
  );
  try {
    await fixture.started;
    fixture.trigger.click('#' + button);
    if (button === 'confirm') {
      expect(controller.ok).toHaveBeenCalledWith('P4');
      expect(controller.cancel).not.toHaveBeenCalled();
    } else {
      expect(controller.cancel).toHaveBeenCalledTimes(1);
      expect(controller.ok).not.toHaveBeenCalled();
    }
  } finally {
    await fixture.stop(true);
  }
});
```

For the opener, distinguish opening from closing. Use the real [dialog service](../../aurelia-packages/dialog.md) to test activation with a model and await `open(...).whenClosed()` to check the final status and value.

### Testing with @aurelia/fetch-client

A failed request and a response with an HTTP error status are different cases. This test simulates a rejected request. It doesn't need a network connection or a pretend response object.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';

it('reports a network failure when submitting an order', async () => {
  class OrderSubmission {
    private readonly http = resolve(IHttpClient);
    status = 'Ready';

    async submit() {
      try {
        const response = await this.http.fetch('/orders', {
          method: 'POST',
          body: JSON.stringify({ sku: 'P4' }),
        });
        this.status = response.ok ? 'Submitted' : 'Order rejected';
      } catch {
        this.status = 'Could not reach the server';
      }
    }
  }

  const fetch = jest.fn().mockRejectedValue(new Error('Offline'));
  const fixture = createFixture('<output>${status}</output>', OrderSubmission, [
    Registration.instance(IHttpClient, { fetch }),
  ]);
  try {
    await fixture.started;
    await fixture.component.submit();
    await tasksSettled();
    expect(fetch).toHaveBeenCalledWith('/orders', {
      method: 'POST',
      body: JSON.stringify({ sku: 'P4' }),
    });
    fixture.assertText('output', 'Could not reach the server');
  } finally {
    await fixture.stop(true);
  }
});
```

Replacing the client bypasses its [interceptors](../../aurelia-packages/fetch-client/interceptors.md). If those are what you're testing, keep the configured client.

### Testing with @aurelia/i18n

A spy on `setLocale` can tell you which language the user requested. It can't tell you whether the text changed. Give the [i18n plugin](../../aurelia-packages/internationalization.md) two translations and read the same element before and after the switch.

```typescript
import { I18N, I18nConfiguration } from '@aurelia/i18n';

it('translates the existing button when the locale changes', async () => {
  const i18n = I18nConfiguration.customize(options => {
    options.initOptions = {
      lng: 'en',
      resources: {
        en: { translation: { order: 'Order' } },
        es: { translation: { order: 'Pedir' } },
      },
    };
  });
  const fixture = createFixture('<button t="order"></button>', class App {}, [i18n]);
  try {
    await fixture.started;
    fixture.assertText('button', 'Order');
    await fixture.container.get(I18N).setLocale('es');
    await tasksSettled();
    fixture.assertText('button', 'Pedir');
  } finally {
    await fixture.stop(true);
  }
});
```

### Testing Package Integration Best Practices

Choose the test by what you want to learn. If the component sends the wrong product code, inspect the call. If the right code reaches the router but opens the wrong page, replacing `IRouter` hides the failure.

### Common Package Testing Patterns

| Question | Keep real | Control |
| --- | --- | --- |
| What did the component request? | The component and its event binding | The method it calls |
| What happens when a request fails? | The component's error handling and view | The rejected promise |
| Did the package update the view? | The plugin and the binding | The store action or locale change |

## Conclusion

Try changing the stock panel's `catch` block to display **Sold out**. The test for zero stock should still pass, but the retry test should fail before the second lookup. If both pass, check that you're reading the rendered result, not just the spy's call history.
