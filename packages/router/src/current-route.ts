import { DI, Writable, emptyArray, resolve } from '@aurelia/kernel';
import { RESIDUE } from '@aurelia/route-recognizer';
import { batch } from '@aurelia/runtime';
import { IRouter } from './router';
import { IRouterEvents } from './router-events';
import { LazyRoute } from './route-context';

import type { Params, ViewportInstruction } from './instructions';
import type { RouteConfig } from './route';

export const ICurrentRoute = /*@__PURE__*/ DI.createInterface<ICurrentRoute>('ICurrentRoute', x => x.singleton(CurrentRoute));
export interface ICurrentRoute extends CurrentRoute { }

export class CurrentRoute {
  /**
   * The path of the page that the last successful navigation led to, as the router writes it in the URL, without a
   * leading slash, the query and the fragment, such as `users/7`. It names no viewport, and of the routes of sibling
   * viewports it has the one that the URL carries. With `LegacyUrlSyntax` it is written in the legacy URL syntax,
   * which carries the routes of sibling viewports as well, such as `users/8+reports`, and names a viewport where the
   * URL would not lead to it without the name.
   */
  public readonly path: string = '';
  /**
   * `path` with the query and the fragment of that page, such as `users/7?tab=b#notes`. In hash mode it starts with
   * `/#/`.
   */
  public readonly url: string = '';
  public readonly title: string = '';
  public readonly query: URLSearchParams = new URLSearchParams();
  public readonly parameterInformation: ParameterInformation[] = emptyArray;

  public constructor() {
    const router = resolve(IRouter);
    const options = router.options;
    // In a realistic app, the lifetime of the CurrentRoute instance is the same as the app itself.
    // Therefor the disposal of the subscription is avoided here.
    // An alternative would be to introduce a new configuration option such that the router initializes this class in its constructor and also registers the class to container.
    // Then the app task hooks of the router can be used directly to start/dispose the subscription.
    resolve(IRouterEvents)
      .subscribe('au:router:navigation-end', (event) => {
        const vit = event.finalInstructions;
        batch(() => {
          (this as Writable<CurrentRoute>).path = vit.toPath();
          (this as Writable<CurrentRoute>).url = vit.toUrl(true, options._urlParser, true);
          (this as Writable<CurrentRoute>).title = router._getTitle();
          (this as Writable<CurrentRoute>).query = vit.queryParams;
          (this as Writable<CurrentRoute>).parameterInformation = vit.children.map((instruction) => ParameterInformation.create(instruction));
        });
      });
  }
}

export class ParameterInformation {
  private constructor(
    public readonly config: RouteConfig | null,
    public readonly viewport: string | null,
    public readonly params: Readonly<Params> | null,
    public readonly children: ParameterInformation[],
  ) { }

  public static create(instruction: ViewportInstruction): ParameterInformation {
    const route = instruction.recognizedRoute?.route;

    const params = Object.create(null);
    Object.assign(params, route?.params ?? instruction.params);
    Reflect.deleteProperty(params, RESIDUE);

    const handler = route?.endpoint.route.handler;
    return new ParameterInformation(
      // the handler is already resolved at this point (navigation-end); the LazyRoute check is defensive
      handler instanceof LazyRoute ? handler._config : handler as RouteConfig ?? null,
      instruction.viewport,
      params,
      instruction.children.map((ci) => this.create(ci)),
    );
  }
}
