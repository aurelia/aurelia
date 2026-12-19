import { DI } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import {
  Bindable, bindable, capture, children, CustomAttribute, customAttribute,
  CustomElement, customElement, CustomElementDefinition, slotted, watch,
} from '@aurelia/runtime-html';
import { assert, createFixture, TestContext } from '@aurelia/testing';

describe('3-runtime-html/resource-inheritance.spec.ts', function () {
  for (const siblingFirst of [true, false]) {
    it(`keeps an unused sibling's input on the host (sibling declared ${siblingFirst ? 'first' : 'last'})`, async function () {
      const changes: string[] = [];
      class Quote {
        @bindable price: number;
        currency = 'EUR';
        priceChanged() { changes.push('price'); }
        currencyChanged() { changes.push('currency'); }
      }
      function defineOrder() {
        @customElement({ name: 'x-order', template: '${price} ${currency} ${batch}' })
        class Order extends Quote {
          @bindable batch: string;
        }
        return Order;
      }
      function defineExchange() {
        @customElement({ name: 'x-exchange', template: '' })
        class Exchange extends Quote {
          @bindable override currency = 'USD';
        }
        return Exchange;
      }

      const first = siblingFirst ? defineExchange() : undefined;
      const Order = defineOrder();
      const Exchange = first ?? defineExchange();
      const { component, getBy, assertText } = createFixture(
        '<x-order price.bind="row.price" currency.bind="row.currency" batch.bind="row.batch"></x-order>',
        { row: { price: 10, currency: 'USD', batch: 'A' } },
        [Order],
      );
      component.row = { price: 20, currency: 'GBP', batch: 'B' };
      await tasksSettled();

      assertText('20 EUR B');
      assert.strictEqual((getBy('x-order') as HTMLElement & { currency: string }).currency, 'GBP');
      assert.deepStrictEqual(changes, ['price']);

      // Both inherit price from Quote, but Order's batch mustn't leak into Exchange
      // or Exchange's currency into Order, regardless of which is defined first.
      assert.deepStrictEqual(Object.keys(CustomElement.getDefinition(Exchange).bindables), ['price', 'currency']);
      assert.deepStrictEqual(Bindable.getAll(Quote).map(b => b.name), ['price']);
      assert.deepStrictEqual(Bindable.getAll(Order).map(b => b.name), ['price', 'batch']);
    });
  }

  it('reads each declaration once, including a getter override across an undecorated base', function () {
    class Base {
      @bindable({ attribute: 'base-value' }) get value() { return 'base'; }
    }
    class Middle extends Base {}
    class Derived extends Middle {
      @bindable({ attribute: 'own-value' }) override get value() { return 'derived'; }
    }
    const before = Bindable.getAll(Derived);
    DI.createContainer().invoke(Middle);
    assert.deepStrictEqual(before.map(b => b.attribute), ['base-value', 'own-value']);
    assert.deepStrictEqual(Bindable.getAll(Derived), before);
    assert.deepStrictEqual(Bindable.getAll(Middle).map(b => b.attribute), ['base-value']);
    assert.strictEqual(CustomElement.getDefinition(CustomElement.define('x-derived', Derived)).bindables.value.attribute, 'own-value');
  });

  it('keeps explicit custom attribute overrides local and ahead of decorated and static defaults', async function () {
    const calls: string[] = [];
    class Base {
      @bindable({ callback: 'baseChanged' }) value: string;
      baseChanged() { calls.push('base'); }
    }
    class Variant extends Base {
      static bindables = { value: { callback: 'staticChanged' } };
      @bindable({ callback: 'fieldChanged' }) override value: string;
      staticChanged() { calls.push('static'); }
      fieldChanged() { calls.push('field'); }
      onInput() { calls.push('definition'); }
    }
    const VariantAttr = CustomAttribute.define({
      name: 'variant', bindables: { value: { callback: 'onInput' }, extra: true },
    }, Variant);
    @customAttribute('original')
    class Original extends Base {}

    const { component } = createFixture(
      '<div original.bind="a" variant.bind="b"></div>', { a: 1, b: 2 }, [Original, VariantAttr],
    );
    component.a = 3;
    component.b = 4;
    await tasksSettled();
    assert.deepStrictEqual(calls, ['base', 'definition']);
    assert.deepStrictEqual(Object.keys(CustomAttribute.getDefinition(Original).bindables), ['value']);
    assert.deepStrictEqual(Bindable.getAll(Base).map(b => b.callback), ['baseChanged']);
  });

  it('distinguishes definition-only inputs from inherited inputs when cloning a definition', function () {
    class Base {}
    const Named = CustomElement.define({ name: 'x-named', Type: Base, bindables: ['price'] });
    const Generated = CustomElement.define({ name: 'x-generated', bindables: ['price'] });
    for (const Parent of [Named, Generated]) {
      class Child extends Parent {}
      const def = CustomElement.getDefinition(CustomElement.define({ name: 'x-order', bindables: ['batch'] }, Child));
      assert.deepStrictEqual(Object.keys(def.bindables), ['price', 'batch']);
      CustomElementDefinition.create(def);
      assert.deepStrictEqual(Bindable.getAll(Parent).map(b => b.name), ['price']);
      assert.deepStrictEqual(Bindable.getAll(Child).map(b => b.name), ['price', 'batch']);
    }
  });

  it('does not mask other annotations when adding an input to an undecorated subclass', function () {
    @capture()
    class Base {
      @bindable label: string;
    }
    class Child extends Base {}
    const Type = CustomElement.define({ name: 'x-child', bindables: ['extra'] }, Child);
    assert.strictEqual(CustomElement.getDefinition(Type).capture, true);
  });

  it('collects base and own declarations when the type is supplied in the definition', async function () {
    class Base {
      @bindable inherited = 'base';
      @children('i') items: Element[];
    }
    class Child extends Base {
      @bindable own = 'child';
      @slotted('i') projected: Element[];
    }
    const Type = CustomElement.define({ name: 'x-inline', Type: Child, template: '<au-slot>' });
    const { getBy } = await createFixture(
      '<x-inline inherited="one" own="two"><i></i></x-inline>', {}, [Type],
    ).started;
    const vm = CustomElement.for(getBy('x-inline')).viewModel as Child;
    assert.deepStrictEqual([vm.inherited, vm.own], ['one', 'two']);
    assert.deepStrictEqual(vm.items, [getBy('i')]);
    assert.deepStrictEqual(vm.projected, [getBy('i')]);
  });

  it('does not turn static inputs into inheritable declarations on first render', function () {
    class Parent {
      static bindables = ['currency'];
      currency = 'EUR';
    }
    function inputs(name: string) {
      class Child extends Parent {
        static override bindables = ['local'];
      }
      return Object.keys(CustomElement.getDefinition(CustomElement.define(name, Child)).bindables);
    }
    const Type = CustomElement.define({ name: 'x-price', template: '${currency}' }, Parent);
    const before = inputs('x-before');
    const { assertText } = createFixture('<x-price currency="GBP"></x-price>', {}, [Type]);
    assertText('GBP');
    assert.deepStrictEqual(inputs('x-after'), before);
    assert.deepStrictEqual(Bindable.getAll(Parent), []);
  });

  it('does not register inherited inputs or observers again when defining a copy of a compiler result', async function () {
    class Base {
      @bindable price = 0;
      @children('i') items: Element[];
    }
    @customElement({ name: 'x-price', template: '<i>${price}</i>' })
    class Price extends Base {
      calls = 0;
      @watch('price') changed() { ++this.calls; }
    }
    const ctx = TestContext.create();
    const def = CustomElement.getDefinition(Price);
    const compiled = ctx.templateCompiler.compile(def, ctx.container);
    const Replay = CustomElement.define({ ...compiled, bindables: { ...compiled.bindables } });
    const { component, getBy, assertText } = createFixture('<x-price price.bind="value"></x-price>', { value: 1 }, [Replay]);
    const vm = CustomElement.for(getBy('x-price')).viewModel as Price;
    await tasksSettled();
    const before = vm.calls;
    component.value = 2;
    await tasksSettled();
    assertText('2');
    assert.strictEqual(vm.calls - before, 1);
    assert.deepStrictEqual(CustomElement.getDefinition(Replay).dependencies, def.dependencies);
    assert.deepStrictEqual(Bindable.getAll(Replay).map(b => b.name), ['price']);
  });

  it('registers new declarations even when the template needs no compilation', function () {
    class Model {
      @children('i') items: Element[];
    }
    const Parent = CustomElement.define({
      name: 'x-model', Type: Model, needsCompile: false, bindables: ['value'],
    });
    const Child = CustomElement.define('x-child', class extends Parent {});
    assert.deepStrictEqual(Object.keys(CustomElement.getDefinition(Child).bindables), ['value']);
    assert.strictEqual(CustomElement.getDefinition(Child).dependencies.length, 1);
  });

  for (const resolveFirst of [false, true]) {
    it(`inherits child and slot observers when defining an undecorated element ${resolveFirst ? 'after' : 'before'} DI`, async function () {
      class Base {
        @bindable label: string;
        @children('i') items: Element[];
        @slotted('i') projected: Element[];
      }
      class Middle extends Base {}
      class Child extends Middle {}
      if (resolveFirst) {
        DI.createContainer().invoke(Child);
      }
      const ChildElement = CustomElement.define({ name: 'x-child', template: '<au-slot>', bindables: ['extra'] }, Child);
      const { getBy } = await createFixture('<x-child label="ok"><i></i></x-child>', {}, [ChildElement]).started;
      const child = CustomElement.for(getBy('x-child')).viewModel as Child;
      const item = getBy('i');

      assert.strictEqual(child.label, 'ok');
      assert.deepStrictEqual(child.items, [item]);
      assert.deepStrictEqual(child.projected, [item]);
      assert.deepStrictEqual(Bindable.getAll(Base).map(b => b.name), ['label']);
      assert.deepStrictEqual(Bindable.getAll(Child).map(b => b.name), ['label', 'extra']);
      const def = CustomElement.getDefinition(Child);
      assert.deepStrictEqual(CustomElement.getAnnotation(Child, 'dependencies', null), def.dependencies);
      assert.deepStrictEqual(CustomElementDefinition.create(def).dependencies, def.dependencies);
    });
  }

  for (const kind of ['children', 'slotted']) {
    const observe = (options: { query: string; callback?: string }) => kind === 'children' ? children(options) : slotted(options);
    it(`@${kind} never installs a sibling's observer on the parent or another child`, async function () {
      let calls = 0;
      class Base {
        @observe({ query: 'i' }) inherited: Element[];
        extraChanged() { ++calls; }
      }
      class Unused extends Base {
        @observe({ query: 'i' }) extra: Element[];
      }
      @customElement({ name: 'x-list', template: '<au-slot>' })
      class List extends Base {}
      const Parent = CustomElement.define({ name: 'x-parent', template: '<au-slot>' }, Base);
      const { getBy } = await createFixture(
        '<x-parent><i></i></x-parent><x-list><i></i></x-list>', {}, [Parent, List],
      ).started;
      await Promise.resolve();
      assert.strictEqual(calls, 0);
      for (const tag of ['x-parent', 'x-list']) {
        const vm = CustomElement.for(getBy(tag)).viewModel as Base;
        assert.deepStrictEqual(vm.inherited, [getBy(`${tag} i`)]);
        assert.strictEqual('extra' in vm, false);
      }
      assert.strictEqual(CustomElement.getDefinition(CustomElement.define('x-unused', Unused)).dependencies.length, 2);
    });

    it(`@${kind} inherits distinct fields but installs only the overriding observer for the same field`, async function () {
      const calls: string[] = [];
      class Base {
        @observe({ query: 'b', callback: 'baseChanged' }) selected: Element[];
        @observe({ query: 'i' }) inherited: Element[];
        baseChanged() { calls.push('base'); }
        inheritedChanged() { calls.push('inherited'); }
      }
      class Middle extends Base {}
      @customElement({ name: 'x-list', template: '<au-slot>' })
      class List extends Middle {
        @observe({ query: 'i', callback: 'ownChanged' }) override selected: Element[];
        ownChanged() { calls.push('own'); }
      }

      const { component, getBy } = await createFixture(
        '<x-list><b if.bind="show"></b><i if.bind="show"></i></x-list>', { show: false }, [List],
      ).started;
      const vm = CustomElement.for(getBy('x-list')).viewModel as List;
      await Promise.resolve();
      calls.length = 0;
      component.show = true;
      await tasksSettled();
      await Promise.resolve();
      assert.deepStrictEqual(vm.selected, [getBy('i')]);
      assert.deepStrictEqual(vm.inherited, [getBy('i')]);
      assert.deepStrictEqual(calls.sort(), ['inherited', 'own']);
    });

    it(`@${kind} keeps the declaring property when siblings reuse options`, async function () {
      const options = { query: 'i' };
      class Base {
        @observe({ query: 'i' }) inherited: Element[];
      }
      @customElement({ name: 'x-first', template: '<au-slot>' })
      class First extends Base {
        @observe(options) first: Element[];
      }
      @customElement({ name: 'x-second', template: '<au-slot>' })
      class Second extends Base {
        @observe(options) second: Element[];
      }
      const { getBy } = await createFixture(
        '<x-first><i></i></x-first><x-second><i></i></x-second>', {}, [First, Second],
      ).started;
      const first = CustomElement.for(getBy('x-first')).viewModel as First;
      const second = CustomElement.for(getBy('x-second')).viewModel as Second;
      assert.deepStrictEqual(first.first, first.inherited);
      assert.deepStrictEqual(second.second, second.inherited);
      assert.strictEqual('second' in first, false);
      assert.strictEqual('first' in second, false);
    });
  }
});
