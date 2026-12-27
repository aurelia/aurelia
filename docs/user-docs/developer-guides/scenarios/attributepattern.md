# Attribute Patterns: Extending Template Syntax

Aurelia's attribute pattern system allows you to create custom template syntax extensions that can emulate other framework syntaxes like Angular or Vue, or define entirely new patterns for your specific needs. This powerful extensibility feature integrates directly with Aurelia's template compiler and binding engine.

## Architecture Overview

The attribute pattern system consists of several core components:

- **AttributePatternDefinition**: Defines pattern structure with `pattern` and `symbols`
- **AttrSyntax**: The parsed result containing binding information
- **SyntaxInterpreter**: Efficiently parses attribute names and picks the best matching pattern
- **AttributeParser**: Manages pattern registration and result caching
- **Pattern Priority System**: Resolves conflicts when multiple patterns match

## When to reach for attribute patterns

Create an attribute pattern when **the attribute name itself** needs to convey extra meaning. Typical use cases include:

- Porting syntaxes from other frameworks (`[(value)]`, `@click`, `:value`, `#ref`).
- Building DSLs where symbols separate intent (for example, `data-track.click.once`).
- Collapsing multiple instructions into one attribute, such as `emit:save` or `listen:customer.updated`.

If you simply need `value.bind` to default to two-way binding, prefer the attribute mapper. If you want to change how an attribute behaves after it has been parsed, reach for a binding command instead. Attribute patterns run **before** the mapper and binding commands, so they are ideal for inventing new syntaxes.

## Basic Pattern Definition

### AttributePatternDefinition Interface

```typescript
export interface AttributePatternDefinition {
  pattern: string;   // Pattern with PART placeholders
  symbols: string;   // Characters treated as separators/delimiters
}
```

### The PART Keyword

`PART` in patterns represents dynamic segments that can match any characters except those defined in `symbols`. Think of `PART` as a flexible placeholder equivalent to the regex `([^symbols]+)`.

### Symbols Behavior

The `symbols` property defines characters that:
- Act as separators between pattern segments
- Are excluded from `PART` matching
- Can be used for readability and structure

**Example:**
```typescript
{ pattern: 'foo@PART', symbols: '@' }
```
- `foo@bar` → parts: `['foo', 'bar']` (with symbols)
- Without symbols → parts: `['foo@bar']` (without symbols)

## Pattern Class Structure

### Basic Pattern Class

```typescript
import { attributePattern, AttrSyntax } from '@aurelia/template-compiler';

@attributePattern({ pattern: '[(PART)]', symbols: '[()]' })
export class AngularTwoWayBindingAttributePattern {
  public ['[(PART)]'](rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'two-way');
  }
}
```

> **Note**: `AttrSyntax` must be imported from `@aurelia/template-compiler`, not from the main `aurelia` package, as it's not currently re-exported there. The other pattern classes on this page need the same import.

### Pattern Method Signature

Each pattern method must:
1. Have the exact same name as the pattern string
2. Accept three required parameters:
   - `rawName: string` - Original attribute name (e.g., "[(value)]")
   - `rawValue: string` - Attribute value (e.g., "message")
   - `parts: readonly string[]` - The pieces of the name between the symbols, including fixed text (e.g., ["value"] for `[(value)]`, but ["emit", "save"] for `emit:save` with the pattern `emit:PART`)
3. Return an `AttrSyntax` instance

## AttrSyntax Constructor

The `AttrSyntax` class has the following constructor signature:

```typescript
export class AttrSyntax {
  public constructor(
    public rawName: string,      // Original attribute name
    public rawValue: string,     // Original attribute value
    public target: string,       // Target property/element
    public command: string | null, // Binding command
    public parts: readonly string[] | null = null // Additional parts for complex patterns
  ) {}
}
```

### AttrSyntax Parameters Explained

| Parameter | Description | Example |
|-----------|-------------|---------|
| `rawName` | Original attribute name from template | `"[(value)]"` |
| `rawValue` | Original attribute value | `"message"` |
| `target` | The target property, element, or identifier | `"value"` |
| `command` | Binding command type | `"two-way"`, `"bind"`, `"trigger"`, `"ref"` |
| `parts` | Additional parts for complex patterns | For event modifiers, extended syntax |

### Common Binding Commands

- `'bind'` - To the view, or two-way where that is the default, such as for `value` on an `<input>`
- `'to-view'` - Explicit one-way to view
- `'from-view'` - One-way from view
- `'two-way'` - Two-way data binding
- `'trigger'` - Event binding
- `'capture'` - Event capture
- `'ref'` - Element/component reference
- `null` - Custom or no specific command

## Pattern Registration

### Global Registration

Register patterns globally at application startup:

```typescript
import { Aurelia } from 'aurelia';
import { AngularTwoWayBindingAttributePattern } from './patterns/angular-patterns';
import { MyApp } from './my-app';

Aurelia
  .register(AngularTwoWayBindingAttributePattern)
  .app(MyApp)
  .start();
```

### Registration in the Root Component

You can also list patterns in the `dependencies` of the root component. In any other component they throw AUR0088, because Aurelia accepts no new patterns after it has read the first attribute. Patterns from the root component apply to the whole application:

```typescript
import { customElement } from '@aurelia/runtime-html';
import { AngularTwoWayBindingAttributePattern } from './patterns/angular-patterns';

@customElement({
  name: 'my-app',
  template: '<input [(value)]="message">',
  dependencies: [AngularTwoWayBindingAttributePattern]
})
export class MyApp {
  public message = 'Hello World';
}
```

### Inline Pattern Definition

For simple patterns, you can define them inline:

```typescript
import { customElement } from '@aurelia/runtime-html';
import { attributePattern, AttrSyntax } from '@aurelia/template-compiler';

@customElement({
  name: 'my-app',
  template: '<input !value="message">',
  dependencies: [
    // Define pattern inline and register directly
    (() => {
      @attributePattern({ pattern: '!PART', symbols: '!' })
      class InlineExclamationPattern {
        '!PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
          return new AttrSyntax(rawName, rawValue, parts[0], 'bind');
        }
      }
      return InlineExclamationPattern;
    })()
  ]
})
export class MyApp {
  public message = 'Hello World';
}
```

## Multiple Patterns per Class

A single class can handle multiple related patterns:

```typescript
@attributePattern(
  { pattern: 'PART#PART', symbols: '#' }, // component#uploadvm
  { pattern: '#PART', symbols: '#' }      // #uploadinput
)
export class AngularSharpRefAttributePattern {
  public ['PART#PART'](rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, parts[1], parts[0], 'ref');
  }

  public ['#PART'](rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, parts[0], 'element', 'ref');
  }
}
```

## Pattern Priority System

When multiple patterns could match the same attribute name, Aurelia uses a priority system:

1. **Static segments** (exact text matches) have highest priority
2. **Dynamic segments** (PART) have medium priority
3. **Symbol segments** have lower priority

**Example Priority Resolution:**
```typescript
// Given patterns: 'PART.PART', 'value.PART', 'PART.bind'
// For attribute 'value.bind':
// - 'value.PART' matches with 1 static + 1 dynamic = higher priority
// - 'PART.bind' matches with 1 dynamic + 1 static = same priority
// - 'PART.PART' matches with 2 dynamic = lower priority
// Result: First pattern with highest static count wins
```

## Advanced Pattern Examples

### Event Modifiers

```typescript
// Built-in: handles 'click.trigger:left', etc. Registering the same pattern again throws AUR0089.
@attributePattern(
  { pattern: 'PART.trigger:PART', symbols: '.:' },
  { pattern: 'PART.capture:PART', symbols: '.:' }
)
export class EventModifierPattern {
  public 'PART.trigger:PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'trigger', parts);
  }

  public 'PART.capture:PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'capture', parts);
  }
}
```

### Static Patterns (No PART)

```typescript
@attributePattern(
  { pattern: 'v-if', symbols: '' },
  { pattern: 'v-show', symbols: '' }
)
export class StaticPatterns {
  public 'v-if'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, 'if', 'bind');
  }

  public 'v-show'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, 'show', 'bind');
  }
}
```

### Complex Multi-PART Patterns

```typescript
@attributePattern({ pattern: 'PART.PART.PART.PART', symbols: '.' })
export class FourPartPattern {
  public 'PART.PART.PART.PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    // For something like 'user.address.street.bind'
    // parts = ['user', 'address', 'street', 'bind']
    const target = `${parts[0]}.${parts[1]}.${parts[2]}`;
    return new AttrSyntax(rawName, rawValue, target, parts[3]);
  }
}
```

## Built-in Pattern Examples

Aurelia includes several built-in patterns you can reference:

### Dot-Separated Patterns
```typescript
// Built-in: handles 'value.bind', 'checked.two-way', etc.
@attributePattern(
  { pattern: 'PART.PART', symbols: '.' },
  { pattern: 'PART.PART.PART', symbols: '.' }
)
export class DotSeparatedAttributePattern {
  public 'PART.PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], parts[1]);
  }

  public 'PART.PART.PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, `${parts[0]}.${parts[1]}`, parts[2]);
  }
}
```

### Shorthand Binding Patterns
```typescript
// Built-in, but off until you register `ShortHandBindingSyntax`: handles ':value', '@click', etc.
@attributePattern({ pattern: ':PART', symbols: ':' })
export class ColonPrefixedBindAttributePattern {
  public ':PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'bind');
  }
}

@attributePattern(
  { pattern: '@PART', symbols: '@' },
  { pattern: '@PART:PART', symbols: '@:' }
)
export class AtPrefixedTriggerAttributePattern {
  public '@PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'trigger');
  }

  public '@PART:PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'trigger', [parts[0], 'trigger', ...parts.slice(1)]);
  }
}
```

## Framework Syntax Examples

### Angular-Style Patterns

```typescript
// Angular ref syntax: #myinput (HTML makes attribute names lowercase, so #myInput also sets `myinput`)
@attributePattern({ pattern: '#PART', symbols: '#' })
export class AngularRefPattern {
  public '#PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, parts[0], 'element', 'ref');
  }
}

// Angular property binding: [value]
@attributePattern({ pattern: '[PART]', symbols: '[]' })
export class AngularPropertyBinding {
  public '[PART]'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'bind');
  }
}

// Angular event binding: (click)
@attributePattern({ pattern: '(PART)', symbols: '()' })
export class AngularEventBinding {
  public '(PART)'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'trigger');
  }
}

// Angular two-way binding: [(value)]
// Register it before AngularPropertyBinding, which also matches [(value)]
@attributePattern({ pattern: '[(PART)]', symbols: '[()]' })
export class AngularTwoWayBinding {
  public '[(PART)]'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'two-way');
  }
}
```

### Vue-Style Patterns

```typescript
// Vue property binding: :value
@attributePattern({ pattern: ':PART', symbols: ':' })
export class VuePropertyBinding {
  public ':PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'bind');
  }
}

// Vue event binding: @click
@attributePattern({ pattern: '@PART', symbols: '@' })
export class VueEventBinding {
  public '@PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'trigger');
  }
}

// Vue v-model directive
@attributePattern({ pattern: 'v-model', symbols: '' })
export class VueModelDirective {
  public 'v-model'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, 'value', 'two-way');
  }
}
```

## Performance Considerations

### Caching System

The attribute parser maintains an internal cache of parsed interpretations. Once an attribute name is parsed, the result is cached for subsequent uses, improving template compilation performance.

### Pattern Optimization

- **Order Matters**: More specific patterns should be defined first when possible
- **Symbol Selection**: Choose symbols that don't conflict with common attribute patterns
- **Minimal Patterns**: Avoid overly complex patterns that could match unintended attributes

### Registration Timing

Patterns must be registered before template compilation begins. Once Aurelia has read the first attribute, registering another pattern throws AUR0088.

## Debugging and Error Handling

### Common Pattern Errors

1. **Missing Method**: Pattern method name doesn't match pattern string exactly
2. **Wrong Signature**: Method signature doesn't match required parameters
3. **Symbol Conflicts**: Pattern symbols conflict with other registered patterns
4. **Registration Timing**: Patterns registered after compilation begins

### Debugging Tips

```typescript
// Print what the compiler gets for an attribute
import Aurelia, { AppTask, IAttributeParser } from 'aurelia';

Aurelia
  .register(MyPatternClass)
  .register(AppTask.hydrating(IAttributeParser, parser => {
    console.log(parser.parse('[(value)]', 'message'));
  }))
  .app(MyApp)
  .start();
```

### Pattern Testing

Test your patterns with various attribute combinations:

```typescript
// Testing patterns is typically done through the DI container
import { DI } from '@aurelia/kernel';
import { IAttributeParser } from '@aurelia/template-compiler';

// Create a container and register your pattern
const container = DI.createContainer();
container.register(MyPatternClass);

const parser = container.get(IAttributeParser);

// Test pattern interpretation
const result = parser.parse('[(value)]', 'message');
if (result.command) {
  console.log('Target:', result.target);
  console.log('Command:', result.command);
}
```

## Integration with Template Compiler

Attribute patterns integrate seamlessly with Aurelia's template compilation process:

1. **Template Analysis**: The compiler scans for all attributes
2. **Pattern Matching**: Each attribute name is tested against registered patterns
3. **Syntax Creation**: Matching patterns create `AttrSyntax` objects
4. **Binding Generation**: The compiler generates appropriate bindings based on the syntax
5. **Runtime Execution**: Bindings execute during component lifecycle

### Working alongside binding commands and the attribute mapper

- **Attribute patterns** decide the final `target` and `command` for an attribute. They are the only hook that can rewrite `foo.bar.baz` into whatever structure you need.
- **Binding commands** use that parsed information to produce instructions. If your pattern returns `command: 'permission'`, the binding command named `permission` will receive the attribute.
- **Attribute mapper** translates attribute names into DOM properties for `'bind'`, `'to-view'`, `'two-way'`, and the other property commands. If your pattern emits `'bind'`, the mapper can also remap `value.bind` to `value.two-way`.

Design patterns so they hand off clear targets and commands to the downstream pipeline. When in doubt, log the resulting `AttrSyntax` objects while authoring your pattern to confirm the values that later hooks will see.

## Best Practices

### Pattern Design

1. **Intuitive Syntax**: Create patterns that feel natural to developers
2. **Consistent Naming**: Follow consistent conventions across related patterns
3. **Clear Symbols**: Use symbols that clearly separate pattern parts
4. **Avoid Conflicts**: Test patterns against existing Aurelia syntax

### Registration Strategy

1. **Scope**: A pattern applies to the whole application, so register it at startup or in the root component
2. **Bundle Size**: Consider the impact of registering many patterns globally
3. **Tree Shaking**: Bundlers usually keep a decorated class once its file is imported, so put patterns in separate files and import only the ones that you use

### Error Recovery

1. **Graceful Fallback**: Design patterns to fail gracefully when they don't match
2. **Clear Errors**: Provide meaningful error messages in pattern methods
3. **Validation**: Validate pattern inputs and provide helpful feedback

## Complete Examples

### Custom Framework Integration

```typescript
// Complete React-like pattern system
@attributePattern(
  // Lowercase, because HTML makes attribute names lowercase: className arrives as classname
  { pattern: 'classname', symbols: '' },
  { pattern: 'onclick', symbols: '' },
  { pattern: 'onchange', symbols: '' }
)
export class ReactLikePatterns {
  public 'classname'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, 'class', 'bind');
  }

  public 'onclick'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, 'click', 'trigger');
  }

  public 'onchange'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, 'change', 'trigger');
  }
}
```

### Advanced Component System

```typescript
// Advanced pattern for component communication
// Each command needs its own class with @bindingCommand, such as @bindingCommand('emit-event')
@attributePattern(
  { pattern: 'emit:PART', symbols: ':' },
  { pattern: 'listen:PART', symbols: ':' },
  { pattern: 'sync:PART', symbols: ':' }
)
export class ComponentCommunicationPatterns {
  public 'emit:PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[1], 'emit-event');
  }

  public 'listen:PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[1], 'listen-event');
  }

  public 'sync:PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[1], 'sync-prop');
  }
}
```

The attribute pattern system provides unlimited flexibility for creating custom template syntaxes that fit your team's needs or emulate familiar patterns from other frameworks, all while maintaining full integration with Aurelia's binding and compilation systems.

## Quick Reference Cheatsheet

Here's a corrected cheatsheet with working examples:

```typescript
// attr-patterns.ts

import { attributePattern, AttrSyntax } from '@aurelia/template-compiler';

// Angular-style patterns

@attributePattern({ pattern: '#PART', symbols: '#' })
export class AngularSharpRefAttributePattern {
  public '#PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, parts[0], 'element', 'ref');
  }
}

@attributePattern({ pattern: '[PART]', symbols: '[]' })
export class AngularOneWayBindingAttributePattern {
  public '[PART]'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'bind');
  }
}

@attributePattern({ pattern: '(PART)', symbols: '()' })
export class AngularEventBindingAttributePattern {
  public '(PART)'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'trigger');
  }
}

@attributePattern({ pattern: '[(PART)]', symbols: '[()]' })
export class AngularTwoWayBindingAttributePattern {
  public '[(PART)]'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'two-way');
  }
}

// Vue-style patterns

@attributePattern({ pattern: ':PART', symbols: ':' })
export class VueOneWayBindingAttributePattern {
  public ':PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'bind');
  }
}

@attributePattern({ pattern: '@PART', symbols: '@' })
export class VueEventBindingAttributePattern {
  public '@PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'trigger');
  }
}

@attributePattern({ pattern: 'v-model', symbols: '' })
export class VueTwoWayBindingAttributePattern {
  public 'v-model'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, 'value', 'two-way');
  }
}

// Custom patterns

@attributePattern({ pattern: '::PART', symbols: '::' })
export class DoubleColonTwoWayBindingAttributePattern {
  public '::PART'(rawName: string, rawValue: string, parts: readonly string[]): AttrSyntax {
    return new AttrSyntax(rawName, rawValue, parts[0], 'two-way');
  }
}
```

```typescript
// main.ts

import { Aurelia } from 'aurelia';
import {
  AngularEventBindingAttributePattern,
  AngularOneWayBindingAttributePattern,
  AngularSharpRefAttributePattern,
  AngularTwoWayBindingAttributePattern,
  DoubleColonTwoWayBindingAttributePattern,
  VueEventBindingAttributePattern,
  VueOneWayBindingAttributePattern,
  VueTwoWayBindingAttributePattern
} from './attr-patterns';
import { MyApp } from './my-app';

Aurelia
  .register(
    AngularSharpRefAttributePattern,
    // Before the one-way pattern, which also matches [(value)]
    AngularTwoWayBindingAttributePattern,
    AngularOneWayBindingAttributePattern,
    AngularEventBindingAttributePattern,
    VueOneWayBindingAttributePattern,
    VueEventBindingAttributePattern,
    VueTwoWayBindingAttributePattern,
    DoubleColonTwoWayBindingAttributePattern
  )
  .app(MyApp)
  .start();
```

## Next steps

- Pair attribute patterns with the [attribute mapper](./attributemapper.md) when you need to translate new syntaxes into existing DOM APIs.
- Continue with [Extending templating syntax](./extending-templating-syntax.md) to see how patterns, mappers, and observers work together end-to-end.
- Explore [custom binding commands](./bindingcommand.md) whenever your pattern should hand off to bespoke runtime behavior instead of the default `bind`/`two-way` commands.
