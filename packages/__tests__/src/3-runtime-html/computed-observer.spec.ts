import { computed, ComputedObserver, IDirtyChecker, IObserverLocator, runTasks, tasksSettled } from '@aurelia/runtime';
import {
  Constructable,
} from '@aurelia/kernel';
import {
  assert,
  createFixture,
  eachCartesianJoin,
  TestContext,
} from '@aurelia/testing';
import { bindable, BindingMode, customElement } from '@aurelia/runtime-html';

describe('3-runtime-html/computed-observer.spec.ts', function () {
  for (const key of ['title', 'constructor', '__proto__', '__raw__']) {
    it(`displays and edits the replacement for the "${key}" field of a JSON record`, async function () {
      const fields: Record<string, { text: string }> = JSON.parse(`{"${key}":{"text":"original"}}`);
      const original = fields[key];
      const replacement = { text: 'replacement' };
      let reads = 0;
      const fixture = await createFixture(
        '<input value.two-way="selected.text"><span>${selected.text}</span>',
        class {
          public fields = fields;

          public get selected() {
            reads++;
            return this.fields[key];
          }
        },
      ).started;
      try {
        fixture.assertValue('input', 'original');
        fields[key] = replacement;
        await tasksSettled();
        const displayed = fixture.getBy('input').value;
        fixture.type('input', 'edited');
        await tasksSettled();
        assert.deepStrictEqual(
          [displayed, original.text, replacement.text],
          ['replacement', 'original', 'edited'],
        );
        fixture.assertText('span', 'edited');
        assert.strictEqual(Object.getPrototypeOf(fields), Object.prototype);
      } finally {
        await fixture.tearDown();
      }
      const afterTeardown = reads;
      fields[key] = { text: 'another' };
      await tasksSettled();
      assert.strictEqual(reads, afterTeardown);
    });
  }

  for (const method of ['includes', 'indexOf', 'lastIndexOf'] as const) {
    it(`uses the ${method} offset to display and edit the matching record`, async function () {
      const preferred = { note: 'preferred' };
      const fallback = { note: 'fallback' };
      let reads = 0;
      const editor = new class {
        public preferred = preferred;
        public choices = method === 'lastIndexOf' ? [fallback, preferred] : [preferred, fallback];
        public from = method === 'lastIndexOf' ? 0 : 1;

        public get selected() {
          reads++;
          const match = this.choices[method](this.preferred, this.from);
          return match === false || match === -1 ? fallback : preferred;
        }
      }();
      assert.strictEqual(editor.selected, fallback);
      const fixture = await createFixture('<input value.bind="editor.selected.note">', { editor }).started;
      try {
        const displayed = fixture.getBy('input').value;
        fixture.type('input', 'edited');
        await tasksSettled();
        assert.deepStrictEqual([displayed, preferred.note, fallback.note], ['fallback', 'preferred', 'edited']);

        editor.choices.reverse();
        await tasksSettled();
        fixture.assertValue('input', 'preferred');
        const retired = editor.choices;
        editor.choices = [fallback];
        await tasksSettled();
        fixture.assertValue('input', 'edited');
        const afterReplacement = reads;
        retired.push(preferred);
        await tasksSettled();
        assert.strictEqual(reads, afterReplacement);
      } finally {
        await fixture.tearDown();
      }
      const afterTeardown = reads;
      editor.choices.push(preferred);
      await tasksSettled();
      assert.strictEqual(reads, afterTeardown);
    });
  }

  it('distinguishes omitted, undefined and negative search offsets with repeated references', async function () {
    const item = {};
    const fixture = await createFixture('${matches}', class {
      public items = [item, {}, item, {}];
      public get matches() {
        const items = this.items;
        const needle = items[0];
        return [
          items.includes(needle, -1), items.indexOf(needle, -2),
          items.lastIndexOf(needle), items.lastIndexOf(needle, undefined),
        ].join(',');
      }
    }).started;
    try {
      fixture.assertText('false,2,2,0');
      fixture.component.items.pop();
      await tasksSettled();
      fixture.assertText('true,2,2,0');
    } finally {
      await fixture.tearDown();
    }
  });

  it('uses the same record for an array search and a map lookup when it has a __raw__ field', async function () {
    const item = { __raw__: { code: 'box' } };
    const { component, assertText } = createFixture(
      '<output>${price}</output>',
      class {
        public items = [item];
        public prices = new Map([[item, 12]]);

        public get price() {
          const index = this.items.indexOf(item);
          return this.prices.get(this.items[index]);
        }
      },
    );
    assertText('12');
    component.prices.set(item, 15);
    await tasksSettled();
    assertText('15');
  });

  it('forwards the depth of flat and observes the source collection', async function () {
    const standard = { note: 'standard' };
    const priority = { note: 'priority' };
    const editor = new class {
      public groups: (string | string[] | string[][])[] = ['a', [['b']]];
      public depth = 2;
      public get selected() {
        return this.groups.flat(this.depth).includes('b') ? priority : standard;
      }
    }();
    assert.strictEqual(editor.selected, priority);
    const fixture = await createFixture('<input value.bind="editor.selected.note">', { editor }).started;
    try {
      const displayed = fixture.getBy('input').value;
      fixture.type('input', 'edited');
      await tasksSettled();
      assert.deepStrictEqual([displayed, standard.note, priority.note], ['priority', 'standard', 'edited']);
      editor.depth = 1;
      await tasksSettled();
      fixture.assertValue('input', 'standard');
      editor.groups.push(['b']);
      await tasksSettled();
      fixture.assertValue('input', 'edited');
      editor.depth = 0;
      await tasksSettled();
      fixture.assertValue('input', 'standard');
    } finally {
      await fixture.tearDown();
    }
  });

  it('uses the receiver of the find predicate and observes its properties', async function () {
    const primary = { id: 1, note: 'primary' };
    const other = { id: 2, note: 'other' };
    const editor = new class {
      public entries = [primary, other];
      public filter = { id: 1 };
      public get selected() {
        return this.entries.find(function (this: { id: number }, entry) {
          return entry.id === this?.id;
        }, this.filter) ?? other;
      }
    }();
    assert.strictEqual(editor.selected, primary);
    const fixture = await createFixture('<input value.bind="editor.selected.note">', { editor }).started;
    try {
      const displayed = fixture.getBy('input').value;
      fixture.type('input', 'edited');
      await tasksSettled();
      assert.deepStrictEqual([displayed, primary.note, other.note], ['primary', 'edited', 'other']);
      editor.filter.id = 2;
      await tasksSettled();
      fixture.assertValue('input', 'other');
      other.id = 3;
      primary.id = 2;
      await tasksSettled();
      fixture.assertValue('input', 'edited');
      editor.entries.shift();
      await tasksSettled();
      fixture.assertValue('input', 'other');
    } finally {
      await fixture.tearDown();
    }
  });

  it('invokes a find predicate even when it has its own call property', async function () {
    const predicate = Object.assign((value: number) => value === 2, { call: () => true });
    const fixture = await createFixture('${match}', class {
      public values = [1, 2];
      public get match() {
        return this.values.find(predicate);
      }
    }).started;
    try {
      fixture.assertText('2');
    } finally {
      await fixture.tearDown();
    }
  });

  it('observes a null-prototype dictionary through a computed getter across replacement and rebind', async function () {
    let evaluations = 0;
    const fixture = await createFixture(
      '<span if.bind="show">${total}</span>',
      class {
        public show = true;
        public counts: Record<string, number> = Object.assign(Object.create(null), { a: 1, b: 2 });

        public get total(): number {
          evaluations++;
          return this.counts.a + this.counts.b;
        }
      },
    ).started;
    const { component, assertText } = fixture;
    const original = component.counts;

    try {
      assertText('3');
      original.a = 4;
      await tasksSettled();
      assertText('6');

      component.counts = Object.assign(Object.create(null), { a: 10, b: 20 });
      await tasksSettled();
      assertText('30');

      const afterReplacement = evaluations;
      original.a = 7;
      await tasksSettled();
      assert.strictEqual(evaluations, afterReplacement, 'the replaced dictionary is no longer observed');

      component.counts.b = 25;
      await tasksSettled();
      assertText('35');

      // Unbind with a dictionary update still queued, then edit the detached source.
      component.counts.a = 11;
      component.show = false;
      await tasksSettled();
      assertText('');
      const afterUnbind = evaluations;
      component.counts.a = 12;
      await tasksSettled();
      assert.strictEqual(evaluations, afterUnbind, 'the inactive getter releases its dictionary dependencies');

      component.show = true;
      await tasksSettled();
      assertText('37');
      component.counts.b = 30;
      await tasksSettled();
      assertText('42');
    } finally {
      await fixture.tearDown();
    }

    const afterTeardown = evaluations;
    component.counts.a = 13;
    await tasksSettled();
    assert.strictEqual(evaluations, afterTeardown, 'application teardown releases the dictionary dependencies');
  });

  for (const method of ['reduce', 'reduceRight'] as const) {
    it(`edits the record selected by ${method} without an initial value and recovers after an empty array`, async function () {
      const standard = { note: 'standard' };
      const bulk = { note: 'bulk' };
      const sum = (a: number, b: number) => a + b;
      const editor = new class {
        public quantities = [2, 3];
        public get selected() {
          try {
            return this.quantities[method](sum) >= 5 ? bulk : standard;
          } catch (error) {
            if (error instanceof TypeError) return { note: 'empty' };
            throw error;
          }
        }
        public get seeded() {
          return String(this.quantities[method](sum, undefined));
        }
      }();
      assert.strictEqual(editor.selected, bulk);
      editor.quantities = [];
      const fixture = await createFixture('<input value.bind="editor.selected.note"><output>${editor.seeded}</output>', { editor }).started;
      try {
        const empty = fixture.getBy('input').value;
        editor.quantities.push(2, 3);
        await tasksSettled();
        const displayed = fixture.getBy('input').value;
        fixture.type('input', 'edited');
        await tasksSettled();
        assert.deepStrictEqual([empty, displayed, standard.note, bulk.note], ['empty', 'bulk', 'standard', 'edited']);
        fixture.assertText('output', 'NaN');

        editor.quantities.pop();
        await tasksSettled();
        fixture.assertValue('input', 'standard');
        editor.quantities.pop();
        await tasksSettled();
        fixture.assertValue('input', 'empty');
        editor.quantities.push(5);
        await tasksSettled();
        fixture.assertValue('input', 'edited');
      } finally {
        await fixture.tearDown();
      }
    });

    it(`observes the first present ${method} accumulator and a sparse singleton result`, async function () {
      const small = { amount: 2 };
      const large = { amount: 3 };
      const rows = new Array<typeof small>(5);
      rows[1] = small;
      rows[3] = large;
      const fixture = await createFixture('${total}', class {
        public rows = rows;
        public get total() {
          return this.rows[method]((a, b) => ({ amount: (a?.amount ?? 0) + b.amount })).amount;
        }
      }).started;
      try {
        fixture.assertText('5');
        small.amount = 7;
        await tasksSettled();
        fixture.assertText('10');
        large.amount = 5;
        await tasksSettled();
        fixture.assertText('12');
        rows.splice(1, 1);
        await tasksSettled();
        fixture.assertText('5');
        large.amount = 8;
        await tasksSettled();
        fixture.assertText('8');
      } finally {
        await fixture.tearDown();
      }
    });
  }

  interface IComputedObserverTestCase<T extends IApp = IApp> {
    title: string;
    template: string;
    ViewModel?: Constructable<T>;
    assertFn: AssertionFn<T>;
    only?: boolean;
  }

  interface AssertionFn<T extends IApp> {
    // eslint-disable-next-line @typescript-eslint/prefer-function-type
    (ctx: TestContext, testHost: HTMLElement, component: T): void | Promise<void>;
  }

  interface IApp {
    [key: string]: any;
    items: IAppItem[];
    readonly total: number;
  }

  interface IAppItem {
    name: string;
    value: number;
    isDone?: boolean;
  }

  const computedObserverTestCases: IComputedObserverTestCase[] = [
    {
      title: 'works in basic scenario',
      template: `\${total}`,
      ViewModel: class TestClass implements IApp {
        public items: IAppItem[] = Array.from({ length: 10 }, (_, idx) => {
          return { name: `i-${idx}`, value: idx + 1 };
        });

        public get total(): number {
          return this.items.reduce((total, item) => total + (item.value > 5 ? item.value : 0), 0);
        }
      },
      assertFn: (ctx, host, component) => {
        assert.strictEqual(host.textContent, '40');
        component.items[0].value = 100;
        assert.strictEqual(host.textContent, '40');
        runTasks();
        assert.strictEqual(host.textContent, '140');

        component.items.splice(1, 1, { name: 'item - 1', value: 100 });
        // todo: this scenario
        // component.items[1] = { name: 'item - 1', value: 100 };
        assert.strictEqual(host.textContent, '140');
        runTasks();
        assert.strictEqual(host.textContent, '240');
      },
    },
    {
      title: 'works with [].filter https://github.com/aurelia/aurelia/issues/534',
      template: `\${total}`,
      ViewModel: class App {
        public items: IAppItem[] = Array.from({ length: 10 }, (_, idx) => {
          return { name: `i-${idx}`, value: idx + 1, isDone: idx % 2 === 0 };
        });

        public get total(): number {
          return this.items.filter(item => item.isDone).length;
        }
      },
      assertFn: (ctx, host, component) => {
        assert.strictEqual(host.textContent, '5');
        component.items[1].isDone = true;
        assert.strictEqual(host.textContent, '5');
        runTasks();
        assert.strictEqual(host.textContent, '6');
      },
    },
    {
      title: 'works with multiple layers of fn call',
      template: `\${total}`,
      ViewModel: class App {
        public items: IAppItem[] = Array.from({ length: 10 }, (_, idx) => {
          return { name: `i-${idx}`, value: idx + 1, isDone: idx % 2 === 0 };
        });

        public get total(): number {
          return this
            .items
            .filter(item => item.isDone)
            .filter(item => item.value > 1)
            .length;
        }
      },
      assertFn: (ctx, host, component) => {
        assert.html.textContent(host, '4');
        component.items[1].isDone = true;
        assert.html.textContent(host, '4');
        runTasks();
        assert.html.textContent(host, '5');
      },
    },
    {
      title: 'works with Map.size',
      template: `\${total}`,
      ViewModel: class App {
        public items: IAppItem[] = Array.from({ length: 10 }, (_, idx) => {
          return { name: `i-${idx}`, value: idx + 1, isDone: idx % 2 === 0 };
        });

        public itemMap: Map<any, any> = new Map([1, 2, 3].map(i => [`item - ${i}`, i]));

        public get total(): number {
          return this.itemMap.size;
        }
      },
      assertFn: (ctx, host, component) => {
        assert.strictEqual(host.textContent, '3');
        component.itemMap.set(`item - 4`, 10);
        assert.strictEqual(host.textContent, '3');
        runTasks();
        assert.strictEqual(host.textContent, '4');
      },
    },
    {
      title: 'works with multiple computed dependencies',
      template: `\${total}`,
      ViewModel: class App {
        public items: IAppItem[] = Array.from({ length: 10 }, (_, idx) => {
          return { name: `i-${idx}`, value: idx + 1, isDone: idx % 2 === 0 };
        });

        public get activeItems(): IAppItem[] {
          return this.items.filter(i => !i.isDone);
        }

        public get total(): number {
          return this.activeItems.reduce((total, item) => total + item.value, 0);
        }
      },
      assertFn: (ctx, host, component) => {
        assert.strictEqual(host.textContent, '30' /* idx 0, 2, 4, 6, 8 only */);
        component.items[0].isDone = false;
        assert.strictEqual(component.activeItems.length, 6);
        assert.strictEqual(host.textContent, '30');
        runTasks();
        assert.strictEqual(host.textContent, '31');
      },
    },
    {
      title: 'works with array index',
      template: `\${total}`,
      ViewModel: class AppBase implements IApp {
        public items: IAppItem[] = Array.from({ length: 10 }, (_, idx) => {
          return { name: `i-${idx}`, value: idx + 1, isDone: idx % 2 === 0 };
        });

        public get total(): number {
          return this.items[0].value;
        }
      },
      assertFn: (ctx, host, component) => {
        const dirtyChecker = ctx.container.get(IDirtyChecker) as any;
        assert.strictEqual((dirtyChecker.tracked as any[]).length, 0, 'Should have had no dirty checking');
        assert.html.textContent(host, '1');
        component.items.splice(0, 1, { name: 'mock', value: 1000 });
        assert.html.textContent(host, '1');
        runTasks();
        assert.html.textContent(host, '1000');
      },
    },
    {
      title: 'Works with <let/>',
      template: `<let real-total.bind="total * 2"></let>\${realTotal}`,
      ViewModel: class App {
        public items: IAppItem[] = Array.from({ length: 10 }, (_, idx) => {
          return { name: `i-${idx}`, value: idx + 1, isDone: idx % 2 === 0 };
        });

        public get total(): number {
          return this.items.reduce((total, item) => total + item.value, 0);
        }
      },
      assertFn: (ctx, host, component) => {
        assert.strictEqual(host.textContent, '110');
        component.items[0].value = 100;
        assert.strictEqual(host.textContent, '110');
        runTasks();
        assert.strictEqual(host.textContent, '308');
      },
    },
    {
      title: 'Works with [repeat]',
      template: `<div repeat.for="item of activeItems">\${item.value}.</div>`,
      ViewModel: class App {
        public items: IAppItem[] = Array.from({ length: 10 }, (_, idx) => {
          return { name: `i-${idx}`, value: idx + 1, isDone: idx % 2 === 0 };
        });

        public get activeItems(): IAppItem[] {
          return this.items.filter(i => !i.isDone);
        }

        public get total(): number {
          return this.activeItems.reduce((total, item) => total + item.value, 0);
        }
      },
      assertFn: (ctx, host, component) => {
        assert.strictEqual(host.textContent, '2.4.6.8.10.');
        component.items[1].isDone = true;
        runTasks();
        assert.strictEqual(host.textContent, '4.6.8.10.');
      },
    },
    {
      title: 'Works with set/get (class property)',
      template: `<input value.bind="nameProp.value">\${nameProp.value}`,
      ViewModel: class App {
        public items: IAppItem[] = [];
        public total: number = 0;
        public nameProp: Property = new Property('value', '');
      },
      assertFn: (ctx, host, component) => {
        assert.strictEqual(host.textContent, '');
        const inputEl = host.querySelector('input');
        inputEl.value = '50';
        inputEl.dispatchEvent(new ctx.CustomEvent('input'));
        assert.strictEqual(host.textContent, '');
        runTasks();
        assert.strictEqual(host.textContent, '50');
        assert.strictEqual(component.nameProp.value, '50');
        assert.strictEqual(component.nameProp._value, '50');

        const observerLocator = ctx.container.get(IObserverLocator);
        const namePropValueObserver = observerLocator
          .getObserver(component.nameProp, 'value') as ComputedObserver<Property>;

        assert.instanceOf(namePropValueObserver, ComputedObserver);
        assert.strictEqual(
          namePropValueObserver.$get,
          Object.getOwnPropertyDescriptor(Property.prototype, 'value').get,
          'It should have kept information about the original descriptor [[get]]',
        );
        assert.strictEqual(
          namePropValueObserver.$set,
          Object.getOwnPropertyDescriptor(Property.prototype, 'value').set,
          'It should have kept information about the original descriptor [[set]]',
        );
      },
    },
    {
      title: 'Works with set/get (object literal property)',
      template: `<input value.bind="nameProp.value">\${nameProp.value}`,
      ViewModel: class App {
        public items: IAppItem[] = [];
        public total: number = 0;
        public nameProp: any = {
          _value: '',
          get value() {
            return this._value;
          },
          set value(v: string) {
            this._value = v;
            this.valueChanged.publish();
          },
          valueChanged: {
            publish() {/*  */ },
          },
        };
      },
      assertFn: (ctx, host, component) => {
        assert.strictEqual(host.textContent, '');
        const inputEl = host.querySelector('input');
        inputEl.value = '50';
        inputEl.dispatchEvent(new ctx.CustomEvent('input'));
        assert.strictEqual(host.textContent, '');
        runTasks();
        assert.strictEqual(host.textContent, '50');
        assert.strictEqual(component.nameProp.value, '50');
        assert.strictEqual(component.nameProp._value, '50');

        const observerLocator = ctx.container.get(IObserverLocator);
        const namePropValueObserver = observerLocator
          .getObserver(component.nameProp, 'value',) as ComputedObserver<any>;

        assert.instanceOf(namePropValueObserver, ComputedObserver);
      },
    },
    /* eslint-disable */
    ...(<[string, () => any][]>[
      ['ArrayBuffer', () => new ArrayBuffer(0)],
      ['Boolean', () => new Boolean()],
      ['DataView', () => new DataView(new ArrayBuffer(0))],
      ['Date', () => new Date()],
      ['Error', () => new Error()],
      ['EvalError', () => new EvalError()],
      ['Float32Array', () => new Float32Array()],
      ['Float64Array', () => new Float64Array()],
      ['Function', () => new Function('')],
      ['Int8Array', () => new Int8Array()],
      ['Int16Array', () => new Int16Array()],
      ['Int64Array', () => new Int32Array()],
      ['Number', () => new Number()],
      ['Promise', () => new Promise<void>(r => r())],
      ['RangeError', () => new RangeError()],
      ['ReferenceError', () => new ReferenceError()],
      ['RegExp', () => new RegExp('a')],
      // ideally, properties on Map & Set that are not special (methods & 'size')
      // should be treated as normal properties, and should be observable by getter/setter
      // though probably it's good to start with not observing unless there's a need for it
      // example: Map/Set subclasses that have special properties.
      // todo: add connectable.observe(target, key) in proxy-observation.ts
      ['Map', () => new Map()],
      ['Set', () => new Set()],
      ['SharedArrayBuffer', () => new SharedArrayBuffer(0)],
      ['String', () => new String()],
      ['SyntaxError', () => new SyntaxError()],
      ['TypeError', () => new TypeError()],
      ['Uint8Array', () => new Uint8Array()],
      ['Uint8ClampedArray', () => new Uint8ClampedArray()],
      ['Uint16Array', () => new Uint16Array()],
      ['Uint32Array', () => new Uint32Array()],
      ['URIError', () => new URIError()],
      ['WeakMap', () => new WeakMap()],
      ['WeakSet', () => new WeakSet()],
      ['Math', () => Math],
      ['JSON', () => JSON],
      ['Reflect', () => Reflect],
      ['Atomics', () => Atomics],
    ]).filter(([title, createInstrinsic]) => {
      try {
        switch (Object.prototype.toString.call(createInstrinsic())) {
          case '[object Object]':
          case '[object Array]':
          case '[object Set]':
          case '[object Map]':
            return false;
          default:
            return true;
        }
      } catch {
        return false;
      }
    }).map(([title, createInstrinsic]) => {
      return <IComputedObserverTestCase>{
        title: `does not observe ${title}`,
        template: `<div>\${someProp || 'no value'}</div>`,
        ViewModel: class App {
          public items: IAppItem[] = [];
          public total: number = 0;
          public instrinsic: any = createInstrinsic();

          public get someProp() {
            return this.instrinsic.someProp;
          }
        },
        assertFn: (ctx, host, component: IApp & { instrinsic?: any; someProp?: any }) => {
          assert.strictEqual(host.textContent, 'no value');

          component.instrinsic.someProp = 'value';
          assert.strictEqual(host.textContent, 'no value');
          runTasks();
          assert.strictEqual(host.textContent, 'no value');

          component.instrinsic = { someProp: 'has value' };
          assert.strictEqual(host.textContent, 'no value');
          runTasks();
          assert.strictEqual(host.textContent, 'has value');
        },
      }
    }),
    /* eslint-enable */
  ];

  eachCartesianJoin(
    [computedObserverTestCases],
    ({ only, title, template, ViewModel, assertFn }: IComputedObserverTestCase) => {
      // eslint-disable-next-line mocha/no-exclusive-tests
      const $it = (title_: string, fn: Mocha.Func) => only ? it.only(title_, fn) : it(title_, fn);
      $it(title, async function () {
        const { ctx, component, testHost, tearDown } = createFixture<any>(
          template,
          ViewModel,
        );
        await assertFn(ctx, testHost, component);
        // test cases could be sharing the same context document
        // so wait a bit before running the next test
        await tearDown();
      });
    },
  );

  it('works with two layers of getter', async function () {
    const { assertText } = createFixture(
      `\${msg}`,
      class MyApp {
        public get one() {
          return 'One';
        }
        public get onetwo() {
          return `${this.one} two`;
        }

        public get msg(): string {
          return this.onetwo;
        }
      }
    );

    assertText('One two');
  });

  it('observers property in 2nd layer getter', async function () {
    const { component, assertText } = createFixture(
      `\${msg}`,
      class MyApp {
        public message = 'One';
        public get one() {
          return this.message;
        }
        public get onetwo() {
          return `${this.one} two`;
        }

        public get msg(): string {
          return this.onetwo;
        }
      }
    );

    assertText('One two');

    component.message = '1';
    runTasks();
    assertText('1 two');
  });

  it('notifies all bindings when multiple bindings use the same getter #2093', async function () {
    // issue summary:
    // with surrogate binding subscribings after content bindings
    // we have the sequence as below:
    //
    // 1. [if] subscribes first, before [class] on <template>
    // 2. when vm state changes,
    //    2.1 [if] gets notified before [class] on <template>
    //      because [if] subscribes to `hasNotifications`, it "short-circuit"
    //      `hasErrors` handleChange()
    //      - [if] retrieves value `hasErrors` observer, without `hasErros`.run()
    //      - `_value` property inside `hasErrors` computed observer is updated
    //    2.2 [class] gets <template> is notified
    //      because `_value` was updated previously in 2.1,
    //      `.run()` doesn't notify any subscribers
    // ---
    // This is because we try to reuse the same property "_value" in computed observer
    // for both new value and old value
    @customElement({
      name: 'notification-wrapper',
      template: `
        <template class="wrapper \${hasErrors ? 'has-errors' : ''}">
          <au-slot name="content"></au-slot>
          <div
            id="d2"
            if.bind="state.hasNotifications"
            class="notifications \${hasErrors ? 'red' : ''}"
          >
            hey
          </div>
        </template>
      `
    })
    class NotificationWrapper {
      constructor() {
        this.updateState();
      }

      @bindable({ attribute: 'errors', mode: BindingMode.toView })
      public errorsInput: string[] = [];

      public state: { hasErrors: boolean; hasNotifications: boolean };

      public get hasErrors() {
        return this.state.hasErrors;
      }

      // PRIVATE
      private updateState() {
        const hasErrors = this.errorsInput?.length > 0;
        const hasNotifications = hasErrors;

        this.state = {
          hasErrors,
          hasNotifications,
        };
      }

      // EVENT HANDLERS - OBSERVABLES
      protected propertiesChanged(
        properties: Partial<Pick<NotificationWrapper, 'errorsInput'>>
      ) {
        if (properties.errorsInput) {
          this.updateState();
        }
      }
    }

    const { trigger, queryBy } = createFixture(
      `<style>.red { background-color: pink } .has-errors { color: red }</style>
      <notification-wrapper id="d1" errors.bind="errors">
        <button au-slot="content" click.trigger="toggle()">Set error</button>
      </notification-wrapper>
      `,
      class {
        errors = [];

        toggle() {
          this.errors = ['error'];
        }
      },
      [NotificationWrapper]
    );

    assert.strictEqual(queryBy('.has-errors'), null);
    assert.strictEqual(queryBy('.red'), null);

    trigger.click('button');
    await tasksSettled();

    assert.notStrictEqual(queryBy('.red'), null);
    assert.notStrictEqual(queryBy('.has-errors'), null);
  });

  it('flushes immediately when decorated with @computed({ flush: "sync" })', async function () {
    let i1 = 0;
    let i2 = 0;
    const { component } = createFixture(
      `\${msg} \${msg2}`,
      class MyApp {
        one = '1';
        two = '2';

        @computed({ flush: 'sync' })
        public get msg(): string {
          i1++;
          return `${this.one} ${this.two}`;
        }

        @computed({ flush: 'async' })
        public get msg2(): string {
          i2++;
          return `${this.one} ${this.two}`;
        }
      }
    );

    assert.deepStrictEqual([i1, i2], [1, 1]);
    component.one = '10';
    assert.deepStrictEqual([i1, i2], [2, 1]);
    component.two = '20';
    assert.deepStrictEqual([i1, i2], [3, 1]);
    await Promise.resolve();
    assert.deepStrictEqual([i1, i2], [3, 2]);
  });

  it('calls callback after notifying subscribers', async function () {
    const logs = [];
    const { component } = createFixture(
      `<el component.ref="el">`,
      class MyApp {
        el: { msg: string };
      },
      [class El {
        static $au = {
          type: 'custom-element',
          name: 'el',
          bindables: ['msg'],
          template: '<let to-binding-context msg2.bind="msg"></let>',
        };

        private _msg = '';
        get msg() {
          return this._msg;
        }
        set msg(v) {
          this._msg = v;
        }

        msgChanged() {
          logs.push('callback');
        }

        set msg2(v) {
          logs.push('setter');
        }
      }]
    );

    assert.deepStrictEqual(logs, ['setter']);
    component.el.msg = '1';
    assert.deepStrictEqual(logs, ['setter']);
    await Promise.resolve();
    assert.deepStrictEqual(logs, ['setter', 'setter', 'callback']);
  });

  class Property {
    private _value: string;
    public readonly valueChanged: any;

    public constructor(public readonly name: string, value: string) {
      this._value = value;
      this.valueChanged = {
        publish: () => {
          // todo
        }
      };
    }

    public get value(): string {
      return this._value;
    }

    public set value(value: string) {
      this._value = value;
      this.valueChanged.publish();
    }
  }

  it('throws a helpful error when there is a recursive computed dependency', async function () {
    let err: Error | null;
    try {
      createFixture(
        `<div repeat.for="o of options">\${o.name}</div>`,
        class MyApp {
          items = [1, 2, 3];

          get options() {
            const options = this.items.map(x => ({ name: `Option ${x}`, id: x }));

            if (options.length > 0) {
              options.unshift({ name: 'Empty', id: 0 });
            }

            return options;
          }
        }
      );

      await tasksSettled();
    } catch (e) {
      err = e;
    }

    assert.notStrictEqual(err, null, `Should have thrown an error`);
    assert.match(err.message, /AUR0227.*get options/);
  });
});
