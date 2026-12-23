import { ProxyObservable, nowrap, ConnectableSwitcher, IConnectable } from '@aurelia/runtime';
import { assert } from '@aurelia/testing';

describe('2-runtime/proxy-observable.spec.ts', function () {
  for (const { title, v, canWrap } of [
    // cant do
    { title: 'date', v: new Date(), canWrap: false },
    { title: 'date subclass', v: new class extends Date { }(), canWrap: false },
    { title: 'number', v: 1, canWrap: false },
    { title: 'string', v: '', canWrap: false },
    { title: 'bool', v: false, canWrap: false },
    { title: 'int 16', v: new Int16Array(), canWrap: false },

    // can do
    { title: 'proxy', v: new Proxy({}, {}), canWrap: true },
    { title: 'normal object', v: {}, canWrap: true },
    { title: 'null-prototype object', v: Object.create(null), canWrap: true },
    { title: 'frozen null-prototype object', v: Object.freeze(Object.create(null)), canWrap: true },
    { title: 'Array', v: [], canWrap: true },
    { title: 'Array subclass', v: new class extends Array { }(), canWrap: true },
    { title: 'Map', v: new Map(), canWrap: true },
    { title: 'Map subclass', v: new class extends Map { }(), canWrap: true },
    { title: 'Set', v: new Set(), canWrap: true },
    { title: 'Set subclass', v: new class extends Set { }(), canWrap: true },
  ] as { title: string; v: unknown; canWrap: boolean }[]) {
    it(`it wraps/unwraps (${title}) (can${canWrap ? '' : 'not'} wrap)`, function () {
      const wrapped = ProxyObservable.wrap(v);
      if (canWrap) {
        assert.notStrictEqual(wrapped, v);
        assert.strictEqual(ProxyObservable.unwrap(wrapped), v);
      } else {
        assert.strictEqual(wrapped, v);
      }
    });
  }

  it('does not rewrap a wrapped object', function () {
    const proxied = ProxyObservable.wrap({});
    assert.strictEqual(ProxyObservable.wrap(proxied), proxied);
  });

  it('does not rewrap a wrapped array', function () {
    const proxied = ProxyObservable.wrap([]);
    assert.strictEqual(ProxyObservable.wrap(proxied), proxied);
  });

  it('does not rewrap a wrapped map', function () {
    const proxied = ProxyObservable.wrap(new Map());
    assert.strictEqual(ProxyObservable.wrap(proxied), proxied);
  });

  it('does not rewrap a wrapped set', function () {
    const proxied = ProxyObservable.wrap(new Set());
    assert.strictEqual(ProxyObservable.wrap(proxied), proxied);
  });

  it('only unwraps proxies, not records that contain a __raw__ value', function () {
    const record = { __raw__: { id: 2 }, id: 1 };
    const proxy = ProxyObservable.wrap(record);
    for (const value of [record, proxy]) {
      assert.strictEqual(ProxyObservable.getRaw(value), record);
      assert.strictEqual(ProxyObservable.unwrap(value), record);
    }
    assert.strictEqual(proxy.__raw__, record.__raw__);
  });

  it('preserves rawKey access until an own field shadows it, including frozen data', function () {
    const key = ProxyObservable.rawKey;
    assert.strictEqual(key, '__raw__');
    for (const value of [{}, [], new Map(), new Set()]) {
      const proxy = ProxyObservable.wrap(value);
      assert.strictEqual(proxy[key], value);
      Object.defineProperty(value, key, { value: 0 });
      assert.strictEqual(proxy[key], 0);
      assert.strictEqual(ProxyObservable.getRaw(value), value);
      assert.strictEqual(ProxyObservable.unwrap(proxy), value);
    }
  });

  for (const key of ['__raw__', 'constructor', Symbol.toStringTag]) {
    it(`does not read ${String(key)} when unwrapping`, function () {
      const record = {};
      const proxy = ProxyObservable.wrap(record);
      Object.defineProperty(record, key, {
        get() { throw new Error('unexpected property read'); },
      });
      for (const value of [record, proxy]) {
        assert.strictEqual(ProxyObservable.getRaw(value), record);
        assert.strictEqual(ProxyObservable.unwrap(value), record);
      }
    });
  }

  function observedKeys(read: () => void): PropertyKey[] {
    const keys: PropertyKey[] = [];
    const connectable = {
      observe(_obj: object, key: PropertyKey) { keys.push(key); },
      observeCollection() {},
    } as unknown as IConnectable;
    ConnectableSwitcher.enter(connectable);
    try {
      read();
    } finally {
      ConnectableSwitcher.exit(connectable);
    }
    return keys;
  }

  for (const method of ['reduce', 'reduceRight'] as const) {
    it(`preserves the identity of the explicit ${method} seed and callback results`, function () {
      const items = ProxyObservable.wrap([{}, {}, {}]);
      const seed = {};
      const next = {};
      const seen: object[] = [];
      function step(acc: object, value: object, index: number, array: object[]) {
        assert.strictEqual(array, items);
        assert.strictEqual(value, items[index]);
        seen.push(acc);
        return next;
      }
      observedKeys(() => {
        items[method](step, seed);
        assert.strictEqual(seen.length, 3);
        assert.strictEqual(seen[0], seed);
        assert.strictEqual(seen[1], next);
        seen.length = 0;
        items[method](step);
        assert.strictEqual(seen.length, 2);
        assert.strictEqual(seen[0], items[method === 'reduce' ? 0 : 2]);
        assert.strictEqual(seen[1], next);
      });
    });

    it(`rejects an invalid ${method} callback even when it would not be called`, function () {
      observedKeys(() => {
        assert.throws(() => ProxyObservable.wrap([1])[method](null), TypeError);
        assert.throws(() => ProxyObservable.wrap([])[method](null, 0), TypeError);
      });
    });
  }

  it('does not collect inherited or absent prototype keys', function () {
    for (const record of [{}, Object.create(null)]) {
      const proxy = ProxyObservable.wrap(record);
      const keys = observedKeys(() => {
        assert.strictEqual(proxy.constructor, record.constructor);
        assert.strictEqual(proxy['__proto__'], record['__proto__']);
      });
      assert.deepStrictEqual(keys, []);
    }
  });

  it('does not take nowrap metadata from a record field named constructor', function () {
    const record = { constructor: { __au_nw__: true, __au_nw_stock__: true }, stock: 3 };
    const proxy = ProxyObservable.wrap(record);
    assert.notStrictEqual(proxy, record);
    const keys = observedKeys(() => assert.strictEqual(proxy.stock, 3));
    assert.deepStrictEqual(keys, ['stock']);
  });

  it('does not wrap object that has been marked as "nowrap"', function () {
    @nowrap
    class MyModel { }

    @nowrap
    class MyModel2 { }

    const m1 = new MyModel();
    assert.strictEqual(m1, ProxyObservable.wrap(m1));

    const m2 = new MyModel2();
    assert.strictEqual(m2, ProxyObservable.wrap(m2));
  });

  it('does not wrap object inheriting from marked class', function () {
    @nowrap
    class MyModel { }

    class MyActualModel extends MyModel { }

    const m = new MyActualModel();
    assert.strictEqual(m, ProxyObservable.wrap(m));
    Object.defineProperty(m, 'constructor', { value: null });
    assert.strictEqual(m, ProxyObservable.wrap(m));
  });

  it('does not wrap PROP marked @nowrap', function () {
    class MyModel {
      @nowrap i18n = null;
    }

    let count = 0;
    const m = ProxyObservable.wrap(new MyModel());
    const connectable = {
      observe() {
        count = 1;
      },
    } as unknown as IConnectable;
    ConnectableSwitcher.enter(connectable);
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    m.i18n;
    ConnectableSwitcher.exit(connectable);
    assert.strictEqual(count, 0);
  });

  it('does not wrap PROP marked from parent', function () {
    class BaseModel {
      @nowrap i18n = null;
    }
    class MyModel extends BaseModel {
    }

    let count = 0;
    const m = ProxyObservable.wrap(new MyModel());
    const connectable = {
      observe() {
        count++;
      },
    } as unknown as IConnectable;
    ConnectableSwitcher.enter(connectable);
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    m.i18n;
    ConnectableSwitcher.exit(connectable);
    assert.strictEqual(count, 0);
  });

  it('initializes a nowrap field when a base instance already has a constructor field', function () {
    class Base {
      public constructor() {
        Object.defineProperty(this, 'constructor', { value: null });
      }
    }
    class Model extends Base {
      @nowrap public options = {};
    }
    const model = new Model();
    const proxy = ProxyObservable.wrap(model);
    const keys = observedKeys(() => assert.strictEqual(proxy.options, model.options));
    assert.deepStrictEqual(keys, []);
  });

  it('does not wrap non-configurable and non-writable properties', function () {
    const obj = {};
    Reflect.defineProperty(obj, 'prop', { value: { test: 1 } });
    const proxied = ProxyObservable.wrap(obj);

    const connectable = {
      observe() {},
    } as unknown as IConnectable;
    ConnectableSwitcher.enter(connectable);
    const proxiedValue = proxied['prop'];
    ConnectableSwitcher.exit(connectable);

    assert.strictEqual(proxiedValue, obj['prop']);
  });
});
