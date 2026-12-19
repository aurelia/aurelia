import { type Constructable, DI, Registration } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import {
  Bindable, bindable, capture, children, CustomAttribute, CustomAttributeDefinition, CustomElement,
  customElement, CustomElementDefinition, lifecycleHooks, slotted, watch,
} from '@aurelia/runtime-html';
import { assert, createFixture, TestContext } from '@aurelia/testing';

describe('3-runtime-html/resource-composition.spec.ts', function () {
  for (const form of ['array', 'record']) {
    const inputs = () => form === 'array' ? ['price'] : { price: true as const };

    it(`inherits ${form} annotations on an element alongside decorated and explicit inputs`, function () {
      class Base { price = 'local'; }
      class Gap extends Base {}
      class Order extends Gap { @bindable code: string; }
      DI.createContainer().invoke(Gap);
      CustomElement.annotate(Base, 'bindables', inputs(), null);
      CustomElement.define({ name: 'x-base', bindables: ['amount'] }, Base);
      const Type = CustomElement.define({ name: 'x-order', template: '${price} ${code} ${amount}' }, Order);

      const { assertText } = createFixture(
        '<x-order price.bind="price" code="A" amount="2"></x-order>', { price: 'quoted' }, [Type],
      );
      assertText('quoted A 2');
      assert.deepStrictEqual(Bindable.getAll(Order).map(b => b.name), ['price', 'amount', 'code']);
      assert.deepStrictEqual(Object.keys(CustomElement.getDefinition(Type).bindables), ['price', 'amount', 'code']);
    });

    it(`inherits the attribute name, setter and binding mode from annotated inputs (${form})`, async function () {
      const options = { attribute: 'unit-cost', set: Number, mode: 'twoWay' as const };
      class Base { price = 0; }
      CustomAttribute.annotate(Base, 'bindables', form === 'array' ? [{ name: 'price', ...options }] : { price: options });
      class Order extends Base { @bindable code: string; }
      const Type = CustomAttribute.define({ name: 'quote', defaultProperty: 'price' }, Order);
      const { component, getBy } = createFixture(
        '<div quote="unit-cost.bind: price; code: A"></div>', { price: '14' as string | number }, [Type],
      );
      const vm = CustomAttribute.for(getBy('div'), 'quote').viewModel as Order;
      assert.deepStrictEqual([vm.price, vm.code], [14, 'A']);
      vm.price = 6;
      await tasksSettled();
      assert.strictEqual(component.price, 6);
      assert.deepStrictEqual(Object.keys(CustomAttribute.getDefinition(Type).bindables), ['price', 'code']);
    });
  }

  for (const frozen of [false, true]) {
    it(`does not write element or attribute inputs into a shared annotation (frozen: ${frozen})`, function () {
      const inputs = { price: true as const };
      if (frozen) Object.freeze(inputs);
      class Product {}
      class Quote {}
      class Other {}
      CustomElement.annotate(Product, 'bindables', inputs, null);
      CustomAttribute.annotate(Quote, 'bindables', inputs);
      CustomElement.annotate(Other, 'bindables', inputs, null);
      CustomElement.define({ name: 'x-product', bindables: ['amount'] }, Product);
      CustomAttribute.define({ name: 'quote', bindables: ['currency'] }, Quote);
      assert.deepStrictEqual(Bindable.getAll(Product).map(b => b.name), ['price', 'amount']);
      assert.deepStrictEqual(Bindable.getAll(Quote).map(b => b.name), ['price', 'currency']);
      assert.deepStrictEqual(Bindable.getAll(Other).map(b => b.name), ['price']);
      assert.deepStrictEqual(Object.keys(inputs), ['price']);
    });
  }

  for (const warm of [false, true]) {
    it(`does not enable inherited capture when a child opts out (DI first: ${warm})`, function () {
      @capture()
      class Base {}
      class Button extends Base {}
      if (warm) DI.createContainer().invoke(Button);
      const Type = CustomElement.define({
        name: 'x-button', bindables: ['label'], capture: false, template: '<button ...$attrs></button>',
      }, Button);
      const { getBy } = createFixture('<x-button aria-label="Save"></x-button>', {}, [Type]);
      assert.strictEqual(getBy('x-button').getAttribute('aria-label'), 'Save');
      assert.strictEqual(getBy('button').hasAttribute('aria-label'), false);
    });

    it(`uses the child's explicit default unless it has its own annotation (DI first: ${warm})`, function () {
      class Base { amount = '0'; currency = 'EUR'; }
      CustomAttribute.annotate(Base, 'defaultProperty', 'amount');
      class Child extends Base {}
      class Own extends Base {}
      CustomAttribute.annotate(Own, 'defaultProperty', 'amount');
      if (warm) DI.createContainer().invoke(Child);
      const def = { bindables: ['amount', 'currency'], defaultProperty: 'currency' };
      const { getBy } = createFixture(
        '<div money.bind="unit" total.bind="unit"></div>',
        { unit: 'GBP' },
        [CustomAttribute.define({ name: 'money', ...def }, Child), CustomAttribute.define({ name: 'total', ...def }, Own)],
      );
      const money = CustomAttribute.for(getBy('div'), 'money').viewModel as Child;
      const total = CustomAttribute.for(getBy('div'), 'total').viewModel as Own;
      assert.deepStrictEqual([money.amount, money.currency], ['0', 'GBP']);
      assert.deepStrictEqual([total.amount, total.currency], ['GBP', 'EUR']);
    });
  }

  it('reserves explicit input positions before static defaults for a spread', async function () {
    class Price {
      static bindables = ['currency'];
      currency = 'EUR';
      amount = 'local';
      get price() { return this.amount; }
      set price(value: string) { this.amount = value; this.currency = 'EUR'; }
    }
    const Type = CustomElement.define({ name: 'x-price', template: '${price} / ${currency}', bindables: ['price'] }, Price);
    const { component, assertText } = createFixture(
      '<x-price ...$bindables="row"></x-price>', { row: { price: '10', currency: 'USD' } }, [Type],
    );
    component.row = { price: '20', currency: 'GBP' };
    await tasksSettled();
    assertText('20 / GBP');
  });

  it('keeps inherited static defaults ahead of field annotations but below explicit overrides', function () {
    class Base {
      static bindables = { price: { attribute: 'base-price' }, currency: true as const };
    }
    class Product extends Base { @bindable({ attribute: 'field-price' }) price: string; }
    const initial = CustomElementDefinition.create('x-product', Product);
    assert.strictEqual(initial.bindables.price.attribute, 'base-price');
    const attr = CustomAttributeDefinition.create({
      name: 'quote', bindables: { amount: true, price: { attribute: 'unit-price' } },
    }, Product);
    assert.deepStrictEqual(Object.keys(attr.bindables), ['price', 'amount', 'currency']);
    assert.strictEqual(attr.bindables.price.attribute, 'unit-price');
  });

  it('does not materialize a lazy base while collecting inherited declarations', function () {
    class Base {
      static $au = { type: 'custom-element', name: 'x-base', bindables: ['price'] } as const;
    }
    class Early extends Base {}
    assert.deepStrictEqual(Object.keys(CustomElementDefinition.create('x-early', Early).bindables), []);
    CustomElement.getDefinition(Base);
    class Late extends Base {}
    const late = CustomElementDefinition.create({ name: 'x-late', Type: Late, bindables: ['amount'] });
    assert.deepStrictEqual(Object.keys(late.bindables), ['price', 'amount']);
    assert.deepStrictEqual(Bindable.getAll(Late).map(b => b.name), ['price', 'amount']);
    assert.deepStrictEqual(Object.keys(CustomElementDefinition.create('x-next', class extends Late {}).bindables), ['price', 'amount']);
    assert.deepStrictEqual(Bindable.getAll(Base).map(b => b.name), ['price']);
  });

  for (const override of [false, true]) {
    it(`preserves dependency order and installs a reflected observer once (override: ${override})`, async function () {
      const audit: string[] = [];
      const calls: string[] = [];
      @lifecycleHooks()
      class Inspector {
        hydrating(vm: object) {
          audit.push(typeof Object.getOwnPropertyDescriptor(vm, 'items')?.get);
        }
      }
      const setting = Registration.instance('layout', 'compact');
      function withSettings<T extends Constructable>(_target: T, context: ClassDecoratorContext<T>) {
        context.addInitializer(function () {
          const dependencies = CustomElement.getAnnotation(this, 'dependencies', context) ?? [];
          CustomElement.annotate(this, 'dependencies', [Inspector, setting, ...dependencies, setting], context);
        });
      }
      @withSettings
      class Base {
        @children({ query: 'i', callback: 'original' }) items: Element[];
        original() { calls.push('base'); }
      }
      class Derived extends Base {
        @slotted({ query: 'b', callback: 'replacement' }) override items: Element[];
        replacement() { calls.push('derived'); }
      }
      const Type = CustomElement.define({ name: 'x-panel', template: '<au-slot>' }, override ? Derived : Base);
      const { component, getBy } = await createFixture(
        '<x-panel><i if.bind="open">Standard</i><b if.bind="open">Express</b></x-panel>', { open: false }, [Type],
      ).started;
      await tasksSettled();
      calls.length = 0;
      component.open = true;
      await tasksSettled();
      await Promise.resolve();
      const controller = CustomElement.for(getBy('x-panel'));
      const vm = controller.viewModel as Base;
      assert.strictEqual(vm.items[0].textContent, override ? 'Express' : 'Standard');
      assert.deepStrictEqual(calls, [override ? 'derived' : 'base']);
      assert.deepStrictEqual(audit, ['undefined']);
      assert.deepStrictEqual(controller.container.getAll('layout'), ['compact', 'compact']);
      const deps = CustomElement.getAnnotation(Type, 'dependencies', null);
      assert.strictEqual(deps.length, 4);
      assert.deepStrictEqual([deps[0], deps[1], deps[3]], [Inspector, setting, setting]);
    });
  }

  it('uses the derived observer once when composing both dependency lists', async function () {
    class Base { @slotted('i') items: Element[]; }
    class Derived extends Base {
      @children('b') override items: Element[];
      changes = 0;
      itemsChanged() { ++this.changes; }
    }
    const inherited = CustomElement.getAnnotation(Base, 'dependencies', null);
    const own = CustomElement.getAnnotation(Derived, 'dependencies', null);
    const setting = Registration.instance('layout', 'compact');
    CustomElement.annotate(Derived, 'dependencies', [...inherited, setting, ...own, setting], null);
    const Type = CustomElement.define({ name: 'x-list', template: '<au-slot>' }, Derived);
    const { getBy, ctx } = await createFixture('<x-list><i></i></x-list>', {}, [Type]).started;
    const host = getBy('x-list');
    const vm = CustomElement.for(host).viewModel as Derived;
    vm.changes = 0;
    const item = ctx.createElement('b');
    host.appendChild(item);
    await Promise.resolve();
    assert.deepStrictEqual(vm.items, [item]);
    assert.strictEqual(vm.changes, 1);
    assert.deepStrictEqual(CustomElement.getDefinition(Type).dependencies, [...own, setting, setting]);
  });

  it('consumes detached compiler output without registering a second observer or input', async function () {
    class Base { @bindable price = 'local'; }
    class Card extends Base {
      @children('i') items: Element[];
      calls = 0;
      itemsChanged() { ++this.calls; }
    }
    const ctx = TestContext.create();
    const definition = CustomElementDefinition.create({ name: 'x-card', template: '<span>${price}</span>' }, Card);
    const compiled = ctx.templateCompiler.compile(definition, ctx.container);
    const replay = CustomElementDefinition.getOrCreate(compiled);
    const { getBy, assertText } = await createFixture('<x-card price="quoted"></x-card>', {}, [replay]).started;
    assertText('quoted');
    const host = getBy('x-card');
    const vm = CustomElement.for(host).viewModel as Card;
    vm.calls = 0;
    host.appendChild(ctx.createElement('i'));
    await Promise.resolve();
    assert.strictEqual(vm.items.length, 1);
    assert.strictEqual(vm.calls, 1);
    assert.deepStrictEqual(Bindable.getAll(Card).map(b => b.name), ['price']);
  });

  for (const positional of [false, true]) {
    it(`keeps added inputs on a copy, not on the original class (positional Type: ${positional})`, function () {
      class Base { @bindable price: string; }
      class Card extends Base { @children('i') items: Element[]; }
      const def = CustomElementDefinition.create({ name: 'x-card' }, Card);
      const copy = { ...def, dependencies: [], bindables: { ...def.bindables, amount: true as const } };
      const replay = positional ? CustomElementDefinition.create(copy, Card) : CustomElementDefinition.create(copy);
      assert.deepStrictEqual(Object.keys(replay.bindables), ['price', 'amount']);
      assert.deepStrictEqual(replay.dependencies, []);
      assert.deepStrictEqual(Bindable.getAll(Card).map(b => b.name), ['price']);
      const next = CustomElementDefinition.create('x-next', class extends Card {});
      assert.deepStrictEqual(Object.keys(next.bindables), ['price']);
      assert.strictEqual(next.dependencies.length, 1);
    });
  }

  it('keeps the options and new name of a positional copy without declaring its inputs again', function () {
    class Model { @bindable price: string; }
    const def = CustomElementDefinition.create({ name: 'x-card', processContent: () => false }, Model);
    const processContent = () => true;
    const copy = CustomElementDefinition.create({ ...def, name: 'x-copy', processContent, bindables: ['amount'] }, Model);
    assert.strictEqual(copy.key, CustomElement.keyFrom('x-copy'));
    assert.strictEqual(copy.processContent, processContent);
    assert.deepStrictEqual(Object.keys(copy.bindables), ['amount']);
    assert.deepStrictEqual(Bindable.getAll(Model).map(b => b.name), ['price']);
  });

  it('does not duplicate watches or content hooks on a decorated fixture root', async function () {
    @customElement({ name: 'x-root', template: '' })
    class Root {
      @bindable price = 1;
      @children('i') items: Element[];
      values: number[] = [];
      changes = 0;
      @watch('price') changed(value: number) { this.values.push(value); }
      itemsChanged() { ++this.changes; }
    }
    const { component, appHost, ctx } = await createFixture('<i></i>', Root).started;
    await tasksSettled();
    component.changes = 0;
    component.price = 2;
    appHost.appendChild(ctx.createElement('i'));
    await tasksSettled();
    await Promise.resolve();
    assert.deepStrictEqual(component.values, [2]);
    assert.strictEqual(component.changes, 1);
  });

  it('does not publish the inputs of a same-type attribute copy', function () {
    class Base { @bindable price: string; }
    class Card extends Base {}
    const def = CustomAttributeDefinition.create('card', Card);
    const copy = CustomAttributeDefinition.create({ ...def, bindables: { ...def.bindables, amount: true } }, Card);
    assert.deepStrictEqual(Object.keys(copy.bindables), ['price', 'amount']);
    assert.deepStrictEqual(Bindable.getAll(Card).map(b => b.name), ['price']);
    assert.deepStrictEqual(Object.keys(CustomAttributeDefinition.create('next', class extends Card {}).bindables), ['price']);
  });

  it('distinguishes a fresh inline declaration on a known type from a compiler copy', function () {
    class Card {
      @bindable price: string;
      @children('i') items: Element[];
    }
    CustomElement.define('x-card', Card);
    const def = CustomElementDefinition.create({ Type: Card, name: 'x-new', needsCompile: false, bindables: ['amount'] });
    assert.deepStrictEqual(Object.keys(def.bindables), ['price', 'amount']);
    assert.strictEqual(def.dependencies.length, 1);
    assert.deepStrictEqual(Bindable.getAll(class extends Card {}).map(b => b.name), ['price', 'amount']);
  });

  it('treats a replacement type as a declaration site', function () {
    class Original { @bindable price: string; }
    class Replacement { @bindable code: string; }
    const def = CustomElementDefinition.create('x-card', Original);
    const other = CustomElementDefinition.create({ ...def, Type: Replacement });
    assert.deepStrictEqual(Object.keys(other.bindables), ['code', 'price']);
    assert.deepStrictEqual(Bindable.getAll(Replacement).map(b => b.name), ['code', 'price']);
  });
});
