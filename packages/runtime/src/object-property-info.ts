import { type ComputedGetterFn } from './computed-observer';

export type ComputedPropertyDependency = string | symbol | ComputedGetterFn;

export type ComputedPropertyInfo = {
  flush?: 'sync' | 'async';
  deps?: ComputedPropertyDependency[];
  deep?: boolean;
};
