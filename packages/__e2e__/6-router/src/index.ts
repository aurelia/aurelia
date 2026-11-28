import Aurelia from 'aurelia';
import { RouterConfiguration } from '@aurelia/router';
import { App } from './app';
import { IRouterEventLoggerService } from './router-event-logger-service';
import { FooBar } from './foo-bar';
import { startWorkspaceApp } from './workspace-app';

// set the useUrlFragmentHash based on the query string of the same parameter
const params = new URLSearchParams(window.location.search);
const useUrlFragmentHash = params.get('useUrlFragmentHash') === 'true';

// The workspace application answers below its two deployment prefixes:
// `/workspace/` with path addresses and `/hash/` with hash addresses.
const deployment = /^\/(workspace|hash)\//.exec(window.location.pathname);

if (deployment !== null) {
  void startWorkspaceApp(deployment[0], deployment[1] === 'hash');
} else {
  Aurelia
    .register(
      RouterConfiguration.customize({ useUrlFragmentHash }),
      IRouterEventLoggerService,
      FooBar,
    )
    .app({
      host: document.body,
      component: App,
    })
    .start();
}
