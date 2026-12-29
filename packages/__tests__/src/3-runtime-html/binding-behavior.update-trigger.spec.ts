import { CustomElement } from '@aurelia/runtime-html';
import { assert, createFixture } from '@aurelia/testing';

describe('3-runtime-html/binding-behavior.update-trigger.spec.ts', function () {
  it('names the element and property without an event mapping', function () {
    assert.throws(
      () => createFixture(`<div client-width.two-way="width & updateTrigger:'resize'"></div>`, { width: 0 }),
      /AUR9992: .*DIV\.clientWidth/,
    );
  });

  it('identifies an unmapped bindable when the target is a view model', function () {
    const AmountField = CustomElement.define({ name: 'amount-field', bindables: ['amount'] }, class {});
    assert.throws(
      () => createFixture(`<amount-field amount.two-way="total & updateTrigger:'change'"></amount-field>`, { total: 0 }, [AmountField]),
      /AUR9992: .*target\.amount/,
    );
  });

  it('rejects a one-way binding before looking for an event mapping', function () {
    assert.throws(
      () => createFixture(`<div client-width.bind="width & updateTrigger:'resize'"></div>`, { width: 0 }),
      /AUR0803/,
    );
  });

  it('changes input listen event', function () {
    const { component, type, trigger } = createFixture('<input value.bind="message & updateTrigger : `value`">', { message: '' });

    type('input', 'hello');
    assert.strictEqual(component.message, '');

    trigger('input', 'value');
    assert.strictEqual(component.message, 'hello');
  });

  it('changes textarea listen event', function () {
    const { component, type, trigger } = createFixture('<textarea value.bind="message & updateTrigger : `value`">', { message: '' });

    type('textarea', 'hello');
    assert.strictEqual(component.message, '');

    trigger('textarea', 'value');
    assert.strictEqual(component.message, 'hello');
  });
});
