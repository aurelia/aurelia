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

  it('updates and edits the selected record inside an active if without replacing the input', async function () {
    const first = { code: 'first', editable: true };
    const second = { code: 'second', editable: true };
    const fixture = await createFixture(
      `<section with.bind="selected">
        <h2 textcontent.bind="code"></h2>
        <input if.bind="editable" value.bind="code">
      </section>`,
      class { public selected = first; },
    ).started;
    const input = fixture.getBy('input');
    assert.strictEqual(input.value, 'first');

    fixture.component.selected = second;
    await tasksSettled();
    assert.strictEqual(fixture.getBy('input'), input);
    assert.strictEqual(fixture.getBy('h2').textContent, 'second');
    const displayed = input.value;
    fixture.type(input, 'edited');
    assert.strictEqual(second.code, 'edited');
    assert.strictEqual(first.code, 'first');
    assert.strictEqual(displayed, 'second');
    first.code = 'old';
    await tasksSettled();
    assert.strictEqual(input.value, 'edited');
    second.code = 'current';
    await tasksSettled();
    assert.strictEqual(input.value, 'current');
    await fixture.stop(true);
  });

  it('binds a newly shown branch to the current record', async function () {
    const fixture = await createFixture(
      '<section with.bind="selected"><input if.bind="editable" value.bind="code"></section>',
      class {
        public selected: { code: string; editable: boolean } | undefined = { code: 'closed', editable: false };
      },
    ).started;
    fixture.component.selected = { code: 'open', editable: true };
    await tasksSettled();
    assert.strictEqual(fixture.getBy('input').value, 'open');

    fixture.component.selected = void 0;
    await tasksSettled();
    assert.strictEqual(fixture.queryBy('input'), null);
    await fixture.stop(true);
  });

  it('finishes with the latest selection when clearing a ref changes the selection again', async function () {
    class Item {
      public constructor(public code: string) {}
      private target: HTMLInputElement | null = null;
      public get editor() { return this.target; }
      public set editor(input: HTMLInputElement | null) {
        this.target = input;
        if (input === null && this === first) {
          fixture.component.selected = last;
        }
      }
    }
    const first = new Item('first');
    const next = new Item('next');
    const last = new Item('last');
    const fixture = await createFixture(
      '<section with.bind="selected"><input value.bind="code" ref="editor"><b>${code}</b></section>',
      class { public selected = first; },
    ).started;
    fixture.component.selected = next;
    await tasksSettled();
    fixture.assertText('last');
    const input = fixture.getBy('input');
    assert.strictEqual(last.editor, input);
    fixture.type(input, 'edited');
    assert.strictEqual(last.code, 'edited');
    assert.strictEqual(next.code, 'next');
    await fixture.stop(true);
  });

  it('preserves row locals and reconnects parent bindings for retained repeat rows', async function () {
    const items = ['a', 'b'];
    const fixture = await createFixture(
      '<section with.bind="selected"><span repeat.for="item of items">${$parent.code}:${item}</span></section>',
      class { public selected = { code: 'first', items }; },
    ).started;
    const [a, b] = fixture.getAllBy('span');
    fixture.component.selected = { code: 'second', items };
    await tasksSettled();
    assert.strictEqual(fixture.getAllBy('span')[0], a);
    assert.strictEqual(fixture.getAllBy('span')[1], b);
    assert.strictEqual(a.textContent, 'second:a');
    assert.strictEqual(b.textContent, 'second:b');
    await fixture.stop(true);
  });

  it('clears refs on the outgoing record and uses the new record for nested events', async function () {
    class Item {
      public input: HTMLInputElement | null = null;
      public saved = false;
    }
    const first = new Item();
    const second = new Item();
    const fixture = await createFixture(
      '<section with.bind="selected"><template if.bind="true"><input ref="input"><button click.trigger="saved = true">Save</button></template></section>',
      class { public selected = first; },
    ).started;
    const input = fixture.getBy('input');
    assert.strictEqual(first.input, input);
    fixture.component.selected = second;
    await tasksSettled();
    assert.strictEqual(first.input, null);
    assert.strictEqual(second.input, input);
    fixture.getBy('button').click();
    assert.strictEqual(first.saved, false);
    assert.strictEqual(second.saved, true);
    await fixture.stop(true);
    assert.strictEqual(second.input, null);
  });

  it('updates the parent record of a settled promise without replacing its result', async function () {
    const request = Promise.resolve('ready');
    const fixture = await createFixture(
      '<section with.bind="selected"><div promise.bind="request"><span then.from-view="state">${state}:${$parent.code}</span></div></section>',
      class { public selected = { code: 'first', request }; },
    ).started;
    await tasksSettled();
    fixture.assertText('ready:first');
    fixture.component.selected = { code: 'second', request };
    await tasksSettled();
    fixture.assertText('ready:second');
    await fixture.stop(true);
  });

  it('keeps projected content in the declaring scope and leaves the component alone', async function () {
    let evaluations = 0;
    const Panel = CustomElement.define({ name: 'edit-panel', template: '<b>${label}</b><au-slot></au-slot>' }, class {
      public get label() {
        ++evaluations;
        return 'label';
      }
    });
    const first = { code: 'first' };
    const second = { code: 'second' };
    const fixture = await createFixture(
      '<div with.bind="selected"><edit-panel><edit-panel><input value.bind="code"></edit-panel></edit-panel></div>',
      class { public selected = first; },
      [Panel],
    ).started;
    const input = fixture.getBy('input');
    const before = evaluations;
    fixture.component.selected = second;
    await tasksSettled();
    assert.strictEqual(input.value, 'second');
    assert.strictEqual(evaluations, before);
    fixture.type(input, 'edited');
    assert.strictEqual(second.code, 'edited');
    assert.strictEqual(first.code, 'first');
    await fixture.stop(true);
  });

  it('reconnects a captured binding to its declaring scope', async function () {
    const Editor = CustomElement.define({ name: 'code-editor', template: '<input ...$attrs>', capture: true }, class {});
    const fixture = await createFixture(
      '<div with.bind="selected"><code-editor value.bind="code"></code-editor></div>',
      class { public selected = { code: 'first' }; },
      [Editor],
    ).started;
    const input = fixture.getBy('input');
    fixture.component.selected = { code: 'second' };
    await tasksSettled();
    assert.strictEqual(input.value, 'second');
    await fixture.stop(true);
  });

  it('updates explicit parent reads without rebinding the component itself', async function () {
    let reads = 0;
    const Child = CustomElement.define({
      name: 'child-editor',
      template: '<input value.bind="$parent.code" ref="$parent.editor"><span>${$parent[key]}:${label}:${$parent.alias}</span>',
    }, class {
      public key = 'code';
      public get label() {
        ++reads;
        return 'label';
      }
    });
    const first = { code: 'first', editor: null as HTMLInputElement | null };
    const second = { code: 'second', editor: null as HTMLInputElement | null };
    const fixture = await createFixture(
      '<div with.bind="selected"><let alias.bind="code"></let><child-editor></child-editor></div>',
      class { public selected = first; },
      [Child],
    ).started;
    const input = fixture.getBy('input');
    const before = reads;
    assert.strictEqual(first.editor, input);
    fixture.component.selected = second;
    await tasksSettled();
    assert.strictEqual(reads, before);
    assert.strictEqual(input.value, 'second');
    fixture.assertText('second:label:second');
    assert.strictEqual(first.editor, null);
    assert.strictEqual(second.editor, input);

    fixture.type(input, 'edited');
    assert.strictEqual(second.code, 'edited');
    assert.strictEqual(first.code, 'first');
    await tasksSettled();
    fixture.assertText('edited:label:edited');
    const replacement = fixture.ctx.doc.createElement('input');
    second.editor = replacement;
    fixture.component.selected = first;
    await tasksSettled();
    assert.strictEqual(second.editor, replacement);
    assert.strictEqual(first.editor, input);
    await fixture.stop(true);
    assert.strictEqual(first.editor, null);
  });

  it('does not rebind a branch that has started detaching', async function () {
    let finish!: () => void;
    const gate = new Promise<void>(resolve => { finish = resolve; });
    const changes: string[] = [];
    const Child = CustomElement.define({ name: 'async-editor', bindables: ['code'] }, class {
      public code!: string;
      public codeChanged(value: string) { changes.push(value); }
      public detaching() {
        changes.push(this.code);
        return gate;
      }
    });
    const fixture = await createFixture(
      '<section with.bind="selected"><div if.bind="editable"><input ref="editor"><async-editor code.bind="code"></async-editor></div></section>',
      class { public selected = { code: 'first', editable: true, editor: null }; },
      [Child],
    ).started;
    const first = fixture.component.selected;
    const second = { code: 'second', editable: false, editor: null };
    try {
      fixture.component.selected = second;
      await tasksSettled();
      assert.strictEqual(first.editor, null);
      assert.strictEqual(second.editor, null);
      assert.deepStrictEqual(changes, ['first']);
    } finally {
      finish();
      await fixture.stop(true);
    }
  });

  it('drops let declarations from a branch that is now hidden', async function () {
    const fixture = await createFixture(
      '<section with.bind="selected"><div if.bind="open"><let label.bind="code"></let></div><b>${label}</b></section>',
      class { public selected = { open: true, code: 'first', label: 'a' }; },
    ).started;
    fixture.component.selected = { open: false, code: 'second', label: 'b' };
    await tasksSettled();
    fixture.assertText('b');
    await fixture.stop(true);
  });

  it('does not retarget captured bindings while their view detaches', async function () {
    let finish!: () => void;
    const gate = new Promise<void>(resolve => { finish = resolve; });
    const Child = CustomElement.define({ name: 'slow-child' }, class {
      public detaching() { return gate; }
    });
    const Editor = CustomElement.define({
      name: 'gated-editor',
      capture: true,
      bindables: ['open'],
      template: '<div if.bind="open"><input ...$attrs><slow-child></slow-child></div>',
    }, class {});
    const fixture = await createFixture(
      '<section with.bind="selected"><gated-editor open.bind="open" value.bind="code"></gated-editor></section>',
      class { public selected = { open: true, code: 'first' }; },
      [Editor, Child],
    ).started;
    const input = fixture.getBy('input');
    try {
      fixture.component.selected = { open: false, code: 'second' };
      await tasksSettled();
      assert.strictEqual(input.value, 'first');
      fixture.type(input, 'edited');
      assert.strictEqual(fixture.component.selected.code, 'second');
    } finally {
      finish();
      await fixture.stop(true);
    }
  });

  it('refreshes parent reads without overwriting an edited local in a retained row', async function () {
    const items = [{ code: 'original' }];
    const fixture = await createFixture(
      '<section with.bind="selected"><div repeat.for="{ code } of items"><input value.bind="code"><b>${$parent.label}:${code}</b></div></section>',
      class { public selected = { label: 'first', items }; },
    ).started;
    const input = fixture.getBy('input');
    fixture.type(input, 'draft');
    await tasksSettled();
    fixture.assertText('first:draft');

    fixture.component.selected = { label: 'second', items };
    await tasksSettled();
    fixture.assertText('second:draft');
    assert.strictEqual(input.value, 'draft');
    assert.strictEqual(items[0].code, 'original');

    items[0].code = 'published';
    await tasksSettled();
    fixture.assertText('second:published');
    await fixture.stop(true);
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
