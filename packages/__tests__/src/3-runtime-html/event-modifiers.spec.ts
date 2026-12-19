import { DI, Registration } from '@aurelia/kernel';
import { CustomElement, IModifiedEventHandlerCreator, ShortHandBindingSyntax } from '@aurelia/runtime-html';
import {
  AttrSyntax, attributePattern, BindingCommand, bindingCommand, DotSeparatedAttributePattern, EventAttributePattern, IAttributeParser,
  IBindingCommandResolver, type ListenerBindingInstruction, TriggerBindingCommand,
} from '@aurelia/template-compiler';
import { assert, createFixture, TestContext } from '@aurelia/testing';

describe('3-runtime-html/event-modifiers.spec.ts', function () {
  it('exposes an otherwise unmatched compound listener to direct parser consumers', function () {
    const ctx = TestContext.create();
    const parser = ctx.container.get(IAttributeParser);
    const name = 'click.trigger:left.stop.prevent';
    const syntax = parser.parse(name, 'save()');
    assert.deepStrictEqual(syntax, new AttrSyntax(name, 'save()', 'click', 'trigger', ['click', 'trigger', 'left.stop.prevent']));
    assert.strictEqual(parser.parse(name, 'cancel()').rawValue, 'cancel()');
    assert.strictEqual(parser.parse('click.trigger:left..prevent', 'save()').command, null);
  });

  it('only considers the alternatives of registered patterns', function () {
    const name = 'click.trigger:left.stop.prevent';
    const bare = DI.createContainer().get(IAttributeParser);
    const dot = DI.createContainer().register(DotSeparatedAttributePattern).get(IAttributeParser);
    const events = DI.createContainer().register(EventAttributePattern).get(IAttributeParser);
    assert.strictEqual(bare.parse(name, 'save()').command, null);
    assert.strictEqual(dot.parse(name, 'save()').command, null);
    assert.strictEqual(events.parse(name, 'save()').command, 'trigger');
    assert.strictEqual(events.parse('@click:left.stop.prevent', 'save()').command, null);
  });

  it('resolves a possible command in the scope consuming a spread, without changing the parsed attribute', function () {
    const ctx = TestContext.create();
    const parent = ctx.container.createChild();
    const leaf = parent.createChild();
    const syntax = ctx.container.get(IAttributeParser).parse('click.trigger:left.stop', 'save()');
    const compile = (container = leaf) => ctx.templateCompiler.compileSpread(
      { type: 'custom-element', name: 'test' }, [syntax], container, ctx.createElement('button'),
    )[0] as ListenerBindingInstruction;
    const key = BindingCommand.keyFrom('stop');
    parent.register(Registration.instance(key, new TriggerBindingCommand()));
    assert.strictEqual(compile().modifier, 'left.stop');
    leaf.register(Registration.instance(key, new TriggerBindingCommand()));
    assert.strictEqual(compile().to, 'click.trigger:left');
    assert.strictEqual(compile(ctx.container).modifier, 'left.stop');
  });

  describe('captured attributes', function () {
    @bindingCommand({ name: 'listen', aliases: ['stop'] })
    class Stop extends TriggerBindingCommand {}

    it('keeps the filtered listener even when the receiver has a local command', function () {
      const calls: string[] = [];
      const Inner = CustomElement.define({
        name: 'inner-box',
        capture: target => target === 'click',
        dependencies: [Stop],
        template: '<button id="forwarded" ...$attrs></button><button id="direct" click.trigger:left.stop="direct($event)"></button>',
      }, class {
        direct(e: Event) { calls.push(`direct:${e.type}`); }
      });
      const { getBy, ctx } = createFixture(
        '<inner-box click.trigger:left.stop="forwarded($event)"></inner-box>',
        { forwarded(e: Event) { calls.push(`forwarded:${e.type}`); } },
        [Inner],
      );
      for (const id of ['#forwarded', '#direct']) {
        getBy(id).dispatchEvent(new ctx.MouseEvent('click'));
        getBy(id).dispatchEvent(new ctx.CustomEvent('click.trigger:left'));
      }
      assert.deepStrictEqual(calls, ['forwarded:click', 'direct:click.trigger:left']);
    });

    it('does not reinterpret a captured command as modifiers if the receiver lacks it', function () {
      const targets: string[] = [];
      const Inner = CustomElement.define({
        name: 'inner-box',
        capture: target => {
          targets.push(target);
          return target === 'click.trigger:left';
        },
        template: '<button ...$attrs></button>',
      });
      assert.throws(() => createFixture(
        '<inner-box click.trigger:left.stop="save()"></inner-box>',
        {},
        [Inner],
        true,
        TestContext.create(),
        {},
        { dependencies: [Stop] },
      ), /AUR0713.*stop/);
      assert.deepStrictEqual(targets, ['click.trigger:left']);
    });
  });

  describe('custom command resolution', function () {
    for (const [syntax, expected] of [
      ['click.trigger:left+stop', ['trigger']],
      ['click.trigger:left.stop.prevent', ['trigger']],
      ['click.trigger:left.stop', ['stop', 'trigger']],
      ['click.trigger:stop:prevent', ['trigger:stop:prevent', 'trigger']],
      ['@click:left.stop.prevent', ['prevent', 'trigger']],
    ] as const) {
      it(`uses the listener in ${syntax} when only trigger resolves`, function () {
        const calls: string[] = [];
        const command = new TriggerBindingCommand();
        const { getBy, ctx, component } = createFixture(
          `<button ${syntax}="count = count + 1"></button>`,
          { count: 0 },
          [ShortHandBindingSyntax, Registration.instance(IBindingCommandResolver, {
            get(_c, name) {
              calls.push(name);
              return name === 'trigger' ? command : null;
            },
          })],
        );
        const event = new ctx.MouseEvent('click', { bubbles: true, cancelable: true });
        getBy('button').dispatchEvent(event);
        assert.strictEqual(component.count, 1);
        assert.strictEqual(event.defaultPrevented, syntax.includes('prevent'));
        assert.deepStrictEqual(calls, expected);
      });
    }

    it('respects a resolver that declines both commands', function () {
      const calls: string[] = [];
      const { getBy, component } = createFixture(
        '<button click.trigger:left.stop="count = count + 1"></button>',
        { count: 0 },
        [Registration.instance(IBindingCommandResolver, {
          get(_c, name) {
            calls.push(name);
            return null;
          },
        })],
      );
      getBy('button').click();
      assert.strictEqual(component.count, 0);
      assert.deepStrictEqual(calls, ['stop', 'trigger']);
    });

    it('does not retry a command that throws', function () {
      const failure = new Error('broken command');
      const ctx = TestContext.create();
      ctx.container.register(Registration.instance(IBindingCommandResolver, {
        get(_c, name) {
          assert.strictEqual(name, 'stop');
          throw failure;
        },
      }));
      assert.throws(() => ctx.templateCompiler.compile({
        type: 'custom-element', name: 'test', template: '<button click.trigger:left.stop="save()"></button>',
      }, ctx.container), (e: unknown) => e === failure);
    });

    it('resolves a raw spread once per choice without committing the parser result', function () {
      const ctx = TestContext.create();
      const syntax = ctx.container.get(IAttributeParser).parse('click.trigger:left.stop', 'save()');
      const calls: string[] = [];
      let handlesStop = true;
      ctx.container.register(Registration.instance(IBindingCommandResolver, {
        get(_c, name) {
          calls.push(name);
          return name === 'stop' && !handlesStop ? null : new TriggerBindingCommand();
        },
      }));
      const spread = () => ctx.templateCompiler.compileSpread(
        { type: 'custom-element', name: 'test' }, [syntax], ctx.container, ctx.createElement('button'),
      )[0] as ListenerBindingInstruction;
      assert.strictEqual(spread().to, 'click.trigger:left');
      handlesStop = false;
      assert.strictEqual(spread().modifier, 'left.stop');
      assert.deepStrictEqual(calls, ['stop', 'stop', 'trigger']);
    });

    it('validates the selected surrogate target without resolving either command twice', function () {
      const ctx = TestContext.create();
      const calls: string[] = [];
      ctx.container.register(Registration.instance(IBindingCommandResolver, {
        get(_c, name) {
          calls.push(name);
          return name === 'stop' ? null : new TriggerBindingCommand();
        },
      }));
      const compile = (attrs: string) => ctx.templateCompiler.compile({
        type: 'custom-element', name: 'test', template: `<template ${attrs}></template>`,
      }, ctx.container);
      assert.strictEqual(compile('click.trigger:left.stop="save()"').surrogates.length, 1);
      assert.deepStrictEqual(calls, ['stop', 'trigger']);
      calls.length = 0;
      assert.throws(() => compile('id.trigger:left.stop="save()"'), /AUR0702/);
      assert.deepStrictEqual(calls, ['stop']);
      calls.length = 0;
      assert.strictEqual(compile('id.trigger:left.listen="save()"').surrogates.length, 1);
      assert.deepStrictEqual(calls, ['listen']);
      calls.length = 0;
      assert.throws(() => compile('title.bind="label" id'), /AUR0702/);
      assert.deepStrictEqual(calls, []);
    });

    it('commits a fallback at capture rather than retrying the original command on the receiver', function () {
      const calls: string[] = [];
      const Inner = CustomElement.define({
        name: 'inner-box',
        capture: target => target === 'click',
        template: '<button ...$attrs></button>',
        dependencies: [Registration.instance(IBindingCommandResolver, {
          get(_c, name) {
            calls.push(`inner:${name}`);
            return new TriggerBindingCommand();
          },
        })],
      });
      const { getBy, component } = createFixture(
        '<inner-box click.trigger:left.stop="count = count + 1"></inner-box>',
        { count: 0 },
        [Inner, Registration.instance(IBindingCommandResolver, {
          get(_c, name) {
            calls.push(`outer:${name}`);
            return name === 'trigger' ? new TriggerBindingCommand() : null;
          },
        })],
      );
      getBy('button').click();
      assert.strictEqual(component.count, 1);
      assert.deepStrictEqual(calls, ['outer:stop', 'outer:trigger', 'inner:trigger']);
    });
  });

  it('leaves command-shaped attributes to a custom command resolver', function () {
    const ctx = TestContext.create();
    const calls: string[] = [];
    ctx.container.register(Registration.instance(IBindingCommandResolver, {
      get(_c, name) {
        calls.push(name);
        return new TriggerBindingCommand();
      },
    }));
    const result = ctx.templateCompiler.compile({
      type: 'custom-element', name: 'test', template: '<div click.trigger:left.stop="save()"></div>',
    }, ctx.container);
    assert.strictEqual((result.instructions[0][0] as ListenerBindingInstruction).to, 'click.trigger:left');
    assert.deepStrictEqual(calls, ['stop']);
  });

  it('does not instantiate custom listener patterns that lost to a dotted command', function () {
    @attributePattern({ pattern: 'PART.trigger:PART', symbols: '.:' }, { pattern: '@PART:PART', symbols: '@:' })
    class CustomPatterns {
      constructor() { throw new Error('not the selected pattern'); }
      public 'PART.trigger:PART'(): never { throw new Error('unexpected longhand'); }
      public '@PART:PART'(): never { throw new Error('unexpected shorthand'); }
    }
    const parser = DI.createContainer().register(DotSeparatedAttributePattern, CustomPatterns).get(IAttributeParser);
    for (const attr of ['click.trigger:stop.bind', '@click:left.stop.bind']) {
      assert.strictEqual(parser.parse(attr, 'value').command, 'bind');
    }
  });

  it('keeps an existing dotted listener and its literal event name', function () {
    const { component, ctx, getBy } = createFixture(
      '<button click.trigger:stop.trigger="count = count + 1"></button>', { count: 0 },
    );
    getBy('button').dispatchEvent(new ctx.MouseEvent('click'));
    assert.strictEqual(component.count, 0);
    getBy('button').dispatchEvent(new ctx.CustomEvent('click.trigger:stop'));
    assert.strictEqual(component.count, 1);
  });

  for (const syntax of [
    'click.trigger:left+stop+prevent',
    'click.trigger:left.stop.prevent',
    'click.trigger:left:stop:prevent',
    'click.capture:left.stop+prevent',
    'click.capture:left+stop:prevent',
    '@click:left+stop+prevent',
    '@click:left.stop.prevent',
    '@click:left.stop+prevent',
  ]) {
    it(`filters, stops and cancels just the matching event with ${syntax}`, function () {
      const calls: string[] = [];
      const { getBy, ctx, appHost } = createFixture(
        `<div ${syntax}="handle($event)"><button></button></div>`,
        { handle(e: MouseEvent) { calls.push(e.defaultPrevented ? 'prevented' : 'allowed'); } },
        syntax.startsWith('@') ? [ShortHandBindingSyntax] : [],
      );
      const button = getBy('button');
      button.addEventListener('click', () => calls.push('target'));
      appHost.addEventListener('click', () => calls.push('parent'));

      const click = (buttonNumber: number) => button.dispatchEvent(
        new ctx.MouseEvent('click', { bubbles: true, cancelable: true, button: buttonNumber }),
      );
      assert.strictEqual(click(2), true);
      assert.deepStrictEqual(calls, ['target', 'parent']);
      calls.length = 0;
      assert.strictEqual(click(0), false);
      assert.deepStrictEqual(calls, syntax.includes('.capture') ? ['prevented'] : ['target', 'prevented']);
    });
  }

  for (const type of ['click', 'save']) {
    it(`applies both actions in ${type}.trigger:stop:prevent`, function () {
      const calls: string[] = [];
      const { ctx, getBy, appHost } = createFixture(
        `<div ${type}.trigger:stop:prevent="save()"></div>`,
        { save() { calls.push('save'); } },
      );
      appHost.addEventListener(type, () => calls.push('parent'));
      const event = new ctx.CustomEvent(type, { bubbles: true, cancelable: true });
      assert.strictEqual(getBy('div').dispatchEvent(event), false);
      assert.deepStrictEqual(calls, ['save']);
    });
  }

  it('checks the keyboard filter before applying a mixed modifier list', function () {
    const { ctx, getBy, component } = createFixture(
      '<input keydown.trigger:ctrl+enter.prevent="count = count + 1">', { count: 0 },
    );
    const keydown = (key: string) => getBy('input').dispatchEvent(
      new ctx.KeyboardEvent('keydown', { key, ctrlKey: true, cancelable: true }),
    );
    assert.strictEqual(keydown('Escape'), true);
    assert.strictEqual(keydown('Enter'), false);
    assert.strictEqual(component.count, 1);
  });

  it('passes the raw tail to custom event handlers', function () {
    const modifiers: string[] = [];
    const { ctx, getBy, component } = createFixture(
      '<div save.trigger:one.two:three+four="count = count + 1"></div>',
      { count: 0 },
      [Registration.instance(IModifiedEventHandlerCreator, {
        type: 'save',
        getHandler(modifier: string) {
          modifiers.push(modifier);
          return () => false;
        },
      })],
    );
    getBy('div').dispatchEvent(new ctx.CustomEvent('save'));
    assert.deepStrictEqual(modifiers, ['one.two:three+four']);
    assert.strictEqual(component.count, 0);
  });

  it('does not apply one listener’s modifiers to another listener', function () {
    const calls: string[] = [];
    const { trigger } = createFixture(
      '<button click.trigger="always()" @click:left.stop.prevent="left()"></button>',
      { always() { calls.push('always'); }, left() { calls.push('left'); } },
      [ShortHandBindingSyntax],
    );
    trigger.click('button', { button: 2 });
    assert.deepStrictEqual(calls, ['always']);
  });

  for (const syntax of ['@order:line:changed', 'order:line:changed.trigger']) {
    it(`keeps the custom event name literal in ${syntax}`, function () {
      const { ctx, getBy, component } = createFixture(
        `<div ${syntax}="count = count + 1"></div>`, { count: 0 }, [ShortHandBindingSyntax],
      );
      const div = getBy('div');
      div.dispatchEvent(new ctx.CustomEvent('order'));
      assert.strictEqual(component.count, 0);
      div.dispatchEvent(new ctx.CustomEvent('order:line:changed'));
      assert.strictEqual(component.count, 1);
    });
  }

  it('requires shorthand registration for compound @ listeners', function () {
    const { component, trigger } = createFixture('<button @click:left+stop+prevent="count = 1"></button>', { count: 0 });
    trigger.click('button');
    assert.strictEqual(component.count, 0);
    assert.throws(() => createFixture('<button @click:left.stop.prevent="save()"></button>'), /AUR0713.*prevent/);
    assert.throws(() => createFixture('<button @click.prevent="save()"></button>', {}, [ShortHandBindingSyntax]), /AUR0713.*prevent/);
  });

  it('keeps a registered command and its alias ahead of a possible modifier tail', function () {
    @bindingCommand({ name: 'stop', aliases: ['prevent'] })
    class CustomCommand extends TriggerBindingCommand {}
    const calls: string[] = [];
    const { ctx, getBy } = createFixture(
      '<div click.trigger:left.stop="onEvent($event)" @click:left.stop.prevent="onEvent($event)"></div>',
      { onEvent(e: Event) { calls.push(e.type); } },
      [CustomCommand, ShortHandBindingSyntax],
    );
    const div = getBy('div');
    div.dispatchEvent(new ctx.MouseEvent('click'));
    div.dispatchEvent(new ctx.CustomEvent('click.trigger:left'));
    div.dispatchEvent(new ctx.CustomEvent('@click:left.stop'));
    assert.deepStrictEqual(calls, ['click.trigger:left', '@click:left.stop']);
  });

  it('keeps a custom attribute pattern ahead of an event fallback', function () {
    @attributePattern({ pattern: 'click.trigger:left.stop.prevent', symbols: '' })
    class CustomPattern {
      public 'click.trigger:left.stop.prevent'(name: string, value: string) {
        return new AttrSyntax(name, value, 'title', null);
      }
    }
    const { getBy } = createFixture(
      '<button click.trigger:left.stop.prevent="${message}"></button>', { message: 'Save' }, [CustomPattern],
    );
    assert.strictEqual(getBy('button').title, 'Save');
  });

  it('warns only about unsupported mouse modifiers in development, without logging keystrokes', function () {
    const { trigger, component } = createFixture(
      `<button keydown.trigger:ctrl+enter="keys = keys + 1" keyup.trigger:entr="keys = keys + 1"
               click.trigger:ctrl+meta="clicks = clicks + 1" mousedown.trigger:unknown=""></button>`,
      { keys: 0, clicks: 0 },
    );
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = message => warnings.push(message);
    try {
      trigger.keydown('button', { ctrlKey: true, key: 'Escape' });
      trigger.keydown('button', { ctrlKey: true, key: 'Enter' });
      trigger.keyup('button', { key: 'a' });
      trigger.click('button', { ctrlKey: true });
      trigger.click('button', { ctrlKey: true, metaKey: true });
      trigger.mousedown('button');
    } finally {
      console.warn = warn;
    }
    assert.deepStrictEqual([component.keys, component.clicks], [1, 1]);
    assert.deepStrictEqual(warnings, ["[DEV:aurelia]Modifier 'unknown' is not supported for mouse events."]);
  });
});
