import { createLookup } from '@aurelia/kernel';
import { rtDef } from './utilities';

import type {
  IObservable,
  IObserver
} from './interfaces';

// A setter and a computed observer can share this cache. A type parameter here
// would let the assignment target choose one subtype for every key.
/** Returns the shared observer cache. Reading a key does not create an observer. */
export const getObserverLookup = (instance: object): Partial<Record<PropertyKey, IObserver>> => {
  let lookup = (instance as IObservable).$observers as Partial<Record<PropertyKey, IObserver>> | undefined;
  if (lookup === void 0) {
    rtDef(instance, '$observers', { value: lookup = createLookup() });
  }
  return lookup;
};
