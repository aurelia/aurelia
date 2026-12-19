import { DI, IContainer, Registration } from '@aurelia/kernel';
import { IExpressionParser } from '@aurelia/expression-parser';
import {
  alias,
  IHydratableController,
  renderer,
} from '@aurelia/runtime-html';
import {
  BindingCommandInstance,
  bindingCommand,
  OneTimeBindingCommand,
  PropertyBindingInstruction,
  ICommandBuildInfo,
  IAttrMapper,
  BindingCommand,
  IBindingCommandResolver,
  TriggerBindingCommand,
  isInstruction,
  IInstruction,
} from '@aurelia/template-compiler';
import { assert, createFixture, TestContext } from '@aurelia/testing';

describe('3-runtime-html/binding-commands.spec.ts', function () {
  describe('missing commands', function () {
    function compile(attr: string, ctx: TestContext, container = ctx.container) {
      return ctx.templateCompiler.compile({
        type: 'custom-element', name: 'test', template: `<input ${attr}="message">`,
      }, container);
    }

    for (const attr of ['value.bnd', 'click.action', 'value.constructor', 'value.x', 'value.xy']) {
      it(`reports the missing command in ${attr}`, function () {
        assert.throws(() => compile(attr, TestContext.create()), (e: Error) =>
          e.message.startsWith('AUR0713:') && e.message.includes(attr.split('.')[1]) && !e.message.includes('{{'));
      });
    }

    it('includes migration help for removed commands in development', function () {
      assert.throws(() => compile('click.delegate', TestContext.create()), /AUR0713:(?:delegate$|.*"delegate".*\n.*\.trigger)/);
      assert.throws(() => compile('value.call', TestContext.create()), /AUR0713:(?:call$|.*"call".*\n.*lambda)/);
    });

    it('does not mask a command constructor or dependency failure', function () {
      const ctx = TestContext.create();
      const failure = new Error('command failed');
      @bindingCommand('broken')
      class Broken {
        constructor() { throw failure; }
      }
      @bindingCommand('requires')
      class Requires {
        static inject = ['missing-service'];
      }
      ctx.container.register(Broken, Requires);
      assert.throws(() => compile('value.broken', ctx), (e: unknown) => e === failure);
      assert.throws(() => compile('value.requires', ctx), /AUR0009.*missing-service/);
    });

    it('only considers commands in the leaf and root, not intermediate containers', function () {
      const ctx = TestContext.create();
      const parent = ctx.container.createChild();
      const leaf = parent.createChild();
      const key = BindingCommand.keyFrom('action');
      parent.register(Registration.instance(key, new TriggerBindingCommand()));
      assert.throws(() => compile('click.action', ctx, leaf), /AUR0713.*action/);
      leaf.register(Registration.instance(key, new TriggerBindingCommand()));
      assert.strictEqual(compile('click.action', ctx, leaf).instructions[0].length, 1);
    });

    it('preserves the error of a resolver that deregisters itself before throwing', function () {
      const ctx = TestContext.create();
      const key = BindingCommand.keyFrom('action');
      const failure = new Error('registration failed');
      ctx.container.register(Registration.callback(key, c => {
        c.deregister(key);
        throw failure;
      }));
      assert.throws(() => compile('click.action', ctx), (e: unknown) => e === failure);
    });

    it('allows a custom command resolver to supply a command without a registered resource', function () {
      const ctx = TestContext.create();
      ctx.container.register(Registration.instance(IBindingCommandResolver, {
        get(_c, name) {
          assert.strictEqual(name, 'action');
          return new TriggerBindingCommand();
        },
      }));
      assert.strictEqual(compile('click.action', ctx).instructions[0].length, 1);
    });
  });

  it('distinguishes a plugin instruction from a literal attribute value', function () {
    interface Label extends IInstruction {
      readonly type: 237;
      readonly text: string;
    }

    function label(value: Label | string) {
      return isInstruction(value) ? value.text : value.toUpperCase();
    }

    @bindingCommand('label')
    class LabelCommand implements BindingCommandInstance {
      public readonly ignoreAttr = true;
      public build(info: ICommandBuildInfo): Label {
        return { type: 237, text: info.attr.rawValue };
      }
    }

    @renderer
    class LabelRenderer {
      public readonly target = 237;
      public render(_controller: IHydratableController, target: HTMLElement, instruction: Label) {
        target.textContent = label(instruction);
      }
    }

    const fixture = createFixture('<span text.label="Ready"></span>', class {}, [LabelCommand, LabelRenderer]);
    fixture.assertText('Ready');
    assert.strictEqual(label('ready'), 'READY');
  });

  it('checks for a numeric instruction type', function () {
    assert.strictEqual(isInstruction({ type: 0 }), true);
    assert.strictEqual(isInstruction({ type: '0' }), false);
    assert.strictEqual(isInstruction(null), false);
    assert.strictEqual(isInstruction(undefined), false);
  });

  describe('registration & resolution', function () {
    let container: IContainer;

    beforeEach(function () {
      container = DI.createContainer();
    });

    @bindingCommand('foo')
    class FooBindingCommand { }

    it('resolves to the same instance when impl was retrieved before registration', function () {
      const i1 = container.get(FooBindingCommand);
      container.register(FooBindingCommand);
      const i2 = container.get(BindingCommand.keyFrom('foo'));
      const i3 = BindingCommand.get(container, 'foo');
      assert.strictEqual(i1, i2);
      assert.strictEqual(i1, i3);
      const [_, i4] = container.getAll(FooBindingCommand);
      assert.strictEqual(i4, undefined);
    });

    it('resolves to the same instance when impl was retrieved after registration', function () {
      container.register(FooBindingCommand);
      const i1 = container.get(FooBindingCommand);
      const i2 = container.get(BindingCommand.keyFrom('foo'));
      const i3 = BindingCommand.get(container, 'foo');
      assert.strictEqual(i1, i2);
      assert.strictEqual(i1, i3);
      const [_, i4] = container.getAll(FooBindingCommand);
      assert.strictEqual(i4, undefined);
    });

    it('does not retrieve the intermediate container value converter registration', function () {
      const child1 = container.createChild();
      const child2 = child1.createChild();
      let id = 0;

      @bindingCommand('foo1')
      class Foo1 {
        id = ++id;
      }

      child1.register(Foo1);
      container.register(Foo1);

      BindingCommand.get(child2, 'foo1');
      assert.strictEqual(id, 1, `should create value converter only once`);

      BindingCommand.get(child1, 'foo1');
      assert.strictEqual(id, 2, `should create another value converter in the middle layer container`);
    });
  });

  describe('aliases', function () {
    const app = class {
      public value = 'wOOt';
    };

    @bindingCommand({ name: 'woot1', aliases: ['woot13'] })
    @alias(...['woot11', 'woot12'])
    class WootCommand implements BindingCommandInstance {
      public readonly ignoreAttr = false;
      public name = 'woot1';

      public static inject = [OneTimeBindingCommand];
      public constructor(private readonly oneTimeCmd: OneTimeBindingCommand) { }

      public build(info: ICommandBuildInfo, parser: IExpressionParser, mapper: IAttrMapper): PropertyBindingInstruction {
        return this.oneTimeCmd.build(info, parser, mapper);
      }
    }

    @bindingCommand({ name: 'woot2', aliases: ['woot23'] })
    @alias('woot21', 'woot22')
    class WootCommand2 implements BindingCommandInstance {
      public readonly ignoreAttr = false;
      public name = 'woot2';

      public static inject = [OneTimeBindingCommand];
      public constructor(private readonly oneTimeCmd: OneTimeBindingCommand) { }

      public build(info: ICommandBuildInfo, parser: IExpressionParser, mapper: IAttrMapper): PropertyBindingInstruction {
        return this.oneTimeCmd.build(info, parser, mapper);
      }
    }

    const resources: any[] = [WootCommand, WootCommand2];

    it('Simple spread Alias doesn\'t break def alias works on binding command', function () {
      const options = createFixture('<template> <a href.woot1="value"></a> </template>', app, resources);
      assert.strictEqual(options.appHost.firstElementChild.getAttribute('href'), 'wOOt');
    });

    it('Simple spread Alias (1st position) works on binding command', function () {
      const options = createFixture('<template> <a href.woot11="value"></a> </template>', app, resources);
      assert.strictEqual(options.appHost.firstElementChild.getAttribute('href'), 'wOOt');
    });

    it('Simple spread Alias (2nd position) works on binding command', function () {
      const options = createFixture('<template> <a href.woot12="value"></a> </template>', app, resources);
      assert.strictEqual(options.appHost.firstElementChild.getAttribute('href'), 'wOOt');
    });

    it('Simple spread Alias doesn\'t break original binding command', function () {
      const options = createFixture('<template> <a href.woot13="value"></a> </template>', app, resources);
      assert.strictEqual(options.appHost.firstElementChild.getAttribute('href'), 'wOOt');
    });

    it('Simple Alias doesn\'t break def alias works on binding command', function () {
      const options = createFixture('<template> <a href.woot23="value"></a> </template>', app, resources);
      assert.strictEqual(options.appHost.firstElementChild.getAttribute('href'), 'wOOt');
    });

    it('Simple Alias (1st position) works on binding command', function () {
      const options = createFixture('<template> <a href.woot21="value"></a> </template>', app, resources);
      assert.strictEqual(options.appHost.firstElementChild.getAttribute('href'), 'wOOt');
    });

    it('Simple Alias (2nd position) works on binding command', function () {
      const options = createFixture('<template> <a href.woot22="value"></a> </template>', app, resources);
      assert.strictEqual(options.appHost.firstElementChild.getAttribute('href'), 'wOOt');
    });

    it('Simple Alias doesn\'t break original binding command', function () {
      const options = createFixture('<template> <a href.woot2="value"></a> </template>', app, resources);
      assert.strictEqual(options.appHost.firstElementChild.getAttribute('href'), 'wOOt');
    });

  });

});
