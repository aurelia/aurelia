import { batch, getCollectionObserver, type ISubscriber } from '@aurelia/runtime';
import { assert } from '@aurelia/testing';

describe('2-runtime/array-index-observer.spec.ts', function () {
  function recordChanges() {
    const changes: [value: string, previous: string][] = [];
    const subscriber: ISubscriber<string> = { handleChange: (value, previous) => changes.push([value, previous]) };
    return { subscriber, changes };
  }

  it('uses the value at first subscription, not when the index observer was obtained', function () {
    const items = ['A', 'B'];
    const index = getCollectionObserver(items).getIndexObserver(1);
    const { subscriber, changes } = recordChanges();
    items.reverse();
    index.subscribe(subscriber);
    assert.deepStrictEqual(changes, []);
    items.reverse();
    assert.deepStrictEqual(changes, [['B', 'A']]);
    index.unsubscribe(subscriber);
  });

  it('can retry a subscription when reading the index throws', function () {
    const items = ['A'];
    const index = getCollectionObserver(items).getIndexObserver(0);
    const { subscriber, changes } = recordChanges();
    const error = new Error('unavailable');
    Object.defineProperty(items, 0, { get() { throw error; } });
    assert.throws(() => index.subscribe(subscriber), error);

    Object.defineProperty(items, 0, { value: 'B', writable: true });
    index.subscribe(subscriber);
    items.unshift('C');
    assert.deepStrictEqual(changes, [['C', 'B']]);
    index.unsubscribe(subscriber);
  });

  it('preserves a pending index change for duplicate and additional subscribers', function () {
    const items = ['A'];
    const index = getCollectionObserver(items).getIndexObserver(0);
    const first = recordChanges();
    const second = recordChanges();
    index.subscribe(first.subscriber);
    batch(() => {
      items.unshift('B');
      index.subscribe(first.subscriber);
      index.subscribe(second.subscriber);
      assert.deepStrictEqual(first.changes, []);
      assert.deepStrictEqual(second.changes, []);
    });
    assert.deepStrictEqual(first.changes, [['B', 'A']]);
    assert.deepStrictEqual(second.changes, [['B', 'A']]);
    index.unsubscribe(first.subscriber);
    items.shift();
    assert.deepStrictEqual(first.changes, [['B', 'A']]);
    assert.deepStrictEqual(second.changes, [['B', 'A'], ['A', 'B']]);
    index.unsubscribe(second.subscriber);
  });

  it('does not deliver a pending index change from a previous subscription', function () {
    const items = ['A'];
    const index = getCollectionObserver(items).getIndexObserver(0);
    const { subscriber, changes } = recordChanges();
    index.subscribe(subscriber);
    batch(() => {
      items.unshift('B');
      index.unsubscribe(subscriber);
      index.subscribe(subscriber);
    });
    assert.deepStrictEqual(changes, []);
    batch(() => items.shift());
    assert.deepStrictEqual(changes, [['A', 'B']]);
    index.unsubscribe(subscriber);
  });

  it('uses the reconnected index value at the inner flush and resumes outer batching', function () {
    const items = ['A'];
    const owner = getCollectionObserver(items);
    const index = owner.getIndexObserver(0);
    const { subscriber, changes } = recordChanges();
    let deliveries = 0;
    const list = { handleCollectionChange: () => ++deliveries };
    owner.subscribe(list);
    index.subscribe(subscriber);
    index.unsubscribe(subscriber);

    batch(() => {
      items.unshift('B');
      index.subscribe(subscriber);
      assert.strictEqual(index.getValue(), 'B');
      assert.deepStrictEqual(changes, []);

      batch(() => items.unshift('C'));
      assert.deepStrictEqual(changes, [['C', 'B']]);
      assert.strictEqual(deliveries, 1);
      items.shift();
      assert.strictEqual(changes.length, 1);
    });

    assert.deepStrictEqual(changes, [['C', 'B'], ['B', 'C']]);
    assert.strictEqual(deliveries, 2);
    index.unsubscribe(subscriber);
    owner.unsubscribe(list);
  });
});
