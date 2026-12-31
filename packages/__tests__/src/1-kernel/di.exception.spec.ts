import { DI, IResolver, optional, Registration, resolve } from '@aurelia/kernel';
import { assert } from '@aurelia/testing';

describe('1-kernel/di.exception.spec.ts', function () {
  it('reports AUR0012 for an unregistered interface without a default', function () {
    const container = DI.createContainer();

    interface Foo {}

    const Foo = DI.createInterface<Foo>('Foo');
    const expectedError = /AUR0012.*Foo/;

    class Bar {
      public readonly foo: Foo = resolve(Foo);
    }

    assert.throws(() => container.get(Foo), expectedError, 'throws once');
    assert.throws(() => container.get(Foo), expectedError, 'throws twice'); // regression test
    assert.throws(() => container.getResolver(Foo, true), expectedError, 'throws from auto-registering getResolver');
    assert.strictEqual(container.getResolver(Foo, false), null, 'does not throw when auto-registration is disabled');
    assert.throws(() => container.get(Bar), expectedError, 'throws on inject into');
  });

  it('cyclic dependency', function () {
    const container = DI.createContainer();
    interface IFoo {
      parent: IFoo | null;
    }
    const IFoo = DI.createInterface<IFoo>('IFoo', x => x.singleton(Foo));
    class Foo {
      public parent: IFoo = resolve(optional(IFoo));
    }

    let ex;
    try {
      container.get(IFoo);
    } catch (e) {
      ex = e;
    }

    assert.match(ex?.message, /AUR0003.*Foo/, 'container.get(IFoo) - cyclic dep');
    // assert.throws(() => container.get(IFoo), /.*Cycl*/, 'test');
  });

  // #2492
  it('resolves a registered singleton after its first construction threw', function () {
    const container = DI.createContainer();
    const IConfig = DI.createInterface<{ url: string }>('IConfig');
    class Api {
      public readonly cfg = resolve(IConfig);
    }
    container.register(Registration.singleton(Api, Api));

    assert.throws(() => container.get(Api), /AUR0012.*IConfig/, 'first resolve reports the missing dependency');

    container.register(Registration.instance(IConfig, { url: '/x' }));
    const api = container.get(Api);
    assert.strictEqual(api.cfg.url, '/x', 'second resolve succeeds');
    assert.strictEqual(container.get(Api), api, 'still a singleton');
  });

  it('resolves an auto-registered class after its first construction threw', function () {
    const container = DI.createContainer();
    const IConfig = DI.createInterface<{ url: string }>('IConfig');
    class Api {
      public readonly cfg = resolve(IConfig);
    }

    assert.throws(() => container.get(Api), /AUR0012.*IConfig/, 'first resolve reports the missing dependency');

    container.register(Registration.instance(IConfig, { url: '/x' }));
    assert.strictEqual(container.get(Api).cfg.url, '/x', 'second resolve succeeds');
  });

  it('disposes every disposable resolver registered under the same key', function () {
    const container = DI.createContainer();
    const disposed: string[] = [];
    const createResolver = (name: string): IResolver & { dispose(): void } => ({
      $isResolver: true,
      resolve: () => name,
      dispose: () => { disposed.push(name); },
    });
    container.registerResolver('key', createResolver('a'), true);
    container.registerResolver('key', createResolver('b'), true);

    container.disposeResolvers();
    assert.deepStrictEqual(disposed, ['a', 'b']);
    assert.strictEqual(container.has('key', false), false, 'the key is removed');
  });

  it('disposes every disposable resolver registered under the same key on deregister', function () {
    const container = DI.createContainer();
    const disposed: string[] = [];
    const createResolver = (name: string): IResolver & { dispose(): void } => ({
      $isResolver: true,
      resolve: () => name,
      dispose: () => { disposed.push(name); },
    });
    container.registerResolver('key', createResolver('a'), true);
    container.registerResolver('key', createResolver('b'), true);

    container.deregister('key');
    assert.deepStrictEqual(disposed, ['a', 'b']);
  });

  it('removes disposed resource resolvers so the resource can be registered again', function () {
    const container = DI.createContainer();
    const key = 'au:resource:test:disposable';
    const createResolver = (): IResolver & { dispose(): void } => ({
      $isResolver: true,
      resolve: () => 1,
      dispose: () => { /* noop */ },
    });
    container.registerResolver(key, createResolver(), true);

    container.disposeResolvers();
    assert.strictEqual(container.has(key, false), false, 'has() no longer finds the resource');
    container.registerResolver(key, createResolver(), true);
    assert.strictEqual(container.get(key), 1, 'the resource can be registered again');
  });
});
