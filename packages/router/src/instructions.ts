import {
  Constructable,
  emptyArray,
  emptyObject,
  IIndexable,
  ILogger,
  IModule,
  isObjectOrFunction,
  onResolve,
  onResolveAll,
  Writable,
} from '@aurelia/kernel';
import {
  ICustomElementViewModel,
  ICustomElementController,
  PartialCustomElementDefinition,
  isCustomElementViewModel,
  CustomElement,
  CustomElementDefinition
} from '@aurelia/runtime-html';

import { IRouteViewModel } from './component-agent';
import { RouteType } from './route';
import { type $RecognizedRoute, fillPath, IRouteContext, RouteContext, TargetRole, warnOfRouteOfParent } from './route-context';
import { createInvalidInstructionError, createPathPlaceError, expectType, getInstructionTarget, isPartialCustomElementDefinition, isPartialViewportInstruction, isPathInstruction, shallowEquals } from './validation';
import { INavigationOptions, NavigationOptions, type RouterOptions } from './options';
import { andList, describeValue, isPlainObject, mergeURLSearchParams } from './util';
import { Events, getMessage } from './events';
import { State } from './viewport-agent';
import { IUrlParser } from './url-parser';
import { RouteNode } from './route-tree';
import { IRouter, warnOnce } from './router';
import type { ManagedState } from './router-events';
import { RecognizedRoute } from '@aurelia/route-recognizer';

export const defaultViewportName = 'default';
export type RouteContextLike = IRouteContext | ICustomElementViewModel | ICustomElementController | HTMLElement;

/**
 * Either a `RouteableComponent`, a string (name) that can be resolved to one or a ViewportInstruction:
 * - `string`: a string representing the component name. Must be resolveable via DI from the context of the component relative to which the navigation occurs (specified in the `dependencies` array, `<import>`ed in the view, declared as an inline template, or registered globally)
 * - `IViewportInstruction`: a viewport instruction object.
 * - `RouteableComponent`: see `RouteableComponent`.
 *
 * NOTE: differs from `Routeable` only in having `IViewportInstruction` instead of `IChildRouteConfig`
 * (which in turn are quite similar, but do have a few minor but important differences that make them non-interchangeable)
 */
export type NavigationInstruction = string | IViewportInstruction | RouteableComponent | NavigationStrategy;

/**
 * A component type, instance of definition that can be navigated to:
 * - `RouteType`: a custom element class with optional static properties that specify routing-specific attributes.
 * - `Promise<IModule>`: a lazy loaded module, e.g. the return value of a dynamic import expression pointing to a file with a routeable component as the default export or the first named export.
 * - `PartialCustomElementDefinition`: either a complete `CustomElementDefinition` or a partial definition (e.g. an object literal with at least the `name` property)
 * - `IRouteViewModel`: an existing component instance.
 */
export type RouteableComponent = RouteType | (() => RouteType) | Promise<IModule> | CustomElementDefinition | IRouteViewModel;

export type Params = { [key: string]: string | undefined };

export type IExtendedViewportInstruction = IViewportInstruction & { readonly open?: number; readonly close?: number };

export type IRecognizedRouteInstruction = IExtendedViewportInstruction & { readonly recognizedRoute: $RecognizedRoute };

/**
 * What to navigate to, as an object. It has one of two shapes:
 *
 * - `{ route, params?, viewport?, children? }` names a route, by its id or by its component.
 * - `{ path, params?, viewport? }` holds a path.
 *
 * `component` is another name for `route`. So an object has exactly one of `route`, `component` and `path`. The type
 * does not say that: an object with none of them, or with more than one, is an error where it is used (AUR3400).
 */
export interface IViewportInstruction {
  /**
   * The route to load, named by its id or by its component.
   *
   * - `string`: the id of a route. That is the `id` that is written on the route or that its component declares; a route without one has its first path as its id.
   * - `RouteType`: a custom element class with optional static properties that specify routing-specific attributes.
   * - `PartialCustomElementDefinition`: either a complete `CustomElementDefinition` or a partial definition (e.g. an object literal with at least the `name` property)
   * - `IRouteViewModel`: an existing component instance.
   * - a function that returns the class, and a module that is to be imported (the promise of an `import()`), from which the class is taken.
   *
   * The route is looked up among the routes of the component that asks, then among those of each parent, nearest first,
   * and the navigation happens where it is found. What stands here is never read as a path, and no `fallback` answers
   * for it: an id or a component that names no route is an error. A path is given as a string, or under `path`.
   */
  readonly route?: string | RouteableComponent;
  /**
   * Another name for `route`. An instruction has one of the two.
   */
  readonly component?: string | RouteableComponent;
  /**
   * A path to load, in the place of `route`: `{ path, params?, viewport? }`.
   *
   * The path is read exactly like a path that is given as a string: it starts at the routes of the component that
   * asks unless a prefix (`/`, `../`) says otherwise, and can have a query and a fragment. As an object it can name
   * the viewport to go to, and it can stand in an array next to other instructions.
   *
   * With `params`, each segment of the path that is written like a parameter of the path of a route (`:name`,
   * `:name?`, `*name`) is replaced by the value of that name, escaped. A required parameter without a value is an
   * error, and what the path does not take of `params` goes to the query. Without `params` the path is taken as it
   * is written.
   *
   * A path that is only a query or only a fragment (`?page=2`, `#top`) keeps the page that is shown, as such a
   * string does. Its object names no viewport, and all of its `params` go to the query.
   */
  readonly path?: string;
  /**
   * The name of the viewport this component should be loaded into.
   */
  readonly viewport?: string | null;
  /**
   * The parameters to pass into the component, or the values for the parameters that a `path` names.
   *
   * Note that this is only important till a {@link $RecognizedRoute | recognized route} is created from the `component`.
   * After the recognized route is created, the 'recognized' parameters are included in that, and that's what is used when invoking the hook functions.
   * Thus, when creating a viewport-instruction directly with a recognized route, the parameters can be ignored.
   */
  readonly params?: Params | null;
  /**
   * The child routes to load underneath the context of this instruction's component.
   */
  readonly children?: readonly NavigationInstruction[];
  /**
   * Normally, when the recognized route is null, in the process of creating a route node, it will be attempted to recognize a configured route for the given `component`.
   * Therefore, when a recognized route is provided when creating the `ViewportInstruction`, the process of recognizing the `component` can be completely skipped.
   */
  readonly recognizedRoute: $RecognizedRoute | null;
}

_START_CONST_ENUM();
/**
 * How the text of a `ViewportInstruction` is resolved when its route node is created.
 *
 * The same text used to mean different things depending on the container it arrived in (a string, an array, an
 * object, a URL). The kind is decided once, where the instruction is created, and travels with the instruction and
 * with everything that is derived from it.
 *
 * @internal
 */
export const enum InstructionKind {
  /**
   * An object (`{ route }` or `{ component }`), a component type, definition or instance, and the `children` of such
   * an object. It names a route by its id or by its component, and is looked up as that and nothing else: its text
   * is never matched against a path, and no fallback answers for it.
   */
  route,
  /**
   * A string, and an object that holds a path (`{ path }`), also among the `children` of an object that names a
   * route. It is an address, so it is matched against the configured paths only and never against route ids.
   * What the matched route leaves of it is a path too.
   */
  path,
  /**
   * Text that keeps the lookup by route id and by path, because configurations rely on it.
   * In use for what the matched route leaves of a viewport's `default`, and for the segments of the instruction
   * syntax, which `LegacyUrlSyntax` reads from an address.
   */
  configuration,
  /**
   * The instruction that the router creates from a viewport's `default`. It resolves like `configuration`.
   * It is a kind of its own so that a component that merely fills a default can be told apart from one that was
   * navigated to, which the address needs to know. Only the instruction can carry that from one transition to the
   * next: a navigation that is rolled back rebuilds the route tree from instructions.
   */
  viewportDefault,
}
_END_CONST_ENUM();

/**
 * Reads the path of an instruction object (`{ path, params?, viewport? }`) as the address that it is, and returns
 * what is left of it for the instruction: the path, with the values for its parameters in it. `below` says that the
 * object stands below one that names a route, where a path starts at the routes of that route. `index` is the place
 * of the object in its call, or of the instruction that it is below: the error for a path that cannot start where
 * it is written says other things to the first instruction of a call than to a later one.
 */
type PathReader = (instruction: IViewportInstruction & { readonly path: string }, below: boolean, index: number) => string;

export class ViewportInstruction<TComponent extends ITypedNavigationInstruction_T = ITypedNavigationInstruction_Component> implements IExtendedViewportInstruction {
  /**
   * Development only: set on a path that came with values, as the path of an object that has `params`. The values
   * are in the path and in the query by then, so the instruction itself does not show that there were any.
   *
   * Whoever says what is wrong with the path can still say what became of them (AUR3413): where the path has no
   * parameter for them, they went to the query.
   *
   * @internal
   */
  public _hasParams?: boolean;

  private constructor(
    public readonly open: number,
    public readonly close: number,
    public readonly recognizedRoute: $RecognizedRoute | null,
    public readonly component: TComponent,
    public readonly viewport: string | null,
    public readonly params: Readonly<Params> | null,
    public readonly children: ViewportInstruction[],
    /** @internal */
    public readonly _kind: InstructionKind,
  ) { }

  public static create(instruction: NavigationInstruction | IExtendedViewportInstruction): ViewportInstruction {
    // A bare string is an address. Every other form names a route or a component.
    return ViewportInstruction._create(instruction, typeof instruction === 'string' ? InstructionKind.path : InstructionKind.route);
  }

  /** @internal */
  public static _create(instruction: NavigationInstruction | IExtendedViewportInstruction, kind: InstructionKind, readPath?: PathReader, below: boolean = false, index: number = 0): ViewportInstruction {
    if (instruction instanceof ViewportInstruction) return instruction as ViewportInstruction; // eslint is being really weird here

    // An object that holds a path is an address, like a string, also where it stands below an object that names a
    // route. Only whoever creates the instructions of a call can read it (`readPath`): a part of what its path says,
    // such as a query, is said about the navigation as a whole. Anywhere else such an object is no instruction.
    if (readPath !== void 0 && isPathInstruction(instruction)) {
      const path = new ViewportInstruction(0, 0, null, TypedNavigationInstruction.create(readPath(instruction, below, index)), instruction.viewport ?? null, null, [], InstructionKind.path);
      if (__DEV__ && Object.keys(instruction.params ?? emptyObject).length > 0) path._hasParams = true;
      return path;
    }

    if (isPartialViewportInstruction(instruction)) {
      const component = TypedNavigationInstruction.create(getInstructionTarget(instruction));
      // A child is resolved like its parent. In particular, a string under an object is not an address.
      const children = instruction.children?.map(child => ViewportInstruction._create(child, kind, readPath, true, index)) ?? [];

      return new ViewportInstruction(
        instruction.open ?? 0,
        instruction.close ?? 0,
        instruction.recognizedRoute ?? null,
        component as ITypedNavigationInstruction_Component,
        instruction.viewport ?? null,
        // The instruction keeps the parameters as they are now. The object that holds them is the caller's own:
        // it stays as it is, and can be changed for the next call.
        instruction.params == null ? null : Object.freeze({ ...instruction.params }),
        children,
        kind,
      );
    }

    const typedInstruction = TypedNavigationInstruction.create(instruction) as ITypedNavigationInstruction_Component;
    return new ViewportInstruction(0, 0, null, typedInstruction, null, null, [], kind);
  }

  public contains(other: ViewportInstruction): boolean {
    const thisChildren = this.children;
    const otherChildren = other.children;
    if (thisChildren.length < otherChildren.length) {
      return false;
    }

    if (!this.component.equals(other.component)) return false;
    // if either of the viewports are not set then ignore
    const vp = this.viewport ?? null;
    const otherVp = other.viewport ?? null;
    if (vp !== null && otherVp !== null && vp !== otherVp) return false;

    for (let i = 0, ii = otherChildren.length; i < ii; ++i) {
      if (!thisChildren[i].contains(otherChildren[i])) {
        return false;
      }
    }

    return true;
  }

  public equals(other: ViewportInstruction): boolean {
    const thisChildren = this.children;
    const otherChildren = other.children;
    if (thisChildren.length !== otherChildren.length) {
      return false;
    }

    if (
      !this.component.equals(other.component) ||
      this.viewport !== other.viewport ||
      !shallowEquals(this.params, other.params)
    ) {
      return false;
    }

    for (let i = 0, ii = thisChildren.length; i < ii; ++i) {
      if (!thisChildren[i].equals(otherChildren[i])) {
        return false;
      }
    }

    return true;
  }

  /** @internal */
  public _clone(): this {
    return new ViewportInstruction(
      this.open,
      this.close,
      this.recognizedRoute,
      this.component._clone(),
      this.viewport,
      this.params,
      [...this.children],
      this._kind,
    ) as this;
  }

  /**
   * This instruction as a new call takes it, with what is below it.
   *
   * An instruction that the router handed out, as those of a finished navigation are, has the route that it was
   * resolved to, and that is a route of the context in which that navigation found it. A new call resolves the
   * instruction again, from its own context and as what the instruction is. So the copy has no route. Text that is
   * a path stays that path. What named a route names it again: by the id of that route, with the parameters that
   * its path took.
   *
   * @internal
   */
  public _asTarget(): ViewportInstruction {
    const route = this._kind === InstructionKind.route ? this.recognizedRoute?.route : void 0;
    const handler = route?.endpoint.route.handler;
    // A route whose component is still on its way as a module is known to its recognizer by that promise, which
    // has no id. The instruction keeps its text then.
    const hasId = handler !== void 0 && !(handler instanceof Promise);
    return new ViewportInstruction(
      this.open,
      this.close,
      null,
      (hasId ? TypedNavigationInstruction.create(handler.id) : this.component._clone()) as ITypedNavigationInstruction_Component,
      this.viewport,
      hasId ? route!.params : this.params,
      this.children.map(x => x._asTarget()),
      this._kind,
    );
  }

  /**
   * Writes this instruction as a path: the path of its route and, with `recursive`, behind a `/` the path of what
   * is below it. An instruction has the names of viewports at most, not the viewports themselves, so of several
   * children it writes the first that has text.
   *
   * This is not always the address of the navigation that an instruction was taken from. The address is written
   * for the whole tree of that navigation (`ViewportInstructionTree.toPath` and `toUrl`), where the viewports are
   * known, and of several children it can carry another one than the first.
   */
  public toUrlComponent(recursive: boolean = true): string {
    // The text is a path and nothing else. The viewport, `open` and `close`, and parameters that no route pattern
    // took stay on the instruction, for whatever compares instructions or loads them again, and are not written.
    const thisPart = this.recognizedRoute?.route.path ?? this.component.toUrlComponent();
    const childPart = recursive ? writeOne(this.children) : '';
    return thisPart.length > 0
      ? childPart.length > 0
        ? `${thisPart}/${childPart}`
        : thisPart
      : childPart;
  }

  // Should not be adjust for DEV as it is also used of logging in production build.
  public toString(): string {
    const component = `c:${this.component}`;
    const viewport = this.viewport === null || this.viewport.length === 0 ? '' : `viewport:${this.viewport}`;
    const children = this.children.length === 0 ? '' : `children:[${this.children.map(String).join(',')}]`;
    const props = [component, viewport, children].filter(Boolean).join(',');
    return `VPI(${props})`;
  }
}

/**
 * Writes the path for the instructions of one routing context. A path has room for one route there. Instructions
 * have not been placed in viewports, so nothing can choose among them: the first that has text is written.
 * Where a navigation has placed them, the route tree chooses, and writes the path itself
 * (`ViewportInstructionTree._path`).
 */
function writeOne(instructions: readonly ViewportInstruction[]): string {
  for (const instruction of instructions) {
    const text = instruction.toUrlComponent();
    if (text.length > 0) return text;
  }
  return '';
}

/**
 * Development only (AUR3411): what the path that was written for these instructions leaves out of them, and what
 * to do about it, or `null` when it leaves out nothing. `legacy` says who wrote the path: `writeOne`, or the legacy
 * syntax, which writes every instruction. `path` is the whole path that was written.
 *
 * This is about instructions that someone asked a path for: a link for its href, an application for a generated
 * path. What the URL of a navigation leaves out is on screen, and the router reports that once for the
 * navigation (AUR3407).
 */
function describeUnwritten(instructions: readonly ViewportInstruction[], legacy: boolean, path: string): string | null {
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
    // legacy syntax writes the parameters back that it read itself (the `configuration` kind), as a parameter list.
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
    // A plain path has nothing of the instructions behind this one. The legacy syntax has them, so look at them too.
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

/**
 * Development only: what a caller wrote before the paths of its instructions to select a routing context
 * (`ViewportInstructionTree._prefixes`).
 *
 * @internal
 */
export interface IWrittenPrefixes {
  /**
   * The routing context that the instructions were given for, before a prefix, or a first instruction that names a
   * route of a parent, selected another one.
   */
  readonly context: IRouteContext;
  /** For each instruction, what stood before its path: `/`, a run of `../`, or nothing. */
  readonly prefixes: readonly string[];
  /**
   * The path whose run of `../` the router followed to select the routing context, as it was written, or `null`
   * where no path had such a run.
   */
  readonly followedPath: string | null;
  /** What that run left of the path. */
  readonly followedRest: string;
}

export class ViewportInstructionTree {
  /**
   * The state of the history entry that belongs to these instructions: what the router wrote for them, or the state
   * of another entry of the same routes that the browser went to afterwards.
   * When a later navigation fails and the router restores these instructions, their entry gets this state back.
   * It stays with the instructions, because the router can also fall back to instructions that were never on
   * screen, such as those of a request that a guard cancelled, and those must not get the state of another page.
   *
   * @internal
   */
  public _entryState?: ManagedState;

  /**
   * The path of the address, for the instructions that a navigation ended with. It is written once, when their
   * route tree is finalized (`RouteTree._finalizeInstructions`): which of several siblings a plain path carries
   * depends on the viewports that show them, and so does where the legacy syntax has to name a viewport. The
   * viewports are known there and then only.
   * The path stays with this tree, and the instructions hold nothing of what was decided for it. So an instruction
   * that an application passes on to another navigation, a link or a path generation is written there as authored.
   *
   * @internal
   */
  public _path?: string;

  /**
   * The plain reading of an address, on the instructions that `LegacyUrlSyntax` read from the same address.
   * The two belong together. An address means what the legacy syntax makes of it only where that resolves to routes
   * and viewports; where it does not, the router navigates to the plain reading (`Router._readPlainly`). And what
   * is compared with the text of an address is the plain reading, which has that text.
   *
   * @internal
   */
  public _plain?: ViewportInstructionTree;

  /**
   * Set on the instructions of a string that is only a query (`?page=2`) or only a fragment (`#top`), as its author
   * wrote it (`RouteContext.createViewportInstructions`). Such a string names no route. It stands for the page that
   * is shown when it is navigated to, whichever component asks, with a part of the address of that page replaced:
   * `replacesQuery` says whether that is the query, and the fragment with it, or the fragment alone.
   *
   * So these instructions have no children, and nothing writes to them: a link hands the same ones to every click.
   * Whoever navigates to them, or writes them as a path, has the router read the page in at that moment
   * (`Router._withPage`). What comes of that are the instructions of the page, which do not have this mark: they
   * lead to that page, whatever is shown when they are loaded.
   *
   * `hasHistoryStrategy` says whether the caller chose the history strategy of the options. Where it did not, a
   * navigation that leaves the address as it is adds no entry to the history.
   *
   * @internal
   */
  public _keepsPage?: { readonly replacesQuery: boolean; readonly hasHistoryStrategy: boolean };

  /**
   * Whether these instructions are a reading of an address that the browser supplied: at startup, and when the
   * browser went to another entry of its history. `Router._enqueueAddress` sets it on the plain reading of the
   * address and on what the legacy syntax made of it, so the instructions of the navigation have it whichever
   * reading it runs with.
   *
   * The mark says where the instructions came from, for whoever has to tell an address from what an application
   * wrote. It is not what keeps an address from being read as a string that keeps the page (`_keepsPage`): an
   * address is never created as such a string. `/?page=1` at an application that is deployed at `/` is the start
   * page with that query.
   *
   * @internal
   */
  public _isAddress?: boolean;

  /**
   * Development only: what the caller wrote before the paths of these instructions to select a routing context
   * (`RouteContext.createViewportInstructions`). That is taken off before a path is read, so the instructions
   * themselves do not show that it was there.
   *
   * A message can still say what became of it. Where a path with parent prefixes (`../`) started at the root, there
   * was no parent to select, and the prefixes had no effect (`Router.load`). And a message that gives a path to
   * write in the place of one of these paths spells it from where its author wrote it: with the prefix again, and
   * counted from the routing context that the instructions were given for.
   *
   * @internal
   */
  public _prefixes?: IWrittenPrefixes;

  public constructor(
    public readonly options: NavigationOptions,
    public readonly isAbsolute: boolean,
    public readonly children: ViewportInstruction[],
    public readonly queryParams: Readonly<URLSearchParams>,
    public readonly fragment: string | null,
  ) {
    Object.freeze(queryParams);
  }

  public static create(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[],
    routerOptions: RouterOptions,
    options: INavigationOptions | NavigationOptions | null,
    rootCtx: IRouteContext | null,
    parentRoutePath: string | null,
  ): ViewportInstructionTree;
  public static create(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[],
    routerOptions: RouterOptions,
    options: INavigationOptions | NavigationOptions | null,
    rootCtx: IRouteContext | null,
    parentRoutePath: string | null,
    traverseChildren: boolean,
    resolveLazyRoutes?: boolean,
  ): ViewportInstructionTree | Promise<ViewportInstructionTree>;
  /**
   * With `isCall`, which says that the instructions are created for a call of `load`, or for what a `canLoad` hook
   * returned (`warnOfKeysNotRead`).
   *
   * @internal
   */
  public static create(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[],
    routerOptions: RouterOptions,
    options: INavigationOptions | NavigationOptions | null,
    rootCtx: IRouteContext | null,
    parentRoutePath: string | null,
    traverseChildren: boolean | undefined,
    resolveLazyRoutes: boolean | undefined,
    isCall: boolean,
  ): ViewportInstructionTree | Promise<ViewportInstructionTree>;
  public static create(
    instructionOrInstructions: NavigationInstruction | readonly NavigationInstruction[],
    routerOptions: RouterOptions,
    options: INavigationOptions | NavigationOptions | null,
    rootCtx: IRouteContext | null,
    parentRoutePath: string | null,
    traverseChildren?: boolean,
    resolveLazyRoutes: boolean = traverseChildren === true,
    isCall: boolean = false,
  ): ViewportInstructionTree | Promise<ViewportInstructionTree> {
    options = options instanceof NavigationOptions ? options : NavigationOptions.create(routerOptions, options ?? emptyObject);

    let context = options.context as RouteContext;
    if (!(context instanceof RouteContext) && rootCtx != null) {
      context = (options as Writable<NavigationOptions>).context = RouteContext.resolve(rootCtx, context);
    }
    const hasContext = context != null;

    // What the paths that are read as addresses say about the navigation as a whole: whether it starts at the
    // root, and its query and its fragment. A scalar string is such a path, and so is the path of every object that
    // holds one.
    const address = { isAbsolute: false, query: new URLSearchParams(), fragment: null as string | null };
    /**
     * Reads a path as the address that it is, and returns what is left of it for its instruction. `below` says
     * that the path stands below a route of the same call, and `isLater` that it is not the first instruction of
     * that call.
     */
    const readAddress = (text: string, below: boolean, isLater: boolean): string => {
      // A string is an application path. Apart from the `?` and `#` that the URL parser takes off, only `/` has a
      // meaning in it: `+ @ ( ) ! , ; ' ~ & =` are ordinary characters, as they are in the address bar. The whole
      // path stays in one instruction; route recognition splits it into the matched route and the rest.
      // The URL parser has to stay in front: in hash mode it is what reads `x#/y` as the path `/y`.
      const url = routerOptions._urlParser.parse(text);
      let path = url.path;
      const isAbsolute = path.startsWith('/');
      // Below a route, a path starts at the routes of that route. Nothing in it selects another context.
      if (isAbsolute && below) throw createPathPlaceError(text, 'below-route');
      if (isAbsolute) path = path.slice(1);
      if (path.includes('.')) {
        // Remove `.` and `..` segments here, by text, as a browser does for the path of an address (but not for a
        // hash). Left in, a `..` is only met after the segments in front of it have become route nodes, and moving
        // up from there tears down the branch that is being built (AUR3352).
        // A `..` with nothing in front of it is dropped at the application root, where nothing is above. In any
        // other context it would have to select the parent context, which only a leading `../` does, before the
        // string gets here. What is left over is a mistake in the string and is not guessed away.
        const atRoot = !below && (isAbsolute || !hasContext || context.isRoot);
        const segments: string[] = [];
        for (const segment of path.split('/')) {
          if (segment === '..') {
            if (segments.length === 0 && !atRoot) {
              if (below) throw createPathPlaceError(text, 'below-route');
              // The error names the routing context that the path starts at. A later instruction starts where the
              // first one does, and where the first names a route or a component, that is the routing context in
              // which its route is found: it is not looked up yet, so none is named.
              const first = instructionOrInstructions instanceof Array ? instructionOrInstructions[0] : instructionOrInstructions;
              const startIsKnown = !isLater || (first instanceof ViewportInstruction ? first._kind !== InstructionKind.route : typeof first === 'string' || isPathInstruction(first));
              throw createPathPlaceError(text, 'above-start', startIsKnown ? context.routeConfigContext._friendlyPath : null, isLater);
            }
            segments.pop();
          } else if (segment !== '.') {
            segments.push(segment);
          }
        }
        path = segments.join('/');
      }
      address.isAbsolute ||= isAbsolute;
      for (const [key, value] of url.query) address.query.append(key, value);
      address.fragment ??= url.fragment;
      return path;
    };

    if (typeof instructionOrInstructions === 'string') {
      const path = readAddress(instructionOrInstructions, false, false);
      return new ViewportInstructionTree(
        options as NavigationOptions,
        address.isAbsolute,
        [ViewportInstruction.create(path)],
        mergeURLSearchParams(address.query, (options as NavigationOptions).queryParams, false),
        address.fragment ?? (options as NavigationOptions).fragment,
      );
    }

    // The parameters of the objects with a path that no segment of their path takes. They go to the query.
    const rest: Params[] = [];
    // An object that holds a path is read exactly like the string, wherever it stands. With `params` (the key,
    // whatever its value) the segments of its path that name a parameter take their values. Without it the path
    // is as literal as the string is.
    const readPath: PathReader = (instruction, below, index) => {
      if (!Object.prototype.hasOwnProperty.call(instruction, 'params')) return readAddress(instruction.path, below, index > 0);
      const { path, query } = fillPath(instruction.path, instruction.params ?? emptyObject, text => readAddress(text, below, index > 0), routerOptions._legacyUrlSyntax);
      rest.push(query);
      return path;
    };

    // A string in an array is a path as well. It is taken as it stands: unlike a scalar string, and
    // unlike an object with a path, it is not split into path, query and fragment, and its dot segments stay.
    // Everything else names a route or a component.
    // An instruction that the router handed out earlier is resolved again here, as what it is (`_asTarget`).
    const instructions = (instructionOrInstructions instanceof Array ? instructionOrInstructions : [instructionOrInstructions])
      .map((x, i) => x instanceof ViewportInstruction ? x._asTarget() : ViewportInstruction._create(x, typeof x === 'string' ? InstructionKind.path : InstructionKind.route, readPath, false, i));
    // Two things fail nowhere and can still be a mistake, and a development build says them: here what an object has
    // under a key that is not read (AUR3417), and below a route that is found further up than its author may have
    // meant (AUR3416). Both are said to a caller that waits for its instructions: a call, a link that gets a value,
    // a path generator, a guard. Whoever asks at once is told nothing: that is how `Router.isActive` asks, again and
    // again, and how a link is looked up once more after a navigation.
    if (__DEV__ && resolveLazyRoutes && hasContext) warnOfKeysNotRead(instructionOrInstructions, context, isCall);
    // The query of a path stands in front of the `queryParams` option, as it does for a string, and the option is
    // taken as it is for a string: a value that is not set is left out.
    const query = mergeURLSearchParams(address.query, (options as NavigationOptions).queryParams, false);
    const generating = traverseChildren === true;

    return onResolve(
      // The first target selects the context for all targets of a call. A path has done so with its prefix, before
      // it got here. What names a route or a component is looked up from the given context upward, and the context
      // in which it is found is the one.
      hasContext && instructions.length > 0 && instructions[0]._kind === InstructionKind.route
        ? context._locateRoute(instructions[0], parentRoutePath, generating, resolveLazyRoutes)
        : null,
      located => {
        let anchor = context;
        if (located !== null) {
          // A route of a parent can be another route than the one that was meant (AUR3416, see above).
          if (__DEV__ && resolveLazyRoutes && located.context !== context) warnOfRouteOfParent(instructions[0], context, located);
          instructions[0] = located.result.vi;
          mergeURLSearchParams(query, located.result.query, false);
          if (located.context !== context) {
            // These instructions get options of their own for it. The given ones can be the caller's, which stay
            // as they are, so that the next call with them starts at the same component again.
            options = NavigationOptions.create(routerOptions, { ...options, context: anchor = located.context });
          }
        }
        return onResolve(
          // A later target is looked up in that one context, and not above it.
          onResolveAll(...instructions.map((instruction, i) => !hasContext || i === 0 || instruction._kind !== InstructionKind.route
            ? void 0
            : onResolve(
              anchor._resolveInstruction(instruction, anchor === context ? parentRoutePath : null, generating, resolveLazyRoutes, TargetRole.later),
              result => {
                // Without a result the instruction stays as it is, for the navigation to look up (`createAndAppendNodes`).
                if (result === null) return;
                instructions[i] = result.vi;
                mergeURLSearchParams(query, result.query, false);
              }
            )
          )),
          () => {
            // What a path does not take stands behind what the routes that are named do not take.
            for (const params of rest) mergeURLSearchParams(query, params, false);
            return new ViewportInstructionTree(options as NavigationOptions, address.isAbsolute, instructions, query, address.fragment ?? (options as NavigationOptions).fragment);
          },
        );
      }
    );
  }

  public equals(other: ViewportInstructionTree): boolean {
    const thisChildren = this.children;
    const otherChildren = other.children;
    if (thisChildren.length !== otherChildren.length) {
      return false;
    }

    for (let i = 0, ii = thisChildren.length; i < ii; ++i) {
      if (!thisChildren[i].equals(otherChildren[i])) {
        return false;
      }
    }

    return true;
  }

  public toUrl(isFinalInstruction: boolean, parser: IUrlParser, isRooted: boolean): string {
    return this._toUrl(isFinalInstruction, parser, isRooted, false);
  }

  /**
   * `toUrl`, with `isRefresh` for whoever writes the same instructions again when a navigation has ended, as a link
   * does. That changes two things. The instructions are written for the page that this navigation ended with, also
   * where the next one is under way already. And nothing is said about what their path leaves out of them
   * (AUR3411): that was said when they were written first.
   *
   * @internal
   */
  public _toUrl(isFinalInstruction: boolean, parser: IUrlParser, isRooted: boolean, isRefresh: boolean): string {
    // The instructions of the routes above the context of these instructions, outermost first.
    const parents: ViewportInstruction[] = [];

    if (!isFinalInstruction) {
      let ctx: IRouteContext | null = this.options.context as IRouteContext | null;
      if (ctx != null && !(ctx instanceof RouteContext)) throw new Error('Invalid operation; incompatible navigation context.');

      while (ctx != null && !ctx.routeConfigContext.isRoot) {
        const vpa = ctx.vpa;
        // A viewport that is in a navigation has two pages: the one that the last navigation ended with, and the
        // one that is coming. A link that is bound in the page that is coming is written with that page.
        // Instructions that are written again when a navigation has ended are written with the page that it ended
        // with, also where the next navigation is under way: whoever was told of the end earlier can have started
        // that one. A viewport that shows nothing has no page to write them with.
        const node = isRefresh
          ? vpa._currState === State.currIsEmpty ? null : vpa._currNode
          : vpa._currState === State.currIsActive ? vpa._currNode : vpa._nextNode;
        if (node == null) throw new Error('Invalid operation; nodes of the viewport agent are not set.');

        parents.unshift(node.instruction!);
        ctx = ctx.parent;
      }
    }

    return parser.stringify(this._toPath(parents, isRefresh), this.queryParams, this.fragment, isRooted);
  }

  public toPath(): string {
    return this._toPath(emptyArray);
  }

  /**
   * The path of these instructions, behind the paths of the routes of `parents`: the instructions of the routes
   * above their context, outermost first, or none where the path stands by itself. With `isRefresh`, nothing is said
   * about what the path leaves out of the instructions (`_toUrl`).
   *
   * @internal
   */
  public _toPath(parents: readonly ViewportInstruction[], isRefresh: boolean = false): string {
    let path = this._path;
    if (path === void 0) {
      // Instructions without a route context were not created by a router: there is no legacy syntax to ask for,
      // and no logger to reach.
      const ctx = this.options.context instanceof RouteContext ? this.options.context : null;
      const syntax = ctx?.options._legacyUrlSyntax ?? null;
      // These are the instructions of a link or of a path generation. A text among them that has no route was
      // not looked up, and is written as its author gave it.
      path = syntax === null ? writeOne(this.children) : syntax._write(this.children, parents, false);
      if (__DEV__ && ctx !== null && !isRefresh) {
        // The instructions of a link or of a path generation can ask for more than a path can say, and the path is
        // all that their caller gets.
        // The same instructions can be in every row of a list, and a path can be generated every time that a
        // template is rendered, so each text is written once.
        const unwritten = describeUnwritten(this.children, syntax !== null, path);
        if (unwritten !== null) warnOnce(ctx.container.get(IRouter), ctx.container.get(ILogger).scopeTo('ViewportInstructionTree'), getMessage(Events.instrInstructionsNotInPath, path, unwritten));
      }
      // The legacy syntax has written the routes of the parents as well. They and the instructions are one
      // expression there: behind a route, several instructions stand in parentheses.
      if (syntax !== null) return path;
    }
    // Without parents the path stands by itself.
    if (parents.length === 0) return path;

    // Of a parent, the path of its route alone is written, as the address has it. The text of its instruction can
    // have more: with `useEagerLoading` a path is recognized as a whole, and the instruction of its first route
    // keeps all of it.
    // A slash stands between two parts that have text, as in an address. A route with the empty path has none, and
    // neither have instructions that lead to the route of the last parent itself.
    return [...parents.map(x => x.toUrlComponent(false)), path].filter(part => part.length > 0).join('/');
  }

  // Should not be adjust for DEV as it is also used of logging in production build.
  public toString(): string {
    return `[${this.children.map(String).join(',')}]`;
  }
}

type NavigationStrategyComponent = string | RouteType | Promise<IModule> | CustomElementDefinition;
export class NavigationStrategy {
  public constructor(
    /** @internal */ public readonly getComponent: (viewportInstruction: IViewportInstruction, ctx: IRouteContext, node: RouteNode, route: RecognizedRoute<unknown>) => NavigationStrategyComponent,
  ) { }
}

_START_CONST_ENUM();
/**
 * @internal
 */
export const enum NavigationInstructionType {
  string,
  ViewportInstruction,
  CustomElementDefinition,
  Promise,
  IRouteViewModel,
  NavigationStrategy,
}
_END_CONST_ENUM();

export interface ITypedNavigationInstruction<
  TInstruction extends NavigationInstruction,
  TType extends NavigationInstructionType
> {
  readonly type: TType;
  readonly value: TInstruction;
  equals(other: ITypedNavigationInstruction_T): boolean;
  toUrlComponent(): string;
  _clone(): this;
}
export interface ITypedNavigationInstruction_string extends ITypedNavigationInstruction<string, NavigationInstructionType.string> { }
export interface ITypedNavigationInstruction_ViewportInstruction extends ITypedNavigationInstruction<ViewportInstruction, NavigationInstructionType.ViewportInstruction> { }
export interface ITypedNavigationInstruction_CustomElementDefinition extends ITypedNavigationInstruction<CustomElementDefinition, NavigationInstructionType.CustomElementDefinition> { }
export interface ITypedNavigationInstruction_Promise extends ITypedNavigationInstruction<Promise<IModule>, NavigationInstructionType.Promise> { }
export interface ITypedNavigationInstruction_IRouteViewModel extends ITypedNavigationInstruction<IRouteViewModel, NavigationInstructionType.IRouteViewModel> { }
export interface ITypedNavigationInstruction_NavigationStrategy extends ITypedNavigationInstruction<NavigationStrategy, NavigationInstructionType.NavigationStrategy> { }

export type ITypedNavigationInstruction_T = (
  ITypedNavigationInstruction_Component |
  ITypedNavigationInstruction_ViewportInstruction |
  ITypedNavigationInstruction_NavigationStrategy
);

export type ITypedNavigationInstruction_Component = (
  ITypedNavigationInstruction_ResolvedComponent |
  ITypedNavigationInstruction_Promise
);

export type ITypedNavigationInstruction_ResolvedComponent = (
  ITypedNavigationInstruction_string |
  ITypedNavigationInstruction_CustomElementDefinition |
  ITypedNavigationInstruction_IRouteViewModel
);

export class TypedNavigationInstruction<TInstruction extends NavigationInstruction, TType extends NavigationInstructionType> implements ITypedNavigationInstruction<TInstruction, TType> {
  private constructor(
    public readonly type: TType,
    public readonly value: TInstruction,
  ) { }

  public static create(instruction: string): ITypedNavigationInstruction_string;
  public static create(instruction: IViewportInstruction): ITypedNavigationInstruction_ViewportInstruction;
  public static create(instruction: RouteType | PartialCustomElementDefinition): ITypedNavigationInstruction_CustomElementDefinition;
  public static create(instruction: Promise<IModule>): ITypedNavigationInstruction_Promise;
  public static create(instruction: IRouteViewModel): ITypedNavigationInstruction_IRouteViewModel;
  public static create(instruction: Exclude<NavigationInstruction, IViewportInstruction>): Exclude<ITypedNavigationInstruction_T, ITypedNavigationInstruction_ViewportInstruction>;
  public static create(instruction: NavigationInstruction): ITypedNavigationInstruction_T;
  public static create(instruction: NavigationInstruction): ITypedNavigationInstruction_T {
    if (instruction instanceof TypedNavigationInstruction) {
      return instruction;
    }

    if (typeof instruction === 'string') return new TypedNavigationInstruction(NavigationInstructionType.string, instruction);
    // Typings prevent this from happening, but guard it anyway due to `as any` and the sorts being a thing in userland code and tests.
    if (!isObjectOrFunction(instruction)) expectType('function/class or object', '', instruction);
    if (instruction instanceof NavigationStrategy) return new TypedNavigationInstruction(NavigationInstructionType.NavigationStrategy, instruction);
    if (typeof instruction === 'function') {
      if (CustomElement.isType(instruction as Constructable)) {
        // This is the class itself
        // CustomElement.getDefinition will throw if the type is not a custom element
        const definition = CustomElement.getDefinition(instruction as Constructable);
        return new TypedNavigationInstruction(NavigationInstructionType.CustomElementDefinition, definition);
      } else {
        return TypedNavigationInstruction.create((instruction as () => NavigationInstruction)());
      }
    }
    if (instruction instanceof Promise) return new TypedNavigationInstruction(NavigationInstructionType.Promise, instruction);
    if (isPartialViewportInstruction(instruction)) {
      const viewportInstruction = ViewportInstruction.create(instruction);
      return new TypedNavigationInstruction(NavigationInstructionType.ViewportInstruction, viewportInstruction);
    }
    if (isCustomElementViewModel(instruction)) return new TypedNavigationInstruction(NavigationInstructionType.IRouteViewModel, instruction);
    // We might have gotten a complete definition. In that case use it as-is.
    if (instruction instanceof CustomElementDefinition) return new TypedNavigationInstruction(NavigationInstructionType.CustomElementDefinition, instruction);

    // If we have a partial definition, create a complete definition from it.
    // Use-case:
    // import * as component from './conventional-html-only-component.html';
    // @route({
    //   routes: [
    //     {
    //       path: 'path',
    //       component,
    //     },
    //   ],
    // })
    if (isPartialCustomElementDefinition(instruction)) {
      const definition = CustomElementDefinition.create(instruction);
      CustomElement.define(definition);
      return new TypedNavigationInstruction(NavigationInstructionType.CustomElementDefinition, definition);
    }

    // An object that is none of the things that an instruction can be. An array is such an object where it is in
    // the place of one instruction, as an element of an array or as a child: only what a call or a link is given
    // can be an array, of instructions. And where the object has a path, nothing read it as one: only a call or a
    // link reads an object with a path.
    const path: unknown = instruction.path;
    throw createInvalidInstructionError(instruction, instruction instanceof Array ? 'array' : typeof path === 'string' ? 'path-not-read' : path != null ? 'path-type' : 'neither');
  }

  public equals(this: ITypedNavigationInstruction_T, other: ITypedNavigationInstruction_T): boolean {
    switch (this.type) {
      case NavigationInstructionType.NavigationStrategy:
      case NavigationInstructionType.CustomElementDefinition:
      case NavigationInstructionType.IRouteViewModel:
      case NavigationInstructionType.Promise:
      case NavigationInstructionType.string:
        return this.type === other.type && this.value === other.value;
      case NavigationInstructionType.ViewportInstruction:
        return this.type === other.type && this.value.equals(other.value);
    }
  }

  /** @internal */
  public _clone(): this {
    return new TypedNavigationInstruction(
      this.type,
      this.value
    ) as this;
  }

  public toUrlComponent(this: ITypedNavigationInstruction_T): string {
    switch (this.type) {
      case NavigationInstructionType.CustomElementDefinition:
        return this.value.name;
      case NavigationInstructionType.IRouteViewModel:
      case NavigationInstructionType.Promise:
      case NavigationInstructionType.NavigationStrategy:
        throw new Error(getMessage(Events.instrInvalidUrlComponentOperation, this.type));
      case NavigationInstructionType.ViewportInstruction:
        return this.value.toUrlComponent();
      case NavigationInstructionType.string:
        return this.value;
    }
  }

  // Should not be adjust for DEV as it is also used of logging in production build.
  public toString(this: ITypedNavigationInstruction_T): string {
    switch (this.type) {
      case NavigationInstructionType.CustomElementDefinition:
        return `CEDef(name:'${this.value.name}')`;
      case NavigationInstructionType.NavigationStrategy:
        return `NS`;
      case NavigationInstructionType.Promise:
        return `Promise`;
      case NavigationInstructionType.IRouteViewModel:
        return `VM(name:'${CustomElement.getDefinition(this.value.constructor as Constructable).name}')`;
      case NavigationInstructionType.ViewportInstruction:
        return this.value.toString();
      case NavigationInstructionType.string:
        return `'${this.value}'`;
    }
  }
}
