import { assert, createFixture } from '@aurelia/testing';
import { tasksSettled } from '@aurelia/runtime';
import { isNode } from '../util.js';

describe('3-runtime-html/input.spec.ts', function () {
  const isTestingInNode = isNode();

  it('works: input[text] value.bind', async function () {
    const { appHost, component, ctx } = createFixture(
      `<input value.bind="message">`,
      class App {
        public message = 'Hello';
      }
    );

    const input= appHost.querySelector('input');
    assert.strictEqual(input.value, 'Hello');

    input.value = 'world';
    input.dispatchEvent(new ctx.Event('change'));
    assert.strictEqual(component.message, 'world');

    component.message = 'hello world';
    await tasksSettled();
    assert.strictEqual(input.value, 'hello world');
  });

  it('binds a date input to a Date and clears it to null', async function () {
    const fixture = await createFixture(
      '<input type="date" value-as-date.bind="dueDate">',
      { dueDate: new Date(Date.UTC(2024, 1, 29)) },
    ).started;
    const { component, ctx } = fixture;
    const input = fixture.getBy('input');
    assert.strictEqual(input.value, '2024-02-29');

    fixture.type(input, '2024-03-01');
    assert.instanceOf(component.dueDate, Date);
    assert.strictEqual(component.dueDate.getTime(), Date.UTC(2024, 2, 1));

    input.value = '2024-03-02';
    input.dispatchEvent(new ctx.Event('change'));
    assert.strictEqual(component.dueDate.getTime(), Date.UTC(2024, 2, 2));

    fixture.type(input, '');
    assert.strictEqual(component.dueDate, null);
  });

  it('writes one date to the model when the same edit fires input and change', async function () {
    let writes = 0;
    const fixture = await createFixture(
      '<input type="date" value-as-date.bind="dueDate">',
      class {
        private saved = new Date(Date.UTC(2024, 1, 28));
        public get dueDate() { return this.saved; }
        public set dueDate(value: Date) {
          writes++;
          this.saved = value;
        }
      },
    ).started;

    fixture.type('input', '2024-02-29');
    const entered = fixture.component.dueDate;
    assert.strictEqual(entered.getTime(), Date.UTC(2024, 1, 29));
    fixture.trigger('input', 'change');
    await tasksSettled();
    assert.strictEqual(writes, 1);
    assert.strictEqual(fixture.component.dueDate, entered);
  });

  for (const empty of [null, undefined]) {
    it(`starts and resets a date input to empty for ${empty}`, async function () {
      const fixture = await createFixture(
        '<input type="date" value-as-date.bind="dueDate">',
        class { public dueDate: Date | null | undefined = empty; },
      ).started;
      fixture.assertValue('input', '');
      fixture.component.dueDate = new Date(Date.UTC(2025, 0, 1));
      await tasksSettled();
      fixture.assertValue('input', '2025-01-01');

      fixture.component.dueDate = empty;
      await tasksSettled();
      fixture.assertValue('input', '');
      assert.strictEqual(fixture.component.dueDate, empty);
    });
  }

  if (!isTestingInNode) {
    it('works: input[number] + value-as-number.bind', async function () {
      const { appHost, component, ctx } = createFixture(
        `<input type=number value-as-number.bind="count">`,
        class App {
          public count = 0;
        }
      );

      const input= appHost.querySelector('input');
      assert.strictEqual(input.value, '0');
      assert.strictEqual(input.valueAsNumber, 0);

      input.value = '100';
      input.dispatchEvent(new ctx.Event('change'));
      assert.strictEqual(component.count, 100);
    });

    it('treats file input ".bind" to as ".from-view"', async function () {
      const { component } = createFixture(
        `<input type=file files.bind="file">`,
        class App {
          public file = '';
        }
      );

      await assert.doesNotReject(async () => {
        component.file = 'c:/my-file.txt';
        await tasksSettled();
      });
    });

    it('special property valueAsNumber on <input type=number> + bad value', async function () {
      const { appHost: host, component: comp, ctx } = createFixture(
        `<input type=number value-as-number.bind="count">`,
        { count: 0 }
      );
      const input = host.querySelector('input');
      assert.strictEqual(input.valueAsNumber, 0);

      input.valueAsNumber = 5;
      input.dispatchEvent(new ctx.CustomEvent('change'));
      assert.strictEqual(comp.count, 5);

      input.valueAsNumber = NaN;
      input.dispatchEvent(new ctx.CustomEvent('change'));
      assert.strictEqual(comp.count, NaN);

      input.valueAsNumber = 'abc' as any;
      input.dispatchEvent(new ctx.CustomEvent('change'));
      assert.strictEqual(comp.count, NaN);

      // reset first
      input.valueAsNumber = 0;
      input.dispatchEvent(new ctx.CustomEvent('change'));
      assert.strictEqual(comp.count, 0);

      // then bogus value
      comp.count = 'abc' as any;
      await tasksSettled();
      assert.strictEqual(input.valueAsNumber, NaN);
      // input.valueAsNumber observer does not propagate the value back
      // this may result in some GH issues
      assert.strictEqual(comp.count, 'abc', 'comp.count === abc');

      input.value = '123';
      input.dispatchEvent(new ctx.CustomEvent('change'));
      assert.strictEqual(comp.count, 123);
    });

    it('special property valueAsNumber on <input type=date>', async function () {
      const { appHost: host, component: comp, ctx } = createFixture(
        `<input type=date value-as-number.bind="count">`,
        { count: undefined }
      );
      const input = host.querySelector('input');
      assert.strictEqual(input.valueAsNumber, 0);

      // invalid, though not propagating change to view model just yet
      // because the value of the input hasn't actually been changed in the observer:
      // when adding the first subscriber, input valueAsNumber observer gets its initial value as 0
      // so now, it wouldn't detect any change -> comp.count === undefined
      input.valueAsNumber = 5;
      input.dispatchEvent(new ctx.CustomEvent('change'));
      assert.strictEqual(comp.count, undefined);

      const todayInMs = new Date(2021, 1, 14).getTime();
      // when entering a Date, its YYYY-MM-DD format is used to display
      // unfortunately, this creates a loss, as it's in UTC,
      // and when converting back to number of Ms, it's different with the input
      // so calculating the real value here using the string representation of the date in the <input/>
      // example:       for GMT+11
      // when enter:    input.valueAsNumber = new Date(2021, 01, 14)
      // will display:  13/02/2021
      input.valueAsNumber = todayInMs;
      const actualReturnedTimeInMs = new Date(input.valueAsDate).getTime();
      input.dispatchEvent(new ctx.CustomEvent('change'));
      assert.strictEqual(input.valueAsNumber, actualReturnedTimeInMs, 'input[type=date].valueAsNumber === today_in_ms');
      assert.strictEqual(comp.count, actualReturnedTimeInMs, 'vm.count === today_in_ms');

      input.valueAsNumber = 'abc' as any;
      input.dispatchEvent(new ctx.CustomEvent('change'));
      assert.strictEqual(comp.count, NaN, 'comp.count === NaN when input.valueAsNumber is bogus');

      // then bogus value
      comp.count = 'abc' as any;
      await tasksSettled();
      assert.strictEqual(input.valueAsNumber, NaN);
      // input.valueAsNumber observer does not propagate the value back
      // this may result in some GH issues
      assert.strictEqual(comp.count, 'abc', 'comp.count === abc');
    });
  }

  it('works: textarea + value.bind', async function () {
    const { appHost, component, ctx } = createFixture(
      `<textarea value.bind="message">`,
      class App {
        public message = 'Hello';
      }
    );

    const input= appHost.querySelector('textarea');
    assert.strictEqual(input.value, 'Hello');

    input.value = 'world';
    input.dispatchEvent(new ctx.Event('change'));
    assert.strictEqual(component.message, 'world');

    component.message = 'hello world';
    await tasksSettled();
    assert.strictEqual(input.value, 'hello world');
  });

  it('assigns removes attribute to "minLength", "maxLength" on null/undefined', async function () {
    const { assertAttr } = createFixture
      .html`<input minlength.bind="null" maxlength.bind="undefined">`
      .build();

    assertAttr('input', 'minlength', null);
    assertAttr('input', 'maxlength', null);
  });

  it('removes "placeholder" attr on null/undefined', async function () {
    const { assertAttr } = createFixture
      .html`<input placeholder.bind="null">`
      .build();

    assertAttr('input', 'placeholder', null);
  });

  it('assigns "size" attr correctly', async function () {
    const { assertAttr } = createFixture
      .html`<input size.bind="1">`
      .build();

    assertAttr('input', 'size', '1');
  });

  it('removes "size" attr on null/undefined', async function () {
    const { assertAttr } = createFixture
      .html`<input size.bind="null">`
      .build();

    assertAttr('input', 'size', null);
  });

  it('removes "pattern" attr on null/undefined', async function () {
    const { assertAttr } = createFixture
      .html`<input pattern.bind="null">`
      .build();

    assertAttr('input', 'pattern', null);
  });

  it('removes "title" attr on null/undefined', async function () {
    const { assertAttr } = createFixture
      .html`<input title.bind="null">`
      .build();

    assertAttr('input', 'title', null);
  });

  it('sets popover API attrs', async function () {
    const { assertAttr } = createFixture
      .component({ target: 'a', toggle: 'auto' })
      // both button and input will be the same so it's fine
      .html`<input popover="null" popovertarget='\${target}' popovertargetaction=\${toggle}>`
      .build();

    assertAttr('input', 'popovertarget', 'a');
    assertAttr('input', 'popovertargetaction', 'auto');
  });

  describe('gh issues', function () {
    it('selects radio when radios are rendered inside an [if]', async function () {
      const { assertChecked, trigger } = createFixture(
        `
        <let show.bind="true" option.bind="'s'"></let>
        <input if.bind="show"  id="blue"  type="radio" name="r1" checked.bind="option" value="s" />
        <input if.bind="!show" id="green" type="radio" name="r1" checked.bind="option" value="s" />
        <button click.trigger="show = !show">toggle</button>
        `
      );

      trigger('button', 'click');
      await tasksSettled();
      assertChecked('#green', true);

      trigger('button', 'click');
      await tasksSettled();
      assertChecked('#blue', true);

      trigger('button', 'click');
      await tasksSettled();
      assertChecked('#green', true);
    });
  });
});
