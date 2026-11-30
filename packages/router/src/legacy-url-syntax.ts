import { IContainer, IRegistry, Registration } from '@aurelia/kernel';

import { InstructionKind, ViewportInstruction, ViewportInstructionTree, defaultViewportName } from './instructions';
import { ILegacyUrlSyntax } from './options';
import { RouteExpression } from './route-expression';
import { pathUrlParser } from './url-parser';

/**
 * Percent-encodes the characters of a path that the syntax reads as more than text: every one that ends a name in
 * its grammar, apart from the `/` between the segments. `encodeURIComponent` leaves five of them as they are:
 * `! ' ( ) ~`.
 */
function escapeSyntax(text: string): string {
  return text.replace(/[+()@!=,&'~;]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * Writes `path`, a path whose parameters have their values, with those values as the syntax reads them back.
 * `pattern` is the path with the names of its parameters where `path` has the values: the path of a route as it is
 * configured, or the path of an instruction object that names its parameters (`ILegacyUrlSyntax._writePath`).
 */
function writePath(pattern: string, path: string): string {
  // In such a path, what is not fixed text is the value of a parameter, and such a value can have any character:
  // `encodeURIComponent` leaves some in a value that was given by itself, and a value that came in with a plain
  // path is as it was typed. Percent-encoded, it is read back as the same value.
  // Fixed text has to stay as the route has it: percent-encoded, it would no longer match the route. So a path
  // that has one of these characters in its fixed text is written as it stands, values included. For the syntax
  // such a path is no expression, or an expression of something else. The address is opened as the plain path that
  // it is unless that something else is there: where the application also has the routes and viewports that the
  // syntax reads in the path, those are opened, and the address does not lead back to the route.
  return pattern.split('/').some(segment => !/^[:*]/.test(segment) && escapeSyntax(segment) !== segment)
    ? path
    : escapeSyntax(path);
}

/**
 * The path of the route of `instruction`, with the values of its parameters as the syntax reads them back.
 * `resolved` says whether the instruction was looked up among the routes (`ILegacyUrlSyntax._write`).
 */
function writeRoute(instruction: ViewportInstruction, resolved: boolean): string {
  const route = instruction.recognizedRoute?.route;
  if (route === void 0) {
    const text = instruction.component.toUrlComponent();
    // Text that was looked up and found no route is text that a fallback answers for. The syntax must read nothing
    // into it when the address is opened, such as a route and its viewport into 'reports@right', so that the same
    // fallback answers again. Percent-encoded, it names nothing for the syntax either, and is read as a plain path.
    // Text that was not looked up stays as its author gave it: it can be the path of a route, and the fixed text
    // of a route must not change.
    return resolved ? escapeSyntax(text) : text;
  }
  return writePath(route.endpoint.route.path, route.path);
}

/**
 * The parameter list of `instruction`, such as `(1,sort=name)`, for the parameters that the syntax itself read.
 * They are still on the instruction where no route took them, and are written as they were read.
 *
 * The parameters of an instruction that an application wrote are not written. They are for a route to take, and
 * where none did, a path has no place for them (AUR3411).
 */
function writeParams(instruction: ViewportInstruction): string {
  const params = instruction._kind === InstructionKind.configuration && instruction.params !== null ? Object.entries(instruction.params) : [];
  if (params.length === 0) return '';
  return `(${params.map(([key, value], i) => {
    const text = escapeSyntax(encodeURIComponent(value!));
    // A value without a key is read as it stands, and gets its place in the list for a key.
    return key === String(i) && text === value ? text : `${key}=${text}`;
  }).join(',')})`;
}

/**
 * What stands behind the `/` of a route for the routes below it. Several of them are the routes of its sibling
 * viewports, and stand in parentheses: without them, all but the first would be read as siblings of the route itself.
 */
function writeGroup(below: readonly string[]): string {
  const list = below.join('+');
  return below.length > 1 ? `(${list})` : list;
}

/**
 * The text of each of `instructions`, with what is below it. The instructions are siblings; whoever puts their
 * texts together knows whether they need parentheses.
 */
function writeSiblings(instructions: readonly ViewportInstruction[], resolved: boolean): string[] {
  const texts: string[] = [];
  for (const instruction of instructions) {
    const route = writeRoute(instruction, resolved);
    const below = writeSiblings(instruction.children, resolved);
    if (route.length === 0) {
      // A route with the empty path has no text, and so nothing that the name of a viewport could stand behind.
      // What is below it stands in its place.
      texts.push(...below);
      continue;
    }
    const viewport = instruction.viewport ?? '';
    const name = viewport.length === 0 || viewport === defaultViewportName ? '' : `@${escapeSyntax(encodeURIComponent(viewport))}`;
    const segment = `${route}${writeParams(instruction)}${name}`;
    texts.push(below.length === 0 ? segment : `${segment}/${writeGroup(below)}`);
  }
  return texts;
}

// Nothing else in the router uses the grammar of the syntax (`route-expression.ts`); the entry point only hands its
// exports on. The router works without the grammar, and only an application that registers the syntax needs it.
const legacyUrlSyntax: ILegacyUrlSyntax = {
  _read(plain: ViewportInstructionTree): ViewportInstructionTree | null {
    // The plain reading has the path of the address in its one instruction: without the deployment base, the query
    // and the fragment, and with its dot segments resolved. The syntax is read from that path.
    const path = plain.children[0].component.value as string;
    // An empty path has nothing that the syntax could read differently.
    if (path.length === 0) return null;

    let expression: RouteExpression;
    try {
      expression = RouteExpression.parse(pathUrlParser.parse(path));
    } catch {
      // No expression of the syntax: a character that the syntax reserves stands where it means nothing, or an escape
      // does not decode. The address is the plain path that it reads as.
      return null;
    }

    const instructions = new ViewportInstructionTree(
      plain.options,
      plain.isAbsolute,
      expression.root._toInstructions(0, 0),
      plain.queryParams,
      plain.fragment,
    );
    instructions._plain = plain;
    return instructions;
  },

  _write(instructions: readonly ViewportInstruction[], parents: readonly ViewportInstruction[], resolved: boolean): string {
    // Parentheses are written where the instructions need them. `open` and `close` are not written back: they say
    // where an expression that was read had parentheses, which is not always where the instructions that the grammar
    // made of it need them, and instructions from elsewhere have none.
    const texts = writeSiblings(instructions, resolved);
    // The parents are the routes of a page that is on screen, so they were looked up.
    const routes = parents.map(parent => writeRoute(parent, true)).filter(route => route.length > 0);
    if (routes.length === 0) return texts.join('+');
    // Behind the routes of the parents, the instructions are what is below the last of them. Instructions without
    // text leave nothing behind those routes, and no `/`, as in a plain path.
    return texts.length === 0 ? routes.join('/') : `${routes.join('/')}/${writeGroup(texts)}`;
  },

  _writePath: writePath,
};

/**
 * Reads and writes addresses in the syntax of earlier versions of the router: `+` between the routes of sibling
 * viewports, `@name` for the viewport of a route, a parameter list in parentheses, and the id of a route where a
 * path has a segment.
 *
 * Register it next to `RouterConfiguration`:
 *
 * ```ts
 * Aurelia.register(RouterConfiguration, LegacyUrlSyntax).app(MyApp).start();
 * ```
 *
 * An address that comes from the browser, at startup and on Back and Forward, is then read with this syntax first,
 * also where the same text is a plain path of the application. It is read as a plain path when it is no expression
 * of the syntax, or when it names a route or a viewport that is not there.
 *
 * The address that the router writes then has the routes of sibling viewports, and not only one route for each level
 * of nested viewports, so that opening it shows them again. A viewport is named where the address would not lead to
 * it without the name. A route whose viewport the address cannot lead back to is left out, and a development build
 * says so (AUR3407). An address in the syntax that the browser brings is replaced by the address that the router
 * writes for the page. Links and generated paths have every route that they are asked for.
 *
 * A string that the application writes, for `load` or in a link, is a plain path with or without this registration.
 */
export const LegacyUrlSyntax: IRegistry = {
  register(container: IContainer): IContainer {
    return container.register(Registration.instance(ILegacyUrlSyntax, legacyUrlSyntax));
  },
};
