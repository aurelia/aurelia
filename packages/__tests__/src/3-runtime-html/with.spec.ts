import { IEventAggregator, resolve } from '@aurelia/kernel';
import { assert, createFixture } from '@aurelia/testing';
import { tasksSettled } from '@aurelia/runtime';
import { CustomElement } from '@aurelia/runtime-html';

describe('3-runtime-html/with.spec.ts', function () {
  it('reuses the child and its subscription when a cached if reactivates with a new model', async function () {
    const received: string[] = [];
    let disposed = 0;
    const Child = CustomElement.define({ name: 'view-child', bindables: ['label'], template: '${label}' }, class {
      public label!: string;
      private readonly subscription = resolve(IEventAggregator).subscribe('refresh', () => {
        received.push(this.label);
      });

      public dispose(): void {
        ++disposed;
        this.subscription.dispose();
      }
    });
    const fixture = await createFixture(
      '<div if.bind="show"><div with.bind="model"><view-child label.bind="name"></view-child></div></div>',
      class App {
        public show = true;
        public model = { name: 'first' };
      },
      [Child],
    ).started;
    const events = fixture.container.get(IEventAggregator);
    const child = fixture.getBy('view-child');
    fixture.assertText('first');
    events.publish('refresh');

    for (const name of ['second', 'third']) {
      fixture.component.show = false;
      await tasksSettled();
      fixture.assertText('');
      assert.strictEqual(disposed, 0);

      fixture.component.model = { name };
      fixture.component.show = true;
      await tasksSettled();
      fixture.assertText(name);
      events.publish('refresh');
    }
    assert.deepStrictEqual(received, ['first', 'second', 'third']);
    assert.strictEqual(fixture.getBy('view-child'), child);

    await fixture.stop(true);
    assert.strictEqual(disposed, 1);
    events.publish('refresh');
    assert.deepStrictEqual(received, ['first', 'second', 'third']);
  });

  it('disposes the with child when an uncached if hides its branch', async function () {
    let disposed = 0;
    const Child = CustomElement.define({ name: 'view-child', template: 'child' }, class {
      public dispose(): void { ++disposed; }
    });
    const fixture = await createFixture(
      '<div if="value.bind: show; cache: false"><view-child with.bind="model"></view-child></div>',
      class App {
        public show = true;
        public model = {};
      },
      [Child],
    ).started;

    fixture.component.show = false;
    await tasksSettled();
    assert.strictEqual(disposed, 1);

    fixture.component.show = true;
    await tasksSettled();
    fixture.assertText('child');
    await fixture.stop(true);
    assert.strictEqual(disposed, 2);
  });

  it('works with static scope', async function () {
    const template = `Application name: \${name}
    <div with.bind="contract">
      Contact name: <input value.bind="name">
      Contact address: <input value.bind="address">
    </div>`;
    const { ctx, appHost, component } = createFixture(
      template,
      class App {
        public name = 'Contract editor';
        public contract = {
          name: 'name-1',
          address: 'address-1'
        };
      }
    );

    assert.includes(appHost.textContent, 'Application name: Contract editor');
    const [input1, input2] = Array.from(appHost.querySelectorAll('input'));

    assert.strictEqual(input1.value, 'name-1');
    assert.strictEqual(input2.value, 'address-1');

    input1.value = 'name-11';
    input1.dispatchEvent(new ctx.Event('change'));
    assert.strictEqual(component.contract.name, 'name-11');
  });

  it('works with dynamic scope', async function () {
    const template = `
    <button repeat.for="contract of contracts" click.trigger="selected = contract">\${contract}</button>
    <div with.bind="selected">
      <input value.bind="name">
      <input value.bind="address">
    </div>`;
    const { appHost, tearDown } = await createFixture(
      template,
      class App {
        public contracts = [{
          name: 'name-1',
          address: 'address-1'
        }, {
          name: 'name-2',
          address: 'address-2'
        }];
      }
    ).started;

    const buttons = Array.from(appHost.querySelectorAll('button'));
    const [input1, input2] = Array.from(appHost.querySelectorAll('input'));

    assert.strictEqual(input1.value, '');
    assert.strictEqual(input2.value, '');

    buttons[0].click();
    await tasksSettled();
    assert.strictEqual(input1.value, 'name-1');
    assert.strictEqual(input2.value, 'address-1');

    await tearDown();
  });

  it('works with dynamic scope + various kind of binding', async function () {
    const template = `
    <button repeat.for="contract of contracts" click.trigger="selected = contract">\${contract}</button>
    <div with.bind="selected">
      <input value.bind="name">
      <input value.bind="address">
      <span data-name=\${name} data-address.attr="address" ref="$parent.span">\${name}</span>
    </div>`;
    const { appHost, component, tearDown } = await createFixture(
      template,
      class App {
        public span: HTMLSpanElement;
        public contracts = [{
          name: 'name-1',
          address: 'address-1'
        }, {
          name: 'name-2',
          address: 'address-2'
        }];
      }
    ).started;

    const buttons = Array.from(appHost.querySelectorAll('button'));
    const [input1, input2] = Array.from(appHost.querySelectorAll('input'));

    assert.strictEqual(input1.value, '');
    assert.strictEqual(input2.value, '');

    buttons[0].click();
    await tasksSettled();
    assert.strictEqual(input1.value, 'name-1');
    assert.strictEqual(input2.value, 'address-1');

    const span = appHost.querySelector('span');
    assert.strictEqual(span.textContent, 'name-1');
    assert.strictEqual(span.getAttribute('data-name'), 'name-1');
    assert.strictEqual(span.getAttribute('data-address'), 'address-1');

    assert.strictEqual(component.span, span);

    await tearDown();
  });
});
