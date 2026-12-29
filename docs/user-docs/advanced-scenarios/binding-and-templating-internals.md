---
description: Deep dive into Aurelia's binding system, template compilation pipeline, and rendering architecture for framework contributors and advanced plugin authors.
---

# Binding and Templating Internals

Understand how Aurelia's binding and templating system works under the hood. This guide covers the compilation pipeline, binding lifecycle, observation strategies, and rendering architecture—essential knowledge for framework contributors, plugin authors, and developers debugging complex binding scenarios.

## Audience

This guide is for:
- **Framework contributors** - Understanding the codebase
- **Plugin authors** - Extending the compiler or runtime
- **Advanced developers** - Debugging complex binding issues
- **Performance optimizers** - Understanding cost of bindings

## Architecture Overview

```
┌─────────────────┐
│  Template HTML  │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│ Template Parser │  (TemplateElementFactory)
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Compilation   │  (TemplateCompiler)
│   - Parse       │
│   - Analyze     │
│   - Generate    │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  Instructions   │  (Binding, Listener, etc.)
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Rendering     │  (Rendering)
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  Live Bindings  │  (Binding, Listener, etc.)
│  + Observers    │
└─────────────────┘
```

## Part 1: Template Compilation

### Phase 1: HTML Parsing

Aurelia uses the browser's native HTML parser wrapped in `TemplateElementFactory`:

```typescript
// packages/template-compiler/src/template-element-factory.ts (simplified)
export class TemplateElementFactory {
  createTemplate(markup: string): HTMLTemplateElement {
    const template = document.createElement('template');
    template.innerHTML = markup;
    return template;
  }
}
```

**Key Points:**
- Uses native `<template>` element
- Parses into DocumentFragment
- Preserves DOM structure exactly
- No virtual DOM involved

### Phase 2: Template Compilation

The `TemplateCompiler` walks the DOM and generates instructions:

```typescript
// Simplified compilation flow
export class TemplateCompiler {
  compile(definition: IElementComponentDefinition, container: IContainer): ICompiledElementComponentDefinition {
    // 1. Parse template into DOM
    const template = this.templateFactory.createTemplate(definition.template);

    // 2. Walk DOM tree
    const instructions = this.compileNode(template.content, container);

    // 3. Return compiled definition
    return {
      ...definition,
      instructions,
      template,
      needsCompile: false
    };
  }

  // Returns one list of instructions for each node that has any
  private compileNode(node: Node, container: IContainer): IInstruction[][] {
    const instructions: IInstruction[] = [];

    // Check for custom elements
    const elementDefinition = CustomElement.find(container, node.nodeName.toLowerCase());
    if (elementDefinition) {
      instructions.push({ type: itHydrateElement, res: elementDefinition });
    }

    for (const attr of node.attributes ?? []) {
      // Split a name such as title.bind into target and command
      const syntax = this.attributeParser.parse(attr.name, attr.value);
      const command = syntax.command ? BindingCommand.get(container, syntax.command) : null;

      // Check for custom attributes
      const attrDefinition = CustomAttribute.find(container, syntax.target);
      if (attrDefinition) {
        instructions.push({ type: itHydrateAttribute, res: attrDefinition });
      } else if (command) {
        // Process bindings
        const info = { node, attr: syntax, bindable: null, def: null };
        instructions.push(command.build(info, this.parser, this.mapper));
      }
    }

    // Recurse to children
    const rows = instructions.length > 0 ? [instructions] : [];
    for (const child of node.childNodes) {
      rows.push(...this.compileNode(child, container));
    }

    return rows;
  }
}
```

### Phase 3: Instruction Generation

Instructions are data structures describing what to create at runtime:

```typescript
// Property binding instruction
export interface PropertyBindingInstruction {
  type: typeof itPropertyBinding;      // A number
  from: string | IsBindingBehavior;    // Source expression
  to: string;                          // Target property
  mode: BindingMode;                   // oneTime, toView, twoWay, etc.
}

// Listener binding instruction
export interface ListenerBindingInstruction {
  type: typeof itListenerBinding;      // A number
  from: string | IsBindingBehavior;    // Handler expression
  to: string;                          // Event name
  capture: boolean;                    // true for .capture
  modifier: string | null;             // Event modifier, such as prevent
}

// Interpolation instruction
export interface InterpolationInstruction {
  type: typeof itInterpolation;        // A number
  from: string | Interpolation;        // Expressions and static string parts
  to: string;                          // Target property
}
```

**Instruction Types:**
- `PropertyBindingInstruction` - `.bind`, `.to-view`, `.two-way`
- `ListenerBindingInstruction` - `.trigger`, `.capture`
- `RefBindingInstruction` - `ref` attribute
- `IteratorBindingInstruction` - `repeat.for`
- `HydrateElementInstruction` - Custom elements
- `HydrateAttributeInstruction` - Custom attributes
- `InterpolationInstruction` - `${expression}` in an attribute
- `TextBindingInstruction` - `${expression}` in text

## Part 2: Expression Parsing

### Expression Parser

Converts strings to Abstract Syntax Trees (AST):

```typescript
// Example: "user.name | uppercase"
const ast = parser.parse("user.name | uppercase", "IsProperty");

// Results in AST:
{
  $kind: 'ValueConverter',
  expression: {
    $kind: 'AccessMember',
    accessGlobal: false,
    object: {
      $kind: 'AccessScope',
      name: 'user',
      ancestor: 0
    },
    name: 'name',
    optional: false
  },
  name: 'uppercase',
  args: []
}
```

### Expression Types

```typescript
// Expressions are plain objects. astEvaluate() computes their value (simplified):
export function astEvaluate(ast: IsBindingBehavior, scope: Scope): unknown {
  switch (ast.$kind) {
    // Access member: obj.prop
    case 'AccessMember': {
      const obj = astEvaluate(ast.object, scope);
      return obj?.[ast.name];
    }

    // Access scope: variableName
    case 'AccessScope': {
      // Looks in this scope first, then in the parent scopes of the same component
      const context = Scope.getContext(scope, ast.name, ast.ancestor);
      return context?.[ast.name];
    }

    // Binary operation: a + b
    case 'Binary': {
      const left = astEvaluate(ast.left, scope);
      const right = astEvaluate(ast.right, scope);
      switch (ast.operation) {
        case '+': return left + right;
        case '-': return left - right;
        case '*': return left * right;
        // ... etc
      }
    }
  }
}
```

### Binding Modes

```typescript
export const BindingMode = {
  default: 0,     // Let target decide
  oneTime: 1,     // Evaluate once, never update
  toView: 2,      // Source → Target only
  fromView: 4,    // Target → Source only
  twoWay: 6       // Source ↔ Target
} as const;
```

## Part 3: Rendering & Hydration

### Renderer

Converts instructions into live bindings:

```typescript
export class Rendering {
  render(
    controller: IHydratableController,
    targets: ArrayLike<INode>,
    definition: CustomElementDefinition
  ): void {
    // The first list of instructions belongs to the first target, and so on
    definition.instructions.forEach((instructions, i) => {
      for (const instruction of instructions) {
        // There is one renderer for each type of instruction
        this.renderers[instruction.type].render(
          controller, targets[i], instruction, this.platform, this.exprParser, this.observerLocator
        );
      }
    });
  }
}

@renderer
export class PropertyBindingRenderer implements IRenderer {
  readonly target = itPropertyBinding;

  render(
    controller: IHydratableController,
    target: INode,
    instruction: PropertyBindingInstruction,
    platform: IPlatform,
    exprParser: IExpressionParser,
    observerLocator: IObserverLocator
  ): void {
    const { from } = instruction;
    const binding = new PropertyBinding(
      controller,
      controller.container,
      observerLocator,
      typeof from === 'string' ? exprParser.parse(from, 'IsProperty') : from,
      target,
      instruction.to,
      instruction.mode,
      controller.strict ?? false
    );
    controller.addBinding(binding);
  }
}
```

### Binding Lifecycle

```typescript
export class PropertyBinding {
  constructor(
    private controller: IBindingController,
    private locator: IServiceLocator,
    private observerLocator: IObserverLocator,
    public ast: IsBindingBehavior,
    public target: object,
    public targetProperty: string,
    public mode: BindingMode,
    public strict: boolean
  ) {}

  bind(scope: Scope) {
    this.scope = scope;

    // Get target observer, or an accessor if changes of the target don't matter
    this.targetObserver = this.mode & BindingMode.fromView
      ? this.observerLocator.getObserver(this.target, this.targetProperty)
      : this.observerLocator.getAccessor(this.target, this.targetProperty);

    // Initial update
    if (this.mode & (BindingMode.toView | BindingMode.oneTime)) {
      this.updateTarget(this.evaluate());
    }

    if (this.mode & BindingMode.fromView) {
      // The subscriber calls updateSource()
      this.targetObserver.subscribe(this.targetSubscriber);
    }
  }

  unbind() {
    if (this.mode & BindingMode.fromView) {
      this.targetObserver.unsubscribe(this.targetSubscriber);
    }
    this.obs.clearAll(); // Unsubscribe from the source
    this.scope = undefined;
  }

  // Called when source changes
  handleChange() {
    this.updateTarget(this.evaluate());
  }

  updateTarget(value: unknown) {
    this.targetObserver.setValue(value, this.target, this.targetProperty);
  }

  // Called when target changes
  updateSource(value: unknown) {
    astAssign(this.ast, this.scope, this, null, value);
  }

  private evaluate() {
    // With toView, the evaluation also subscribes to everything that it reads
    const connectable = this.mode & BindingMode.toView ? this : null;
    return astEvaluate(this.ast, this.scope, this, connectable);
  }
}
```

## Part 4: Observation System

### Observer Types

#### SetterObserver (Plain Objects)

```typescript
export class SetterObserver {
  private subscribers: ISubscriber[] = [];
  private currentValue: unknown;

  constructor(
    private obj: object,
    private propertyKey: string
  ) {
    this.currentValue = obj[propertyKey];
    this.createGetterSetter();
  }

  private createGetterSetter() {
    const { obj, propertyKey, currentValue } = this;

    Object.defineProperty(obj, propertyKey, {
      enumerable: true,
      configurable: true,
      get: () => {
        return this.currentValue;
      },
      set: (newValue: unknown) => {
        if (newValue !== this.currentValue) {
          const oldValue = this.currentValue;
          this.currentValue = newValue;
          this.notify(newValue, oldValue);
        }
      }
    });
  }

  subscribe(subscriber: ISubscriber) {
    this.subscribers.push(subscriber);
  }

  unsubscribe(subscriber: ISubscriber) {
    const index = this.subscribers.indexOf(subscriber);
    if (index !== -1) {
      this.subscribers.splice(index, 1);
    }
  }

  private notify(newValue: unknown, oldValue: unknown) {
    for (const subscriber of this.subscribers) {
      subscriber.handleChange(newValue, oldValue);
    }
  }
}
```

#### DirtyCheckProperty (Dirty Checking)

```typescript
// For properties that can't use getters/setters
export class DirtyCheckProperty {
  private subscribers: ISubscriber[] = [];
  private oldValue: unknown;

  constructor(
    private obj: object,
    private key: string
  ) {
    this.oldValue = obj[key];
  }

  getValue() {
    return this.obj[this.key];
  }

  setValue() {
    throw new Error('AUR0219'); // A dirty-checked property can only be read
  }

  isDirty() {
    return this.oldValue !== this.getValue();
  }

  // Called by the DirtyChecker if isDirty() is true
  flush() {
    const oldValue = this.oldValue;
    this.oldValue = this.getValue();
    this.notify(this.oldValue, oldValue);
  }
}
```

#### ArrayObserver

```typescript
const observers = new WeakMap<unknown[], ArrayObserver>();

export class ArrayObserver {
  private subscribers: ICollectionSubscriber[] = [];
  indexMap: IndexMap;

  constructor(public collection: unknown[]) {
    this.indexMap = createIndexMap(collection.length);
    observers.set(collection, this);
  }

  subscribe(subscriber: ICollectionSubscriber) {
    this.subscribers.push(subscriber);
  }

  notify() {
    // The index map holds the previous index of each item, or -2 for a new item
    const indexMap = this.indexMap;
    this.indexMap = createIndexMap(this.collection.length);
    for (const subscriber of this.subscribers) {
      subscriber.handleCollectionChange(this.collection, indexMap);
    }
  }
}

// Array.prototype gets new versions of push, pop, shift, unshift, splice, reverse, and sort
const nativePush = Array.prototype.push;
Array.prototype.push = function (...args: unknown[]) {
  const observer = observers.get(this);
  const result = nativePush.apply(this, args);
  if (observer) {
    nativePush.apply(observer.indexMap, args.map(() => -2));
    observer.notify();
  }
  return result;
};
```

### ObserverLocator

Central registry for creating observers:

```typescript
export class ObserverLocator {
  getObserver(obj: any, propertyKey: string): IObserver {
    // null and undefined throw AUR0199, and other primitive values never change
    if (obj == null) {
      throw new Error('AUR0199');
    }
    if (typeof obj !== 'object' && typeof obj !== 'function') {
      return new PrimitiveObserver(obj, propertyKey);
    }

    // Check for existing observer
    let observer = this.getExistingObserver(obj, propertyKey);
    if (observer) {
      return observer;
    }

    // Create new observer based on object type
    if (obj instanceof Node) {
      observer = this.createElementObserver(obj, propertyKey);
    } else if (Array.isArray(obj) && propertyKey === 'length') {
      observer = this.getArrayObserver(obj).getLengthObserver();
    } else if (hasGetter(obj, propertyKey)) {
      observer = this.createComputedObserver(obj, propertyKey);
    } else {
      observer = new SetterObserver(obj, propertyKey);
    }

    this.cacheObserver(obj, propertyKey, observer);
    return observer;
  }
}
```

## Part 5: Change Detection & Scheduling

### Observation Strategies

#### Proxy-Based (While a Getter or an Effect Runs)

```typescript
// Run a getter with a Proxy as `this` to find out what it reads
const proxy = new Proxy(obj, {
  get(target, key) {
    trackAccess(target, key);  // Record dependency
    return Reflect.get(target, key);
  }
});
getter.call(proxy);

// Each recorded property is then observed with a getter and a setter, as below
```

#### Getter/Setter-Based (Default)

```typescript
// Define getters/setters when something starts to observe the property
Object.defineProperty(obj, 'name', {
  get() { return this._name; },
  set(value) {
    if (this._name !== value) {
      this._name = value;
      notifyObservers('name', value);
    }
  }
});
```

## Part 6: Performance Characteristics

### Binding Costs

| Binding Type | Compile Time | Runtime Setup | Per-Update Cost |
|--------------|--------------|---------------|-----------------|
| One-Time | Low | None | Zero |
| To-View | Low | Low | Low |
| Two-Way | Low | Medium | Medium |
| Interpolation | Medium | Low | Low |
| Repeat | High | High | High |

### Observation Costs

| Strategy | Memory | CPU (Setup) | CPU (Update) |
|----------|--------|-------------|--------------|
| Proxy | Low | Low | Very Low |
| Getter/Setter | Medium | Medium | Low |
| Dirty Checking | Low | Low | High |

## Part 7: Debugging Techniques

### Enable Debug Mode

```typescript
import { Aurelia, ConsoleSink, LoggerConfiguration, LogLevel } from 'aurelia';
import { MyApp } from './my-app';

// In development, this logs each step of the component lifecycle.
// The browser only shows these messages if its console includes the "Verbose" level.
Aurelia
  .register(LoggerConfiguration.create({ level: LogLevel.trace, sinks: [ConsoleSink] }))
  .app(MyApp)
  .start();
```

### Inspect Bindings

```typescript
// In browser console
// Select the element of the component in the Elements panel first, so that it is $0
const controller = $0.$au['au:resource:custom-element'];
console.log(controller.bindings);  // List all bindings

// Inspect specific binding
const binding = controller.bindings[0];
console.log({
  source: binding.ast,
  target: binding.target,
  mode: binding.mode,
  scope: controller.scope
});
```

### Trace Observations

```typescript
import { IObserverLocator } from 'aurelia';

const locator = container.get(IObserverLocator);
const originalGetObserver = locator.getObserver;

locator.getObserver = function(obj, key) {
  console.log(`Observing: ${obj.constructor.name}.${key}`);
  return originalGetObserver.call(this, obj, key);
};
```

### Profile Bindings

```typescript
import { PropertyBinding } from '@aurelia/runtime-html';

// Count binding updates. Text such as ${name} has its own class, ContentBinding.
let updateCount = 0;
const originalUpdateTarget = PropertyBinding.prototype.updateTarget;

PropertyBinding.prototype.updateTarget = function(value) {
  updateCount++;
  console.log(`Update #${updateCount}:`, this.targetProperty, '=', value);
  return originalUpdateTarget.call(this, value);
};
```

## Part 8: Plugin Development

### Custom Binding Command

```typescript
import { camelCase } from '@aurelia/kernel';
import { bindingCommand, BindingMode, itPropertyBinding } from '@aurelia/template-compiler';

@bindingCommand('throttle')
export class ThrottleBindingCommand {
  public get ignoreAttr(): boolean {
    return false;
  }

  public build(info, parser, mapper) {
    const target = info.attr.target;

    // Wrap expression with throttling logic
    const throttledExpr = parser.parse(`${info.attr.rawValue} & throttle:300`, 'IsProperty');

    return {
      type: itPropertyBinding,
      from: throttledExpr,
      to: info.bindable?.name ?? mapper.map(info.node, target) ?? camelCase(target),
      mode: BindingMode.toView
    };
  }
}
```

### Custom Observer

```typescript
import { ISubscriber } from '@aurelia/runtime';

export class LocalStorageObserver {
  private value: string;
  private subscribers: ISubscriber[] = [];

  constructor(private key: string) {
    this.value = localStorage.getItem(key) ?? '';
    window.addEventListener('storage', this.handleStorageChange);
  }

  getValue() {
    return this.value;
  }

  setValue(newValue: string) {
    if (newValue !== this.value) {
      const oldValue = this.value;
      this.value = newValue;
      localStorage.setItem(this.key, newValue);
      this.notify(newValue, oldValue);
    }
  }

  private handleStorageChange = (e: StorageEvent) => {
    if (e.key === this.key && e.newValue !== this.value) {
      const oldValue = this.value;
      this.value = e.newValue ?? '';
      this.notify(this.value, oldValue);
    }
  };

  subscribe(subscriber: ISubscriber) {
    this.subscribers.push(subscriber);
  }

  unsubscribe(subscriber: ISubscriber) {
    const index = this.subscribers.indexOf(subscriber);
    if (index !== -1) {
      this.subscribers.splice(index, 1);
    }
  }

  private notify(newValue: string, oldValue: string) {
    for (const subscriber of this.subscribers) {
      subscriber.handleChange(newValue, oldValue);
    }
  }

  dispose() {
    window.removeEventListener('storage', this.handleStorageChange);
  }
}
```

## Resources

- [Template Compiler Source](https://github.com/aurelia/aurelia/tree/master/packages/template-compiler)
- [Runtime Source](https://github.com/aurelia/aurelia/tree/master/packages/runtime)
- [Runtime HTML Source](https://github.com/aurelia/aurelia/tree/master/packages/runtime-html)
- [Expression Parser](https://github.com/aurelia/aurelia/tree/master/packages/expression-parser)
- [Extending the Binding Engine](extending-the-binding-engine.md)
- [Extending the Template Compiler](extending-the-template-compiler.md)

## Contributing

If you're interested in contributing to Aurelia's core:
1. Read the [Contributing Guide](https://github.com/aurelia/aurelia/blob/master/CONTRIBUTING.md)
2. Join the [Discord](https://discord.gg/RBtyM6u)
3. Check [Good First Issues](https://github.com/aurelia/aurelia/labels/good%20first%20issue)
