import { assert, createFixture } from '@aurelia/testing';
import { tasksSettled } from '@aurelia/runtime';
import { CustomElement } from '@aurelia/runtime-html';

describe('3-runtime-html/with.spec.ts', function () {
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

  const controls = (record: string) => `<input value.bind="${record}.code">
    <button click.trigger="${record}.save()">Save</button>
    <leave-transition></leave-transition>`;

  for (const [location, content, template, closeFirst] of [
    [
      'on the editor',
      '<record-editor if.bind="editable"></record-editor>',
      controls('$parent'),
      false,
    ],
    [
      'inside the editor',
      '<record-editor open.bind="editable"></record-editor>',
      `<div if.bind="open">${controls('$parent')}</div>`,
      false,
    ],
    [
      'in a retained row',
      '<template repeat.for="id of ids"><record-editor if.bind="$parent.editable"></record-editor></template>',
      controls('$parent.$parent'),
      true,
    ],
  ] as const) {
    it(`does not send edits or Save to the next record while an if ${location} is detaching`, async function () {
      let finish!: () => void;
      const gate = new Promise<void>(resolve => { finish = resolve; });
      let leaving = false;
      const Transition = CustomElement.define({ name: 'leave-transition' }, class {
        public detaching() {
          leaving = true;
          return gate;
        }
      });
      const Editor = CustomElement.define({
        name: 'record-editor',
        bindables: ['open'],
        dependencies: [Transition],
        template,
      }, class {});
      const ids = ['item'];
      const saves: string[] = [];
      const first = { code: 'A', editable: true, ids, save() { saves.push('A'); } };
      const second = { code: 'B', editable: false, ids, save() { saves.push('B'); } };
      const fixture = await createFixture(
        `<section with.bind="selected">${content}</section>`,
        class { public selected = first; },
        [Editor],
      ).started;
      const input = fixture.getBy('input');
      const save = fixture.getBy('button');
      try {
        if (closeFirst) {
          // Start leaving on A so this case doesn't depend on the retained row picking up B's editable flag.
          first.editable = false;
          await tasksSettled();
          assert.strictEqual(leaving, true);
        }
        fixture.component.selected = second;
        await tasksSettled();
        assert.strictEqual(leaving, true);
        assert.strictEqual(fixture.getBy('input'), input);
        assert.strictEqual(input.value, 'A');

        fixture.type(input, 'edited');
        save.click();
        await tasksSettled();
        assert.deepStrictEqual({ code: second.code, saved: saves.includes('B') }, { code: 'B', saved: false });
      } finally {
        finish();
        await fixture.stop(true);
      }
    });
  }
});
