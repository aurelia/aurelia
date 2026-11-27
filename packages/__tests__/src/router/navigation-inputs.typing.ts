import type { IContextRouter, IRouteContext, IRouter, NavigationInstruction } from '@aurelia/router';

// Compile-only checks of what a caller may pass to the router. Nothing here runs: the function is type-checked
// with the rest of this workspace and never called.
export function checkNavigationInputTypes(router: IRouter, contextRouter: IContextRouter, context: IRouteContext): void {
  // Path generation only reads an instruction array, like `load`.
  const layout: readonly NavigationInstruction[] = Object.freeze(['items', { component: 'detail', params: { id: '1' } }]);
  void router.load(layout);
  void router.generatePath(layout);
  void contextRouter.generatePath(layout);
  void context.generateRelativePath(layout);
  void context.generateRootedPath(layout);

  // The calls above cannot tell a readonly array parameter from a mutable one: any object, an array included,
  // satisfies some member of NavigationInstruction. So also pin the array type that each method declares.
  type InstructionArray<T extends (...args: never[]) => unknown> = Extract<Parameters<T>[0], readonly unknown[]>;
  const forLoad: InstructionArray<IRouter['load']> = layout;
  const forRouter: InstructionArray<IRouter['generatePath']> = layout;
  const forContextRouter: InstructionArray<IContextRouter['generatePath']> = layout;
  const forRelativePath: InstructionArray<IRouteContext['generateRelativePath']> = layout;
  const forRootedPath: InstructionArray<IRouteContext['generateRootedPath']> = layout;
  void [forLoad, forRouter, forContextRouter, forRelativePath, forRootedPath];
}
