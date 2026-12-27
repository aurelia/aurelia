---
description: >-
  A comprehensive guide to debugging Aurelia 2 applications, troubleshooting common issues, and using development tools effectively.
---

# Debugging and Troubleshooting

Effective debugging is crucial for developing robust Aurelia applications. This guide covers debugging strategies, common issues, development tools, and troubleshooting techniques specifically for Aurelia 2.

## Table of Contents

- [Development Environment Setup](#development-environment-setup)
- [Browser Developer Tools](#browser-developer-tools)
- [Aurelia-Specific Debugging](#aurelia-specific-debugging)
- [Common Issues and Solutions](#common-issues-and-solutions)
- [Performance Debugging](#performance-debugging)
- [Build and Bundler Issues](#build-and-bundler-issues)
- [Runtime Error Patterns](#runtime-error-patterns)
- [Testing and Debugging](#testing-and-debugging)
- [Advanced Debugging Techniques](#advanced-debugging-techniques)

## Development Environment Setup

### Enable Development Mode

Always use development builds during development for better debugging experience:

```typescript
// main.ts
import { Aurelia, LoggerConfiguration, LogLevel } from 'aurelia';
import { MyApp } from './my-app';

const au = new Aurelia();

// Configure logging for development
if (process.env.NODE_ENV !== 'production') {
  au.register(LoggerConfiguration.create({
    level: LogLevel.debug,
    colorOptions: 'colors'
  }));
}

au.app(MyApp).start();
```

Chrome hides debug messages until you select the level "Verbose" in its console. A production build writes nothing without a sink. To log there too, register `LoggerConfiguration.create({ sinks: [ConsoleSink] })`. `ConsoleSink` comes from `aurelia`.

### Source Maps Configuration

Ensure proper source map configuration for accurate debugging:

**Webpack:**
```javascript
module.exports = {
  mode: 'development',
  devtool: 'eval-cheap-module-source-map', // Fast rebuild, good debugging
  // For production debugging: 'source-map'
};
```

**Vite:**
```javascript
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    sourcemap: true
  }
});
```

### Development Aliases

Use development bundles for better debugging:

```javascript
// webpack.config.js
// All Aurelia packages in the bundle, also those that other packages depend on
const aureliaPackages = [
  'aurelia', 'expression-parser', 'fetch-client', 'kernel', 'metadata', 'platform', 'platform-browser',
  'route-recognizer', 'router', 'runtime', 'runtime-html', 'template-compiler'
];

resolve: {
  alias: {
    ...aureliaPackages.reduce((map, pkg) => {
      const name = pkg === 'aurelia' ? pkg : `@aurelia/${pkg}`;
      map[name] = path.resolve(__dirname, 'node_modules', name, 'dist/esm/index.dev.mjs');
      return map;
    }, {})
  }
}
```

## Browser Developer Tools

### Chrome DevTools Extensions

The [Aurelia DevTools](https://github.com/aurelia/devtools) for Chrome are still in development and not in the Chrome Web Store. You can build them yourself, or use general debugging techniques:

#### Elements Panel
- Inspect custom elements and their properties
- View component instances via `$0.$au['au:resource:custom-element'].viewModel`
- Examine binding contexts and scopes

#### Console Debugging
Access component instances directly:

```javascript
// Select an element in Elements panel, then in Console:
const controller = $0.$au['au:resource:custom-element'];
const viewModel = controller.viewModel;
const binding = controller.bindings;
const scope = controller.scope;

// Inspect component state
console.log('Component data:', viewModel);
console.log('Active bindings:', binding);
```

#### Sources Panel
- Set breakpoints in TypeScript source (with source maps)
- Use conditional breakpoints for specific scenarios
- Step through component lifecycle methods

### Firefox Developer Tools

Similar debugging capabilities with excellent source map support:

```javascript
// Access Aurelia internals
const controller = $0.$au?.['au:resource:custom-element'];
if (controller) {
  console.log('ViewModel:', controller.viewModel);
  console.log('Nodes:', controller.nodes);
  console.log('Container:', controller.container);
}
```

## Aurelia-Specific Debugging

### Component Lifecycle Debugging

Add logging to component lifecycle methods:

```typescript
import { ILogger, resolve } from '@aurelia/kernel';

export class MyComponent {
  private logger = resolve(ILogger).scopeTo('MyComponent');

  created() {
    this.logger.debug('Component created');
  }

  binding() {
    this.logger.debug('Component binding', this);
  }

  bound() {
    this.logger.debug('Component bound');
  }

  attached() {
    this.logger.debug('Component attached to DOM');
  }

  detaching() {
    this.logger.debug('Component detaching');
  }

  unbinding() {
    this.logger.debug('Component unbinding');
  }
}
```

### Binding Expression Debugging

Debug binding expressions with logging:

```html
<!-- Use debug value converter -->
<div>${value | debug}</div>

<!-- Or pass a label for the message -->
<div>${value | debug:'My value'}</div>
```

Create a debug value converter:

```typescript
import { valueConverter } from '@aurelia/runtime-html';

@valueConverter('debug')
export class DebugValueConverter {
  toView(value: unknown, label?: string): unknown {
    console.log(label || 'Debug:', value);
    return value;
  }
}
```

### Dependency Injection Debugging

Debug DI resolution issues:

```typescript
import { IContainer, ILogger, resolve } from '@aurelia/kernel';

export class DiagnosticService {
  private container = resolve(IContainer);
  private logger = resolve(ILogger).scopeTo('DiagnosticService');

  checkRegistrations(keys: any[]) {
    keys.forEach(key => {
      try {
        const instance = this.container.get(key);
        this.logger.debug(`✓ ${key.name || key}: resolved`, instance);
      } catch (error) {
        this.logger.error(`✗ ${key.name || key}: failed to resolve`, error);
      }
    });
  }

  inspectContainer() {
    // Access container registrations (internal API, only in development builds)
    const registrations = (this.container.root as any)._resolvers;
    this.logger.debug('Container registrations:', registrations);
  }
}
```

### Router Debugging

Enable router debugging:

```typescript
import Aurelia, { LoggerConfiguration, LogLevel } from 'aurelia';
import { RouterConfiguration } from '@aurelia/router';
import { MyApp } from './my-app';

Aurelia
  .register(
    RouterConfiguration,
    LoggerConfiguration.create({ level: LogLevel.debug }) // Enable router logging
  )
  .app(MyApp)
  .start();
```

Add router event listeners:

```typescript
import { IDisposable, IEventAggregator, resolve } from '@aurelia/kernel';

export class RouterDebugger {
  private ea = resolve(IEventAggregator);
  private subscriptions: IDisposable[] = [];

  binding() {
    this.subscriptions = [
      this.ea.subscribe('au:router:navigation-start', (event) => {
        console.log('Navigation started:', event);
      }),

      this.ea.subscribe('au:router:navigation-end', (event) => {
        console.log('Navigation completed:', event);
      }),

      this.ea.subscribe('au:router:navigation-error', (event) => {
        console.error('Navigation error:', event);
      })
    ];
  }

  unbinding() {
    this.subscriptions.forEach(sub => sub.dispose());
  }
}
```

## Common Issues and Solutions

### Template Compilation Errors

**Issue:** Template fails to compile
```
Error: AUR0155: Expression error: unexpected end of expression: "save("
```

**Solutions:**
1. Check for unfinished expressions, such as a missing parenthesis
2. Check the names of binding commands
3. Ensure proper binding syntax

```html
<!-- ✗ Incorrect -->
<button click.trigger="save(">Save</button>

<!-- ✓ Correct -->
<button click.trigger="save()">Save</button>
```

### Binding Failures

**Issue:** Properties not updating in the view

**Debug steps:**
1. Check property observability:

```typescript
// ✗ Method: ${count()} doesn't update when items changes
export class MyComponent {
  items = [];
  count() { return this.items.length; }
}

// ✓ Getter: ${count} updates
export class MyComponent {
  items = [];
  get count() { return this.items.length; }
}
```

2. Verify binding mode:

```html
<!-- One-time binding won't update -->
<input value.one-time="name">

<!-- Two-way binding for input -->
<input value.bind="name">
```

### Custom Element Issues

**Issue:** Custom element not recognized

**Solutions:**
1. Verify import and registration:

```html
<!-- ✗ Missing import -->
<my-element></my-element>

<!-- ✓ Proper import -->
<import from="./my-element"></import>
<my-element></my-element>
```

2. Check naming conventions:

```typescript
// my-element.ts, next to my-element.html

// ✗ Incorrect naming
export class MyWidget {} // Doesn't match the file name

// ✓ Correct naming
export class MyElement {}
```

If the names don't match, `my-element.html` isn't used. With `@customElement('my-element')` above such a class, the element is known, but it stays empty.

### Memory Leaks

**Issue:** Components not being garbage collected

**Solutions:**
1. Properly dispose of subscriptions:

```typescript
import { IDisposable, IEventAggregator, resolve } from '@aurelia/kernel';

export class MyComponent {
  private eventAggregator = resolve(IEventAggregator);
  private subscriptions: IDisposable[] = [];

  attached() {
    const subscription = this.eventAggregator.subscribe('event', () => { /* handler */ });
    this.subscriptions.push(subscription);
  }

  detaching() {
    this.subscriptions.forEach(sub => sub.dispose());
    this.subscriptions.length = 0;
  }
}
```

2. Remove event listeners:

```typescript
export class MyComponent {
  private handleClick = () => { /* handler */ };

  attached() {
    document.addEventListener('click', this.handleClick);
  }

  detaching() {
    document.removeEventListener('click', this.handleClick);
  }
}
```

## Performance Debugging

### Component Rendering Performance

Use Chrome DevTools Performance tab:

1. Record performance during navigation
2. Look for long tasks and forced reflows
3. Identify component lifecycle bottlenecks

### Binding Expression Performance

Debug slow binding expressions:

```typescript
import { computed } from '@aurelia/runtime';

export class MyComponent {
  items = [];

  // ✗ Runs again when the array or a property that it reads from an item changes
  get expensiveComputation() {
    return this.items.filter(item => isMatch(item)); // complex logic
  }

  // ✓ Runs again only when the array changes
  @computed('items', 'items.length')
  get optimizedComputation() {
    return this.items.filter(item => isMatch(item)); // complex logic
  }
}
```

### Memory Usage Analysis

Monitor memory usage in DevTools:

1. Use Memory tab to take heap snapshots
2. Compare snapshots to identify leaks
3. Look for detached DOM nodes

## Build and Bundler Issues

### Webpack Issues

**Issue:** Module resolution errors

**Debug steps:**
1. Check resolve configuration:

```javascript
resolve: {
  extensions: ['.ts', '.js'],
  modules: ['src', 'node_modules']
}
```

2. Verify loader order:

```javascript
rules: [
  {
    test: /\.ts$/,
    use: ['ts-loader', '@aurelia/webpack-loader'],
    exclude: /node_modules/
  }
]
```

### Vite Issues

**Issue:** Import resolution problems

**Solutions:**
1. Check Vite configuration:

```javascript
import { defineConfig } from 'vite';
import aurelia from '@aurelia/vite-plugin';

export default defineConfig({
  plugins: [
    aurelia({
      enableConventions: true
    })
  ]
});
```

2. Verify file extensions in imports:

```typescript
// ✓ Vite finds TypeScript and JavaScript files without an extension
import { MyService } from './my-service';

// ✗ Missing extension of a style sheet
import './styles';

// ✓ Include extension
import './styles.css';
```

## Runtime Error Patterns

### Common Error Messages

**"Cannot read properties of undefined"**
- Check the getters and methods of the component. A binding such as `${user.profile.name}` renders nothing if `user` is undefined, and throws AUR0114 only with `strict: true`
- Use safe navigation: `user?.profile?.name`
- Add null checks in computed properties

**"Cyclic dependency found"**
- Review service dependencies
- Use factory patterns or lazy injection
- Break circular references

**"Attempted to jitRegister an interface"**
- Check dependency injection setup
- Verify service registration
- Ensure proper imports

### Error Boundary Pattern

Aurelia has no hook that catches the errors of other components. A component can run an action, though, and show an error if the action fails:

```typescript
import { bindable } from '@aurelia/runtime-html';
import { ILogger, resolve } from '@aurelia/kernel';

export class ErrorBoundary {
  @bindable action: () => unknown;
  private logger = resolve(ILogger);
  hasError = false;
  error: Error | null = null;

  binding() {
    return this.retry();
  }

  async retry() {
    this.hasError = false;
    try {
      await this.action();
    } catch (error) {
      this.hasError = true;
      this.error = error as Error;
      this.logger.error('Component error caught:', error);

      // Report to error tracking service
      // this.errorTracker.captureException(error);
    }
  }
}
```

```html
<template>
  <div if.bind="hasError" class="error-boundary">
    <h2>Something went wrong</h2>
    <p>${error.message}</p>
    <button click.trigger="retry()">Retry</button>
  </div>
  <div else>
    <au-slot></au-slot>
  </div>
</template>
```

```html
<error-boundary action.bind="() => loadOrders()">
  <p repeat.for="order of orders">${order.name}</p>
</error-boundary>
```

## Testing and Debugging

### Unit Test Debugging

Debug unit tests with proper setup:

```typescript
import { ConsoleSink, CustomElement, LoggerConfiguration, LogLevel } from 'aurelia';
import { createFixture } from '@aurelia/testing';
import { MyComponent } from './my-component';

describe('MyComponent', () => {
  it('should render correctly', async () => {
    const { getBy, startPromise, stop } = createFixture(
      '<my-component></my-component>',
      class {},
      [
        MyComponent,
        // Enable debug logging in tests
        LoggerConfiguration.create({ level: LogLevel.debug, sinks: [ConsoleSink] })
      ]
    );

    await startPromise;

    // Debug component state
    console.log('Component instance:', CustomElement.for(getBy('my-component')).viewModel);
    
    await stop(true);
  });
});
```

### Integration Test Debugging

Use browser debugging for integration tests:

```typescript
// Set debugger breakpoints in tests
it('should handle user interaction', async () => {
  const { getBy } = createFixture(/* ... */);
  
  debugger; // Browser will pause here
  
  const button = getBy('button');
  button.click();
  
  // Continue debugging...
});
```

## Advanced Debugging Techniques

### Custom Debug Panel

Create a development-only debug panel:

```typescript
import { IContainer, ILogger, resolve } from '@aurelia/kernel';
import { CustomElement } from '@aurelia/runtime-html';

export class DebugPanel {
  private container = resolve(IContainer);
  private logger = resolve(ILogger);
  
  visible = false;
  selectedComponent: any = null;

  inspectComponent(element: HTMLElement) {
    const controller = CustomElement.for(element, { optional: true });
    if (controller) {
      this.selectedComponent = {
        viewModel: controller.viewModel,
        bindings: controller.bindings,
        scope: controller.scope,
        element: element
      };
      this.visible = true;
    }
  }

  logContainerState() {
    // Log all registered services (internal API, only in development builds)
    const registrations = (this.container.root as any)._resolvers;
    this.logger.debug('Container state:', registrations);
  }
}
```

### Performance Monitoring

Add performance monitoring:

```typescript
export class PerformanceMonitor {
  private marks = new Map<string, number>();

  startTiming(label: string) {
    this.marks.set(label, performance.now());
  }

  endTiming(label: string) {
    const start = this.marks.get(label);
    if (start) {
      const duration = performance.now() - start;
      console.log(`${label}: ${duration.toFixed(2)}ms`);
      this.marks.delete(label);
    }
  }

  measureComponentLifecycle(component: any) {
    const originalCreated = component.created;
    const originalBound = component.bound;
    const originalAttached = component.attached;

    component.created = (...args: unknown[]) => {
      this.startTiming(`${component.constructor.name}.created`);
      const result = originalCreated?.apply(component, args);
      this.endTiming(`${component.constructor.name}.created`);
      return result;
    };

    // Similar for other lifecycle methods...
  }
}
```

### Network Request Debugging

Monitor and debug HTTP requests:

```typescript
import { resolve } from '@aurelia/kernel';
import { IHttpClient } from '@aurelia/fetch-client';

export class HttpDebugger {
  private http = resolve(IHttpClient);

  setupRequestInterception() {
    const originalFetch = this.http.fetch;
    
    this.http.fetch = async (input, init) => {
      console.log('HTTP Request:', input, init);
      const start = performance.now();
      
      try {
        const response = await originalFetch.call(this.http, input, init);
        const duration = performance.now() - start;
        console.log(`HTTP Response (${duration.toFixed(2)}ms):`, response);
        return response;
      } catch (error) {
        const duration = performance.now() - start;
        console.error(`HTTP Error (${duration.toFixed(2)}ms):`, error);
        throw error;
      }
    };
  }
}
```

## Best Practices

### Debugging Strategy

1. **Start Small**: Isolate issues to the smallest possible scope
2. **Use Logging**: Implement comprehensive logging throughout your app
3. **Reproduce Consistently**: Create reliable reproduction steps
4. **Check Dependencies**: Verify all service registrations and imports
5. **Use TypeScript**: Catch errors at compile time

### Development Workflow

1. Enable all development features (source maps, logging, dev bundles)
2. Use browser developer tools effectively
3. Write unit tests for complex logic
4. Monitor performance regularly
5. Set up error tracking for production

### Error Prevention

1. Use TypeScript strict mode
2. Implement proper error boundaries
3. Validate inputs and handle edge cases
4. Use defensive programming techniques
5. Regular code reviews focusing on error scenarios

## Conclusion

Effective debugging in Aurelia 2 requires understanding the framework's architecture, using appropriate tools, and following systematic troubleshooting approaches. By implementing the techniques and strategies outlined in this guide, you'll be able to identify and resolve issues more efficiently, leading to more robust and maintainable applications.

Remember that good debugging practices start with good development practices—clear code structure, comprehensive testing, and proper error handling will prevent many issues before they become debugging challenges.