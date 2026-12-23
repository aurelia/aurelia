import { Aurelia } from 'aurelia';
import { LoggerConfiguration, LogLevel, sink } from '@aurelia/kernel';
import {
  ConnectableSwitcher,
  getObserverLookup,
  ProxyObservable,
  SetterObserver,
  type ComputedPropertyInfo,
  type IConnectable,
  type IObserverLocator,
} from '@aurelia/runtime';
import type { ViewModelKind } from '@aurelia/runtime-html';

new Aurelia().register(LoggerConfiguration.create({ level: LogLevel.none }));
export const errorSink = sink({ handles: [LogLevel.error] });
export const registerSink = sink;
// @ts-expect-error none disables logging; it is not a message severity
sink({ handles: [LogLevel.none] });

const kinds: ViewModelKind[] = ['customElement', 'customAttribute', 'synthetic'];
// @ts-expect-error only controller kinds are valid
kinds.push('element');

declare const collector: IConnectable;
export const activeCollector = () => ConnectableSwitcher.current;
ConnectableSwitcher.enter(collector);
ConnectableSwitcher.exit(collector);
// @ts-expect-error current is read-only; use enter and exit
ConnectableSwitcher.current = collector;
// @ts-expect-error entering a collector requires a connectable
ConnectableSwitcher.enter(15);

const model = { count: 1 };
const raw: typeof model = ProxyObservable.getRaw(ProxyObservable.getProxy(model));
const value: number = ProxyObservable.unwrap(ProxyObservable.wrap(raw.count));
// @ts-expect-error the raw key is read-only
ProxyObservable.rawKey = '__raw__';
// @ts-expect-error wrapping preserves the input type
const invalid: number = ProxyObservable.wrap(model);
// @ts-expect-error getProxy, unlike wrap, requires an object
ProxyObservable.getProxy(value);

declare const locator: IObserverLocator;
export const observeComputed = locator.getComputedObserver.bind(locator);
export const dependencies = (info: ComputedPropertyInfo) => info.deps;
const descriptor = { get: () => model.count };
locator.getComputedObserver(model, 'total', descriptor, { flush: 'sync', deps: ['count', () => model.count] });
// @ts-expect-error only sync and async are supported
locator.getComputedObserver(model, 'total', descriptor, { flush: 'never' });

export const observers = getObserverLookup(model);
observers.count = locator.getObserver(model, 'count');
observers.count.getValue();
// @ts-expect-error an arbitrary key may not have an observer yet
observers.missing.getValue();
if (observers.count instanceof SetterObserver) {
  observers.count.start();
}
// @ts-expect-error the assignment target cannot make every observer a SetterObserver
const setters: Partial<Record<PropertyKey, SetterObserver>> = getObserverLookup(model);
// @ts-expect-error the runtime export returns a lookup
const notALookup: string = getObserverLookup(model);
