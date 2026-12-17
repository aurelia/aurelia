import { batch, getCollectionObserver, type ISubscriber } from '@aurelia/runtime';
import { assert, createSpy } from '@aurelia/testing';

describe('2-runtime/array-index-observer.spec.ts', function () {
  function recordChanges() {
    const changes: [value: unknown, previous: unknown][] = [];
    const subscriber: ISubscriber = { handleChange: (value, previous) => changes.push([value, previous]) };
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

  it('can subscribe to an empty slot during a batch with no pending array change', function () {
    const items: string[] = [];
    const owner = getCollectionObserver(items);
    const index = owner.getIndexObserver(0);
    const { subscriber, changes } = recordChanges();
    batch(() => index.subscribe(subscriber));
    assert.deepStrictEqual(changes, []);
    items.push('first');
    assert.deepStrictEqual(changes, [['first', undefined]]);
    index.unsubscribe(subscriber);
    assert.strictEqual(owner.subs.count, 0);
  });

  it('rechecks an index joined from the first dirty callback without moving the collection ahead of other work', function () {
    const items = ['A'];
    const owner = getCollectionObserver(items);
    const index = owner.getIndexObserver(0);
    const events: string[] = [];
    const marker: string[] = [];
    const markerObserver = getCollectionObserver(marker);
    const logMarker = { handleCollectionChange: () => events.push('marker') };
    const subscriber: ISubscriber = { handleChange: (value, previous) => events.push(`${previous} -> ${value}`) };
    const listener = {
      handleDirty() {
        index.subscribe(subscriber);
        marker.push('pending');
      },
      handleCollectionChange() { events.push('list'); },
    };
    markerObserver.subscribe(logMarker);
    owner.subscribe(listener);
    batch(() => {
      items.unshift('B');
      items.shift();
      assert.deepStrictEqual(events, []);
    });
    owner.unsubscribe(listener);
    items.unshift('B');
    assert.deepStrictEqual(events, ['marker', 'B -> A', 'A -> B']);
    index.unsubscribe(subscriber);
    markerObserver.unsubscribe(logMarker);
  });

  it('rechecks at the inner boundary when a dirty callback subscribes and restores the item', function () {
    const items = ['A'];
    const owner = getCollectionObserver(items);
    const index = owner.getIndexObserver(0);
    const { subscriber, changes } = recordChanges();
    const length = owner.getLengthObserver();
    const listener = {
      handleDirty() {
        index.subscribe(subscriber);
        batch(() => items.shift());
        assert.deepStrictEqual(changes, [['A', 'B']]);
      },
      handleChange() { assert.fail('the length was restored'); },
    };
    length.subscribe(listener);
    batch(() => items.unshift('B'));
    assert.deepStrictEqual(changes, [['A', 'B']]);
    length.unsubscribe(listener);
    index.unsubscribe(subscriber);
  });

  it('only notifies indexes that joined during a round trip, at the inner boundary', function () {
    const items = ['A', 'B'];
    const owner = getCollectionObserver(items);
    const index = owner.getIndexObserver(0);
    const other = owner.getIndexObserver(1);
    const first = recordChanges();
    const second = recordChanges();
    const existing = recordChanges();
    let deliveries = 0;
    const list = { handleCollectionChange: () => ++deliveries };
    owner.subscribe(list);
    other.subscribe(existing.subscriber);

    batch(() => {
      items.reverse();
      batch(() => {
        items.push('temporary');
        index.subscribe(first.subscriber);
        index.subscribe(first.subscriber);
        index.subscribe(second.subscriber);
        items.pop();
        items.reverse();
        assert.deepStrictEqual(first.changes, []);
      });
      assert.deepStrictEqual(first.changes, [['A', 'B']]);
      assert.deepStrictEqual(second.changes, [['A', 'B']]);
      assert.strictEqual(deliveries, 0);
      items.push('C');
    });

    assert.strictEqual(deliveries, 1);
    assert.deepStrictEqual(existing.changes, []);
    assert.deepStrictEqual(first.changes, [['A', 'B']]);
    assert.deepStrictEqual(second.changes, [['A', 'B']]);
    index.unsubscribe(first.subscriber);
    index.unsubscribe(second.subscriber);
    other.unsubscribe(existing.subscriber);
    owner.unsubscribe(list);
  });

  it('handles a temporarily present or missing last item', function () {
    const items = ['A', 'B'];
    const owner = getCollectionObserver(items);
    const added = owner.getIndexObserver(2);
    const removed = owner.getIndexObserver(1);
    const { subscriber, changes } = recordChanges();

    batch(() => {
      items.push('C');
      added.subscribe(subscriber);
      items.pop();
    });
    added.unsubscribe(subscriber);
    batch(() => {
      items.shift();
      removed.subscribe(subscriber);
      items.unshift('D');
    });
    removed.unsubscribe(subscriber);
    assert.deepStrictEqual(changes, [[undefined, 'C'], ['B', undefined]]);
  });

  it('rechecks a restored first item when the collection delivers only an append', function () {
    const items = ['A'];
    const owner = getCollectionObserver(items);
    const index = owner.getIndexObserver(0);
    const { subscriber, changes } = recordChanges();
    const maps: number[][] = [];
    owner.subscribe({ handleCollectionChange: (_, map) => maps.push(Array.from(map)) });
    batch(() => {
      items.unshift('B');
      index.subscribe(subscriber);
      items.shift();
      items.push('C');
    });
    assert.deepStrictEqual(maps, [[0, -2]]);
    assert.deepStrictEqual(changes, [['A', 'B']]);
    index.unsubscribe(subscriber);
  });

  it('rechecks a restored index even if an earlier subscriber already delivered the collection', function () {
    const items = ['A'];
    const owner = getCollectionObserver(items);
    const index = owner.getIndexObserver(0);
    const { subscriber, changes } = recordChanges();
    const pending: number[] = [];
    getCollectionObserver(pending).subscribe({ handleCollectionChange: () => items.push('tail') });
    let deliveries = 0;
    owner.subscribe({ handleCollectionChange: () => ++deliveries });
    batch(() => {
      pending.push(1);
      items.unshift('B');
      index.subscribe(subscriber);
      items.shift();
    });
    assert.strictEqual(deliveries, 1);
    assert.deepStrictEqual(changes, [['A', 'B']]);
    index.unsubscribe(subscriber);
  });

  it('keeps both index rechecks when an earlier subscriber appends and starts another batch', function () {
    const items = ['A'];
    const owner = getCollectionObserver(items);
    const first = owner.getIndexObserver(0);
    const second = owner.getIndexObserver(1);
    const { subscriber, changes } = recordChanges();
    const pending: number[] = [];
    getCollectionObserver(pending).subscribe({
      handleCollectionChange() {
        items.push('tail');
        batch(() => {
          items.splice(1, 0, 'temporary');
          second.subscribe(subscriber);
          items.splice(1, 1);
        });
      },
    });
    batch(() => {
      pending.push(1);
      items.unshift('B');
      first.subscribe(subscriber);
      items.shift();
    });
    assert.deepStrictEqual(changes, [['A', 'B'], ['tail', 'temporary']]);
    first.unsubscribe(subscriber);
    second.unsubscribe(subscriber);
  });

  it('does not read a disconnected index again at the boundary', function () {
    const items = ['A'];
    const index = getCollectionObserver(items).getIndexObserver(0);
    const { subscriber, changes } = recordChanges();
    const reads = createSpy(index, 'getValue', true);
    let atStop: number;
    try {
      batch(() => {
        items.unshift('B');
        index.subscribe(subscriber);
        items.shift();
        index.unsubscribe(subscriber);
        atStop = reads.calls.length;
      });
      assert.strictEqual(reads.calls.length, atStop);
      assert.deepStrictEqual(changes, []);
    } finally {
      reads.restore();
    }
  });
});
