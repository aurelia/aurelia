---
description: Errors 3105 to 3558 are @aurelia/router package related errors.
---

# @aurelia/router error messages

This section documents error codes emitted by [@aurelia/router](https://github.com/aurelia/aurelia/tree/master/packages/router).

## RouteContext / Router setup

* [AUR3105](aur3105.md) - History state that can't be written as JSON (development warning)
* [AUR3106](aur3106.md) - Replaced history state that can't be written as JSON (development warning)
* [AUR3155](aur3155.md) - RouteContext resolution failed
* [AUR3166](aur3166.md) - Eager path generation failed
* [AUR3167](aur3167.md) - No IAppRoot registered
* [AUR3168](aur3168.md) - Root RouteContext already registered
* [AUR3169](aur3169.md) - IAppRoot has no controller yet
* [AUR3170](aur3170.md) - Invalid context type
* [AUR3171](aur3171.md) - RouteContext has no RouteNode
* [AUR3172](aur3172.md) - RouteContext has no ViewportAgent
* [AUR3173](aur3173.md) - Lazy import requires path
* [AUR3174](aur3174.md) - No available ViewportAgent
* [AUR3175](aur3175.md) - Invalid lazy import component
* [AUR3176](aur3176.md) - Empty route path with eager loading (development warning)
* [AUR3177](aur3177.md) - Parameter that can take the path of a child route (development warning)
* [AUR3178](aur3178.md) - Path without a routing context
* [AUR3179](aur3179.md) - Route id changed when its component was loaded (development warning)
* [AUR3180](aur3180.md) - Route id that is a route path of another route (development warning)

## Router transitions

* [AUR3270](aur3270.md) - Scheduling next transition (trace)
* [AUR3271](aur3271.md) - Transition failed (error)
* [AUR3272](aur3272.md) - Root RouteContext not set

## Viewport agent

* [AUR3350](aur3350.md) - Unexpected activation
* [AUR3351](aur3351.md) - Unexpected deactivation
* [AUR3352](aur3352.md) - Unexpected state
* [AUR3353](aur3353.md) - Unexpected guardsResult

## Instructions / route resolution

* [AUR3400](aur3400.md) - Invalid instruction
* [AUR3401](aur3401.md) - No route matches the path
* [AUR3402](aur3402.md) - Unknown redirect route
* [AUR3403](aur3403.md) - Invalid instruction type for `toUrlComponent`
* [AUR3404](aur3404.md) - Incompatible instruction for eager path generation
* [AUR3405](aur3405.md) - Route id or component not found
* [AUR3406](aur3406.md) - Duplicate route id
* [AUR3407](aur3407.md) - The URL does not carry everything on screen (development warning)
* [AUR3408](aur3408.md) - A path goes above its start
* [AUR3409](aur3409.md) - A route with a parameter takes the path of another route (development warning)
* [AUR3410](aur3410.md) - The fallback is shown for the path of another route (development warning)
* [AUR3411](aur3411.md) - A path leaves out part of its instructions (development warning)
* [AUR3412](aur3412.md) - Invalid route on a load attribute
* [AUR3413](aur3413.md) - A path that is a route id (development warning)
* [AUR3414](aur3414.md) - A path in the legacy URL syntax (development warning)
* [AUR3415](aur3415.md) - A '..' that has no effect at the application root (development warning)
* [AUR3416](aur3416.md) - A route id opens a route of a parent (development warning)
* [AUR3417](aur3417.md) - Instruction object with a key that is not read (development warning)
* [AUR3418](aur3418.md) - Route id written with a prefix (development warning)
* [AUR3450](aur3450.md) - No endpoint for path

## Route expression parsing

The router does not throw these errors: without the [legacy URL syntax](../../../router/router-configuration.md#legacy-url-syntax) (`LegacyUrlSyntax`) nothing reads that syntax, and with it a URL that the syntax cannot read is read as a plain path. AUR3500 and AUR3501 come only from a call of `RouteExpression.parse` in your own code. Nothing throws AUR3502.

* [AUR3500](aur3500.md) - Unexpected segment
* [AUR3501](aur3501.md) - Unconsumed input
* [AUR3502](aur3502.md) - Unexpected expression kind

## Route configuration

* [AUR3550](aur3550.md) - Config from hook already applied
* [AUR3551](aur3551.md) - RouteContext required for component name
* [AUR3552](aur3552.md) - Component not found/registered
* [AUR3553](aur3553.md) - RouteContext required for lazy import
* [AUR3554](aur3554.md) - Invalid route config property type
* [AUR3555](aur3555.md) - Invalid route config type
* [AUR3556](aur3556.md) - Unknown route config property
* [AUR3557](aur3557.md) - Unknown redirect config property
* [AUR3558](aur3558.md) - Navigation strategy component not resolved

