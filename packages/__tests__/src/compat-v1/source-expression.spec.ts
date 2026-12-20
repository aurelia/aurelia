import { compatRegistration } from '@aurelia/compat-v1';
import { CustomExpression } from '@aurelia/expression-parser';
import { PropertyBinding } from '@aurelia/runtime-html';
import { assert, createFixture } from '@aurelia/testing';

describe('compat-v1/source-expression.spec.ts', function () {
  it('warns once per access and preserves custom expressions through the v1 alias', async function () {
    const { au, stop } = createFixture('<input value.bind="name">', { name: 'Item' }, [compatRegistration]);
    const binding = au.root.controller.bindings![0] as PropertyBinding;
    const original = binding.ast;
    const custom = new CustomExpression('invoice');
    const warn = console.warn;
    const messages: string[] = [];
    try {
      console.warn = (message: string) => { messages.push(message); };
      Reflect.set(binding, 'sourceExpression', custom);
      assert.strictEqual(binding.ast, custom);
      assert.strictEqual(Reflect.get(binding, 'sourceExpression'), custom);
      assert.strictEqual(messages.length, 2);
      assert.includes(messages[0], 'expression: "name"');
      assert.includes(messages[1], 'expression: "invoice"');
    } finally {
      console.warn = warn;
      binding.ast = original;
      await stop();
    }
  });
});
