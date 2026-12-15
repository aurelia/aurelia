import { Class, ConsoleSink, IContainer, IRegistry, ISink, LogLevel, LoggerConfiguration, Registration } from '@aurelia/kernel';
import { IRouter, IRouterOptions } from '@aurelia/router';
import { AppTask, IHistory, ILocation, IWindow } from '@aurelia/runtime-html';
import { MockBrowserHistoryLocation } from '@aurelia/testing';

// The routers of the applications that the running test has started with `TestRouterConfiguration`.
const routers = new Set<IRouter>();

// A started router listens on the window, which all spec files of a run share, and in a browser some tests dispatch
// `popstate` or `hashchange` on it. A router that is still listening after its test, because the test did not stop
// its application or the stop failed, navigates when a later test dispatches. What the tests cover then depends on
// which spec files ran before in the same window.
// eslint-disable-next-line mocha/no-top-level-hooks -- on purpose for every test: a spec file cannot forget it
afterEach(function () {
  for (const router of routers) router.stop();
  routers.clear();
});

export const TestRouterConfiguration = {
  for(logLevel: LogLevel = LogLevel.warn, sinks: Class<ISink>[] = [ConsoleSink]): IRegistry {
    return {
      register(container: IContainer): void {
        container.register(
          LoggerConfiguration.create({
            level: logLevel,
            colorOptions: 'no-colors',
            sinks,
          }),
        );

        const mockBrowserHistoryLocation = new MockBrowserHistoryLocation();
        container.register(
          Registration.instance(IHistory, mockBrowserHistoryLocation),
          Registration.instance(ILocation, mockBrowserHistoryLocation),
          // Collected before the router starts, which is when it begins to listen, so a failed start is covered too.
          // Only if there is a router: `get` would create one.
          AppTask.hydrated(IContainer, c => {
            if (c.has(IRouter, true)) routers.add(c.get(IRouter));
          }),
        );
      },
    };
  },
};

export function getLocationChangeHandlerRegistration(): IRegistry {
  return AppTask.hydrated(IContainer, container => {
    const useHash = container.get(IRouterOptions).useUrlFragmentHash;
    const window = container.get(IWindow);
    const mockBrowserHistoryLocation = container.get<MockBrowserHistoryLocation>(IHistory);
    mockBrowserHistoryLocation.changeCallback = () => {
      window.dispatchEvent(useHash ? Object.assign(new HashChangeEvent('hashchange'), { state: mockBrowserHistoryLocation.state }) : new PopStateEvent('popstate', { state: mockBrowserHistoryLocation.state }));
      return Promise.resolve();
    };
  });
}
