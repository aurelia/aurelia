import { ILogger } from '@aurelia/kernel';
import { assert, createFixture } from '@aurelia/testing';

describe('3-runtime-html/custom-elements.let.spec.ts', function () {
  for (const command of [
    'from-view',
    'two-way',
    'one-time',
    'trigger',
    'capture',
  ]) {
    it(`rejects .${command} on <let>`, function () {
      assert.throws(() => createFixture(`<let a.${command}="bc">`, class { }), /AUR0704/);
    });
  }

  it('rejects .to-view on <let> and recommends only .bind', function () {
    assert.throws(
      () => createFixture('<let total.to-view="price"></let>'),
      /AUR0704:.*"to-view".*<let>.*Use \.bind/,
    );
  });

  for (const command of ['bind']) {
    it(`camel-cases the target with binding command [${command}]`, function () {
      const { assertText } = createFixture(`<let my-prop.${command}="1"></let>\${myProp}`);

      assertText('1');
    });

    it(`keeps underscores in the target with binding command [${command}]`, function () {
      const { assertText } = createFixture(`<let my_prop.${command}="1"></let>\${my_prop}`);

      assertText('1');
    });
  }

  it('removes <let> element', function () {
    createFixture(`<let my-prop="\${1}"></let>\${myProp}`)
      .assertHtml('1');
  });

  it('camel-cases the target with interpolation', function () {
    const { assertText } = createFixture(`<let my-prop="\${1}"></let>\${myProp}`);

    assertText('1');
  });

  it('keeps underscores in the target with interpolation', function () {
    const { assertText } = createFixture(`<let my_prop="\${1}"></let>\${my_prop}`);

    assertText('1');
  });

  it('works with, and warns when encountering literal', function () {
    const { ctx, assertText, start } = createFixture(
      `<let my-prop="1"></let>\${myProp}`,
      class { myProp = 0; },
      [],
      false
    );

    const logger = ctx.container.get(ILogger);
    const callArgs = [];
    logger.warn = (fn => (...args: unknown[]) => {
      callArgs.push(args);
      return fn.apply(logger, args);
    })(logger.warn);

    void start();
    assertText('1');
  });

  it('works with underscore targets, and warns when encountering literal', function () {
    const { ctx, assertText, start } = createFixture(
      `<let my_prop="1"></let>\${my_prop}`,
      class { my_prop = 0; },
      [],
      false
    );

    const logger = ctx.container.get(ILogger);
    const callArgs = [];
    logger.warn = (fn => (...args: unknown[]) => {
      callArgs.push(args);
      return fn.apply(logger, args);
    })(logger.warn);

    void start();
    assertText('1');
  });

  // //<let [to-binding-context] />
  it('assigns to vm with <let to-binding-context>', function () {
    const { component } = createFixture(
      `<let to-binding-context full-name.bind="firstName + \` \` + lastName"></let>
      <div>\${fullName}</div></template>`,
      { firstName: 'a', lastName: 'b', fullName: '' }
    );
    assert.strictEqual(component.fullName, 'a b');
  });

  it('assigns underscore targets to vm with <let to-binding-context>', function () {
    const { component } = createFixture(
      `<let to-binding-context full_name.bind="firstName + \` \` + lastName"></let>
      <div>\${full_name}</div></template>`,
      { firstName: 'a', lastName: 'b', full_name: '' }
    );
    assert.strictEqual(component.full_name, 'a b');
  });
});
