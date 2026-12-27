# Extending the Template Compiler

The Aurelia template compiler is highly extensible, providing multiple hooks and extension points for advanced customization. This guide covers the advanced features and extension mechanisms available for developers who need to extend template compilation behavior.

## Template Compiler Hooks

### Registering Compilation Hooks

Template compiler hooks allow you to modify templates during the compilation process:

```typescript
import { templateCompilerHooks, ITemplateCompilerHooks } from 'aurelia';

@templateCompilerHooks
class MyCompilerHook implements ITemplateCompilerHooks {
  compiling(template: HTMLTemplateElement): void {
    // Modify template before compilation
    this.addDefaultAttributes(template.content);
    this.injectDevelopmentHelpers(template.content);
  }

  private addDefaultAttributes(template: DocumentFragment): void {
    // Add default attributes to form elements
    template.querySelectorAll('input[type="text"]').forEach(input => {
      if (!input.hasAttribute('autocomplete')) {
        input.setAttribute('autocomplete', 'off');
      }
    });
  }

  private injectDevelopmentHelpers(template: DocumentFragment): void {
    if (import.meta.env.DEV) { // With Vite
      // Add development-only attributes
      template.querySelectorAll('[data-dev-hint]').forEach(el => {
        el.setAttribute('title', el.getAttribute('data-dev-hint')!);
      });
    }
  }
}
```

The hook gets a `<template>` element, and its markup is in `template.content`. With `enhance()`, the hook gets the enhanced element itself, which has no `content`.

### Global vs Component-Level Hooks

Hooks can be registered globally or at the component level:

```typescript
// Global hook registration
container.register(MyCompilerHook);

// Component-level hook
@customElement({
  name: 'my-component',
  template: '<div>...</div>',
  dependencies: [MyCompilerHook]
})
export class MyComponent { }
```

## Advanced Attribute Pattern System

### Creating Custom Attribute Syntax

The attribute pattern system allows you to create custom binding syntax:

```typescript
import { attributePattern, AttrSyntax } from '@aurelia/template-compiler';

@attributePattern({ pattern: 'PART.vue:PART', symbols: '.:' })
class VueStyleAttributePattern {
  'PART.vue:PART'(rawName: string, rawValue: string, parts: string[]): AttrSyntax {
    // The parts are ['click', 'vue', 'prevent']
    return new AttrSyntax(rawName, rawValue, parts[0], 'trigger', parts);
  }
}

// Usage: <button click.vue:prevent="handleClick()">
```

### Complex Pattern Matching

Support for multi-part patterns with custom symbols:

```typescript
import { attributePattern, AttrSyntax } from '@aurelia/template-compiler';

@attributePattern({ pattern: 'PART:PART.PART', symbols: ':.' })
class NamespacedAttributePattern {
  'PART:PART.PART'(rawName: string, rawValue: string, parts: string[]): AttrSyntax {
    const [prefix, name, command] = parts;
    return new AttrSyntax(rawName, rawValue, `${prefix}-${name}`, command);
  }
}

// Usage: <button aria:label.attr="title"> sets the attribute aria-label
```

## Custom Binding Commands

### Advanced Binding Command Features

Binding commands can take full control of attribute processing:

```typescript
import { bindingCommand, BindingCommandInstance, BindingMode, IExpressionParser } from 'aurelia';
import { ICommandBuildInfo, itPropertyBinding, PropertyBindingInstruction } from '@aurelia/template-compiler';

@bindingCommand('throttle')
class ThrottleBindingCommand implements BindingCommandInstance {
  ignoreAttr = true; // Take full control of attribute processing

  build(info: ICommandBuildInfo, parser: IExpressionParser): PropertyBindingInstruction {
    const [property, delay = '250', event = 'input'] = info.attr.rawValue.split(':');

    return {
      type: itPropertyBinding,
      from: parser.parse(`${property} & updateTrigger:'${event}' & throttle:${delay}`, 'IsProperty'),
      to: info.attr.target,
      mode: BindingMode.twoWay
    };
  }
}

// Usage: <input value.throttle="query:500:input">
```

### Multi-Attribute Processing

Commands can process multiple attributes for complex scenarios:

```typescript
import { IsBindingBehavior } from '@aurelia/expression-parser';
import { ICommandBuildInfo, IInstruction } from '@aurelia/template-compiler';
import { bindingCommand, BindingCommandInstance, IExpressionParser } from 'aurelia';

// The number of the instruction, which has to be unique in the application
const itForm = 238;

interface FormInstruction extends IInstruction {
  readonly type: typeof itForm;
  readonly from: IsBindingBehavior;
  readonly attributes: Record<string, string>;
}

@bindingCommand('form')
class FormBindingCommand implements BindingCommandInstance {
  ignoreAttr = true;

  build(info: ICommandBuildInfo, parser: IExpressionParser): FormInstruction {
    return {
      type: itForm,
      from: parser.parse(info.attr.rawValue, 'IsProperty'),
      attributes: this.collectFormAttributes(info.node)
    };
  }

  private collectFormAttributes(element: Element): Record<string, string> {
    const attrs: Record<string, string> = {};
    for (const attr of element.attributes) {
      if (attr.name.startsWith('form-')) {
        attrs[attr.name.substring(5)] = attr.value;
      }
    }
    return attrs;
  }
}
```

Aurelia doesn't know this instruction, so it needs a renderer with `target = itForm`. See [Register Custom Instruction Renderers](../developer-guides/building-plugins.md#register-custom-instruction-renderers).

## Template Element Factory Customization

### Custom Template Caching

The template element factory supports custom caching strategies:

```typescript
import { ITemplateElementFactory, Registration } from 'aurelia';

class CustomTemplateElementFactory implements ITemplateElementFactory {
  private customCache = new Map<string, HTMLTemplateElement>();

  createTemplate(input: string | Node): HTMLTemplateElement {
    // Local templates arrive as nodes
    if (typeof input !== 'string') {
      return this.createTemplateElement(input);
    }

    // Custom caching logic
    let template = this.customCache.get(input);
    if (template === undefined) {
      template = this.createTemplateElement(input);
      this.customCache.set(input, template);
    }

    // The compiler changes the template that it gets, so always return a copy
    return template.cloneNode(true) as HTMLTemplateElement;
  }

  private createTemplateElement(input: string | Node): HTMLTemplateElement {
    if (input instanceof HTMLTemplateElement) {
      return input.cloneNode(true) as HTMLTemplateElement;
    }
    const template = document.createElement('template');
    if (typeof input === 'string') {
      template.innerHTML = input;
    } else {
      template.content.append(input);
    }

    // Markup that consists of one <template> doesn't need another one around it
    const { firstElementChild, childElementCount, textContent } = template.content;
    return firstElementChild instanceof HTMLTemplateElement && childElementCount === 1 && !textContent!.trim()
      ? firstElementChild
      : template;
  }
}

// Usage:
// Aurelia
//   .register(Registration.singleton(ITemplateElementFactory, CustomTemplateElementFactory))
//   .app(MyApp)
//   .start();
```

### Template Wrapping Detection

Customize how templates are wrapped for proper compilation:

```typescript
class SmartTemplateFactory implements ITemplateElementFactory {
  createTemplate(markup: string): HTMLTemplateElement {
    const wrapped = this.intelligentWrap(markup);
    return this.createTemplateElement(wrapped);
  }

  private intelligentWrap(markup: string): string {
    // Custom wrapping logic based on content
    if (markup.includes('<tr>')) {
      return `<table><tbody>${markup}</tbody></table>`;
    }
    if (markup.includes('<option>')) {
      return `<select>${markup}</select>`;
    }
    return markup;
  }
}
```

## Advanced Resource Resolution

### Custom Resource Discovery

Implement custom resource resolution for dynamic components:

```typescript
import { CustomElement, IContainer } from 'aurelia';
import { IResourceResolver } from '@aurelia/template-compiler';

class DynamicResourceResolver {
  static register(container: IContainer): void {
    const resolver = container.get(IResourceResolver);
    const findElement = resolver.el.bind(resolver);

    resolver.el = (context: IContainer, name: string) => {
      const definition = findElement(context, name); // Let default resolver look first

      // Check if this is a dynamic component request
      if (definition === null && name.startsWith('dynamic-')) {
        return CustomElement.getDefinition(loadDynamicComponent(name));
      }

      return definition;
    };
  }
}

// loadDynamicComponent() returns the class of a component. It can't be asynchronous.
// Usage: Aurelia.register(DynamicResourceResolver).app(MyApp).start();
```

### Bindables Information Caching

Optimize bindable resolution with custom caching:

```typescript
class OptimizedResourceResolver implements IResourceResolver {
  private bindablesCache = new Map<Function, Record<string, BindableDefinition>>();

  getBindables(Type: Function): Record<string, BindableDefinition> {
    if (this.bindablesCache.has(Type)) {
      return this.bindablesCache.get(Type)!;
    }

    const bindables = this.computeBindables(Type);
    this.bindablesCache.set(Type, bindables);
    return bindables;
  }
}
```

## Local Template System

### Advanced Local Element Definitions

Create complex local element hierarchies:

```typescript
import { customElement } from 'aurelia';

@customElement({
  name: 'dashboard',
  template: `
    <template as-custom-element="widget">
      <bindable name="title"></bindable>
      <bindable name="data"></bindable>
      <div class="widget">
        <h3>\${title}</h3>
        <div class="content" innerhtml.bind="data"></div>
      </div>
    </template>
    
    <template as-custom-element="chart-widget">
      <bindable name="chartData"></bindable>
      <widget title="Chart" data.bind="chartData"></widget>
    </template>
    
    <div class="dashboard">
      <chart-widget chart-data.bind="renderChart(metrics)"></chart-widget>
    </div>
  `
})
export class Dashboard {
  metrics = { visits: 120 };

  renderChart(data: any): string {
    const canvas = document.createElement('canvas');
    canvas.dataset.chart = JSON.stringify(data);
    return canvas.outerHTML;
  }
}
```

### Dynamic Local Template Creation

Create local templates programmatically:

```typescript
import { customElement } from 'aurelia';

@customElement({
  name: 'dynamic-layout',
  template: `<au-compose template.bind="template" component.bind="{ item }"></au-compose>`
})
export class DynamicLayout {
  item = { name: 'First item' };

  template = `
    <template as-custom-element="dynamic-item">
      <bindable name="item"></bindable>
      <div class="item">\${item.name}</div>
    </template>

    <dynamic-item item.bind="item"></dynamic-item>
  `;
}
```

## Compilation Context System

### Hierarchical Resource Resolution

A container is the context of a compilation. The compiler finds the resources of this container and of the root container:

```typescript
import { IContainer, ITemplateCompiler } from 'aurelia';

class CustomCompiler {
  compileWithContext(template: string, parentContext: IContainer) {
    const context = this.createCompilationContext(parentContext);

    return context.get(ITemplateCompiler).compile(
      { name: 'my-template', type: 'custom-element', template },
      context
    );
  }

  private createCompilationContext(parent: IContainer): IContainer {
    const context = parent.createChild();

    // Add custom resources to context
    context.register(MyCustomElement, MyConverter);

    return context;
  }
}
```

### Custom Dependency Injection

Customize DI container behavior during compilation:

```typescript
import { IContainer, ITemplateCompiler, Registration } from 'aurelia';

class ScopedCompiler {
  compileWithScope(template: string, scope: Record<string, any>, parent: IContainer) {
    const container = this.createScopedContainer(scope, parent);

    return container.get(ITemplateCompiler).compile(
      { name: 'my-template', type: 'custom-element', template },
      container
    );
  }

  private createScopedContainer(scope: Record<string, any>, parent: IContainer): IContainer {
    const container = parent.createChild();
    
    // Register scope variables as services
    Object.entries(scope).forEach(([key, value]) => {
      container.register(Registration.instance(key, value));
    });
    
    return container;
  }
}
```

## Performance Optimization

### Template Compilation Caching

Implement aggressive template caching for performance:

```typescript
class CachedTemplateCompiler {
  private compilationCache = new Map<string, ICompiledTemplate>();
  private templateHashCache = new Map<string, string>();

  compile(template: string, context: ICompilationContext): ICompiledTemplate {
    const hash = this.getTemplateHash(template, context);
    
    if (this.compilationCache.has(hash)) {
      return this.compilationCache.get(hash)!;
    }

    const compiled = this.performCompilation(template, context);
    this.compilationCache.set(hash, compiled);
    return compiled;
  }

  private getTemplateHash(template: string, context: ICompilationContext): string {
    const contextHash = this.getContextHash(context);
    return `${template.length}-${contextHash}`;
  }
}
```

### Compilation Mode Optimization

Configure compilation for different environments:

```typescript
import Aurelia, { AppTask, ITemplateCompiler } from 'aurelia';
import { MyApp } from './my-app';

Aurelia
  .register(
    AppTask.creating(ITemplateCompiler, compiler => {
      // Keep attributes such as title.bind in the DOM during development (with Vite)
      compiler.debug = import.meta.env.DEV;
    })
  )
  .app(MyApp)
  .start();
```

## Best Practices

### 1. Hook Registration

- Register global hooks early in application bootstrap
- Use component-level hooks for specific customizations
- Keep hooks lightweight to avoid compilation performance impact

### 2. Pattern and Command Design

- Design patterns to be intuitive and consistent with Aurelia conventions
- Use descriptive names and clear syntax
- Provide good error messages for invalid usage

### 3. Resource Resolution

- Cache expensive resource lookups
- Implement fallback mechanisms for missing resources
- Use lazy loading for dynamic components

### 4. Performance Considerations

- Profile template compilation in development
- Use AOT compilation for production builds
- Implement smart caching strategies
- Monitor memory usage with large template caches

### 5. Testing Extensions

- Create unit tests for custom hooks and commands
- Test compilation output for correctness
- Verify performance impact of extensions
- Test edge cases and error handling

The template compiler's extensibility allows for powerful customizations while maintaining framework performance and consistency. Use these extension points judiciously to enhance your application's template processing capabilities.

