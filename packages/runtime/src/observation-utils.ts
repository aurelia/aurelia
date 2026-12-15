import { createLookup } from '@aurelia/kernel';
import { rtDef } from './utilities';

import type {
  IObservable,
  IObserver
} from './interfaces';

/** Returns the shared observer cache. Reading a key does not create an observer. */
export const getObserverLookup = <T extends IObserver>(instance: object): Partial<Record<PropertyKey, T>> => {
  let lookup = (instance as IObservable).$observers as Partial<Record<PropertyKey, T>> | undefined;
  if (lookup === void 0) {
    rtDef(instance, '$observers', { value: lookup = createLookup() });
  }
  return lookup;
};
