import { ILogEvent, ISink, LogLevel } from '@aurelia/kernel';
import { IRouter, route, RouterConfiguration } from '@aurelia/router';
import { Aurelia, customElement } from '@aurelia/runtime-html';
import { assert, TestContext } from '@aurelia/testing';
import { TestRouterConfiguration } from './_shared/configuration.js';

// The troubleshooting guide tells developers to turn on trace logging, and the AUR3352 page asks them to include the
// viewport agent's description in a bug report. These tests pin what that description says.
describe('router/trace-logging.spec.ts', function () {
  // What a developer reads in the console, formatted the way the console sink prints it.
  class TraceLog implements ISink {
    public readonly lines: string[] = [];
    public handleEvent(event: ILogEvent): void {
      this.lines.push(event.getFormattedLogInfo(true)[0]);
    }
  }

  // Viewport agent descriptions from the agents' own log lines, in log order.
  const agents = (log: TraceLog) => log.lines.flatMap(line => /\[TRC ViewportAgent<.*(VPA\(.*viewport:VP\([^)]*\)\))/.exec(line)?.[1] ?? []);
  // The first one in the given state.
  const agentIn = (log: TraceLog, state: string) => agents(log).find(agent => agent.startsWith(`VPA(state:${state},`));

  async function start(path = 'a', useEagerLoading = false) {
    @customElement({ name: 'a-page', template: 'a' })
    class A { }
    @customElement({ name: 'b-page', template: 'b' })
    class B { }

    @route({ routes: [{ path, component: A }, { path: 'b', component: B }] })
    @customElement({ name: 'app-root', template: '<au-viewport></au-viewport>' })
    class Root { }

    const ctx = TestContext.create();
    const { container } = ctx;
    container.register(TestRouterConfiguration.for(LogLevel.trace, [TraceLog]), RouterConfiguration.customize({ useEagerLoading }));

    const au = new Aurelia(container);
    const host = ctx.createElement('div');
    await au.app({ component: Root, host }).start();

    return {
      au,
      host,
      router: container.get(IRouter),
      log: container.getAll(ISink).find(x => x instanceof TraceLog) as TraceLog,
    };
  }

  for (const eager of [false, true]) {
    it(`an empty path at startup ${eager ? 'warns with' : 'is quiet without'} eager loading`, async function () {
      const { au, host, log } = await start('', eager);
      assert.html.textContent(host, 'a');
      assert.strictEqual(log.lines.filter(line => line.includes('AUR3176:')).length, eager ? 1 : 0);
      await au.stop(true);
    });
  }

  it('describes a viewport agent by its state, its plan, its route nodes and its viewport', async function () {
    const { au, router, log } = await start();

    // Into the empty viewport: the first page is scheduled, and there is no current route node yet.
    log.lines.length = 0;
    await router.load('a');
    assert.strictEqual(
      agentIn(log, 'currIsEmpty|nextIsScheduled'),
      `VPA(state:currIsEmpty|nextIsScheduled,plan:'replace',n:RN(ctx:'app-root/a-page',c:'A',path:'a'),c:null,viewport:VP(ctx:'app-root',name:'default'))`,
    );

    // From one page to the next: the first is being deactivated and the second activated.
    log.lines.length = 0;
    await router.load('b');
    assert.strictEqual(
      agentIn(log, 'currDeactivate|nextActivate'),
      `VPA(state:currDeactivate|nextActivate,plan:'replace',n:RN(ctx:'app-root/b-page',c:'B',path:'b'),c:RN(ctx:'app-root/a-page',c:'A',path:'a'),viewport:VP(ctx:'app-root',name:'default'))`,
    );

    await au.stop(true);
  });

  it('names the state of both the current and the next component in every description', async function () {
    const { au, router, log } = await start();

    await router.load('a');
    await router.load('b');

    const states = agents(log).map(agent => /^VPA\(state:([^,]*),/.exec(agent)![1]);
    assert.notStrictEqual(states.length, 0, 'descriptions in the log');
    for (const state of states) {
      assert.match(state, /^curr[A-Z][A-Za-z]+\|next[A-Z][A-Za-z]+$/, 'one curr and one next state');
    }

    await au.stop(true);
  });
});
