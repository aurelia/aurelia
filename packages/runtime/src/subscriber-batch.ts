import { areEqual } from '@aurelia/kernel';
import {
  createIndexMap,
  hasChanges,
  type ISubscriberCollection,
  type ISubscriberRecord,
  type ICollectionSubscriber,
  type IndexMap,
  type Collection,
  type ICollectionChangeTracker,
} from './interfaces';
import type { IAnySubscriber } from './subscriber-collection';

type ValueBatchRecord = [
  1,
  unknown, // newValue
  unknown, // oldValue
];
interface PendingIndex extends ISubscriberCollection {
  readonly index: number;
  notifyIfChanged(): void;
}
type CollectionBatchRecord = [
  2,
  ICollectionChangeTracker<Collection>,
  IndexMap,
  Set<PendingIndex>?,
];
type BatchRecord = ValueBatchRecord | CollectionBatchRecord;
interface Batch {
  records: Map<ISubscriberRecord<IAnySubscriber>, BatchRecord>;
  parent: Batch | null;
}

let currBatch: Batch | null = null;
// eslint-disable-next-line import/no-mutable-exports
export let batching = false;
// eslint-disable-next-line import/no-mutable-exports
export let flushing = false;

export function batch(fn: () => unknown): void {
  const prevBatch = currBatch;
  const wasBatching = batching;
  const wasFlushing = flushing;
  const newBatch: Batch = currBatch = { records: new Map(), parent: prevBatch };
  batching = true;
  try {
    fn();
  } finally {
    batching = false;
    flushing = true;
    try {
      let pair: [ISubscriberRecord<IAnySubscriber>, BatchRecord];
      let subs: ISubscriberRecord<IAnySubscriber>;
      let batchRecord: BatchRecord;
      let observer: ICollectionChangeTracker<Collection>;
      let indexMap: IndexMap;
      for (pair of newBatch.records) {
        subs = pair[0];
        batchRecord = pair[1];
        // Inner batches still flush at their own boundary. Do not replay the
        // same changes when an enclosing batch subsequently finishes.
        const previous = takeBatchRecord(subs)!;
        if (batchRecord[0] === 1) {
          batchRecord[2] = previous[2];
          if (!areEqual(batchRecord[1], batchRecord[2])) {
            subs.notify(batchRecord[1], batchRecord[2]);
          }
        } else {
          observer = batchRecord[1];
          indexMap = batchRecord[2];
          // A preceding subscriber may already have mutated and delivered this
          // collection. Its old batch record must not be delivered twice.
          let delivered = observer.indexMap !== indexMap;
          if (!delivered) {
            // Start the next map before subscribers can mutate the collection again.
            observer.indexMap = createIndexMap(indexMap.length);
            delivered = hasChanges(indexMap);
            if (delivered) {
              subs.notifyCollection(observer.collection, indexMap);
            }
          }
          // An inner flush includes outer changes, so rechecks accumulate on the oldest pending record.
          const rechecks = previous[3];
          if (rechecks !== void 0) {
            // Only revisit indexes skipped by collection delivery: they may have been observed mid-batch.
            for (const entry of rechecks) {
              if (entry.subs.count > 0 && (!delivered || indexMap[entry.index] === entry.index)) {
                entry.notifyIfChanged();
              }
            }
          }
        }
      }
    } finally {
      currBatch = prevBatch;
      batching = wasBatching;
      flushing = wasFlushing;
    }
  }
}

export function addCollectionBatch(
  subs: ISubscriberRecord<ICollectionSubscriber>,
  observer: ICollectionChangeTracker<Collection>,
) {
  const records = currBatch!.records;
  if (!records.has(subs)) {
    records.set(subs, [2, observer, observer.indexMap]);
  } else {
    records.get(subs)![2] = observer.indexMap;
  }
}

export function addValueBatch(
  subs: ISubscriberRecord<IAnySubscriber>,
  newValue: unknown,
  oldValue: unknown,
) {
  const records = currBatch!.records;
  const batchRecord = records.get(subs);
  if (batchRecord === void 0) {
    records.set(subs, [1, newValue, oldValue]);
  } else {
    batchRecord[1] = newValue;
  }
}

/** @internal */
export function addIndexRecheck(subs: ISubscriberRecord<ICollectionSubscriber>, index: PendingIndex): void {
  const record = findBatchRecord(subs, false);
  if (record?.[0] === 2) {
    (record[3] ??= new Set()).add(index);
  }
}

export function takeBatchRecord(subs: ISubscriberRecord<IAnySubscriber>): BatchRecord | undefined {
  return findBatchRecord(subs, true);
}

function findBatchRecord(subs: ISubscriberRecord<IAnySubscriber>, consume: boolean): BatchRecord | undefined {
  let record: BatchRecord | undefined;
  // An inner delivery includes earlier outer changes. Keep the oldest record
  // so value subscribers receive the original old value.
  for (let current = currBatch; current !== null; current = current.parent) {
    const pending = current.records.get(subs);
    if (pending !== void 0) {
      record = pending;
      if (consume) current.records.delete(subs);
    }
  }
  return record;
}
