import Aurelia, { customElement, resolve } from 'aurelia';
import { ICurrentRoute, IRouter, IRouterEvents, RouterConfiguration, type Params } from '@aurelia/router';

// Every page shows the path of its route, so that a test can tell which page is open.

@customElement({ name: 'workspace-home', template: '<output id="page">home</output>' })
class Home {}

@customElement({ name: 'workspace-overview', template: '<output id="page">workspace</output>' })
class Overview {}

@customElement({ name: 'workspace-items', template: '<output id="page">items</output>' })
class Items {}

@customElement({ name: 'workspace-item', template: `<output id="page">items/\${id}</output>` })
class Item {
  id: string;

  loading(params: Params) {
    this.id = params.id;
  }
}

@customElement({
  name: 'workspace-app',
  template: `
    <nav>
      <a id="overview" load="workspace">Overview</a>
      <a id="load-b" load="items/b">Item b</a>
      <a id="load-b-blank" load="items/b" target="_blank">Item b in a new tab</a>
      <a id="load-b-self" load="items/b" target="_self">Item b in this tab</a>
      <a id="href-b" href="items/b">Item b</a>
      <a id="href-b-blank" href="items/b" target="_blank">Item b in a new tab</a>
      <a id="href-b-self" href="items/b" target="_self">Item b in this tab</a>
    </nav>
    <input id="item-id" value.bind="itemId">
    <button id="open-item" click.trigger="openItem()">Open item</button>
    <button id="filter-next" click.trigger="filter('next')">Next filter</button>
    <button id="panel-notes" click.trigger="openPanel('notes')">Notes</button>
    <button id="panel-files" click.trigger="openPanel('files')">Files</button>
    <output id="filter">\${current.query.get('filter')}</output>
    <output id="panel">\${panel}</output>
    <output id="navigations">\${navigations}</output>
    <au-viewport></au-viewport>
  `,
})
class Workspace {
  static routes = [
    { path: '', component: Home },
    { path: 'items', component: Items },
    { id: 'item', path: 'items/:id', component: Item },
    // Named like the deployment prefix on purpose: its address is `/workspace/workspace`.
    { path: 'workspace', component: Overview },
  ];

  readonly router = resolve(IRouter);
  // A change of the query alone keeps the routed component and does not rerun its hooks,
  // so the filter is read from the current route.
  readonly current = resolve(ICurrentRoute);
  itemId = '';
  panel = 'summary';
  navigations = 0;

  constructor() {
    resolve(IRouterEvents).subscribe('au:router:navigation-start', event => {
      // Counted the way a page-view tracker does: a visited history entry is one navigation.
      ++this.navigations;
      // The open panel belongs to the history entry, not to the address:
      // whenever an entry is visited, show the panel that was stored with it.
      this.panel = (event.managedState?.panel ?? 'summary') as string;
    });
  }

  openItem() {
    // The id is typed in by the user. It is passed as a route parameter, so encoding it into the address
    // is the router's job.
    return this.router.load({ route: 'item', params: { id: this.itemId } });
  }

  filter(filter: string) {
    return this.router.load(this.current.path, { queryParams: { filter } });
  }

  async openPanel(panel: string) {
    // Opening a panel adds a history entry at the unchanged address, so that Back closes the panel.
    await this.router.load(this.current.path, { state: { panel }, historyStrategy: 'push' });
    this.panel = panel;
  }
}

/**
 * A second application on the dev server of this fixture, for behavior that needs
 * a deployment prefix or has to survive a reload in both address modes.
 * The ordinary application cannot provide either: it is served from the root, and
 * it selects hash addresses through a query string that is gone after the first navigation.
 */
export function startWorkspaceApp(basePath: string, useUrlFragmentHash: boolean) {
  return Aurelia
    .register(RouterConfiguration.customize({ basePath, useUrlFragmentHash }))
    .app({ host: document.body, component: Workspace })
    .start();
}
