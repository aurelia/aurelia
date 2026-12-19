import { lazy, optional, resolve } from '@aurelia/kernel';
import { IContextRouter, IRouteContext, route } from '@aurelia/router';
import { CustomElement, customElement } from '@aurelia/runtime-html';
import { assert } from '@aurelia/testing';
import { start } from './_shared/create-fixture.js';

describe('router/context-router.spec.ts', function () {

  abstract class BaseViewModel {
    public readonly lazyContextRouter: () => IContextRouter = resolve(lazy(IContextRouter));
    public readonly contextRouter?: IContextRouter = resolve(optional(IContextRouter));
    public readonly routeContext?: IRouteContext = resolve(optional(IRouteContext));
  }

  it('captures context and enables context-specific routing', async function () {

    @customElement({ name: 'gc-11', template: 'gc-11' })
    class Gc11 extends BaseViewModel { }

    @customElement({ name: 'gc-12', template: 'gc-12' })
    class Gc12 extends BaseViewModel { }

    @customElement({ name: 'gc-13', template: 'gc-13' })
    class Gc13 extends BaseViewModel { }

    @customElement({ name: 'gc-14', template: 'gc-14' })
    class Gc14 extends BaseViewModel { }

    @route({
      path: 'c1',
      routes: [
        { path: 'gc1', component: Gc11 },
        { path: 'gc2', component: Gc12 },
      ]
    })
    @customElement({ name: 'c-11', template: 'c-11 <au-viewport></au-viewport>' })
    class C11 extends BaseViewModel { }

    @route({
      path: 'c2',
      routes: [
        { path: 'gc1', component: Gc13 },
        { path: 'gc2', component: Gc14 },
      ]
    })
    @customElement({ name: 'c-12', template: 'c-12 <au-viewport></au-viewport>' })
    class C12 extends BaseViewModel { }

    @route({ routes: [C11, C12] })
    @customElement({ name: 'ro-ot', template: 'root <au-viewport></au-viewport>' })
    class Root extends BaseViewModel { }

    const { au, host, rootVm } = await start({ appRoot: Root });

    assert.equal(rootVm.contextRouter, null, 'For app-root context router should have been resolved only via lazy injection.');

    await rootVm.lazyContextRouter().load('c1/gc1');
    assert.html.textContent(host, 'root c-11 gc-11', 'round#1');

    let childVm = CustomElement.for<C11>(host.querySelector('c-11')!).viewModel;
    await childVm.contextRouter.load('gc2');
    assert.html.textContent(host, 'root c-11 gc-12', 'round#2');

    let grandChildVm = CustomElement.for<Gc12>(host.querySelector('gc-12')!).viewModel;
    const siblingInstructions = Object.freeze([
      Object.freeze({ path: '../gc1', recognizedRoute: null }),
      Object.freeze({ path: '../gc2', recognizedRoute: null }),
    ]);
    const siblingTree = grandChildVm.contextRouter.createViewportInstructions(siblingInstructions, null, null);
    // Compared here, and not by the assertion: where it fails, an assertion writes both objects out for its message,
    // and from a routing context that is most of the application.
    assert.strictEqual(siblingTree.options.context === childVm.routeContext, true, 'sibling instructions share the rebased parent context');
    assert.deepStrictEqual(
      siblingTree.children.map(instruction => instruction.component.toUrlComponent()),
      ['gc1', 'gc2'],
      'later sibling prefixes are consumed without cumulative traversal',
    );
    assert.deepStrictEqual(
      siblingInstructions.map(instruction => instruction.path),
      ['../gc1', '../gc2'],
      'sibling inputs remain unchanged',
    );

    const frozenViewportInstruction = Object.freeze({ path: '../gc1', recognizedRoute: null });
    await grandChildVm.contextRouter.load(frozenViewportInstruction);
    assert.strictEqual(frozenViewportInstruction.path, '../gc1', 'round#3 instruction remains unchanged');
    assert.html.textContent(host, 'root c-11 gc-11', 'round#3');

    grandChildVm = CustomElement.for<Gc11>(host.querySelector('gc-11')!).viewModel;
    await grandChildVm.contextRouter.load('../../c2/gc2');
    assert.html.textContent(host, 'root c-12 gc-14', 'round#4');

    childVm = CustomElement.for<C12>(host.querySelector('c-12')!).viewModel;
    const frozenInstructions = Object.freeze(['gc1']);
    await childVm.contextRouter.load(frozenInstructions);
    assert.deepStrictEqual(frozenInstructions, ['gc1'], 'round#5 instructions remain unchanged');
    assert.html.textContent(host, 'root c-12 gc-13', 'round#5');

    await au.stop(true);
  });
});
