import { resolve } from '@aurelia/kernel';
import { IContextRouter, IRouteContext, IRouter, NavigationInstruction, Params, route } from '@aurelia/router';
import { CustomElement, customElement, ILocation } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation } from '@aurelia/testing';
import { start } from './_shared/create-fixture.js';

// The instruction arrays that an application passes to the router remain the application's own: it may keep them
// in its state, freeze them and pass them again.
describe('router/navigation-inputs.spec.ts', function () {
  @customElement({ name: 'item-list', template: 'items' })
  class Items { }

  @customElement({ name: 'item-detail', template: 'detail ${id}' })
  class Detail {
    public id: string;
    public loading(params: Params): void { this.id = params.id; }
  }

  @route({
    routes: [
      { path: 'items', component: Items },
      { id: 'detail', path: 'detail/:id', component: Detail },
    ],
  })
  @customElement({ name: 'work-space', template: 'workspace [<au-viewport></au-viewport>] [<au-viewport name="side"></au-viewport>]' })
  class Workspace {
    public readonly router = resolve(IRouter);
    public readonly contextRouter = resolve(IContextRouter);
    public readonly context = resolve(IRouteContext);
  }

  @route({ routes: [{ path: 'workspace', component: Workspace }] })
  @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
  class Root { }

  async function startInWorkspace() {
    const { au, container, host } = await start({ appRoot: Root });
    const router = container.get(IRouter);
    await router.load('workspace');
    return {
      au,
      host,
      router,
      location: container.get(ILocation) as unknown as MockBrowserHistoryLocation,
      workspace: CustomElement.for<Workspace>(host.querySelector('work-space')).viewModel,
    };
  }

  describe('instruction arrays', function () {
    const generators: [name: string, generate: (workspace: Workspace, instructions: readonly NavigationInstruction[]) => string | Promise<string>, path: string][] = [
      ['IRouter.generatePath', (workspace, instructions) => workspace.router.generatePath(instructions, workspace), 'items+detail/1'],
      ['IContextRouter.generatePath', (workspace, instructions) => workspace.contextRouter.generatePath(instructions), 'items+detail/1'],
      ['IRouteContext.generateRelativePath', (workspace, instructions) => workspace.context.generateRelativePath(instructions), 'items+detail/1'],
      ['IRouteContext.generateRootedPath', (workspace, instructions) => workspace.context.generateRootedPath(instructions), 'workspace/items+detail/1'],
    ];

    for (const [name, generate, path] of generators) {
      for (const frozen of [false, true]) {
        it(`${name} ${frozen ? 'accepts a frozen array' : 'leaves the array as the application wrote it'}`, async function () {
          const { au, host, workspace } = await startInWorkspace();
          try {
            // One layout feeds both the link to share and, later, the navigation.
            const detail = { component: 'detail', params: { id: '1' } };
            const layout: NavigationInstruction[] = ['items', detail];
            if (frozen) Object.freeze(layout);

            assert.strictEqual(await generate(workspace, layout), path);
            assert.deepStrictEqual(layout, ['items', { component: 'detail', params: { id: '1' } }]);
            assert.strictEqual(layout[1], detail, 'the array still holds the object that the application put in');

            await workspace.contextRouter.load(layout);
            assert.html.textContent(host, 'workspace [items] [detail 1]');
          } finally {
            await au.stop(true);
          }
        });
      }
    }

    it('reports an array entry that has no eagerly known path', async function () {
      const { au, workspace } = await startInWorkspace();
      try {
        // The promise stands in for `import('./item-detail')`.
        const layout = ['items', { component: Promise.resolve({ default: Detail }), params: { id: '1' } }];
        assert.throws(() => workspace.contextRouter.generatePath(layout), /AUR3404/);
      } finally {
        await au.stop(true);
      }
    });
  });
});
