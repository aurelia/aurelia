import { tasksSettled } from '@aurelia/runtime';
import {
  CustomElement,
  ICustomElementController,
  LifecycleHooks,
} from '@aurelia/runtime-html';
import {
  assert,
  createFixture,
} from '@aurelia/testing';

class Deferred {
  public readonly promise: Promise<void>;
  public resolve!: () => void;
  public reject!: (reason: unknown) => void;

  public constructor() {
    this.promise = new Promise<void>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
  }
}

describe('3-runtime-html/controller.descendant-rejection.spec.ts', function () {
  it('keeps a descendant rejection on the initiator boundary without a host-unhandled duplicate', async function () {
    const activation = new Deferred();
    const error = new Error('descendant activation failed');
    const Child = CustomElement.define({ name: 'rejecting-descendant', template: 'child' }, class {
      public attaching(): Promise<void> {
        return activation.promise;
      }
    });
    const fixture = createFixture(
      '<rejecting-descendant></rejecting-descendant>',
      class App {},
      [Child],
      false,
    );
    const unhandled = observeUnhandledRejections();

    try {
      const hookFailure = captureRejection(activation.promise);
      const start = fixture.start();
      assert.instanceOf(start, Promise);
      const startFailure = captureRejection(start as Promise<void>);

      activation.reject(error);

      assert.strictEqual(await hookFailure, error, 'the application hook Promise keeps its original rejection');
      assert.strictEqual(await startFailure, error, 'the initiator reports the original descendant error');
      await waitForUnhandledRejection();
      assert.deepStrictEqual(unhandled.reasons, []);
      assert.strictEqual(fixture.torn, true);
    } finally {
      unhandled.dispose();
    }
  });

  for (const [hook, template] of [
    ['binding', '<pane-host if.bind="step === 1"></pane-host><i else>other</i>'],
    ['attached', '<div switch.bind="step"><pane-host case.bind="1"></pane-host><i default-case>other</i></div>'],
    ['bound', '<div if.bind="step === 1"><pane-host if.bind="true"></pane-host></div><i else>other</i>'],
    ['attaching', '<i if.bind="step === 0">first</i><pane-host else if.bind="step === 1"></pane-host><i else>other</i>'],
  ] as const) {
    it(`reports a value-driven ${hook} rejection once and can reopen and close the cached branch`, async function () {
      const error = new Error('load failed');
      let attempts = 0;
      let created = 0;
      let attached = 0;
      const Detail = CustomElement.define({ name: 'detail-pane', template: 'detail' }, class {
        public constructor() { ++created; }
        public [hook](): Promise<void> {
          return ++attempts === 1 ? Promise.reject(error) : Promise.resolve();
        }
      });
      const Pane = CustomElement.define({ name: 'pane-host', template: '<detail-pane></detail-pane>', dependencies: [Detail] }, class {
        public attached(): void { ++attached; }
      });
      const fixture = createFixture(template, { step: 0 }, [Pane]);
      const unhandled = observeUnhandledRejections();

      try {
        fixture.component.step = 1;
        await waitForUnhandledRejection();
        fixture.assertText('');
        assert.strictEqual(unhandled.reasons.length, 1);
        assert.strictEqual(unhandled.reasons[0], error);

        fixture.component.step = 2;
        fixture.assertText('other');
        fixture.component.step = 1;
        assert.strictEqual(await waitForMicrotasks(() => attached === 1), true);
        fixture.assertText('detail');
        assert.strictEqual(created, 1);
        fixture.component.step = 2;
        assert.strictEqual(await waitForMicrotasks(() => fixture.appHost.textContent === 'other'), true);
        await fixture.stop(true);
        await waitForUnhandledRejection();
        assert.strictEqual(unhandled.reasons.length, 1);
      } finally {
        unhandled.dispose();
      }
    });
  }

  for (const [owner, template, expected] of [
    ['if', '<detail-pane if.bind="details"></detail-pane>'],
    ['switch', '<div switch.bind="details"><detail-pane case.bind="true"></detail-pane></div>'],
    ['au-compose', '<au-compose component.bind="detail"></au-compose>'],
    ['au-compose with a queued replacement', '<au-compose component.bind="details ? detail : replacement"></au-compose>', 'replacement'],
  ]) {
    it(`does not replay a failed nested ${owner} activation through a queued change or outer cleanup`, async function () {
      const error = new Error('load failed');
      const loading = new Deferred();
      let attempts = 0;
      const Detail = CustomElement.define({ name: 'detail-pane', template: 'detail' }, class {
        public binding(): void | Promise<void> {
          if (++attempts === 1) return loading.promise;
        }
      });
      const Replacement = CustomElement.define({ name: 'replacement-pane', template: 'replacement' });
      const fixture = createFixture(
        `<section if.bind="open">${template}</section><i else>other</i>`,
        { open: false, details: true, detail: Detail, replacement: Replacement },
        [Detail],
      );
      const unhandled = observeUnhandledRejections();
      try {
        fixture.component.open = true;
        fixture.component.details = false;
        await tasksSettled();
        loading.reject(error);
        await waitForUnhandledRejection();
        assert.strictEqual(unhandled.reasons.length, 1);
        assert.strictEqual(unhandled.reasons[0], error);
        fixture.component.open = false;
        fixture.assertText('other');
        if (expected === void 0) fixture.component.details = true;
        fixture.component.open = true;
        fixture.assertText(expected ?? 'detail');
        await fixture.stop(true);
      } finally {
        unhandled.dispose();
      }
    });
  }

  for (const [owner, delay] of [['if', 'binding'], ['if', 'exit'], ['switch', 'exit'], ['switch', 'none']]) {
    it(`${owner} preserves a synchronous child error (async phase: ${delay})`, async function () {
      const error = new Error('invalid detail');
      let attempts = 0;
      const Detail = CustomElement.define({ name: 'detail-pane', template: 'detail' }, class {
        public binding(): void {
          if (++attempts === 1) throw error;
        }
      });
      const Pane = CustomElement.define({ name: 'pane-host', template: '<detail-pane></detail-pane>', dependencies: [Detail] }, class {
        public binding(): void | Promise<void> {
          if (delay === 'binding') return Promise.resolve();
        }
      });
      const Placeholder = CustomElement.define({ name: 'other-pane', template: 'other' }, class {
        public detaching(): void | Promise<void> {
          if (delay === 'exit') return Promise.resolve();
        }
      });
      const fixture = createFixture(
        owner === 'switch'
          ? '<div switch.bind="open"><pane-host case.bind="true"></pane-host><other-pane default-case></other-pane></div>'
          : '<pane-host if.bind="open"></pane-host><other-pane else></other-pane>',
        { open: false },
        [Pane, Placeholder],
      );
      const unhandled = observeUnhandledRejections();
      try {
        if (delay === 'none') {
          assert.throws(() => { fixture.component.open = true; }, error);
          await waitForUnhandledRejection();
          assert.deepStrictEqual(unhandled.reasons, []);
        } else {
          fixture.component.open = true;
          await waitForUnhandledRejection();
          assert.strictEqual(unhandled.reasons.length, 1);
          assert.strictEqual(unhandled.reasons[0], error);
        }
        fixture.component.open = false;
        fixture.assertText('other');
        fixture.component.open = true;
        assert.strictEqual(await waitForMicrotasks(() => fixture.appHost.textContent === 'detail'), true);
        await fixture.stop(true);
      } finally {
        unhandled.dispose();
      }
    });
  }

  for (const pending of ['parent', 'sibling', 'nested sibling', 'hook'] as const) {
    it(`reports the first failure without waiting for or reusing the pending ${pending}`, async function () {
      const activation = new Deferred();
      const remaining = new Deferred();
      const error = new Error('load failed');
      const events: string[] = [];
      const Detail = CustomElement.define({ name: 'detail-pane', template: 'detail' }, class {
        public binding(): Promise<void> { return activation.promise; }
      });
      const Hook = LifecycleHooks.define({}, class {
        public attaching(): Promise<void> { return activation.promise; }
      });
      const Pane = CustomElement.define({
        name: 'pane-host',
        template: pending === 'parent' ? '<detail-pane></detail-pane>' : 'pane',
        dependencies: pending === 'hook' ? [Hook] : [Detail],
      }, class {
        public readonly $controller!: ICustomElementController;
        public attaching(): void | Promise<void> {
          if (pending !== 'sibling') return remaining.promise;
        }
        public attached(): Promise<void> { return remaining.promise; }
        public detaching(): void { events.push(this.$controller.isActive ? 'active' : 'detach'); }
        public unbinding(): void { events.push('unbind'); }
      });
      const panes = pending === 'nested sibling'
        ? '<div if.bind="true"><pane-host></pane-host><detail-pane></detail-pane></div>'
        : `<pane-host></pane-host>${pending === 'sibling' ? '<detail-pane></detail-pane>' : ''}`;
      const fixture = createFixture(
        `<section if.bind="open">${panes}</section><i else>other</i>`,
        { open: false },
        [Pane, Detail],
      );
      const unhandled = observeUnhandledRejections();

      try {
        fixture.component.open = true;
        if (pending === 'sibling') fixture.component.open = false;
        activation.reject(error);
        await waitForUnhandledRejection();
        const before = events.slice();
        const reported = unhandled.reasons.slice();
        if (pending === 'parent' || pending === 'nested sibling') remaining.reject(new Error('late rejection'));
        else remaining.resolve();
        await waitForUnhandledRejection();

        assert.deepStrictEqual(before, []);
        assert.strictEqual(reported.length, 1);
        assert.strictEqual(reported[0], error);
        assert.strictEqual(unhandled.reasons.length, 1);
        assert.deepStrictEqual(events, ['detach', 'unbind']);
        fixture.component.open = false;
        fixture.assertText('other');
        await fixture.stop(true);
      } finally {
        unhandled.dispose();
      }
    });
  }

  it('keeps a descendant deactivation rejection on the stop boundary without a host-unhandled duplicate', async function () {
    const deactivation = new Deferred();
    const error = new Error('descendant deactivation failed');
    const Child = CustomElement.define({ name: 'rejecting-detaching-descendant', template: 'child' }, class {
      public detaching(): Promise<void> {
        return deactivation.promise;
      }
    });
    const fixture = createFixture(
      '<rejecting-detaching-descendant></rejecting-detaching-descendant>',
      class App {},
      [Child],
    );
    const unhandled = observeUnhandledRejections();

    try {
      const hookFailure = captureRejection(deactivation.promise);
      const stop = fixture.stop(true);
      assert.instanceOf(stop, Promise);
      const stopFailure = captureRejection(stop as Promise<void>);

      deactivation.reject(error);

      assert.strictEqual(await hookFailure, error, 'the application hook Promise keeps its original rejection');
      assert.strictEqual(await stopFailure, error, 'the stop initiator reports the original descendant error');
      await waitForUnhandledRejection();
      assert.deepStrictEqual(unhandled.reasons, []);
    } finally {
      unhandled.dispose();
      fixture.testHost.remove();
    }
  });
});

function observeUnhandledRejections(): { readonly reasons: unknown[]; readonly dispose: () => void } {
  const reasons: unknown[] = [];
  let dispose: () => void;

  if (typeof process !== 'undefined' && typeof process.on === 'function') {
    // Mocha re-emits the same Promise. Distinct rejections with the same reason still count.
    const seen = new Set<Promise<unknown>>();
    const handler = (reason: unknown, promise: Promise<unknown>): void => {
      if (!seen.has(promise)) {
        seen.add(promise);
        reasons.push(reason);
      }
    };
    process.on('unhandledRejection', handler);
    dispose = () => { process.off('unhandledRejection', handler); };
  } else {
    const handler = (event: PromiseRejectionEvent): void => {
      reasons.push(event.reason);
      event.preventDefault();
    };
    addEventListener('unhandledrejection', handler);
    dispose = () => { removeEventListener('unhandledrejection', handler); };
  }

  return { reasons, dispose };
}

async function captureRejection(promise: Promise<void>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail('Expected promise to reject');
}

async function waitForMicrotasks(predicate: () => boolean): Promise<boolean> {
  for (let i = 0; i < 20 && !predicate(); ++i) {
    await Promise.resolve();
  }
  return predicate();
}

function waitForUnhandledRejection(): Promise<void> {
  // Chrome reports unhandled rejections on a later host turn than Node.
  return new Promise(resolve => setTimeout(resolve, 50));
}
