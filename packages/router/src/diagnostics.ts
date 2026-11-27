/**
 * The functions of the router that only a development build calls, with the types and constants that only they
 * use: they write the warnings, and the sentences of an error that say what was found and what to write instead.
 * A production build calls none of them: every call from the rest of the router is in a branch that only a
 * development build has. They are grouped by message, in the order of the codes, and what several messages share
 * comes last.
 */

import { emptyArray, emptyObject, type IIndexable, ILogger, isArray, isPromise } from '@aurelia/kernel';
import { type ConfigurableRoute, type Parameter, RESIDUE } from '@aurelia/route-recognizer';
import { CustomElement, type CustomElementDefinition, IPlatform, isCustomElementController, isCustomElementViewModel } from '@aurelia/runtime-html';

import { Events, getMessage } from './events';
import {
  defaultViewportName,
  InstructionKind,
  type IViewportInstruction,
  type NavigationInstruction,
  NavigationInstructionType,
  type Params,
  type ViewportInstruction,
  type ViewportInstructionTree,
} from './instructions';
import { RouteConfig, RouteIdSource } from './route';
import {
  type $RecognizedRoute,
  type IRouteConfigContext,
  IRouteContext,
  LazyRoute,
  type LocatedRoute,
  pathParameter,
  RouteContext,
  type RouteTableEntry,
  TargetRole,
} from './route-context';
import {
  configOf,
  findFallback,
  hasNoRoutes,
  hasOwnText,
  isRecreated,
  mayBeLegacyUrl,
  recognizeIn,
  redirectPathOf,
  type RouteNode,
  syntaxOf,
  usesLegacySyntax,
  writeNode,
  Written,
} from './route-tree';
import { IRouter, type Router, type Transition, UnknownRouteError } from './router';
import { asSource, describeValue, isPlainObject } from './util';
import { type InvalidInstructionFault, isPartialViewportInstruction, isPathInstruction } from './validation';
import { State, type ViewportAgent, ViewportRequest } from './viewport-agent';

// AUR3166: paths that cannot be written with the values that they were given

/**
 * The parameters among `parameters` that require a value and have none in `params`, each once.
 *
 * @internal
 */
export function findUnvalued(parameters: Iterable<Parameter>, params: Params): string[] {
  const names = new Set<string>();
  for (const { name, isOptional } of parameters) {
    if (!isOptional && String(params[name] ?? '').length === 0) names.add(name);
  }
  return [...names];
}

/**
 * Development only: the keys of `params` that have a value which no parameter of the `paths` takes, where `params`
 * has no key at all for a parameter that is `missing`. One of them is likely to be that key, misspelled.
 *
 * Where `params` has the key of a missing parameter, its value is only not there yet, and no key is suspect.
 *
 * @internal
 */
export function findUnusedKeys(params: Params, missing: readonly string[], paths: readonly string[]): readonly string[] {
  const keys = Object.keys(params);
  if (missing.some(name => keys.includes(name))) return emptyArray;
  // The name of a parameter is the second group of the pattern (`:name`), or its fifth (`*name`).
  const taken = paths.flatMap(path => Array.from(path.matchAll(pathParameter), match => match[2] ?? match[5]));
  return keys.filter(key => !taken.includes(key) && String(params[key] ?? '').length > 0);
}

// AUR3180: a route id that is a route path of another route

/**
 * Development only (AUR3180): warns where a route id that is written for a route of `context`, on the route or by
 * its component, is a route path of another route of that routing context.
 *
 * A string is a path, and a path is matched against route paths only. So such a text names two routes: as a string
 * the route that has it as a route path, and where a route id goes the route that has it as its route id. An
 * earlier version of the router read a route id in a string first, so a string that was written for it opens
 * another page, and nothing fails. Nothing can say that where the string is used, because a path that names a
 * route is as it should be. So it is said of the routes, once, when all of them are known.
 *
 * The routes of one component that share the route id which the component declares are one route with several
 * route paths. And a redirect from the text that leads to the route with that route id is no other route either:
 * the string opens that very route. That is how an application keeps a URL alive which an earlier version of the
 * router opened by a route id (`redirectLeadsTo`).
 *
 * A route that is loaded on demand has the route id of its configuration here. Where its component declares
 * another one, the router says so when the component arrives (AUR3179), and the routes are not compared again.
 *
 * @internal
 */
export function warnOfRouteIdsAsRoutePaths(context: IRouteConfigContext, logger: ILogger): void {
  const routes = context.childRoutes.filter((x): x is RouteConfig | LazyRoute => !(x instanceof Promise));
  const written = routes.filter(x => x._idSource !== RouteIdSource.path);
  for (const id of new Set(written.map(x => x.id))) {
    const named = written.filter(x => x.id === id);
    const isOtherRouteWithPath = (route: RouteConfig | LazyRoute): boolean =>
      !named.includes(route) && route.path.includes(id) && !redirectLeadsTo(context, routes, route, id, named);
    if (routes.some(isOtherRouteWithPath)) {
      // The route with the route id is named by its first route path. Where that takes values, the route id is
      // written with them: without them it names no page.
      const routePath = named[0].path[0];
      const names = requiredParameters(routePath);
      const inRoute = routeSpellings(id, names.length > 0 ? placeholderValues(names) : null);
      logger.warn(getMessage(Events.rcRouteIdIsRoutePath, id, routePath, context._friendlyPath, id, inRoute, routePath, id, routePath, id));
    }
  }
}

/**
 * Development only (AUR3180): whether `route`, which has the route path `path`, redirects a string with that text
 * to one of the routes `to`. `routes` are the routes of `context`: `route` and `to` are among them.
 *
 * A redirect is followed as a navigation follows it (`createConfiguredNode`): to the first route that its path
 * names, and on from there where that route redirects again. So a redirect to a path that the route takes with a
 * value for its parameter (`users/me` for `users/:id`) leads to that route, and a redirect to a path that another
 * route takes first does not.
 *
 * What a path names is asked without leaving anything behind in the recognizer (`RouteConfigContext._ask`). A
 * route is told by its route paths there: the recognizer has the configuration of a route once for each of its
 * paths, and until a navigation matches one, it can be the factory or the promise of a component.
 *
 * With `useEagerLoading`, the routes of a component below the root stand in the one recognizer of the application
 * behind the paths of the routes above them. They are not asked there: such a redirect only counts where it has
 * the very text of a route path of one of the routes `to`.
 */
function redirectLeadsTo(
  context: IRouteConfigContext,
  routes: readonly (RouteConfig | LazyRoute)[],
  route: RouteConfig | LazyRoute,
  path: string,
  to: readonly (RouteConfig | LazyRoute)[],
): boolean {
  const redirectTo = route.redirectTo;
  if (redirectTo === null) return false;
  if (to.some(x => x.path.includes(redirectTo))) return true;
  if (context.parent?._recognizer === context._recognizer) return false;

  // The routes that have redirected so far. A redirect that comes back to one of them never arrives.
  const redirected = new Set<RouteConfig | LazyRoute>();
  try {
    for (let match = context._ask(path)?.[0].route; match !== void 0;) {
      const routePath = match.endpoint.route.path.replace(`/*${RESIDUE}`, '');
      const matched = routes.find(x => x.path.includes(routePath));
      if (matched === void 0 || redirected.has(matched)) return false;
      if (to.includes(matched)) return true;
      if (matched.redirectTo === null) return false;
      redirected.add(matched);
      match = context._ask(redirectPathOf(match, matched.redirectTo))?.[0].route;
    }
  } catch { /* A path that a parameter route cannot decode leads nowhere that is known. */ }
  return false;
}

// AUR3400: a value that is no instruction

/**
 * Development only (AUR3400): what is wrong with a value that is no instruction, in the words of the message. `key`
 * is the key that the reason names, where it names one.
 *
 * Only the development arm of its caller calls this function, so a production bundle has none of its sentences.
 *
 * @internal
 */
export function describeInvalidInstruction(fault: InvalidInstructionFault, key: string): string {
  switch (fault) {
    case 'both': return 'it has both \'route\' and \'component\'';
    case 'path-and-route': return `it has 'path' along with '${key}'`;
    case 'path-in-route': return `it has an object with a path in '${key}', where a route id or a component goes`;
    case 'array-in-route': return `it has an array in '${key}', where a route id or a component goes`;
    case 'path-children': return 'it has \'children\' along with \'path\', and \'children\' goes only with \'route\'';
    case 'path-not-read': return 'an object with a path is an instruction only where it is passed to a call or a link, by itself, in an array, or in \'children\'';
    case 'path-type': return 'its \'path\' is not a string';
    case 'neither': return 'it has no value in any of \'route\', \'component\', and \'path\'';
    case 'array': return 'it is an array';
    case 'query-viewport': return 'a query-only or fragment-only path keeps the page that is shown, so an object with one cannot name a viewport';
    case 'strategy': return 'a navigation strategy is not an instruction; it goes in the \'component\' of a route configuration';
  }
}

// AUR3401: a path that names no route, and AUR3410 where a fallback answers for it

/**
 * For the messages of a development build: the nearest ancestor of `ctx` in which `path` names a route, as
 * [name of the component of that ancestor, the path that its route matched, the spelling that reaches it, name of the
 * component that the spelling is counted from].
 *
 * A page that links to a sibling by its bare name is the most common case: the name is looked up among the child
 * routes of the page, but the route is configured one level up and is reached with '../'. `path` is the name with the
 * rest of its chain ('detail/42'), as the caller recognized it, so that a route with parameters is found too.
 *
 * The spelling is for whoever wrote the call, so it is counted from the component that the call was given for
 * (`ViewportInstructionTree._prefixes`), with one '../' for each level up to the ancestor. While a call is read
 * where it was given, that is the component of `ctx`. But a call is moved up as a whole before its paths are read,
 * by a path that starts with '../' and by a first instruction that names a route of a parent, and `ctx` is then a
 * parent of where the call was given. From a team layout, '../about' is read in the users layout above it. Where
 * the root has a route for it, the spelling from the team layout is '../../about': counted from the users layout,
 * it would be the path that was written. The component is returned with the spelling, so that a message names the
 * one that its path is counted from.
 */
function findRouteOfAncestor(
  ctx: IRouteContext,
  path: string,
  authoredVi: ViewportInstruction | null,
): [ancestor: string, path: string, spelling: string, from: string] | null {
  // - Only an instruction of the navigation itself qualifies. It is read in this very context, and its call says
  //   where it was given, so the levels up to an ancestor can be counted for it. The rest of a longer path and the
  //   default of a viewport are resolved here too, and '../' written there does not lead to a parent of this context.
  // - Not with eager loading. Explaining must leave nothing behind, and there all contexts share one recognizer:
  //   asked like this it answers for the root, and asked relative to an ancestor it memoizes under the combined
  //   path, which a later navigation that splits the same path differently reads back. Without eager loading an
  //   ancestor memoizes here what a navigation in that ancestor memoizes, and no lazy route is loaded.
  // - A parameter route, a catch-all route and an empty path (with the whole path as its residue) match every
  //   name. Only a route that begins with a fixed segment is a route that the path names.
  // - The search must not replace what it explains. An ancestor can throw where this context did not, because a
  //   parameter route decodes what it matches and a name such as '50%' does not decode.
  try {
    const instructions = ctx.container.get(IRouter).currentTr.instructions;
    if (authoredVi !== null && !ctx.options.useEagerLoading && instructions.children.includes(authoredVi)) {
      // The routing context that the call was given for, and one '../' for each level from there up to `ctx`.
      // Instructions that the router created itself, as for what a guard returned, have no note of it: they are
      // counted from `ctx`, and so is a call that was not given for `ctx` or below it.
      const given = instructions._prefixes?.context ?? ctx;
      let moved = '';
      let reached: IRouteContext | null = given;
      for (; reached !== null && reached !== ctx; reached = reached.parent) moved += '../';
      const [from, toCtx] = reached === ctx ? [given, moved] : [ctx, ''];
      for (let ancestor = ctx.parent, up = `${toCtx}../`; ancestor !== null; ancestor = ancestor.parent, up += '../') {
        const rr = ancestor.routeConfigContext.recognize(path)?.[0];
        if (rr !== void 0 && /^[^:*/]/.test(rr.route.endpoint.route.path)) {
          return [ancestor.routeConfigContext.component.name, rr.route.path, `${up}${rr.route.path}`, from.routeConfigContext.component.name];
        }
      }
    }
  } catch { /* no answer */ }
  return null;
}

/**
 * Development only (AUR3401, AUR3410, AUR3413, AUR3414): says what is known about `path`, which names no route in
 * the context of `node`. `authoredVi` is the instruction that has the path, as it was passed in, and `viewport` the
 * viewport that it asks for.
 *
 * A path that is written as something else than a path, the route id of a route or the legacy URL syntax, gets a warning
 * that says so, with or without a fallback, in the cases that `warnOfOtherReadings` names: the navigation ends as it
 * does for any path
 * that names no route, and only the warning tells what the path is. A URL that has a character of the legacy URL
 * syntax gets no such warning where no fallback answers for it: the error says of it what there is to say.
 *
 * Without a fallback that is the error of the unknown route, which is thrown here with a hint
 * (`describeUnknownRoute`). With a fallback nothing fails, and a warning names the route of an ancestor that the
 * path matches (`findRouteOfAncestor`).
 *
 * @internal
 */
export function explainUnknownRoute(
  log: ILogger,
  node: RouteNode,
  authoredVi: ViewportInstruction,
  path: string,
  viewport: string,
  hasFallback: boolean,
): void {
  const ctx = node.context;
  const name = authoredVi.component.value;
  const at = ctx.routeConfigContext._friendlyPath;
  const component = ctx.routeConfigContext.component.name;
  const instructions = ctx.container.get(IRouter).currentTr.instructions;
  const isUrl = instructions._isAddress === true;
  const isLegacyUrl = mayBeLegacyUrl(authoredVi, node, path);
  const written = findWrittenPath(node, authoredVi);
  // Said first: where one applies, it is mostly all that is wrong with the path. Not for a URL that has a character
  // of the legacy URL syntax and fails: the error says of such a URL what there is to say.
  const said = isLegacyUrl && !hasFallback ? [] : warnOfOtherReadings(log, node, authoredVi, written, path, isUrl, hasFallback);
  const found = findRouteOfAncestor(ctx, path, authoredVi);
  // A prefix at the start of one instruction selects the routing context for every instruction of its call. So
  // where the call has several, a path with a prefix is no answer inside that call.
  const inACallOfItsOwn = (spelled: string): string => instructions.children.length > 1
    ? ` In a call with several instructions, a '../' or '/' at the start of one of them sets the routing context for all of them, so navigate to '${spelled}' in a call of its own.`
    : '';
  if (!hasFallback) {
    const hint = describeUnknownRoute(node, authoredVi, path, found, said, inACallOfItsOwn)
      // The question of the routes list is all that there is to say. A URL that the legacy URL syntax reads as
      // starting with a route gets one more sentence, which names what reads that syntax.
      ?? `did you forget to add '${name}' to the routes list of the route decorator of '${component}'?${isLegacyUrl && startsWithRoute(written.passed, path) ? ` ${legacyUrlAdvice}` : ''}`;
    throw new UnknownRouteError(getMessage(Events.instrNoFallback, name, at, viewport, hint));
  }
  // The fallback answers, so nothing fails, and a link to a page of the parent shows the not-found page instead
  // of an error. Say so before the fallback takes over.
  // Not in a page without child routes: it has no viewport to show a fallback in, so the fallback that its route
  // configuration has, mostly inherited from the root, fails there on the missing viewport (AUR3174) or as an
  // unknown element (AUR3552), and "the fallback is shown" would be untrue.
  if (found !== null && !ctx._isLeaf) {
    // After an instruction that names a route or a component, the path with '../' needs a call of its own for
    // another reason than in a call of paths: a path takes no prefix there at all (AUR3408).
    const ownCall = isBehindOrBelowRoute(authoredVi, node)
      ? ` After a route or a component in the same call, a path cannot start with '/' or '../', so navigate to '${found[2]}' in a call of its own.`
      : inACallOfItsOwn(found[2]);
    log.warn(getMessage(Events.instrFallbackForRouteOfAncestor, name, at, found[0], found[3], found[2], ownCall));
  }
}

/**
 * Development only (AUR3401): the hint of the error for `path`, which names no route in the context of `node`, or
 * `null` where nothing is known about the path. It is the first of these that applies:
 *
 * - The usual mistake is a path that names a route of an ancestor, so the hint says how that route is reached: by
 * a path that starts with '../', and from which component that path is counted (`found`, from
 * `findRouteOfAncestor`), or else by its absolute path (`findAbsolutePathOfRoute`). After or below a route of the
 * same call a path takes no prefix, neither '../' nor '/' (AUR3408): the spelling with '../' is no answer there,
 * and the absolute path only in a call of its own. `inACallOfItsOwn` adds the same for a call with several
 * instructions.
 * - Where a warning has said what the path is (`said`), the hint has what each warning gave to say here, and names
 * the warnings: an error is read in places that a warning does not reach.
 */
function describeUnknownRoute(
  node: RouteNode,
  authoredVi: ViewportInstruction,
  path: string,
  found: ReturnType<typeof findRouteOfAncestor>,
  said: readonly SaidOfPath[],
  inACallOfItsOwn: (spelled: string) => string,
): string | null {
  const ctx = node.context;
  // The absolute path is for what is read as a path. The `default` of a viewport is not: a '/' in front of it
  // selects nothing.
  const isPath = authoredVi._kind === InstructionKind.path;
  const takesNoPrefix = isPath && isBehindOrBelowRoute(authoredVi, node);
  const relative = takesNoPrefix ? null : found;
  if (relative !== null) {
    return `'${relative[1]}' matches a route in the routes list of '${relative[0]}'; from '${relative[3]}' that route is '${relative[2]}'.${inACallOfItsOwn(relative[2])}`;
  }
  const absolute = isPath ? findAbsolutePathOfRoute(ctx, path) : null;
  if (absolute !== null) {
    return `'${absolute[1]}' matches a route in the routes list of '${absolute[0]}'; its absolute path is '${absolute[2]}'.${takesNoPrefix
      ? ` After a route or a component in the same call, or below one, a path cannot start with '/'. Navigate to that path in a call of its own.`
      : inACallOfItsOwn(absolute[2])}`;
  }
  if (said.length === 0) return null;

  const codes = said.map(x => x.code);
  return `${said.map(x => x.gist).join(' ')} ${codes.length > 1 ? `The warnings ${codes.join(' and ')}, logged before this error, have` : `The warning ${codes[0]}, logged before this error, has`} the details.`;
}

/** Development only: a warning that was written about a path, by its code, with what the error says of it. */
type SaidOfPath = { readonly code: string; readonly gist: string };

/**
 * Development only: where a path that names no route was written.
 *
 * A path gets to the routing context in which it names no route in one of two ways. It is an instruction there: an
 * instruction of the call, or one below a route of the call. Or it is what the routes above left of a longer path.
 * A message that says what to write has to say it for the whole path, from where its author wrote it.
 */
type WrittenPath = {
  /** The instruction that has the whole path: an instruction of the call, or one below a route of the call. */
  readonly vi: ViewportInstruction;
  /** The route node of the routing context that this instruction starts at, after the prefix of its path. */
  readonly start: RouteNode;
  /** What the routes took of the path before the rest of it named no route, outermost first. */
  readonly taken: readonly string[];
  /** Whether no route took any text: the path that names no route is the whole path. */
  readonly isUnread: boolean;
  /**
   * The routing contexts that had the path unread, nearest first: the one in which it names no route, and each
   * context above it that handed the path on through a route with the empty route path. Where the path is unread
   * as a whole, the last of them is the context of `start`.
   */
  readonly passed: readonly IRouteContext[];
  /** Whether that instruction is one of the call. */
  readonly isOfCall: boolean;
  /** Whether it is the first instruction of the call. */
  readonly isFirst: boolean;
  /** What the author of the path wrote before it: `/`, a run of `../`, or nothing. */
  readonly prefix: string;
  /**
   * The routing context in which the lookup of a route id in the place of this instruction starts: for the first
   * instruction of the call, the one that the call was given for, and else the routing context of `start`.
   */
  readonly given: IRouteContext;
};

/**
 * Development only: where the path that `authoredVi` has in the context of `node` was written (`WrittenPath`).
 *
 * While the instruction is none of the call, and the node above has a path, it is what the route of that node left
 * of a path, and the search goes on with that route, one level up. It ends at the routing context that the path was
 * written for.
 */
function findWrittenPath(node: RouteNode, authoredVi: ViewportInstruction): WrittenPath {
  const instructions = node.context.container.get(IRouter).currentTr.instructions;
  const targets = instructions.children;
  const passed = [node.context];
  const taken: string[] = [];
  let isUnread = true;
  let vi = authoredVi;
  let start = node;
  while (!targets.includes(vi) && start.instruction?._kind === InstructionKind.path) {
    const text = start.instruction.toUrlComponent(false);
    vi = start._originalInstruction!;
    start = start.context.parent!.node;
    if (text.length > 0) {
      isUnread = false;
      taken.unshift(text);
    } else if (isUnread) {
      passed.push(start.context);
    }
  }
  const index = targets.indexOf(vi);
  const written = instructions._prefixes;
  return {
    vi,
    start,
    taken,
    isUnread,
    passed,
    isOfCall: index >= 0,
    isFirst: index === 0,
    prefix: index < 0 ? '' : written?.prefixes[index] ?? '',
    given: index === 0 ? written?.context ?? start.context : start.context,
  };
}

/**
 * Whether `ctx` has a route that a lookup by the route id `id` finds: by its route id, or by the one that it had
 * before its component was loaded.
 */
function hasRouteWithId(ctx: IRouteContext, id: string): boolean {
  return ctx.routeConfigContext.childRoutes.some(x => !isPromise(x) && (x.id === id || x instanceof RouteConfig && x._idBeforeLoad === id));
}

/**
 * Whether `path` names no route among the routes of `ctx`, as a navigation tells it
 * (`createNodeFromStringInstruction`): the routes have nothing for the path, or only the route with the empty route path,
 * which takes nothing of it and has no routes that could. A path that a route takes names that route, also where it
 * is a parameter route.
 *
 * This is a question, so the recognizer is asked in the way that leaves nothing behind in it (`recognizeIn`).
 */
function namesNoRoute(ctx: IRouteContext, path: string): boolean {
  try {
    const [answer] = recognizeIn(ctx.node, path) ?? [];
    return answer === void 0 || answer.residue === path && hasNoRoutes(answer);
  } catch {
    // A parameter route decodes what it matches, and throws for a path that does not decode. Nothing is known
    // about such a path, and the question must not fail whoever asked it.
    return false;
  }
}

/**
 * Development only (AUR3401, AUR3413, AUR3414): what a URL of the browser is told in the place of what to write.
 * Nobody wrote such a URL, and `LegacyUrlSyntax` reads it where an earlier version of the router wrote it. That is
 * said as a condition: the same text can be a URL of the application as it is now, with a mistake in it. And it is
 * said only where registering can open the URL (`startsWithRoute`).
 */
const legacyUrlAdvice = 'If an earlier version of the router wrote this URL, register LegacyUrlSyntax (an export of \'@aurelia/router\') along with RouterConfiguration to have URLs read in the legacy URL syntax.';

/**
 * Development only (AUR3401, AUR3414): whether `path`, which names no route, starts with a route as the legacy URL
 * syntax reads it. `contexts` are the routing contexts that had the path unread (`WrittenPath.passed`).
 *
 * That is told without the grammar of the syntax, which only `LegacyUrlSyntax` brings into an application. The
 * syntax reads the first segment of the path as its first route, up to a `+`, and without the name of a viewport
 * and a list of values at its end. So the URL starts with a route where that text is a route id in one of the
 * contexts, or matches a route path in the first of them: the others have handed the path on, and matched nothing.
 * Where it does not, registering `LegacyUrlSyntax` would not open the URL.
 */
function startsWithRoute(contexts: readonly IRouteContext[], path: string): boolean {
  const [first] = splitLegacySiblings(path.split(/[?#]/, 1)[0]);
  const name = first.split('/', 1)[0].replace(/@[a-z\d-]+$/i, '').replace(/\([^()]*\)$/, '');
  return name.length > 0 && contexts.some((ctx, i) => hasRouteWithId(ctx, name) || i === 0 && !namesNoRoute(ctx, name));
}

/**
 * Whether `vi`, an instruction for a child of `node`, stands behind or below a route in the call of the navigation
 * that is running: it belongs to a target behind the first one, where the first names a route by its route id or by its
 * component, or to what stands below a target that names a route.
 */
function isBehindOrBelowRoute(vi: ViewportInstruction, node: RouteNode): boolean {
  const targets = node.context.container.get(IRouter).currentTr.instructions.children;
  // The place, among the targets of the call, of the target that `vi` belongs to. Where `vi` is no target itself,
  // the nodes from `node` upward are those that the navigation has created for that target so far.
  let index = targets.indexOf(vi);
  let isBelow = false;
  for (let above = node; index < 0 && above.instruction !== null; above = above.context.parent!.node) {
    isBelow ||= above.instruction._kind === InstructionKind.route;
    index = targets.indexOf(above._originalInstruction!);
  }
  return isBelow || (index > 0 && targets[0]._kind === InstructionKind.route);
}

/**
 * For the hint of AUR3401 in a development build: the nearest ancestor of `ctx` in which `path` names a route, as
 * [name of the component of that ancestor, the path that its route matched, the absolute path of that route].
 *
 * `findRouteOfAncestor` answers with a path that starts with '../', which is a spelling only for an instruction of
 * the navigation itself, and it does not answer with `useEagerLoading`. This search answers where that one has
 * nothing to give: for what a route leaves of a longer path, for a path behind or below a route of the same call,
 * and with `useEagerLoading`.
 */
function findAbsolutePathOfRoute(ctx: IRouteContext, path: string): [ancestor: string, path: string, absolutePath: string] | null {
  // The search must not replace what it explains: an exception gives no answer, as in `findRouteOfAncestor`.
  try {
    for (let ancestor = ctx.parent; ancestor !== null; ancestor = ancestor.parent) {
      // Asked as `isShown` asks, which leaves nothing behind in a recognizer, also not in the one that all contexts
      // share with `useEagerLoading`.
      const route = recognizeIn(ancestor.node, path)?.[0].route;
      if (route === void 0) continue;
      // Only a route that begins with a fixed segment is a route that the path names (`findRouteOfAncestor`), and
      // only a route of this ancestor is an answer. The shared recognizer can give another one: the routes of a
      // component that has the empty path alone stand in it without a path in front of them, like the routes of the
      // level above.
      const routePath = route.endpoint.route.path.replace(`/*${RESIDUE}`, '');
      if (/^[^:*/]/.test(routePath) && ancestor.routeConfigContext.childRoutes.some(x => !isPromise(x) && x.path.includes(routePath))) {
        // The absolute path has the path of each route from the root down to the ancestor, with the values that
        // its parameters have now, and behind them the path that the route matched. It is written as a string has
        // it and as an href is written (`ViewportInstructionTree._toPath`): the legacy URL syntax takes no part in
        // it, and a route that is shown by its empty path has no segment in it.
        // Such a path names no viewport. So it leads to the route only where each route on the way is in the
        // viewport that its path leads to. Otherwise it would open the route in another place, and there is no
        // answer.
        const parts = [route.path];
        for (let above = ancestor; !above.isRoot; above = above.parent!) {
          if (!pathLeadsBackTo(above.node)) return null;
          parts.unshift(above.node.instruction!.toUrlComponent(false));
        }
        return [ancestor.routeConfigContext.component.name, route.path, `/${parts.filter(part => part.length > 0).join('/')}`];
      }
    }
  } catch { /* no answer */ }
  return null;
}

/**
 * Whether the path of the route of `node`, which names no viewport, leads back to `node`: whether opening a URL
 * that has that path shows the route in the viewport that it is in. `node` is a node of the route tree that a
 * navigation is building.
 *
 * This is what `finalizeChildren` asks of a child when a navigation has ended. A URL is opened with all viewports
 * free, so the route goes to the first viewport, in the order in which they registered, that takes the viewport of
 * its route configuration and its component. A navigation that is under way has filled some of the viewports, so
 * each is asked whether the request is one for it (`ViewportAgent._accepts`), and not whether it is free for it now.
 *
 * `finalizeChildren` goes on to decide which of the children of one node the URL has, and that is not known for a
 * tree that is being built. It is known for the page that is shown. Where the viewport shows a route of the routing
 * context of `node` already, and the URL of that page does not bring the route back (`Written.lost`), a path to the
 * route does not lead to the page as it is.
 *
 * A node that a fallback fills has the path that named no route, and none that leads back to it.
 */
function pathLeadsBackTo(node: RouteNode): boolean {
  const ctx = node.context;
  const agent = ctx.vpa;
  // A viewport that shows nothing keeps the node that it showed last.
  const shown = agent._currState === State.currIsEmpty ? null : agent._currNode;
  if (node.instruction!.recognizedRoute === null || (shown?.context === ctx && shown._written === Written.lost)) return false;

  const req = new ViewportRequest(configOf(node).viewport, node.component.name);
  return ctx.parent!._childViewportAgents.find(x => x._accepts(req)) === agent;
}

// AUR3405: a route id or a component that no route has

/** The routes of a routing context that are known, loaded or not: all but those whose module is still on its way. */
function knownRoutesOf(context: IRouteConfigContext): (RouteConfig | LazyRoute)[] {
  return context.childRoutes.filter((x): x is RouteConfig | LazyRoute => !(x instanceof Promise));
}

/**
 * Development only (AUR3405): the routes that were searched for a route id or a component, what the text of a route
 * id is where those routes show it, and what to write in its place (`describeMistakenRouteId`).
 *
 * A call that names no routing context starts its lookup at the application root, and its author mostly meant a
 * route next to a component. So the last sentence names a routing context of the page that is shown which has such
 * a route, where there is one, and says how a lookup starts at a component.
 *
 * Where none of this has anything to say about the first instruction of a call, the last sentence says how a route
 * is reached that the lookup does not get to: by a path, or through the route above it.
 *
 * @internal
 */
export function describeUnknownTarget(instruction: ViewportInstruction, target: string | CustomElementDefinition, searched: readonly IRouteConfigContext[], role: TargetRole, router: IRouter | null): string {
  const isId = typeof target === 'string';
  const sentences = [`Searched${searched.length > 1 ? ', nearest first' : ''}: ${searched.map(context => {
    // Each route id once: several routes can have one, as the routes of one component that declares its route id do.
    const ids = [...new Set(knownRoutesOf(context).flatMap(x => x instanceof RouteConfig && x._idBeforeLoad !== null ? [x.id, x._idBeforeLoad] : [x.id]))];
    const lazies = context.childRoutes.filter(x => x instanceof LazyRoute).length;
    return `'${context._friendlyPath}' (${ids.length === 0 ? 'no routes' : `route ids: ${ids.map(x => `'${x}'`).join(', ')}`}${lazies === 0 ? '' : `; ${lazies} route${lazies === 1 ? '' : 's'} not loaded yet`})`;
  }).join(', ')}.`];
  if (role === TargetRole.later) sentences.push('The instructions of one call share one routing context, the one in which the first of them is found.');
  if (role === TargetRole.child) sentences.push('A child is looked up only among the routes of its parent route.');
  if (isId) sentences.push(...describeMistakenRouteId(target, instruction, searched, role));

  if (role === TargetRole.first && router !== null && searched[0].isRoot) {
    const shown = findShownContextWith(target, searched, router);
    if (shown !== null) {
      sentences.push(`'${shown._friendlyPath}', which is shown now, has a route ${isId ? `with the route id '${target}'` : `for the component '${target.name}'`}, but the lookup started at the application root. To start it at a component, use resolve(IContextRouter) in that component, or pass the component as the 'context' option.`);
    }
  }

  // The error has nothing to say of the first instruction of a call but which routes were searched. Its route can
  // still be there, in a part of the application that the lookup does not reach: the lookup goes from the routing
  // context of the call up to the root, and never down into another route. So the last sentence says how such a
  // route is reached. The route above it is for the developer to fill in. So is a component, which has no text to
  // print, and which a template cannot name.
  if (role === TargetRole.first && sentences.length === 1) {
    const through = `{ route: ..., children: [{ route: ${isId ? asSource(target) : '...'} }] }`;
    sentences.push(`A route elsewhere in the application is reached by a path, or through the route above it (${isId ? objectSpellings(through) : `${through} in code`}).`);
  }
  return sentences.join(' ');
}

/**
 * Development only (AUR3405): what `id` is, where the routes that were searched show it, and what to write in its
 * place. These are the sentences of the first case that applies, and none where no case does:
 *
 * - a route path of a route, where the route id of that route is another text;
 * - the start of the first route path of a route that has no route id of its own, so that its route id is that
 * whole route path, parameters included;
 * - a text that looks like a path: it has a prefix that selects a routing context, or several segments. One name
 * after such a prefix can be the route id of a route, where the prefix leads or in a routing context that the
 * prefix leads above, or the start of a route path as in the case before this one;
 * - none of these, while a route that was searched is not loaded yet: its component can declare the route id.
 *
 * A spelling is one that works where the instruction is. The first instruction of a call can be a path with a
 * prefix, and its spellings are given for a template and for code. A later instruction and a child are looked up in
 * one routing context: a path in their place takes no prefix there, and is written for code alone.
 *
 * A spelling takes the place of the instruction, so it keeps what the instruction has next to its text. That is
 * the viewport that the instruction names: written without it, a spelling would open its route in the first
 * viewport that is free. And it is the 'params' of the instruction, also where no parameter of the route path
 * takes them: they go into the query then, as they do for an instruction that names the route.
 */
function describeMistakenRouteId(id: string, instruction: ViewportInstruction, searched: readonly IRouteConfigContext[], role: TargetRole): string[] {
  const start = searched[0];
  const isFirst = role === TargetRole.first;
  // The nearest route for which `test` holds, and how many routing contexts above the start of the search it is.
  // With `from`, the routing contexts below that level are left out.
  const find = (test: (route: RouteConfig | LazyRoute) => boolean, from: number = 0): [route: RouteConfig | LazyRoute, level: number] | null => {
    for (let level = from; level < searched.length; ++level) {
      const route = knownRoutesOf(searched[level]).find(test);
      if (route !== void 0) return [route, level];
    }
    return null;
  };

  // The 'params' of the instruction as a message writes them, where it has any.
  const own = Object.keys(instruction.params ?? emptyObject).length > 0 ? describeValue(instruction.params) : null;
  // The values that a spelling has for the parameters of a route path: those of the instruction where it has any,
  // and else a place for each value that the route path needs.
  const valuesFor = (routePath: string): string => own ?? placeholderValues(requiredParameters(routePath));
  // What a spelling for a route with `routePath` has in 'params', and `null` where it has none: the instruction has
  // no 'params', and the route path needs no value. So the 'params' of the instruction are in every spelling,
  // whether or not a parameter of the route path takes them. And for an instruction without 'params', a spelling
  // has a place for each value that its route cannot be opened without.
  const paramsFor = (routePath: string): string | null =>
    own === null && requiredParameters(routePath).length === 0 ? null : valuesFor(routePath);
  // Whether the 'params' of the instruction have a value for an optional parameter of `routePath`. A value is what
  // a path takes for one from its 'params' (`fillPath`): an empty string is none.
  const hasValueForOptional = (routePath: string): boolean =>
    optionalParameterNames(routePath).some(name => String(instruction.params?.[name] ?? '').length > 0);
  const viewport = typeof instruction.viewport === 'string' && instruction.viewport.length > 0 ? instruction.viewport : null;
  /**
   * The forms of one spelling: `text` as a path, or as a route id in 'route', with `values` in 'params' where it
   * has any. The first instruction of a call gets the forms for a template and for code, and any other instruction
   * the one for code alone.
   *
   * An instruction that names a viewport is spelled as an object with the viewport as its last key, which a
   * template binds to the attribute itself. Without a viewport, a plain path in code is a string, except below a
   * route: a string is a route id there, so a path is an object. What is written for code has a path, or a route
   * id, as source writes it: typed as it is printed, the string is that text again.
   */
  const spell = (key: 'path' | 'route', text: string, values: string | null): string => {
    const object = `{ ${key}: ${asSource(text)}${values === null ? '' : `, params: ${values}`}${viewport === null ? '' : `, viewport: ${asSource(viewport)}`} }`;
    if (!isFirst) return `${key === 'path' && values === null && viewport === null && role !== TargetRole.child ? asSource(text) : object} in code`;
    if (viewport !== null) return objectSpellings(object);
    return key === 'route' ? routeSpellings(text, values) : values === null ? pathSpellings(text) : pathWithParamsSpellings(text, values);
  };
  /**
   * The sentence for a path that takes the place of the route id. The path is written from `routePath`, with what
   * `prefixed` puts before it for the first instruction of a call.
   *
   * A route path that takes values is written as it is, with the values in 'params'. Any other one is written
   * without its optional parameters, and with the 'params' of the instruction where it has any: no parameter takes
   * them, so they go into the query.
   *
   * One case is written otherwise: the 'params' of the instruction have a value for an optional parameter of the
   * route path. There the route path is written as it is, so that the parameter takes that value, as it does where
   * the route is named by its route id. Without the parameter in the path, the value would go into the query, and
   * the two spellings of one message would open two URLs.
   */
  const usePath = (use: string, routePath: string, prefixed: (path: string) => string): string => {
    const takesValues = requiredParameters(routePath).length > 0;
    const path = takesValues || hasValueForOptional(routePath) ? routePath : withoutOptionalParameters(routePath);
    const forms = spell('path', isFirst ? prefixed(path) : path, paramsFor(routePath));
    const withWhat = takesValues ? ' with the values in \'params\'' : own !== null && isFirst ? ' with its \'params\'' : '';
    return `${use} a path${withWhat}${isFirst ? '' : ' in place of this instruction'} (${forms}).`;
  };
  // How a path leads from the start of the search to a route of that level.
  const fromStart = (level: number) => (path: string): string => start.isRoot ? `/${path}` : `${'../'.repeat(level)}${path}`;

  const byPath = find(x => x.path.includes(id));
  if (byPath !== null) {
    const [route, level] = byPath;
    // A route id that nobody wrote is the first route path of its route, which is another one than this text.
    const isWritten = route._idSource !== RouteIdSource.path;
    const sentences = [
      `'${id}' is a route path of ${isWritten ? `the route with the route id '${route.id}'` : 'a route'} in '${searched[level]._friendlyPath}', not a route id.`,
      usePath('Use', id, fromStart(level)),
    ];
    // The route id is a spelling for that route only where the lookup finds no other route by it first: a nearer
    // routing context can have a route with the same route id.
    const nearest = find(x => x.id === route.id || x instanceof RouteConfig && x._idBeforeLoad === route.id);
    if (isWritten && nearest?.[1] === level) {
      const forms = spell('route', route.id, paramsFor(id));
      sentences.push(isFirst ? `Or use the route id of that route in 'route' (${forms}).` : `Or use the route id of that route (${forms}).`);
    }
    return sentences;
  }

  const byStart = find(x => x._idSource === RouteIdSource.path && staticStartOf(x.path[0]) === id);
  if (byStart !== null) {
    const [{ path: [routePath] }, level] = byStart;
    // The route id is given to the route in its configuration, which names no viewport. The path is a spelling
    // for the instruction, like any other.
    const forms = spell('path', isFirst ? fromStart(level)(routePath) : routePath, valuesFor(routePath));
    return [
      `'${id}' is the start of the route path '${routePath}' of a route in '${searched[level]._friendlyPath}', and that route has no route id of its own. Give it one (id: ${asSource(id)}).`,
      `Or use a path with the values in 'params'${isFirst ? '' : ' in place of this instruction'} (${forms}).`,
    ];
  }

  if (id.includes('/') || id.startsWith('.')) {
    const sentences = [`'${id}' looks like a path, and 'route' takes a route id or a component.`];
    // A run of `./` and `../` before one name selects a routing context for that name. Without the run, the
    // name is looked up as a route id from where the search started. That leads to the same route only when the
    // nearest routing context that has the route id is the one that the run selects: a nearer one would answer in
    // its place.
    const [, prefix, name] = /^((?:\.{1,2}\/)+)([^/]+)$/.exec(id) ?? ['', '', null];
    const up = prefix.split('../').length - 1;
    const hasName = (x: RouteConfig | LazyRoute): boolean => x.id === name || x instanceof RouteConfig && x._idBeforeLoad === name;
    const byId = name === null ? null : find(hasName);
    // The routing context that the run selects, as its level among those that were searched: one level up for each
    // `../`, and the root where the run leads above it. A later instruction and a child are looked up in one
    // routing context, whatever the run. It is -1 where the run leads above the routing contexts that were
    // searched and the last of them is not the root, as for a first instruction that is looked up in one routing
    // context while the navigation runs: the routes up there are not at hand.
    const top = searched.length - 1;
    const selected = !isFirst ? 0 : up <= top ? up : searched[top].isRoot ? top : -1;
    // Whether a lookup of the name that starts there, as the run asks, finds no route with it as its route id.
    const isNoRouteIdThere = name !== null && selected >= 0 && find(hasName, selected) === null;
    const byStart = isNoRouteIdThere ? find(x => x._idSource === RouteIdSource.path && staticStartOf(x.path[0]) === name, selected) : null;
    if (name !== null && byId !== null && (byId[1] === up || byId[1] < up && searched[byId[1]].isRoot)) {
      const [route, level] = byId;
      // The path to that route is the run as it was written, and the first route path of the route. From the
      // root, every prefix that selects a routing context leads to the root.
      const thePath = (use: string): string => usePath(use, route.path[0], path => start.isRoot ? `/${path}` : `${prefix}${path}`);
      const theRouteId = (use: string): string =>
        `${use} the route id alone (${spell('route', name, paramsFor(route.path[0]))})${isFirst ? `; the lookup continues to the routes of the parents on its own, and finds '${name}' in '${searched[level]._friendlyPath}'` : ''}.`;
      // With values the route id comes first: it takes them as they are.
      sentences.push(...(own !== null ? [theRouteId('Use'), thePath('Or use')] : [thePath('Use'), theRouteId('Or use')]));
    } else if (name !== null && byId !== null && isNoRouteIdThere) {
      // The name is the route id of a route in a routing context that the run leads above: `../mine` in the
      // component whose own route has the route id `mine`. As a path, the text would read the name as a route path
      // up there. Without the run, the lookup starts where the call is made, and finds the route.
      const [route, level] = byId;
      sentences.push(`The route with the route id '${name}' is in '${searched[level]._friendlyPath}', and the prefix leads above it. Use the route id alone (${spell('route', name, paramsFor(route.path[0]))}).`);
    } else if (name !== null && byStart !== null) {
      // The name is the start of the route path of a route that has no route id of its own, as in the case before
      // this one for a text without a run: `../bar` for the route path `bar/:id`. No route id is proposed for the
      // route here: with one, the text would be a route id with a prefix before it, which is not how a route id
      // is written.
      const [{ path: [routePath] }, level] = byStart;
      // The path to that route is the run as it was written, one more `../` for each level from the routing
      // context that the run selects up to the route, and the route path. A path follows `../` only in one run at
      // its start, after at most one `./`. Where that text would have a `../` after another `./`, as `././../`
      // has, the run is written as that many `../` alone.
      const levels = level - selected;
      const written = `${prefix}${'../'.repeat(levels)}`;
      const run = /^(?:\.\/)?(?:\.\.\/)*(?:\.\/)*$/.test(written) ? written : '../'.repeat(up + levels);
      sentences.push(
        `'${name}' is the start of the route path '${routePath}' of a route in '${searched[level]._friendlyPath}'.`,
        usePath('Use', routePath, path => start.isRoot ? `/${path}` : `${run}${path}`),
      );
    } else {
      // The text is the path. A later instruction and a child take it without its prefix, and so does the root,
      // where every such prefix leads to the root.
      const text = id.replace(/^(?:\.{0,2}\/)*(?:\.{1,2}$)?/, '');
      const path = !isFirst ? text : start.isRoot ? `/${text}` : id;
      const forms = spell('path', path, own);
      sentences.push(isFirst ? `Use a path${own !== null ? ' with its \'params\'' : ''} (${forms}).` : `Use a path in place of this instruction (${forms}).`);
    }
    return sentences;
  }

  return searched.some(context => context.childRoutes.some(x => x instanceof LazyRoute))
    ? [`A route id that the component of a route declares is known only once that component is loaded. If '${id}' is one, write it on the route as well, next to its route path (id: ${asSource(id)}).`]
    : [];
}

/**
 * Development only (AUR3405): the first routing context of the page that is shown which has a route with the route
 * id `target`, or for the component `target`, and is none of those that were `searched`. `null` where there is none.
 *
 * The page that is shown is the route tree of the router. While a navigation runs, that is the tree which the
 * navigation is building, and the page is the tree before it. The routes are looked at as they are: nothing is
 * loaded for this, and a route id is compared without the lookup that fails for a route id of two routes.
 */
function findShownContextWith(target: string | CustomElementDefinition, searched: readonly IRouteConfigContext[], router: IRouter): IRouteConfigContext | null {
  const hasRoute = (route: RouteTableEntry): boolean => typeof target === 'string'
    ? !(route instanceof Promise) && (route.id === target || route instanceof RouteConfig && route._idBeforeLoad === target)
    : route instanceof RouteConfig && !route._isNavigationStrategy && route.component === target.Type;
  const findIn = (node: RouteNode): IRouteConfigContext | null => {
    const routes = node.context.routeConfigContext;
    if (!searched.includes(routes) && routes.childRoutes.some(hasRoute)) return routes;
    for (const child of node.children) {
      const found = findIn(child);
      if (found !== null) return found;
    }
    return null;
  };
  return findIn((router.isNavigating ? router.currentTr.previousRouteTree : router.routeTree).root);
}

/** The part of a route path before its first parameter, or `null` for a route path that has none or starts with one. */
function staticStartOf(path: string): string | null {
  const end = path.search(/\/[:*]/);
  return end > 0 ? path.slice(0, end) : null;
}

// AUR3407: a URL that does not carry everything that is on screen

/**
 * Development only (AUR3407): warns where the URL that the navigation `tr` wrote does not carry everything that is
 * on screen, with a line for each viewport whose component is gone when the URL is opened again
 * (`describeUnwrittenViewports`). That is easy to overlook while the application runs.
 *
 * The warning is written once for a set of lines, for as long as the router lives. The lines are what it is
 * remembered by, and not its whole text, which has the URL: a side panel that stays open while the application
 * navigates is reported once, and again when it shows another component.
 *
 * @internal
 */
export function warnOfUnwrittenViewports(router: Router, tr: Transition): void {
  const lines = describeUnwrittenViewports(tr.routeTree.root);
  if (lines.length === 0) return;

  const said = router._said ??= new Set();
  if (said.has(lines)) return;
  said.add(lines);

  // The URL as the router writes it, without the deployment base. In hash mode that starts with '/#/'. Otherwise
  // it has no '/' at its start, which the URL of a page has.
  const url = tr.finalInstructions.toUrl(true, router.options._urlParser, true);
  router._logger.warn(getMessage(Events.instrViewportsNotInAddress, router.options.useUrlFragmentHash ? url : `/${url}`, lines));
}

/**
 * Development only (AUR3407): a line for each viewport below `node` whose component the URL does not carry, with
 * what would keep that component (`describeRemedy`). What such a component shows in viewports of its own gets no
 * line: it is gone with the component, and nothing that could be said about those viewports alone would keep it.
 *
 * @internal
 */
export function describeUnwrittenViewports(node: RouteNode): string {
  const ctx = node.context;
  const children = node.children;
  // A plain path has room for one route of this context. While it carries none that needs the URL, a route gets in
  // by configuring its viewport, provided that the name is enough to find the viewport again. The first line that
  // says so takes the room.
  const room = { isFree: !children.some(x => x._written === Written.yes && !isRecreated(x, false)) };
  let lines = '';
  for (const agent of ctx.getAvailableViewportAgents()) {
    const child = children.find(x => x.context.vpa === agent);
    if (child === void 0 || child._written !== Written.lost) continue;

    lines += `\n- viewport '${agent.viewport.name}' of '${ctx.routeConfigContext._friendlyPath}', showing '${child.component.name}': ${describeRemedy(node, child, room)}`;
  }
  for (const child of children) {
    if (child._written !== Written.lost) lines += describeUnwrittenViewports(child);
  }
  return lines;
}

/**
 * Development only (AUR3407): what would keep the component of `child` in the URL. `child` is a child of `node`
 * that the URL does not carry (`Written.lost`), and `room` says whether a plain path still has room for a route of
 * `node`.
 *
 * A route without text comes first. No configuration of a viewport gives text to such a route, and the legacy URL
 * syntax writes it through what is below it, and would need text of the route itself to name its viewport. So the
 * route needs a route path that has text. That has to be its first one: a route that is named by its route id or by
 * its component is written with its first route path. Where the route was navigated to by a path, that path has to
 * match the new route path as well.
 *
 * With text, the route can still be one that the URL has no room for, or whose viewport the URL cannot name. So the
 * line goes on with what the viewport needs then, unless the URL has the route once it has text.
 */
function describeRemedy(node: RouteNode, child: RouteNode, room: { isFree: boolean }): string {
  const legacy = usesLegacySyntax(node);
  if (writeNode(child).length > 0 && (!legacy || hasOwnText(child))) return describeRemedyWithText(node, child, legacy, room);

  // The route path that was matched: the empty one, or one that has only parameters, which have no value here.
  const routePath = child.path.replace(`/*${RESIDUE}`, '');
  const how = child.instruction!._kind === InstructionKind.path ? ', and navigate to the route by a path that matches it' : '';
  const remedy = `${routePath.length === 0
    ? 'its route has the empty route path'
    : `its route path, '${routePath}', has no text while its parameters have no value`
  }, so no URL can name it, and opening the URL fills the viewport with the viewport's default instead. Give the route a route path that has text, as its first route path${how}.`;
  return isWrittenWithText(node, child, legacy) ? remedy : `${remedy} Once it has one: ${describeRemedyWithText(node, child, legacy, room)}`;
}

/**
 * Development only (AUR3407): what would keep the component of `child` in the URL where its route has text, or once
 * it has. `legacy` says whether the legacy URL syntax writes the children of `node` (`usesLegacySyntax`).
 *
 * - A plain path that still has room takes the route where the route configuration names the viewport, provided
 * that the name is enough to find the viewport again. That takes the room.
 * - Otherwise a plain path cannot carry the route, and `LegacyUrlSyntax` can.
 * - Where that syntax writes the URL, it has room for the route, and what is missing is a way to say where the
 * route goes: the viewport has the default name, which stands for any viewport, or an earlier viewport takes a
 * request for its name.
 * - Where the syntax is registered and the URL is a plain path all the same, a fallback answered somewhere in the
 * page, or this is below a route with the empty route path.
 */
function describeRemedyWithText(node: RouteNode, child: RouteNode, legacy: boolean, room: { isFree: boolean }): string {
  const agents = node.context.getAvailableViewportAgents();
  const agent = child.context.vpa;
  const name = agent.viewport.name;
  const component = child.component.name;
  const byName = new ViewportRequest(name, component);
  if (room.isFree && agents.find(x => x._handles(byName)) === agent) {
    room.isFree = false;
    return `configure the viewport on the route of that component (viewport: '${name}'). A path to that route then leads into this viewport, so the URL can carry the component.`;
  }
  if (syntaxOf(node) === null) {
    return 'a plain path cannot carry the component. Register LegacyUrlSyntax (an export of \'@aurelia/router\') along with RouterConfiguration to write the routes of sibling viewports into the URL.';
  }
  if (legacy) {
    // A viewport without a name has the default name as well, and nothing tells the two apart.
    if (name === defaultViewportName) return 'the URL cannot name this viewport, which has no name of its own. Give the viewport a name (<au-viewport name="...">).';

    const taken = writtenBefore(node, agent).filter(x => !configOf(x)._isLoadedOnDemand).map(x => x.context.vpa);
    const first = agents.find(x => !taken.includes(x) && x._handles(byName));
    return first !== void 0 && agents.indexOf(first) < agents.indexOf(agent)
      ? `the URL cannot name this viewport: an earlier viewport has the same name, '${name}'. Give the viewport a name of its own.`
      // The viewport itself does not take the component by its name alone, as where its `used-by` has changed.
      : `a URL that names this viewport does not lead '${component}' back into it.`;
  }
  const unknown = findFallback(node.root)?.instruction!.toUrlComponent(false);
  return unknown !== void 0
    ? `'${unknown}' matches no route path, so a fallback is shown for it. A URL with a part that no route path matches cannot carry the routes of sibling viewports, even with LegacyUrlSyntax. Add a route with the route path '${unknown}' to keep this viewport in the URL.`
    : 'it is below a route with the empty route path, where a URL has room for only one route, even with LegacyUrlSyntax. Give that route a route path that has text, as its first route path; the empty one can stay after it.';
}

/**
 * Development only (AUR3407): whether the URL would have the route of `child`, a child of `node` whose route has no
 * text, if that route had text. That is what `finalizeChildren` would decide for the child then, with everything
 * else as it is: a plain path has the first child that its path leads back to, and the legacy URL syntax has every
 * child that its place or the name of its viewport leads back to.
 */
function isWrittenWithText(node: RouteNode, child: RouteNode, legacy: boolean): boolean {
  const agents = node.context.getAvailableViewportAgents();
  const agent = child.context.vpa;
  const written = writtenBefore(node, agent);
  const leadsTo = (viewport: string, taken: readonly ViewportAgent[]): boolean =>
    agents.find(x => !taken.includes(x) && x._handles(new ViewportRequest(viewport, child.component.name))) === agent;
  if (!legacy) return written.length === 0 && leadsTo(configOf(child).viewport, emptyArray);

  const taken = written.filter(x => !configOf(x)._isLoadedOnDemand).map(x => x.context.vpa);
  const name = agent.viewport.name;
  return leadsTo(configOf(child).viewport, taken) || (name !== defaultViewportName && leadsTo(name, taken));
}

/**
 * Development only (AUR3407): the children of `node` in the viewports before `agent` that the URL has because they
 * need it. A child that the `default` of its viewport shows again does not count: the URL has it only where nothing
 * else needs the room (`finalizeChildren`).
 */
function writtenBefore(node: RouteNode, agent: ViewportAgent): RouteNode[] {
  const agents = node.context.getAvailableViewportAgents();
  return agents.slice(0, agents.indexOf(agent))
    .map(x => node.children.find(child => child.context.vpa === x))
    .filter((x): x is RouteNode => x !== void 0 && (x._written === Written.yes || x._written === Written.named) && !isRecreated(x, false));
}

// AUR3408: a path that cannot start where it is written

/**
 * Development only (AUR3408): what the message says after the path that cannot start where it is written: what is
 * wrong with its place, and what to do.
 *
 * Only the development arm of its caller calls this function, so a production bundle has none of its sentences.
 *
 * @internal
 */
export function describePathPlace(place: 'above-start' | 'after-route' | 'below-route', startsAt: string | null, isLater: boolean): string {
  switch (place) {
    case 'above-start':
      return `${startsAt === null ? '' : `, which starts at '${startsAt}',`} goes above its own start: inside a path, '..' only removes the segment before it. ${isLater
        ? 'Navigate to that path in a call of its own, where it can begin with \'../\' or \'/\'.'
        : 'To start at the parent route, begin the path with \'../\'; to start at the application root, begin it with \'/\'.'}`;
    case 'after-route':
      return ' comes after a route or a component in the same call, so it cannot start with \'/\' or \'../\': the instructions of one call share one routing context, the one in which the first of them is found. Navigate to that path in a call of its own.';
    case 'below-route':
      return ' is below a route or a component, where a path cannot start with \'/\' or go above its own start with \'..\': it starts at the routes of that route or component. Navigate to that path in a call of its own.';
  }
}

// AUR3409: a path that a parameter route takes and that matches a route of a parent as well

/**
 * Development only (AUR3409): warns where `route`, a route of the context of `node` that begins with a parameter,
 * takes a path that matches a route of a parent as well. `rr` is the match, and `originalVi` the instruction that
 * has the path, as it was passed in.
 *
 * A route that begins with a parameter matches every name, the name of a page of the parent included: a link to
 * that page, written without '../', then shows this route with the name as its parameter value, and nothing
 * fails. The same happens to the links of a page that gets its first child routes.
 *
 * That is about a path. An instruction that names this route by its route id or by its component has the value
 * where its author put it. And so has a path that came with `params`: its author wrote the parameter, and gave it
 * the value.
 *
 * The warning says how each of the two routes is opened. The route of the parent is the path with '../', counted
 * from the component that the call was given for (`findRouteOfAncestor`). It needs a call of its own where the call
 * has several instructions: a prefix moves all of them, and after an instruction that names a route or a component
 * a path takes no prefix at all. This route is kept by the path with its values in `params`, which also says that
 * this route is meant, so nothing is written for it.
 * No such path is given where it would not open what the path opened: a value with a slash is escaped where it is
 * written from `params`, and a rest of the path that went on below the route has no place in it. The warning is
 * written once for a text (`warnOnce`), so such a path can stay as it is.
 *
 * @internal
 */
export function warnOfParameterRouteTakingName(
  log: ILogger,
  node: RouteNode,
  rr: $RecognizedRoute,
  route: ConfigurableRoute<RouteTableEntry>,
  originalVi: ViewportInstruction | null,
): void {
  if (!/^[:*]/.test(route.path) || originalVi?._kind !== InstructionKind.path || typeof originalVi.component.value !== 'string' || originalVi._hasParams === true) return;

  const ctx = node.context;
  const path = originalVi.component.value;
  const found = findRouteOfAncestor(ctx, path, originalVi);
  if (found === null) return;

  const router = ctx.container.get(IRouter);
  const instructions = router.currentTr.instructions;
  const routePath = route.path.replace(`/*${RESIDUE}`, '');
  // What the route took: a value for each parameter that has one, and what it left of the path for the routes
  // below it.
  const { [RESIDUE]: rest = '', ...params } = rr.route.params;
  const values = Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== void 0));
  const valueOrValues = Object.keys(values).length > 1 ? 'values' : 'value';

  let howToOpen = '';
  if (instructions.children.length > 1) {
    // In a call of paths, a prefix moves every instruction. After an instruction that names a route or a component,
    // a path takes no prefix at all (AUR3408).
    howToOpen += ` To open that route instead, navigate to '${found[2]}' in a call of its own: ${isBehindOrBelowRoute(originalVi, node)
      ? 'after a route or a component in the same call, a path cannot start with \'/\' or \'../\'.'
      : 'in a call with several instructions, a \'../\' or \'/\' at the start of one of them sets the routing context for all of them.'}`;
  }
  if (rest.length === 0 && !Object.values(values).some(value => value.includes('/'))) {
    // The path with its values in `params` takes the place of the path, so it starts where that one did.
    const withValues = spellPath(`${instructions._prefixes?.prefixes[instructions.children.indexOf(originalVi)] ?? ''}${routePath}`, describeValue(values));
    howToOpen += ` To keep opening the route with the route path '${routePath}' without this warning, write the path with the ${valueOrValues} in 'params' (${withValues.both}).`;
  } else {
    howToOpen += ` To keep opening the route with the route path '${routePath}', leave the path as it is: this warning appears only once for each path.`;
  }
  warnOnce(router, log, getMessage(
    Events.instrParameterRouteTakesName,
    path,
    routePath,
    ctx.routeConfigContext._friendlyPath,
    `${valueOrValues} of its parameter${valueOrValues === 'values' ? 's' : ''}`,
    path,
    found[0],
    found[3],
    found[2],
    howToOpen,
  ));
}

// AUR3411: a path that leaves out a part of its instructions

/**
 * Development only (AUR3411): what the path that was written for these instructions leaves out of them, and what
 * to do about it, or `null` when it leaves out nothing. `legacy` says who wrote the path: `writeOne`, or the legacy
 * URL syntax, which writes every instruction. `path` is the whole path that was written.
 *
 * This is about instructions that someone asked a path for: a link for its href, an application for a generated
 * path. What the URL of a navigation leaves out is on screen, and the router reports that once for the
 * navigation (AUR3407).
 *
 * @internal
 */
export function describeUnwritten(instructions: readonly ViewportInstruction[], legacy: boolean, path: string): string | null {
  for (let i = 0, ii = instructions.length; i < ii; ++i) {
    const instruction = instructions[i];
    // Whoever wrote the path asked the instructions up to here for their text as well, so none of them throws.
    // That text has what is below an instruction too, so one without text has nothing below it to look at either.
    if (instruction.toUrlComponent().length === 0) continue;

    if (!legacy) {
      // An instruction without text, such as the route with the empty path, asks for nothing that a path could say.
      const others = instructions.slice(i + 1).map(nameOf).filter(name => name.length > 0);
      if (others.length > 0) {
        return `${andList(others)}: a path has room for one route at each level of nested viewports. A click on a link still loads every one of these routes; the href of that link, like a path from generatePath, opens only '${path}'. Register LegacyUrlSyntax (an export of '@aurelia/router') along with RouterConfiguration to write the routes of sibling viewports into the URL.`;
      }
    }
    // An instruction that was resolved to a route has its parameters in the path and in the query already. And the
    // legacy URL syntax writes the parameters back that it read itself (the `configuration` kind), as a parameter list.
    const hasValues = instruction.recognizedRoute === null && instruction.params !== null && !(legacy && instruction._kind === InstructionKind.configuration)
      && Object.keys(instruction.params).length > 0;
    if (hasValues) {
      // An instruction that names a route is looked up when it is created, and gets its route there, or is an error.
      // One that still has none could not be looked up then: the routes to look among come later, with a component
      // that is loaded on demand, that configures its routes in a hook, or that a navigation strategy picks. A path
      // generator loads what it needs for the lookup, so this is what a link is told for its href.
      const name = instruction.toUrlComponent(false);
      return `the values ${describeValue(instruction.params)} for '${name}': the routes among which '${name}' is looked up are not known when the href is written. A click on the link still navigates with the values; its href does not have them. To have them in the href, write a path with each value in place of its parameter.`;
    }
    const below = describeUnwritten(instruction.children, legacy, path);
    // A plain path has nothing of the instructions behind this one. The legacy URL syntax has them, so look at them too.
    if (!legacy || below !== null) return below;
  }
  return null;
}

/**
 * Development only: the name by which a message calls an instruction that a path leaves out. That is the text which
 * a path would have for it. A component that cannot be written as text, such as an instance, is a target all the
 * same and gets the name that the router prints for it.
 */
function nameOf(instruction: ViewportInstruction): string {
  try {
    return instruction.toUrlComponent();
  } catch {
    return String(instruction.component);
  }
}

// AUR3413: a path that is the route id of a route

/**
 * Development only: what a warning says about a path that names no route. `text` is what the warning has after the
 * path and its routing context, and `gist` is what the error of the navigation says of it: what the path is, and
 * what to write in its place in code.
 */
type PathDescription = { readonly text: string; readonly gist: string };

/**
 * Development only: whether a lookup by the route id `id` that starts at `from` finds a route before it gets to
 * `to`, a routing context above `from`. Such a route answers in the place of every route further up.
 */
function isAnsweredBelow(id: string, from: IRouteContext, to: IRouteContext): boolean {
  for (let ctx: IRouteContext | null = from; ctx !== null && ctx !== to; ctx = ctx.parent) {
    if (hasRouteWithId(ctx, id)) return true;
  }
  return false;
}

/**
 * Development only (AUR3413, AUR3414): warns where `path`, which names no route in the context of `node`, is
 * written as something that a path is not read as: the route id of a route (`describePathAsRouteId`), or the legacy
 * URL syntax (`describeLegacySyntax`). Returns the warnings that it wrote, each with what the error of the
 * navigation says of it. `authoredVi` is the instruction that has the path, as it was passed in, and `written` says
 * where the path was written. `isUrl` says that the navigation runs with a URL that the browser supplied, and
 * `hasFallback` that a fallback answers for the path.
 *
 * This is about a path that the navigation was given, and that is read as a path and as nothing else. The `default`
 * of a viewport can be the route id of a route as it is, and what `LegacyUrlSyntax` made of a URL is an attempt to
 * read that URL with the syntax. A navigation that keeps the page, and one that shows the page before again, runs
 * with the instructions of a page that was opened earlier, when all of this was said.
 *
 * A URL of the browser is such a path where `LegacyUrlSyntax` is not registered. Where it is, the URL was read with
 * that syntax first, which reads the route id of a route as well: it names no route either way, and the warnings
 * would have nothing to add.
 *
 * A URL can also have a path that the application wrote itself. The router writes the path of a navigation into
 * the URL, also where a fallback answered for it, and the browser comes back to that URL on Back. Whoever wrote the
 * path was told what to write when it named no route, and the words for a URL would be about another cause, an
 * earlier version of the router. So each path that somebody was told about is kept (`Router._said`), and a URL
 * with that path gets no warning. That holds while a fallback answers for it: where the navigation fails, its error
 * has what the warning says.
 */
function warnOfOtherReadings(log: ILogger, node: RouteNode, authoredVi: ViewportInstruction, written: WrittenPath, path: string, isUrl: boolean, hasFallback: boolean): SaidOfPath[] {
  const router = node.context.container.get(IRouter);
  const tr = router.currentTr;
  const said: SaidOfPath[] = [];
  if (authoredVi._kind !== InstructionKind.path || tr._keepsPage || tr._restoresPage === true || isUrl && syntaxOf(node) !== null) return said;

  const at = node.context.routeConfigContext._friendlyPath;
  const known = router._said ??= new Set();
  const warn = (code: Events.instrRouteIdAsPath | Events.instrLegacySyntaxInPath, description: PathDescription | null): void => {
    if (description === null) return;
    // What the warning starts with in either of its forms: which path it is about, and where that names no route.
    const about = getMessage(code, path, at, '');
    if (!isUrl) known.add(about);
    else if (hasFallback && known.has(about)) return;
    log.warn(getMessage(code, path, at, description.text));
    said.push({ code: `AUR${code}`, gist: description.gist });
  };
  // What the path has of the legacy URL syntax is looked at first: where it has something, the other warning says
  // what the path is, and leaves what to write to this one.
  const legacy = describeLegacySyntax(node, written, path, isUrl);
  warn(Events.instrRouteIdAsPath, describePathAsRouteId(written, path, isUrl, legacy));
  warn(Events.instrLegacySyntaxInPath, legacy);
  return said;
}

/**
 * Development only (AUR3413): what `path` is where it names no route and is the route id of a route, or starts with
 * one, and what to write in its place (`describeRouteWithId`). `null` where it is no such route id. `written` says
 * where the path was written, and `legacy` is what the path has of the legacy URL syntax, where it has something.
 *
 * A path is matched against route paths only, and a route id in its place is a mistake that is easy to make: the
 * legacy URL syntax reads a route id wherever a path can be, and a name from Aurelia 1, written as a string in a
 * page, is mostly the route id of a route of a parent. So the route ids are those of the routes of three kinds of
 * routing contexts, nearest first: the context in which the path names no route; each context above it that handed
 * the path on to it unread, through a route with the empty route path; and, where that leads to the context that
 * the path was written for, every parent of that context. What a route that has text left of a longer path was
 * meant for the routes of that route, and no further up.
 *
 * Only a route id that is written counts, on the route or by its component. A route id that nobody wrote is the
 * first route path of its route, and a path that names a route of a parent like that has a hint of its own
 * (`findRouteOfAncestor`). The same holds for a route id that is written and is a route path of its own route as
 * well: the text is as much a route path of that route as its route id.
 *
 * `isUrl` says that the path comes from a URL that the browser supplied, which nobody wrote.
 */
function describePathAsRouteId(written: WrittenPath, path: string, isUrl: boolean, legacy: LegacyDescription | null): PathDescription | null {
  const { start, taken, isUnread, isFirst } = written;
  const contexts = [...written.passed];
  // The instructions of one call share one routing context, and what is below a route is looked up among the routes
  // of that route. So only in the place of the first instruction does a path lead to a route of a parent, with
  // '../', or a route id, which is looked up in the parents as well.
  const below = contexts.length - 1;
  if (isUnread && isFirst) {
    for (let parent = start.context.parent; parent !== null; parent = parent.parent) contexts.push(parent);
  }

  // The whole path can be a route id, and so can the first segment of a longer one: the legacy URL syntax reads a
  // route id in each segment.
  const candidates: [id: string, rest: string | null][] = [[path, null]];
  const slash = path.indexOf('/');
  if (slash > 0) candidates.push([path.slice(0, slash), path.slice(slash + 1)]);
  for (const [id, rest] of candidates) {
    for (let i = 0; i < contexts.length; ++i) {
      const routes = contexts[i].routeConfigContext;
      const route = findRouteWithId(routes, id);
      // A path that is a route path of that very route, or a longer one that starts like such a route path, was
      // written as a path of the route. It names no route for another reason: it was written in a component below,
      // or it has a value that a parameter of the route does not take.
      if (route === void 0 || route.path.some(x => x === id || rest !== null && x.split('/')[0] === id)) continue;

      // A path to the route, from where the path was written: absolute where that is the root, as the message for
      // a route id that names no route writes a path (`describeUnknownTarget`), and else with '../' for each level
      // up, after the prefix that the author of the path wrote. Such a path is a navigation of the same routing
      // context as the path that it takes the place of, so everything above that context stays as it is. A path
      // from the root would replace all that the root shows.
      const up = '../'.repeat(Math.max(i - below, 0));
      const isAbsolute = isFirst && start.context.isRoot;
      const toPath = (routePath: string): string => {
        const whole = [...taken, routePath].filter(part => part.length > 0).join('/');
        // A path without text is the own route of a context. Written as './', it is not taken for a missing value.
        return isAbsolute ? `/${whole}` : `${written.prefix}${up}${whole}` || './';
      };
      // A route id in the place of the path is looked up in the context that the call was given for and, as the
      // first instruction of a call, in the parents of that context. The first context that has a route for it
      // answers, also by a route id that nobody wrote. So the route id finds this route only where the route is not
      // below the context that the path was written for, and where no context on the way answers first.
      const isFoundById = isUnread && i >= below
        && !contexts.slice(below, i).some(x => hasRouteWithId(x, id))
        && !isAnsweredBelow(id, written.given, start.context);
      return describeRouteWithId(route, path, routes._friendlyPath, rest, toPath, isFoundById, taken.length === 0, isUrl, legacy);
    }
  }
  return null;
}

/**
 * Development only (AUR3413): warns where a link has a path, or a path is generated for one, that is the route id
 * of a route of the routing context that it starts at, and matches no route path there. `instructions` are what was
 * created for the link or for the generator.
 *
 * An href and a generated path are written from a path as it is given, whether it names a route or not. So nothing
 * else says what such a path is before a navigation with it fails, or ends at a fallback (`describePathAsRouteId`).
 * Nothing is said while the routes of the context are still being resolved: one of those can have the path.
 *
 * A template can have such a link in every row of a list, and can generate such a path every time it is rendered.
 * So each message is written once (`warnOnce`).
 *
 * @internal
 */
export function warnOfRouteIdPaths(instructions: ViewportInstructionTree): void {
  const ctx = instructions.options.context as IRouteContext;
  const routes = ctx.routeConfigContext;
  if (routes.allResolved !== null) return;

  const at = routes._friendlyPath;
  const written = instructions._prefixes;
  instructions.children.forEach((instruction, index) => {
    if (instruction._kind !== InstructionKind.path) return;
    const path = instruction.component.value as string;
    const route = findRouteWithId(routes, path);
    // A route id that is a route path of its own route as well is no mistake, and a common thing to write
    // ({ id: 'home', path: 'home' }). Such a path is a path of that route, so the recognizer is not asked about it
    // for every link that has it.
    if (route === void 0 || route.path.includes(path) || !namesNoRoute(ctx, path)) return;

    // The path starts at the context, and so does a path that is written in its place: after the prefix that its
    // author wrote. As at a miss, it is absolute at the root, in the place of the first instruction of a call: after
    // a route, a path cannot start with '/'.
    const isFirst = index === 0;
    const prefix = written?.prefixes[index] ?? '';
    const toPath = (routePath: string): string => isFirst && ctx.isRoot ? `/${routePath}` : `${prefix}${routePath}` || './';
    // The route id is looked up from where the instructions were given. A prefix can have led away from there.
    const isFoundById = !(isFirst && written !== void 0 && isAnsweredBelow(path, written.context, ctx));
    const { text } = describeRouteWithId(route, path, at, null, toPath, isFoundById, true, false, null);
    const router = ctx.container.get(IRouter);
    warnOnce(router, router._logger, getMessage(Events.instrRouteIdAsPath, path, at, text));
  });
}

/**
 * The route of `routes` that has `id` as a route id which is written: on the route, or by its component. A route whose
 * route id is its first route path, because nobody wrote one, is known by that route path and not by a route id.
 */
function findRouteWithId(routes: IRouteConfigContext, id: string): RouteConfig | LazyRoute | undefined {
  return routes.childRoutes.find((x): x is RouteConfig | LazyRoute => !isPromise(x) && x._idSource !== RouteIdSource.path && x.id === id);
}

/** Development only: what a message says of a path that comes from a URL of the browser, which nobody wrote. */
const fromTheUrl = 'The path comes from the URL that the browser opened.';

/**
 * Development only (AUR3413): the text for `path`, which names no route and is the route id of `route`, or starts
 * with it: what the path is, and what to write in its place. `where` names the routing context that has the route.
 * `rest` is `null` where the whole path is the route id. Where only its first segment is, `rest` is what follows
 * that segment.
 *
 * `toPath` writes a path among the routes of that context as it has to be written in the place of the path.
 * `isFoundById` says whether the route id, written in that place where a route id goes, is looked up among those
 * routes, and `isWholePath` whether `path` is all that its author wrote, and not what a route left of a longer path.
 *
 * The route is named by its first route path. Which spellings there are depends on whether that route path takes
 * values (`requiredParameters`), and on the rest:
 *
 * - Without values, the path to the route is the route path without its optional parameters, with the rest after
 * it. The route id is a second spelling where there is no rest.
 * - With values and without a rest, both spellings take the values from `params`, and the route id comes first: a
 * path with values is the less common thing to write.
 * - With values and a rest that fits them (`fitRest`), the path has each value in the place of its parameter, and
 * the route id has the values in `params`.
 * - With a rest that does not fit, the spellings are those without a rest, and the text says that they leave the
 * rest out.
 *
 * Where the path has something of the legacy URL syntax as well (`legacy`), the warning for that has a spelling for
 * the whole path, and this text only says what the path is.
 *
 * `isUrl` says that the path comes from a URL that the browser supplied. Nobody wrote it, so the text names the
 * path to the route where one can be written, and what reads a route id in a URL: `LegacyUrlSyntax` opens such a
 * URL only where the route takes no value.
 */
function describeRouteWithId(
  route: RouteConfig | LazyRoute,
  path: string,
  where: string,
  rest: string | null,
  toPath: (path: string) => string,
  isFoundById: boolean,
  isWholePath: boolean,
  isUrl: boolean,
  legacy: LegacyDescription | null,
): PathDescription {
  const id = route.id;
  const [routePath] = route.path;
  const itIs = `the route id of a route in '${where}'`;
  const whatItIs = `${rest === null ? `it is ${itIs}` : `its first segment, '${id}', is ${itIs}`}, and that route has the route path '${routePath}'`;
  const gist = rest === null ? `'${path}' is ${itIs}` : `The first segment of '${path}', '${id}', is ${itIs}`;

  const names = requiredParameters(routePath);
  const takesValues = names.length > 0;
  const fit = takesValues && rest !== null ? fitRest(routePath, rest) : null;
  // The path to the route as a plain path, where there is one: for a route that takes values, the rest has them.
  const plain = takesValues ? fit?.path ?? null : pathBelowRoute(routePath, rest);

  if (isUrl) {
    const named = plain === null || legacy !== null ? '' : `; the path to that route is '${toPath(plain)}'`;
    const advice = takesValues || legacy !== null ? '' : ` ${legacyUrlAdvice.slice(0, -1)}, in which a route id can take the place of a path.`;
    return { text: `${whatItIs}${named}. ${fromTheUrl}${advice}`, gist: `${gist}${named}.${advice}` };
  }
  if (legacy !== null) {
    return { text: `${whatItIs}.${legacy.hasSpelling ? ' The warning AUR3414, logged with this one, has a spelling for the whole path.' : ''}`, gist: `${gist}.` };
  }

  const spellings: [sentence: string, code: string][] = [];
  let leavesOut = '';
  if (plain !== null) {
    const asPath = spellPath(toPath(plain));
    if (rest === null) {
      spellings.push([`Write the path to that route (${asPath.both}).`, asPath.code]);
      if (isFoundById) spellings.push([`Or use the route id in 'route' (${spellRoute(id).both}).`, spellRoute(id).code]);
    } else if (fit === null) {
      spellings.push([`Write the path to that route in place of '${id}' (${asPath.both}).`, asPath.code]);
    } else {
      spellings.push([`Write the path to that route with each value in place of its parameter (${asPath.both}).`, asPath.code]);
      // A value with a slash is escaped where it is written from `params`: that would be another URL.
      const asId = spellRoute(id, describeValue(fit.values));
      if (isFoundById && !fit.hasSlash) spellings.push([`Or use the route id in 'route', with the values in 'params' (${asId.both}).`, asId.code]);
    }
  } else {
    const values = placeholderValues(names);
    const asPath = spellPath(toPath(routePath), values);
    const asId = spellRoute(id, values);
    if (isFoundById) {
      spellings.push(
        [`Use the route id in 'route', with the values in 'params' (${asId.both}).`, asId.code],
        [`Or write the path to that route, with the values in 'params' (${asPath.both}).`, asPath.code],
      );
    } else {
      spellings.push([`Write the path to that route, with the values in 'params' (${asPath.both}).`, asPath.code]);
    }
    if (rest !== null) leavesOut = ` ${isFoundById ? 'These spellings leave' : 'This spelling leaves'} out what follows '${id}' in the path.`;
  }
  return {
    text: `${whatItIs}. ${spellings.map(([sentence]) => sentence).join(' ')}${leavesOut}`,
    // The error quotes the path that names no route. Where that is what a route left of a longer path, a spelling
    // for the whole path does not go in its place, and is left to the warning.
    gist: `${gist}.${isWholePath ? ` In its place, write ${spellings.map(([, code]) => code).join(' or ')}.` : ''}`,
  };
}

/**
 * Development only: the path that leads to a route which takes no values, by its route path `routePath`, and on
 * with `rest`: the route path without its optional parameters, and the rest after it.
 */
function pathBelowRoute(routePath: string, rest: string | null): string {
  const own = withoutOptionalParameters(routePath);
  return rest === null ? own : own.length > 0 ? `${own}/${rest}` : rest;
}

/**
 * Development only (AUR3413, AUR3414): how `rest`, what follows a route id in a path, fits the parameters of
 * `routePath`, the route path of that route. Returns the route path with each value in the place of its parameter,
 * and the values by the names of their parameters, as `params` takes them: without the escapes that a path has.
 * `hasSlash` says that one of the values has a slash. `null` where the rest does not fit.
 *
 * The legacy URL syntax reads the segments after a route id as routes below that route. Whoever wrote them after
 * the route id of a route with parameters mostly meant the values. So the rest fits where each of its segments has a
 * parameter in its place: the parameters are the last segments of the route path, each segment satisfies the
 * constraint of its parameter, every parameter that needs a value has a segment, and no segment is left over,
 * unless the last parameter takes the rest of a path (`*name`).
 */
function fitRest(routePath: string, rest: string): { path: string; values: Record<string, string>; hasSlash: boolean } | null {
  const segments = routePath.split('/');
  const first = segments.findIndex(x => x.startsWith(':') || x.startsWith('*'));
  const given = rest.split('/');
  if (first < 0 || given.includes('')) return null;

  const path = segments.slice(0, first);
  const values: Record<string, string> = {};
  let hasSlash = false;
  let next = 0;
  try {
    for (const segment of segments.slice(first)) {
      if (segment.startsWith('*')) {
        // The rest of a path needs a value, and takes every segment that is left.
        if (next === given.length) return null;
        const taken = given.slice(next);
        next = given.length;
        hasSlash = taken.length > 1;
        path.push(...taken);
        values[segment.slice(1)] = taken.map(decodeURIComponent).join('/');
        continue;
      }
      // A parameter as the route recognizer reads it: its name, a constraint, and the mark of an optional one.
      const parameter = /^:([^?\s{}]+)(?:\{\{(.+)\}\})?(\?)?$/.exec(segment);
      if (parameter === null) return null;
      const [, name, constraint, optional] = parameter;
      if (next === given.length) {
        if (optional === void 0) return null;
        continue;
      }
      const value = given[next++];
      if (constraint !== void 0 && !new RegExp(constraint).test(value)) return null;
      path.push(value);
      values[name] = decodeURIComponent(value);
    }
  } catch {
    // A segment that does not decode is no value that `params` could have.
    return null;
  }
  return next < given.length ? null : { path: path.join('/'), values, hasSlash };
}

// AUR3414: a path that is written in the legacy URL syntax

/** Development only (AUR3414): what the warning says about a path, and whether it has a spelling for the whole path. */
type LegacyDescription = PathDescription & { readonly hasSpelling: boolean };

/**
 * Development only (AUR3414): the text for `path`, which names no route in the context of `node`, where it looks
 * like the legacy URL syntax. `null` where nothing looks like it. `written` says where the path was written, and
 * `isUrl` that it comes from a URL that the browser supplied.
 *
 * That syntax gives a meaning to `+`, `@` and parentheses, and a path gives them none: they are text like any
 * other. A path that was written for an earlier version of the router can have them with that meaning, and names
 * no route for that reason alone. But the same characters are common in paths that mean them as text
 * ('wiki/Foo_(bar)', 'c++-guide', 'jane@acme.com'), and an application whose fallback shows a page for any path
 * navigates with such paths all the time. So the path is looked at for the three shapes that the syntax has these
 * characters in, and not for the characters (`findLegacyShapes`). The grammar of the syntax is not asked: only
 * `LegacyUrlSyntax` brings it into an application.
 *
 * The text has up to three parts. The first says what the syntax reads in the path, for each shape that the path
 * has. The second is one spelling for the whole string as its author wrote it, which does what the syntax read
 * (`spellLegacyString`); there is none where no instruction does that. The third says what a URL does with a
 * spelling that has several routes or names a viewport: a string with such a shape was mostly written to get a URL
 * that carries both.
 *
 * Nobody wrote a URL, so its text has the first part, and names what reads the syntax in a URL where registering
 * that can open the URL (`startsWithRoute`).
 *
 * The query and the fragment are not looked at. A path can still have them, because a string in an array is not
 * split into the three.
 */
function describeLegacySyntax(node: RouteNode, written: WrittenPath, path: string, isUrl: boolean): LegacyDescription | null {
  const shapes = findLegacyShapes(path.split(/[?#]/, 1)[0]);
  if (shapes === null) return null;

  // The whole string, which starts where its author wrote it. The path can be what the routes above left of it.
  const string = String(written.vi.component.value).split(/[?#]/, 1)[0];
  // A `+` separates routes only where the path has that shape: 'top+10@side' is one route.
  const parts = shapes.hasSiblings ? splitLegacySiblings(string) : [string];

  // From the outside in: the routes of a path, then what belongs to one route.
  const clauses: string[] = [];
  const quoted: string[] = [];
  if (shapes.hasSiblings) {
    clauses.push(`'+' separates the routes of sibling viewports (here ${andList(parts)})`);
    quoted.push('+');
  }
  if (shapes.viewport !== null) {
    clauses.push(`'@${shapes.viewport}' names the viewport of the route before it`);
    quoted.push(`@${shapes.viewport}`);
  }
  if (shapes.values !== null) {
    clauses.push(`'(${shapes.values})' holds the values for the parameters of the route before it`);
    quoted.push(`(${shapes.values})`);
  }
  const reading = `in the legacy URL syntax, ${andList(clauses, false)}; in a path ${clauses.length > 1 ? 'they are' : 'it is'} ordinary text.`;
  const gist = `'${path}' is written in the legacy URL syntax (it has ${andList(quoted)}).`;
  if (isUrl) {
    return { text: [reading, fromTheUrl, ...startsWithRoute(written.passed, path) ? [legacyUrlAdvice] : []].join(' '), gist, hasSpelling: false };
  }

  const spelling = spellLegacyString(node, written, string, parts, shapes.values !== null);
  if (spelling === null) return { text: reading, gist, hasSpelling: false };

  const sentences = [reading, spelling.sentence];
  if (spelling.hasPlaceToFill) sentences.push('A value without a name goes in \'params\' under the name of its parameter.');
  if (spelling.forUrl !== null) {
    sentences.push(syntaxOf(node) !== null
      ? 'LegacyUrlSyntax reads URLs; a string that is given to load or to a link is always a path.'
      : `A URL carries ${spelling.forUrl === 'siblings' ? 'the routes of sibling viewports' : 'a viewport that is chosen for one navigation'} only when LegacyUrlSyntax (an export of '@aurelia/router') is registered along with RouterConfiguration.`);
  }
  // The error has the spelling only where it can be written as it is, in the place of the path that the error
  // quotes: not with a condition, not with a place to fill in, and not for more than that path.
  const isForTheError = spelling.code !== null && !spelling.hasCondition && !spelling.hasPlaceToFill && written.taken.length === 0;
  return {
    text: sentences.join(' '),
    gist: isForTheError ? `${gist} In its place, write ${spelling.code}.` : gist,
    hasSpelling: spelling.code !== null,
  };
}

/**
 * Development only (AUR3414): the shapes of the legacy URL syntax that `text` has, each by the first of its kind,
 * or `null` where it has none.
 *
 * - `reports+settings`: a `+` between two parts that each start with a letter, as the names of routes do.
 * - `reports@side`: an `@` after text of the same segment, and before a name of letters, digits and hyphens that
 * ends the segment. A name with a dot, as in 'jane@acme.com', is no name of a viewport.
 * - `reports(year=2026)`: parentheses after text of the same segment that hold a list with a name and a value in
 * it. Parentheses around text alone, as in 'wiki/Foo_(bar)', are no such list.
 */
function findLegacyShapes(text: string): { hasSiblings: boolean; viewport: string | null; values: string | null } | null {
  const parts = splitLegacySiblings(text);
  const hasSiblings = parts.some((part, i) => i > 0 && /^[a-z]/i.test(part) && /^[a-z]/i.test(parts[i - 1]));
  let viewport: string | null = null;
  for (const part of parts) {
    viewport ??= /^.*?[^/@]@([a-z\d-]+)(?:\/.*)?$/i.exec(part)?.[1] ?? null;
  }
  const values = legacyValues.exec(text)?.[2] ?? null;
  return hasSiblings || viewport !== null || values !== null ? { hasSiblings, viewport, values } : null;
}

/** A list of values in parentheses, as the legacy URL syntax has it after the text of a segment: `item(id=42)`. */
const legacyValues = /([^/+()]+)\(([^()=]+=[^()]*)\)/;

/**
 * Development only (AUR3414): the parts of `text` that the legacy URL syntax reads as the routes of sibling
 * viewports, which is what stands between its `+` signs. A `+` in parentheses does not count. It belongs to what
 * the parentheses hold, and that is ordinary text more often than not ('wiki/Sum_(a+b)').
 */
function splitLegacySiblings(text: string): string[] {
  return text.split(/\+(?![^(]*\))/);
}

/**
 * Development only (AUR3414): what one part of a string in the legacy URL syntax is as an instruction.
 *
 * - `route`: a route id in 'route', with the values of a list in 'params' and a viewport. `isFound` says whether a
 * lookup finds a route by that route id; without it the text can only say "if".
 * - `path`: a path, as a string, or as an object where it names a viewport. `routeId` is the route id that the path
 * was written for in the place of, and `segment` the text that the name of the viewport stood after.
 * - `configure`: the name of a viewport after a later segment. The syntax puts the route of that segment into a
 * viewport of the component above it, and an object with a path names the viewport of its first route. Only the
 * configuration of that route says the same.
 * - `none`: no instruction does what the syntax reads.
 */
type LegacyPart =
  | { readonly kind: 'route'; readonly id: string; readonly isFound: boolean; readonly values: string | null; readonly hasPlaceToFill: boolean; readonly viewport: string | null }
  | { readonly kind: 'path'; readonly path: string; readonly viewport: string | null; readonly routeId: string | null; readonly segment: string }
  | { readonly kind: 'configure'; readonly segment: string; readonly viewport: string }
  | { readonly kind: 'none' };

/**
 * Development only (AUR3414): one spelling for `string`, a string in the legacy URL syntax, as its author wrote it,
 * or `null` where there is none. `parts` are the routes that the syntax reads in it, and `hasValues` says that the
 * string has a list of values.
 *
 * Several routes are an array with an instruction for each (`readLegacyPart`), and one route is its instruction.
 * There is no spelling where one of the routes has no instruction. And an array stands for the whole call: a
 * string that is one of several instructions, or below a route, has no place for it.
 *
 * `sentence` says what to write, `code` is the instruction for code where the sentence has one, and `forUrl` says
 * what of the spelling a URL carries only with `LegacyUrlSyntax`. `hasCondition` says that the sentence starts with
 * "if", and `hasPlaceToFill` that the instruction has dots where a value is to go.
 */
function spellLegacyString(node: RouteNode, written: WrittenPath, string: string, parts: readonly string[], hasValues: boolean): {
  sentence: string;
  code: string | null;
  forUrl: 'siblings' | 'viewport' | null;
  hasCondition: boolean;
  hasPlaceToFill: boolean;
} | null {
  const isOnly = parts.length === 1;
  const read = parts.map((part, i) => readLegacyPart(part, written, isOnly, i === 0));
  const hasPlaceToFill = read.some(x => x.kind === 'route' && x.hasPlaceToFill);

  if (!isOnly) {
    const codes = read.map(part => codeOfLegacyPart(part));
    const isWholeCall = written.isOfCall && node.context.container.get(IRouter).currentTr.instructions.children.length === 1;
    if (!isWholeCall || codes.includes(null)) return null;

    const array = `[${codes.join(', ')}]`;
    return {
      sentence: `${written.taken.length === 0 ? 'Write the routes as an array' : `Write the whole path, '${string}', as an array`} (${objectSpellings(array)}).`,
      code: array,
      forUrl: 'siblings',
      hasCondition: false,
      hasPlaceToFill,
    };
  }

  const [only] = read;
  const code = codeOfLegacyPart(only, true);
  const orInTheInstruction = code === null ? '' : `; a URL then leads into that viewport as well. Or, to choose the viewport for one navigation, name it in the instruction (${objectSpellings(code)}).`;
  switch (only.kind) {
    case 'route': {
      const forms = only.viewport === null ? spellRoute(only.id, only.values).both : objectSpellings(code!);
      if (only.values !== null) {
        return {
          sentence: only.isFound
            ? `Use the route id in 'route', with the values in 'params'${only.viewport === null ? '' : ' and the viewport in \'viewport\''} (${forms}).`
            : `If '${only.id}' is a route id, use it in 'route', with the values in 'params' (${forms}). Or write the path to the route, with each value in place of its parameter.`,
          code,
          forUrl: only.viewport === null ? null : 'viewport',
          hasCondition: !only.isFound,
          hasPlaceToFill,
        };
      }
      // Without values and without a viewport, the part has nothing of the syntax.
      if (only.viewport === null) return null;
      return {
        sentence: `Configure the viewport on the route with the route id '${only.id}' (viewport: '${only.viewport}'), and use the route id in 'route' (${spellRoute(only.id).both})${orInTheInstruction}`,
        code,
        forUrl: 'viewport',
        hasCondition: false,
        hasPlaceToFill,
      };
    }
    case 'path':
      if (only.viewport === null) return null;
      return {
        sentence: `${only.routeId !== null
          ? `Configure the viewport on the route with the route id '${only.routeId}' (viewport: '${only.viewport}'), and write the path to that route (${spellPath(only.path).both})`
          : `Configure the viewport on the route that '${only.segment}' opens (viewport: '${only.viewport}'), and write the path without '@${only.viewport}'`
        }${orInTheInstruction}`,
        code,
        forUrl: 'viewport',
        hasCondition: false,
        hasPlaceToFill,
      };
    case 'configure':
      // With values in the string as well, the configuration alone would not do what the syntax read.
      return hasValues ? null : {
        sentence: `Configure the viewport on the route that '${only.segment}' opens (viewport: '${only.viewport}'), and write the path without '@${only.viewport}'.`,
        code: null,
        forUrl: null,
        hasCondition: false,
        hasPlaceToFill,
      };
    case 'none':
      return null;
  }
}

/**
 * Development only (AUR3414): the instruction that `part` is, as code writes it, or `null` where it has none. A
 * route id that no lookup finds is an instruction only for one route by itself (`withUnknownRouteId`), where the
 * text says the condition.
 */
function codeOfLegacyPart(part: LegacyPart, withUnknownRouteId: boolean = false): string | null {
  switch (part.kind) {
    case 'route':
      return part.isFound || withUnknownRouteId
        ? `{ route: ${asSource(part.id)}${part.values === null ? '' : `, params: ${part.values}`}${part.viewport === null ? '' : `, viewport: ${asSource(part.viewport)}`} }`
        : null;
    case 'path':
      return part.viewport === null ? asSource(part.path) : `{ path: ${asSource(part.path)}, viewport: ${asSource(part.viewport)} }`;
    default:
      return null;
  }
}

/**
 * Development only (AUR3414): the instruction for `part`, one of the routes that the legacy URL syntax reads in a
 * string (`LegacyPart`). `written` says where the string was written, `isOnly` that the part is the whole string,
 * and `isFirst` that it is the first part.
 *
 * The syntax reads the first segment of a part as a route id or as a path, `@name` after a segment as the viewport
 * of the route of that segment, and a list in parentheses as the values for that route. An instruction can say that
 * for the first segment only: an object has one 'viewport' and one 'params', which are those of its first route.
 *
 * The first part has what the author of the string wrote before it (`WrittenPath.prefix`), where its
 * instruction is a path. A route id needs none: it is looked up from the routing context of the call upward.
 *
 * A part that is empty has no instruction, and neither has one whose first segment is empty, `.` or `..`. An empty
 * string in an array opens the empty route path, and `..` at the start of an instruction sets the routing context
 * of the whole call: neither is what the syntax reads in the string.
 */
function readLegacyPart(part: string, written: WrittenPath, isOnly: boolean, isFirst: boolean): LegacyPart {
  // The first segment is what the part has before its first `/`, `@` or `(`.
  const [first] = part.split(/[/@(]/, 1);
  if (first === '' || first === '.' || first === '..') return { kind: 'none' };

  // A slash in a list of values is none of the path.
  const outer = part.replace(/\([^()]*\)/g, list => '_'.repeat(list.length));
  const firstSlash = outer.indexOf('/');
  // Each name of a viewport, with the place of its `@`.
  const names = Array.from(outer.matchAll(/[^/@]@([a-z\d-]+)(?=\/|$)/gi), match => ({ at: match.index + 1, name: match[1] }));
  if (names.some(x => firstSlash >= 0 && x.at > firstSlash)) {
    const [{ at, name }] = names;
    return names.length === 1 ? { kind: 'configure', segment: part.slice(outer.lastIndexOf('/', at) + 1, at), viewport: name } : { kind: 'none' };
  }

  const prefix = isFirst ? written.prefix : '';
  const list = /^([^/+()]+)\(([^()=]+=[^()]*)\)(?:@([a-z\d-]+))?$/i.exec(part);
  if (list !== null) {
    const [, id, values, viewport = null] = list;
    // A value without a name is left out: only its place in the list says which parameter it is for.
    const named = values.split(',').map(item => item.split(/=(.*)/s, 2)).filter(item => item.length === 2 && item[0].length > 0);
    const hasPlaceToFill = named.length < values.split(',').length;
    const text = describeValue(Object.fromEntries(named));
    return {
      kind: 'route',
      id,
      isFound: findWrittenRouteId(written, id, isOnly, isFirst) !== null,
      values: !hasPlaceToFill ? text : named.length === 0 ? '{ ... }' : `${text.slice(0, -2)}, ... }`,
      hasPlaceToFill,
      viewport,
    };
  }
  // A list of values after another segment, or in the middle of one.
  if (legacyValues.test(part)) return { kind: 'none' };

  // The first segment, the name of a viewport after it, and what follows.
  const [named] = names;
  const viewport = named?.name ?? null;
  const end = named?.at ?? (firstSlash < 0 ? part.length : firstSlash);
  const segment = part.slice(0, end);
  const rest = part.slice(named === void 0 ? end : end + 1 + named.name.length).replace(/^\//, '');
  const found = findWrittenRouteId(written, segment, isOnly, isFirst);
  if (found === null) {
    return { kind: 'path', path: `${prefix}${rest.length > 0 ? `${segment}/${rest}` : segment}`, viewport, routeId: null, segment };
  }
  if (rest.length === 0) return { kind: 'route', id: segment, isFound: true, values: null, hasPlaceToFill: false, viewport };

  // The path that leads to the route with that route id, and on with the rest: as the warning for a route id in a
  // path writes it, from the root for the first instruction of a call there. Among several routes it is a path of
  // the routing context of the call.
  const [routePath] = found.route.path;
  const path = requiredParameters(routePath).length > 0 ? fitRest(routePath, rest)?.path ?? null : pathBelowRoute(routePath, rest);
  if (path === null) return { kind: 'none' };
  const isAbsolute = isOnly && written.isOfCall && written.isFirst && written.start.context.isRoot;
  return { kind: 'path', path: isAbsolute ? `/${path}` : `${prefix}${'../'.repeat(found.level)}${path}`, viewport, routeId: segment, segment };
}

/**
 * Development only (AUR3414): the route that `id` names where it is written in 'route' in the place of a part of a
 * string, and how many routing contexts above the context of the call it is. `null` where a lookup finds no route
 * by `id`, or finds one whose route id nobody wrote: that text is the first route path of its route, and a path.
 *
 * The lookup is the one of an instruction that names a route. For the first instruction of a call it starts where
 * the call was given and goes on to the parents, and the first routing context that has a route for it answers.
 * Any other instruction is looked up in the routing context of the call alone. A string with several routes
 * becomes several instructions of one call, which share one routing context: a route of a parent would move all of
 * them there, so only a route of that context counts (`inParents`).
 */
function findWrittenRouteId(written: WrittenPath, id: string, inParents: boolean, isFirstPart: boolean): { route: RouteConfig | LazyRoute; level: number } | null {
  const start = written.start.context;
  const isFirstOfCall = isFirstPart && written.isOfCall && written.isFirst;
  if (isFirstOfCall && isAnsweredBelow(id, written.given, start)) return null;

  let level = 0;
  for (let ctx: IRouteContext | null = start; ctx !== null; ctx = isFirstOfCall && inParents ? ctx.parent : null, ++level) {
    const route = ctx.routeConfigContext.childRoutes.find((x): x is RouteConfig | LazyRoute => !isPromise(x) && (x.id === id || x instanceof RouteConfig && x._idBeforeLoad === id));
    if (route !== void 0) return route.id === id && route._idSource !== RouteIdSource.path ? { route, level } : null;
  }
  return null;
}

// AUR3415: a parent prefix in a path that starts at the application root

/**
 * Development only (AUR3415): warns that `instructions` were created from a path with parent prefixes
 * (`ViewportInstructionTree._prefixes`), for a caller whose path started at the root because it named no context.
 * The root has no parent, so the prefixes had no effect: the path leads to a route of the root, or to none, where
 * its author mostly meant a route next to a component.
 *
 * The warning says what the path is read as, and how the call at hand passes a component for the path to start at.
 * `generates` says that the caller is a path generator, and `isOneString` that it was given that one path as a
 * string: only then is the call spelled with its path. Any other call has more than the path to say.
 *
 * A path generator is asked for the same path again and again, so it is told once for a path, in whichever form it
 * is given the path.
 *
 * @internal
 */
export function warnOfParentPrefix(router: Router, instructions: ViewportInstructionTree, generates: boolean, isOneString: boolean): void {
  const { followedPath: path, followedRest: rest } = instructions._prefixes ?? { followedPath: null, followedRest: '' };
  if (path === null) return;

  if (generates) {
    const said = router._said ??= new Set();
    // The path is remembered by itself, and not by the text of the warning, which has the call in it.
    const about = `AUR${Events.instrParentPrefixAtRoot}: ${path}`;
    if (said.has(about)) return;
    said.add(about);
  }

  // What the prefixes left of the path is quoted, with its query and its fragment: written in the place of the path,
  // that text is read as the path is. Not so where no path is left before a query or a fragment. By itself, such a
  // text keeps the page that is shown, and this path does not: it is the empty path of the root, with that query or
  // fragment. So there the warning names the empty path, as it does where nothing is left.
  const readAs = /^(?:[?#]|$)/.test(rest) ? 'the empty path' : `'${rest}'`;
  const given = isOneString ? asSource(path) : '...';
  router._logger.warn(getMessage(
    Events.instrParentPrefixAtRoot,
    path,
    readAs,
    generates ? `as the context (generatePath(${given}, this))` : `as the 'context' option (load(${given}, { context: this }))`,
  ));
}

// AUR3416: a route id that names a route of a parent and is a route path where the lookup started

/**
 * Development only (AUR3416): warns where the route id of `instruction`, looked up from `context`, names a route of
 * a parent (`located`) while `context` itself has a route with that text as a route path.
 *
 * A route id is never read as a path, and its lookup goes on to the parents by itself. So a text that is a route
 * path next to the component, and a route id further up, opens the route further up, and nothing fails. Its author
 * may have meant the route next to the component: an earlier version of the router read such a text as a path
 * there. Only the routes of `context` are looked at for this, and only a route path without a parameter counts:
 * with one, the text is no path that could be written for the route.
 *
 * The message says which route the route id opens and which one an earlier version of the router opened, and how
 * each of the two is written as a path, because a path says which of them is meant.
 * The path of the route of the parent opens that route as the route id does: it starts where the route id was
 * found, with a `../` for each level up, so the navigation happens there and everything above stays as it is.
 * Where the route is a route of the root, that is the same navigation as the path from the root, which is shorter.
 * Further down a path from the root would be another navigation: it replaces everything that the root shows, and
 * it would have the values in it that the parameters of the routes above have at this moment.
 *
 * The same link can stand in every row of a list, and a path can be generated again whenever a template is
 * rendered, so each message is written once (`warnOnce`).
 *
 * @internal
 */
export function warnOfRouteOfParent(instruction: ViewportInstruction, context: IRouteContext, located: LocatedRoute): void {
  const component = instruction.component;
  // A component has no text that could be a route path.
  if (component.type !== NavigationInstructionType.string) return;

  const id = component.value;
  const hasParameter = (path: string): boolean => /(?:^|\/)[:*]/.test(path);
  const routes = context.routeConfigContext;
  // A route of `context` that has the text as its route id would have been found there, so this one has another.
  const own = id.length === 0 || hasParameter(id)
    ? void 0
    : routes.childRoutes.find((x): x is RouteConfig | LazyRoute => !(x instanceof Promise) && x.path.includes(id));
  if (own === void 0) return;

  const above = located.context;
  // The route path that the lookup wrote: of several, the one that takes the parameters of the instruction.
  const routePath = located.result.vi.recognizedRoute!.route.endpoint.route.path;
  // The values are those of the instruction, which differ from one row of a list to the next: the message has a
  // place for each of them, and is written once. Parameters that need no value are left out of a plain path.
  const names = requiredParameters(routePath);
  let path = names.length > 0 ? routePath : withoutOptionalParameters(routePath);
  if (above.isRoot) {
    path = `/${path}`;
  } else {
    for (let ctx = context; ctx !== above; ctx = ctx.parent!) path = `../${path}`;
  }
  const at = routes._friendlyPath;
  const aboveAt = above.routeConfigContext._friendlyPath;
  const message = getMessage(Events.instrRouteOfAncestorForRoutePath, id, routePath, aboveAt, [
    // The route of `context` is named by its route path. Its route id is added where somebody wrote one: where
    // nobody did, it is the first route path of the route, which says nothing more.
    `'${at}', where the lookup started, has a route with the route path '${id}'${own._idSource === RouteIdSource.path ? '' : ` (its route id is '${own.id}')`}; earlier versions of the router opened that route for '${id}'.`,
    `To open that route, use a path (${pathSpellings(id)}).`,
    `To keep opening the route in '${aboveAt}' without this warning, write the path to it${names.length > 0
      ? `, with the values in 'params' (${pathWithParamsSpellings(path, placeholderValues(names))}).`
      : ` (${pathSpellings(path)}).`}`,
  ].join(' '));

  const router = context.container.get(IRouter);
  warnOnce(router, router._logger, message);
}

// AUR3417: an instruction object with a key that the router does not read

/**
 * Development only (AUR3417): warns where an instruction object has one of the keys under which other routers,
 * and earlier versions of this one, take parameters, a query or a fragment. `instruction` is what a caller gave,
 * one instruction or several, and `context` is the routing context that it was given for.
 *
 * What an instruction object has under a key that is no key of an instruction is not read, and nothing fails for
 * it. For most keys that is as it should be: an entry of a menu that is bound to a link has a title and an icon as
 * well. Under these keys something was meant for the router, and the navigation goes on without it: a parameter
 * has no value, or a page opens without its query.
 *
 * Each object that has such a key gets a warning of its own, as do the objects below it. The warning says for each
 * kind of key where such a thing goes. For a query it gives the `params` that the object can have instead, where
 * the values are objects that can be written out: what no parameter takes of `params` goes into the query.
 *
 * `isCall` says that the object asks for a navigation: it was given to a call of `load`, or a `canLoad` hook
 * returned it. Whoever asks for a navigation is told each time. Whoever else asks is told once for an object as the
 * warning quotes it (`warnOnce`): the same link can stand in every row of a list, and a path is generated every
 * time that a template is rendered, mostly for an object that reads the same.
 *
 * @internal
 */
export function warnOfKeysNotRead(instruction: NavigationInstruction | readonly NavigationInstruction[], context: IRouteContext, isCall: boolean): void {
  if (instruction instanceof Array) {
    for (const each of instruction) warnOfKeysNotRead(each, context, isCall);
    return;
  }
  const isPath = isPathInstruction(instruction);
  if (!isPath && !isPartialViewportInstruction(instruction as IViewportInstruction)) return;

  // A key without a value counts as not written, as it does for the keys that an instruction has: nothing stands
  // there that could be left out.
  const keys = ['parameters', 'query', 'queryParams', 'hash', 'fragment'].filter(key => (instruction as IIndexable)[key] != null);
  if (keys.length > 0) {
    const has = (key: string): boolean => keys.includes(key);
    const sentences: string[] = [];
    if (has('parameters')) {
      sentences.push('The values for parameters go in \'params\'.');
      // The key `params`, whatever its value, is what makes a path take values for the parameters that it names.
      if (isPath && !Object.prototype.hasOwnProperty.call(instruction, 'params')) sentences.push('Without \'params\', a path is taken as it is written: a segment such as :id gets no value.');
    }
    if (has('query') || has('queryParams')) {
      // The text gives the params that carry the query values: those of the object and what these keys hold, in one
      // object. That is written where each of them is a plain object and no key is in two of them: with a key in
      // two, one value would be lost, and a query value could take the place of the value for a parameter.
      const { params, query, queryParams } = instruction as IIndexable<IViewportInstruction>;
      const parts = [params, query, queryParams].filter(part => part != null);
      let here = '';
      if (parts.every(isPlainObject)) {
        const merged: Record<string, unknown> = Object.assign({}, ...parts);
        if (Object.keys(merged).length === parts.reduce((count, part) => count + Object.keys(part).length, 0)) here = ` (params: ${describeValue(merged)})`;
      }
      sentences.push(`Put the query values in 'params': what no parameter takes goes into the query${here}. The 'queryParams' option of a call does the same (load(..., { queryParams: { ... } })).`);
    }
    if (has('hash') || has('fragment')) {
      // With `useUrlFragmentHash` the text after a `#` is the route, so no path ends with a fragment there.
      sentences.push(`A fragment${has('hash') ? ', which is what \'hash\' holds,' : ''} goes in the 'fragment' option of a call (load(..., { fragment: '...' })).${context.options.useUrlFragmentHash ? '' : ' Or put it at the end of a path, such as \'faq#top\'.'}`);
    }
    const logger = context.container.get(ILogger).scopeTo('ViewportInstructionTree');
    const message = getMessage(Events.instrKeysNotRead, describeValue(instruction), andList(keys), sentences.join(' '));
    if (isCall) logger.warn(message);
    else warnOnce(context.container.get(IRouter), logger, message);
  }
  (instruction as IViewportInstruction).children?.forEach(child => warnOfKeysNotRead(child, context, isCall));
}

// AUR3418: a route id that is written with a prefix

/**
 * Development only (AUR3418): warns that the route id of `instruction` is written with a prefix, a run of `./` and
 * `../` before it, which is a form that is deprecated. `context` is the routing context of the call, and `located`
 * is the route that the lookup found by the route id after the prefix (`RouteContext._locateRoute`).
 *
 * An earlier version of the router took such a run for the routing context in which the route id is looked up. The
 * lookup of a route id goes on to the parents by itself, so the route id alone mostly names the same route, and the
 * message says to write that. It names another route where a routing context that the prefix leads above has a
 * route with that route id as well: from `context` up to the one in which the route was found, that one left out.
 * There the message says which route the route id alone would open, and gives the path to the route that the text
 * opens. That path is written like the one of AUR3416: from the root for a route of the root, and with one `../`
 * for each level up otherwise. The routes of those routing contexts are looked at as they are known: nothing is
 * loaded for this, and a route id is compared without the lookup that fails for a route id of two routes.
 *
 * Where the nearest of those routing contexts has the route id on two routes, the route id alone names neither of
 * them: its lookup fails there (AUR3406), and opens nothing. So there the message does not say which route the
 * route id alone would open, and gives the path alone (`isRouteIdOfSeveralRoutes`).
 *
 * A spelling takes the place of the instruction, so it has what the instruction has next to its text: its viewport,
 * a place for its children, and its 'params'. The same link can stand in every row of a list, each time with other
 * values, and the message is written once (`warnOnce`). So 'params' has no values, but a place for each of them: for
 * every parameter of the route path that needs a value, and for every key of the 'params' of the instruction. With
 * the values of the instruction in those places, a spelling opens what the instruction opens. A path cannot have
 * children, so the spelling with a path leaves them out.
 *
 * @internal
 */
export function warnOfRouteIdWithPrefix(instruction: ViewportInstruction, context: IRouteContext, located: LocatedRoute): void {
  const component = instruction.component;
  const id = located.idBehindPrefix;
  // Only a text has a prefix, and only a route that was found by what follows the prefix is told about.
  if (id === void 0 || component.type !== NavigationInstructionType.string) return;

  const above = located.context;
  const aboveAt = above.routeConfigContext._friendlyPath;
  // The route path that the lookup wrote: of several, the one that takes the parameters of the instruction.
  const routePath = located.result.vi.recognizedRoute!.route.endpoint.route.path;
  const needed = requiredParameters(routePath);
  const keys = Object.keys(instruction.params ?? emptyObject);
  // What a spelling has in 'params', and `null` where it has none: the values that the route path needs come first.
  const names = [...needed, ...keys.filter(key => !needed.includes(key))];
  const values = names.length > 0 ? placeholderValues(names) : null;
  const viewport = typeof instruction.viewport === 'string' && instruction.viewport.length > 0 ? instruction.viewport : null;
  /**
   * The forms of one spelling, for a template and for code: `text` as a route id in 'route', or as a path. With a
   * viewport, or with children, the spelling is an object, which a template binds to the attribute itself: the
   * options of the attribute have no place for either.
   */
  const spell = (key: 'route' | 'path', text: string, hasChildren: boolean): string => {
    if (viewport === null && !hasChildren) {
      return key === 'route' ? routeSpellings(text, values) : values === null ? pathSpellings(text) : pathWithParamsSpellings(text, values);
    }
    return objectSpellings(`{ ${key}: ${asSource(text)}${values === null ? '' : `, params: ${values}`}${hasChildren ? ', children: [ ... ]' : ''}${viewport === null ? '' : `, viewport: ${asSource(viewport)}`} }`);
  };

  // The nearest routing context below the one of the route that has a route with that route id, starting at the
  // one of the call: the lookup of the route id alone ends there.
  let near: IRouteContext | null = null;
  for (let ctx = context; ctx !== above && near === null; ctx = ctx.parent!) {
    if (hasRouteWithId(ctx, id)) near = ctx;
  }

  let advice: string;
  if (near === null) {
    // A route of the routing context of the call itself is found without going on to a parent.
    const found = above === context ? '' : `; the lookup continues to the routes of the parents on its own, and finds '${id}' in '${aboveAt}'`;
    advice = `Use the route id alone (${spell('route', id, instruction.children.length > 0)})${found}.`;
  } else {
    // A route path that takes values is written as it is. Any other one is written without its optional parameters,
    // except those that the 'params' of the instruction have a key for: such a parameter takes the value of that
    // key, as it does for the route id.
    let path = needed.length > 0
      ? routePath
      : routePath.split('/').filter(segment => optionalParameterNames(segment).every(name => keys.includes(name))).join('/');
    if (above.isRoot) {
      path = `/${path}`;
    } else {
      for (let ctx = context; ctx !== above; ctx = ctx.parent!) path = `../${path}`;
    }
    // The route id alone opens the route in `near`, unless more than one route there has it: then it opens none.
    const alone = isRouteIdOfSeveralRoutes(near, id) ? '' : `Without the prefix, '${id}' opens the route in '${near.routeConfigContext._friendlyPath}'. `;
    advice = `${alone}To keep opening the route in '${aboveAt}', use a path${needed.length > 0 ? ' with the values in \'params\'' : ''} (${spell('path', path, false)}).`;
  }

  const router = context.container.get(IRouter);
  warnOnce(router, router._logger, getMessage(Events.instrRouteIdWithPrefix, id, component.value, advice));
}

/**
 * Development only (AUR3418): whether a lookup by the route id `id` among the routes of `ctx` fails because more
 * than one route there has that route id (AUR3406).
 *
 * That is told as the lookup tells it (`RouteConfigContext._findById`), from the routes as they are known, and
 * without the lookup itself, which throws for such a route id. Only a route id that somebody wrote counts: one that
 * nobody wrote, the first route path of its route, stands back behind it. And the routes of one component that all
 * have the route id which that component declares are one route with several route paths.
 */
function isRouteIdOfSeveralRoutes(ctx: IRouteContext, id: string): boolean {
  const written = knownRoutesOf(ctx.routeConfigContext).filter(x => x._idSource !== RouteIdSource.path && x.id === id);
  const [first] = written;
  return written.length > 1
    && !written.every(x => x instanceof RouteConfig && x._idSource === RouteIdSource.component && x.component === (first as RouteConfig).component);
}

// Shared by several messages: lists, the parameters of a route path, the forms of a spelling, a warning written once,
// the routing context that a call was given for, the prefix of a path that was resolved from the hosting component

/**
 * The items as a sentence lists them: 'a'; 'a' and 'b'; 'a', 'b', and 'c'. Each item is in single quotes unless
 * `quoted` is `false`.
 *
 * @internal
 */
export function andList(items: readonly string[], quoted: boolean = true): string {
  return joinList(items, 'and', quoted);
}

/**
 * `andList` with "or", for what a sentence denies: no key 'a' or 'b'.
 *
 * @internal
 */
export function orList(items: readonly string[], quoted: boolean = true): string {
  return joinList(items, 'or', quoted);
}

function joinList(items: readonly string[], word: string, quoted: boolean): string {
  const texts = quoted ? items.map(item => `'${item}'`) : items;
  const last = texts.length - 1;
  return last < 2 ? texts.join(` ${word} `) : `${texts.slice(0, last).join(', ')}, ${word} ${texts[last]}`;
}

/**
 * The names of the parameters of a route path that need a value: `:name` without the `?` of an optional parameter,
 * and `*name`. A name ends before a constraint (`{{...}}`), so it is `id` for `:id{{^\d+$}}`.
 *
 * A route path takes values where it has such a parameter. `list/:page?` takes none.
 *
 * @internal
 */
export function requiredParameters(routePath: string): string[] {
  const names: string[] = [];
  for (const segment of routePath.split('/')) {
    if (segment.startsWith('*')) {
      names.push(segment.slice(1));
    } else if (segment.startsWith(':') && !segment.endsWith('?')) {
      names.push(/^:([^?\s{}]+)/.exec(segment)?.[1] ?? segment.slice(1));
    }
  }
  return names;
}

/**
 * The names of the optional parameters of a route path: `:name?`. As for `requiredParameters`, a name ends before
 * a constraint, so it is `page` for `:page{{^\d+$}}?`.
 *
 * @internal
 */
export function optionalParameterNames(routePath: string): string[] {
  const names: string[] = [];
  for (const segment of routePath.split('/')) {
    if (segment.startsWith(':') && segment.endsWith('?')) {
      names.push(/^:([^?\s{}]+)/.exec(segment)?.[1] ?? segment.slice(1, -1));
    }
  }
  return names;
}

/**
 * How a message writes the values for parameters where it does not know them: an object with a key for each of the
 * `names`, and dots where the developer puts a value, such as `{ id: ... }`. Without a name it is `{}`.
 *
 * @internal
 */
export function placeholderValues(names: readonly string[]): string {
  return names.length === 0
    ? '{}'
    : `{ ${names.map(name => `${/^[A-Za-z_$][\w$]*$/.test(name) ? name : asSource(name)}: ...`).join(', ')} }`;
}

/**
 * How a message writes a route path as a path where its parameters have no value: without the segments of its
 * optional parameters, which leave no segment behind then (`list` for `list/:page?`).
 *
 * @internal
 */
export function withoutOptionalParameters(routePath: string): string {
  return routePath.split('/').filter(segment => !(segment.startsWith(':') && segment.endsWith('?'))).join('/');
}

/**
 * How a message writes a plain path for a template and for code, after the sentence that says what to do with it.
 * It has no parentheses and no period of its own: the sentence around it gives both.
 *
 * The template has the path as it is, and code has it as source writes it (`asSource`).
 *
 * @internal
 */
export function pathSpellings(path: string): string {
  return `load="${path}" in a template, ${asSource(path)} in code`;
}

/**
 * `pathSpellings` for a path that takes the values of its parameters from `params`: `values` is those values as a
 * message writes them, known (`describeValue`) or to be filled in (`placeholderValues`).
 *
 * @internal
 */
export function pathWithParamsSpellings(path: string, values: string): string {
  return `load="path: ${path}; params.bind: ${values}" in a template, { path: ${asSource(path)}, params: ${values} } in code`;
}

/**
 * How a message writes a route id in `route` for a template and for code, with `values` in `params` where the route
 * takes values (see `pathWithParamsSpellings`), after the sentence that says what to do with it.
 *
 * @internal
 */
export function routeSpellings(id: string, values: string | null = null): string {
  return values === null
    ? `load="route: ${id}" in a template, { route: ${asSource(id)} } in code`
    : `load="route: ${id}; params.bind: ${values}" in a template, { route: ${asSource(id)}, params: ${values} } in code`;
}

/**
 * How a message writes an instruction object, or an array of instructions, for a template and for code, after the
 * sentence that says what to do with it. `object` is what code writes, and a template binds that to the attribute
 * itself.
 *
 * That is the form for what the options of the attribute have no place for: the viewport of an instruction, and
 * several instructions.
 *
 * @internal
 */
export function objectSpellings(object: string): string {
  return `load.bind="${object}" in a template, ${object} in code`;
}

/**
 * Development only: a spelling as a message gives it. `both` has the forms for a template and for code, and `code`
 * the one for code alone.
 */
type Spelling = { readonly both: string; readonly code: string };

/** Development only: a plain path as a message spells it, and with `values` a path that takes them from `params`. */
function spellPath(path: string, values: string | null = null): Spelling {
  return values === null
    ? { both: pathSpellings(path), code: asSource(path) }
    : { both: pathWithParamsSpellings(path, values), code: `{ path: ${asSource(path)}, params: ${values} }` };
}

/** Development only: a route id in `route` as a message spells it, with `values` in `params` where it has any. */
function spellRoute(id: string, values: string | null = null): Spelling {
  return { both: routeSpellings(id, values), code: values === null ? `{ route: ${asSource(id)} }` : `{ route: ${asSource(id)}, params: ${values} }` };
}

/**
 * Development only: writes `message` as a warning with `logger`, unless the router has written the same message
 * before (`Router._said`).
 *
 * @internal
 */
export function warnOnce(router: IRouter, logger: ILogger, message: string): void {
  const said = router._said ??= new Set();
  if (said.has(message)) return;
  said.add(message);
  logger.warn(message);
}

/**
 * Development only: the routing context that a call was given for, for the note of what its caller wrote
 * (`ViewportInstructionTree._prefixes`). `option` is the `context` option of the call, and `asked` is the routing
 * context that was asked for the instructions.
 *
 * The option can be a routing context, or what names one for `RouteContext.resolve`: the view model or the
 * controller of a component, or an element of one. It is read here as that function reads it, but without the error
 * that the function logs and throws for anything else. A message counts from the note, so the note needs a routing
 * context. The call does not always need one: a path that starts with '/' selects the application root before the
 * option is resolved, and such a call succeeds with any option. So an option that names no routing context is no
 * error here, and the answer for it is `asked`.
 *
 * @internal
 */
export function findGivenContext(option: unknown, asked: IRouteContext): IRouteContext {
  if (option instanceof RouteContext) return option;
  try {
    const controller = option instanceof asked.container.get(IPlatform).Node
      ? CustomElement.for(option, { searchParents: true })
      : isCustomElementViewModel(option) ? option.$controller : isCustomElementController(option) ? option : void 0;
    return controller?.container.get(IRouteContext) ?? asked;
  } catch {
    return asked;
  }
}

/**
 * Development only: notes for the messages that the paths of a call were resolved from the component that hosts
 * the page which the call was given for (`contextToResolveFrom`). `prefixes` has what stood before the path of
 * each of the `instructions` (`ViewportInstructionTree._prefixes`).
 *
 * Each path of such a call is read one level above the page, as it is with `../` before it, so that becomes its
 * prefix in the note. A message that gives a path to write in the place of one of these paths puts that prefix
 * back. Without it, such a path would lead to its route only while it starts with a name, which moves it again:
 * the path to a route of a component further up starts with `../`, and the path to the route with the empty route
 * path names nothing.
 *
 * @internal
 */
export function noteResolvedFromHost(instructions: NavigationInstruction | readonly NavigationInstruction[], prefixes: string[]): void {
  (isArray(instructions) ? instructions : [instructions]).forEach((instruction, i) => {
    if (typeof instruction === 'string' || isPathInstruction(instruction)) prefixes[i] = '../';
  });
}
