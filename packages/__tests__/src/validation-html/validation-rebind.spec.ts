import { newInstanceForScope, resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { assert, createFixture, createSpy } from '@aurelia/testing';
import { IValidationRules, type PropertyRule } from '@aurelia/validation';
import { IValidationController, type ValidationController, ValidationHtmlConfiguration, type ValidationResultTarget, ValidationTrigger } from '@aurelia/validation-html';

describe('validation-html/validation-rebind.spec.ts', function () {
  function start(template: string) {
    class Row {
      public trigger = ValidationTrigger.blur;
      public constructor(public code: string) {}
    }

    return createFixture(template, class {
      public readonly controller = resolve(newInstanceForScope(IValidationController)) as ValidationController;
      public readonly rows = [new Row('A'), new Row('B')];
      public selected = this.rows[0];
      public open = true;
      public trigger = ValidationTrigger.blur;
      public ready = Promise.resolve();
      public messages?: ValidationResultTarget[];

      public constructor() {
        resolve(IValidationRules).on(Row).ensure('code').required().withMessage('Code required');
      }

      public async show(open: boolean) {
        this.open = open;
        await tasksSettled();
      }
    }, [ValidationHtmlConfiguration]).started;
  }

  for (const trigger of Object.values(ValidationTrigger)) {
    it(`restarts ${trigger} validation on the same input for the same and a different record`, async function () {
      const { getBy, component, type, ctx } = await start(
        `<form if.bind="open"><input value.bind="selected.code & validate:'${trigger}'"></form>`
      );
      const { controller, rows } = component;
      const input = getBy('input');
      const validate = createSpy(controller, 'validateBinding', true);
      const event = trigger === ValidationTrigger.blur || trigger === ValidationTrigger.changeOrBlur ? 'blur' : 'focusout';
      const leave = () => {
        input.dispatchEvent(new ctx.Event(event, { bubbles: event === 'focusout' }));
        return tasksSettled();
      };

      for (const row of [rows[0], rows[0], rows[1]]) {
        component.selected = row;
        await component.show(true);
        assert.strictEqual(getBy('input'), input);
        assert.strictEqual(controller.bindings.size, 1);
        assert.strictEqual(controller.subscribers.size, 1);
        validate.calls.length = 0;
        type(input, '');
        await tasksSettled();
        assert.strictEqual(validate.calls.length, trigger === ValidationTrigger.change ? 1 : 0);
        await leave();
        assert.strictEqual(validate.calls.length, trigger === ValidationTrigger.manual ? 0 : 1);
        if (trigger === ValidationTrigger.manual) await controller.validate();
        assert.strictEqual(controller.results.length, 1);
        assert.strictEqual(controller.results[0].object, row);
        assert.strictEqual(controller.results[0].valid, false);

        type(input, 'updated');
        await tasksSettled();
        if (trigger === ValidationTrigger.manual) await controller.validate();
        if (trigger === ValidationTrigger.blur || trigger === ValidationTrigger.focusout) await leave();
        assert.strictEqual(controller.results[0].valid, true);
        await component.show(false);
        assert.strictEqual(controller.bindings.size, 0);
        assert.strictEqual(controller.subscribers.size, 0);
        validate.calls.length = 0;
        await leave();
        assert.strictEqual(validate.calls.length, 0);
      }
    });
  }

  for (const behavior of ['validate', 'validate:selected.trigger']) {
    it(`allows clearing the selection that hides the field with & ${behavior}`, async function () {
      const { component, getBy, ctx, type } = await start(
        `<form if.bind="selected"><input value.bind="selected.code & ${behavior}"></form>`
      );
      const { controller, rows } = component;
      const input = getBy('input');
      const listen = createSpy(input, 'addEventListener', true);
      assert.strictEqual((await controller.validate()).valid, true);
      component.selected = null;
      await tasksSettled();
      assert.strictEqual(listen.calls.length, 0);
      const validate = createSpy(controller, 'validateBinding', true);
      input.dispatchEvent(new ctx.Event('focusout', { bubbles: true }));
      await tasksSettled();
      assert.strictEqual(validate.calls.length, 0);

      component.selected = rows[1];
      await tasksSettled();
      type('input', '');
      const result = await controller.validate();
      assert.strictEqual(result.valid, false);
      assert.strictEqual(result.results[0].object, rows[1]);
    });
  }

  it('uses the latest trigger only while the field is bound', async function () {
    const { component, getBy, ctx, type } = await start(
      '<input if.bind="open" value.bind="selected.code & validate:trigger">'
    );
    const input = getBy('input');
    const validate = createSpy(component.controller, 'validateBinding', true);
    await component.show(false);
    component.trigger = ValidationTrigger.focusout;
    await tasksSettled();
    input.dispatchEvent(new ctx.Event('focusout', { bubbles: true }));
    await tasksSettled();
    assert.strictEqual(validate.calls.length, 0);

    await component.show(true);
    type(input, '');
    input.dispatchEvent(new ctx.Event('blur'));
    await tasksSettled();
    assert.strictEqual(validate.calls.length, 0);
    input.dispatchEvent(new ctx.Event('focusout', { bubbles: true }));
    await tasksSettled();
    assert.strictEqual(validate.calls.length, 1);
    assert.strictEqual(component.controller.results[0].valid, false);
  });

  it('stops observing the previous trigger when with switches records', async function () {
    const { component, type, trigger } = await start(
      '<form with.bind="selected"><input value.bind="code & validate:trigger"></form>'
    );
    const { controller, rows } = component;
    rows[1].trigger = ValidationTrigger.manual;
    component.selected = rows[1];
    await tasksSettled();
    rows[0].trigger = ValidationTrigger.focusout;
    await tasksSettled();
    type('input', '');
    trigger('input', 'focusout');
    await tasksSettled();
    assert.strictEqual(controller.results.length, 0);
    const result = await controller.validate();
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.results[0].object, rows[1]);
  });

  for (const next of [ValidationTrigger.manual, ValidationTrigger.blur]) {
    it(`does not carry a queued focusout to the next ${next} field`, async function () {
      const { component, getBy, trigger } = await start(
        '<section focusout.trigger="selected = rows[1]"><div with.bind="selected"><input value.bind="code & validate:trigger"></div></section>'
      );
      const { controller, rows } = component;
      rows[0].trigger = ValidationTrigger.focusout;
      rows[1].trigger = next;
      rows[1].code = '';
      const validate = createSpy(controller, 'validateBinding', true);
      trigger('input', 'focusout', { bubbles: true });
      assert.strictEqual(component.selected, rows[1]);
      if (next === ValidationTrigger.blur) trigger('input', 'blur');
      await tasksSettled();
      assert.strictEqual(getBy('input').value, '');
      const expected = next === ValidationTrigger.blur ? 1 : 0;
      assert.strictEqual(validate.calls.length, expected);
      assert.strictEqual(controller.results.length, expected);
      if (expected === 1) assert.strictEqual(controller.results[0].object, rows[1]);
      const result = await controller.validate();
      assert.strictEqual(result.valid, false);
      assert.strictEqual(result.results[0].object, rows[1]);
    });
  }

  for (const conditional of [false, true]) {
    const host = conditional ? 'if.bind="selected" with.bind="selected"' : 'with.bind="selected"';
    it(`validates the current record on save and blur with ${host}`, async function () {
      const { component, getBy, trigger } = await start(
        `<form ${host}><input value.bind="code & validate:'blur'"></form>`
      );
      const { controller, rows } = component;
      const input = getBy('input');
      assert.strictEqual((await controller.validate()).valid, true);
      if (conditional) {
        component.selected = null;
        await tasksSettled();
        assert.strictEqual(controller.bindings.size, 0);
      }
      rows[1].code = '';
      component.selected = rows[1];
      await tasksSettled();
      assert.strictEqual(getBy('input'), input);
      assert.strictEqual(input.value, '');
      const saved = await controller.validate();
      assert.strictEqual(saved.valid, false);
      assert.strictEqual(saved.results[0].object, rows[1]);
      controller.reset();
      trigger('input', 'blur');
      await tasksSettled();
      assert.strictEqual(controller.results.length, 1);
      assert.strictEqual(controller.results[0].object, rows[1]);
      assert.strictEqual(controller.results[0].valid, false);
      component.selected = rows[0];
      await tasksSettled();
      assert.strictEqual((await controller.validate()).valid, true);
    });
  }

  it('uses the rules of the current with scope, including a record without rules', async function () {
    const { component } = await createFixture(
      '<form with.bind="selected"><input value.bind="code & validate:undefined:undefined:rules"></form>',
      class {
        public readonly controller = resolve(newInstanceForScope(IValidationController));
        public readonly first = resolve(IValidationRules).on({ code: '' }).ensure('code').required().withMessage('First').rules;
        public readonly second = resolve(IValidationRules).on({ code: '' }).ensure('code').required().withMessage('Second').rules;
        public selected: { code: string; rules?: PropertyRule[] } = { code: '', rules: this.first };
      },
      [ValidationHtmlConfiguration]
    ).started;
    const { controller } = component;
    assert.strictEqual((await controller.validate()).results[0].message, 'First');
    component.selected = { code: '', rules: component.second };
    await tasksSettled();
    assert.strictEqual((await controller.validate()).results[0].message, 'Second');
    component.selected = { code: '' };
    await tasksSettled();
    assert.strictEqual((await controller.validate()).valid, true);
  });

  it('restores validation for repeated rows after returning to a tab', async function () {
    const { component, getAllBy, type, ctx } = await start(
      '<section if.bind="open"><input repeat.for="row of rows" value.bind="row.code & validate"></section>'
    );
    const inputs = getAllBy('input');
    await component.show(false);
    await component.show(true);
    const { controller, rows } = component;
    const reopened = getAllBy('input');
    assert.strictEqual(reopened.length, rows.length);
    for (const [index, input] of reopened.entries()) {
      assert.strictEqual(input, inputs[index]);
      type(input, '');
      input.dispatchEvent(new ctx.Event('focusout', { bubbles: true }));
      await tasksSettled();
      assert.strictEqual(controller.results.length, index + 1);
      assert.strictEqual(controller.results[index].object, rows[index]);
      assert.strictEqual(controller.results[index].valid, false);
    }
  });

  it('validates when a fulfilled promise view is used again', async function () {
    const { component, getBy, trigger, type } = await start(
      '<div promise.bind="ready"><input then value.bind="selected.code & validate"></div>'
    );
    await tasksSettled();
    const input = getBy('input');
    let finish!: () => void;
    component.ready = new Promise<void>(resolve => { finish = resolve; });
    await tasksSettled();
    assert.strictEqual(component.controller.bindings.size, 0);
    finish();
    await component.ready;
    await tasksSettled();
    assert.strictEqual(getBy('input'), input);
    type(input, '');
    trigger('input', 'focusout');
    await tasksSettled();
    assert.strictEqual(component.controller.results.length, 1);
    assert.strictEqual(component.controller.results[0].valid, false);
  });

  const field = `<validation-container>
    <div validation-errors.from-view="errors">
      <input value.bind="selected.code & validate:'blur'">
      <span repeat.for="error of errors">\${error.result.message}</span>
    </div>
  </validation-container>`;

  for (const [kind, template] of [
    ['if', `<div if.bind="open">${field}</div>`],
    ['switch', `<section switch.bind="open"><div case.bind="true">${field}</div></section>`],
  ]) {
    it(`drops stale messages on repeated ${kind} visits without duplicating live errors`, async function () {
      const { component, getBy, trigger, type } = await start(template);
      const { controller } = component;
      const check = (expected: string) => {
        const container = getBy('validation-container');
        assert.strictEqual(container.textContent.trim(), expected);
        assert.strictEqual(container.shadowRoot.textContent.trim(), expected);
      };
      type('input', '');
      for (let visit = 0; visit < 3; ++visit) {
        if (kind === 'if') await controller.validate();
        else trigger('input', 'blur');
        await tasksSettled();
        check('Code required');
        await component.show(false);
        await component.show(true);
        check('');
      }
      trigger('input', 'blur');
      await tasksSettled();
      check('Code required');
      type('input', 'updated');
      trigger('input', 'blur');
      await tasksSettled();
      check('');
    });
  }

  it('cleans the same errors array supplied after the container binds', async function () {
    const { component, type, getBy } = await start(
      '<validation-container if.bind="open" errors.bind="messages"><input value.bind="selected.code & validate"></validation-container>'
    );
    const messages: ValidationResultTarget[] = [];
    component.messages = messages;
    await tasksSettled();
    type('input', '');
    await component.controller.validate();
    await tasksSettled();
    assert.strictEqual(messages.length, 1);
    await component.show(false);
    await component.show(true);
    assert.strictEqual(component.messages, messages);
    assert.strictEqual(messages.length, 0);
    assert.strictEqual(getBy('validation-container').shadowRoot.textContent.trim(), '');
  });

  it('keeps addError messages until removed, including removal while hidden', async function () {
    const { component, getBy } = await start(`<div if.bind="open">${field}</div>`);
    const { controller, selected } = component;
    const manual = controller.addError('Unavailable', selected, 'code');
    await component.show(false);
    await component.show(true);
    assert.strictEqual(getBy('span').textContent, 'Unavailable');
    assert.strictEqual(getBy('validation-container').shadowRoot.textContent.trim(), 'Unavailable');
    await component.show(false);
    controller.removeError(manual);
    await component.show(true);
    assert.strictEqual(getBy('validation-container').textContent.trim(), '');
    assert.strictEqual(getBy('validation-container').shadowRoot.textContent.trim(), '');
  });

  it('starts with clean feedback and an active listener after application restart', async function () {
    const { component, getBy, au, trigger, type } = await start(field);
    type('input', '');
    trigger('input', 'blur');
    await tasksSettled();
    assert.strictEqual(getBy('span').textContent, 'Code required');
    await au.stop();
    assert.strictEqual(component.controller.bindings.size, 0);
    await au.start();
    assert.strictEqual(getBy('validation-container').shadowRoot.textContent.trim(), '');
    trigger('input', 'blur');
    await tasksSettled();
    assert.strictEqual(getBy('span').textContent, 'Code required');
    assert.strictEqual(getBy('validation-container').shadowRoot.textContent.trim(), 'Code required');
  });
});
