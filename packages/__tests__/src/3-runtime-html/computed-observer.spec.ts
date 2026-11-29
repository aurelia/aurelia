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

  it('throws a helpful error when a getter mutates observed state', async function () {
    let err: Error | null = null;
    try {
      createFixture(
        `\${count}`,
        class MyApp {
          items = [1, 2, 3];

          get count() {
            const count = this.items.length;
            this.items.push(count);
            return count;
          }
        }
      );

      await tasksSettled();
    } catch (e) {
      err = e;
    }

    assert.notStrictEqual(err, null, `Should have thrown an error`);
    assert.match(err.message, /AUR0227.*get count/);
  });

  describe('objects created during the getter evaluation', function () {
    it('allows mutating an array returned by .map()', async function () {
      const { component, assertText, tearDown } = await createFixture(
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
      ).started;

      assertText('EmptyOption 1Option 2Option 3');

      component.items.push(4);
      await tasksSettled();
      assertText('EmptyOption 1Option 2Option 3Option 4');

      await tearDown();
    });

    it('allows mutating plain objects created by a .map() callback', async function () {
      let evaluations = 0;
      const { component, assertText, tearDown } = await createFixture(
        `\${survivors}`,
        class MyApp {
          damage = 3;
          enemies = [{ name: 'a', hp: 5 }, { name: 'b', hp: 10 }];

          get survivors() {
            evaluations++;
            // simulate on copies of the observed enemies
            const runtime = this.enemies.map(e => ({ name: e.name, state: { hp: e.hp } }));
            for (let round = 0; round < 2; ++round) {
              for (const enemy of runtime) {
                enemy.state.hp -= this.damage;
              }
            }
            return runtime.filter(e => e.state.hp > 0).map(e => e.name).join(',');
          }
        }
      ).started;

      assertText('b');
      assert.strictEqual(evaluations, 1);

      component.damage = 1;
      await tasksSettled();
      assertText('a,b');

      component.enemies[1].hp = 2;
      await tasksSettled();
      assertText('a');

      // the copies are not dependencies, only what was read from observed state is
      const before = evaluations;
      component.enemies.push({ name: 'c', hp: 1 });
      await tasksSettled();
      assertText('a');
      assert.strictEqual(evaluations, before + 1);

      await tearDown();
    });

    it('allows mutating arrays returned by .filter(), .slice(), .flat() and .flatMap()', async function () {
      const { component, assertText, tearDown } = await createFixture(
        `\${summary}`,
        class MyApp {
          items = [1, 2, 3];
          groups = [[1], [2, 3]];

          get summary() {
            const filtered = this.items.filter(x => x > 1);
            filtered.push(filtered.length);
            const sliced = this.items.slice(0, 1);
            sliced.push(sliced.length);
            const flat = this.groups.flat();
            flat.push(flat.length);
            const flatMapped = this.groups.flatMap(g => g.map(x => ({ x })));
            flatMapped[0].x = flatMapped.length;
            flatMapped.push({ x: 0 });
            return [filtered.join(''), sliced.join(''), flat.join(''), flatMapped.map(f => f.x).join('')].join('|');
          }
        }
      ).started;

      assertText('232|11|1233|3230');

      component.items.push(4);
      await tasksSettled();
      assertText('2343|11|1233|3230');

      component.groups[0].push(9);
      await tasksSettled();
      assertText('2343|11|19234|49230');

      await tearDown();
    });

    it('allows mutating a fresh .reduce() accumulator', async function () {
      const { component, assertText, tearDown } = await createFixture(
        `\${total}`,
        class MyApp {
          items = [{ v: 1 }, { v: 2 }];

          get total() {
            const acc = this.items.reduce((a, item) => ({ sum: a.sum + item.v }), { sum: 0 });
            acc.sum += acc.sum;
            return acc.sum;
          }
        }
      ).started;

      assertText('6');
      component.items[0].v = 5;
      await tasksSettled();
      assertText('14');

      await tearDown();
    });

    it('still observes items of a .filter()/.slice() result', async function () {
      const { component, assertText, tearDown } = await createFixture(
        `\${firstActive}|\${firstName}`,
        class MyApp {
          items = [{ name: 'a', on: false }, { name: 'b', on: true }];

          get firstActive() {
            return this.items.filter(x => x.on)[0]?.name;
          }

          get firstName() {
            return this.items.slice(0, 1)[0].name;
          }
        }
      ).started;

      assertText('b|a');

      component.items[1].name = 'B';
      await tasksSettled();
      assertText('B|a');

      component.items[0].name = 'A';
      await tasksSettled();
      assertText('B|A');

      await tearDown();
    });

    it('still observes observed objects returned from a .map() callback', async function () {
      const { component, assertText, tearDown } = await createFixture(
        `\${labels}`,
        class MyApp {
          items = [{ child: { label: 'x' } }, { child: { label: 'y' } }];

          get labels() {
            const children = this.items.map(i => i.child);
            const wrapped = this.items.map(i => ({ child: i.child }));
            return children.map(c => c.label).join('') + wrapped.map(w => w.child.label).join('');
          }
        }
      ).started;

      assertText('xyxy');

      component.items[0].child.label = 'z';
      await tasksSettled();
      assertText('zyzy');

      await tearDown();
    });
  });
});
