import { IRouteContext, IRouter, IRouterEvents, RouteNode, route } from '@aurelia/router';
import { Registration, resolve } from '@aurelia/kernel';
import { customElement, IHistory, IPlatform, IWindow } from '@aurelia/runtime-html';
import { assert, MockBrowserHistoryLocation } from '@aurelia/testing';
import { start } from './_shared/create-fixture.js';

describe('router/outgoing-path.spec.ts', function () {
  @customElement({ name: 'home-page', template: 'home' })
  class Home { }

  it('saves and restores each record’s own draft across a link and Back', async function () {
    const drafts = new Map<string, string>();
    const opened: string[] = [];

    @customElement({ name: 'edit-page', template: '<input value.bind="draft">' })
    class Edit {
      public draft = '';

      public loading(_params: unknown, next: RouteNode): void {
        const path = next.computeAbsolutePath();
        opened.push(path);
        this.draft = drafts.get(path) ?? '';
      }

      public unloading(_next: RouteNode | null, current: RouteNode): void {
        drafts.set(current.computeAbsolutePath(), this.draft);
      }
    }

    @route({ routes: [{ path: 'edit', component: Edit }] })
    @customElement({ name: 'record-layout', template: '<au-viewport></au-viewport>' })
    class Layout { }

    @route({ routes: [{ path: 'records/:id', component: Layout }] })
    @customElement({ name: 'app-root', template: '<a load="/records/2/edit">Second record</a><au-viewport></au-viewport>' })
    class Root { }

    const origin = 'https://example.test/';
    const windowRegistration = Registration.cachedCallback(IWindow, container => {
      const { window } = container.get(IPlatform);
      return {
        document: { baseURI: origin },
        name: window.name,
        addEventListener: window.addEventListener.bind(window),
        removeEventListener: window.removeEventListener.bind(window),
      };
    });
    const { au, container, host } = await start({ appRoot: Root, historyStrategy: 'push', registrations: [windowRegistration] });
    const router = container.get(IRouter);
    const events = container.get(IRouterEvents);
    const history = container.get<MockBrowserHistoryLocation>(IHistory);
    const { window } = container.get(IPlatform);
    history.changeCallback = () => {
      window.dispatchEvent(new window.document.defaultView!.PopStateEvent('popstate', { state: history.state }));
      return Promise.resolve();
    };
    const input = () => host.querySelector('input')!;
    function typeDraft(value: string): void {
      const field = input();
      field.value = value;
      field.dispatchEvent(new field.ownerDocument.defaultView!.Event('input', { bubbles: true }));
    }

    try {
      assert.strictEqual(await router.load('/records/1/edit'), true);
      typeDraft('first draft');

      await onNavigationEnd(events, () => host.querySelector('a')!.click());
      assert.strictEqual(history.path, `${origin}records/2/edit`);
      const onSecondRecord = input().value;
      typeDraft('second draft');

      await onNavigationEnd(events, () => history.back());
      assert.strictEqual(history.path, `${origin}records/1/edit`);
      assert.deepStrictEqual(opened, ['records/1/edit', 'records/2/edit', 'records/1/edit']);
      assert.deepStrictEqual(
        [onSecondRecord, input().value, drafts.get('records/1/edit'), drafts.get('records/2/edit')],
        ['', 'first draft', 'first draft', 'second draft'],
        'the second form opens blank, Back restores the first draft, and both drafts are stored separately',
      );
    } finally {
      await au.stop(true);
    }
  });

  it('gives both outgoing sibling viewports the preceding layout path', async function () {
    const outgoing: string[] = [];

    class Page {
      public canUnload(_next: RouteNode | null, current: RouteNode): boolean {
        outgoing.push(`canUnload ${current.computeAbsolutePath()}`);
        return true;
      }
      public unloading(_next: RouteNode | null, current: RouteNode): void {
        outgoing.push(`unloading ${current.computeAbsolutePath()}`);
      }
    }
    @customElement({ name: 'edit-page', template: 'edit' })
    class Edit extends Page { }
    @customElement({ name: 'notes-page', template: 'notes' })
    class Notes extends Page { }

    @route({ routes: [
      { path: 'edit', component: Edit, viewport: 'main' },
      { path: 'notes', component: Notes, viewport: 'side' },
    ] })
    @customElement({ name: 'record-layout', template: '<au-viewport name="main"></au-viewport><au-viewport name="side"></au-viewport>' })
    class Layout { }

    @route({ routes: [{ path: 'records/:id', component: Layout }] })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, container, host } = await start({ appRoot: Root, historyStrategy: 'none' });
    const router = container.get(IRouter);
    const open = (id: string) => router.load({ component: Layout, params: { id }, children: [Edit, Notes] });
    try {
      assert.strictEqual(await open('1'), true);
      assert.html.textContent(host, 'editnotes');
      assert.strictEqual(await open('2'), true);
      assert.html.textContent(host, 'editnotes');
      assert.deepStrictEqual(outgoing.sort(), [
        'canUnload records/1/edit', 'canUnload records/1/notes',
        'unloading records/1/edit', 'unloading records/1/notes',
      ]);
    } finally {
      await au.stop(true);
    }
  });

  it('updates the path of a retained child on commit, including after a relative navigation', async function () {
    const outgoing: string[] = [];
    let active!: RouteNode;
    let layout!: IRouteContext;
    let pathDuringLoading: string | undefined;

    class Page {
      public loading(_params: unknown, next: RouteNode): void { active = next; }
      public unloading(_next: RouteNode | null, current: RouteNode): void { outgoing.push(current.computeAbsolutePath()); }
    }
    @customElement({ name: 'edit-page', template: 'edit' })
    class Edit extends Page { }
    @customElement({ name: 'notes-page', template: 'notes' })
    class Notes extends Page { }

    @route({ routes: [{ path: 'edit', component: Edit }, { path: 'notes/:note', component: Notes, transitionPlan: 'invoke-lifecycles' }] })
    @customElement({ name: 'section-layout', template: '<au-viewport></au-viewport>' })
    class Section {
      public readonly context = layout = resolve(IRouteContext);
    }

    @route({ routes: [{ path: 'section/:section', component: Section }] })
    @customElement({ name: 'record-layout', template: '<au-viewport></au-viewport>' })
    class Layout {
      public loading(): void { pathDuringLoading = active?.computeAbsolutePath(); }
    }

    @route({ routes: [{ path: 'records/:id', component: Layout, transitionPlan: 'invoke-lifecycles' }, { path: 'home', component: Home }] })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, container, host } = await start({ appRoot: Root });
    const router = container.get(IRouter);
    try {
      assert.strictEqual(await router.load('records/1/section/7/edit'), true);
      const edit = host.querySelector('edit-page');
      const section = host.querySelector('section-layout');
      assert.strictEqual(await router.load('records/2/section/7/edit'), true);
      assert.strictEqual(host.querySelector('edit-page'), edit, 'the edit component stays');
      assert.strictEqual(host.querySelector('section-layout'), section, 'the section layout stays');
      assert.deepStrictEqual(outgoing, [], 'no unloading for the retained child');
      assert.strictEqual(pathDuringLoading, 'records/1/section/7/edit', 'the retained node still belongs to the old route during loading');
      assert.strictEqual(active.computeAbsolutePath(), 'records/2/section/7/edit', 'the node follows both retained layouts');
      assert.strictEqual(RouteNode.create(active).computeAbsolutePath(), 'records/2/section/7/edit', 'a standalone node can still use the current route context');

      assert.strictEqual(await router.load('notes/7', { context: layout }), true);
      assert.strictEqual(await router.load('records/3/section/7/notes/8'), true);
      assert.strictEqual(await router.load('home'), true);
      assert.deepStrictEqual(outgoing, ['records/2/section/7/edit', 'records/2/section/7/notes/7', 'records/3/section/7/notes/8']);
    } finally {
      await au.stop(true);
    }
  });

  it('keeps the outgoing path on refusal and when a failed navigation restores the form', async function () {
    const outgoing: string[] = [];
    const failure = new Error('record could not be opened');
    let allowExit = false;

    @customElement({ name: 'edit-page', template: 'edit' })
    class Edit {
      public canUnload(_next: RouteNode | null, current: RouteNode): boolean {
        outgoing.push(`canUnload ${current.computeAbsolutePath()}`);
        return allowExit;
      }
      public unloading(_next: RouteNode | null, current: RouteNode): void {
        outgoing.push(`unloading ${current.computeAbsolutePath()}`);
      }
    }
    @customElement({ name: 'broken-page', template: 'broken' })
    class Broken {
      public loading(): never { throw failure; }
    }

    @route({ routes: [{ path: 'edit', component: Edit }, { path: 'broken', component: Broken }] })
    @customElement({ name: 'record-layout', template: '<au-viewport></au-viewport>' })
    class Layout { }

    @route({ routes: [{ path: 'records/:id', component: Layout }, { path: 'home', component: Home }] })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    const { au, container, host } = await start({ appRoot: Root });
    const router = container.get(IRouter);
    try {
      assert.strictEqual(await router.load('records/1/edit'), true);
      assert.strictEqual(await router.load('records/2/edit'), false);
      assert.html.textContent(host, 'edit');
      const refused = outgoing.splice(0);

      allowExit = true;
      let failed!: Promise<boolean>;
      const restored = onNavigationEnd(container.get(IRouterEvents), () => { failed = router.load('records/2/broken'); });
      await assert.rejects(() => failed, (error: unknown) => error === failure);
      await restored;
      assert.html.textContent(host, 'edit', 'the earlier form is restored');
      assert.strictEqual(await router.load('home'), true);
      assert.deepStrictEqual(refused, ['canUnload records/1/edit']);
      assert.ok(outgoing.includes('unloading records/1/edit'), outgoing.join(', '));
      assert.ok(outgoing.every(call => call.endsWith(' records/1/edit')), outgoing.join(', '));
    } finally {
      await au.stop(true);
    }
  });

  function onNavigationEnd(events: IRouterEvents, action: () => void): Promise<void> {
    return new Promise(resolveEnd => {
      const subscription = events.subscribe('au:router:navigation-end', () => {
        subscription.dispose();
        resolveEnd();
      });
      action();
    });
  }
});
