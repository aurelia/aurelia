---
"@aurelia/runtime-html": patch
"@aurelia/router": patch
---

Import `ICompositionController` as a type from `@aurelia/runtime-html`. You can still read `composition.context.id`, access `composition.controller` and call `composition.update(model)`. The public type no longer exposes `context.change`.

The declarations also drop `RouteConfig._getComponent`, `IRouteNodeInitializationOptions._viewport` and `InterpolationPartBinding._scope`. Read `RouteConfig.component` for an already resolved component.
