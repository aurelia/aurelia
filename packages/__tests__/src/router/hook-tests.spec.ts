import { Constructable, DI, IContainer, ILogConfig, IRegistry, LogLevel, Registration, Writable, onResolve, resolve } from '@aurelia/kernel';
import {
  AppTask,
  CustomElement,
  customElement,
  ICustomElementController,
  IPlatform,
  IViewModel,
  IHydratedController as HC,
  IHydratedParentController as HPC,
  Aurelia,
  CustomElementType,
  lifecycleHooks,
} from '@aurelia/runtime-html';
import {
  ICurrentRoute,
  IRouter,
  Params as P,
  RouteNode as RN,
  NavigationInstruction as NI,
  IRouterEvents,
  RouterConfiguration,
  route,
  Routeable,
  IRouteViewModel,
  IRouteConfig,
} from '@aurelia/router';
import { assert, TestContext } from '@aurelia/testing';

import { TestRouterConfiguration } from './_shared/configuration.js';
import { isFirefox } from '../util.js';
import { tasksSettled } from '@aurelia/runtime';

function join(sep: string, ...parts: string[]): string {
  return parts.filter(function (x) {
    return x?.split('@')[0];
  }).join(sep);
}

const hookNames = ['binding', 'bound', 'attaching', 'attached', 'detaching', 'unbinding', 'canLoad', 'loading', 'loaded', 'canUnload', 'unloading'] as const;
type HookName = typeof hookNames[number] | 'dispose';

class DelayedInvokerFactory<T extends HookName> {
  public constructor(
    public readonly name: T,
    public readonly ticks: number,
  ) { }

  public create(mgr: INotifierManager, p: IPlatform): DelayedInvoker<T> {
    return new DelayedInvoker(mgr, p, this.name, this.ticks);
  }

  public toString() {
    return `${this.name}(${this.ticks})`;
  }
}

export class HookSpecs {
  private constructor(
    public readonly binding: DelayedInvokerFactory<'binding'>,
    public readonly bound: DelayedInvokerFactory<'bound'>,
    public readonly attaching: DelayedInvokerFactory<'attaching'>,
    public readonly attached: DelayedInvokerFactory<'attached'>,

    public readonly detaching: DelayedInvokerFactory<'detaching'>,
    public readonly unbinding: DelayedInvokerFactory<'unbinding'>,
    public readonly dispose: DelayedInvokerFactory<'dispose'>,

    public readonly canLoad: DelayedInvokerFactory<'canLoad'>,
    public readonly loading: DelayedInvokerFactory<'loading'>,
    public readonly loaded: DelayedInvokerFactory<'loaded'>,
    public readonly canUnload: DelayedInvokerFactory<'canUnload'>,
    public readonly unloading: DelayedInvokerFactory<'unloading'>,

    public readonly ticks: number,
  ) { }

  public static create(
    ticks: number,
    input: Partial<HookSpecs> = {},
  ): HookSpecs {
    return new HookSpecs(
      input.binding || DelayedInvoker.binding(ticks),
      input.bound || DelayedInvoker.bound(ticks),
      input.attaching || DelayedInvoker.attaching(ticks),
      input.attached || DelayedInvoker.attached(ticks),

      input.detaching || DelayedInvoker.detaching(ticks),
      input.unbinding || DelayedInvoker.unbinding(ticks),

      DelayedInvoker.dispose(),

      input.canLoad || DelayedInvoker.canLoad(ticks),
      input.loading || DelayedInvoker.loading(ticks),
      input.loaded || DelayedInvoker.loaded(ticks),
      input.canUnload || DelayedInvoker.canUnload(ticks),
      input.unloading || DelayedInvoker.unloading(ticks),

      ticks,
    );
  }

  public $dispose(): void {
    const $this = this as Partial<Writable<this>>;

    $this.binding = void 0;
    $this.bound = void 0;
    $this.attaching = void 0;
    $this.attached = void 0;

    $this.detaching = void 0;
    $this.unbinding = void 0;

    $this.dispose = void 0;

    $this.canLoad = void 0;
    $this.loading = void 0;
    $this.loaded = void 0;
    $this.canUnload = void 0;
    $this.unloading = void 0;
  }

  public toString(exclude: number = this.ticks): string {
    const strings: string[] = [];
    for (const k of hookNames) {
      const factory = this[k];
      if (factory.ticks !== exclude) {
        strings.push(factory.toString());
      }
    }
    return strings.length > 0 ? strings.join(',') : '';
  }
}
abstract class TestVM implements IViewModel {
  public readonly $controller!: ICustomElementController<this>;
  public get name(): string { return this.$controller.definition.name; }

  public readonly bindingDI: DelayedInvoker<'binding'>;
  public readonly boundDI: DelayedInvoker<'bound'>;
  public readonly attachingDI: DelayedInvoker<'attaching'>;
  public readonly attachedDI: DelayedInvoker<'attached'>;
  public readonly detachingDI: DelayedInvoker<'detaching'>;
  public readonly unbindingDI: DelayedInvoker<'unbinding'>;
  public readonly canLoadDI: DelayedInvoker<'canLoad'>;
  public readonly loadDI: DelayedInvoker<'loading'>;
  public readonly loadedDI: DelayedInvoker<'loaded'>;
  public readonly canUnloadDI: DelayedInvoker<'canUnload'>;
  public readonly unloadDI: DelayedInvoker<'unloading'>;
  public readonly disposeDI: DelayedInvoker<'dispose'>;

  public constructor(mgr: INotifierManager, p: IPlatform, specs: HookSpecs) {
    this.bindingDI = specs.binding.create(mgr, p);
    this.boundDI = specs.bound.create(mgr, p);
    this.attachingDI = specs.attaching.create(mgr, p);
    this.attachedDI = specs.attached.create(mgr, p);
    this.detachingDI = specs.detaching.create(mgr, p);
    this.unbindingDI = specs.unbinding.create(mgr, p);
    this.canLoadDI = specs.canLoad.create(mgr, p);
    this.loadDI = specs.loading.create(mgr, p);
    this.loadedDI = specs.loaded.create(mgr, p);
    this.canUnloadDI = specs.canUnload.create(mgr, p);
    this.unloadDI = specs.unloading.create(mgr, p);
    this.disposeDI = specs.dispose.create(mgr, p);
  }

  public binding(i: HC, p: HPC): void | Promise<void> { return this.bindingDI.invoke(this, () => { return this.$binding(i, p); }); }
  public bound(i: HC, p: HPC): void | Promise<void> { return this.boundDI.invoke(this, () => { return this.$bound(i, p); }); }
  public attaching(i: HC, p: HPC): void | Promise<void> { return this.attachingDI.invoke(this, () => { return this.$attaching(i, p); }); }
  public attached(i: HC): void | Promise<void> { return this.attachedDI.invoke(this, () => { return this.$attached(i); }); }
  public detaching(i: HC, p: HPC): void | Promise<void> { return this.detachingDI.invoke(this, () => { return this.$detaching(i, p); }); }
  public unbinding(i: HC, p: HPC): void | Promise<void> { return this.unbindingDI.invoke(this, () => { return this.$unbinding(i, p); }); }
  public canLoad(p: P, n: RN, c: RN | null): boolean | NI | NI[] | Promise<boolean | NI | NI[]> { return this.canLoadDI.invoke(this, () => { return this.$canLoad(p, n, c); }); }
  public loading(p: P, n: RN, c: RN | null): void | Promise<void> { return this.loadDI.invoke(this, () => { return this.$loading(p, n, c); }); }
  public loaded(p: P, n: RN, c: RN | null): void | Promise<void> { return this.loadedDI.invoke(this, () => { return this.$loaded(p, n, c); }); }
  public canUnload(n: RN | null, c: RN): boolean | Promise<boolean> { return this.canUnloadDI.invoke(this, () => { return this.$canUnload(n, c); }); }
  public unloading(n: RN | null, c: RN): void | Promise<void> { return this.unloadDI.invoke(this, () => { return this.$unloading(n, c); }); }
  public dispose(): void { void this.disposeDI.invoke(this, () => { this.$dispose(); }); }

  protected $binding(_i: HC, _p: HPC): void { /* do nothing */ }
  protected $bound(_i: HC, _p: HPC): void { /* do nothing */ }
  protected $attaching(_i: HC, _p: HPC): void { /* do nothing */ }
  protected $attached(_i: HC): void { /* do nothing */ }
  protected $detaching(_i: HC, _p: HPC): void { /* do nothing */ }
  protected $unbinding(_i: HC, _p: HPC): void { /* do nothing */ }
  protected $canLoad(_p: P, _n: RN, _c: RN | null): boolean | NI | NI[] | Promise<boolean | NI | NI[]> { return true; }
  protected $loading(_p: P, _n: RN, _c: RN | null): void | Promise<void> { /* do nothing */ }
  protected $loaded(_p: P, _n: RN, _c: RN | null): void | Promise<void> { /* do nothing */ }
  protected $canUnload(_n: RN | null, _c: RN): boolean | Promise<boolean> { return true; }
  protected $unloading(_n: RN | null, _c: RN): void | Promise<void> { /* do nothing */ }
  protected $dispose(this: Partial<Writable<this>>): void {
    this.bindingDI = void 0;
    this.boundDI = void 0;
    this.attachingDI = void 0;
    this.attachedDI = void 0;
    this.detachingDI = void 0;
    this.unbindingDI = void 0;
    this.loadedDI = void 0;
    this.disposeDI = void 0;
  }
}
class Notifier {
  public readonly p: IPlatform;
  public readonly entryHistory: string[] = [];
  public readonly fullHistory: string[] = [];

  public constructor(
    public readonly mgr: NotifierManager,
    public readonly name: HookName,
  ) {
    this.p = mgr.p;
  }

  public enter(vm: TestVM): void {
    this.entryHistory.push(vm.name);
    this.fullHistory.push(`${vm.name}.enter`);
    this.mgr.enter(vm, this);
  }
  public leave(vm: TestVM): void {
    this.fullHistory.push(`${vm.name}.leave`);
    this.mgr.leave(vm, this);
  }
  public tick(vm: TestVM, i: number): void {
    this.fullHistory.push(`${vm.name}.tick(${i})`);
    this.mgr.tick(vm, this, i);
  }

  public dispose(this: Partial<Writable<this>>): void {
    this.entryHistory = void 0;
    this.fullHistory = void 0;
    this.p = void 0;
    this.mgr = void 0;
  }
}

const INotifierConfig = DI.createInterface<INotifierConfig>('INotifierConfig');
interface INotifierConfig extends NotifierConfig { }
class NotifierConfig {
  public constructor(
    public readonly resolveLabels: string[],
    public readonly resolveTimeoutMs: number,
  ) { }
}

const INotifierManager = DI.createInterface<INotifierManager>('INotifierManager', x => x.singleton(NotifierManager));
interface INotifierManager extends NotifierManager { }
class NotifierManager {
  public readonly entryNotifyHistory: string[] = [];
  public readonly fullNotifyHistory: string[] = [];
  public prefix: string = '';

  public readonly p: IPlatform = resolve(IPlatform);

  public readonly binding: Notifier = new Notifier(this, 'binding');
  public readonly bound: Notifier = new Notifier(this, 'bound');
  public readonly attaching: Notifier = new Notifier(this, 'attaching');
  public readonly attached: Notifier = new Notifier(this, 'attached');
  public readonly detaching: Notifier = new Notifier(this, 'detaching');
  public readonly unbinding: Notifier = new Notifier(this, 'unbinding');
  public readonly canLoad: Notifier = new Notifier(this, 'canLoad');
  public readonly loading: Notifier = new Notifier(this, 'loading');
  public readonly loaded: Notifier = new Notifier(this, 'loaded');
  public readonly canUnload: Notifier = new Notifier(this, 'canUnload');
  public readonly unloading: Notifier = new Notifier(this, 'unloading');
  public readonly dispose: Notifier = new Notifier(this, 'dispose');

  public enter(vm: TestVM, tracker: Notifier): void {
    const label = `${this.prefix}.${vm.name}.${tracker.name}`;
    this.entryNotifyHistory.push(label);
    this.fullNotifyHistory.push(`${label}.enter`);
  }
  public leave(vm: TestVM, tracker: Notifier): void {
    const label = `${this.prefix}.${vm.name}.${tracker.name}`;
    this.fullNotifyHistory.push(`${label}.leave`);
  }
  public tick(vm: TestVM, tracker: Notifier, i: number): void {
    const label = `${this.prefix}.${vm.name}.${tracker.name}`;
    this.fullNotifyHistory.push(`${label}.tick(${i})`);
  }

  public setPrefix(prefix: string): void {
    this.prefix = prefix;
  }

  public $dispose(this: Partial<Writable<this>>): void {
    this.binding.dispose();
    this.bound.dispose();
    this.attaching.dispose();
    this.attached.dispose();
    this.detaching.dispose();
    this.unbinding.dispose();
    this.canLoad.dispose();
    this.loading.dispose();
    this.loaded.dispose();
    this.canUnload.dispose();
    this.unloading.dispose();
    this.dispose.dispose();

    this.entryNotifyHistory = void 0;
    this.fullNotifyHistory = void 0;
    this.p = void 0;

    this.binding = void 0;
    this.bound = void 0;
    this.attaching = void 0;
    this.attached = void 0;
    this.detaching = void 0;
    this.unbinding = void 0;
    this.canLoad = void 0;
    this.loading = void 0;
    this.loaded = void 0;
    this.canUnload = void 0;
    this.unloading = void 0;
    this.$dispose = void 0;
  }
}
class DelayedInvoker<T extends HookName> {
  public constructor(
    public readonly mgr: INotifierManager,
    public readonly p: IPlatform,
    public readonly name: T,
    public readonly ticks: number,
  ) { }

  public static binding(ticks: number = 0): DelayedInvokerFactory<'binding'> { return new DelayedInvokerFactory('binding', ticks); }
  public static bound(ticks: number = 0): DelayedInvokerFactory<'bound'> { return new DelayedInvokerFactory('bound', ticks); }
  public static attaching(ticks: number = 0): DelayedInvokerFactory<'attaching'> { return new DelayedInvokerFactory('attaching', ticks); }
  public static attached(ticks: number = 0): DelayedInvokerFactory<'attached'> { return new DelayedInvokerFactory('attached', ticks); }
  public static detaching(ticks: number = 0): DelayedInvokerFactory<'detaching'> { return new DelayedInvokerFactory('detaching', ticks); }
  public static unbinding(ticks: number = 0): DelayedInvokerFactory<'unbinding'> { return new DelayedInvokerFactory('unbinding', ticks); }
  public static canLoad(ticks: number = 0): DelayedInvokerFactory<'canLoad'> { return new DelayedInvokerFactory('canLoad', ticks); }
  public static loading(ticks: number = 0): DelayedInvokerFactory<'loading'> { return new DelayedInvokerFactory('loading', ticks); }
  public static loaded(ticks: number = 0): DelayedInvokerFactory<'loaded'> { return new DelayedInvokerFactory('loaded', ticks); }
  public static canUnload(ticks: number = 0): DelayedInvokerFactory<'canUnload'> { return new DelayedInvokerFactory('canUnload', ticks); }
  public static unloading(ticks: number = 0): DelayedInvokerFactory<'unloading'> { return new DelayedInvokerFactory('unloading', ticks); }
  public static dispose(ticks: number = 0): DelayedInvokerFactory<'dispose'> { return new DelayedInvokerFactory('dispose', ticks); }

  public invoke(vm: TestVM, cb: () => any): any { // TODO(fkleuver): get rid of `any`
    if (this.ticks === 0) {
      this.mgr[this.name].enter(vm);
      const value = cb();
      this.mgr[this.name].leave(vm);
      return value;
    } else {
      let i = -1;
      let resolve: (value: any) => void;
      const p = new Promise<any>(r => {
        resolve = r;
      });
      const next = (): void => {
        if (++i === 0) {
          this.mgr[this.name].enter(vm);
        } else {
          this.mgr[this.name].tick(vm, i);
        }
        if (i < this.ticks) {
          void Promise.resolve().then(next);
        } else {
          const value = cb();
          this.mgr[this.name].leave(vm);
          resolve(value);
        }
      };
      next();
      return p;
    }
  }

  public toString(): string {
    let str = this.name as string;
    if (this.ticks !== 0) { str = `${str}.${this.ticks}t`; }
    return str;
  }
}

function verifyInvocationsEqual(actual: string[], expected: string[]): void {
  const actualLoaded = actual.filter(x => x.includes('.loaded.'));
  const expectedLoaded = expected.filter(x => x.includes('.loaded.'));
  actual = actual.filter(x => !x.includes('.loaded.'));
  expected = expected.filter(x => !x.includes('.loaded.'));

  const groupNames = new Set<string>();
  actual.forEach(x => groupNames.add(x.slice(0, x.indexOf('.'))));
  expected.forEach(x => groupNames.add(x.slice(0, x.indexOf('.'))));
  const expectedGroups: Record<string, string[]> = {};
  const actualGroups: Record<string, string[]> = {};
  for (const groupName of groupNames) {
    expectedGroups[groupName] = expected.filter(x => x.startsWith(`${groupName}.`));
    actualGroups[groupName] = actual.filter(x => x.startsWith(`${groupName}.`));
  }

  if (expectedLoaded.length > 0) {
    assert.deepStrictEqual(actualLoaded, expectedLoaded);
  }

  const errors: string[] = [];
  for (const prefix in expectedGroups) {
    expected = expectedGroups[prefix];
    actual = actualGroups[prefix];
    const len = Math.max(actual.length, expected.length);
    for (let i = 0; i < len; ++i) {
      const $actual = actual[i] ?? '';
      const $expected = (expected[i] ?? '').replace(/>$/, '');
      if ($actual === $expected) {
        errors.push(`    OK : ${$actual}`);
      } else {
        errors.push(`NOT OK : ${$actual}          (expected: ${$expected})`);
      }
    }
  }
  if (errors.some(e => e.startsWith('N'))) {
    throw new Error(`Failed assertion: invocation mismatch\n  - ${errors.join('\n  - ')})`);
  } else {
    // fallback just to make sure there's no bugs in this function causing false positives
    assert.deepStrictEqual(actual, expected);
  }
}

function vp(count: number): string {
  if (count === 1) {
    return `<au-viewport></au-viewport>`;
  }
  let template = '';
  for (let i = 0; i < count; ++i) {
    template = `${template}<au-viewport name="$${i}"></au-viewport>`;
  }
  return template;
}

function* $(
  prefix: string,
  component: string | string[],
  ticks: number,
  ...calls: (string | Generator<string, void>)[]
) {
  if (component instanceof Array) {
    for (const c of component) {
      yield* $(prefix, c, ticks, ...calls);
    }
  } else {
    for (const call of calls) {
      if (call === '') {
        if (component.length > 0) {
          yield '';
        }
      } else if (typeof call === 'string') {
        if (component.length > 0) {
          if (!call.includes('.')) {
            yield `${prefix}.${component}.${call}.enter`;
            if (call !== 'dispose') {
              for (let i = 1; i <= ticks; ++i) {
                if (i === ticks) {
                  yield `${prefix}.${component}.${call}.tick(${i})>`;
                } else {
                  yield `${prefix}.${component}.${call}.tick(${i})`;
                }
              }
            }
            yield `${prefix}.${component}.${call}.leave`;
          } else {
            yield `${prefix}.${component}.${call}`;
          }
        }
      } else {
        yield* call;
      }
    }
  }
}

function* interleave(
  ...generators: Generator<string, void>[]
) {
  while (generators.length > 0) {
    for (let i = 0, ii = generators.length; i < ii; ++i) {
      const gen = generators[i];
      const next = gen.next();
      if (next.done) {
        generators.splice(i, 1);
        --i;
        --ii;
      } else {
        const value = next.value as string;
        if (value) {
          if (value.endsWith('>')) {
            yield value.slice(0, -1);
            yield gen.next().value as string;
          } else if (value.endsWith('dispose.enter')) {
            yield value;
            yield gen.next().value as string;
          } else {
            yield value;
          }
        }
      }
    }
  }
}

export interface IComponentSpec {
  kind: 'all-sync' | 'all-async';
  hookSpec: HookSpecs;
}

/** Waits for the navigations that the router starts on its own, such as the restore after a failed navigation. */
async function settled(router: IRouter): Promise<void> {
  await tasksSettled();
  while (router.isNavigating) await new Promise(resolve => setTimeout(resolve));
}

async function createFixture<T extends Constructable>(
  Component: T,
  deps: (Constructable | IRegistry)[] = [],
  level: LogLevel = LogLevel.fatal,
  restorePreviousRouteTreeOnError: boolean = true,
) {
  const ctx = TestContext.create();
  const cfg = new NotifierConfig([], 100);
  const { container, platform } = ctx;

  container.register(TestRouterConfiguration.for(level));
  container.register(Registration.instance(INotifierConfig, cfg));
  container.register(RouterConfiguration.customize({ restorePreviousRouteTreeOnError }));
  container.register(...deps);

  const mgr = container.get(INotifierManager);
  const router = container.get(IRouter);
  const component = container.get(Component);

  const au = new Aurelia(container);
  const host = ctx.createElement('div');

  const logConfig = container.get(ILogConfig);

  au.app({ component, host });

  mgr.setPrefix('start');

  await au.start();

  return {
    ctx,
    container,
    au,
    host,
    mgr,
    component,
    platform,
    router,
    startTracing() {
      logConfig.level = LogLevel.trace;
    },
    stopTracing() {
      logConfig.level = level;
    },
    async tearDown() {
      mgr.setPrefix('stop');

      await au.stop(true);
    },
  };
}

describe('router/hook-tests.spec.ts', function () {
  describe('loaded hook', function () {
    for (const ticks of [0, 1]) {
      const hookSpec = HookSpecs.create(ticks);
      const suffix = `t${ticks}`;

      @customElement({ name: `loaded-one-${suffix}`, template: null })
      class LoadedOne extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: `loaded-two-${suffix}`, template: null })
      class LoadedTwo extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          { path: 'one', component: LoadedOne },
          { path: 'two', component: LoadedTwo },
        ]
      })
      @customElement({ name: `loaded-root-${suffix}`, template: vp(1) })
      class LoadedRoot extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      const deps: Constructable[] = [LoadedRoot, LoadedOne, LoadedTwo];

      it(`invokes component loaded hook after attach (ticks: ${ticks})`, async function () {
        const { router, mgr, tearDown } = await createFixture(LoadedRoot, deps);

        const phase1 = `('' -> 'one')#1`;
        const phase2 = `('one' -> 'two')#2`;

        mgr.setPrefix(phase1);
        await router.load('one');

        mgr.setPrefix(phase2);
        await router.load('two');

        await tearDown();

        assert.deepStrictEqual(
          mgr.loaded.entryHistory,
          [`loaded-one-${suffix}`, `loaded-two-${suffix}`],
          'loaded hook should run once per navigation target'
        );

        const history = mgr.fullNotifyHistory;
        const firstAttached = history.indexOf(`${phase1}.loaded-one-${suffix}.attached.leave`);
        const firstLoaded = history.indexOf(`${phase1}.loaded-one-${suffix}.loaded.enter`);
        const secondAttached = history.indexOf(`${phase2}.loaded-two-${suffix}.attached.leave`);
        const secondLoaded = history.indexOf(`${phase2}.loaded-two-${suffix}.loaded.enter`);

        assert.notStrictEqual(firstLoaded, -1, 'expected loaded-one loaded entry in history');
        assert.notStrictEqual(secondLoaded, -1, 'expected loaded-two loaded entry in history');
        assert.ok(firstLoaded > firstAttached, 'loaded-one should run after attach');
        assert.ok(secondLoaded > secondAttached, 'loaded-two should run after attach');

        mgr.$dispose();
      });

      @lifecycleHooks()
      class GlobalLoaded {
        public static calls: string[] = [];
        public static reset(): void {
          this.calls = [];
        }
        public loaded(vm: IRouteViewModel): void {
          GlobalLoaded.calls.push((vm as TestVM).name);
        }
      }

      it(`invokes global loaded lifecycle hook (ticks: ${ticks})`, async function () {
        GlobalLoaded.reset();
        const depsWithGlobal: Constructable[] = [LoadedRoot, LoadedOne, LoadedTwo, GlobalLoaded as unknown as Constructable];
        const { router, mgr, tearDown } = await createFixture(LoadedRoot, depsWithGlobal);

        const phase1 = `('' -> 'one')#1`;
        const phase2 = `('one' -> 'two')#2`;

        mgr.setPrefix(phase1);
        await router.load('one');

        mgr.setPrefix(phase2);
        await router.load('two');

        await tearDown();

        assert.deepStrictEqual(
          GlobalLoaded.calls,
          [`loaded-one-${suffix}`, `loaded-two-${suffix}`],
          'global loaded lifecycle hook should run once per navigation target'
        );

        mgr.$dispose();
      });
    }
  });

  describe('monomorphic timings', function () {
    for (const ticks of [
      0,
      1,
    ]) {
      const hookSpec = HookSpecs.create(ticks);

      @customElement({ name: 'a01', template: null })
      class A01 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'a02', template: null })
      class A02 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'a03', template: null })
      class A03 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'a04', template: null })
      class A04 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      const A0 = [A01, A02, A03, A04];

      @customElement({ name: 'root1', template: vp(1) })
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      class Root1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'a11', template: vp(1) })
      class A11 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'a12', template: vp(1) })
      class A12 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'a13', template: vp(1) })
      class A13 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'a14', template: vp(1) })
      class A14 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      const A1 = [A11, A12, A13, A14];

      @route({
        routes: [
          { path: 'a01', component: A01 },
          { path: 'a02', component: A02 },
          { path: 'a03', component: A03 },
          { path: 'a04', component: A04 },
        ]
      })
      @customElement({ name: 'root2', template: vp(2) })
      class Root2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'a21', template: vp(2) })
      class A21 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'a22', template: vp(2) })
      class A22 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      const A2 = [A21, A22];

      const A = [...A0, ...A1, ...A2];

      describe(`ticks: ${ticks}`, function () {
        describe('single', function () {
          interface ISpec {
            t1: string;
            t2: string;
            t3: string;
            t4: string;
          }

          for (const spec of [
            { t1: 'a01', t2: 'a02', t3: 'a01', t4: 'a02' },
            { t1: 'a01', t2: 'a02', t3: 'a03', t4: 'a01' },
            { t1: 'a01', t2: 'a02', t3: 'a01', t4: 'a04' },
          ] as ISpec[]) {
            const { t1, t2, t3, t4 } = spec;
            it(`'${t1}' -> '${t2}' -> '${t3}' -> '${t4}'`, async function () {
              const { router, mgr, tearDown } = await createFixture(Root2, A);

              const phase1 = `('' -> '${t1}')#1`;
              const phase2 = `('${t1}' -> '${t2}')#2`;
              const phase3 = `('${t2}' -> '${t3}')#3`;
              const phase4 = `('${t3}' -> '${t4}')#4`;

              mgr.setPrefix(phase1);
              await router.load(t1);

              mgr.setPrefix(phase2);
              await router.load(t2);

              mgr.setPrefix(phase3);
              await router.load(t3);

              mgr.setPrefix(phase4);
              await router.load(t4);

              await tearDown();

              const expected = [...(function* () {
                switch (ticks) {
                  case 0:
                    yield* $('start', 'root2', ticks, 'binding', 'bound', 'attaching', 'attached');
                    yield* $(phase1, t1, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached');

                    for (const [phase, { $t1, $t2 }] of [
                      [phase2, { $t1: t1, $t2: t2 }],
                      [phase3, { $t1: t2, $t2: t3 }],
                      [phase4, { $t1: t3, $t2: t4 }],
                    ] as const) {
                      yield* $(phase, $t1, ticks, 'canUnload');
                      yield* $(phase, $t2, ticks, 'canLoad');
                      yield* $(phase, $t1, ticks, 'unloading');
                      yield* $(phase, $t2, ticks, 'loading');

                      yield* $(phase, $t1, ticks, 'detaching', 'unbinding', 'dispose');
                      yield* $(phase, $t2, ticks, 'binding', 'bound', 'attaching', 'attached');
                    }

                    yield* $('stop', [t4, 'root2'], ticks, 'detaching');
                    yield* $('stop', [t4, 'root2'], ticks, 'unbinding');
                    yield* $('stop', ['root2', t4], ticks, 'dispose');
                    break;
                  case 1:
                    yield* $('start', 'root2', ticks, 'binding', 'bound', 'attaching', 'attached');
                    yield* $(phase1, t1, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached');

                    for (const [phase, { $t1, $t2 }] of [
                      [phase2, { $t1: t1, $t2: t2 }],
                      [phase3, { $t1: t2, $t2: t3 }],
                      [phase4, { $t1: t3, $t2: t4 }],
                    ] as const) {
                      yield* $(phase, $t1, ticks, 'canUnload');
                      yield* $(phase, $t2, ticks, 'canLoad');
                      yield* $(phase, $t1, ticks, 'unloading');
                      yield* $(phase, $t2, ticks, 'loading');

                      yield* $(phase, $t1, ticks, 'detaching', 'unbinding', 'dispose');
                      yield* $(phase, $t2, ticks, 'binding', 'bound', 'attaching', 'attached');
                    }

                    yield* interleave(
                      $('stop', t4, ticks, 'detaching', 'unbinding'),
                      $('stop', 'root2', ticks, 'detaching', 'unbinding'),
                    );
                    yield* $('stop', 'root2', ticks, 'dispose');
                    yield* $('stop', t4, ticks, 'dispose');
                    break;
                }
              })()];
              verifyInvocationsEqual(mgr.fullNotifyHistory, expected);

              mgr.$dispose();
            });
          }
        });

        // the siblings tests has been migrated to lifecycle-hooks.spec.ts

        describe('parent-child', function () {
          @customElement({ name: 'a01', template: null })
          class PcA01 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
          @customElement({ name: 'a02', template: null })
          class PcA02 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          @customElement({ name: 'a12', template: vp(1) })
          class PcA12 extends TestVM {
            // as this is a self referencing routing configuration, we cannot use the decorator as the class cannot be (statically) used in the decorator before it is fully defined.
            public static routes: IRouteConfig['routes'] = [
              { path: 'a02', component: PcA02 },
              { path: 'a12', component: PcA12 },
            ];
            public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
          }

          @customElement({ name: 'a11', template: vp(1) })
          class PcA11 extends TestVM implements IRouteViewModel {
            // as this is a self referencing routing configuration, we cannot use the decorator as the class cannot be (statically) used in the decorator before it is fully defined.
            public static routes: IRouteConfig['routes'] = [
              { path: 'a01', component: PcA01 },
              { path: 'a02', component: PcA02 },
              { path: 'a12', component: PcA12 },
              { path: 'a11', component: PcA11 },
            ];

            public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
          }

          @customElement({ name: 'a14', template: vp(1) })
          class PcA14 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          @route({
            routes: [
              { path: 'a11', component: PcA11 },
              { path: 'a12', component: PcA12 },
              { path: 'a14', component: PcA14 },
            ]
          })
          @customElement({ name: 'a13', template: vp(1) })
          class PcA13 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          @route({
            routes: [
              { path: 'a11', component: PcA11 },
              { path: 'a12', component: PcA12 },
              { path: 'a13', component: PcA13 },
            ]
          })
          @customElement({ name: 'root2', template: vp(2) })
          class PcRoot extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          const deps = [PcA01, PcA02, PcA11, PcA12, PcA13, PcA14];

          interface ISpec {
            t1: {
              p: string;
              c: string;
            };
            t2: {
              p: string;
              c: string;
            };
          }

          for (const { t1, t2 } of [
            // Only parent changes with every nav
            { t1: { p: 'a11', c: 'a12' }, t2: { p: 'a13', c: 'a12' } },
            { t1: { p: 'a11', c: 'a12' }, t2: { p: 'a12', c: 'a12' } },
            { t1: { p: 'a12', c: 'a12' }, t2: { p: 'a11', c: 'a12' } },

            // Only child changes with every nav
            { t1: { p: 'a11', c: 'a01' }, t2: { p: 'a11', c: 'a02' } },
            { t1: { p: 'a11', c: '' }, t2: { p: 'a11', c: 'a02' } },
            { t1: { p: 'a11', c: 'a01' }, t2: { p: 'a11', c: '' } },

            { t1: { p: 'a11', c: 'a11' }, t2: { p: 'a11', c: 'a02' } },
            { t1: { p: 'a11', c: 'a11' }, t2: { p: 'a11', c: '' } },

            { t1: { p: 'a11', c: 'a01' }, t2: { p: 'a11', c: 'a11' } },
            { t1: { p: 'a11', c: '' }, t2: { p: 'a11', c: 'a11' } },

            // Both parent and child change with every nav
            { t1: { p: 'a11', c: 'a01' }, t2: { p: 'a12', c: 'a02' } },
            { t1: { p: 'a11', c: '' }, t2: { p: 'a12', c: 'a02' } },
            { t1: { p: 'a11', c: 'a01' }, t2: { p: 'a12', c: '' } },

            { t1: { p: 'a11', c: 'a11' }, t2: { p: 'a12', c: 'a02' } },
            { t1: { p: 'a11', c: 'a11' }, t2: { p: 'a12', c: 'a12' } },
            { t1: { p: 'a11', c: 'a11' }, t2: { p: 'a12', c: '' } },

            { t1: { p: 'a12', c: 'a02' }, t2: { p: 'a11', c: 'a11' } },
            { t1: { p: 'a12', c: 'a12' }, t2: { p: 'a11', c: 'a11' } },
            { t1: { p: 'a12', c: '' }, t2: { p: 'a11', c: 'a11' } },

            { t1: { p: 'a11', c: 'a12' }, t2: { p: 'a13', c: 'a14' } },
            { t1: { p: 'a11', c: 'a12' }, t2: { p: 'a13', c: 'a11' } },

            { t1: { p: 'a13', c: 'a14' }, t2: { p: 'a11', c: 'a12' } },
            { t1: { p: 'a13', c: 'a11' }, t2: { p: 'a11', c: 'a12' } },
          ] as ISpec[]) {
            const instr1 = join('/', t1.p, t1.c);
            const instr2 = join('/', t2.p, t2.c);
            it(`${instr1}' -> '${instr2}' -> '${instr1}' -> '${instr2}'`, async function () {
              const { router, mgr, tearDown } = await createFixture(PcRoot, deps);

              const phase1 = `('' -> '${instr1}')#1`;
              const phase2 = `('${instr1}' -> '${instr2}')#2`;
              const phase3 = `('${instr2}' -> '${instr1}')#3`;
              const phase4 = `('${instr1}' -> '${instr2}')#4`;

              mgr.setPrefix(phase1);
              await router.load(instr1);

              mgr.setPrefix(phase2);
              await router.load(instr2);

              mgr.setPrefix(phase3);
              await router.load(instr1);

              mgr.setPrefix(phase4);
              await router.load(instr2);

              await tearDown();

              const expected = [...(function* () {
                switch (ticks) {
                  case 0:
                    yield* $('start', 'root2', ticks, 'binding', 'bound', 'attaching', 'attached');

                    yield* $(phase1, [t1.p, t1.c], ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached');

                    for (const [phase, { $t1, $t2 }] of [
                      [phase2, { $t1: t1, $t2: t2 }],
                      [phase3, { $t1: t2, $t2: t1 }],
                      [phase4, { $t1: t1, $t2: t2 }],
                    ] as const) {
                      // When parents are equal, this becomes like an ordinary single component transition
                      if ($t1.p === $t2.p) {
                        yield* $(phase, $t1.c, ticks, 'canUnload');
                        yield* $(phase, $t2.c, ticks, 'canLoad');
                        yield* $(phase, $t1.c, ticks, 'unloading');
                        yield* $(phase, $t2.c, ticks, 'loading');

                        yield* $(phase, $t1.c, ticks, 'detaching', 'unbinding', 'dispose');
                        yield* $(phase, $t2.c, ticks, 'binding', 'bound', 'attaching', 'attached');
                      } else {
                        yield* $(phase, [$t1.c, $t1.p], ticks, 'canUnload');
                        yield* $(phase, $t2.p, ticks, 'canLoad');
                        yield* $(phase, [$t1.c, $t1.p], ticks, 'unloading');
                        yield* $(phase, $t2.p, ticks, 'loading');

                        yield* $(phase, [$t1.c, $t1.p], ticks, 'detaching');
                        yield* $(phase, [$t1.c, $t1.p], ticks, 'unbinding');
                        yield* $(phase, [$t1.p, $t1.c], ticks, 'dispose');
                        yield* $(phase, $t2.p, ticks, 'binding', 'bound', 'attaching');
                        yield* $(phase, $t2.p, ticks, 'attached');
                        yield* $(phase, $t2.c, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached');
                      }
                    }

                    yield* $('stop', [t2.c, t2.p, 'root2'], ticks, 'detaching');
                    yield* $('stop', [t2.c, t2.p, 'root2'], ticks, 'unbinding');
                    yield* $('stop', ['root2', t2.p, t2.c], ticks, 'dispose');
                    break;
                  case 1:
                    yield* $('start', 'root2', ticks, 'binding', 'bound', 'attaching', 'attached');
                    yield* $(phase1, [t1.p, t1.c], ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached');

                    for (const [phase, { $t1, $t2 }] of [
                      [phase2, { $t1: t1, $t2: t2 }],
                      [phase3, { $t1: t2, $t2: t1 }],
                      [phase4, { $t1: t1, $t2: t2 }],
                    ] as const) {
                      // When parents are equal, this becomes like an ordinary single component transition
                      if ($t1.p === $t2.p) {
                        yield* $(phase, $t1.c, ticks, 'canUnload');
                        yield* $(phase, $t2.c, ticks, 'canLoad');
                        yield* $(phase, $t1.c, ticks, 'unloading');
                        yield* $(phase, $t2.c, ticks, 'loading');

                        yield* $(phase, $t1.c, ticks, 'detaching', 'unbinding', 'dispose');
                        yield* $(phase, $t2.c, ticks, 'binding', 'bound', 'attaching', 'attached');
                      } else {
                        yield* $(phase, [$t1.c, $t1.p], ticks, 'canUnload');
                        yield* $(phase, $t2.p, ticks, 'canLoad');

                        yield* $(phase, [$t1.c, $t1.p], ticks, 'unloading');
                        yield* $(phase, $t2.p, ticks, 'loading');
                        yield* interleave(
                          $(phase, $t1.c, ticks, 'detaching', 'unbinding'),
                          $(phase, $t1.p, ticks, 'detaching', 'unbinding'),
                        );
                        yield* $(phase, [$t1.p, $t1.c], ticks, 'dispose');
                        yield* $(phase, $t2.p, ticks, 'binding', 'bound', 'attaching', 'attached');
                        yield* $(phase, $t2.c, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached');
                      }
                    }

                    yield* interleave(
                      $('stop', t2.c, ticks, 'detaching', 'unbinding'),
                      $('stop', t2.p, ticks, 'detaching', 'unbinding'),
                      $('stop', 'root2', ticks, 'detaching', 'unbinding'),
                    );
                    yield* $('stop', ['root2', t2.p, t2.c], ticks, 'dispose');
                    break;
                }
              })()];
              verifyInvocationsEqual(mgr.fullNotifyHistory, expected);

              mgr.$dispose();
            });
          }
        });
      });
    }
  });

  describe('parent-child timings', function () {
    for (const hookSpec of [
      HookSpecs.create(0, {
        canUnload: DelayedInvoker.canUnload(1),
      }),
      HookSpecs.create(0, {
        unloading: DelayedInvoker.unloading(1),
      }),
      HookSpecs.create(0, {
        canLoad: DelayedInvoker.canLoad(1),
      }),
      HookSpecs.create(0, {
        loading: DelayedInvoker.loading(1),
      }),

      HookSpecs.create(0, {
        binding: DelayedInvoker.binding(1),
      }),
      HookSpecs.create(0, {
        bound: DelayedInvoker.bound(1),
      }),
      HookSpecs.create(0, {
        attaching: DelayedInvoker.attaching(1),
      }),
      HookSpecs.create(0, {
        attached: DelayedInvoker.attached(1),
      }),

      HookSpecs.create(0, {
        detaching: DelayedInvoker.detaching(1),
      }),
      HookSpecs.create(0, {
        unbinding: DelayedInvoker.unbinding(1),
      }),
    ]) {
      it(`'a/b/c/d' -> 'a' (c.hookSpec:${hookSpec})`, async function () {
        @customElement({ name: 'd', template: null })
        class D extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), HookSpecs.create(0)); } }
        @route({ routes: [{ path: 'd', component: D }] })
        @customElement({ name: 'c', template: '<au-viewport></au-viewport>' })
        class C extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @route({ routes: [{ path: 'c', component: C }] })
        @customElement({ name: 'b', template: '<au-viewport></au-viewport>' })
        class B extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), HookSpecs.create(0)); } }
        @route({ routes: [{ path: 'b', component: B }] })
        @customElement({ name: 'a', template: '<au-viewport></au-viewport>' })
        class A extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), HookSpecs.create(0)); } }
        @route({ routes: [{ path: 'a', component: A }] })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), HookSpecs.create(0)); } }

        const { router, mgr, tearDown } = await createFixture(Root, [A, B, C, D]);

        const phase1 = `('' -> 'a/b/c/d')`;
        mgr.setPrefix(phase1);
        await router.load('a/b/c/d');

        const phase2 = `('a/b/c/d' -> 'a')`;
        mgr.setPrefix(phase2);
        await router.load('a');

        await tearDown();

        const expected = [...(function* () {
          yield* $('start', 'root', 0, 'binding', 'bound', 'attaching', 'attached');

          const hookName = hookSpec.toString().slice(0, -3) as typeof hookNames[number];
          yield* $(phase1, ['a', 'b'], 0, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached');
          switch (hookName) {
            case 'canLoad':
              yield* $(phase1, 'c', 1, 'canLoad');
              yield* $(phase1, 'c', 0, 'loading', 'binding', 'bound', 'attaching', 'attached');
              break;
            case 'loading':
              yield* $(phase1, 'c', 0, 'canLoad');
              yield* $(phase1, 'c', 1, 'loading');
              yield* $(phase1, 'c', 0, 'binding', 'bound', 'attaching', 'attached');
              break;
            case 'binding':
              yield* $(phase1, 'c', 0, 'canLoad', 'loading');
              yield* $(phase1, 'c', 1, 'binding');
              yield* $(phase1, 'c', 0, 'bound', 'attaching', 'attached');
              break;
            case 'bound':
              yield* $(phase1, 'c', 0, 'canLoad', 'loading', 'binding');
              yield* $(phase1, 'c', 1, 'bound');
              yield* $(phase1, 'c', 0, 'attaching', 'attached');
              break;
            case 'attaching':
              yield* $(phase1, 'c', 0, 'canLoad', 'loading', 'binding', 'bound');
              yield* $(phase1, 'c', 1, 'attaching');
              yield* $(phase1, 'c', 0, 'attached');
              break;
            case 'attached':
              yield* $(phase1, 'c', 0, 'canLoad', 'loading', 'binding', 'bound', 'attaching');
              yield* $(phase1, 'c', 1, 'attached');

              break;
            default:
              yield* $(phase1, 'c', 0, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached');
              break;
          }

          yield* $(phase1, 'd', 0, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached');

          switch (hookName) {
            case 'canUnload':
              yield* $(phase2, 'd', 0, 'canUnload');
              yield* $(phase2, 'c', 1, 'canUnload');
              yield* $(phase2, 'b', 0, 'canUnload');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'unloading');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'detaching');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'unbinding');
              break;
            case 'unloading':
              yield* $(phase2, ['d', 'c', 'b'], 0, 'canUnload');
              yield* $(phase2, 'd', 0, 'unloading');
              yield* $(phase2, 'c', 1, 'unloading');
              yield* $(phase2, 'b', 0, 'unloading');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'detaching');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'unbinding');
              break;
            case 'detaching':
              yield* $(phase2, ['d', 'c', 'b'], 0, 'canUnload');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'unloading');
              yield* $(phase2, 'd', 0, 'detaching');
              yield* $(phase2, 'c', 0, 'detaching.enter');
              yield* $(phase2, 'b', 0, 'detaching');
              yield* $(phase2, 'c', 0, 'detaching.tick(1)');
              yield* $(phase2, 'c', 0, 'detaching.leave');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'unbinding');
              break;
            case 'unbinding':
              yield* $(phase2, ['d', 'c', 'b'], 0, 'canUnload');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'unloading');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'detaching');
              yield* $(phase2, 'd', 0, 'unbinding');
              yield* $(phase2, 'c', 0, 'unbinding.enter');
              yield* $(phase2, 'b', 0, 'unbinding');
              yield* $(phase2, 'c', 0, 'unbinding.tick(1)');
              yield* $(phase2, 'c', 0, 'unbinding.leave');
              break;
            default:
              yield* $(phase2, ['d', 'c', 'b'], 0, 'canUnload');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'unloading');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'detaching');
              yield* $(phase2, ['d', 'c', 'b'], 0, 'unbinding');
              break;
          }
          yield* $(phase2, ['b', 'c', 'd'], 0, 'dispose');

          yield* $('stop', ['a', 'root'], 0, 'detaching');
          yield* $('stop', ['a', 'root'], 0, 'unbinding');
          yield* $('stop', ['root', 'a'], 0, 'dispose');
        })()];
        verifyInvocationsEqual(mgr.fullNotifyHistory, expected);

        mgr.$dispose();
      });
    }
  });

  describe('single incoming sibling transition', function () {
    interface ISiblingTransitionSpec {
      a: HookSpecs;
      b: HookSpecs;
    }

    for (const [aCanLoad, bCanLoad, aLoad, bLoad] of [
      [1, 1, 1, 2],
      [1, 1, 1, 3],
      [1, 1, 1, 4],
      [1, 1, 1, 5],
      [1, 1, 1, 6],
      [1, 1, 1, 7],
      [1, 1, 1, 8],
      [1, 1, 1, 9],
      [1, 1, 1, 10],
      [1, 1, 2, 1],
      [1, 1, 3, 1],
      [1, 1, 4, 1],
      [1, 1, 5, 1],
      [1, 1, 6, 1],
      [1, 1, 7, 1],
      [1, 1, 8, 1],
      [1, 1, 9, 1],
      [1, 1, 10, 1],
      [1, 5, 1, 2],
      [1, 5, 1, 10],
      [1, 5, 2, 1],
      [1, 5, 10, 1],
      [5, 1, 1, 2],
      [5, 1, 1, 10],
      [5, 1, 2, 1],
      [5, 1, 10, 1],
    ]) {
      const spec: ISiblingTransitionSpec = {
        a: HookSpecs.create(1, {
          canLoad: DelayedInvoker.canLoad(aCanLoad),
          loading: DelayedInvoker.loading(aLoad),
        }),
        b: HookSpecs.create(1, {
          canLoad: DelayedInvoker.canLoad(bCanLoad),
          loading: DelayedInvoker.loading(bLoad),
        }),
      };

      const title = Object.keys(spec).map(key => `${key}:${spec[key]}`).filter(x => x.length > 2).join(',');
      it(title, async function () {
        const { a, b } = spec;
        @customElement({ name: 'a', template: null })
        class A extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), a); } }
        @customElement({ name: 'b', template: null })
        class B extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), b); } }

        @route({
          routes: [
            { path: 'a', component: A },
            { path: 'b', component: B },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport name="$0"></au-viewport><au-viewport name="$1"></au-viewport>' })
        class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), HookSpecs.create(0)); } }

        const { router, mgr, tearDown } = await createFixture(Root, [A, B]);

        const phase1 = `('' -> 'a$0+b$1')`;

        mgr.setPrefix(phase1);
        await router.load([{ component: 'a', viewport: '$0' }, { component: 'b', viewport: '$1' }]);

        await tearDown();

        const expected = [...(function* () {
          yield* $(`start`, 'root', 0, 'binding', 'bound', 'attaching', 'attached');

          yield* interleave(
            $(phase1, 'a', aCanLoad, 'canLoad'),
            $(phase1, 'b', bCanLoad, 'canLoad'),
          );
          yield* interleave(
            $(phase1, 'a', aLoad, 'loading'),
            $(phase1, 'b', bLoad, 'loading'),
          );
          yield* interleave(
            $(phase1, 'a', 1, 'binding', 'bound', 'attaching', 'attached'),
            $(phase1, 'b', 1, 'binding', 'bound', 'attaching', 'attached'),
          );

          yield* interleave(
            $('stop', 'a', 0, 'detaching.enter'),
            $('stop', 'b', 0, 'detaching.enter'),
            $('stop', 'root', 0, 'detaching'),
          );
          yield* $('stop', ['a', 'b'], 0, 'detaching.tick(1)', 'detaching.leave');

          yield* interleave(
            $('stop', 'a', 0, 'unbinding.enter'),
            $('stop', 'b', 0, 'unbinding.enter'),
            $('stop', 'root', 0, 'unbinding'),
          );
          yield* $('stop', ['a', 'b'], 0, 'unbinding.tick(1)', 'unbinding.leave');

          yield* $('stop', ['root', 'a', 'b'], 0, 'dispose');
        }())];
        verifyInvocationsEqual(mgr.fullNotifyHistory, expected);

        mgr.$dispose();
      });
    }
  });

  describe('single incoming parent-child transition', function () {
    interface IParentChildTransitionSpec {
      a1: HookSpecs;
      a2: HookSpecs;
    }

    for (const [a1CanLoad, a2CanLoad, a1Load, a2Load] of [
      [1, 5, 1, 5],
      [1, 5, 5, 1],
      [5, 1, 1, 5],
      [5, 1, 5, 1],
    ]) {
      const spec: IParentChildTransitionSpec = {
        a1: HookSpecs.create(1, {
          canLoad: DelayedInvoker.canLoad(a1CanLoad),
          loading: DelayedInvoker.loading(a1Load),
        }),
        a2: HookSpecs.create(1, {
          canLoad: DelayedInvoker.canLoad(a2CanLoad),
          loading: DelayedInvoker.loading(a2Load),
        }),
      };

      const title = Object.keys(spec).map(key => `${key}:${spec[key]}`).filter(x => x.length > 2).join(',');
      it(title, async function () {
        const { a1, a2 } = spec;

        @customElement({ name: 'a2', template: null })
        class A2 extends TestVM {
          public constructor() { super(resolve(INotifierManager), resolve(IPlatform), a2); }
        }
        @route({ routes: [{ path: 'a2', component: A2 }] })
        @customElement({ name: 'a1', template: '<au-viewport></au-viewport>' })
        class A1 extends TestVM {
          public constructor() { super(resolve(INotifierManager), resolve(IPlatform), a1); }
        }
        @route({ routes: [{ path: 'a1', component: A1 }] })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root extends TestVM {
          public constructor() { super(resolve(INotifierManager), resolve(IPlatform), HookSpecs.create(0)); }
        }
        const { router, mgr, tearDown } = await createFixture(Root, [A1, A2]);

        const phase1 = `('' -> 'a1/a2')`;

        mgr.setPrefix(phase1);
        await router.load('a1/a2');

        await tearDown();

        const expected = [...(function* () {
          yield* $(`start`, 'root', 0, 'binding', 'bound', 'attaching', 'attached');
          yield* $(phase1, 'a1', a1CanLoad, 'canLoad');
          yield* $(phase1, 'a1', a1Load, 'loading');
          yield* $(phase1, 'a1', 1, 'binding', 'bound', 'attaching', 'attached');
          yield* $(phase1, 'a2', a2CanLoad, 'canLoad');
          yield* $(phase1, 'a2', a2Load, 'loading');
          yield* $(phase1, 'a2', 1, 'binding', 'bound', 'attaching', 'attached');

          yield* $('stop', ['a2', 'a1'], 0, 'detaching.enter');
          yield* $('stop', 'root', 0, 'detaching');
          yield* $('stop', ['a2', 'a1'], 0, 'detaching.tick(1)', 'detaching.leave');

          yield* $('stop', ['a2', 'a1'], 0, 'unbinding.enter');
          yield* $('stop', 'root', 0, 'unbinding');
          yield* $('stop', ['a2', 'a1'], 0, 'unbinding.tick(1)', 'unbinding.leave');

          yield* $('stop', ['root', 'a1', 'a2'], 0, 'dispose');
        })()];
        verifyInvocationsEqual(mgr.fullNotifyHistory, expected);

        mgr.$dispose();
      });
    }
  });

  describe('single incoming parentsiblings-childsiblings transition', function () {
    interface IParentSiblingsChildSiblingsTransitionSpec {
      a1: HookSpecs;
      a2: HookSpecs;
      b1: HookSpecs;
      b2: HookSpecs;
    }

    for (const [
      a1CanLoad, a2CanLoad, b1CanLoad, b2CanLoad,
      a1Load, a2Load, b1Load, b2Load,
    ] of [
        // a1.canLoad
        [
          2, 1, 1, 1,
          1, 1, 1, 1,
        ],

        // more involved tests are moved to lifecycle-hooks.spec.ts in more simplified form.

        // b1.canLoad

        // tests are moved to lifecycle-hooks.spec.ts in more simplified form.

        // a1.loading
        [
          1, 1, 1, 1,
          2, 1, 1, 1,
        ],
        [
          1, 1, 1, 1,
          4, 1, 1, 1,
        ],
        [
          1, 1, 1, 1,
          8, 1, 1, 1,
        ],
        // b1.loading
        [
          1, 1, 1, 1,
          1, 1, 2, 1,
        ],
        [
          1, 1, 1, 1,
          1, 1, 4, 1,
        ],
        [
          1, 1, 1, 1,
          1, 1, 8, 1,
        ],
        // a2.canLoad
        [
          1, 2, 1, 1,
          1, 1, 1, 1,
        ],
        [
          1, 4, 1, 1,
          1, 1, 1, 1,
        ],
        [
          1, 8, 1, 1,
          1, 1, 1, 1,
        ],
        // b2.canLoad
        [
          1, 1, 1, 2,
          1, 1, 1, 1,
        ],
        [
          1, 1, 1, 4,
          1, 1, 1, 1,
        ],
        [
          1, 1, 1, 8,
          1, 1, 1, 1,
        ],
        // a2.loading
        [
          1, 1, 1, 1,
          1, 2, 1, 1,
        ],
        [
          1, 1, 1, 1,
          1, 4, 1, 1,
        ],
        [
          1, 1, 1, 1,
          1, 8, 1, 1,
        ],
        // b2.loading
        [
          1, 1, 1, 1,
          1, 1, 1, 2,
        ],
        [
          1, 1, 1, 1,
          1, 1, 1, 4,
        ],
        [
          1, 1, 1, 1,
          1, 1, 1, 8,
        ],
      ]) {
      const spec: IParentSiblingsChildSiblingsTransitionSpec = {
        a1: HookSpecs.create(1, {
          canLoad: DelayedInvoker.canLoad(a1CanLoad),
          loading: DelayedInvoker.loading(a1Load),
        }),
        a2: HookSpecs.create(1, {
          canLoad: DelayedInvoker.canLoad(a2CanLoad),
          loading: DelayedInvoker.loading(a2Load),
        }),
        b1: HookSpecs.create(1, {
          canLoad: DelayedInvoker.canLoad(b1CanLoad),
          loading: DelayedInvoker.loading(b1Load),
        }),
        b2: HookSpecs.create(1, {
          canLoad: DelayedInvoker.canLoad(b2CanLoad),
          loading: DelayedInvoker.loading(b2Load),
        }),
      };

      const title = Object.keys(spec).map(key => `${key}:${spec[key]}`).filter(x => x.length > 2).join(',');
      it(title, async function () {
        const { a1, a2, b1, b2 } = spec;
        @customElement({ name: 'a2', template: null })
        class A2 extends TestVM {
          public constructor() { super(resolve(INotifierManager), resolve(IPlatform), a2); }
        }
        @route({ routes: [{ path: 'a2', component: A2 }] })
        @customElement({ name: 'a1', template: '<au-viewport></au-viewport>' })
        class A1 extends TestVM {
          public constructor() { super(resolve(INotifierManager), resolve(IPlatform), a1); }
        }
        @customElement({ name: 'b2', template: null })
        class B2 extends TestVM {
          public constructor() { super(resolve(INotifierManager), resolve(IPlatform), b2); }
        }
        @route({ routes: [{ path: 'b2', component: B2 }] })
        @customElement({ name: 'b1', template: '<au-viewport></au-viewport>' })
        class B1 extends TestVM {
          public constructor() { super(resolve(INotifierManager), resolve(IPlatform), b1); }
        }
        @route({
          routes: [
            { path: 'a1', component: A1 },
            { path: 'b1', component: B1 },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport name="$0"></au-viewport><au-viewport name="$1"></au-viewport>' })
        class Root extends TestVM {
          public constructor() { super(resolve(INotifierManager), resolve(IPlatform), HookSpecs.create(0)); }
        }

        const { router, mgr, tearDown } = await createFixture(Root, [A1, A2, B1, B2]);

        const phase1 = `('' -> 'a1@$0/a2+b1@$1/b2')`;

        mgr.setPrefix(phase1);
        await router.load([{ component: 'a1', viewport: '$0', children: ['a2'] }, { component: 'b1', viewport: '$1', children: ['b2'] }]);

        await tearDown();

        const expected = [...(function* () {
          yield* $(`start`, 'root', 0, 'binding', 'bound', 'attaching', 'attached');
          yield* interleave(
            $(phase1, 'a1', a1CanLoad, 'canLoad'),
            $(phase1, 'b1', b1CanLoad, 'canLoad'),
          );

          yield* interleave(
            $(phase1, 'a1', a1Load, 'loading'),
            $(phase1, 'b1', b1Load, 'loading'),
          );

          yield* interleave(
            (function* () {
              yield* $(phase1, 'a1', 1, 'binding', 'bound', 'attaching', 'attached');

              yield* $(phase1, 'a2', a2CanLoad, 'canLoad');
              yield* $(phase1, 'a2', a2Load, 'loading');
              yield* $(phase1, 'a2', 1, 'binding', 'bound', 'attaching', 'attached');
            })(),
            (function* () {
              yield* $(phase1, 'b1', 1, 'binding', 'bound', 'attaching', 'attached');

              yield* $(phase1, 'b2', b2CanLoad, 'canLoad');
              yield* $(phase1, 'b2', b2Load, 'loading');
              yield* $(phase1, 'b2', 1, 'binding', 'bound', 'attaching', 'attached');
            })(),
          );

          yield* interleave(
            $('stop', ['a2', 'b2'], 0, 'detaching.enter'),
            $('stop', ['a1', 'b1'], 0, 'detaching.enter'),
          );
          yield* $('stop', 'root', 0, 'detaching');
          yield* interleave(
            $('stop', ['a2', 'a1', 'b2', 'b1'], 0, 'detaching.tick(1)'),
            $('stop', ['a2', 'a1', 'b2', 'b1'], 0, 'detaching.leave'),
          );

          yield* interleave(
            $('stop', ['a2', 'b2'], 0, 'unbinding.enter'),
            $('stop', ['a1', 'b1'], 0, 'unbinding.enter'),
          );
          yield* $('stop', 'root', 0, 'unbinding');
          yield* interleave(
            $('stop', ['a2', 'a1', 'b2', 'b1'], 0, 'unbinding.tick(1)'),
            $('stop', ['a2', 'a1', 'b2', 'b1'], 0, 'unbinding.leave'),
          );

          yield* $('stop', ['root', 'a1', 'a2', 'b1', 'b2'], 0, 'dispose');
        })()];
        verifyInvocationsEqual(mgr.fullNotifyHistory, expected);

        mgr.$dispose();
      });
    }
  });

  // TODO: make these pass in firefox (firefox for some reason uses different type of stack trace - see https://app.circleci.com/pipelines/github/aurelia/aurelia/7569/workflows/60a7fb9f-e8b0-47e4-b753-eaa9b5da42c2/jobs/64147)
  if (!isFirefox()) {
    describe('error handling', function () {
      interface IErrorSpec {
        createCes: () => CustomElementType[];
        action: (router: IRouter) => Promise<void>;
        messageMatcher: RegExp;
        stackMatcher: RegExp;
        toString(): string;
      }

      function runTest(spec: IErrorSpec) {
        it(`re-throws ${spec} - without recovery`, async function () {
          const components = spec.createCes();
          @route({ routes: components.map(component => ({ path: CustomElement.getDefinition(component).name, component })) })
          @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
          class Root { }

          const { router, tearDown } = await createFixture(Root, components, undefined, false);

          let err: Error | undefined = void 0;
          try {
            await spec.action(router);
          } catch ($err) {
            err = $err;
          }

          if (err === void 0) {
            assert.fail(`Expected an error, but no error was thrown`);
          } else {
            assert.match(err.message, spec.messageMatcher, `Expected message to match (${err.message}) matches Regexp(${spec.messageMatcher})`);
            assert.match(err.stack, spec.stackMatcher, `Expected stack to match (${err.stack}) matches Regex(${spec.stackMatcher})`);
          }

          try {
            await tearDown();
          } catch ($err) {
            if (($err.message as string).includes('error in')) {
              // The router should by default "remember" the last error and propagate it once again from the first deactivated viewport
              // on the next shutdown attempt.
              // This is the error we expect, so ignore it
            } else {
              // Re-throw anything else which would not be an expected error (e.g. "unexpected state" shouldn't happen if the router handled
              // the last error)
              throw $err;
            }
          }
        });
      }

      for (const hookName of [
        'binding',
        'bound',
        'attaching',
        'attached',
        'canLoad',
        'loading',
      ] as HookName[]) {
        runTest({
          createCes() {
            return [CustomElement.define({ name: 'a', template: null }, class Target {
              public async [hookName]() {
                throw new Error(`error in ${hookName}`);
              }
            })];
          },
          async action(router) {
            await router.load('a');
          },
          messageMatcher: new RegExp(`error in ${hookName}`),
          stackMatcher: new RegExp(`Target.${hookName}`),
          toString() {
            return String(this.messageMatcher);
          },
        });
      }

      for (const hookName of [
        'detaching',
        'unbinding',
        'canUnload',
        'unloading',
      ] as HookName[]) {
        const throwsInTarget1 = ['canUnload'].includes(hookName);

        runTest({
          createCes() {
            const target1 = CustomElement.define({ name: 'a', template: null }, class Target1 {
              public async [hookName]() {
                throw new Error(`error in ${hookName}`);
              }
            });

            const target2 = CustomElement.define({ name: 'b', template: null }, class Target2 {
              public async binding() { throw new Error(`error in binding`); }
              public async bound() { throw new Error(`error in bound`); }
              public async attaching() { throw new Error(`error in attaching`); }
              public async attached() { throw new Error(`error in attached`); }
              public async canLoad() { throw new Error(`error in canLoad`); }
              public async loading() { throw new Error(`error in loading`); }
            });
            return [target1, target2];
          },
          async action(router) {
            await router.load('a');
            await router.load('b');
          },
          messageMatcher: new RegExp(`error in ${throwsInTarget1 ? hookName : 'canLoad'}`),
          stackMatcher: new RegExp(`${throwsInTarget1 ? 'Target1' : 'Target2'}.${throwsInTarget1 ? hookName : 'canLoad'}`),
          toString() {
            return `${String(this.messageMatcher)} with canLoad,loading,binding,bound,attaching`;
          },
        });
      }

      for (const hookName of [
        'detaching',
        'unbinding',
        'canUnload',
        'unloading',
      ] as HookName[]) {
        const throwsInTarget1 = ['canUnload', 'unloading'].includes(hookName);

        runTest({
          createCes() {
            const target1 = CustomElement.define({ name: 'a', template: null }, class Target1 {
              public async [hookName]() {
                throw new Error(`error in ${hookName}`);
              }
            });

            const target2 = CustomElement.define({ name: 'b', template: null }, class Target2 {
              public async binding() { throw new Error(`error in binding`); }
              public async bound() { throw new Error(`error in bound`); }
              public async attaching() { throw new Error(`error in attaching`); }
              public async attached() { throw new Error(`error in attached`); }
              public async loading() { throw new Error(`error in loading`); }
            });

            return [target1, target2];
          },
          async action(router) {
            await router.load('a');
            await router.load('b');
          },
          messageMatcher: new RegExp(`error in ${throwsInTarget1 ? hookName : 'loading'}`),
          stackMatcher: new RegExp(`${throwsInTarget1 ? 'Target1' : 'Target2'}.${throwsInTarget1 ? hookName : 'loading'}`),
          toString() {
            return `${String(this.messageMatcher)} with loading,binding,bound,attaching`;
          },
        });
      }

      for (const hookName of [
        'detaching',
        'unbinding',
      ] as HookName[]) {
        runTest({
          createCes() {
            const target1 = CustomElement.define({ name: 'a', template: null }, class Target1 {
              public async [hookName]() {
                throw new Error(`error in ${hookName}`);
              }
            });

            const target2 = CustomElement.define({ name: 'b', template: null }, class Target2 {
              public async binding() { throw new Error(`error in binding`); }
              public async bound() { throw new Error(`error in bound`); }
              public async attaching() { throw new Error(`error in attaching`); }
              public async attached() { throw new Error(`error in attached`); }
            });

            return [target1, target2];
          },
          async action(router) {
            await router.load('a');
            await router.load('b');
          },
          messageMatcher: new RegExp(`error in ${hookName}`),
          stackMatcher: new RegExp(`Target1.${hookName}`),
          toString() {
            return `${String(this.messageMatcher)} with binding,bound,attaching`;
          },
        });
      }
    });
  }

  describe('starting point of a navigation', function () {
    it('a navigation that waits for another one starts from the page that the other one ends with', async function () {
      // The parent page is on screen and stays. An application-level navigation to another of its pages still waits
      // for the page that it leaves when a link in the parent page asks for a third one, in the context of the parent.
      // The route tree of the first navigation has no node for its own page yet at that time.
      let entered!: () => void;
      let release!: () => void;
      const leavingX = new Promise<void>(resolve => { entered = resolve; });
      const gate = new Promise<void>(resolve => { release = resolve; });

      @customElement({ name: 'x', template: 'x' })
      class X {
        public async canUnload(): Promise<boolean> {
          entered();
          await gate;
          return true;
        }
      }
      @customElement({ name: 'y', template: 'y' })
      class Y { }
      @customElement({ name: 'z', template: 'z' })
      class Z { }

      const parents: Parent[] = [];
      @route({
        routes: [
          { path: 'x', component: X },
          { path: 'y', component: Y },
          { path: 'z', component: Z },
        ]
      })
      @customElement({ name: 'parent', template: 'parent <au-viewport></au-viewport>' })
      class Parent {
        public constructor() { parents.push(this); }
      }

      @route({ routes: [{ path: 'parent', component: Parent }] })
      @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { router, host, tearDown } = await createFixture(Root, [X, Y, Z, Parent]);
      await router.load('parent/x');

      const toY = router.load('parent/y');
      await leavingX;
      const toZ = router.load('z', { context: parents[0] });
      release();

      assert.strictEqual(await toY, true, 'the navigation that was running');
      assert.strictEqual(await toZ, true, 'the navigation that waited');
      assert.html.textContent(host, 'parent z');
      assert.strictEqual(router.isActive('z', parents[0]), true, 'z is the active route in the parent');
      assert.strictEqual(parents.length, 1, 'parent pages created');

      await tearDown();
    });

    // What a failed navigation goes back to is the page that is shown. A request that a guard refused never was.
    // The guard is asked again when the router goes back to the refused request. It lets the request pass then, which
    // shows the refused page, or still refuses it, which leaves the viewport as the failed navigation left it: empty.
    // After an unknown route the router goes back with and without recovery.
    for (const [failure, restore, guardAgain] of [
      ['an error in loading', true, 'would let it pass'],
      ['an error in loading', true, 'would still refuse it'],
      ['an unknown route', true, 'would let it pass'],
      ['an unknown route', false, 'would let it pass'],
    ] as const) {
      it(`${failure} after a navigation that a guard refused and now ${guardAgain}: the page that is shown stays - ${restore ? 'with recovery' : 'without recovery'}`, async function () {
        let granted = false;
        @customElement({ name: 'a', template: 'a' })
        class A { }
        @customElement({ name: 'b', template: 'b' })
        class B {
          public canLoad(): boolean { return granted; }
        }
        @customElement({ name: 'c', template: 'c' })
        class C {
          public loading(): void { throw new Error('error in loading'); }
        }

        @route({
          routes: [
            { path: 'a', component: A },
            { path: 'b', component: B },
            { path: 'c', component: C },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const { router, host, tearDown } = await createFixture(Root, [A, B, C], undefined, restore);
        await router.load('a');
        assert.strictEqual(await router.load('b'), false, 'the navigation that the guard refuses');
        granted = guardAgain === 'would let it pass';

        await assert.rejects(
          async () => router.load(failure === 'an unknown route' ? 'nowhere' : 'c'),
          failure === 'an unknown route' ? /AUR3401/ : /error in loading/,
        );
        await settled(router);

        assert.html.textContent(host, 'a');
        assert.strictEqual(router.isActive('a', null), true, 'a is the active route');

        await tearDown();
      });
    }
  });

  describe('navigation after an error', function () {
    for (const [owner, template] of [
      ['if', '<detail-panel if.bind="true"></detail-panel>'],
      ['switch', '<div switch.bind="true"><detail-panel case.bind="true"></detail-panel></div>'],
    ]) {
      it(`restores the previous page when the initial ${owner} branch rejects`, async function () {
        const error = new Error('detail failed to load');
        @customElement({ name: 'detail-panel', template: 'detail' })
        class Panel {
          public binding(): Promise<void> { return Promise.reject(error); }
        }
        @customElement({ name: 'home', template: 'home' })
        class Home { }
        @customElement({ name: 'detail', template, dependencies: [Panel] })
        class Detail { }
        @route({ routes: [{ path: 'home', component: Home }, { path: 'detail', component: Detail }] })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const { router, host, tearDown } = await createFixture(Root, [Home, Detail]);
        await router.load('home');
        await assert.rejects(async () => router.load('detail'), (reason: unknown) => reason === error);
        await settled(router);
        assert.html.textContent(host, 'home');
        assert.strictEqual(router.isActive('home', null), true);
        await tearDown();
      });
    }

    // A hook of the page being left or of the page being entered threw. With recovery, the default, the router restores
    // the previous page; without it (`restorePreviousRouteTreeOnError: false`) it leaves the application where the
    // error left it. Either way the application may navigate on, for example to an error page: from its subscriber to
    // `au:router:navigation-error`, as the docs show, or once the failed `load` rejects. The pages may take time to
    // deactivate (an async detaching or unbinding), and so may the restore (an async binding).
    for (const restore of [false, true]) {
      const mode = restore ? 'with recovery' : 'without recovery';

      for (const hookName of [
        'canUnload',
        'unloading',
        'loading',
        'attaching',
      ] as HookName[]) {
        for (const slowHook of [null, 'detaching', 'unbinding', 'binding'] as const) {
          // Without recovery nothing is restored, and b is bound only when its attaching is the hook that throws.
          if (slowHook === 'binding' && !restore && hookName !== 'attaching') continue;
          for (const fromSubscriber of [true, false]) {
            const pages = slowHook === null ? '' : `, pages with an async ${slowHook}`;
            const how = fromSubscriber ? 'from the navigation-error subscriber' : 'once the failed load rejects';
            it(`error in ${hookName}${pages}: the error page loads ${how} - ${mode}`, async function () {
              let thrown = false;
              function throwOnce(name: HookName): void {
                if (name === hookName && !thrown) {
                  thrown = true;
                  throw new Error(`error in ${name}`);
                }
              }

              function wait(name: 'binding' | 'detaching' | 'unbinding'): void | Promise<void> {
                if (name === slowHook) return Promise.resolve();
              }

              @customElement({ name: 'a', template: 'a' })
              class A {
                public canUnload(): boolean { throwOnce('canUnload'); return true; }
                public unloading(): void { throwOnce('unloading'); }
                public binding(): void | Promise<void> { return wait('binding'); }
                public detaching(): void | Promise<void> { return wait('detaching'); }
                public unbinding(): void | Promise<void> { return wait('unbinding'); }
              }
              @customElement({ name: 'b', template: 'b' })
              class B {
                public loading(): void { throwOnce('loading'); }
                public attaching(): void { throwOnce('attaching'); }
                public binding(): void | Promise<void> { return wait('binding'); }
                public detaching(): void | Promise<void> { return wait('detaching'); }
                public unbinding(): void | Promise<void> { return wait('unbinding'); }
              }
              @customElement({ name: 'c', template: 'c' })
              class C { }
              @customElement({ name: 'error-page', template: 'error' })
              class ErrorPage { }

              @route({
                routes: [
                  { path: 'a', component: A },
                  { path: 'b', component: B },
                  { path: 'c', component: C },
                  { path: 'error', component: ErrorPage },
                ]
              })
              @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
              class Root { }

              const { router, host, container, tearDown } = await createFixture(Root, [A, B, C, ErrorPage], undefined, restore);
              await router.load('a');

              const toErrorPage: (boolean | Promise<boolean>)[] = [];
              if (fromSubscriber) {
                container.get(IRouterEvents).subscribe('au:router:navigation-error', () => {
                  toErrorPage.push(router.load('error'));
                });
              }

              let err: Error | undefined = void 0;
              try {
                await router.load('b');
              } catch ($err) {
                err = $err;
              }
              assert.match(err?.message, new RegExp(`error in ${hookName}`), 'the error');

              if (fromSubscriber) {
                assert.strictEqual(toErrorPage.length, 1, 'navigations that the subscriber started');
              } else {
                toErrorPage.push(router.load('error'));
              }
              assert.strictEqual(await toErrorPage[0], true, 'the navigation to the error page');
              assert.html.textContent(host, 'error', 'after the navigation to the error page');
              assert.strictEqual(router.isActive('error', null), true, 'the error page is the active route');

              // Nothing of the pages before it is left in the viewport.
              assert.strictEqual(await router.load('c'), true, 'one more navigation');
              assert.html.textContent(host, 'c', 'after one more navigation');

              await tearDown();
            });
          }
        }
      }

      it(`a navigation that is asked for while another one fails runs after it - ${mode}`, async function () {
        // The loading hook of b waits, so that c is asked for while b is still loading, and then throws.
        let entered!: () => void;
        let fail!: (err: Error) => void;
        const loadingB = new Promise<void>(resolve => { entered = resolve; });
        const failure = new Promise<void>((_resolve, reject) => { fail = reject; });

        @customElement({ name: 'a', template: 'a' })
        class A { }
        @customElement({ name: 'b', template: 'b' })
        class B {
          public loading(): Promise<void> { entered(); return failure; }
        }
        @customElement({ name: 'c', template: 'c' })
        class C { }

        @route({
          routes: [
            { path: 'a', component: A },
            { path: 'b', component: B },
            { path: 'c', component: C },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const { router, host, tearDown } = await createFixture(Root, [A, B, C], undefined, restore);
        await router.load('a');

        const toB = router.load('b');
        await loadingB;
        const toC = router.load('c');
        fail(new Error('error in loading'));

        await assert.rejects(async () => toB, /error in loading/);
        assert.strictEqual(await toC, true, 'the navigation that was asked for meanwhile');
        assert.html.textContent(host, 'c');
        assert.strictEqual(router.isActive('c', null), true, 'c is the active route');

        await tearDown();
      });

      it(`error in one of two viewports, pages with an async detaching: both show what the navigation-error subscriber loads - ${mode}`, async function () {
        let thrown = false;
        function page(name: string, template: string = name) {
          @customElement({ name, template })
          class Page {
            public loading(): void {
              if (name === 'b' && !thrown) {
                thrown = true;
                throw new Error('error in loading');
              }
            }
            public detaching(): Promise<void> { return Promise.resolve(); }
          }
          return Page;
        }
        const pages = [page('a'), page('b'), page('s'), page('t'), page('error-page', 'error')];

        @route({ routes: pages.map(component => ({ path: CustomElement.getDefinition(component).name.replace('-page', ''), component })) })
        @customElement({ name: 'root', template: '<au-viewport name="left"></au-viewport><au-viewport name="right"></au-viewport>' })
        class Root { }

        const { router, host, container, tearDown } = await createFixture(Root, pages, undefined, restore);
        const [left, right] = Array.from(host.querySelectorAll('au-viewport'));
        await router.load([{ path: 'a', viewport: 'left' }, { path: 's', viewport: 'right' }]);

        const toErrorPage: (boolean | Promise<boolean>)[] = [];
        container.get(IRouterEvents).subscribe('au:router:navigation-error', () => {
          toErrorPage.push(router.load([{ path: 'error', viewport: 'left' }, { path: 't', viewport: 'right' }]));
        });

        await assert.rejects(async () => router.load([{ path: 'b', viewport: 'left' }, { path: 't', viewport: 'right' }]), /error in loading/);
        assert.strictEqual(toErrorPage.length, 1, 'navigations that the subscriber started');
        assert.strictEqual(await toErrorPage[0], true, 'the navigation to the error page');
        assert.html.textContent(left, 'error', 'left');
        assert.html.textContent(right, 't', 'right');

        await tearDown();
      });

      // A link in a parent page is a navigation in the context of that page. The parent is no part of what failed.
      for (const hookName of [
        'unloading',
        'canLoad',
        'loading',
        'attaching',
      ] as HookName[]) {
        for (const fromSubscriber of [true, false]) {
          const how = fromSubscriber ? 'from the navigation-error subscriber' : 'once the failed load rejects';
          it(`error in ${hookName} inside a parent page: another page loads inside it ${how} - ${mode}`, async function () {
            let thrown = false;
            function throwOnce(name: HookName): void {
              if (name === hookName && !thrown) {
                thrown = true;
                throw new Error(`error in ${name}`);
              }
            }

            @customElement({ name: 'x', template: 'x' })
            class X {
              public unloading(): void { throwOnce('unloading'); }
            }
            @customElement({ name: 'y', template: 'y' })
            class Y {
              public canLoad(): boolean { throwOnce('canLoad'); return true; }
              public loading(): void { throwOnce('loading'); }
              public attaching(): void { throwOnce('attaching'); }
            }
            @customElement({ name: 'z', template: 'z' })
            class Z { }

            const parents: Parent[] = [];
            @route({
              routes: [
                { path: 'x', component: X },
                { path: 'y', component: Y },
                { path: 'z', component: Z },
              ]
            })
            @customElement({ name: 'parent', template: 'parent <au-viewport></au-viewport>' })
            class Parent {
              public constructor() { parents.push(this); }
            }

            @route({ routes: [{ path: 'parent', component: Parent }] })
            @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
            class Root { }

            const { router, host, container, tearDown } = await createFixture(Root, [X, Y, Z, Parent], undefined, restore);
            await router.load('parent/x');
            const parent = parents[0];

            const toZ: (boolean | Promise<boolean>)[] = [];
            if (fromSubscriber) {
              container.get(IRouterEvents).subscribe('au:router:navigation-error', () => {
                toZ.push(router.load('z', { context: parent }));
              });
            }

            await assert.rejects(async () => router.load('y', { context: parent }), new RegExp(`error in ${hookName}`));

            if (fromSubscriber) {
              assert.strictEqual(toZ.length, 1, 'navigations that the subscriber started');
            } else {
              toZ.push(router.load('z', { context: parent }));
            }
            assert.strictEqual(await toZ[0], true, 'the navigation inside the parent page');
            assert.html.textContent(host, 'parent z');
            assert.strictEqual(router.isActive('z', parents[parents.length - 1]), true, 'z is the active route in the parent');
            // Without recovery nothing creates the parent page again, so it has to be the one that was there.
            if (!restore) assert.strictEqual(parents.length, 1, 'parent pages created');

            await tearDown();
          });
        }
      }

      it(`the router is navigating until the failure is handled - ${mode}`, async function () {
        @customElement({ name: 'a', template: 'a' })
        class A { }
        @customElement({ name: 'b', template: 'b' })
        class B {
          public loading(): void { throw new Error('error in loading'); }
        }

        @route({
          routes: [
            { path: 'a', component: A },
            { path: 'b', component: B },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const { router, host, container, tearDown } = await createFixture(Root, [A, B], undefined, restore);
        await router.load('a');

        const events = container.get(IRouterEvents);
        const navigating: string[] = [];
        events.subscribe('au:router:navigation-error', () => { navigating.push(`error: ${router.isNavigating}`); });
        events.subscribe('au:router:navigation-cancel', () => { navigating.push(`cancel: ${router.isNavigating}`); });

        await assert.rejects(async () => router.load('b'), /error in loading/);
        await settled(router);

        // The cancel event is that of the failed navigation, before the restore. Without recovery there is none.
        assert.deepStrictEqual(navigating, restore ? ['error: true', 'cancel: true'] : ['error: true'], 'while the events are published');
        assert.strictEqual(router.isNavigating, false, 'afterwards');
        assert.html.textContent(host, 'a');

        // Without recovery the viewport keeps the error until the next navigation, and would throw it again on stop.
        await router.load('a');
        await tearDown();
      });

      it(`a navigation-error subscriber that throws leaves the router usable - ${mode}`, async function () {
        let thrown = false;
        @customElement({ name: 'a', template: 'a' })
        class A { }
        @customElement({ name: 'b', template: 'b' })
        class B {
          public loading(): void {
            if (thrown) return;
            thrown = true;
            throw new Error('error in loading');
          }
        }

        @route({
          routes: [
            { path: 'a', component: A },
            { path: 'b', component: B },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const { router, host, container, tearDown } = await createFixture(Root, [A, B], undefined, restore);
        await router.load('a');

        container.get(IRouterEvents).subscribe('au:router:navigation-error', () => {
          throw new Error('error in the subscriber');
        });

        // The error of the subscriber takes the place of the error of the navigation, and nothing is restored.
        await assert.rejects(async () => router.load('b'), /error in the subscriber/);
        assert.strictEqual(router.isNavigating, false);
        assert.strictEqual(router.isActive('a', null), true, 'a is still the active route');

        assert.strictEqual(await router.load('b'), true, 'the next navigation');
        assert.html.textContent(host, 'b');

        await tearDown();
      });
    }

    // The router cancels what a failed navigation left behind, in the default mode right away. A page that throws
    // while it is deactivated for that must not leave the router waiting: nothing is restored then.
    for (const [how, messageMatcher] of [
      ['synchronously', /error in detaching/],
      ['asynchronously', /error in loading/],
    ] as const) {
      it(`error in loading, then ${how} in the detaching of the page being left: the router stays usable - with recovery`, async function () {
        @customElement({ name: 'a', template: 'a' })
        class A {
          public detaching(): void | Promise<void> {
            if (how === 'synchronously') throw new Error('error in detaching');
            return Promise.reject(new Error('error in detaching'));
          }
        }
        @customElement({ name: 'b', template: 'b' })
        class B {
          public loading(): void { throw new Error('error in loading'); }
        }
        @customElement({ name: 'error-page', template: 'error' })
        class ErrorPage { }

        @route({
          routes: [
            { path: 'a', component: A },
            { path: 'b', component: B },
            { path: 'error', component: ErrorPage },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const { router, host, tearDown } = await createFixture(Root, [A, B, ErrorPage]);
        await router.load('a');

        // A synchronous error of the cancellation takes the place of the error of the navigation, as it always did.
        await assert.rejects(async () => router.load('b'), messageMatcher);

        assert.strictEqual(await router.load('error'), true, 'the next navigation');
        assert.html.textContent(host, 'error');
        assert.strictEqual(router.isNavigating, false);

        await tearDown();
      });
    }

    it('error in a navigation-end subscriber: the page that the navigation-error subscriber loads is the active route - without recovery', async function () {
      @customElement({ name: 'a', template: 'a' })
      class A { }
      @customElement({ name: 'b', template: 'b' })
      class B { }
      @customElement({ name: 'error-page', template: 'error' })
      class ErrorPage { }

      @route({
        routes: [
          { path: 'a', component: A },
          { path: 'b', component: B },
          { path: 'error', component: ErrorPage },
        ]
      })
      @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { router, host, container, tearDown } = await createFixture(Root, [A, B, ErrorPage], undefined, false);
      await router.load('a');

      // The navigation to b has ended when the subscriber throws: the router is free, and the navigation to the error
      // page starts and ends inside the error event. It is not the failed navigation's to put back.
      const events = container.get(IRouterEvents);
      let thrown = false;
      events.subscribe('au:router:navigation-end', () => {
        if (thrown) return;
        thrown = true;
        throw new Error('error in the end subscriber');
      });
      const toErrorPage: (boolean | Promise<boolean>)[] = [];
      events.subscribe('au:router:navigation-error', () => {
        toErrorPage.push(router.load('error'));
      });

      await assert.rejects(async () => router.load('b'), /error in the end subscriber/);

      assert.strictEqual(await toErrorPage[0], true, 'the navigation to the error page');
      assert.html.textContent(host, 'error');
      assert.strictEqual(router.isActive('error', null), true, 'the error page is the active route');

      await tearDown();
    });

    it('error in a navigation-end subscriber: the page of the navigation stays the active route - without recovery', async function () {
      @customElement({ name: 'a', template: 'a' })
      class A { }
      @customElement({ name: 'b', template: 'b' })
      class B { }

      @route({
        routes: [
          { path: 'a', component: A },
          { path: 'b', component: B },
        ]
      })
      @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { router, host, container, tearDown } = await createFixture(Root, [A, B], undefined, false);
      await router.load('a');

      let thrown = false;
      container.get(IRouterEvents).subscribe('au:router:navigation-end', () => {
        if (thrown) return;
        thrown = true;
        throw new Error('error in the end subscriber');
      });

      // The navigation had ended when it failed: b is on screen, and nothing goes back to a.
      await assert.rejects(async () => router.load('b'), /error in the end subscriber/);
      assert.html.textContent(host, 'b');
      assert.strictEqual(router.isActive('b', null), true, 'b is the active route');

      assert.strictEqual(await router.load('a'), true, 'the next navigation');
      assert.html.textContent(host, 'a');

      await tearDown();
    });

    it('a second failure, before the navigation got to the viewports, keeps what the first one left to cancel - without recovery', async function () {
      @customElement({ name: 'a', template: 'a' })
      class A { }
      @customElement({ name: 'b', template: 'b' })
      class B {
        public loading(): void { throw new Error('error in loading'); }
      }
      @customElement({ name: 'c', template: 'c' })
      class C { }

      @route({
        routes: [
          { path: 'a', component: A },
          { path: 'b', component: B },
          { path: 'c', component: C },
        ]
      })
      @customElement({ name: 'root', template: '<au-viewport name="left"></au-viewport><au-viewport name="right"></au-viewport>' })
      class Root { }

      const { router, host, container, tearDown } = await createFixture(Root, [A, B, C], undefined, false);
      const [left, right] = Array.from(host.querySelectorAll('au-viewport'));
      await router.load({ path: 'a', viewport: 'left' });
      // The right viewport, which was empty, is left in the middle of loading b.
      await assert.rejects(async () => router.load([{ path: 'a', viewport: 'left' }, { path: 'b', viewport: 'right' }]), /error in loading/);

      let thrown = false;
      container.get(IRouterEvents).subscribe('au:router:navigation-start', () => {
        if (thrown) return;
        thrown = true;
        throw new Error('error in the start subscriber');
      });
      await assert.rejects(async () => router.load({ path: 'c', viewport: 'left' }), /error in the start subscriber/);

      assert.strictEqual(await router.load([{ path: 'a', viewport: 'left' }, { path: 'c', viewport: 'right' }]), true, 'the navigation after both failures');
      assert.html.textContent(left, 'a', 'left');
      assert.html.textContent(right, 'c', 'right');

      await tearDown();
    });

    for (const restore of [false, true]) {
      it(`error at the start of a navigation that a navigation-start subscriber asked for: the router stays usable - ${restore ? 'with recovery' : 'without recovery'}`, async function () {
        @customElement({ name: 'a', template: 'a' })
        class A { }
        @customElement({ name: 'b', template: 'b' })
        class B { }
        @customElement({ name: 'c', template: 'c' })
        class C { }

        @route({
          routes: [
            { path: 'a', component: A },
            { path: 'b', component: B },
            { path: 'c', component: C },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const { router, host, container, tearDown } = await createFixture(Root, [A, B, C], undefined, restore);
        await router.load('a');

        // The subscriber sends the navigation to b on to c, and throws when c starts.
        let starts = 0;
        const toC: (boolean | Promise<boolean>)[] = [];
        container.get(IRouterEvents).subscribe('au:router:navigation-start', () => {
          if (++starts === 1) toC.push(router.load('c'));
          else if (starts === 2) throw new Error('error in the start subscriber');
        });

        void router.load('b');
        await assert.rejects(async () => toC[0], /error in the start subscriber/);
        await settled(router);

        assert.strictEqual(router.isNavigating, false);
        assert.strictEqual(await router.load('c'), true, 'the next navigation');
        assert.html.textContent(host, 'c');

        await tearDown();
      });
    }

    for (const restore of [false, true]) {
      it(`error in a navigation-end subscriber, and another navigation has run by the time the error is handled: it is left alone - ${restore ? 'with recovery' : 'without recovery'}`, async function () {
        @customElement({ name: 'a', template: 'a' })
        class A { }
        @customElement({ name: 'b', template: 'b' })
        class B { }
        @customElement({ name: 'c', template: 'c' })
        class C { }

        @route({
          routes: [
            { path: 'a', component: A },
            { path: 'b', component: B },
            { path: 'c', component: C },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const { router, host, container, tearDown } = await createFixture(Root, [A, B, C], undefined, restore);
        await router.load('a');

        // The navigation to b has ended and the router is idle when the subscriber throws. The navigation to c is
        // asked for in a microtask that comes before the one in which the router handles the error.
        let thrown = false;
        const toC: Promise<boolean>[] = [];
        container.get(IRouterEvents).subscribe('au:router:navigation-end', () => {
          if (thrown) return;
          thrown = true;
          toC.push(Promise.resolve().then(async () => router.load('c')));
          throw new Error('error in the end subscriber');
        });

        await assert.rejects(async () => router.load('b'), /error in the end subscriber/);

        assert.strictEqual(await toC[0], true, 'the navigation that came in between');
        await settled(router);
        // Nothing is cancelled and nothing is restored on top of it.
        assert.html.textContent(host, 'c');
        assert.strictEqual(router.isActive('c', null), true, 'c is the active route');
        assert.strictEqual(router.isNavigating, false);

        assert.strictEqual(await router.load('a'), true, 'the next navigation');
        assert.html.textContent(host, 'a');

        await tearDown();
      });
    }

    it('error in the restore, and in a navigation-error subscriber for it: the router goes on from the page before - with recovery', async function () {
      let attached = 0;
      @customElement({ name: 'a', template: 'a' })
      class A {
        // The second time is the restore after the failure of b. It fails late, so that this page has to be
        // deactivated again, which takes a moment.
        public attaching(): void { if (++attached === 2) throw new Error('error in the restore'); }
        public detaching(): Promise<void> { return Promise.resolve(); }
      }
      @customElement({ name: 'b', template: 'b' })
      class B {
        public loading(): void { throw new Error('error in loading'); }
      }
      @customElement({ name: 'c', template: 'c' })
      class C { }

      @route({
        routes: [
          { path: 'a', component: A },
          { path: 'b', component: B },
          { path: 'c', component: C },
        ]
      })
      @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { router, host, container, tearDown } = await createFixture(Root, [A, B, C]);
      await router.load('a');

      container.get(IRouterEvents).subscribe('au:router:navigation-error', event => {
        if (String(event.error).includes('error in the restore')) throw new Error('error in the subscriber');
      });

      await assert.rejects(async () => router.load('b'), /error in loading/);
      await settled(router);

      assert.strictEqual(router.isNavigating, false);
      assert.strictEqual(await router.load('c'), true, 'the next navigation');
      assert.html.textContent(host, 'c');

      await tearDown();
    });

    it('a guard refuses, and the page that has to go again fails to deactivate: the load resolves to false and the router stays usable', async function () {
      // The guard is that of the default child page, which is asked when its parent page is already in the viewport.
      let rejected = false;
      @customElement({ name: 'child', template: 'child' })
      class Child {
        public canLoad(): boolean { return false; }
      }
      @route({ routes: [{ path: '', component: Child }] })
      @customElement({ name: 'parent', template: 'parent <au-viewport></au-viewport>' })
      class Parent {
        public detaching(): void | Promise<void> {
          if (rejected) return;
          rejected = true;
          return Promise.reject(new Error('error in detaching'));
        }
      }
      @customElement({ name: 'a', template: 'a' })
      class A { }

      @route({
        routes: [
          { path: 'a', component: A },
          { path: 'parent', component: Parent },
        ]
      })
      @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { router, host, tearDown } = await createFixture(Root, [A, Parent, Child]);
      await router.load('a');

      assert.strictEqual(await router.load('parent'), false, 'the navigation that the guard refuses');
      assert.strictEqual(rejected, true, 'the parent page was asked to detach');
      await settled(router);

      assert.strictEqual(router.isNavigating, false);
      assert.strictEqual(await router.load('a'), true, 'the next navigation');
      assert.html.textContent(host, 'a');

      await tearDown();
    });

    it('error in a navigation-end subscriber: the navigation of the navigation-error subscriber comes after the restore - with recovery', async function () {
      @customElement({ name: 'a', template: 'a' })
      class A { }
      @customElement({ name: 'b', template: 'b' })
      class B { }
      @customElement({ name: 'error-page', template: 'error' })
      class ErrorPage { }

      @route({
        routes: [
          { path: 'a', component: A },
          { path: 'b', component: B },
          { path: 'error', component: ErrorPage },
        ]
      })
      @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { router, host, container, tearDown } = await createFixture(Root, [A, B, ErrorPage]);
      await router.load('a');

      const events = container.get(IRouterEvents);
      let thrown = false;
      events.subscribe('au:router:navigation-end', () => {
        if (thrown) return;
        thrown = true;
        throw new Error('error in the end subscriber');
      });
      const navigating: boolean[] = [];
      const toErrorPage: (boolean | Promise<boolean>)[] = [];
      events.subscribe('au:router:navigation-error', () => {
        navigating.push(router.isNavigating);
        toErrorPage.push(router.load('error'));
      });

      await assert.rejects(async () => router.load('b'), /error in the end subscriber/);

      assert.deepStrictEqual(navigating, [true], 'the router is busy while the error event is published');
      assert.strictEqual(await toErrorPage[0], true, 'the navigation to the error page');
      assert.html.textContent(host, 'error');
      assert.strictEqual(router.isActive('error', null), true, 'the error page is the active route');

      await tearDown();
    });

    // This one passes without the fix as well. It is here for the path that such a navigation takes now: it waits for
    // the end of the error event and is then started by the router.
    it('the navigation of a navigation-error subscriber that fails as it starts rejects - without recovery', async function () {
      @customElement({ name: 'a', template: 'a' })
      class A { }
      @customElement({ name: 'b', template: 'b' })
      class B {
        public loading(): void { throw new Error('error in loading'); }
      }
      @customElement({ name: 'error-page', template: 'error' })
      class ErrorPage { }

      @route({
        routes: [
          { path: 'a', component: A },
          { path: 'b', component: B },
          { path: 'error', component: ErrorPage },
        ]
      })
      @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { router, host, container, tearDown } = await createFixture(Root, [A, B, ErrorPage], undefined, false);
      await router.load('a');

      const events = container.get(IRouterEvents);
      const toErrorPage: (boolean | Promise<boolean>)[] = [];
      events.subscribe('au:router:navigation-error', () => {
        if (toErrorPage.length === 0) toErrorPage.push(router.load('error'));
      });
      let starts = 0;
      events.subscribe('au:router:navigation-start', () => {
        // The first start is that of the navigation to b, the second that of the navigation to the error page.
        if (++starts === 2) throw new Error('error in the start subscriber');
      });

      await assert.rejects(async () => router.load('b'), /error in loading/);
      await assert.rejects(async () => toErrorPage[0], /error in the start subscriber/);

      assert.strictEqual(await router.load('error'), true, 'the next navigation');
      assert.html.textContent(host, 'error');

      await tearDown();
    });

    it('a navigation that waited for a failed one and fails as well: the page that is shown is restored - with recovery', async function () {
      let entered!: () => void;
      let fail!: (err: Error) => void;
      const loadingB = new Promise<void>(resolve => { entered = resolve; });
      const failure = new Promise<void>((_resolve, reject) => { fail = reject; });
      let visits = 0;

      @customElement({ name: 'a', template: 'a' })
      class A { }
      @customElement({ name: 'b', template: 'b' })
      class B {
        // Only the first visit fails: a restore of this page would show it.
        public loading(): void | Promise<void> {
          if (visits++ > 0) return;
          entered();
          return failure;
        }
      }
      @customElement({ name: 'c', template: 'c' })
      class C {
        public loading(): void { throw new Error('error in the loading of c'); }
      }

      @route({
        routes: [
          { path: 'a', component: A },
          { path: 'b', component: B },
          { path: 'c', component: C },
        ]
      })
      @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
      class Root { }

      const { router, host, tearDown } = await createFixture(Root, [A, B, C]);
      await router.load('a');

      const toB = router.load('b');
      await loadingB;
      const toC = router.load('c');
      fail(new Error('error in the loading of b'));

      await assert.rejects(async () => toB, /error in the loading of b/);
      await assert.rejects(async () => toC, /error in the loading of c/);
      await settled(router);

      assert.html.textContent(host, 'a');
      assert.strictEqual(router.isActive('a', null), true, 'a is the active route');

      await tearDown();
    });

    // A string that is only a query or only a fragment stands for the page that is shown when its navigation starts.
    // After a failure, that is the page from before it, also for a navigation that had to wait until the failure was
    // handled.
    for (const restore of [false, true]) {
      const mode = restore ? 'with recovery' : 'without recovery';

      it(`a query for the page that is shown, from the navigation-error subscriber, gets the page from before the failure - ${mode}`, async function () {
        let loads = 0;
        @customElement({ name: 'a', template: 'a' })
        class A {
          public loading(): void { loads++; }
        }
        @customElement({ name: 'b', template: 'b' })
        class B {
          public loading(): void { throw new Error('error in loading'); }
        }

        @route({
          routes: [
            { path: 'a', component: A },
            { path: 'b', component: B },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const { router, host, container, tearDown } = await createFixture(Root, [A, B], undefined, restore);
        // Resolved before the navigations: it follows them from then on.
        const current = container.get(ICurrentRoute);
        await router.load('a');

        const toQuery: (boolean | Promise<boolean>)[] = [];
        container.get(IRouterEvents).subscribe('au:router:navigation-error', () => {
          toQuery.push(router.load('?page=2'));
        });

        await assert.rejects(async () => router.load('b'), /error in loading/);
        assert.strictEqual(await toQuery[0], true, 'the navigation of the subscriber');

        assert.html.textContent(host, 'a');
        assert.strictEqual(current.url, 'a?page=2');
        // With recovery the restore has loaded a again, and the query keeps that page. Without it, the page that the
        // failed navigation was leaving goes when the next navigation starts, so the query shows a new one.
        assert.strictEqual(loads, 2, 'a is loaded for the first navigation and once more after the failure');

        await tearDown();
      });

      it(`a fragment for the page that is shown, asked for while another navigation fails, gets the page from before the failure - ${mode}`, async function () {
        // The loading hook of b waits, so that the fragment is asked for while b is still loading, and then throws.
        let entered!: () => void;
        let fail!: (err: Error) => void;
        const loadingB = new Promise<void>(resolve => { entered = resolve; });
        const failure = new Promise<void>((_resolve, reject) => { fail = reject; });

        @customElement({ name: 'a', template: 'a' })
        class A { }
        @customElement({ name: 'b', template: 'b' })
        class B {
          public loading(): Promise<void> { entered(); return failure; }
        }

        @route({
          routes: [
            { path: 'a', component: A },
            { path: 'b', component: B },
          ]
        })
        @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
        class Root { }

        const { router, host, container, tearDown } = await createFixture(Root, [A, B], undefined, restore);
        // Resolved before the navigations: it follows them from then on.
        const current = container.get(ICurrentRoute);
        await router.load('a');

        const toB = router.load('b');
        await loadingB;
        const toFragment = router.load('#notes');
        fail(new Error('error in loading'));

        await assert.rejects(async () => toB, /error in loading/);
        assert.strictEqual(await toFragment, true, 'the navigation that was asked for meanwhile');
        assert.html.textContent(host, 'a');
        assert.strictEqual(current.url, 'a#notes');

        await tearDown();
      });
    }
  });

  describe('navigation that is replaced before it runs', function () {
    // The promise of such a navigation resolves to false, like that of a navigation that a guard refuses.
    function pages(loading: { a?: () => void; b?: () => void | Promise<void> } = {}) {
      @customElement({ name: 'a', template: 'a' })
      class A {
        public loading(): void { loading.a?.(); }
      }
      @customElement({ name: 'b', template: 'b' })
      class B {
        public loading(): void | Promise<void> { return loading.b?.(); }
      }
      @customElement({ name: 'c', template: 'c' })
      class C { }
      @customElement({ name: 'd', template: 'd' })
      class D { }

      @route({
        routes: [
          { path: ['', 'a'], component: A },
          { path: 'b', component: B },
          { path: 'c', component: C },
          { path: 'd', component: D },
        ]
      })
      @customElement({ name: 'root', template: '<au-viewport></au-viewport>' })
      class Root { }

      return { Root, A, B, C, D };
    }

    it('resolves to false when another navigation is asked for while it waits', async function () {
      let entered!: () => void;
      let release!: () => void;
      const loadingB = new Promise<void>(resolve => { entered = resolve; });
      const { Root, A, B, C, D } = pages({ b: () => new Promise<void>(resolve => { release = resolve; entered(); }) });

      const { router, host, tearDown } = await createFixture(Root, [A, B, C, D]);

      const toB = router.load('b');
      await loadingB;
      const toC = router.load('c');
      const toD = router.load('d');
      release();

      assert.deepStrictEqual(await Promise.all([toB, toC, toD]), [true, false, true]);
      assert.html.textContent(host, 'd');

      await tearDown();
    });

    it('resolves to false when a subscriber of its start event navigates elsewhere', async function () {
      const { Root, A, B, C, D } = pages();
      const { router, host, container, tearDown } = await createFixture(Root, [A, B, C, D]);

      const toC: (boolean | Promise<boolean>)[] = [];
      container.get(IRouterEvents).subscribe('au:router:navigation-start', () => {
        if (toC.length === 0) toC.push(router.load('c'));
      });

      assert.strictEqual(await router.load('d'), false, 'the navigation that was given up');
      assert.strictEqual(await toC[0], true, 'the navigation of the subscriber');
      assert.html.textContent(host, 'c');

      await tearDown();
    });

    it('lets the application start when a subscriber of the first start event navigates elsewhere', async function () {
      const { Root, A, B, C, D } = pages();
      let redirected = false;
      const redirect = AppTask.creating(IContainer, container => {
        container.get(IRouterEvents).subscribe('au:router:navigation-start', () => {
          if (redirected) return;
          redirected = true;
          void container.get(IRouter).load('c');
        });
      });

      // The fixture awaits the start of the application, which awaits the first navigation.
      const { host, router, tearDown } = await createFixture(Root, [A, B, C, D, redirect]);
      await settled(router);

      assert.html.textContent(host, 'c');

      await tearDown();
    });

    for (const restore of [false, true]) {
      it(`resolves to false when a failure is being handled and another navigation is asked for - ${restore ? 'with recovery' : 'without recovery'}`, async function () {
        const { Root, A, B, C, D } = pages({ b: () => { throw new Error('error in loading'); } });

        const { router, host, container, tearDown } = await createFixture(Root, [A, B, C, D], undefined, restore);

        // Two subscribers of the error event, each with a page of its own to show.
        const events = container.get(IRouterEvents);
        const asked: (boolean | Promise<boolean>)[] = [];
        events.subscribe('au:router:navigation-error', () => { asked.push(router.load('c')); });
        events.subscribe('au:router:navigation-error', () => { asked.push(router.load('d')); });

        await assert.rejects(async () => router.load('b'), /error in loading/);

        assert.deepStrictEqual(await Promise.all(asked), [false, true]);
        assert.html.textContent(host, 'd');

        await tearDown();
      });
    }

    it('resolves to false when the page that is restored after a failure asks for a navigation of its own', async function () {
      // The restore creates the page again that the failed navigation had unloaded. This time it sends the user on,
      // and it does so while the restore is being started: before the router puts the navigation of the subscriber back.
      const toD: (boolean | Promise<boolean>)[] = [];
      let failed = false;
      const { Root, A, B, C, D } = pages({
        a: () => { if (failed) toD.push(router.load('d')); },
        b: () => { failed = true; throw new Error('error in loading'); },
      });

      const { router, host, container, tearDown } = await createFixture(Root, [A, B, C, D]);

      const toC: (boolean | Promise<boolean>)[] = [];
      container.get(IRouterEvents).subscribe('au:router:navigation-error', () => {
        if (toC.length === 0) toC.push(router.load('c'));
      });

      await assert.rejects(async () => router.load('b'), /error in loading/);

      assert.strictEqual(await toC[0], false, 'the navigation of the subscriber, which was asked for first');
      assert.strictEqual(await toD[0], true, 'the navigation of the restored page');
      assert.html.textContent(host, 'd');

      await tearDown();
    });
  });

  describe('unconfigured route', function () {
    for (const { name, routes, withInitialLoad } of [
      {
        name: 'without empty route',
        routes(...[A, B]: Constructable[]) {
          return [
            { path: 'a', component: A },
            { path: 'b', component: B },
          ];
        },
        withInitialLoad: false,
      },
      {
        name: 'with empty route',
        routes(...[A, B]: Constructable[]) {
          return [
            { path: ['', 'a'], component: A },
            { path: 'b', component: B },
          ];
        },
        withInitialLoad: true,
      },
      {
        name: 'with empty route - explicit redirect',
        routes(...[A, B]: Constructable[]) {
          return [
            { path: '', redirectTo: 'a' },
            { path: 'a', component: A },
            { path: 'b', component: B },
          ];
        },
        withInitialLoad: true,
      },
    ] as { name: string; routes: (...types: Constructable[]) => Routeable[]; withInitialLoad: boolean }[]) {
      it(`without fallback - single viewport - ${name}`, async function () {
        const ticks = 0;
        const hookSpec = HookSpecs.create(ticks);
        @customElement({ name: 'a', template: null })
        class A extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'b', template: null })
        class B extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({ routes: routes(A, B) })
        @customElement({ name: 'root', template: vp(1) })
        class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        const { router, mgr, tearDown } = await createFixture(Root, [A, B]/* , LogLevel.trace */);

        let phase = 'start';
        verifyInvocationsEqual(
          mgr.fullNotifyHistory,
          [
            ...$(phase, 'root', ticks, 'binding', 'bound', 'attaching', 'attached'),
            ...(withInitialLoad ? $(phase, 'a', ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached') : [])
          ]
        );

        // phase 1: load unconfigured
        phase = 'phase1';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await assert.rejects(() => router.load('unconfigured'), /AUR3401.+unconfigured/);
        verifyInvocationsEqual(mgr.fullNotifyHistory, []);

        // phase 2: load configured
        mgr.fullNotifyHistory.length = 0;
        phase = 'phase2';
        mgr.setPrefix(phase);
        await router.load('b');
        verifyInvocationsEqual(mgr.fullNotifyHistory,
          withInitialLoad
            ? [
              ...$(phase, 'a', ticks, 'canUnload'),
              ...$(phase, 'b', ticks, 'canLoad'),
              ...$(phase, 'a', ticks, 'unloading'),
              ...$(phase, 'b', ticks, 'loading'),
              ...$(phase, 'a', ticks, 'detaching', 'unbinding', 'dispose'),
              ...$(phase, 'b', ticks, 'binding', 'bound', 'attaching', 'attached'),
            ]
            : [...$(phase, 'b', ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached')]
        );

        // phase 3: load unconfigured1/unconfigured2
        phase = 'phase3';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await assert.rejects(() => router.load('unconfigured1/unconfigured2'), /AUR3401.+unconfigured1/);
        verifyInvocationsEqual(mgr.fullNotifyHistory, []);

        // phase 4: load configured
        phase = 'phase4';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('a');
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'b', ticks, 'canUnload'),
          ...$(phase, 'a', ticks, 'canLoad'),
          ...$(phase, 'b', ticks, 'unloading'),
          ...$(phase, 'a', ticks, 'loading'),
          ...$(phase, 'b', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'a', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // phase 5: load unconfigured/configured
        phase = 'phase5';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await assert.rejects(() => router.load('unconfigured/b'), /AUR3401.+unconfigured/);
        verifyInvocationsEqual(mgr.fullNotifyHistory, []);

        // phase 6: load configured
        phase = 'phase6';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('b');
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'a', ticks, 'canUnload'),
          ...$(phase, 'b', ticks, 'canLoad'),
          ...$(phase, 'a', ticks, 'unloading'),
          ...$(phase, 'b', ticks, 'loading'),
          ...$(phase, 'a', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'b', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // stop
        mgr.fullNotifyHistory.length = 0;
        phase = 'stop';
        await tearDown();
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['b', 'root'], ticks, 'detaching'),
          ...$(phase, ['b', 'root'], ticks, 'unbinding'),
          ...$(phase, ['root', 'b'], ticks, 'dispose'),
        ]);
        mgr.$dispose();
      });

      it(`with fallback - single viewport - ${name}`, async function () {
        const ticks = 0;
        const hookSpec = HookSpecs.create(ticks);
        @customElement({ name: 'a', template: null })
        class A extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'b', template: null })
        class B extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'c', template: null })
        class C extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({ routes: [...routes(A, B), { path: 'c', component: C }], fallback: 'c' })
        @customElement({ name: 'root', template: vp(1) })
        class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        const { router, mgr, tearDown } = await createFixture(Root, [A, B, C]/* , LogLevel.trace */);

        let phase = 'start';
        verifyInvocationsEqual(
          mgr.fullNotifyHistory,
          [
            ...$(phase, 'root', ticks, 'binding', 'bound', 'attaching', 'attached'),
            ...(withInitialLoad ? $(phase, 'a', ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached') : [])
          ]
        );

        // phase 1: load unconfigured
        phase = 'phase1';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('unconfigured');
        verifyInvocationsEqual(mgr.fullNotifyHistory,
          withInitialLoad
            ? [
              ...$(phase, 'a', ticks, 'canUnload'),
              ...$(phase, 'c', ticks, 'canLoad'),
              ...$(phase, 'a', ticks, 'unloading'),
              ...$(phase, 'c', ticks, 'loading'),
              ...$(phase, 'a', ticks, 'detaching', 'unbinding', 'dispose'),
              ...$(phase, 'c', ticks, 'binding', 'bound', 'attaching', 'attached'),
            ]
            : [...$(phase, 'c', ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached')]);

        // phase 2: load configured
        mgr.fullNotifyHistory.length = 0;
        phase = 'phase2';
        mgr.setPrefix(phase);
        await router.load('b');
        verifyInvocationsEqual(mgr.fullNotifyHistory,
          [
            ...$(phase, 'c', ticks, 'canUnload'),
            ...$(phase, 'b', ticks, 'canLoad'),
            ...$(phase, 'c', ticks, 'unloading'),
            ...$(phase, 'b', ticks, 'loading'),
            ...$(phase, 'c', ticks, 'detaching', 'unbinding', 'dispose'),
            ...$(phase, 'b', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ]);

        // phase 3: load unconfigured1/unconfigured2
        phase = 'phase3';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('unconfigured1/unconfigured2'); // unconfigured2 will be discarded.
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'b', ticks, 'canUnload'),
          ...$(phase, 'c', ticks, 'canLoad'),
          ...$(phase, 'b', ticks, 'unloading'),
          ...$(phase, 'c', ticks, 'loading'),
          ...$(phase, 'b', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'c', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // phase 4: load configured
        phase = 'phase4';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('a');
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'c', ticks, 'canUnload'),
          ...$(phase, 'a', ticks, 'canLoad'),
          ...$(phase, 'c', ticks, 'unloading'),
          ...$(phase, 'a', ticks, 'loading'),
          ...$(phase, 'c', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'a', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // phase 5: load unconfigured/configured
        phase = 'phase5';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('unconfigured/b'); // the configured 'b' doesn't matter due to fail-fast strategy
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'a', ticks, 'canUnload'),
          ...$(phase, 'c', ticks, 'canLoad'),
          ...$(phase, 'a', ticks, 'unloading'),
          ...$(phase, 'c', ticks, 'loading'),
          ...$(phase, 'a', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'c', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // phase 6: load configured
        phase = 'phase6';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('b');
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'c', ticks, 'canUnload'),
          ...$(phase, 'b', ticks, 'canLoad'),
          ...$(phase, 'c', ticks, 'unloading'),
          ...$(phase, 'b', ticks, 'loading'),
          ...$(phase, 'c', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'b', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // stop
        mgr.fullNotifyHistory.length = 0;
        phase = 'stop';
        try {
          await tearDown();
        } catch (e) {
          console.log('caught post stop', e);
        }
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['b', 'root'], ticks, 'detaching'),
          ...$(phase, ['b', 'root'], ticks, 'unbinding'),
          ...$(phase, ['root', 'b'], ticks, 'dispose'),
        ]);
        mgr.$dispose();
      });
    }

    it(`without fallback - sibling viewport`, async function () {
      const ticks = 0;
      const hookSpec = HookSpecs.create(ticks);
      @customElement({ name: 's1', template: null })
      class S1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 's2', template: null })
      class S2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          { path: 's1', component: S1 },
          { path: 's2', component: S2 },
        ]
      })
      @customElement({ name: 'root', template: vp(2) })
      class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      const { router, mgr, tearDown } = await createFixture(Root, [S1, S2]/* , LogLevel.trace */);

      let phase = 'start';
      verifyInvocationsEqual(
        mgr.fullNotifyHistory,
        [...$(phase, 'root', ticks, 'binding', 'bound', 'attaching', 'attached')],
      );

      // phase 1: load unconfigured
      phase = 'phase1';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      // An object names a route by its id. No route has the id 'unconfigured', so the call fails before a navigation
      // starts, and no hook is called.
      await assert.rejects(async () => router.load([{ component: 's1', viewport: '$1' }, { component: 'unconfigured', viewport: '$2' }]), /AUR3405.+unconfigured/);
      verifyInvocationsEqual(mgr.fullNotifyHistory, []);

      // phase 2: load configured
      mgr.fullNotifyHistory.length = 0;
      phase = 'phase2';
      mgr.setPrefix(phase);
      await assert.rejects(async () => router.load([{ component: 's1', viewport: '$1' }, { component: 's2', viewport: '$2' }]), /AUR3174/);
      verifyInvocationsEqual(mgr.fullNotifyHistory, []);

      // stop
      mgr.fullNotifyHistory.length = 0;
      phase = 'stop';
      await tearDown();
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['root'], ticks, 'detaching'),
        ...$(phase, ['root'], ticks, 'unbinding'),
        ...$(phase, ['root'], ticks, 'dispose'),
      ]);
      mgr.$dispose();
    });

    it(`with fallback - single-level parent/child viewport`, async function () {
      const ticks = 0;
      const hookSpec = HookSpecs.create(ticks);
      @customElement({ name: 'c1', template: null })
      class C1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'c2', template: null })
      class C2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          { path: 'c1', component: C1 },
          { path: 'c2', component: C2 },
        ],
        fallback: 'c2'
      })
      @customElement({ name: 'p', template: vp(1) })
      class P extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          {
            path: 'p',
            component: P
          }
        ]
      })
      @customElement({ name: 'root', template: vp(1) })
      class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      const { router, mgr, tearDown } = await createFixture(Root, [C1, C2, P]/* , LogLevel.trace */);

      let phase = 'start';
      verifyInvocationsEqual(
        mgr.fullNotifyHistory,
        [...$(phase, 'root', ticks, 'binding', 'bound', 'attaching', 'attached')],
      );

      // phase 1: load unconfigured
      phase = 'phase1';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      await router.load('p/unconfigured');
      verifyInvocationsEqual(
        mgr.fullNotifyHistory,
        [...$(phase, ['p', 'c2'], ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached')]
      );

      // phase 2: load configured
      mgr.fullNotifyHistory.length = 0;
      phase = 'phase2';
      mgr.setPrefix(phase);
      await router.load('p/c1');
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, 'c2', ticks, 'canUnload'),
        ...$(phase, 'c1', ticks, 'canLoad'),
        ...$(phase, 'c2', ticks, 'unloading'),
        ...$(phase, 'c1', ticks, 'loading'),
        ...$(phase, 'c2', ticks, 'detaching', 'unbinding', 'dispose'),
        ...$(phase, 'c1', ticks, 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // phase 3: load unconfigured1/unconfigured2
      mgr.fullNotifyHistory.length = 0;
      phase = 'phase3';
      mgr.setPrefix(phase);
      await router.load('p/unconfigured1/unconfigured2');
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, 'c1', ticks, 'canUnload'),
        ...$(phase, 'c2', ticks, 'canLoad'),
        ...$(phase, 'c1', ticks, 'unloading'),
        ...$(phase, 'c2', ticks, 'loading'),
        ...$(phase, 'c1', ticks, 'detaching', 'unbinding', 'dispose'),
        ...$(phase, 'c2', ticks, 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // phase 3: load configured
      mgr.fullNotifyHistory.length = 0;
      phase = 'phase2';
      mgr.setPrefix(phase);
      await router.load('p/c1');
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, 'c2', ticks, 'canUnload'),
        ...$(phase, 'c1', ticks, 'canLoad'),
        ...$(phase, 'c2', ticks, 'unloading'),
        ...$(phase, 'c1', ticks, 'loading'),
        ...$(phase, 'c2', ticks, 'detaching', 'unbinding', 'dispose'),
        ...$(phase, 'c1', ticks, 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // stop
      mgr.fullNotifyHistory.length = 0;
      phase = 'stop';
      await tearDown();
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['c1', 'p', 'root'], ticks, 'detaching'),
        ...$(phase, ['c1', 'p', 'root'], ticks, 'unbinding'),
        ...$(phase, ['root', 'p', 'c1'], ticks, 'dispose'),
      ]);
      mgr.$dispose();
    });

    it(`with fallback - multi-level parent/child viewport`, async function () {
      const ticks = 0;
      const hookSpec = HookSpecs.create(ticks);
      @customElement({ name: 'gc11', template: null })
      class GC11 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'gc12', template: null })
      class GC12 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'gc21', template: null })
      class GC21 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'gc22', template: null })
      class GC22 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          { path: 'gc11', component: GC11 },
          { path: 'gc12', component: GC12 },
        ],
        fallback: 'gc11'
      })
      @customElement({ name: 'c1', template: vp(1) })
      class C1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          { path: 'gc21', component: GC21 },
          { path: 'gc22', component: GC22 },
        ],
        fallback: 'gc22'
      })
      @customElement({ name: 'c2', template: vp(1) })
      class C2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          { path: 'c1', component: C1 },
          { path: 'c2', component: C2 },
        ],
        fallback: 'c2'
      })
      @customElement({ name: 'p', template: vp(1) })
      class P extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          {
            path: 'p',
            component: P
          }
        ]
      })
      @customElement({ name: 'root', template: vp(1) })
      class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      const { router, mgr, tearDown } = await createFixture(Root, [GC11, GC12, GC21, GC22, C1, C2, P]/* , LogLevel.trace */);

      let phase = 'start';
      verifyInvocationsEqual(
        mgr.fullNotifyHistory,
        [...$(phase, 'root', ticks, 'binding', 'bound', 'attaching', 'attached')],
      );

      // phase 1: load unconfigured
      phase = 'phase1';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      await router.load('p/unconfigured');
      verifyInvocationsEqual(
        mgr.fullNotifyHistory,
        [...$(phase, ['p', 'c2'], ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached')]
      );

      // phase 2: load configured1/unconfigured
      mgr.fullNotifyHistory.length = 0;
      phase = 'phase2';
      mgr.setPrefix(phase);
      await router.load('p/c1/unconfigured');
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, 'c2', ticks, 'canUnload'),
        ...$(phase, 'c1', ticks, 'canLoad'),
        ...$(phase, 'c2', ticks, 'unloading'),
        ...$(phase, 'c1', ticks, 'loading'),
        ...$(phase, 'c2', ticks, 'detaching', 'unbinding', 'dispose'),
        ...$(phase, 'c1', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ...$(phase, 'gc11', ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // phase 3: load configured1/configured
      mgr.fullNotifyHistory.length = 0;
      phase = 'phase3';
      mgr.setPrefix(phase);
      await router.load('p/c1/gc12');
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['gc11', 'c1'], ticks, 'canUnload'), // it is strange here that c1.unloading is being called. TODO(sayan): fix
        ...$(phase, 'gc12', ticks, 'canLoad'),
        ...$(phase, 'gc11', ticks, 'unloading'),
        ...$(phase, 'gc12', ticks, 'loading'),
        ...$(phase, 'gc11', ticks, 'detaching', 'unbinding', 'dispose'),
        ...$(phase, 'gc12', ticks, 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // phase 4: load configured2/unconfigured
      mgr.fullNotifyHistory.length = 0;
      phase = 'phase4';
      mgr.setPrefix(phase);
      await router.load('p/c2/unconfigured');
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['gc12', 'c1'], ticks, 'canUnload'),
        ...$(phase, 'c2', ticks, 'canLoad'),
        ...$(phase, ['gc12', 'c1'], ticks, 'unloading'),
        ...$(phase, 'c2', ticks, 'loading'),
        ...$(phase, ['gc12', 'c1'], ticks, 'detaching'),
        ...$(phase, ['gc12', 'c1'], ticks, 'unbinding'),
        ...$(phase, ['c1', 'gc12'], ticks, 'dispose'),
        ...$(phase, 'c2', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ...$(phase, 'gc22', ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // phase 5: load configured2/configured
      mgr.fullNotifyHistory.length = 0;
      phase = 'phase5';
      mgr.setPrefix(phase);
      await router.load('p/c2/gc21');
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['gc22', 'c2'], ticks, 'canUnload'),
        ...$(phase, 'gc21', ticks, 'canLoad'),
        ...$(phase, 'gc22', ticks, 'unloading'),
        ...$(phase, 'gc21', ticks, 'loading'),
        ...$(phase, 'gc22', ticks, 'detaching', 'unbinding', 'dispose'),
        ...$(phase, 'gc21', ticks, 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // stop
      mgr.fullNotifyHistory.length = 0;
      phase = 'stop';
      await tearDown();
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['gc21', 'c2', 'p', 'root'], ticks, 'detaching'),
        ...$(phase, ['gc21', 'c2', 'p', 'root'], ticks, 'unbinding'),
        ...$(phase, ['root', 'p', 'c2', 'gc21'], ticks, 'dispose'),
      ]);
      mgr.$dispose();
    });

    it(`with fallback - sibling viewport`, async function () {
      const ticks = 0;
      const hookSpec = HookSpecs.create(ticks);
      @customElement({ name: 's1', template: null })
      class S1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 's2', template: null })
      class S2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 's3', template: null })
      class S3 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          { path: 's1', component: S1 },
          { path: 's2', component: S2 },
          { path: 's3', component: S3 },
        ],
        fallback: 's2',
      })
      @customElement({ name: 'root', template: vp(2) })
      class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      const { router, mgr, tearDown } = await createFixture(Root, [S1, S2, S3]/* , LogLevel.trace */);

      let phase = 'start';
      verifyInvocationsEqual(
        mgr.fullNotifyHistory,
        [...$(phase, 'root', ticks, 'binding', 'bound', 'attaching', 'attached')],
      );

      // phase 1: load configured+unconfigured
      phase = 'phase1';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      // A fallback answers for a path that matches no route; an object sends such a path to a viewport as { path, viewport }.
      await router.load([{ component: 's1', viewport: '$0' }, { path: 'unconfigured', viewport: '$1' }]);
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['s1', 's2'], ticks, 'canLoad'),
        ...$(phase, ['s1', 's2'], ticks, 'loading'),
        ...$(phase, ['s1', 's2'], ticks, 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // phase 2: load unconfigured+configured
      phase = 'phase2';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      await router.load([{ path: 'unconfigured', viewport: '$0' }, { component: 's1', viewport: '$1' }]);
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['s1', 's2'], ticks, 'canUnload'),
        ...$(phase, ['s2', 's1'], ticks, 'canLoad'),
        ...$(phase, ['s1', 's2'], ticks, 'unloading'),
        ...$(phase, ['s2', 's1'], ticks, 'loading'),
        ...$(phase, 's1', ticks, 'detaching', 'unbinding', 'dispose'),
        ...$(phase, 's2', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ...$(phase, 's2', ticks, 'detaching', 'unbinding', 'dispose'),
        ...$(phase, 's1', ticks, 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // phase 3: load configured+configured
      phase = 'phase3';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      await router.load([{ component: 's3', viewport: '$0' }, { component: 's2', viewport: '$1' }]);
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['s2', 's1'], ticks, 'canUnload'),
        ...$(phase, ['s3', 's2'], ticks, 'canLoad'),
        ...$(phase, ['s2', 's1'], ticks, 'unloading'),
        ...$(phase, ['s3', 's2'], ticks, 'loading'),
        ...$(phase, 's2', ticks, 'detaching', 'unbinding', 'dispose'),
        ...$(phase, 's3', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ...$(phase, 's1', ticks, 'detaching', 'unbinding', 'dispose'),
        ...$(phase, 's2', ticks, 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // stop
      mgr.fullNotifyHistory.length = 0;
      phase = 'stop';
      await tearDown();
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['s3', 's2', 'root'], ticks, 'detaching'),
        ...$(phase, ['s3', 's2', 'root'], ticks, 'unbinding'),
        ...$(phase, ['root', 's3', 's2'], ticks, 'dispose'),
      ]);
      mgr.$dispose();
    });

    it(`with fallback - sibling + parent/child viewport`, async function () {
      const ticks = 0;
      const hookSpec = HookSpecs.create(ticks);
      @customElement({ name: 'gc11', template: null })
      class GC11 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'gc12', template: null })
      class GC12 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'gc21', template: null })
      class GC21 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
      @customElement({ name: 'gc22', template: null })
      class GC22 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          { path: 'gc11', component: GC11 },
          { path: 'gc12', component: GC12 },
        ],
        fallback: 'gc11'
      })
      @customElement({ name: 'c1', template: vp(1) })
      class C1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          { path: 'gc21', component: GC21 },
          { path: 'gc22', component: GC22 },
        ],
        fallback: 'gc22'
      })
      @customElement({ name: 'c2', template: vp(1) })
      class C2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @route({
        routes: [
          { path: 'c1', component: C1 },
          { path: 'c2', component: C2 },
        ],
      })
      @customElement({ name: 'root', template: vp(2) })
      class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      const { router, mgr, tearDown } = await createFixture(Root, [C1, C2, GC11, GC12, GC21, GC22]/* , LogLevel.trace */);

      let phase = 'start';
      verifyInvocationsEqual(
        mgr.fullNotifyHistory,
        [...$(phase, 'root', ticks, 'binding', 'bound', 'attaching', 'attached')],
      );

      // phase 1
      phase = 'phase1';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      await router.load(['c1/gc12', 'c2/unconfigured']);
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['c1', 'c2'], ticks, 'canLoad'),
        ...$(phase, ['c1', 'c2'], ticks, 'loading'),
        ...$(phase, ['c1', 'c2'], ticks, 'binding', 'bound', 'attaching', 'attached'),
        ...$(phase, ['gc12', 'gc22'], ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // phase 2
      phase = 'phase2';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      await router.load(['c2/gc21', 'c1/unconfigured']);
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['gc12', 'gc22', 'c1', 'c2'], ticks, 'canUnload'),
        ...$(phase, ['c2', 'c1'], ticks, 'canLoad'),
        ...$(phase, ['gc12', 'c1', 'gc22', 'c2'], ticks, 'unloading'),
        ...$(phase, ['c2', 'c1'], ticks, 'loading'),
        ...$(phase, ['gc12', 'c1'], ticks, 'detaching'),
        ...$(phase, ['gc12', 'c1'], ticks, 'unbinding'),
        ...$(phase, ['c1', 'gc12'], ticks, 'dispose'),
        ...$(phase, 'c2', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ...$(phase, ['gc22', 'c2'], ticks, 'detaching'),
        ...$(phase, ['gc22', 'c2'], ticks, 'unbinding'),
        ...$(phase, ['c2', 'gc22'], ticks, 'dispose'),
        ...$(phase, 'c1', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ...$(phase, ['gc21', 'gc11'], ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // phase 3
      phase = 'phase3';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      await router.load(['c1/gc12', 'c2/gc21']);
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['gc21', 'gc11', 'c2', 'c1'], ticks, 'canUnload'),
        ...$(phase, ['c1', 'c2'], ticks, 'canLoad'),
        ...$(phase, ['gc21', 'c2', 'gc11', 'c1'], ticks, 'unloading'),
        ...$(phase, ['c1', 'c2'], ticks, 'loading'),
        ...$(phase, ['gc21', 'c2'], ticks, 'detaching'),
        ...$(phase, ['gc21', 'c2'], ticks, 'unbinding'),
        ...$(phase, ['c2', 'gc21'], ticks, 'dispose'),
        ...$(phase, 'c1', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ...$(phase, ['gc11', 'c1'], ticks, 'detaching'),
        ...$(phase, ['gc11', 'c1'], ticks, 'unbinding'),
        ...$(phase, ['c1', 'gc11'], ticks, 'dispose'),
        ...$(phase, 'c2', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ...$(phase, ['gc12', 'gc21'], ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
      ]);

      // stop
      mgr.fullNotifyHistory.length = 0;
      phase = 'stop';
      await tearDown();
      verifyInvocationsEqual(mgr.fullNotifyHistory, [
        ...$(phase, ['gc12', 'c1', 'gc21', 'c2', 'root'], ticks, 'detaching'),
        ...$(phase, ['gc12', 'c1', 'gc21', 'c2', 'root'], ticks, 'unbinding'),
        ...$(phase, ['root', 'c1', 'gc12', 'c2', 'gc21'], ticks, 'dispose'),
      ]);
      mgr.$dispose();
    });

    for (const [name, fallback] of [['fallback same as CE name', 'nf'], ['fallback different as CE name', 'not-found']]) {
      it(`fallback defined on root - single-level parent/child viewport - ${name}`, async function () {
        const ticks = 0;
        const hookSpec = HookSpecs.create(ticks);
        @customElement({ name: 'c1', template: null })
        class C1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'c2', template: null })
        class C2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'c1', component: C1 },
            { path: 'c2', component: C2 },
          ],
        })
        @customElement({ name: 'p', template: vp(1) })
        class P extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @customElement({ name: 'nf' })
        class NF extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'p', component: P },
            { path: fallback, component: NF },
          ],
          fallback,
        })
        @customElement({ name: 'root', template: vp(1) })
        class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        const { router, mgr, tearDown } = await createFixture(Root, [C1, C2, P, NF]/* , LogLevel.trace */);

        let phase = 'start';
        verifyInvocationsEqual(
          mgr.fullNotifyHistory,
          [...$(phase, 'root', ticks, 'binding', 'bound', 'attaching', 'attached')],
        );

        phase = 'phase1';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('p/unconfigured');
        verifyInvocationsEqual(
          mgr.fullNotifyHistory,
          [...$(phase, ['p', 'nf'], ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached')]
        );

        // stop
        mgr.fullNotifyHistory.length = 0;
        phase = 'stop';
        await tearDown();
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['nf', 'p', 'root'], ticks, 'detaching'),
          ...$(phase, ['nf', 'p', 'root'], ticks, 'unbinding'),
          ...$(phase, ['root', 'p', 'nf'], ticks, 'dispose'),
        ]);
        mgr.$dispose();
      });

      it(`fallback defined on root but missing on some nodes on downstream - multi-level parent/child viewport - ${name}`, async function () {
        const ticks = 0;
        const hookSpec = HookSpecs.create(ticks);
        @customElement({ name: 'gc1', template: null })
        class GC1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'gc21', template: null })
        class GC21 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'gc22', template: null })
        class GC22 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @route({
          routes: [
            { path: 'gc1', component: GC1 },
          ]
        })
        @customElement({ name: 'c1', template: vp(1) })
        class C1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'gc21', component: GC21 },
            { path: 'gc22', component: GC22 },
          ],
          fallback: 'gc22'
        })
        @customElement({ name: 'c2', template: vp(1) })
        class C2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'c1', component: C1 },
            { path: 'c2', component: C2 },
          ],
        })
        @customElement({ name: 'p', template: vp(1) })
        class P extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @customElement({ name: 'nf' })
        class NF extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'p', component: P },
            { path: fallback, component: NF },
          ],
          fallback,
        })
        @customElement({ name: 'root', template: vp(1) })
        class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        const { router, mgr, tearDown } = await createFixture(Root, [GC1, GC21, GC22, C1, C2, P, NF]/* , LogLevel.trace */);

        let phase = 'start';
        verifyInvocationsEqual(
          mgr.fullNotifyHistory,
          [...$(phase, 'root', ticks, 'binding', 'bound', 'attaching', 'attached')],
        );

        phase = 'phase1';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('p/c1/unconfigured');
        verifyInvocationsEqual(
          mgr.fullNotifyHistory,
          [...$(phase, ['p', 'c1', 'nf'], ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached')]
        );

        phase = 'phase2';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('p/c2/unconfigured');
        verifyInvocationsEqual(
          mgr.fullNotifyHistory,
          [
            ...$(phase, ['nf', 'c1'], ticks, 'canUnload'),
            ...$(phase, 'c2', ticks, 'canLoad'),
            ...$(phase, ['nf', 'c1'], ticks, 'unloading'),
            ...$(phase, 'c2', ticks, 'loading'),
            ...$(phase, ['nf', 'c1'], ticks, 'detaching'),
            ...$(phase, ['nf', 'c1'], ticks, 'unbinding'),
            ...$(phase, ['c1', 'nf'], ticks, 'dispose'),
            ...$(phase, 'c2', ticks, 'binding', 'bound', 'attaching', 'attached'),
            ...$(phase, 'gc22', ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
          ]
        );

        // stop
        mgr.fullNotifyHistory.length = 0;
        phase = 'stop';
        await tearDown();
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['gc22', 'c2', 'p', 'root'], ticks, 'detaching'),
          ...$(phase, ['gc22', 'c2', 'p', 'root'], ticks, 'unbinding'),
          ...$(phase, ['root', 'p', 'c2', 'gc22'], ticks, 'dispose'),
        ]);
        mgr.$dispose();
      });
    }
  });

  describe('error recovery', function () {
    describe('from unconfigured route', function () {
      it('single level - single viewport', async function () {
        const ticks = 0;
        const hookSpec = HookSpecs.create(ticks);
        @customElement({ name: 'ce-a', template: 'a' })
        class A extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'ce-b', template: 'b' })
        class B extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: ['', 'a'], component: A, title: 'A' },
            { path: 'b', component: B, title: 'B' },
          ]
        })
        @customElement({
          name: 'my-app',
          template: `
        <a href="a"></a>
        <a href="b"></a>
        <a href="c"></a>
        <au-viewport></au-viewport>
        `
        })
        class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        const { router, mgr, tearDown, host } = await createFixture(Root, [A, B]/* , LogLevel.trace */);

        const [anchorA, anchorB, anchorC] = Array.from(host.querySelectorAll('a'));
        assert.html.textContent(host, 'a', 'load');

        let phase = 'round#1';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        anchorC.click();
        await tasksSettled();
        try {
          await router['currentTr'].promise;
          assert.fail('expected error');
        } catch { /* noop */ }
        assert.html.textContent(host, 'a', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, []);

        phase = 'round#2';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        anchorB.click();
        await tasksSettled();
        await router['currentTr'].promise; // actual wait is done here
        assert.html.textContent(host, 'b', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'ce-a', ticks, 'canUnload'),
          ...$(phase, 'ce-b', ticks, 'canLoad'),
          ...$(phase, 'ce-a', ticks, 'unloading'),
          ...$(phase, 'ce-b', ticks, 'loading'),
          ...$(phase, 'ce-a', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'ce-b', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        phase = 'round#3';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        anchorC.click();
        await tasksSettled();
        try {
          await router['currentTr'].promise;
          assert.fail('expected error');
        } catch { /* noop */ }
        assert.html.textContent(host, 'b', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, []);

        phase = 'round#4';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        anchorA.click();
        await tasksSettled();
        await router['currentTr'].promise; // actual wait is done here
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'ce-b', ticks, 'canUnload'),
          ...$(phase, 'ce-a', ticks, 'canLoad'),
          ...$(phase, 'ce-b', ticks, 'unloading'),
          ...$(phase, 'ce-a', ticks, 'loading'),
          ...$(phase, 'ce-b', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'ce-a', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        phase = 'round#5';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        try {
          await router.load('c');
          assert.fail('expected error');
        } catch { /* noop */ }
        assert.html.textContent(host, 'a', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, []);

        phase = 'round#6';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        anchorB.click();
        await router.load('b');
        assert.html.textContent(host, 'b', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'ce-a', ticks, 'canUnload'),
          ...$(phase, 'ce-b', ticks, 'canLoad'),
          ...$(phase, 'ce-a', ticks, 'unloading'),
          ...$(phase, 'ce-b', ticks, 'loading'),
          ...$(phase, 'ce-a', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'ce-b', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        await tearDown();
      });

      it('parent-child', async function () {
        const ticks = 0;
        const hookSpec = HookSpecs.create(ticks);
        @customElement({ name: 'gc-11', template: 'gc-11' })
        class Gc11 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'gc-12', template: 'gc-12' })
        class Gc12 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'gc-21', template: 'gc-21' })
        class Gc21 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'gc-22', template: 'gc-22' })
        class Gc22 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'gc-11', component: Gc11 },
            { path: 'gc-12', component: Gc12 },
          ]
        })
        @customElement({ name: 'p-1', template: 'p1 <au-viewport></au-viewport>' })
        class P1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'gc-21', component: Gc21 },
            { path: 'gc-22', component: Gc22 },
          ]
        })
        @customElement({ name: 'p-2', template: 'p2 <au-viewport></au-viewport>' })
        class P2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'p1', component: P1 },
            { path: 'p2', component: P2 },
          ]
        })
        @customElement({
          name: 'my-app',
          template: '<au-viewport></au-viewport>'
        })
        class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        const { router, mgr, tearDown, host } = await createFixture(Root, [P1, Gc11]/* , LogLevel.trace */);

        // load p1/gc-11
        let phase = 'round#1';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('p1/gc-11');
        assert.html.textContent(host, 'p1 gc-11', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['p-1', 'gc-11'], ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load unconfigured
        phase = 'round#2';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        try {
          await router.load('unconfigured');
          assert.fail(`${phase} - expected error`);
        } catch { /* noop */ }
        assert.html.textContent(host, 'p1 gc-11', `${phase} - text`);
        /**
         * Justification:
         * This is a single segment unrecognized path.
         * After the failure with recognition, the previous instruction tree is queued again.
         * As the previous path is a multi-segment path, in bottom up fashion, canUnload will be invoked,
         * because at this point the knowledge about child node is not available, as it is the case for non-eager recognition.
         * This explains the canUnload invocation.
         * On the other hand, as this is a reentry without any mismatch of parameters, the reentry behavior is set to `none`,
         * which avoids invoking further hooks.
         */
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'gc-11', ticks, 'canUnload'),
        ]);

        // load p1/gc-12
        phase = 'round#3';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('p1/gc-12');
        assert.html.textContent(host, 'p1 gc-12', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'gc-11', ticks, 'canUnload'),
          ...$(phase, 'gc-12', ticks, 'canLoad'),
          ...$(phase, 'gc-11', ticks, 'unloading'),
          ...$(phase, 'gc-12', ticks, 'loading'),
          ...$(phase, 'gc-11', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'gc-12', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load p1/unconfigured
        phase = 'round#4';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        try {
          await router.load('p1/unconfigured');
          assert.fail(`${phase} - expected error`);
        } catch { /* noop */ }
        assert.html.textContent(host, 'p1 gc-12', `${phase} - text`);
        /**
         * Justification:
         * This is a multi-segment path where the first segment is recognized (and the same one with the current route) but the next one is unrecognized.
         * Thus, the after the first recognition, the `canUnload` hook is called on the previous child (gc-12).
         * This explains the first `canUnload` invocation.
         *
         * Next, the error is thrown due to the unconfigured 2nd segment of the path.
         * The rest is exactly same as the case explained for round#2, which explains the 2nd `canUnload` invocation as well as absence of other hook invocations.
         */
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'gc-12', ticks, 'canUnload'),
          ...$(phase, 'gc-12', ticks, 'canUnload'),
        ]);

        // load p1/gc-11
        phase = 'round#5';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load('p1/gc-11');
        assert.html.textContent(host, 'p1 gc-11', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 'gc-12', ticks, 'canUnload'),
          ...$(phase, 'gc-11', ticks, 'canLoad'),
          ...$(phase, 'gc-12', ticks, 'unloading'),
          ...$(phase, 'gc-11', ticks, 'loading'),
          ...$(phase, 'gc-12', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'gc-11', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load p2/unconfigured
        phase = 'round#6';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        try {
          await router.load('p2/unconfigured');
          assert.fail(`${phase} - expected error`);
        } catch { /* noop */ }
        await tasksSettled();
        assert.html.textContent(host, 'p1 gc-11', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['gc-11', 'p-1'], ticks, 'canUnload'),
          ...$(phase, 'p-2', ticks, 'canLoad'),
          ...$(phase, ['gc-11', 'p-1'], ticks, 'unloading'),
          ...$(phase, 'p-2', ticks, 'loading'),
          ...$(phase, ['gc-11', 'p-1'], ticks, 'detaching'),
          ...$(phase, ['gc-11', 'p-1'], ticks, 'unbinding'),
          ...$(phase, ['p-1', 'gc-11'], ticks, 'dispose'),
          ...$(phase, 'p-2', ticks, /* activation -> */'binding', 'bound', 'attaching', 'attached', /* deactivation -> */'detaching', 'unbinding', 'dispose'),
          ...$(phase, 'p-1', ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, 'gc-11', ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load p2/gc-21
        phase = 'round#7';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        try {
          await router.load('p2/gc-21');
          assert.fail(`${phase} - expected error`);
        } catch { /* noop */ }
        assert.html.textContent(host, 'p2 gc-21', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['gc-11', 'p-1'], ticks, 'canUnload'),
          ...$(phase, 'p-2', ticks, 'canLoad'),
          ...$(phase, ['gc-11', 'p-1'], ticks, 'unloading'),
          ...$(phase, 'p-2', ticks, 'loading'),
          ...$(phase, ['gc-11', 'p-1'], ticks, 'detaching'),
          ...$(phase, ['gc-11', 'p-1'], ticks, 'unbinding'),
          ...$(phase, ['p-1', 'gc-11'], ticks, 'dispose'),
          ...$(phase, 'p-2', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, 'gc-21', ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
        ]);

        await tearDown();
      });

      it('siblings', async function () {
        const ticks = 0;
        const hookSpec = HookSpecs.create(ticks);
        @customElement({ name: 's1', template: 's1' })
        class S1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 's2', template: 's2' })
        class S2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 's3', template: 's3' })
        class S3 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 's1', component: S1 },
            { path: 's2', component: S2 },
            { path: 's3', component: S3 },
          ]
        })
        @customElement({ name: 'root', template: 'root <au-viewport name="$1"></au-viewport><au-viewport name="$2"></au-viewport>' })
        class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        const { router, mgr, host, tearDown } = await createFixture(Root, [S1, S2, S3]/* , LogLevel.trace */);

        // load s1@$1+s2@$2
        let phase = 'round#1';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load([{ component: 's1', viewport: '$1' }, { component: 's2', viewport: '$2' }]);
        assert.html.textContent(host, 'root s1s2', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['s1', 's2'], ticks, 'canLoad'),
          ...$(phase, ['s1', 's2'], ticks, 'loading'),
          ...$(phase, ['s1', 's2'], ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load s1@$1+unconfigured@$2
        phase = 'round#2';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        // A path that matches no route fails while the navigation runs, and the router recovers from it. An object sends
        // such a path to a viewport as { path, viewport }; an object that names a route by an id that no route has would
        // fail before any navigation starts.
        await assert.rejects(async () => router.load([{ component: 's1', viewport: '$1' }, { path: 'unconfigured', viewport: '$2' }]), /AUR3401.+unconfigured/);
        assert.html.textContent(host, 'root s1s2', `${phase} - text`);
        /**
         * Justification: Because of the reentry behavior set to none (due to the fact the previous instruction tree is queued again), the hooks invocations are skipped.
         */
        verifyInvocationsEqual(mgr.fullNotifyHistory, []);

        // load s1@$1+s3@$2
        phase = 'round#3';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load([{ component: 's1', viewport: '$1' }, { component: 's3', viewport: '$2' }]);
        assert.html.textContent(host, 'root s1s3', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, 's2', ticks, 'canUnload'),
          ...$(phase, 's3', ticks, 'canLoad'),
          ...$(phase, 's2', ticks, 'unloading'),
          ...$(phase, 's3', ticks, 'loading'),
          ...$(phase, 's2', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 's3', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load unconfigured@$1+s2@$2
        phase = 'round#4';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await assert.rejects(async () => router.load([{ path: 'unconfigured', viewport: '$1' }, { component: 's2', viewport: '$2' }]), /AUR3401.+unconfigured/);
        assert.html.textContent(host, 'root s1s3', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, []);

        // load s3@$1+s2@$2
        phase = 'round#5';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load([{ component: 's3', viewport: '$1' }, { component: 's2', viewport: '$2' }]);
        assert.html.textContent(host, 'root s3s2', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['s1', 's3'], ticks, 'canUnload'),
          ...$(phase, ['s3', 's2'], ticks, 'canLoad'),
          ...$(phase, ['s1', 's3'], ticks, 'unloading'),
          ...$(phase, ['s3', 's2'], ticks, 'loading'),
          ...$(phase, 's1', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 's3', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, 's3', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 's2', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load unconfigured
        phase = 'round#6';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        try {
          await router.load('unconfigured');
          assert.fail('expected error');
        } catch (e) { /* noop */ }
        assert.html.textContent(host, 'root s3s2', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, []);

        // load s2@$1+s1@$2
        phase = 'round#7';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load([{ component: 's2', viewport: '$1' }, { component: 's1', viewport: '$2' }]);
        assert.html.textContent(host, 'root s2s1', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['s3', 's2'], ticks, 'canUnload'),
          ...$(phase, ['s2', 's1'], ticks, 'canLoad'),
          ...$(phase, ['s3', 's2'], ticks, 'unloading'),
          ...$(phase, ['s2', 's1'], ticks, 'loading'),
          ...$(phase, 's3', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 's2', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, 's2', ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, 's1', ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        await tearDown();
      });

      it('parentsiblings-childsiblings', async function () {
        const ticks = 0;
        const hookSpec = HookSpecs.create(ticks);
        @customElement({ name: 'gc-11', template: 'gc-11' })
        class Gc11 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'gc-12', template: 'gc-12' })
        class Gc12 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'gc-13', template: 'gc-13' })
        class Gc13 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'gc-21', template: 'gc-21' })
        class Gc21 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'gc-22', template: 'gc-22' })
        class Gc22 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
        @customElement({ name: 'gc-23', template: 'gc-23' })
        class Gc23 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'gc-11', component: Gc11 },
            { path: 'gc-12', component: Gc12 },
            { path: 'gc-13', component: Gc13 },
          ]
        })
        @customElement({ name: 'p-1', template: 'p1 <au-viewport name="$1"></au-viewport><au-viewport name="$2"></au-viewport>' })
        class P1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'gc-21', component: Gc21 },
            { path: 'gc-22', component: Gc22 },
            { path: 'gc-23', component: Gc23 },
          ]
        })
        @customElement({ name: 'p-2', template: 'p2 <au-viewport name="$1"></au-viewport><au-viewport name="$2"></au-viewport>' })
        class P2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        @route({
          routes: [
            { path: 'p1', component: P1 },
            { path: 'p2', component: P2 },
          ]
        })
        @customElement({
          name: 'my-app',
          template: '<au-viewport name="$1"></au-viewport> <au-viewport name="$2"></au-viewport>'
        })
        class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

        const { router, mgr, tearDown, host } = await createFixture(Root, [P1, Gc11]/* , LogLevel.trace */);

        // load p1@$1/(gc-11@$1+gc-12@$2)+p2@$2/(gc-21@$1+gc-22@$2)
        let phase = 'round#1';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load([{ component: 'p1', viewport: '$1', children: [{ component: 'gc-11', viewport: '$1' }, { component: 'gc-12', viewport: '$2' }] }, { component: 'p2', viewport: '$2', children: [{ component: 'gc-21', viewport: '$1' }, { component: 'gc-22', viewport: '$2' }] }]);
        assert.html.textContent(host, 'p1 gc-11gc-12 p2 gc-21gc-22', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
          ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),
          ...$(phase, ['p-1', 'p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
          ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
          ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-21', 'gc-22'], ticks, 'canLoad'),
          ...$(phase, ['gc-21', 'gc-22'], ticks, 'loading'),
          ...$(phase, ['gc-21', 'gc-22'], ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load unconfigured
        phase = 'round#2';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        try {
          await router.load('unconfigured');
          assert.fail(`${phase} - expected error`);
        } catch { /* noop */ }
        assert.html.textContent(host, 'p1 gc-11gc-12 p2 gc-21gc-22', `${phase} - text`);
        /**
         * Justification:
         * This is a single segment unrecognized path.
         * After the failure with recognition, the previous instruction tree is queued again.
         * As the previous path is a multi-segment path, in bottom up fashion, canUnload will be invoked,
         * because at this point the knowledge about child node is not available, as it is the case for non-eager recognition.
         * This explains the canUnload invocation.
         * On the other hand, as this is a reentry without any mismatch of parameters, the reentry behavior is set to `none`,
         * which avoids invoking further hooks.
         */
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['gc-11', 'gc-12', 'gc-21', 'gc-22'], ticks, 'canUnload'),
        ]);

        // load p2@$1/(gc-22@$1+gc-21@$2)+p1@$2/(gc-12@$1+gc-11@$2)
        phase = 'round#3';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load([{ component: 'p2', viewport: '$1', children: [{ component: 'gc-22', viewport: '$1' }, { component: 'gc-21', viewport: '$2' }] }, { component: 'p1', viewport: '$2', children: [{ component: 'gc-12', viewport: '$1' }, { component: 'gc-11', viewport: '$2' }] }]);
        assert.html.textContent(host, 'p2 gc-22gc-21 p1 gc-12gc-11', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['gc-11', 'gc-12', 'gc-21', 'gc-22', 'p-1', 'p-2'], ticks, 'canUnload'),
          ...$(phase, ['p-2', 'p-1'], ticks, 'canLoad'),
          ...$(phase, ['gc-11', 'gc-12', 'p-1', 'gc-21', 'gc-22', 'p-2'], ticks, 'unloading'),
          ...$(phase, ['p-2', 'p-1'], ticks, 'loading'),
          ...$(phase, ['gc-11', 'gc-12', 'p-1'], ticks, 'detaching'),
          ...$(phase, ['gc-11', 'gc-12', 'p-1'], ticks, 'unbinding'),
          ...$(phase, ['p-1', 'gc-11', 'gc-12'], ticks, 'dispose'),
          ...$(phase, 'p-2', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-21', 'gc-22', 'p-2'], ticks, 'detaching'),
          ...$(phase, ['gc-21', 'gc-22', 'p-2'], ticks, 'unbinding'),
          ...$(phase, ['p-2', 'gc-21', 'gc-22'], ticks, 'dispose'),
          ...$(phase, 'p-1', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-22', 'gc-21'], ticks, 'canLoad'),
          ...$(phase, ['gc-22', 'gc-21'], ticks, 'loading'),
          ...$(phase, ['gc-22', 'gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-12', 'gc-11'], ticks, 'canLoad'),
          ...$(phase, ['gc-12', 'gc-11'], ticks, 'loading'),
          ...$(phase, ['gc-12', 'gc-11'], ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load p1@$1/(gc-11@$1+gc-12@$2)+p2@$2/(gc-21@$1+unconfigured@$2)
        phase = 'round#4';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        // A path that matches no route fails while the navigation runs, and the router recovers from it. Below a route,
        // an object sends such a path to a viewport as { path, viewport }; a child that names a route by an id that no
        // route has would fail before any navigation starts.
        await assert.rejects(async () => router.load([{ component: 'p1', viewport: '$1', children: [{ component: 'gc-11', viewport: '$1' }, { component: 'gc-12', viewport: '$2' }] }, { component: 'p2', viewport: '$2', children: [{ component: 'gc-21', viewport: '$1' }, { path: 'unconfigured', viewport: '$2' }] }]), /AUR3401.+unconfigured/);
        await tasksSettled();
        assert.html.textContent(host, 'p2 gc-22gc-21 p1 gc-12gc-11', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['gc-22', 'gc-21', 'gc-12', 'gc-11', 'p-2', 'p-1'], ticks, 'canUnload'),
          ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
          ...$(phase, ['gc-22', 'gc-21', 'p-2', 'gc-12', 'gc-11', 'p-1'], ticks, 'unloading'),
          ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),
          ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'detaching'),
          ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'unbinding'),
          ...$(phase, ['p-2', 'gc-22', 'gc-21'], ticks, 'dispose'),
          ...$(phase, 'p-1', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'detaching'),
          ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'unbinding'),
          ...$(phase, ['p-1', 'gc-12', 'gc-11'], ticks, 'dispose'),
          ...$(phase, 'p-2', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
          ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
          ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-11', 'gc-12', 'p-1', 'p-2'], ticks, 'detaching', 'unbinding', 'dispose'),
          ...$(phase, ['p-2', 'p-1'], ticks, 'canLoad'),
          ...$(phase, ['p-2', 'p-1'], ticks, 'loading'),
          ...$(phase, ['p-2', 'p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-22', 'gc-21'], ticks, 'canLoad'),
          ...$(phase, ['gc-22', 'gc-21'], ticks, 'loading'),
          ...$(phase, ['gc-22', 'gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-12', 'gc-11'], ticks, 'canLoad'),
          ...$(phase, ['gc-12', 'gc-11'], ticks, 'loading'),
          ...$(phase, ['gc-12', 'gc-11'], ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load p1@$1/(gc-11@$1+gc-12@$2)+p2@$2/(gc-21@$1+gc-22@$2)
        phase = 'round#5';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load([{ component: 'p1', viewport: '$1', children: [{ component: 'gc-11', viewport: '$1' }, { component: 'gc-12', viewport: '$2' }] }, { component: 'p2', viewport: '$2', children: [{ component: 'gc-21', viewport: '$1' }, { component: 'gc-22', viewport: '$2' }] }]);
        assert.html.textContent(host, 'p1 gc-11gc-12 p2 gc-21gc-22', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['gc-22', 'gc-21', 'gc-12', 'gc-11', 'p-2', 'p-1'], ticks, 'canUnload'),
          ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
          ...$(phase, ['gc-22', 'gc-21', 'p-2', 'gc-12', 'gc-11', 'p-1'], ticks, 'unloading'),
          ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),
          ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'detaching'),
          ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'unbinding'),
          ...$(phase, ['p-2', 'gc-22', 'gc-21'], ticks, 'dispose'),
          ...$(phase, 'p-1', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'detaching'),
          ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'unbinding'),
          ...$(phase, ['p-1', 'gc-12', 'gc-11'], ticks, 'dispose'),
          ...$(phase, 'p-2', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
          ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
          ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-21', 'gc-22'], ticks, 'canLoad'),
          ...$(phase, ['gc-21', 'gc-22'], ticks, 'loading'),
          ...$(phase, ['gc-21', 'gc-22'], ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        // load p2@$1/(gc-21@$1+gc-22@$2)+unconfigured@$2
        phase = 'round#6';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await assert.rejects(async () => router.load([{ component: 'p2', viewport: '$1', children: [{ component: 'gc-21', viewport: '$1' }, { component: 'gc-22', viewport: '$2' }] }, { path: 'unconfigured', viewport: '$2' }]), /AUR3401.+unconfigured/);
        await tasksSettled();
        assert.html.textContent(host, 'p1 gc-11gc-12 p2 gc-21gc-22', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['gc-11', 'gc-12', 'gc-21', 'gc-22'], ticks, 'canUnload'),
        ]);

        // load p2@$1/(gc-22@$1+gc-21@$2)+p1@$2/(gc-12@$1+gc-11@$2)
        phase = 'round#7';
        mgr.fullNotifyHistory.length = 0;
        mgr.setPrefix(phase);
        await router.load([{ component: 'p2', viewport: '$1', children: [{ component: 'gc-22', viewport: '$1' }, { component: 'gc-21', viewport: '$2' }] }, { component: 'p1', viewport: '$2', children: [{ component: 'gc-12', viewport: '$1' }, { component: 'gc-11', viewport: '$2' }] }]);
        assert.html.textContent(host, 'p2 gc-22gc-21 p1 gc-12gc-11', `${phase} - text`);
        verifyInvocationsEqual(mgr.fullNotifyHistory, [
          ...$(phase, ['gc-11', 'gc-12', 'gc-21', 'gc-22', 'p-1', 'p-2'], ticks, 'canUnload'),
          ...$(phase, ['p-2', 'p-1'], ticks, 'canLoad'),
          ...$(phase, ['gc-11', 'gc-12', 'p-1', 'gc-21', 'gc-22', 'p-2'], ticks, 'unloading'),
          ...$(phase, ['p-2', 'p-1'], ticks, 'loading'),
          ...$(phase, ['gc-11', 'gc-12', 'p-1'], ticks, 'detaching'),
          ...$(phase, ['gc-11', 'gc-12', 'p-1'], ticks, 'unbinding'),
          ...$(phase, ['p-1', 'gc-11', 'gc-12'], ticks, 'dispose'),
          ...$(phase, 'p-2', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-21', 'gc-22', 'p-2'], ticks, 'detaching'),
          ...$(phase, ['gc-21', 'gc-22', 'p-2'], ticks, 'unbinding'),
          ...$(phase, ['p-2', 'gc-21', 'gc-22'], ticks, 'dispose'),
          ...$(phase, 'p-1', ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-22', 'gc-21'], ticks, 'canLoad'),
          ...$(phase, ['gc-22', 'gc-21'], ticks, 'loading'),
          ...$(phase, ['gc-22', 'gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
          ...$(phase, ['gc-12', 'gc-11'], ticks, 'canLoad'),
          ...$(phase, ['gc-12', 'gc-11'], ticks, 'loading'),
          ...$(phase, ['gc-12', 'gc-11'], ticks, 'binding', 'bound', 'attaching', 'attached'),
        ]);

        await tearDown();
      });
    });

    describe('from activation error thrown by routed VM hooks', function () {

      const ticks = 0;
      function click(anchor: HTMLAnchorElement): Promise<void> {
        anchor.click();
        return waitForQueuedTasks();
      }

      function waitForQueuedTasks(): Promise<void> {
        return new Promise(r => setTimeout(r, 0));
      }

      describe('single level - single viewport', function () {

        function createCes(hook: string) {
          const hookSpec = HookSpecs.create(ticks);
          @route(['', 'a'])
          @customElement({ name: 'ce-a', template: 'a' })
          class A extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          @route('b')
          @customElement({ name: 'ce-b', template: 'b' })
          class B extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          @route('c')
          @customElement({ name: 'ce-c', template: 'c' })
          class C extends TestVM {
            public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
            public [hook](...args: any[]): any {
              return onResolve(super[hook](...args), () => {
                throw new Error(`Synthetic test error in ${hook}`);
              });
            }
          }

          @route({
            routes: [A, B, C]
          })
          @customElement({
            name: 'my-app',
            template: `
          <a href="a"></a>
          <a href="b"></a>
          <a href="c"></a>
          <au-viewport></au-viewport>
          `
          })
          class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          return Root;
        }

        function* getTestData(): Generator<[hook: HookName, getExpectedErrorLog: (phase: string, current: string) => any[]]> {
          yield [
            'canLoad',
            function getExpectedErrorLog(phase: string, current: string) {
              return [
                ...$(phase, current, ticks, 'canUnload'),
                ...$(phase, 'ce-c', ticks, 'canLoad'),
              ];
            }
          ];
          yield [
            'loading',
            function getExpectedErrorLog(phase: string, current: string) {
              return [
                ...$(phase, current, ticks, 'canUnload'),
                ...$(phase, 'ce-c', ticks, 'canLoad'),
                ...$(phase, current, ticks, 'unloading'),
                ...$(phase, 'ce-c', ticks, 'loading'),
                ...$(phase, current, ticks, 'detaching', 'unbinding', 'dispose'),
                ...$(phase, 'ce-c', ticks, 'dispose'),
                ...$(phase, current, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
              ];
            }
          ];
          yield [
            'binding',
            function getExpectedErrorLog(phase: string, current: string) {
              return [
                ...$(phase, current, ticks, 'canUnload'),
                ...$(phase, 'ce-c', ticks, 'canLoad'),
                ...$(phase, current, ticks, 'unloading'),
                ...$(phase, 'ce-c', ticks, 'loading'),
                ...$(phase, current, ticks, 'detaching', 'unbinding', 'dispose'),
                ...$(phase, 'ce-c', ticks, 'binding', 'dispose'),
                ...$(phase, current, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
              ];
            }
          ];
          yield [
            'bound',
            function getExpectedErrorLog(phase: string, current: string) {
              return [
                ...$(phase, current, ticks, 'canUnload'),
                ...$(phase, 'ce-c', ticks, 'canLoad'),
                ...$(phase, current, ticks, 'unloading'),
                ...$(phase, 'ce-c', ticks, 'loading'),
                ...$(phase, current, ticks, 'detaching', 'unbinding', 'dispose'),
                ...$(phase, 'ce-c', ticks, 'binding', 'bound', 'unbinding', 'dispose'),
                ...$(phase, current, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
              ];
            }
          ];
          yield [
            'attaching',
            function getExpectedErrorLog(phase: string, current: string) {
              return [
                ...$(phase, current, ticks, 'canUnload'),
                ...$(phase, 'ce-c', ticks, 'canLoad'),
                ...$(phase, current, ticks, 'unloading'),
                ...$(phase, 'ce-c', ticks, 'loading'),
                ...$(phase, current, ticks, 'detaching', 'unbinding', 'dispose'),
                ...$(phase, 'ce-c', ticks, 'binding', 'bound', 'attaching', 'detaching', 'unbinding', 'dispose'),
                ...$(phase, current, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
              ];
            }
          ];
          yield [
            'attached',
            function getExpectedErrorLog(phase: string, current: string) {
              return [
                ...$(phase, current, ticks, 'canUnload'),
                ...$(phase, 'ce-c', ticks, 'canLoad'),
                ...$(phase, current, ticks, 'unloading'),
                ...$(phase, 'ce-c', ticks, 'loading'),
                ...$(phase, current, ticks, 'detaching', 'unbinding', 'dispose'),
                ...$(phase, 'ce-c', ticks, 'binding', 'bound', 'attaching', 'attached', 'detaching', 'unbinding', 'dispose'),
                ...$(phase, current, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
              ];
            }
          ];
        }

        for (const [hook, getExpectedErrorLog] of getTestData()) {
          it(`error thrown from ${hook}`, async function () {
            const { router, mgr, tearDown, host } = await createFixture(createCes(hook));

            const [anchorA, anchorB, anchorC] = Array.from(host.querySelectorAll('a'));
            assert.html.textContent(host, 'a', 'load');

            let phase = 'round#1';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            await click(anchorC);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            assert.html.textContent(host, 'a', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'ce-a'));

            phase = 'round#2';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            await click(anchorB);
            await router['currentTr'].promise; // actual wait is done here
            assert.html.textContent(host, 'b', `${phase} - text`);

            phase = 'round#3';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            await click(anchorC);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            assert.html.textContent(host, 'b', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'ce-b'));

            phase = 'round#4';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            await click(anchorA);
            await router['currentTr'].promise; // actual wait is done here
            assert.html.textContent(host, 'a', `${phase} - text`);

            phase = 'round#5';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            try {
              await router.load('c');
              assert.fail('expected error');
            } catch { /* noop */ }
            assert.html.textContent(host, 'a', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'ce-a'));

            phase = 'round#6';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            await router.load('b');
            assert.html.textContent(host, 'b', `${phase} - text`);

            await tearDown();
          });
        }

        // Reported by MaxB on Discord: https://discord.com/channels/448698263508615178/1243519563283435520/1421759783765016689
        it('next throws error in loading - current has detaching hook', async function () {

          @customElement({ name: 'ce-1', template: 'ce-1' })
          class Ce1 {
            public static detachingCount = 0;
            public async detaching() {
              Ce1.detachingCount++;
            }
          }

          @customElement({ name: 'ce-2', template: 'ce-2' })
          class Ce2 {
            public static loadingCount = 0;
            public async loading() {
              Ce2.loadingCount++;
              throw new Error('error in loading');
            }
          }

          @route({ routes: [{ path: ['', 'ce-1'], component: Ce1 }, { path: 'ce-2', component: Ce2 }] })
          @customElement({ name: 'ro-ot', template: '<au-viewport></au-viewport>' })
          class Root { }

          const { router, tearDown, host } = await createFixture(Root, [Ce1, Ce2], LogLevel.error);

          const viewport = host.querySelector('au-viewport');

          // assert initial state
          assert.html.textContent(viewport, 'ce-1', 'initial state: expected ce-1 to be loaded');
          assert.strictEqual(Ce1.detachingCount, 0, 'initial state: expected ce-1.detaching to not have been called yet');
          assert.strictEqual(Ce2.loadingCount, 0, 'initial state: expected ce-2.loading to not have been called yet');

          // act
          try {
            await router.load('ce-2');
            assert.fail(`Expected an error, but no error was thrown`);
          } catch (err) {
            assert.match(err.message, /error in loading/, `Expected message to match (${err.message}) matches /error in loading/`);
          }

          await tasksSettled();

          // assert
          // assert.html.textContent(viewport, 'ce-1', `Expected ce-1 to still be loaded (because ce-2 failed to load)`);
          assert.strictEqual(Ce1.detachingCount, 1, `Expected ce-1.detaching to have been called once`);
          assert.strictEqual(Ce2.loadingCount, 1, `Expected ce-2.loading to have been called once`);

          try {
            await tearDown();
          } catch ($err) {
            if (($err.message as string).includes('error in')) {
              // The router should by default "remember" the last error and propagate it once again from the first deactivated viewport
              // on the next shutdown attempt.
              // This is the error we expect, so ignore it
            } else {
              // Re-throw anything else which would not be an expected error (e.g. "unexpected state" shouldn't happen if the router handled
              // the last error)
              throw $err;
            }
          }
        });
      });

      describe('parent-child', function () {

        function* getTestData(): Generator<[hook: HookName, getExpectedErrorLog: (phase: string, currentParent: string, currentChild: string, nextParent: string, nextChild: string) => any[]]> {
          yield [
            'canLoad',
            function getExpectedErrorLog(phase: string, currentParent: string, currentChild: string, nextParent: string, nextChild: string) {
              return currentParent === nextParent
                ? [
                  ...$(phase, currentChild, ticks, 'canUnload'),
                  ...$(phase, nextChild, ticks, 'canLoad'),
                  // because the previous instruction is scheduled and the *unload hooks are called bottom-up
                  ...$(phase, currentChild, ticks, 'canUnload'),
                ]
                : [
                  ...$(phase, [currentChild, currentParent], ticks, 'canUnload'),
                  ...$(phase, nextParent, ticks, 'canLoad'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unloading'),
                  ...$(phase, nextParent, ticks, 'loading'),
                  ...$(phase, [currentChild, currentParent], ticks, 'detaching'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unbinding'),
                  ...$(phase, [currentParent, currentChild], ticks, 'dispose'),
                  ...$(phase, nextParent, ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, nextChild, ticks, 'canLoad'),
                  ...$(phase, nextParent, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, currentParent, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ];
            }
          ];

          yield [
            'loading',
            function getExpectedErrorLog(phase: string, currentParent: string | null, currentChild: string, nextParent: string | null, nextChild: string) {
              return currentParent === nextParent
                ? [
                  ...$(phase, currentChild, ticks, 'canUnload'),
                  ...$(phase, nextChild, ticks, 'canLoad'),
                  ...$(phase, currentChild, ticks, 'unloading'),
                  ...$(phase, nextChild, ticks, 'loading'),
                  ...$(phase, currentChild, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, nextChild, ticks, 'dispose'),
                  ...$(phase, currentParent, ticks, 'detaching', 'unbinding', 'dispose', 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ]
                : [
                  ...$(phase, [currentChild, currentParent], ticks, 'canUnload'),
                  ...$(phase, nextParent, ticks, 'canLoad'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unloading'),
                  ...$(phase, nextParent, ticks, 'loading'),
                  ...$(phase, [currentChild, currentParent], ticks, 'detaching'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unbinding'),
                  ...$(phase, [currentParent, currentChild], ticks, 'dispose'),
                  ...$(phase, nextParent, ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, nextChild, ticks, 'canLoad', 'loading', 'dispose'),
                  ...$(phase, nextParent, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, currentParent, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ];
            }
          ];

          yield [
            'binding',
            function getExpectedErrorLog(phase: string, currentParent: string | null, currentChild: string, nextParent: string | null, nextChild: string) {
              return currentParent === nextParent
                ? [
                  ...$(phase, currentChild, ticks, 'canUnload'),
                  ...$(phase, nextChild, ticks, 'canLoad'),
                  ...$(phase, currentChild, ticks, 'unloading'),
                  ...$(phase, nextChild, ticks, 'loading'),
                  ...$(phase, currentChild, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, nextChild, ticks, 'binding', 'dispose'),
                  ...$(phase, currentParent, ticks, 'detaching', 'unbinding', 'dispose', 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ]
                : [
                  ...$(phase, [currentChild, currentParent], ticks, 'canUnload'),
                  ...$(phase, nextParent, ticks, 'canLoad'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unloading'),
                  ...$(phase, nextParent, ticks, 'loading'),
                  ...$(phase, [currentChild, currentParent], ticks, 'detaching'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unbinding'),
                  ...$(phase, [currentParent, currentChild], ticks, 'dispose'),
                  ...$(phase, nextParent, ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, nextChild, ticks, 'canLoad', 'loading', 'binding', 'dispose'),
                  ...$(phase, nextParent, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, currentParent, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ];
            }
          ];

          yield [
            'bound',
            function getExpectedErrorLog(phase: string, currentParent: string | null, currentChild: string, nextParent: string | null, nextChild: string) {
              return currentParent === nextParent
                ? [
                  ...$(phase, currentChild, ticks, 'canUnload'),
                  ...$(phase, nextChild, ticks, 'canLoad'),
                  ...$(phase, currentChild, ticks, 'unloading'),
                  ...$(phase, nextChild, ticks, 'loading'),
                  ...$(phase, currentChild, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, nextChild, ticks, 'binding', 'bound', 'unbinding', 'dispose'),
                  ...$(phase, currentParent, ticks, 'detaching', 'unbinding', 'dispose', 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ]
                : [
                  ...$(phase, [currentChild, currentParent], ticks, 'canUnload'),
                  ...$(phase, nextParent, ticks, 'canLoad'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unloading'),
                  ...$(phase, nextParent, ticks, 'loading'),
                  ...$(phase, [currentChild, currentParent], ticks, 'detaching'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unbinding'),
                  ...$(phase, [currentParent, currentChild], ticks, 'dispose'),
                  ...$(phase, nextParent, ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, nextChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'unbinding', 'dispose'),
                  ...$(phase, nextParent, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, currentParent, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ];
            }
          ];

          yield [
            'attaching',
            function getExpectedErrorLog(phase: string, currentParent: string | null, currentChild: string, nextParent: string | null, nextChild: string) {
              return currentParent === nextParent
                ? [
                  ...$(phase, currentChild, ticks, 'canUnload'),
                  ...$(phase, nextChild, ticks, 'canLoad'),
                  ...$(phase, currentChild, ticks, 'unloading'),
                  ...$(phase, nextChild, ticks, 'loading'),
                  ...$(phase, currentChild, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, nextChild, ticks, 'binding', 'bound', 'attaching', 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, currentParent, ticks, 'detaching', 'unbinding', 'dispose', 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ]
                : [
                  ...$(phase, [currentChild, currentParent], ticks, 'canUnload'),
                  ...$(phase, nextParent, ticks, 'canLoad'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unloading'),
                  ...$(phase, nextParent, ticks, 'loading'),
                  ...$(phase, [currentChild, currentParent], ticks, 'detaching'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unbinding'),
                  ...$(phase, [currentParent, currentChild], ticks, 'dispose'),
                  ...$(phase, nextParent, ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, nextChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, nextParent, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, currentParent, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ];
            }
          ];

          yield [
            'attached',
            function getExpectedErrorLog(phase: string, currentParent: string | null, currentChild: string, nextParent: string | null, nextChild: string) {
              return currentParent === nextParent
                ? [
                  ...$(phase, currentChild, ticks, 'canUnload'),
                  ...$(phase, nextChild, ticks, 'canLoad'),
                  ...$(phase, currentChild, ticks, 'unloading'),
                  ...$(phase, nextChild, ticks, 'loading'),
                  ...$(phase, currentChild, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, nextChild, ticks, 'binding', 'bound', 'attaching', 'attached', 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, currentParent, ticks, 'detaching', 'unbinding', 'dispose', 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ]
                : [
                  ...$(phase, [currentChild, currentParent], ticks, 'canUnload'),
                  ...$(phase, nextParent, ticks, 'canLoad'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unloading'),
                  ...$(phase, nextParent, ticks, 'loading'),
                  ...$(phase, [currentChild, currentParent], ticks, 'detaching'),
                  ...$(phase, [currentChild, currentParent], ticks, 'unbinding'),
                  ...$(phase, [currentParent, currentChild], ticks, 'dispose'),
                  ...$(phase, nextParent, ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, nextChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached', 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, nextParent, ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, currentParent, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, currentChild, ticks, 'canLoad', 'loading', 'binding', 'bound', 'attaching', 'attached'),
                ];
            }
          ];
        }
        for (const [hook, getExpectedErrorLog] of getTestData()) {
          it(`error thrown from ${hook} - root`, async function () {
            const hookSpec = HookSpecs.create(ticks);
            @route(['', 'gc-11'])
            @customElement({ name: 'gc-11', template: 'gc-11' })
            class Gc11 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({ name: 'gc-12', template: 'gc-12' })
            class Gc12 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({ name: 'gc-13', template: 'gc-13' })
            class Gc13 extends TestVM {
              public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
              public [hook](...args: any[]): any {
                return onResolve(super[hook].apply(this, args), () => {
                  throw new Error(`Synthetic test error in ${hook}`);
                });
              }
            }

            @route(['', 'gc-21'])
            @customElement({ name: 'gc-21', template: 'gc-21' })
            class Gc21 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({ name: 'gc-22', template: 'gc-22' })
            class Gc22 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({ name: 'gc-23', template: 'gc-23' })
            class Gc23 extends TestVM {
              public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
              public [hook](...args: any[]): any {
                return onResolve(super[hook].apply(this, args), () => {
                  throw new Error(`Synthetic test error in ${hook}`);
                });
              }
            }

            @route({
              path: ['', 'p1'],
              routes: [Gc11, Gc12, Gc13]
            })
            @customElement({ name: 'p-1', template: `p1 <au-viewport></au-viewport>` })
            class P1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

            @route({
              path: 'p2',
              routes: [Gc21, Gc22, Gc23]
            })
            @customElement({ name: 'p-2', template: `p2 <au-viewport></au-viewport>` })
            class P2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

            @route({
              routes: [P1, P2]
            })
            @customElement({
              name: 'my-app',
              template: `
            <a href="p1/gc-11"></a>
            <a href="p1/gc-12"></a>
            <a href="p1/gc-13"></a>
            <a href="p2/gc-21"></a>
            <a href="p2/gc-22"></a>
            <a href="p2/gc-23"></a>
            <au-viewport></au-viewport>`
            })
            class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

            const { router, mgr, tearDown, host } = await createFixture(Root);
            const [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));
            assert.html.textContent(host, 'p1 gc-11', `start - text`);

            // p1/gc-11 -> p1/gc-13 -> p1/gc-11 (restored)
            let phase = 'round#1';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            await click(p1gc13);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p1 gc-11', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'p-1', 'gc-11', 'p-1', 'gc-13'));

            // p1/gc-11 -> p1/gc-12
            phase = 'round#2';
            await click(p1gc12);
            assert.html.textContent(host, 'p1 gc-12', `${phase} - text`);

            // p1/gc-12 -> p2/gc-22
            phase = 'round#3';
            await click(p2gc22);
            assert.html.textContent(host, 'p2 gc-22', `${phase} - text`);

            // p2/gc-22 -> p2/gc-23 -> p2/gc-22 (restored)
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase = 'round#4');
            await click(p2gc23);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p2 gc-22', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'p-2', 'gc-22', 'p-2', 'gc-23'));

            // p2/gc-22 -> p1/gc-13 -> p2/gc-22 (restored)
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase = 'round#5');
            await click(p1gc13);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p2 gc-22', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'p-2', 'gc-22', 'p-1', 'gc-13'));

            // the router's load API yields the same result
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase = 'round#6');
            try {
              await router.load('p1/gc-13');
              assert.fail('expected error');
            } catch (ex) {
              /* noop */
            }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p2 gc-22', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'p-2', 'gc-22', 'p-1', 'gc-13'));

            await tearDown();
          });

          it(`error thrown from ${hook} - child`, async function () {
            const hookSpec = HookSpecs.create(ticks);
            @route(['', 'gc-11'])
            @customElement({ name: 'gc-11', template: 'gc-11' })
            class Gc11 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({ name: 'gc-12', template: 'gc-12' })
            class Gc12 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({ name: 'gc-13', template: 'gc-13' })
            class Gc13 extends TestVM {
              public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
              public [hook](...args: any[]): any {
                return onResolve(super[hook].apply(this, args), () => {
                  throw new Error(`Synthetic test error in ${hook}`);
                });
              }
            }

            @route(['', 'gc-21'])
            @customElement({ name: 'gc-21', template: 'gc-21' })
            class Gc21 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({ name: 'gc-22', template: 'gc-22' })
            class Gc22 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({ name: 'gc-23', template: 'gc-23' })
            class Gc23 extends TestVM {
              public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
              public [hook](...args: any[]): any {
                return onResolve(super[hook].apply(this, args), () => {
                  throw new Error(`Synthetic test error in ${hook}`);
                });
              }
            }

            @route({
              path: ['', 'p1'],
              routes: [Gc11, Gc12, Gc13]
            })
            @customElement({
              name: 'p-1', template: `
            <a href="gc-11"></a>
            <a href="gc-12"></a>
            <a href="gc-13"></a>
            <a href="../p2/gc-21"></a>
            <a href="../p2/gc-22"></a>
            <a href="../p2/gc-23"></a>
            p1
            <au-viewport></au-viewport>` })
            class P1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

            @route({
              path: 'p2',
              routes: [Gc21, Gc22, Gc23]
            })
            @customElement({
              name: 'p-2', template: `
            <a href="../p1/gc-11"></a>
            <a href="../p1/gc-12"></a>
            <a href="../p1/gc-13"></a>
            <a href="gc-21"></a>
            <a href="gc-22"></a>
            <a href="gc-23"></a>
            p2 <au-viewport></au-viewport>` })
            class P2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

            @route({
              routes: [P1, P2]
            })
            @customElement({
              name: 'my-app',
              template: `<au-viewport></au-viewport>`
            })
            class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

            const { router, mgr, tearDown, host } = await createFixture(Root);
            let [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));
            assert.html.textContent(host, 'p1 gc-11', `start - text`);

            // p1/gc-11 -> p1/gc-13 -> p1/gc-11 (restored)
            let phase = 'round#1';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            await click(p1gc13);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p1 gc-11', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'p-1', 'gc-11', 'p-1', 'gc-13'));
            [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));

            // p1/gc-11 -> p1/gc-12
            phase = 'round#2';
            await click(p1gc12);
            assert.html.textContent(host, 'p1 gc-12', `${phase} - text`);

            // p1/gc-12 -> p2/gc-22
            phase = 'round#3';
            [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));
            await click(p2gc22);
            assert.html.textContent(host, 'p2 gc-22', `${phase} - text`);
            [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));

            // p2/gc-22 -> p2/gc-23 -> p2/gc-22 (restored)
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase = 'round#4');
            await click(p2gc23);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p2 gc-22', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'p-2', 'gc-22', 'p-2', 'gc-23'));
            [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));

            // p2/gc-22 -> p1/gc-13 -> p2/gc-22 (restored)
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase = 'round#5');
            await click(p1gc13);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p2 gc-22', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'p-2', 'gc-22', 'p-1', 'gc-13'));

            await tearDown();
          });

          it(`error thrown from ${hook} - grand-child`, async function () {
            const hookSpec = HookSpecs.create(ticks);
            @route(['', 'gc-11'])
            @customElement({
              name: 'gc-11', template: `
            <a href="../gc-11"></a>
            <a href="../gc-12"></a>
            <a href="../gc-13"></a>
            <a href="../../p2/gc-21"></a>
            <a href="../../p2/gc-22"></a>
            <a href="../../p2/gc-23"></a>
            gc-11` })
            class Gc11 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({
              name: 'gc-12', template: `
            <a href="../gc-11"></a>
            <a href="../gc-12"></a>
            <a href="../gc-13"></a>
            <a href="../../p2/gc-21"></a>
            <a href="../../p2/gc-22"></a>
            <a href="../../p2/gc-23"></a>
            gc-12` })
            class Gc12 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({ name: 'gc-13', template: 'gc-13' })
            class Gc13 extends TestVM {
              public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
              public [hook](...args: any[]): any {
                return onResolve(super[hook].apply(this, args), () => {
                  throw new Error(`Synthetic test error in ${hook}`);
                });
              }
            }

            @route(['', 'gc-21'])
            @customElement({
              name: 'gc-21', template: `
            <a href="../../p1/gc-11"></a>
            <a href="../../p1/gc-12"></a>
            <a href="../../p1/gc-13"></a>
            <a href="../gc-21"></a>
            <a href="../gc-22"></a>
            <a href="../gc-23"></a>
            gc-21` })
            class Gc21 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({
              name: 'gc-22', template: `
            <a href="../../p1/gc-11"></a>
            <a href="../../p1/gc-12"></a>
            <a href="../../p1/gc-13"></a>
            <a href="../gc-21"></a>
            <a href="../gc-22"></a>
            <a href="../gc-23"></a>
            gc-22` })
            class Gc22 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
            @customElement({ name: 'gc-23', template: 'gc-23' })
            class Gc23 extends TestVM {
              public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
              public [hook](...args: any[]): any {
                return onResolve(super[hook].apply(this, args), () => {
                  throw new Error(`Synthetic test error in ${hook}`);
                });
              }
            }

            @route({
              path: ['', 'p1'],
              routes: [Gc11, Gc12, Gc13]
            })
            @customElement({
              name: 'p-1', template: `
            p1
            <au-viewport></au-viewport>` })
            class P1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

            @route({
              path: 'p2',
              routes: [Gc21, Gc22, Gc23]
            })
            @customElement({
              name: 'p-2', template: `
            p2 <au-viewport></au-viewport>` })
            class P2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

            @route({
              routes: [P1, P2]
            })
            @customElement({
              name: 'my-app',
              template: `<au-viewport></au-viewport>`
            })
            class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

            const { router, mgr, tearDown, host } = await createFixture(Root);
            let [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));
            assert.html.textContent(host, 'p1 gc-11', `start - text`);

            // p1/gc-11 -> p1/gc-13 -> p1/gc-11 (restored)
            let phase = 'round#1';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            await click(p1gc13);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p1 gc-11', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'p-1', 'gc-11', 'p-1', 'gc-13'));
            [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));

            // p1/gc-11 -> p1/gc-12
            phase = 'round#2';
            await click(p1gc12);
            assert.html.textContent(host, 'p1 gc-12', `${phase} - text`);
            [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));

            // p1/gc-12 -> p2/gc-22
            phase = 'round#3';
            await click(p2gc22);
            assert.html.textContent(host, 'p2 gc-22', `${phase} - text`);
            [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));

            // p2/gc-22 -> p2/gc-23 -> p2/gc-22 (restored)
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase = 'round#4');
            await click(p2gc23);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p2 gc-22', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'p-2', 'gc-22', 'p-2', 'gc-23'));
            [_p1gc11, p1gc12, p1gc13, _p2gc21, p2gc22, p2gc23] = Array.from(host.querySelectorAll('a'));

            // p2/gc-22 -> p1/gc-13 -> p2/gc-22 (restored)
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase = 'round#5');
            await click(p1gc13);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p2 gc-22', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase, 'p-2', 'gc-22', 'p-1', 'gc-13'));

            await tearDown();
          });
        }
      });

      describe('siblings', function () {

        function createCes(hook: string) {
          const hookSpec = HookSpecs.create(ticks);
          @route('a')
          @customElement({ name: 'ce-a', template: 'a' })
          class A extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          @route('b')
          @customElement({ name: 'ce-b', template: 'b' })
          class B extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          @route('c')
          @customElement({ name: 'ce-c', template: 'c' })
          class C extends TestVM {
            public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
            public [hook](...args: any[]): any {
              return onResolve(super[hook](...args), () => {
                throw new Error(`Synthetic test error in ${hook}`);
              });
            }
          }

          @route({
            routes: [A, B, C]
          })
          @customElement({
            name: 'my-app',
            template: `
            <a load.bind="['a', 'b']"></a>
            <a load.bind="['a', 'c']"></a>
            <a load.bind="['b', 'a']"></a>
            <a load.bind="['c', 'b']"></a>
            <au-viewport name="$1"></au-viewport><au-viewport name="$2"></au-viewport>`
          })
          class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          return Root;
        }

        type Phase = 'round#2' | 'round#4';
        function* getTestData(): Generator<[hook: HookName, getExpectedErrorLog: (phase: Phase) => any[]]> {
          yield [
            'canLoad',
            function getExpectedErrorLog(phase: Phase) {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['ce-b'], ticks, 'canUnload'),
                  ...$(phase, ['ce-c'], ticks, 'canLoad'),
                ];
                case 'round#4':
                  return [
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canUnload'),
                    ...$(phase, ['ce-c', 'ce-b'], ticks, 'canLoad'),
                  ];
              }
            }
          ];
          yield [
            'loading',
            function getExpectedErrorLog(phase: Phase) {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['ce-b'], ticks, 'canUnload'),
                  ...$(phase, ['ce-c'], ticks, 'canLoad'),
                  ...$(phase, ['ce-b'], ticks, 'unloading'),
                  ...$(phase, ['ce-c'], ticks, 'loading'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-c'], ticks, 'dispose'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'canLoad'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'loading'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
                case 'round#4':
                  return [
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canUnload'),
                    ...$(phase, ['ce-c', 'ce-b'], ticks, 'canLoad'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'unloading'),
                    ...$(phase, ['ce-c'], ticks, 'loading'),
                    ...$(phase, ['ce-b'], ticks, 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-c'], ticks, 'dispose'),
                    ...$(phase, ['ce-a'], ticks, 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canLoad'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'loading'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ];
              }
            }
          ];
          yield [
            'binding',
            function getExpectedErrorLog(phase: Phase) {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['ce-b'], ticks, 'canUnload'),
                  ...$(phase, ['ce-c'], ticks, 'canLoad'),
                  ...$(phase, ['ce-b'], ticks, 'unloading'),
                  ...$(phase, ['ce-c'], ticks, 'loading'),
                  ...$(phase, ['ce-b'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-c'], ticks, 'binding'),
                  ...$(phase, ['ce-a'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-c'], ticks, 'dispose'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'canLoad'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'loading'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
                case 'round#4':
                  return [
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canUnload'),
                    ...$(phase, ['ce-c', 'ce-b'], ticks, 'canLoad'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'unloading'),
                    ...$(phase, ['ce-c', 'ce-b'], ticks, 'loading'),
                    ...$(phase, ['ce-b'], ticks, 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-c'], ticks, 'binding', 'dispose'),
                    ...$(phase, ['ce-a'], ticks, 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-b'], ticks, 'dispose'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canLoad'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'loading'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ];
              }
            }
          ];
          yield [
            'bound',
            function getExpectedErrorLog(phase: Phase) {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['ce-b'], ticks, 'canUnload'),
                  ...$(phase, ['ce-c'], ticks, 'canLoad'),
                  ...$(phase, ['ce-b'], ticks, 'unloading'),
                  ...$(phase, ['ce-c'], ticks, 'loading'),
                  ...$(phase, ['ce-b'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-c'], ticks, 'binding', 'bound'),
                  ...$(phase, ['ce-a'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-c'], ticks, 'unbinding', 'dispose'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'canLoad'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'loading'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
                case 'round#4':
                  return [
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canUnload'),
                    ...$(phase, ['ce-c', 'ce-b'], ticks, 'canLoad'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'unloading'),
                    ...$(phase, ['ce-c', 'ce-b'], ticks, 'loading'),
                    ...$(phase, ['ce-b'], ticks, 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-c'], ticks, 'binding', 'bound', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-a'], ticks, 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-b'], ticks, 'dispose'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canLoad'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'loading'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ];
              }
            }
          ];
          yield [
            'attaching',
            function getExpectedErrorLog(phase: string) {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['ce-b'], ticks, 'canUnload'),
                  ...$(phase, ['ce-c'], ticks, 'canLoad'),
                  ...$(phase, ['ce-b'], ticks, 'unloading'),
                  ...$(phase, ['ce-c'], ticks, 'loading'),
                  ...$(phase, ['ce-b'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-c'], ticks, 'binding', 'bound', 'attaching'),
                  ...$(phase, ['ce-a'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-c'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'canLoad'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'loading'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
                case 'round#4':
                  return [
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canUnload'),
                    ...$(phase, ['ce-c', 'ce-b'], ticks, 'canLoad'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'unloading'),
                    ...$(phase, ['ce-c', 'ce-b'], ticks, 'loading'),
                    ...$(phase, ['ce-b'], ticks, 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-c'], ticks, 'binding', 'bound', 'attaching', 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-a'], ticks, 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-b'], ticks, 'dispose'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canLoad'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'loading'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ];
              }
            }
          ];
          yield [
            'attached',
            function getExpectedErrorLog(phase: Phase) {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['ce-b'], ticks, 'canUnload'),
                  ...$(phase, ['ce-c'], ticks, 'canLoad'),
                  ...$(phase, ['ce-b'], ticks, 'unloading'),
                  ...$(phase, ['ce-c'], ticks, 'loading'),
                  ...$(phase, ['ce-b'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-c'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['ce-a'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-c'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'canLoad'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'loading'),
                  ...$(phase, ['ce-a', 'ce-b'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
                case 'round#4':
                  return [
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canUnload'),
                    ...$(phase, ['ce-c', 'ce-b'], ticks, 'canLoad'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'unloading'),
                    ...$(phase, ['ce-c', 'ce-b'], ticks, 'loading'),
                    ...$(phase, ['ce-b'], ticks, 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-c'], ticks, 'binding', 'bound', 'attaching', 'attached', 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-a'], ticks, 'detaching', 'unbinding', 'dispose'),
                    ...$(phase, ['ce-b'], ticks, 'dispose'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'canLoad'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'loading'),
                    ...$(phase, ['ce-b', 'ce-a'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ];
              }
            }
          ];
        }

        for (const [hook, getExpectedErrorLog] of getTestData()) {
          it(`error thrown from ${hook}`, async function () {
            const { router, mgr, tearDown, host } = await createFixture(createCes(hook));

            const [ab, ac, ba, cb] = Array.from(host.querySelectorAll('a'));

            let phase = 'round#1';
            await click(ab);
            assert.html.textContent(host, 'ab', `${phase} - text`);

            phase = 'round#2';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            await click(ac);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            assert.html.textContent(host, 'ab', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase as Phase));

            phase = 'round#3';
            await click(ba);
            assert.html.textContent(host, 'ba', `${phase} - text`);

            phase = 'round#4';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            await click(cb);
            try {
              await router['currentTr'].promise;
              assert.fail('expected error');
            } catch { /* noop */ }
            assert.html.textContent(host, 'ba', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase as Phase));

            await tearDown();
          });
        }
      });

      describe('parentsiblings-childsiblings', function () {
        function createCes(hook: string) {
          const hookSpec = HookSpecs.create(ticks);
          @customElement({ name: 'gc-11', template: 'gc-11' })
          class Gc11 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
          @customElement({ name: 'gc-12', template: 'gc-12' })
          class Gc12 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
          @customElement({ name: 'gc-13', template: 'gc-13' })
          class Gc13 extends TestVM {
            public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
            public [hook](...args: any[]): any {
              return onResolve(super[hook](...args), () => {
                throw new Error(`Synthetic test error in ${hook}`);
              });
            }
          }
          @customElement({ name: 'gc-21', template: 'gc-21' })
          class Gc21 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
          @customElement({ name: 'gc-22', template: 'gc-22' })
          class Gc22 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }
          @customElement({ name: 'gc-23', template: 'gc-23' })
          class Gc23 extends TestVM {
            public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
            public [hook](...args: any[]): any {
              return onResolve(super[hook](...args), () => {
                throw new Error(`Synthetic test error in ${hook}`);
              });
            }
          }

          @route({
            routes: [
              { path: 'gc-11', component: Gc11 },
              { path: 'gc-12', component: Gc12 },
              { path: 'gc-13', component: Gc13 },
            ]
          })
          @customElement({ name: 'p-1', template: 'p1 <au-viewport name="$1"></au-viewport><au-viewport name="$2"></au-viewport>' })
          class P1 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          @route({
            routes: [
              { path: 'gc-21', component: Gc21 },
              { path: 'gc-22', component: Gc22 },
              { path: 'gc-23', component: Gc23 },
            ]
          })
          @customElement({ name: 'p-2', template: 'p2 <au-viewport name="$1"></au-viewport><au-viewport name="$2"></au-viewport>' })
          class P2 extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          @route({
            routes: [
              { path: 'p1', component: P1 },
              { path: 'p2', component: P2 },
            ]
          })
          @customElement({
            name: 'my-app',
            template: '<au-viewport name="$1"></au-viewport> <au-viewport name="$2"></au-viewport>'
          })
          class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

          return Root;
        }

        type Phase = 'round#2' | 'round#4';
        function* getTestData(): Generator<[hook: HookName, getExpectedErrorLog: (phase: Phase) => any[]]> {
          yield [
            'canLoad',
            (phase: Phase) => {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['gc-11', 'gc-12', 'gc-21', 'gc-22'], ticks, 'canUnload'),
                  ...$(phase, ['gc-13'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12'], ticks, 'canUnload'),
                ];
                case 'round#4': return [
                  ...$(phase, ['gc-22', 'gc-21', 'gc-12', 'gc-11', 'p-2', 'p-1'], ticks, 'canUnload'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2', 'gc-12', 'gc-11', 'p-1'], ticks, 'unloading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),

                  // dispose the old stuffs
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'detaching'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'unbinding'),
                  ...$(phase, ['p-2', 'gc-22', 'gc-21'], ticks, 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'detaching'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'unbinding'),
                  ...$(phase, ['p-1', 'gc-12', 'gc-11'], ticks, 'dispose'),
                  ...$(phase, ['p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),

                  // start loading new stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'canLoad'), // <-- this is the error

                  // dispose the new stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load the old stuffs
                  ...$(phase, ['p-2', 'p-1'], ticks, 'canLoad'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'loading'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'loading'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'loading'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
              }
            }
          ];

          yield [
            'loading',
            (phase: Phase) => {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['gc-11', 'gc-12', 'gc-21', 'gc-22'], ticks, 'canUnload'),
                  ...$(phase, ['gc-13'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12'], ticks, 'unloading'),

                  ...$(phase, ['gc-13'], ticks, 'loading'), // <-- this is the error

                  // dispose old stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-13'], ticks, 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-21', 'gc-22', 'p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load old stuffs
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'canLoad'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'loading'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
                case 'round#4': return [
                  ...$(phase, ['gc-22', 'gc-21', 'gc-12', 'gc-11', 'p-2', 'p-1'], ticks, 'canUnload'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2', 'gc-12', 'gc-11', 'p-1'], ticks, 'unloading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),

                  // dispose the old stuffs
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'detaching'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'unbinding'),
                  ...$(phase, ['p-2', 'gc-22', 'gc-21'], ticks, 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'detaching'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'unbinding'),
                  ...$(phase, ['p-1', 'gc-12', 'gc-11'], ticks, 'dispose'),
                  ...$(phase, ['p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),

                  // start loading new stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'canLoad'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'loading'), // <-- this is the error

                  // dispose the new stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'dispose'),
                  ...$(phase, ['p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load the old stuffs
                  ...$(phase, ['p-2', 'p-1'], ticks, 'canLoad'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'loading'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'loading'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'loading'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
              }
            }
          ];

          yield [
            'binding',
            (phase: Phase) => {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['gc-11', 'gc-12', 'gc-21', 'gc-22'], ticks, 'canUnload'),
                  ...$(phase, ['gc-13'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12'], ticks, 'unloading'),

                  ...$(phase, ['gc-13'], ticks, 'loading'),
                  ...$(phase, ['gc-12'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-13'], ticks, 'binding'), // <-- this is the error

                  // dispose old stuffs
                  ...$(phase, ['gc-11'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-13'], ticks, 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-21', 'gc-22', 'p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load old stuffs
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'canLoad'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'loading'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
                case 'round#4': return [
                  ...$(phase, ['gc-22', 'gc-21', 'gc-12', 'gc-11', 'p-2', 'p-1'], ticks, 'canUnload'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2', 'gc-12', 'gc-11', 'p-1'], ticks, 'unloading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),

                  // dispose the old stuffs
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'detaching'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'unbinding'),
                  ...$(phase, ['p-2', 'gc-22', 'gc-21'], ticks, 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'detaching'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'unbinding'),
                  ...$(phase, ['p-1', 'gc-12', 'gc-11'], ticks, 'dispose'),
                  ...$(phase, ['p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),

                  // start loading new stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'canLoad'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'loading'),
                  ...$(phase, ['gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-23'], ticks, 'binding'), // <- this is the error

                  // dispose the new stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-21'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-23'], ticks, 'dispose'),
                  ...$(phase, ['p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load the old stuffs
                  ...$(phase, ['p-2', 'p-1'], ticks, 'canLoad'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'loading'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'loading'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'loading'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
              }
            }
          ];

          yield [
            'bound',
            (phase: Phase) => {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['gc-11', 'gc-12', 'gc-21', 'gc-22'], ticks, 'canUnload'),
                  ...$(phase, ['gc-13'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12'], ticks, 'unloading'),

                  ...$(phase, ['gc-13'], ticks, 'loading'),
                  ...$(phase, ['gc-12'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-13'], ticks, 'binding', 'bound'), // <-- this is the error

                  // dispose old stuffs
                  ...$(phase, ['gc-11'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-13'], ticks, 'unbinding', 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-21', 'gc-22', 'p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load old stuffs
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'canLoad'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'loading'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
                case 'round#4': return [
                  ...$(phase, ['gc-22', 'gc-21', 'gc-12', 'gc-11', 'p-2', 'p-1'], ticks, 'canUnload'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2', 'gc-12', 'gc-11', 'p-1'], ticks, 'unloading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),

                  // dispose the old stuffs
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'detaching'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'unbinding'),
                  ...$(phase, ['p-2', 'gc-22', 'gc-21'], ticks, 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'detaching'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'unbinding'),
                  ...$(phase, ['p-1', 'gc-12', 'gc-11'], ticks, 'dispose'),
                  ...$(phase, ['p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),

                  // start loading new stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'canLoad'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'loading'),
                  ...$(phase, ['gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-23'], ticks, 'binding', 'bound'), // <- this is the error

                  // dispose the new stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-21'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-23'], ticks, 'unbinding', 'dispose'),
                  ...$(phase, ['p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load the old stuffs
                  ...$(phase, ['p-2', 'p-1'], ticks, 'canLoad'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'loading'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'loading'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'loading'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
              }
            }
          ];

          yield [
            'attaching',
            (phase: Phase) => {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['gc-11', 'gc-12', 'gc-21', 'gc-22'], ticks, 'canUnload'),
                  ...$(phase, ['gc-13'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12'], ticks, 'unloading'),

                  ...$(phase, ['gc-13'], ticks, 'loading'),
                  ...$(phase, ['gc-12'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-13'], ticks, 'binding', 'bound', 'attaching'), // <-- this is the error

                  // dispose old stuffs
                  ...$(phase, ['gc-11', 'gc-13', 'p-1'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-21', 'gc-22', 'p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load old stuffs
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'canLoad'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'loading'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
                case 'round#4': return [
                  ...$(phase, ['gc-22', 'gc-21', 'gc-12', 'gc-11', 'p-2', 'p-1'], ticks, 'canUnload'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2', 'gc-12', 'gc-11', 'p-1'], ticks, 'unloading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),

                  // dispose the old stuffs
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'detaching'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'unbinding'),
                  ...$(phase, ['p-2', 'gc-22', 'gc-21'], ticks, 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'detaching'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'unbinding'),
                  ...$(phase, ['p-1', 'gc-12', 'gc-11'], ticks, 'dispose'),
                  ...$(phase, ['p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),

                  // start loading new stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'canLoad'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'loading'),
                  ...$(phase, ['gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-23'], ticks, 'binding', 'bound', 'attaching'), // <- this is the error

                  // dispose the new stuffs
                  ...$(phase, ['gc-11', 'gc-12', 'p-1'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-21', 'gc-23', 'p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load the old stuffs
                  ...$(phase, ['p-2', 'p-1'], ticks, 'canLoad'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'loading'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'loading'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'loading'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
              }
            }
          ];

          yield [
            'attached',
            (phase: Phase) => {
              switch (phase) {
                case 'round#2': return [
                  ...$(phase, ['gc-11', 'gc-12', 'gc-21', 'gc-22'], ticks, 'canUnload'),
                  ...$(phase, ['gc-13'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12'], ticks, 'unloading'),

                  ...$(phase, ['gc-13'], ticks, 'loading'),
                  ...$(phase, ['gc-12'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-13'], ticks, 'binding', 'bound', 'attaching', 'attached'), // <-- this is the error

                  // dispose old stuffs
                  ...$(phase, ['gc-11', 'gc-13', 'p-1'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-21', 'gc-22', 'p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load old stuffs
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'canLoad'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'loading'),
                  ...$(phase, ['gc-21', 'gc-22'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
                case 'round#4': return [
                  ...$(phase, ['gc-22', 'gc-21', 'gc-12', 'gc-11', 'p-2', 'p-1'], ticks, 'canUnload'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2', 'gc-12', 'gc-11', 'p-1'], ticks, 'unloading'),
                  ...$(phase, ['p-1', 'p-2'], ticks, 'loading'),

                  // dispose the old stuffs
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'detaching'),
                  ...$(phase, ['gc-22', 'gc-21', 'p-2'], ticks, 'unbinding'),
                  ...$(phase, ['p-2', 'gc-22', 'gc-21'], ticks, 'dispose'),
                  ...$(phase, ['p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'detaching'),
                  ...$(phase, ['gc-12', 'gc-11', 'p-1'], ticks, 'unbinding'),
                  ...$(phase, ['p-1', 'gc-12', 'gc-11'], ticks, 'dispose'),
                  ...$(phase, ['p-2'], ticks, 'binding', 'bound', 'attaching', 'attached'),

                  // start loading new stuffs
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'canLoad'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'loading'),
                  ...$(phase, ['gc-11', 'gc-12'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'canLoad'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'loading'),
                  ...$(phase, ['gc-21', 'gc-23'], ticks, 'binding', 'bound', 'attaching', 'attached'), // <- this is the error

                  // dispose the new stuffs
                  ...$(phase, ['gc-11', 'gc-12', 'p-1'], ticks, 'detaching', 'unbinding', 'dispose'),
                  ...$(phase, ['gc-21', 'gc-23', 'p-2'], ticks, 'detaching', 'unbinding', 'dispose'),

                  // load the old stuffs
                  ...$(phase, ['p-2', 'p-1'], ticks, 'canLoad'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'loading'),
                  ...$(phase, ['p-2', 'p-1'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'canLoad'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'loading'),
                  ...$(phase, ['gc-22', 'gc-21'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'canLoad'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'loading'),
                  ...$(phase, ['gc-12', 'gc-11'], ticks, 'binding', 'bound', 'attaching', 'attached'),
                ];
              }
            }
          ];
        }

        for (const [hook, getExpectedErrorLog] of getTestData()) {
          it(`error thrown from ${hook}`, async function () {

            const { router, mgr, tearDown, host } = await createFixture(createCes(hook));

            // load p1@$1/(gc-11@$1+gc-12@$2)+p2@$2/(gc-21@$1+gc-22@$2)
            let phase = 'round#1';
            await router.load([{ component: 'p1', viewport: '$1', children: [{ component: 'gc-11', viewport: '$1' }, { component: 'gc-12', viewport: '$2' }] }, { component: 'p2', viewport: '$2', children: [{ component: 'gc-21', viewport: '$1' }, { component: 'gc-22', viewport: '$2' }] }]);
            assert.html.textContent(host, 'p1 gc-11gc-12 p2 gc-21gc-22', `${phase} - text`);

            // load p1@$1/(gc-11@$1+gc-13@$2)+p2@$2/(gc-21@$1+gc-22@$2)
            phase = 'round#2';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            try {
              await router.load([{ component: 'p1', viewport: '$1', children: [{ component: 'gc-11', viewport: '$1' }, { component: 'gc-13', viewport: '$2' }] }, { component: 'p2', viewport: '$2', children: [{ component: 'gc-21', viewport: '$1' }, { component: 'gc-22', viewport: '$2' }] }]);
              assert.fail(`${phase} - expected error`);
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p1 gc-11gc-12 p2 gc-21gc-22', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase as Phase));

            // load p2@$1/(gc-22@$1+gc-21@$2)+p1@$2/(gc-12@$1+gc-11@$2)
            phase = 'round#3';
            await router.load([{ component: 'p2', viewport: '$1', children: [{ component: 'gc-22', viewport: '$1' }, { component: 'gc-21', viewport: '$2' }] }, { component: 'p1', viewport: '$2', children: [{ component: 'gc-12', viewport: '$1' }, { component: 'gc-11', viewport: '$2' }] }]);
            assert.html.textContent(host, 'p2 gc-22gc-21 p1 gc-12gc-11', `${phase} - text`);

            // load p1@$1/(gc-11@$1+gc-12@$2)+p2@$2/(gc-21@$1+gc-23@$2)
            phase = 'round#4';
            mgr.fullNotifyHistory.length = 0;
            mgr.setPrefix(phase);
            try {
              await router.load([{ component: 'p1', viewport: '$1', children: [{ component: 'gc-11', viewport: '$1' }, { component: 'gc-12', viewport: '$2' }] }, { component: 'p2', viewport: '$2', children: [{ component: 'gc-21', viewport: '$1' }, { component: 'gc-23', viewport: '$2' }] }]);
              assert.fail(`${phase} - expected error`);
            } catch { /* noop */ }
            await waitForQueuedTasks();
            assert.html.textContent(host, 'p2 gc-22gc-21 p1 gc-12gc-11', `${phase} - text`);
            verifyInvocationsEqual(mgr.fullNotifyHistory, getExpectedErrorLog(phase as Phase));

            await tearDown();
          });
        }
      });
    });
  });

  describe('error recovery from loaded hook', function () {
    const ticks = 0;

    function waitForQueuedTasks(): Promise<void> {
      return new Promise(r => setTimeout(r, 0));
    }

    function createComponents(hookSpec: HookSpecs) {
      @customElement({ name: 'ce-a', template: 'a' })
      class A extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      @customElement({ name: 'ce-b', template: 'b' })
      class B extends TestVM {
        public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); }
        protected $loaded(): void {
          throw new Error('loaded hook failure');
        }
      }

      @route({
        routes: [
          { path: ['', 'a'], component: A, title: 'A' },
          { path: 'b', component: B, title: 'B' },
        ]
      })
      @customElement({ name: 'my-app', template: '<au-viewport></au-viewport>' })
      class Root extends TestVM { public constructor() { super(resolve(INotifierManager), resolve(IPlatform), hookSpec); } }

      return { Root, A, B };
    }

    it('restores previous route when recovery is enabled', async function () {
      const hookSpec = HookSpecs.create(ticks);
      const { Root, A, B } = createComponents(hookSpec);
      const { router, mgr, tearDown, host } = await createFixture(Root, [A, B]);

      let phase = 'round#1';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      await router.load('a');
      await waitForQueuedTasks();
      assert.html.textContent(host, 'a', `${phase} - text`);

      phase = 'round#2';
      mgr.fullNotifyHistory.length = 0;
      mgr.setPrefix(phase);
      try {
        await router.load('b');
        assert.fail(`${phase} - expected loaded hook error`);
      } catch (err) {
        assert.match((err as Error).message, /loaded hook failure/, `${phase} - should propagate loaded hook error`);
      }
      await waitForQueuedTasks();

      assert.html.textContent(host, 'a', `${phase} - text`);
      const history = mgr.fullNotifyHistory.slice();
      assert.ok(history.includes(`${phase}.ce-b.attached.enter`), `${phase} - failing component should reach attach stage`);
      assert.ok(history.includes(`${phase}.ce-a.binding.enter`), `${phase} - previous component should be rebound after recovery`);

      await tearDown();
    });

  });

  it('canUnload returns null/undefined -> unloading works', async function () {

    @customElement({ name: 'ce-a', template: 'a' })
    class A implements IRouteViewModel {
      public canUnload(_next: RN, _current: RN): boolean | Promise<boolean> { return null!; }
    }
    @customElement({ name: 'ce-b', template: 'b' })
    class B implements IRouteViewModel {
      public canUnload(_next: RN, _current: RN): boolean | Promise<boolean> { return undefined!; }
    }

    @route({
      routes: [
        { path: ['', 'a'], component: A, title: 'A' },
        { path: 'b', component: B, title: 'B' },
      ]
    })
    @customElement({
      name: 'my-app',
      template: `<au-viewport></au-viewport>`
    })
    class Root { }

    const { router, tearDown, host } = await createFixture(Root, [A, B]/* , LogLevel.trace */);

    assert.html.textContent(host, 'a', 'round#0');

    await router.load('b');
    assert.html.textContent(host, 'b', 'round#1');

    await router.load('a');
    assert.html.textContent(host, 'a', 'round#2');

    await tearDown();
  });

  it('canLoad returns null/undefined -> loading works', async function () {

    @customElement({ name: 'ce-a', template: 'a' })
    class A implements IRouteViewModel {
      public canLoad(_params: P, _next: RN, _current: RN): boolean | NI | NI[] | Promise<boolean | NI | NI[]> { return null!; }
    }
    @customElement({ name: 'ce-b', template: 'b' })
    class B implements IRouteViewModel {
      public canLoad(_params: P, _next: RN, _current: RN): boolean | NI | NI[] | Promise<boolean | NI | NI[]> { return undefined!; }
    }

    @route({
      routes: [
        { path: ['', 'a'], component: A, title: 'A' },
        { path: 'b', component: B, title: 'B' },
      ]
    })
    @customElement({
      name: 'my-app',
      template: `<au-viewport></au-viewport>`
    })
    class Root { }

    const { router, tearDown, host } = await createFixture(Root, [A, B]/* , LogLevel.trace */);

    assert.html.textContent(host, 'a', 'round#0');

    await router.load('b');
    assert.html.textContent(host, 'b', 'round#1');

    await router.load('a');
    assert.html.textContent(host, 'a', 'round#2');

    await tearDown();
  });

  it('canLoad returns routing instruction -> redirects', async function () {

    @customElement({ name: 'ce-a', template: 'a' })
    class A implements IRouteViewModel { }
    @customElement({ name: 'ce-b', template: 'b' })
    class B { }

    @customElement({ name: 'ce-c', template: 'c' })
    class C implements IRouteViewModel {
      public canLoad(_params: P, _next: RN, _current: RN): boolean | NI | NI[] | Promise<boolean | NI | NI[]> { return 'b'; }
    }

    @route({
      routes: [
        { path: ['', 'a'], component: A, title: 'A' },
        { path: 'b', component: B, title: 'B' },
        { path: 'c', component: C, title: 'C' },
      ]
    })
    @customElement({
      name: 'my-app',
      template: `<au-viewport></au-viewport>`
    })
    class Root { }

    const { router, tearDown, host } = await createFixture(Root, [A, B, C]/* , LogLevel.trace */);

    assert.html.textContent(host, 'a', 'round#0');

    await router.load('c');
    assert.html.textContent(host, 'b', 'round#1');

    await tearDown();
  });
});
