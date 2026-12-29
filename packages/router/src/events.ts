import { ILogger } from '@aurelia/kernel';

/**
 * Ranges
 * - viewport        : 3000 - 3049
 * - component agent : 3050 - 3099
 * - location manager: 3100 - 3149
 * - route-context   : 3150 - 3199
 * - router-events   : 3200 - 3249
 * - router          : 3250 - 3299
 * - viewport agent  : 3300 - 3400
 * - instruction     : 3400 - 3449
 * - navigation model: 3450 - 3499
 * - expression      : 3500 - 3549
 * - route           : 3550 - 3599
 */

_START_CONST_ENUM();
/**
 * @internal
 */
export const enum Events {
  // #region viewport
  vpHydrated = 3000,
  vpAttaching = 3001,
  vpDetaching = 3002,
  vpDispose = 3003,
  // #endregion
  // #region component agent
  caCreated = 3050,
  caActivateSelf = 3051,
  caActivateInitiator = 3052,
  caDeactivateSelf = 3053,
  caDeactivateInitiator = 3054,
  caDispose = 3055,
  caCanUnload = 3056,
  caCanLoad = 3057,
  caUnloading = 3058,
  caLoading = 3059,
  caLoaded = 3060,
  // #endregion
  // #region location manager
  lmBaseHref = 3100,
  lmStartListening = 3101,
  lmStopListening = 3102,
  lmPushState = 3103,
  lmReplaceState = 3104,
  lmPushStateNonSerializable = 3105,
  lmReplaceStateNonSerializable = 3106,
  // #endregion
  // #region route context
  rcCreated = 3150,
  rcNodeChanged = 3151,
  rcResolveNullishContext = 3152,
  rcResolveInstance = 3153,
  rcResolveNode = 3154,
  rcResolveNodeFailed = 3155,
  rcResolveCe = 3156,
  rcResolveCtrl = 3157,
  rcResolveVpa = 3158,
  rcCreateCa = 3159,
  rcRegisterVp = 3160,
  rcRegisterVpSkip = 3161,
  rcUnregisterVp = 3162,
  rcUnregisterVpSkip = 3163,
  rcRecognizePath = 3164,
  rcAddRoute = 3165,
  rcEagerPathGenerationFailed = 3166,
  rcNoAppRoot = 3167,
  rcHasRootContext = 3168,
  rcNoRootCtrl = 3169,
  rcResolveInvalidCtxType = 3170,
  rcNoNode = 3171,
  rcNoVpa = 3172,
  rcNoPathLazyImport = 3173,
  rcNoAvailableVpa = 3174,
  rcInvalidLazyImport = 3175,
  rcUnexpectedEmptyPathForEagerLoading = 3176,
  rcParamterizedPathHasChildren = 3177,
  rcNoContextStringComponent = 3178,
  rcLazyRouteIdChanged = 3179,
  rcRouteIdIsRoutePath = 3180,
  // #endregion
  // #region router events
  rePublishingEvent = 3200,
  reInvokingSubscriber = 3201,
  // #endregion
  // #region router
  rtrLoading = 3250,
  rtrIsActive = 3251,
  rtrResolvingRcExisting = 3252,
  rtrResolvingRcNew = 3253,
  rtrIgnoringIdenticalNav = 3254,
  rtrReusingPromise = 3255,
  rtrSchedulingTr = 3256,
  rtrTrSucceeded = 3257,
  rtrRunBegin = 3258,
  rtrRunCancelled = 3259,
  rtrRunVitCompile = 3260,
  rtrRunCanUnload = 3261,
  rtrRunCanLoad = 3262,
  rtrRunUnloading = 3263,
  rtrRunLoading = 3264,
  rtrRunLoaded = 3265,
  rtrRunSwapping = 3266,
  rtrRunFinalizing = 3267,
  rtrCancelNavigationStart = 3268,
  rtrCancelNavigationCompleted = 3269,
  rtrNextTr = 3270,
  rtrTrFailed = 3271,
  rtrNoCtx = 3272,
  rtrReadingAddressPlainly = 3273,
  rtrIsActiveFailed = 3274,
  // #endregion
  // #region viewport agent
  vpaCreated = 3300,
  vpaActivateFromVpNone = 3301,
  vpaActivateFromVpExisting = 3302,
  vpaActivateFromVpNext = 3303,
  vpaDeactivateFromVpNone = 3304,
  vpaDeactivateFromVpExisting = 3305,
  vpaDeactivationFromVpRunning = 3306,
  vpaDeactivateFromVpCurrent = 3307,
  vpaHandlesVpMismatch = 3308,
  vpaHandlesUsedByMismatch = 3309,
  vpaHandles = 3310,
  vpaIsAvailableInactive = 3311,
  vpaIsAvailableScheduled = 3312,
  vpaCanUnloadChildren = 3313,
  vpaCanUnloadExisting = 3314,
  vpaCanUnloadSelf = 3315,
  vpaCanUnloadFinished = 3316,
  vpaCanUnloadNone = 3317,
  vpaCanLoadNext = 3318,
  vpaCanLoadNone = 3319,
  vpaCanLoadResidue = 3320,
  vpaCanLoadResidueDelay = 3321,
  vpaCanLoadChildren = 3322,
  vpaCanLoadFinished = 3323,
  vpaUnloadingChildren = 3324,
  vpaUnloadingExisting = 3325,
  vpaUnloadingSelf = 3326,
  vpaUnloadingFinished = 3327,
  vpaUnloadingNone = 3328,
  vpaLoadingNext = 3329,
  vpaLoadingNone = 3330,
  vpaLoadingChildren = 3331,
  vpaLoadingFinished = 3332,
  vpaDeactivateCurrent = 3333,
  vpaDeactivateNone = 3334,
  vpaDeactivationRunning = 3335,
  vpaActivateNextScheduled = 3336,
  vpaActivateNext = 3337,
  vpaActivateNone = 3338,
  vpaSwapEmptyCurr = 3339,
  vpaSwapEmptyNext = 3340,
  vpaSwapSkipToChildren = 3341,
  vpaSwap = 3342,
  vpaProcessDynamicChildren = 3343,
  vpaScheduleUpdate = 3344,
  vpaCancelUpdate = 3345,
  vpaEndTransitionEmptyCurr = 3346,
  vpaEndTransitionActiveCurrLifecycle = 3347,
  vpaEndTransitionActiveCurrReplace = 3348,
  vpaDispose = 3349,
  vpaUnexpectedActivation = 3350,
  vpaUnexpectedDeactivation = 3351,
  vpaUnexpectedState = 3352,
  vpaUnexpectedGuardsResult = 3353,
  vpaCanLoadGuardsResult = 3354,
  vpaLoadedChildren = 3355,
  vpaLoadedSelf = 3356,
  vpaLoadedFinished = 3357,
  vpaLoadedNone = 3358,
  // #endregion
  // #region instruction
  instrInvalid = 3400,
  instrNoFallback = 3401,
  instrUnknownRedirect = 3402,
  instrInvalidUrlComponentOperation = 3403,
  instrIncompatiblePathGenerationInstr = 3404,
  instrUnknownRouteTarget = 3405,
  instrDuplicateRouteId = 3406,
  instrViewportsNotInAddress = 3407,
  instrParentSegmentBeyondPath = 3408,
  instrParameterRouteTakesName = 3409,
  instrFallbackForRouteOfAncestor = 3410,
  instrInstructionsNotInPath = 3411,
  instrInvalidLinkRoute = 3412,
  instrRouteIdAsPath = 3413,
  instrLegacySyntaxInPath = 3414,
  instrParentPrefixAtRoot = 3415,
  instrRouteOfAncestorForRoutePath = 3416,
  instrKeysNotRead = 3417,
  instrRouteIdWithPrefix = 3418,
  // #endregion
  // #region navigation model
  nmNoEndpoint = 3450,
  // #endregion
  // #region expression
  exprUnexpectedSegment = 3500,
  exprNotDone = 3501,
  exprUnexpectedKind = 3502,
  // #endregion
  // #region route
  rtConfigFromHookApplied = 3550,
  rtNoCtxStrComponent = 3551,
  rtNoComponent = 3552,
  rtNoCtxLazyImport = 3553,
  rtInvalidConfigProperty = 3554,
  rtInvalidConfig = 3555,
  rtUnknownConfigProperty = 3556,
  rtUnknownRedirectConfigProperty = 3557,
  rtInvalidOperationNavigationStrategyComponent = 3558,
  // #endregion
}
_END_CONST_ENUM();

const eventMessageMap: Record<Events, string> = {
  // #region viewport
  [Events.vpHydrated]: 'hydrated',
  [Events.vpAttaching]: 'attaching',
  [Events.vpDetaching]: 'detaching',
  [Events.vpDispose]: 'dispose',
  // #endregion

  // #region component agent
  [Events.caCreated]: 'created',
  [Events.caActivateSelf]: 'activating - self',
  [Events.caActivateInitiator]: 'activating - via initiator',
  [Events.caDeactivateSelf]: 'deactivating - self',
  [Events.caDeactivateInitiator]: 'deactivating - via initiator',
  [Events.caDispose]: 'disposing',
  [Events.caCanUnload]: 'canUnload(next:%s) - invoking %s hooks',
  [Events.caCanLoad]: 'canLoad(next:%s) - invoking %s hooks',
  [Events.caUnloading]: 'unloading(next:%s) - invoking %s hooks',
  [Events.caLoading]: 'loading(next:%s) - invoking %s hooks',
  [Events.caLoaded]: 'loaded(next:%s) - invoking %s hooks',
  // #endregion

  // #region location manager
  [Events.lmBaseHref]: 'baseHref set to path: %s',
  [Events.lmStartListening]: 'starting listening to %s',
  [Events.lmStopListening]: 'stopping listening to %s',
  [Events.lmPushState]: 'pushing to history state: %s (title: \'%s\', url: \'%s\')',
  [Events.lmReplaceState]: 'replacing history state: %s (title: \'%s\', url: \'%s\')',
  [Events.lmPushStateNonSerializable]: 'pushing to history state: NOT_SERIALIZABLE (title: \'%s\', url: \'%s\')',
  [Events.lmReplaceStateNonSerializable]: 'replacing history state: NOT_SERIALIZABLE (title: \'%s\', url: \'%s\')',
  // #endregion

  // #region route context
  [Events.rcCreated]: 'created',
  [Events.rcNodeChanged]: 'Node changed from %s to %s',
  [Events.rcResolveNullishContext]: 'The given context is nullish (%s); resolving to root RouteContext',
  [Events.rcResolveInstance]: 'The given context (%s) is an instance of RouteContext; resolving to it',
  [Events.rcResolveNode]: 'The given context is a node (nodeName:%s); resolving RouteContext from controller\'s RenderContext',
  [Events.rcResolveNodeFailed]: 'Failed to resolve RouteContext from node %s; error:',
  [Events.rcResolveCe]: 'The given context is a custom element viewmodel (name:%s); resolving RouteContext from controller\'s RenderContext',
  [Events.rcResolveCtrl]: 'The given context is a custom element controller (name:%s); resolving RouteContext from controller\'s RenderContext',
  [Events.rcResolveVpa]: 'Resolving viewport agent for the request: %s',
  [Events.rcCreateCa]: 'Creating component agent for the node: %s',
  [Events.rcRegisterVp]: 'Registering viewport: %s',
  [Events.rcRegisterVpSkip]: 'Skipping registering viewport: %s; it is already registered',
  [Events.rcUnregisterVp]: 'Unregistering viewport: %s',
  [Events.rcUnregisterVpSkip]: 'Skipping unregistering viewport: %s; it is not registered',
  [Events.rcRecognizePath]: 'Recognizing path: %s',
  [Events.rcAddRoute]: 'Adding route: %s',
  // The last %s has a reason for each path that was tried. A link adds a sentence to the reasons where nothing but
  // values is missing: LinkState (resources/link-state.ts) writes it, because what there is to say depends on the link.
  [Events.rcEagerPathGenerationFailed]: 'Unable to eagerly generate path for %s; reasons: %s',
  [Events.rcNoAppRoot]: 'The provided container has no registered IAppRoot. RouteContext.setRoot can only be used after Aurelia.app was called, on a container that is within that app\'s component tree.',
  [Events.rcHasRootContext]: 'A root RouteContext is already registered. A possible cause is the RouterConfiguration being registered more than once in the same container tree. If you have a multi-rooted app, make sure you register RouterConfiguration only in the "forked" containers and not in the common root.',
  [Events.rcNoRootCtrl]: 'The provided IAppRoot does not (yet) have a controller. A possible cause is calling this API manually before Aurelia.start() is called',
  [Events.rcResolveInvalidCtxType]: 'Invalid context type: %s',
  [Events.rcNoNode]: 'Invariant violation: RouteNode should be set immediately after the RouteContext is created. Context: %s',
  [Events.rcNoVpa]: 'RouteContext has no ViewportAgent: %s',
  [Events.rcNoPathLazyImport]: 'Invalid route config. When the component property is a lazy import, the path must be specified.',
  [Events.rcNoAvailableVpa]: 'Failed to resolve %s at:\n%s',
  [Events.rcInvalidLazyImport]: '%s does not appear to be a component or CustomElement recognizable by Aurelia; make sure to use the @customElement decorator for your class if not using conventions.',
  [Events.rcUnexpectedEmptyPathForEagerLoading]: 'Empty path encountered (%s) while the router is configured for eager loading. This may result in unexpected behavior. Consider using non-empty paths and/or "default" attribute for au-viewports.',
  [Events.rcParamterizedPathHasChildren]: 'The parameterized path %s has child routes while the router is configured without eager loading. This may result in unexpected behavior.',
  [Events.rcNoContextStringComponent]: 'Expected context for string component, got none.',
  // The first route path of the route, its routing context, the route id that it had until now, and twice the route
  // id that its component declares.
  [Events.rcLazyRouteIdChanged]: 'The route with the route path \'%s\' in \'%s\' had the route id \'%s\' until its component was loaded; the component declares the route id \'%s\'. From now on the route answers to both. Write the route id on the route, next to its route path (id: \'%s\'), so that the route has only that route id from the start.',
  // The text has the route id five times, the first route path of its route three times, and the routing context
  // of both routes once. The fifth %s is how the route id is written in 'route', for a template and for code.
  // warnOfRouteIdsAsRoutePaths (diagnostics.ts) writes it: a route that takes values has them there.
  [Events.rcRouteIdIsRoutePath]: '\'%s\' is the route id of the route with the route path \'%s\' in \'%s\', and a route path of another route there. As a path, \'%s\' opens that other route; in \'route\' (%s), it opens the route with the route path \'%s\'. So that \'%s\' names one route, give the route with the route path \'%s\' another route id, and use the new one wherever \'%s\' is written in \'route\'.',
  // #endregion

  // #region router events
  [Events.rePublishingEvent]: 'Publishing event: %s',
  [Events.reInvokingSubscriber]: 'Invoking subscriber #%s (event: %s)',
  // #endregion

  // #region router
  [Events.rtrLoading]: 'Loading instruction: %s',
  [Events.rtrIsActive]: 'Checking if the route %s is active in context %s',
  [Events.rtrResolvingRcExisting]: 'Resolving existing RouteContext for %s',
  [Events.rtrResolvingRcNew]: 'Creating new RouteContext for %s',
  [Events.rtrIgnoringIdenticalNav]: 'Ignoring navigation triggered by \'%s\' because it is the same URL as the previous navigation which was triggered by \'api\'.',
  [Events.rtrReusingPromise]: 'Reusing promise/resolve/reject from the previously failed transition %s',
  [Events.rtrSchedulingTr]: 'Scheduling transition: %s',
  [Events.rtrTrSucceeded]: 'Transition succeeded: %s',
  [Events.rtrRunBegin]: 'Running transition: %s',
  [Events.rtrRunCancelled]: 'Aborting transition %s because a new transition was queued in response to the NavigationStartEvent',
  [Events.rtrRunVitCompile]: 'Compiling viewport instructions tree %s',
  [Events.rtrRunCanUnload]: 'invoking canUnload on %s nodes',
  [Events.rtrRunCanLoad]: 'invoking canLoad on %s nodes',
  [Events.rtrRunUnloading]: 'invoking unloading on %s nodes',
  [Events.rtrRunLoading]: 'invoking loading on %s nodes',
  [Events.rtrRunLoaded]: 'invoking loaded on %s nodes',
  [Events.rtrRunSwapping]: 'invoking swapping on %s nodes',
  [Events.rtrRunFinalizing]: 'finalizing transition',
  [Events.rtrCancelNavigationStart]: 'navigation %s',
  [Events.rtrCancelNavigationCompleted]: 'navigation %s; finished.',
  [Events.rtrNextTr]: 'scheduling next transition: %s',
  // A %s for the error would turn it into text and lose the stack in the console.
  [Events.rtrTrFailed]: 'Transition %s failed with error:',
  [Events.rtrNoCtx]: 'Root RouteContext is not set. Did you forget to register RouteConfiguration, or try to navigate before calling Aurelia.start()?',
  // The transition, and what kept the URL from resolving: a route or a viewport that is not there.
  [Events.rtrReadingAddressPlainly]: 'The URL, as the legacy URL syntax reads it, does not resolve in transition %s (%s); reading the URL as a plain path instead',
  // The instructions that Router.isActive was asked for, and the error that kept them from being compared.
  [Events.rtrIsActiveFailed]: 'The instructions %s could not be compared with what is shown, so they are treated as inactive: %s',
  // #endregion

  // #region viewport agent
  [Events.vpaCreated]: 'created',
  [Events.vpaActivateFromVpNone]: 'Nothing to activate at %s',
  [Events.vpaActivateFromVpExisting]: 'Activating existing component agent at %s',
  [Events.vpaActivateFromVpNext]: 'Activating next component agent at %s',
  [Events.vpaDeactivateFromVpNone]: 'Nothing to deactivate at %s',
  [Events.vpaDeactivateFromVpExisting]: 'Deactivating existing component agent at %s',
  [Events.vpaDeactivationFromVpRunning]: 'Already deactivating at %s',
  [Events.vpaDeactivateFromVpCurrent]: 'Deactivating current component agent at %s',
  [Events.vpaHandlesVpMismatch]: 'Cannot handle the request %s due to viewport name mismatch %s',
  [Events.vpaHandlesUsedByMismatch]: 'Cannot handle the request %s as componentName not included in usedBy %s',
  [Events.vpaHandles]: 'Viewport %s can handle the request %s',
  [Events.vpaIsAvailableInactive]: 'Viewport is not available as it is inactive',
  [Events.vpaIsAvailableScheduled]: 'Viewport is not available as an update is scheduled for %s',
  [Events.vpaCanUnloadChildren]: 'Invoking on children at %s',
  [Events.vpaCanUnloadExisting]: 'Invoking on existing component at %s',
  [Events.vpaCanUnloadSelf]: 'Finished invoking on children, now invoking on own component at %s',
  [Events.vpaCanUnloadFinished]: 'Finished at %s',
  [Events.vpaCanUnloadNone]: 'Nothing to unload at %s',
  [Events.vpaCanLoadNext]: 'Invoking on next component at %s',
  [Events.vpaCanLoadNone]: 'Nothing to load at %s',
  [Events.vpaCanLoadResidue]: 'Compiling residue for %s; plan is set to %s',
  [Events.vpaCanLoadResidueDelay]: 'Delaying residue compilation for %s until activate',
  [Events.vpaCanLoadChildren]: 'Finished own component; invoking on children at %s',
  [Events.vpaCanLoadFinished]: 'Finished at %s',
  [Events.vpaUnloadingChildren]: 'Invoking on children at %s',
  [Events.vpaUnloadingExisting]: 'Invoking on existing component at %s',
  [Events.vpaUnloadingSelf]: 'Finished invoking on children, now invoking on own component at %s',
  [Events.vpaUnloadingFinished]: 'Finished at %s',
  [Events.vpaUnloadingNone]: 'Nothing to unload at %s',
  [Events.vpaLoadingNext]: 'Invoking on next component at %s',
  [Events.vpaLoadingNone]: 'Nothing to load at %s',
  [Events.vpaLoadingChildren]: 'Finished own component; invoking on children at %s',
  [Events.vpaLoadingFinished]: 'Finished at %s',
  [Events.vpaDeactivateCurrent]: 'Invoking on the current component at %s',
  [Events.vpaDeactivateNone]: 'Nothing to deactivate at %s',
  [Events.vpaDeactivationRunning]: 'Already deactivating at %s',
  [Events.vpaActivateNextScheduled]: 'Invoking canLoad(), loading(), activate() and loaded() on the next component at %s',
  [Events.vpaActivateNext]: 'Invoking on the next component at %s',
  [Events.vpaActivateNone]: 'Nothing to activate at %s',
  [Events.vpaSwapEmptyCurr]: 'Running activate on next instead, because there is nothing to deactivate at %s',
  [Events.vpaSwapEmptyNext]: 'Running deactivate on current instead, because there is nothing to activate at %s',
  [Events.vpaSwapSkipToChildren]: 'Skipping this level and swapping children instead at %s',
  [Events.vpaSwap]: 'Swapping current and next at %s',
  [Events.vpaProcessDynamicChildren]: 'Processing dynamic children at %s',
  [Events.vpaScheduleUpdate]: 'Scheduling update for %s; plan is set to %s',
  [Events.vpaCancelUpdate]: 'Cancelling update for %s',
  [Events.vpaEndTransitionEmptyCurr]: 'setting currState to State.currIsEmpty at %s',
  [Events.vpaEndTransitionActiveCurrLifecycle]: 'setting currState to State.currIsActive at %s',
  [Events.vpaEndTransitionActiveCurrReplace]: 'setting currState to State.currIsActive and reassigning curCA at %s',
  [Events.vpaDispose]: 'disposing at %s',
  [Events.vpaUnexpectedActivation]: 'Unexpected viewport activation outside of a transition context at %s',
  [Events.vpaUnexpectedDeactivation]: 'Unexpected viewport deactivation outside of a transition context at %s',
  [Events.vpaUnexpectedState]: 'Unexpected state at %s of %s',
  [Events.vpaUnexpectedGuardsResult]: 'Unexpected guardsResult %s at %s',
  [Events.vpaCanLoadGuardsResult]: 'canLoad returned redirect result %s by the component agent %s',
  [Events.vpaLoadedChildren]: 'Invoking loaded() on children at %s',
  [Events.vpaLoadedSelf]: 'Finished children; invoking loaded() on own component at %s',
  [Events.vpaLoadedFinished]: 'Finished loaded() at %s',
  [Events.vpaLoadedNone]: 'Nothing to invoke loaded() on at %s',
  // #endregion

  // #region instruction
  // The first %s quotes the value as it was written (describeValue, util.ts). The second %s says what is wrong with
  // this value: describeInvalidInstruction (diagnostics.ts) has a reason for each case. A production build prints
  // a token for the reason and then the value.
  [Events.instrInvalid]: 'Invalid instruction %s: %s. An instruction is a path (a string), a component (a class, a custom element view model, or a custom element definition, whole or partial), or an instruction object: { route, params?, viewport?, children? } or { path, params?, viewport? }. In the first object, \'route\' takes a route id (a string) or a component, and \'component\' is another key for \'route\'.',
  // The path, the routing context in which it matches no route path, the viewport, and the hint. explainUnknownRoute
  // (diagnostics.ts) writes the hint: how a route of an ancestor that the path matches is reached, or what a warning
  // has said the path is and what to write in its place, or else the question about the routes list. For a URL that
  // starts with a route as the legacy URL syntax reads it, the question is followed by a sentence that names
  // LegacyUrlSyntax. A production build, which has no hint, has that name as one more parameter after its five, for
  // every URL that has a character of that syntax (createFallbackNode).
  [Events.instrNoFallback]: 'Neither the route \'%s\' matched any configured route at \'%s\' nor a fallback is configured for the viewport \'%s\' - %s',
  [Events.instrUnknownRedirect]: '\'%s\' did not match any configured route or registered component name at \'%s\' - did you forget to add \'%s\' to the routes list of the route decorator of \'%s\'?',
  [Events.instrInvalidUrlComponentOperation]: 'Invalid instruction type %s for "toUrlComponent" operation. If you are seeing this error, then it is probably because of an internal bug. Please report it.',
  [Events.instrIncompatiblePathGenerationInstr]: 'The given instruction is not compatible for eagerly generating path: %s',
  // The first %s says what was asked for: a route id, or a component. The last %s lists the routes that were searched
  // and says what to write instead. describeUnknownTarget (diagnostics.ts) writes it: that depends on those routes.
  // A production build prints the name, the first routing context that was searched, and 'route-id' or 'component'.
  [Events.instrUnknownRouteTarget]: 'No route has %s. %s',
  // The route id, the routing context, and the first route path of each of the two routes. A production build has
  // the two route paths as two parameters, each in its quotes.
  [Events.instrDuplicateRouteId]: 'The route id \'%s\' is given to more than one route in \'%s\': the routes with the route paths %s. A route id names one route, so give each of them a route id of its own.',
  // The URL that the navigation wrote, without the deployment base, and a line for each viewport whose component the
  // URL does not carry. describeUnwrittenViewports (diagnostics.ts) writes the lines: what keeps a component in the
  // URL depends on its route, on its viewport and on its siblings. warnOfUnwrittenViewports (diagnostics.ts) writes the
  // warning once for a set of lines.
  [Events.instrViewportsNotInAddress]: 'The URL \'%s\' does not carry everything that is on screen. What it leaves out is lost after a reload, in a bookmark, or when the user goes back:%s',
  // The second %s is the rest of the sentence, and what to do. describePathPlace (diagnostics.ts) writes it: that
  // depends on where the path is in its call. A production build prints a token for that place and then the path.
  [Events.instrParentSegmentBeyondPath]: 'The path \'%s\'%s',
  // The path; the route path of the route that took it, and the routing context of that route; 'value of its
  // parameter', or 'values of its parameters'; the path again; the component whose routes list has the route that the
  // path matches as well, the component that the path was written for, and the path with '../' that leads to that
  // route. The last %s says how each of the two routes is opened without this warning. warnOfParameterRouteTakingName
  // (diagnostics.ts) writes it: that depends on the values, and on the other instructions of the call.
  [Events.instrParameterRouteTakesName]: '\'%s\' opens the route with the route path \'%s\' in \'%s\': that route takes it as the %s. \'%s\' also matches a route in the routes list of \'%s\'; from \'%s\' that route is \'%s\'.%s',
  // The path, the routing context in which it matches no route path, the component whose routes list has the route
  // that it matches, the component that the path was written for, and the path with '../' that leads to that route.
  // The last %s is empty, or says that this path needs a call of its own, and why: explainUnknownRoute
  // (diagnostics.ts) adds it for a call with several instructions, and for a path after or below a route or a
  // component in its call.
  [Events.instrFallbackForRouteOfAncestor]: '\'%s\' matches no route path in \'%s\', so the fallback is shown. It matches a route in the routes list of \'%s\'; from \'%s\' that route is \'%s\'.%s',
  // The last %s says what is left out, and what to do. describeUnwritten (diagnostics.ts) writes it: it is a
  // different thing for several instructions and for values that no route path has taken.
  [Events.instrInstructionsNotInPath]: 'The path \'%s\' leaves out %s',
  // The %s says what the link has, and what to write instead. LoadCustomAttribute (resources/load.ts) writes it, in a
  // development build only. A production build prints a token for the case, and the value where the case has one.
  [Events.instrInvalidLinkRoute]: 'The load attribute of a link has %s',
  // The path, and the routing context in which it matches no route path. The last %s says what the path is, the route
  // id of which route, and what to write in its place. describeRouteWithId (diagnostics.ts) writes it: the spellings
  // depend on the route, on what follows the route id in the path, and on where the path was written. For a URL,
  // which nobody wrote, it names the path to the route and what reads a route id in a URL.
  [Events.instrRouteIdAsPath]: 'The path \'%s\' matches no route path in \'%s\': %s',
  // The path, and the routing context in which it matches no route path. The last %s says what the legacy URL syntax
  // reads in the path, gives one spelling for the whole string as it was written, and says what a URL does with
  // that spelling. describeLegacySyntax (diagnostics.ts) writes it: that depends on the shapes that the path has, on
  // the route ids of the application, and on whether somebody wrote the path. This warning and the one for a route
  // id in a path start alike, with the path and where it matches no route path: warnOfOtherReadings remembers by
  // that start which paths somebody was told about.
  [Events.instrLegacySyntaxInPath]: 'The path \'%s\' matches no route path in \'%s\': %s',
  // The path as it was written; what it is read as, which is the path without its prefix, in quotes, or 'the empty
  // path' where the prefix leaves no path: nothing, or only a query or a fragment; and how the call at hand passes
  // the component that the path is meant to start at. warnOfParentPrefix (diagnostics.ts) writes the last two: they
  // depend on the path, and on whether load or a path generator was called.
  [Events.instrParentPrefixAtRoot]: 'The \'..\' at the start of the path \'%s\' has no effect, and the path is read as %s: it starts at the application root, which has no parent. To start it at a component, use resolve(IContextRouter) in that component, or pass the component %s. Otherwise, write the path from the application root.',
  // The route id, the route path of the route that the lookup found, and the routing context of that route. The last
  // %s says which route has the text as its route path where the lookup started, and how each of the two routes is
  // written as a path. warnOfRouteOfParent (diagnostics.ts) writes it: both paths depend on the routes.
  [Events.instrRouteOfAncestorForRoutePath]: 'The route id \'%s\' opens the route with the route path \'%s\' in \'%s\'. %s',
  // The first %s quotes the object as it was written (describeValue, util.ts). The second %s lists the keys, and the
  // last %s says where such a thing goes. warnOfKeysNotRead (diagnostics.ts) writes it: that depends on the keys,
  // and on the object that has them.
  [Events.instrKeysNotRead]: 'The instruction object %s has %s, which the router does not read on an instruction object. %s',
  // The route id, and the text as it was written, with its prefix: a run of './' and '../' before the route id. The
  // last %s says what to write in its place: the route id alone, or a path where the route id alone does not open
  // that route. warnOfRouteIdWithPrefix (diagnostics.ts) writes it: that depends on where the route was found, and
  // on what the instruction has next to its text.
  [Events.instrRouteIdWithPrefix]: 'The route id \'%s\' is written with a prefix, as \'%s\'. That form is deprecated. %s',
  // #endregion

  // #region navigation model
  [Events.nmNoEndpoint]: 'No endpoint found for path \'%s\'',
  // #endregion

  // #region expression
  [Events.exprUnexpectedSegment]: 'Expected %s at index %s of \'%s\', but got: \'%s\' (rest=\'%s\')',
  [Events.exprNotDone]: 'Unexpected \'%s\' at index %s of \'%s\'',
  [Events.exprUnexpectedKind]: 'Unexpected expression kind %s',
  // #endregion

  // #region route
  [Events.rtConfigFromHookApplied]: 'Invalid operation, the configuration from the get hook is already applied.',
  [Events.rtNoCtxStrComponent]: 'When retrieving the RouteConfig for a component name, a RouteContext (that can resolve it) must be provided',
  [Events.rtNoComponent]: 'Could not find a CustomElement named \'%s\' in the current container scope of %s. This means the component is neither registered at Aurelia startup nor via the \'dependencies\' decorator or static property.',
  [Events.rtNoCtxLazyImport]: 'RouteContext must be provided when resolving an imported module',
  [Events.rtInvalidConfigProperty]: 'Invalid route config property: "%s". Expected %s, but got %s.',
  [Events.rtInvalidConfig]: 'Invalid route config: expected an object or string, but got: %s',
  [Events.rtUnknownConfigProperty]: 'Unknown route config property: "%s.%s". Please specify known properties only.',
  [Events.rtUnknownRedirectConfigProperty]: 'Unknown redirect route config property: "%s.%s". Only \'path\' and \'redirectTo\' should be specified for redirects.',
  [Events.rtInvalidOperationNavigationStrategyComponent]: 'Invalid operation, the component is not yet resolved for the navigation strategy (id: %s).',
  // #endregion
};

/**
 * Only happens in DEV mode.
 *
 * @internal
 */
export function trace(logger: ILogger, event: Events, ...optionalParameters: unknown[]): void {
  const message = eventMessageMap[event] ?? 'Unknown event';
  logger.trace(`AUR${event}: ${message}`, ...optionalParameters);
}

/**
 * Only happens in DEV mode.
 *
 * @internal
 */
export function debug(logger: ILogger, event: Events, ...optionalParameters: unknown[]): void {
  const message = eventMessageMap[event] ?? 'Unknown event';
  logger.debug(`AUR${event}: ${message}`, ...optionalParameters);
}

/** @internal */
export function warn(logger: ILogger, event: Events, ...optionalParameters: unknown[]): void {
  if (__DEV__) {
    const message = eventMessageMap[event];
    logger.warn(`AUR${event}: ${message}`, ...optionalParameters);
  } else {
    logger.warn(`AUR${event}`, ...optionalParameters.map(p => String(p)));
  }
}

/** @internal */
export function error(logger: ILogger, event: Events, context: unknown, err: unknown): void {
  if (__DEV__) {
    const message = eventMessageMap[event];
    logger.error(`AUR${event}: ${message}`, context, err);
  } else {
    logger.error(`AUR${event}`, String(context), err);
  }
}

/** @internal */
export function getMessage(event: Events, ...optionalParameters: unknown[]) {
  if (__DEV__) {
    const paddedCode = String(event).padStart(4, '0');
    const link = `https://docs.aurelia.io/developer-guides/error-messages/router/aur${paddedCode}`;
    let message = eventMessageMap[event];
    let offset = 0;
    while (message.includes('%s') || offset < optionalParameters.length) {
      // Read here, not inside the function below: once the placeholders are used up the function is no longer
      // called, and the loop still has to get past the remaining parameters.
      const value = String(optionalParameters[offset++]);
      // A function, because a replacement string is not taken literally: `$'`, `$&`, `` $` `` and `$$` in it are
      // patterns. A parameter that quotes a route name ending in `$` (the AUR3401 hint) would lose text.
      message = message.replace('%s', () => value);
    }
    return `AUR${event}: ${message}\n\nFor more information, see: ${link}`;
  }
  return `AUR${event}:${optionalParameters.map(p => String(p)).join(':')}`;
}

export function logAndThrow(err: Error, logger: ILogger): never {
  logger.error(err);
  throw err;
}
