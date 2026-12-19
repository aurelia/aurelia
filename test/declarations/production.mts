import type { AuCompose, ICompositionController, InterpolationPartBinding } from '@aurelia/runtime-html';
import { type RouteConfig, RouteNode, type IRouteNodeInitializationOptions } from '@aurelia/router';

export const current = (element: AuCompose) => element.composition;
declare const composition: ICompositionController;
const id: number = composition.context.id;
// @ts-expect-error the composition exposes its ID, not the internal change record
composition.context.change;

declare const part: InterpolationPartBinding;
// @ts-expect-error the binding's scope storage is internal
part._scope;

declare const config: RouteConfig;
config.component;
// @ts-expect-error the router's match-time component lookup is internal
config._getComponent;

declare const options: IRouteNodeInitializationOptions;
RouteNode.create(options);
// @ts-expect-error _viewport is internal route metadata
RouteNode.create({ ...options, _viewport: 'orders' });
