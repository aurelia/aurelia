export {
  type IViewport,
} from './resources/viewport';

export {
  RouterConfiguration,
  RouterRegistration,
  DefaultComponents,
  DefaultResources,
  ViewportCustomElement,
  ViewportCustomElementRegistration,
  LoadCustomAttribute,
  LoadCustomAttributeRegistration,
  HrefCustomAttribute,
  HrefCustomAttributeRegistration,
  type IRouterConfigurationOptions,
} from './configuration';

export {
  LegacyUrlSyntax,
} from './legacy-url-syntax';

export {
  type IRouteViewModel,
} from './component-agent';

export {
  type RouteableComponent,
  type NavigationInstruction,
  type NavigationInstructionType,
  type IViewportInstruction,
  type Params,
  type ViewportInstruction,
  type ITypedNavigationInstruction,
  type ITypedNavigationInstruction_string,
  type ITypedNavigationInstruction_ViewportInstruction,
  type ITypedNavigationInstruction_CustomElementDefinition,
  type ITypedNavigationInstruction_Promise,
  type ITypedNavigationInstruction_IRouteViewModel,
  NavigationStrategy,
} from './instructions';

export {
  ILocationManager,
  ServerLocationManager,
} from './location-manager';

export {
  RouteConfig,
  Route,
  type RouteType,
  route,
} from './route';

export {
  IRouteContext,
  RouteContext,
  type RouteParameterValue,
  type RouteParameterMergeStrategy,
  type RouteParametersOptions,
  type INavigationModel,
  type INavigationRoute,
  type LazyRoute,
  type RouteTableEntry,
} from './route-context';

export {
  AST,
  RouteExpression,
  CompositeSegmentExpression,
  ScopedSegmentExpression,
  SegmentGroupExpression,
  SegmentExpression,
  ComponentExpression,
  ViewportExpression,
  ParameterListExpression,
  ParameterExpression,
  type ExpressionKind,
} from './route-expression';

export {
  type IRouteNodeInitializationOptions,
  RouteNode,
  RouteTree,
} from './route-tree';

export {
  isManagedState,
  toManagedState,
  IRouter,
  Router,
  Transition,
} from './router';

export {
  IRouterOptions,
  type INavigationOptions,
  RouterOptions,
  NavigationOptions,
  type HistoryStrategy,
  type FallbackFunction,
  type Routeable,
  type IRouteConfig,
  type IChildRouteConfig,
} from './options';

export {
  AuNavId,
  type ManagedState,
  IRouterEvents,
  type RouterEvent,
  LocationChangeEvent,
  NavigationStartEvent,
  NavigationEndEvent,
  NavigationCancelEvent,
  NavigationErrorEvent,
} from './router-events';

export {
  IStateManager,
} from './state-manager';

export {
  ViewportAgent,
} from './viewport-agent';

export {
  type IUrlParser,
  pathUrlParser,
  fragmentUrlParser,
} from './url-parser';

export {
  ICurrentRoute,
  type ParameterInformation,
} from './current-route';

export {
  IContextRouter,
} from './context-router';
