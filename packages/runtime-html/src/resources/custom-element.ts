import {
  mergeArrays,
  fromDefinitionOrDefault,
  pascalCase,
  fromAnnotationOrTypeOrDefault,
  fromAnnotationOrDefinitionOrTypeOrDefault,
  emptyArray,
  resourceBaseName,
  getResourceKeyFor,
  getPrototypeChain,
  isFunction,
  isString,
  isSymbol,
} from '@aurelia/kernel';
import { Bindable, mergeBindables, prepareBindables, registerBindables } from '../bindable';
import { getEffectiveParentNode } from '../dom';
import { refs } from '../dom.node';
import { Watch } from '../watch';
import { clearMetadata, defineMetadata, getAnnotationKeyFor, getMetadata, hasMetadata } from '../utilities-metadata';
import { def, hasOwnProperty, objectAssign, objectFreeze } from '../utilities';
import { aliasRegistration, singletonRegistration } from '../utilities-di';

import type {
  Constructable,
  IContainer,
  ResourceType,
  PartialResourceDefinition,
  Key,
  ResourceDefinition,
  IResolver,
  IRegistry,
  Writable,
  StaticResourceType,
  InterfaceSymbol,
} from '@aurelia/kernel';
import type { BindableDefinition } from '../bindable';
import type { INode } from '../dom.node';
import type { Controller, ICustomElementViewModel, ICustomElementController } from '../templating/controller';
import { ProcessContentHook, type IElementComponentDefinition, IInstruction } from '@aurelia/template-compiler';
import type { IWatchDefinition } from '../watch';
import { ErrorNames, createMappedError } from '../errors';
import { dtElement, getDefinitionFromStaticAu, clearStaticAuDefinition, materializedBy, type IResourceKind } from './resources-shared';

export type PartialCustomElementDefinition<TBindables extends string = string> = PartialResourceDefinition<Omit<IElementComponentDefinition<TBindables>, 'type'> & {
  /**
   * An semi internal property used to signal the rendering process not to try to compile the template again
   */
  readonly injectable?: InterfaceSymbol | null;
  readonly enhance?: boolean;
  readonly watches?: IWatchDefinition[];
  readonly strict?: boolean;
}>;

export type CustomElementStaticAuDefinition<TBindables extends string = string> = PartialCustomElementDefinition<TBindables> & {
  type: 'custom-element';
};

export type CustomElementType<C extends Constructable = Constructable> = ResourceType<C, ICustomElementViewModel & (C extends Constructable<infer P> ? P : object), PartialCustomElementDefinition>;
export type CustomElementKind = IResourceKind & {
  /**
   * Returns the closest controller that is associated with either this node (if it is a custom element) or the first
   * parent node (including containerless) that is a custom element.
   *
   * As long as the provided node was directly or indirectly created by Aurelia, this method is guaranteed to return a controller.
   *
   * @param node - The node relative to which to get the closest controller.
   * @param searchParents - Also search the parent nodes (including containerless).
   * @returns The closest controller relative to the provided node.
   * @throws - If neither the node or any of its effective parent nodes host a custom element, an error will be thrown.
   */
  for<C extends ICustomElementViewModel = ICustomElementViewModel>(node: Node, opts: { searchParents: true }): ICustomElementController<C>;
  /**
   * Returns the controller that is associated with this node, if it is a custom element with the provided name.
   *
   * @param node - The node to retrieve the controller for, if it is a custom element with the provided name.
   * @returns The controller associated with the provided node, if it is a custom element with the provided name, or otherwise `undefined`.
   * @throws - If the node does not host a custom element, an error will be thrown.
   */
  for<C extends ICustomElementViewModel = ICustomElementViewModel>(node: Node, opts: { name: string }): ICustomElementController<C> | undefined;
  /**
   * Returns the closest controller that is associated with either this node (if it is a custom element) or the first
   * parent node (including containerless) that is a custom element with the provided name.
   *
   * @param node - The node relative to which to get the closest controller of a custom element with the provided name.
   * @param searchParents - Also search the parent nodes (including containerless).
   * @returns The closest controller of a custom element with the provided name, relative to the provided node, if one can be found, or otherwise `undefined`.
   * @throws - If neither the node or any of its effective parent nodes host a custom element, an error will be thrown.
   */
  for<C extends ICustomElementViewModel = ICustomElementViewModel>(node: Node, opts: { name: string; searchParents: true }): ICustomElementController<C> | undefined;
  /**
   * Returns the controller that is associated with this node, if it is a custom element.
   *
   * @param node - The node to retrieve the controller for, if it is a custom element.
   * @param optional - If `true`, do not throw if the provided node is not a custom element.
   * @returns The controller associated with the provided node, if it is a custom element
   * @throws - If the node does not host a custom element, an error will be thrown.
   */
  for<C extends ICustomElementViewModel = ICustomElementViewModel>(node: Node): ICustomElementController<C>;
  /**
   * Returns the controller that is associated with this node, if it is a custom element.
   *
   * @param node - The node to retrieve the controller for, if it is a custom element.
   * @param optional - If `true`, do not throw if the provided node is not a custom element.
   * @returns The controller associated with the provided node, if it is a custom element, otherwise `null`
   */
  for<C extends ICustomElementViewModel = ICustomElementViewModel>(node: Node, opts: { optional: true }): ICustomElementController<C> | null;
  isType<C>(value: C, context?: DecoratorContext): value is (C extends Constructable ? CustomElementType<C> : never);
  define<C extends Constructable>(name: string, Type: C): CustomElementType<C>;
  define<C extends Constructable>(def: PartialCustomElementDefinition, Type: C): CustomElementType<C>;
  define<C extends Constructable>(def: PartialCustomElementDefinition, Type?: null): CustomElementType<C>;
  define<C extends Constructable>(nameOrDef: string | PartialCustomElementDefinition, Type: C): CustomElementType<C>;
  getDefinition<C extends Constructable>(Type: C, context?: DecoratorContext | null): CustomElementDefinition<C>;
  // eslint-disable-next-line
  getDefinition<C extends Constructable>(Type: Function, context?: DecoratorContext | null): CustomElementDefinition<C>;
  annotate<K extends keyof PartialCustomElementDefinition>(Type: Constructable, prop: K, value: PartialCustomElementDefinition[K], context: DecoratorContext): void;
  getAnnotation<K extends keyof PartialCustomElementDefinition>(Type: Constructable, prop: K, context: DecoratorContext | null): PartialCustomElementDefinition[K] | undefined;
  generateName(): string;
  createInjectable<T extends Key = Key>(): InterfaceSymbol<T>;
  generateType<P extends {} = {}>(
    name: string,
    proto?: P,
  ): CustomElementType<Constructable<P>>;
  find(container: IContainer, name: string): CustomElementDefinition | null;
  /**
   * Clear cached definition for a custom element type.
   * Used by SSR to reset definition cache before re-rendering.
   *
   * @param Type - The component class to clear cached definitions for
   */
  clearDefinition(Type: Constructable): void;
};

export type CustomElementDecorator = <T extends Constructable>(Type: T, context: ClassDecoratorContext) => CustomElementType<T>;

/**
 * Decorator: Indicates that the decorated class is a custom element.
 */
export function customElement(definition: PartialCustomElementDefinition): CustomElementDecorator;
export function customElement(name: string): CustomElementDecorator;
export function customElement(nameOrDef: string | PartialCustomElementDefinition): CustomElementDecorator;
export function customElement(nameOrDef: string | PartialCustomElementDefinition): CustomElementDecorator {
  return function <T extends Constructable>(target: T, context: ClassDecoratorContext) {
    context.addInitializer(function (this) {
      defineElement(nameOrDef, this as Constructable);
    });
    return target as CustomElementType<T>;
  };
}

type ShadowOptions = PartialCustomElementDefinition['shadowOptions'];

/**
 * Decorator: Indicates that the custom element should render its view in ShadowDOM.
 */
export function useShadowDOM(options?: ShadowOptions): (target: Constructable, context: ClassDecoratorContext) => void;
/**
 * Decorator: Indicates that the custom element should render its view in ShadowDOM.
 */
export function useShadowDOM(target: Constructable): void;
export function useShadowDOM(targetOrOptions?: Constructable | ShadowOptions, context?: ClassDecoratorContext): void | ((target: Constructable, context: ClassDecoratorContext) => void) {
  if (targetOrOptions === void 0) {
    return function ($target: Constructable, context: ClassDecoratorContext) {
      context.addInitializer(function (this) {
        annotateElementMetadata(this as Constructable, 'shadowOptions', { mode: 'open' });
      });
    };
  }

  if (!isFunction(targetOrOptions)) {
    return function ($target: Constructable, context: ClassDecoratorContext) {
      context.addInitializer(function (this) {
        annotateElementMetadata(this as Constructable, 'shadowOptions', targetOrOptions);
      });
    };
  }

  context!.addInitializer(function (this) {
    annotateElementMetadata(this as Constructable, 'shadowOptions', { mode: 'open' });
  });
}

/**
 * Decorator: Indicates that the custom element should be rendered without its element container.
 */
export function containerless(target: Constructable, context: ClassDecoratorContext): void;
/**
 * Decorator: Indicates that the custom element should be rendered without its element container.
 */
export function containerless(): (target: Constructable, context: ClassDecoratorContext) => void;
export function containerless(target?: Constructable, context?: ClassDecoratorContext): void | ((target: Constructable, context: ClassDecoratorContext) => void) {
  if (target === void 0) {
    return function ($target: Constructable, $context: ClassDecoratorContext) {
      $context.addInitializer(function (this) {
        markContainerless($target);
      });
    };
  }

  context!.addInitializer(function (this) {
    markContainerless(target);
  });
}

/** Manipulates the `containerless` property of the custom element definition for the type, when present else it annotates the type. */
function markContainerless(target: Constructable) {
  const def = getMetadata<CustomElementDefinition>(elementBaseName, target);
  if(def === void 0) {
    annotateElementMetadata(target, 'containerless', true);
    return;
  }
  (def as Writable<CustomElementDefinition>).containerless = true;
}

const definitionLookup = new WeakMap<PartialCustomElementDefinition, CustomElementDefinition>();

const contentHooks = /*@__PURE__*/new WeakMap<object, Map<PropertyKey, IRegistry>>();

/** @internal */
export function addContentHook(context: ClassFieldDecoratorContext, hook: IRegistry): void {
  let hooks = contentHooks.get(context.metadata);
  if (hooks === void 0) {
    contentHooks.set(context.metadata, hooks = new Map());
  }
  hooks.set(context.name, hook);
}

function getElementDependencies(Type: Constructable): readonly Key[] | undefined {
  const dependencies = getMetadata<readonly Key[]>(getAnnotationKeyFor('dependencies'), Type);
  const chain = getPrototypeChain(Type);
  let hooks: Map<PropertyKey, IRegistry> | undefined;
  let fields: Map<Key, PropertyKey> | undefined;
  for (let i = chain.length - 1; i >= 0; --i) {
    const current = chain[i];
    if (!hasOwnProperty.call(current, Symbol.metadata)) continue;
    const own = contentHooks.get(current[Symbol.metadata]!);
    if (own === void 0) continue;
    // @children and @slotted can replace each other on the same field.
    // Two fields using the same selector still need separate observers.
    hooks ??= new Map();
    for (const [name, hook] of own) {
      hooks.set(name, hook);
      if (dependencies !== void 0 && dependencies.length > 0) (fields ??= new Map()).set(hook, name);
    }
  }
  if (hooks === void 0) return dependencies;
  if (fields === void 0) return Array.from(hooks.values());

  // An app can read the dependency annotation and write it back with additions.
  // Even a replaced hook can be in that list. Use its slot for the current hook
  // once, without reordering or deduplicating unrelated registrations.
  const entries: Key[] = [];
  for (const dep of dependencies!) {
    const field = fields.get(dep);
    if (field === void 0) {
      entries.push(dep);
    } else if (hooks.has(field)) {
      entries.push(hooks.get(field)!);
      hooks.delete(field);
    }
  }
  return [...hooks.values(), ...entries];
}

export class CustomElementDefinition<C extends Constructable = Constructable> implements ResourceDefinition<C, ICustomElementViewModel, PartialCustomElementDefinition> {
  /** @internal */ public readonly [materializedBy]: Constructable;
  public get type(): 'custom-element' { return dtElement; }
  private constructor(
    public readonly Type: CustomElementType<C>,
    public readonly name: string,
    public readonly aliases: string[],
    public readonly key: string,
    public readonly capture: boolean | ((attr: string) => boolean),
    public readonly template: null | string | Node,
    public readonly instructions: readonly IInstruction[][],
    public readonly dependencies: Key[],
    public readonly injectable: InterfaceSymbol<C> | null,
    public readonly needsCompile: boolean,
    public readonly surrogates: readonly IInstruction[],
    public readonly bindables: Record<string, BindableDefinition>,
    public readonly containerless: boolean,
    public readonly shadowOptions: { mode: 'open' | 'closed' } | null,
    /**
     * Indicates whether the custom element has <slot/> in its template
     */
    public readonly hasSlots: boolean,
    public readonly enhance: boolean,
    public readonly watches: IWatchDefinition[],
    public readonly strict: boolean | undefined,
    public readonly processContent: ProcessContentHook | null,
  ) {
    this[materializedBy] = Type;
  }

  public static create(
    def: PartialCustomElementDefinition,
    Type?: null,
  ): CustomElementDefinition;
  public static create(
    name: string,
    Type: CustomElementType,
  ): CustomElementDefinition;
  public static create<T extends Constructable = Constructable>(
    nameOrDef: string | PartialCustomElementDefinition,
    Type?: CustomElementType<T> | null,
  ): CustomElementDefinition<T>;
  public static create(
    nameOrDef: string | PartialCustomElementDefinition,
    Type: CustomElementType | null = null,
  ): CustomElementDefinition {
    if (Type === null) {
      const def = nameOrDef;
      if (isString(def)) {
        throw createMappedError(ErrorNames.element_only_name, nameOrDef);
      }

      const name = fromDefinitionOrDefault('name', def, generateElementName);
      Type = isFunction(def.Type) ? def.Type as CustomElementType : generateElementType(pascalCase(name));
      // The copy already includes inherited bindables and content hooks. Collecting them
      // again can install a hook twice and make copy-only inputs inheritable by subclasses.
      const isClone = (def as CustomElementDefinition)[materializedBy] === Type;
      const bindables = Bindable.from(def.bindables);
      const pending = !isClone && prepareBindables(Type, bindables);
      const definition = new CustomElementDefinition(
        Type,
        name,
        mergeArrays(def.aliases),
        fromDefinitionOrDefault('key', def as CustomElementDefinition, () => getElementKeyFrom(name)),
        fromAnnotationOrDefinitionOrTypeOrDefault('capture', def, Type, returnFalse),
        fromAnnotationOrDefinitionOrTypeOrDefault('template', def, Type, returnNull),
        mergeArrays(def.instructions),
        mergeArrays(isClone ? void 0 : getElementDependencies(Type), def.dependencies),
        fromDefinitionOrDefault('injectable', def, returnNull),
        fromDefinitionOrDefault('needsCompile', def, returnTrue),
        mergeArrays(def.surrogates),
        isClone ? bindables : mergeBindables(Type, bindables),
        fromAnnotationOrDefinitionOrTypeOrDefault('containerless', def, Type, returnFalse),
        fromDefinitionOrDefault('shadowOptions', def, returnNull),
        fromDefinitionOrDefault('hasSlots', def, returnFalse),
        fromDefinitionOrDefault('enhance', def, returnFalse),
        fromDefinitionOrDefault('watches', def as CustomElementDefinition, returnEmptyArray),
        // casting is incorrect, but it's good enough
        fromDefinitionOrDefault('strict', def, returnUndefined as () => boolean),
        fromAnnotationOrTypeOrDefault('processContent', Type, returnNull as () => ProcessContentHook | null),
      );
      if (pending) registerBindables(Type, bindables);
      return definition;
    }

    // If a type is passed in, we ignore the Type property on the definition if it exists.
    // TODO: document this behavior

    if (isString(nameOrDef)) {
      return new CustomElementDefinition(
        Type,
        nameOrDef,
        mergeArrays(getElementAnnotation(Type, 'aliases'), Type.aliases),
        getElementKeyFrom(nameOrDef),
        fromAnnotationOrTypeOrDefault('capture', Type, returnFalse),
        fromAnnotationOrTypeOrDefault('template', Type, returnNull as () => string | Node | null),
        mergeArrays(getElementAnnotation(Type, 'instructions'), Type.instructions),
        mergeArrays(getElementDependencies(Type), Type.dependencies),
        fromAnnotationOrTypeOrDefault('injectable', Type, returnNull as () => InterfaceSymbol | null),
        fromAnnotationOrTypeOrDefault('needsCompile', Type, returnTrue),
        mergeArrays(getElementAnnotation(Type, 'surrogates'), Type.surrogates),
        Bindable.from(...Bindable.getAll(Type), Type.bindables),
        fromAnnotationOrTypeOrDefault('containerless', Type, returnFalse),
        fromAnnotationOrTypeOrDefault('shadowOptions', Type, returnNull as () => { mode: 'open' | 'closed' } | null),
        fromAnnotationOrTypeOrDefault('hasSlots', Type, returnFalse),
        fromAnnotationOrTypeOrDefault('enhance', Type, returnFalse),
        mergeArrays(Watch.getDefinitions(Type), Type.watches),
        fromAnnotationOrTypeOrDefault('strict', Type, returnUndefined as () => boolean),
        fromAnnotationOrTypeOrDefault('processContent', Type, returnNull as () => ProcessContentHook | null),
      );
    }

    // This is the typical default behavior, e.g. from regular CustomElement.define invocations or from @customElement deco
    // The ViewValueConverter also uses this signature and passes in a definition where everything except for the 'hooks'
    // property needs to be copied. So we have that exception for 'hooks', but we may need to revisit that default behavior
    // if this turns out to be too opinionated.

    const name = fromDefinitionOrDefault('name', nameOrDef, generateElementName);
    const isClone = (nameOrDef as CustomElementDefinition)[materializedBy] === Type;
    const bindables = Bindable.from(nameOrDef.bindables);
    const pending = !isClone && prepareBindables(Type, bindables);

    const definition = new CustomElementDefinition(
      Type,
      name,
      isClone ? mergeArrays(nameOrDef.aliases) : mergeArrays(getElementAnnotation(Type, 'aliases'), nameOrDef.aliases, Type.aliases),
      getElementKeyFrom(name),
      fromAnnotationOrDefinitionOrTypeOrDefault('capture', nameOrDef, Type, returnFalse),
      fromAnnotationOrDefinitionOrTypeOrDefault('template', nameOrDef, Type, returnNull),
      isClone ? mergeArrays(nameOrDef.instructions) : mergeArrays(getElementAnnotation(Type, 'instructions'), nameOrDef.instructions, Type.instructions),
      isClone ? mergeArrays(nameOrDef.dependencies) : mergeArrays(getElementDependencies(Type), nameOrDef.dependencies, Type.dependencies),
      fromAnnotationOrDefinitionOrTypeOrDefault('injectable', nameOrDef, Type, returnNull),
      fromAnnotationOrDefinitionOrTypeOrDefault('needsCompile', nameOrDef, Type, returnTrue),
      isClone ? mergeArrays(nameOrDef.surrogates) : mergeArrays(getElementAnnotation(Type, 'surrogates'), nameOrDef.surrogates, Type.surrogates),
      isClone ? bindables : mergeBindables(Type, bindables, Type.bindables),
      fromAnnotationOrDefinitionOrTypeOrDefault('containerless', nameOrDef, Type, returnFalse),
      fromAnnotationOrDefinitionOrTypeOrDefault('shadowOptions', nameOrDef, Type, returnNull),
      fromAnnotationOrDefinitionOrTypeOrDefault('hasSlots', nameOrDef, Type, returnFalse),
      fromAnnotationOrDefinitionOrTypeOrDefault('enhance', nameOrDef, Type, returnFalse),
      isClone ? mergeArrays(nameOrDef.watches) : mergeArrays(nameOrDef.watches, Watch.getDefinitions(Type), Type.watches),
      fromAnnotationOrDefinitionOrTypeOrDefault('strict', nameOrDef, Type, returnUndefined as () => boolean),
      fromAnnotationOrDefinitionOrTypeOrDefault('processContent', nameOrDef, Type, returnNull),
    );
    if (pending) registerBindables(Type, bindables);
    return definition;
  }

  public static getOrCreate(partialDefinition: PartialCustomElementDefinition): CustomElementDefinition {
    if (partialDefinition instanceof CustomElementDefinition) {
      return partialDefinition;
    }

    if (definitionLookup.has(partialDefinition)) {
      return definitionLookup.get(partialDefinition)!;
    }

    const definition = CustomElementDefinition.create(partialDefinition);
    definitionLookup.set(partialDefinition, definition);
    // Make sure the full definition can be retrieved from dynamically created classes as well
    defineMetadata(definition, definition.Type, elementBaseName);
    return definition;
  }

  public register(container: IContainer, aliasName?: string | undefined): void {
    const $Type = this.Type;
    const key = typeof aliasName === 'string' ? getElementKeyFrom(aliasName) : this.key;
    const aliases = this.aliases;

    /* istanbul ignore next */
    if (container.has(key, false)) {
      // eslint-disable-next-line no-console
      console.warn(createMappedError(ErrorNames.element_existed, this.name));
      return;
    }
    container.register(
      singletonRegistration(key, $Type),
      ...aliases.map(alias => aliasRegistration(key, getElementKeyFrom(alias)))
    );
  }

  public toString() {
    return `au:ce:${this.name}`;
  }
}

type ForOpts = {
  name?: string;
  searchParents?: boolean;
  optional?: boolean;
};
const defaultForOpts: ForOpts = {
  name: undefined,
  searchParents: false,
  optional: false,
};
const returnNull = <T>(): T | null => null;
const returnUndefined = <T>(): T | undefined => void 0;
const returnFalse = () => false;
const returnTrue = () => true;
const returnEmptyArray = () => emptyArray;

/** @internal */ export const elementTypeName = 'custom-element';
/** @internal */ export const elementBaseName = /*@__PURE__*/getResourceKeyFor(elementTypeName);

/** @internal */
export const getElementKeyFrom = (name: string): string => `${elementBaseName}:${name}`;

/** @internal */
export const generateElementName = /*@__PURE__*/(id => () => `unnamed-${++id}`)(0);

const annotateElementMetadata = <K extends keyof PartialCustomElementDefinition>(Type: Constructable, prop: K, value: PartialCustomElementDefinition[K]): void => {
  defineMetadata(value, Type, getAnnotationKeyFor(prop));
};

/** @internal */
export const defineElement = <C extends Constructable>(nameOrDef: string | PartialCustomElementDefinition, Type: C | null): CustomElementType<C> => {
  const definition = CustomElementDefinition.create(nameOrDef, Type as CustomElementType<C>);
  const $Type = definition.Type;

  // this is the case, where the APi is invoked directly without a decorator
  // registration of resource name is a requirement for the resource system in kernel (module-loader)
  defineMetadata(definition, $Type, elementBaseName, resourceBaseName);

  return $Type;
};

/** @internal */
export const isElementType = <C>(value: C): value is (C extends Constructable ? CustomElementType<C> : never) => {
  return isFunction(value)
    && (hasMetadata(elementBaseName, value)
      || (value as StaticResourceType).$au?.type === elementTypeName
    );
};

/** @internal */
export const findElementControllerFor = <C extends ICustomElementViewModel = ICustomElementViewModel>(node: Node, opts: ForOpts = defaultForOpts): ICustomElementController<C> => {
  if (opts.name === void 0 && opts.searchParents !== true) {
    const controller = refs.get(node, elementBaseName) as Controller<C> | null;
    if (controller === null) {
      if (opts.optional === true) {
        return null!;
      }
      throw createMappedError(ErrorNames.node_is_not_a_host, node);
    }
    return controller as unknown as ICustomElementController<C>;
  }
  if (opts.name !== void 0) {
    if (opts.searchParents !== true) {
      const controller = refs.get(node, elementBaseName) as Controller<C> | null;
      if (controller === null) {
        throw createMappedError(ErrorNames.node_is_not_a_host2, node);
      }

      if (controller.is(opts.name)) {
        return controller as unknown as ICustomElementController<C>;
      }

      return (void 0)!;
    }

    let cur = node as INode | null;
    let foundAController = false;
    while (cur !== null) {
      const controller = refs.get(cur, elementBaseName) as Controller<C> | null;
      if (controller !== null) {
        foundAController = true;
        if (controller.is(opts.name)) {
          return controller as unknown as ICustomElementController<C>;
        }
      }

      cur = getEffectiveParentNode(cur);
    }

    if (foundAController) {
      return (void 0)!;
    }

    throw createMappedError(ErrorNames.node_is_not_part_of_aurelia_app, node);
  }

  let cur = node as INode | null;
  while (cur !== null) {
    const controller = refs.get(cur, elementBaseName) as Controller<C> | null;
    if (controller !== null) {
      return controller as unknown as ICustomElementController<C>;
    }

    cur = getEffectiveParentNode(cur);
  }

  throw createMappedError(ErrorNames.node_is_not_part_of_aurelia_app2, node);
};

const getElementAnnotation = <K extends keyof PartialCustomElementDefinition>(
  Type: Constructable,
  prop: K,
): PartialCustomElementDefinition[K] | undefined => getMetadata(getAnnotationKeyFor(prop), Type);

/** @internal */
// eslint-disable-next-line @typescript-eslint/ban-types
export const getElementDefinition = <C extends Constructable>(Type: C | Function): CustomElementDefinition<C> => {
  const def: CustomElementDefinition<C> = getMetadata<CustomElementDefinition<C>>(elementBaseName, Type)
    ?? getDefinitionFromStaticAu<CustomElementDefinition<C>>(Type as CustomElementType, elementTypeName, CustomElementDefinition.create);
  if (def == null) {
    throw createMappedError(ErrorNames.element_def_not_found, Type);
  }

  return def;
};

/** @internal */
export const createElementInjectable = <K extends Key = Key>(): InterfaceSymbol<K> => {
  const $injectable = {
    // Old code is kept around. Needs to be refactored when TC39 supports argument decorator.
    // function(target: Injectable | AbstractInjectable, property: string | symbol | undefined, index?: number): Injectable | AbstractInjectable {
    //   const annotationParamtypes = DI.getOrCreateAnnotationParamTypes(target as Constructable);
    //   annotationParamtypes[index!] = $injectable;
    //   return target;
    // },
    $isInterface: false,
    register(): IResolver {
      return {
        $isResolver: true,
        resolve(container, requestor) {
          if (requestor.has($injectable, true)) {
            return requestor.get($injectable);
          } else {
            return null;
          }
        }
      };
    }
  };

  return $injectable;
};

/** @internal */
export const generateElementType = /*@__PURE__*/(function () {
  const nameDescriptor: PropertyDescriptor = {
    value: '',
    writable: false,
    enumerable: false,
    configurable: true,
  };

  const defaultProto = {};

  return function <P extends {} = {}>(
    name: string,
    proto: P = defaultProto as P,
  ): CustomElementType<Constructable<P>> {
    // Anonymous class ensures that minification cannot cause unintended side-effects, and keeps the class
    // looking similarly from the outside (when inspected via debugger, etc).
    const Type = class Anonymous { } as CustomElementType<Constructable<P>>;

    // Define the name property so that Type.name can be used by end users / plugin authors if they really need to,
    // even when minified.
    nameDescriptor.value = name;
    def(Type, 'name', nameDescriptor);

    // Assign anything from the prototype that was passed in
    if (proto !== defaultProto) {
      objectAssign(Type.prototype, proto);
    }

    return Type;
  };
})();

/**
 * Clear cached definition for a custom element type.
 * Used by SSR to reset definition cache before re-rendering.
 *
 * This clears:
 * - elementBaseName metadata (primary definition cache)
 * - '__au_static_resource__' metadata (static $au cache)
 *
 * Note: The definitionLookup WeakMap cannot be cleared directly without
 * the key, but clearing metadata is sufficient as it's the primary cache.
 */
const clearElementDefinition = (Type: Constructable): void => {
  clearMetadata(Type, elementBaseName);
  clearStaticAuDefinition(Type);
};

export const CustomElement = /*@__PURE__*/ objectFreeze<CustomElementKind>({
  name: elementBaseName,
  keyFrom: getElementKeyFrom,
  isType: isElementType,
  for: findElementControllerFor,
  define: defineElement,
  getDefinition: getElementDefinition,
  annotate: annotateElementMetadata,
  getAnnotation(Type, prop) {
    return prop === 'dependencies' && isFunction(Type)
      ? getElementDependencies(Type) as PartialCustomElementDefinition[typeof prop]
      : getElementAnnotation(Type, prop);
  },
  generateName: generateElementName,
  createInjectable: createElementInjectable,
  generateType: generateElementType,
  find(c, name) {
    const Type = c.find<CustomElementType>(elementTypeName, name);
    return Type == null
      ? null
      : getMetadata(elementBaseName, Type) ?? getDefinitionFromStaticAu(Type, elementTypeName, CustomElementDefinition.create) ?? null;
  },
  clearDefinition: clearElementDefinition,
});

// eslint-disable-next-line @typescript-eslint/ban-types
type DecoratorFactoryMethod = (target: Function, context: ClassMethodDecoratorContext) => void;

const pcHookMetadataProperty = /*@__PURE__*/getAnnotationKeyFor('processContent');
export function processContent(hook: ProcessContentHook | string | symbol): CustomElementDecorator;
export function processContent(): DecoratorFactoryMethod;
export function processContent<TClass extends Constructable>(hook?: ProcessContentHook | string | symbol): CustomElementDecorator | DecoratorFactoryMethod {
  return hook === void 0
    // eslint-disable-next-line @typescript-eslint/ban-types
    ? function (target: Function, context: ClassMethodDecoratorContext) {
        if (!context.static || context.kind !== 'method') throw createMappedError(ErrorNames.invalid_process_content_hook, target);
        // As the method is ensured to be static, the following initializer will be invoked in static fashion, before executing the initializers added via a class decorator.
        // Refer: https://tinyurl.com/ts-static-method-deco
        context.addInitializer(function (this) {
          defineMetadata(target, this, pcHookMetadataProperty);
        });
    }
    : function (target: TClass, context: ClassDecoratorContext<TClass>) {
        context.addInitializer(function (this) {
          if (isString(hook) || isSymbol(hook)) {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access,@typescript-eslint/no-explicit-any
            hook = (this as any)[hook] as ProcessContentHook;
          }
          if (!isFunction(hook)) throw createMappedError(ErrorNames.invalid_process_content_hook, hook);

          const def = getMetadata<CustomElementDefinition>(elementBaseName, this);
          if (def !== void 0) {
            (def as Writable<CustomElementDefinition>).processContent = hook;
          } else {
            defineMetadata(hook, this, pcHookMetadataProperty);
          }
        });
        return target as CustomElementType<TClass>;
    } as CustomElementDecorator;
}

/**
 * Decorator: Indicates that the custom element should capture all attributes and bindings that are not template controllers or bindables
 */
export function capture(filter: (attr: string) => boolean): (target: Constructable, context: ClassDecoratorContext) => void;
/**
 * Decorator: Indicates that the custom element should be rendered with the strict binding option. undefined/null -> 0 or '' based on type
 */
export function capture(): (target: Constructable, context: ClassDecoratorContext) => void ;
export function capture(targetOrFilter?: (attr: string) => boolean): ((target: Constructable, context: ClassDecoratorContext) => void) {
  return function ($target: Constructable, context: ClassDecoratorContext) {
    const value = isFunction(targetOrFilter) ? targetOrFilter : true;
    context.addInitializer(function (this) {
      annotateElementMetadata(this as Constructable, 'capture', value);

      // also do this to make order of the decorator irrelevant
      if (isElementType(this)) {
        (getElementDefinition(this) as Writable<CustomElementDefinition>).capture = value;
      }
    });
  };
}
