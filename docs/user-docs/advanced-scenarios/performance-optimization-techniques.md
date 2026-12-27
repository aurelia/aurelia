# Performance Optimization Techniques

This guide covers advanced performance optimization techniques for Aurelia applications, including framework-specific optimizations, build configuration, and best practices for high-performance applications.

## Framework-Specific Optimizations

### Update Performance

Use synchronous batching to group related state changes:

#### Synchronous Batching

`batch()` collects changes per observer and delivers them to that observer's subscribers at the synchronous batch boundary. Different properties still notify separately:

```typescript
import { batch } from 'aurelia';

// Defer change notifications to subscribers while making these assignments
batch(() => {
  component.prop = someValue;
  component2.prop = someOtherValue;
});

// Direct DOM writes happen immediately; batch() does not schedule a frame
element1.style.left = '100px';
element2.style.top = '200px';
element3.textContent = 'Updated';
```

The callback and its notification flush run synchronously. Property change callbacks such as `@observable`'s `firstNameChanged` still run during assignments. A batch does not make the changes an atomic transaction. See [managing state updates with batch](../getting-to-know-aurelia/synchronous-binding-system.md#managing-state-updates-with-batch) and [nested batches](../getting-to-know-aurelia/synchronous-binding-system.md#nested-batches) for the timing rules.

### State Management Performance

#### Memoization System

Use the built-in memoization system for expensive computations:

```typescript
import { customElement } from 'aurelia';
import { createStateMemoizer, fromState } from '@aurelia/state';

// Single selector memoization
const selectTotal = createStateMemoizer(
  (state: AppState) => state.items,
  (items) => items.reduce((sum, item) => sum + item.value, 0)
);

// Usage in component
@customElement('dashboard')
export class Dashboard {
  @fromState(selectTotal) total: number;
}
```

#### Shared Memoization

Share memoized selectors across components for better performance:

```typescript
import { customElement } from 'aurelia';
import { createStateMemoizer, fromState } from '@aurelia/state';

// Define once, use everywhere
const selectFilteredItems = createStateMemoizer(
  (state: AppState) => state.items,
  (state: AppState) => state.filter,
  (items, filter) => items.filter(item => item.category === filter)
);

// Multiple components share the same computation
@customElement('item-list')
export class ItemList {
  @fromState(selectFilteredItems) items: Item[];
}

@customElement('item-count')
export class ItemCount {
  @fromState(selectFilteredItems) items: Item[];
  
  get count(): number {
    return this.items.length;
  }
}
```

### Computed Observer Performance

#### Sync vs Async Flush Modes

Choose the appropriate flush mode for computed properties:

```typescript
// Async mode (default) - better performance for most cases
@computed()
get expensiveCalculation(): number {
  return this.complexComputation();
}

// Sync mode - for critical computations that need immediate updates
@computed({ flush: 'sync' })
get criticalValue(): number {
  return this.criticalComputation();
}

// Deep observation - watch nested property changes
@computed({ deps: ['items'], deep: true })
get nestedTotal(): number {
  return this.items.reduce((sum, item) => sum + item.value, 0);
}
```

#### Computed Property Optimization

Optimize computed properties for better performance:

```typescript
import { computed } from 'aurelia';

export class OptimizedComponent {
  // While it is bound, the result is cached.
  // It is only calculated again after input1 or input2 has changed.
  @computed()
  get optimizedCalculation(): number {
    return this.expensiveComputation(this.input1, this.input2);
  }
}
```

#### Manual computed dependencies declaration

[Read more on `@computed` decorator here](../essentials/reactivity.md#decorator-computed).

### Watch Performance Optimization

#### Efficient Watch Expressions

Use efficient watch expressions to minimize performance impact:

```typescript
import { computed, watch } from 'aurelia';

export class OptimizedWatching {
  // Good: Watch specific properties
  @watch('user.profile.name')
  onUserNameChange(newName: string): void {
    this.updateDisplay(newName);
  }

  // Better: Use computed properties for complex expressions
  @computed()
  get userDisplayName(): string {
    return `${this.user.profile.firstName} ${this.user.profile.lastName}`;
  }

  @watch('userDisplayName')
  onDisplayNameChange(newName: string): void {
    this.updateDisplay(newName);
  }
}
```

#### Watch Flush Timing

Control when watch callbacks execute:

```typescript
// Async flush (default) - better performance
@watch('counter')
onCounterChange(newValue: number): void {
  // Executes in next microtask
  this.performUpdate(newValue);
}

// Sync flush - for critical updates
@watch('criticalValue', { flush: 'sync' })
onCriticalValueChange(newValue: number): void {
  // Executes immediately
  this.updateCriticalUI(newValue);
}
```

### Binding Behaviors for Performance

#### Throttle Binding Behavior

Limit how often a binding updates, useful for expensive operations triggered by user input:

```html
<!-- Throttle search updates - max once every 300ms -->
<input type="text"
       value.bind="searchQuery & throttle:300">

<!-- Throttle scroll position updates -->
<div scroll.trigger="handleScroll($event) & throttle:100">
  <!-- Content -->
</div>

<!-- Multiple values: delay and signal name -->
<input value.bind="filterText & throttle:200:'filter-changed'">
```

```typescript
import { customElement, observable } from 'aurelia';

@customElement('search-box')
export class SearchBox {
  @observable searchQuery = '';

  // This will only be called max once every 300ms
  searchQueryChanged(newValue: string): void {
    this.performExpensiveSearch(newValue);
  }

  private performExpensiveSearch(query: string): void {
    // Expensive API call or computation
  }
}
```

#### Debounce Binding Behavior

Delay binding updates until user stops typing, ideal for search-as-you-type:

```html
<!-- Wait 500ms after user stops typing before updating -->
<input type="text"
       value.bind="searchTerm & debounce:500">

<!-- Debounce with custom signal -->
<textarea value.bind="content & debounce:1000:'content-saved'">
</textarea>
```

```typescript
import { customElement, observable } from 'aurelia';

@customElement('live-search')
export class LiveSearch {
  @observable searchTerm = '';
  results: any[] = [];

  // Only called 500ms after user stops typing
  async searchTermChanged(newValue: string): Promise<void> {
    if (newValue.length < 3) return;

    // This expensive API call only fires after user stops typing
    const results = await this.searchAPI.query(newValue);

    // A late answer must not replace the results of a newer search
    if (newValue === this.searchTerm) this.results = results;
  }
}
```

**Performance Tips:**
- Use **throttle** for continuous events (scroll, mousemove, resize)
- Use **debounce** for discrete user input (typing, form fields)
- Throttle allows periodic updates; debounce waits for quiet period
- Default delay is 200ms if not specified

### Virtual Repeat Performance

#### Optimize Virtual Repeat for Large Collections

Configure virtual-repeat inline for optimal performance with large datasets. It needs [the UI virtualization plugin](../developer-guides/ui-virtualization.md#installation) and a container with a limited size and `overflow: auto`:

```html
<!-- Fixed item height - best performance -->
<div virtual-repeat.for="item of items; item-height: 60; buffer-size: 2">
  <item-view item.bind="item"></item-view>
</div>

<!-- Horizontal layout - the container needs white-space: nowrap -->
<div virtual-repeat.for="item of items; layout: horizontal; item-width: 200; buffer-size: 2"
     style="display: inline-block; width: 200px;">
  <item-card item.bind="item"></item-card>
</div>

<!-- Configure minimum views -->
<div virtual-repeat.for="item of items; item-height: 80; min-views: 15">
  <item-row item.bind="item"></item-row>
</div>
```

#### Virtual Repeat with Variable Heights

For items with varying heights, enable the `variable-height` option:

```html
<!-- Variable height support - Aurelia will measure each item -->
<div virtual-repeat.for="item of items; variable-height: true; buffer-size: 2">
  <!-- flow-root keeps the margins of the content inside, where they are measured -->
  <div class="item" style="display: flow-root;">
    <h3>${item.title}</h3>
    <p>${item.description}</p>
    <!-- Heights can vary based on content -->
  </div>
</div>

<!-- Variable width for horizontal layouts -->
<div virtual-repeat.for="item of items; layout: horizontal; variable-width: true; buffer-size: 2"
     style="display: inline-block;">
  <item-card item.bind="item"></item-card>
</div>
```

**Performance Note:** Variable sizing has more overhead than fixed sizing. Use fixed heights when possible for best performance.

## Build Optimization

### Bundle Size Optimization

#### Tree Shaking Configuration

Configure your bundler for optimal tree shaking:

```javascript
// webpack.config.js
module.exports = {
  optimization: {
    usedExports: true,
    sideEffects: true,
    minimize: true,
  },
  resolve: {
    mainFields: ['module', 'main']
  }
};
```

#### Selective Imports

Import only what you need from Aurelia packages:

```typescript
// Good: Import specific functions
import { observable, computed } from 'aurelia';

// Better: Import from specific modules
import { observable } from '@aurelia/runtime';
import { computed } from '@aurelia/runtime';
```

### Code Splitting

#### Route-Based Code Splitting

Split your application by routes for better loading performance:

```typescript
import { route } from '@aurelia/router';

// Lazy load route components
@route({
  routes: [
    { path: '', component: () => import('./home') },
    { path: 'dashboard', component: () => import('./dashboard') },
    { path: 'settings', component: () => import('./settings') }
  ]
})
export class App { }
```

#### Component-Based Code Splitting

Split large components into separate chunks:

```typescript
import { customElement } from 'aurelia';

// Dynamic component loading
@customElement({
  name: 'lazy-component',
  template: '<au-compose component.bind="heavyComponent"></au-compose>'
})
export class LazyComponent {
  private heavyComponent: Promise<any>;
  
  binding(): void {
    // au-compose needs the component class, not the whole module
    this.heavyComponent = import('./heavy-component').then(m => m.HeavyComponent);
  }
}
```

### Production Optimization

#### Minification and Compression

Configure production builds for optimal performance:

```javascript
// vite.config.js
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    minify: 'terser', // needs: npm install --save-dev terser
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/node_modules\/(@aurelia|aurelia)\//.test(id)) return 'vendor';
          if (/node_modules\/(lodash|date-fns)\//.test(id)) return 'utils';
        }
      }
    }
  }
});
```

#### Service Worker Integration

Implement caching strategies for better performance:

```javascript
// service-worker.js
self.addEventListener('fetch', (event) => {
  if (event.request.method === 'GET' && event.request.url.includes('/api/')) {
    // Answer from the cache, and refresh the cache for the next request
    event.respondWith(
      caches.open('api-cache').then(cache => {
        return cache.match(event.request).then(cached => {
          const fresh = fetch(event.request).then(response => {
            if (response.ok) {
              cache.put(event.request, response.clone());
            }
            return response;
          });
          if (cached) {
            // Keep the worker alive for the refresh. It may fail when offline
            event.waitUntil(fresh.catch(() => {}));
            return cached;
          }
          return fresh;
        });
      })
    );
  }
});
```

## Memory Management

### Component Cleanup

#### Proper Event Listener Cleanup

```typescript
import { customElement } from 'aurelia';

@customElement('event-component')
export class EventComponent {
  private resizeHandler = this.onResize.bind(this);
  
  attached(): void {
    window.addEventListener('resize', this.resizeHandler);
  }
  
  detaching(): void {
    window.removeEventListener('resize', this.resizeHandler);
  }
  
  private onResize(): void {
    // Handle resize
  }
}
```

#### Subscription Management

```typescript
import { resolve } from '@aurelia/kernel';
import { IDisposable, IEventAggregator } from '@aurelia/kernel';
import { customElement } from 'aurelia';

@customElement('subscription-component')
export class SubscriptionComponent {
  private eventAggregator = resolve(IEventAggregator);
  private subscriptions: IDisposable[] = [];

  attached(): void {
    this.subscriptions.push(
      this.eventAggregator.subscribe('event', this.handleEvent.bind(this))
    );
  }

  detaching(): void {
    this.subscriptions.forEach(sub => sub.dispose());
    this.subscriptions = [];
  }

  private handleEvent(data: unknown): void {
    // Handle event
  }
}
```

### Memory Leak Prevention

#### Avoid Circular References

```typescript
// Avoid this pattern
export class Parent {
  children: Child[] = [];
  
  addChild(child: Child): void {
    child.parent = this; // Circular reference
    this.children.push(child);
  }
}

// Better approach
export class Parent {
  children: Child[] = [];
  
  addChild(child: Child): void {
    child.setParent(this);
    this.children.push(child);
  }
  
  dispose(): void {
    this.children.forEach(child => child.setParent(null));
    this.children = [];
  }
}
```

#### WeakMap for Metadata

Use WeakMap for storing metadata that should be garbage collected:

```typescript
const componentMetadata = new WeakMap<object, ComponentMetadata>();

export class MetadataManager {
  static setMetadata(component: object, metadata: ComponentMetadata): void {
    componentMetadata.set(component, metadata);
  }
  
  static getMetadata(component: object): ComponentMetadata | undefined {
    return componentMetadata.get(component);
  }
}
```

### Observable Batching

#### Batch Multiple State Changes

When making multiple property changes, use `batch()` to defer change notifications to subscribers until the callback finishes. Repeated writes to the same observed property are coalesced; different properties still notify their own subscribers:

```typescript
import { batch, observable } from '@aurelia/runtime';
import { customElement } from 'aurelia';

@customElement('user-profile')
export class UserProfile {
  @observable firstName = '';
  @observable lastName = '';
  @observable email = '';
  @observable phoneNumber = '';

  // Without batching: each changed property notifies its subscribers during assignment
  updateUserWithoutBatch(data: UserData): void {
    this.firstName = data.firstName;
    this.lastName = data.lastName;
    this.email = data.email;
    this.phoneNumber = data.phoneNumber;
  }

  // With batching: notifications for each changed property wait until the batch boundary
  updateUserWithBatch(data: UserData): void {
    batch(() => {
      this.firstName = data.firstName;
      this.lastName = data.lastName;
      this.email = data.email;
      this.phoneNumber = data.phoneNumber;
    });
  }
}
```

Batching does not merge the four property observers into one: each notifies its own subscribers. The `@observable` decorator's direct change callbacks, such as `firstNameChanged`, are separate from these subscriber notifications and are not deferred by `batch()`.

#### Batch Array Mutations

For an array observed by `repeat.for`, batch multiple `push` and `splice` operations so its collection subscribers process the accumulated changes at the batch boundary:

```typescript
import { batch, observable } from '@aurelia/runtime';
import { customElement } from 'aurelia';

@customElement('todo-list')
export class TodoList {
  @observable items: TodoItem[] = [];

  // Batch multiple array operations
  bulkUpdate(updates: TodoUpdate[]): void {
    batch(() => {
      for (const update of updates) {
        if (update.action === 'add') {
          this.items.push(update.item);
        } else if (update.action === 'remove') {
          const index = this.items.indexOf(update.item);
          if (index > -1) this.items.splice(index, 1);
        } else if (update.action === 'update') {
          Object.assign(update.item, update.changes);
        }
      }
      // Array mutations are coalesced into a collection notification when needed
      // Observed item properties changed by Object.assign notify separately
    });
  }
}
```

**Performance Benefits:**
- Coalesces repeated changes to the same observed property or collection
- Reduces intermediate binding updates from those subscriber notifications
- Particularly effective for multiple mutations of the same observed array
- Keeps notification delivery synchronous at each batch boundary

## Large Data Handling

### Pagination Strategies

#### Virtual Pagination

```typescript
import { customElement } from 'aurelia';

@customElement('virtual-pagination')
export class VirtualPagination {
  private allItems: Item[] = [];
  private pageSize = 50;
  private currentPage = 0;
  
  get visibleItems(): Item[] {
    const start = this.currentPage * this.pageSize;
    const end = start + this.pageSize;
    return this.allItems.slice(start, end);
  }
  
  loadMoreItems(): void {
    if (this.hasMoreItems) {
      this.currentPage++;
    }
  }
  
  get hasMoreItems(): boolean {
    return (this.currentPage + 1) * this.pageSize < this.allItems.length;
  }
}
```

#### Infinite Scroll

```typescript
import { observable } from '@aurelia/runtime';
import { customElement } from 'aurelia';

interface IDataService {
  getItems(offset: number, limit: number): Promise<Item[]>;
}

@customElement('infinite-scroll')
export class InfiniteScroll {
  private loadingMore = false;
  private hasMore = true;
  private scrollContainer!: HTMLElement;

  @observable items: Item[] = [];

  private scrollHandler = this.onScroll.bind(this);

  attached(): void {
    this.scrollContainer.addEventListener('scroll', this.scrollHandler);

    // An empty list can't scroll, so the first items are loaded here.
    // They have to fill the container. Otherwise, load more than 20 at a time
    this.onScroll();
  }

  detaching(): void {
    this.scrollContainer.removeEventListener('scroll', this.scrollHandler);
  }

  private onScroll(): void {
    if (this.loadingMore || !this.hasMore) return;

    const { scrollTop, scrollHeight, clientHeight } = this.scrollContainer;
    const threshold = 200;

    if (scrollTop + clientHeight >= scrollHeight - threshold) {
      void this.loadMoreItems();
    }
  }

  private async loadMoreItems(): Promise<void> {
    this.loadingMore = true;

    try {
      // Fetch from your data service
      const newItems = await this.fetchItems(this.items.length, 20);
      this.items.push(...newItems);
      this.hasMore = newItems.length === 20;
    } finally {
      this.loadingMore = false;
    }
  }

  private async fetchItems(offset: number, limit: number): Promise<Item[]> {
    // Your API call here
    return [] as Item[];
  }
}
```

### Data Streaming

#### Streaming Large Datasets

Process a bounded chunk synchronously, then yield to a later browser task. `batch()` does not schedule work or keep a batch open across `await`; a single `push(...chunk)` needs no additional batching.

```typescript
import { customElement } from 'aurelia';

@customElement('data-stream')
export class DataStream {
  private items: Item[] = [];
  private processingQueue: Item[] = [];

  async loadData(): Promise<void> {
    const stream = this.getStreamingData();

    for await (const chunk of stream) {
      this.processingQueue.push(...chunk);

      // Process bounded chunks, yielding between them
      while (this.processingQueue.length >= 100) {
        await this.processBatch();
      }
    }

    // Process remaining items
    while (this.processingQueue.length > 0) {
      await this.processBatch();
    }
  }

  private async processBatch(): Promise<void> {
    const chunk = this.processingQueue.splice(0, 100);
    this.items.push(...chunk);

    // Yield to a later browser task before processing more items
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  }

  private async *getStreamingData(): AsyncGenerator<Item[]> {
    // Your streaming data source
    // Example: fetch data in chunks from API
    yield [] as Item[];
  }
}
```

The timer gives other browser work a chance to run; it does not guarantee a paint between chunks.

## Performance Monitoring

### Runtime Performance Profiling

#### Performance Metrics Collection

```typescript
class PerformanceMetrics {
  private metrics: Map<string, number[]> = new Map();
  
  measure<T>(name: string, fn: () => T): T {
    const start = performance.now();
    const result = fn();
    const end = performance.now();
    
    if (!this.metrics.has(name)) {
      this.metrics.set(name, []);
    }
    
    this.metrics.get(name)!.push(end - start);
    return result;
  }
  
  getAverageTime(name: string): number {
    const times = this.metrics.get(name) || [];
    return times.reduce((sum, time) => sum + time, 0) / times.length;
  }
  
  getPercentile(name: string, percentile: number): number {
    const times = this.metrics.get(name) || [];
    const sorted = times.sort((a, b) => a - b);
    const index = Math.floor(sorted.length * percentile / 100);
    return sorted[index];
  }
}
```

## Real-World Performance Scenarios

### Scenario 1: Optimized Data Grid

Build a high-performance data grid with 10,000+ rows:

```typescript
import { computed, customElement } from 'aurelia';

@customElement({
  name: 'data-grid',
  template: `
    <div class="grid-container">
      <div class="grid-header">
        <input type="text"
               value.bind="filterText & debounce:300"
               placeholder="Search...">
      </div>

      <div class="grid-body" style="height: 500px; overflow: auto;">
        <div class="grid-row" style="height: 40px;"
             virtual-repeat.for="row of filteredRows; item-height: 40; buffer-size: 2">
          <span>\${row.id}</span>
          <span>\${row.name}</span>
          <span>\${row.email}</span>
        </div>
      </div>
    </div>
  `
})
export class DataGrid {
  rows: DataRow[] = [];
  filterText = '';

  @computed({ deps: ['rows.length', 'filterText'] })
  get filteredRows(): DataRow[] {
    if (!this.filterText) return this.rows;

    const search = this.filterText.toLowerCase();
    return this.rows.filter(row =>
      row.name.toLowerCase().includes(search) ||
      row.email.toLowerCase().includes(search)
    );
  }
}
```

**Performance Features Used:**
- `debounce` prevents filtering on every keystroke
- `virtual-repeat` renders only visible rows
- `@computed` with explicit deps caches filter results
- Fixed `item-height` enables optimal scrolling

### Scenario 2: Real-Time Dashboard Updates

Handle high-frequency updates efficiently:

```typescript
import { batch, observable, queueRecurringTask } from '@aurelia/runtime';
import { customElement, resolve } from 'aurelia';
import { PLATFORM } from 'aurelia';

@customElement('live-dashboard')
export class LiveDashboard {
  @observable metrics: DashboardMetrics = {
    activeUsers: 0,
    requestsPerSecond: 0,
    errorRate: 0,
    avgResponseTime: 0
  };

  private updateTask?: any;

  attaching(): void {
    // Schedule recurring metric updates
    this.updateTask = queueRecurringTask(() => {
      this.updateMetrics();
    }, { interval: 1000 });
  }

  detaching(): void {
    this.updateTask?.cancel();
  }

  private updateMetrics(): void {
    // Fetch latest metrics from API
    const newMetrics = this.fetchLatestMetrics();

    // Defer change notifications to subscribers while assigning the metrics
    batch(() => {
      this.metrics.activeUsers = newMetrics.activeUsers;
      this.metrics.requestsPerSecond = newMetrics.requestsPerSecond;
      this.metrics.errorRate = newMetrics.errorRate;
      this.metrics.avgResponseTime = newMetrics.avgResponseTime;
    });
  }

  private fetchLatestMetrics(): DashboardMetrics {
    // API call
    return {} as DashboardMetrics;
  }
}
```

**Performance Features Used:**
- `batch()` defers change notifications to subscribers until the assignments finish; each changed metric notifies separately
- Persistent task with delay for regular updates
- Task cancellation on component detach prevents leaks

### Scenario 3: Image Gallery with Lazy Loading

Optimize large image galleries:

```html
<!-- image-gallery.html -->
<div class="gallery" style="overflow: auto; white-space: nowrap;">
  <div virtual-repeat.for="image of images; layout: horizontal; item-width: 200; buffer-size: 2"
       style="display: inline-block; width: 200px;">
    <img src.bind="image.thumbnail"
         style="width: 200px; height: 200px; object-fit: contain;"
         loading="lazy"
         alt="${image.title}">
  </div>
</div>
```

```typescript
import { customElement } from 'aurelia';

@customElement('image-gallery')
export class ImageGallery {
  images: GalleryImage[] = [];

  async attached(): Promise<void> {
    // Load images in chunks
    await this.loadImagesInChunks();
  }

  private async loadImagesInChunks(): Promise<void> {
    const chunkSize = 50;
    const allImages = await this.fetchAllImageMetadata();

    for (let i = 0; i < allImages.length; i += chunkSize) {
      const chunk = allImages.slice(i, i + chunkSize);

      // Add a chunk, then yield to a later browser task
      this.images.push(...chunk);
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }

  private async fetchAllImageMetadata(): Promise<GalleryImage[]> {
    // Fetch from API
    return [] as GalleryImage[];
  }
}
```

**Performance Features Used:**
- A fixed `item-width` with `object-fit: contain` handles different aspect ratios
- Native lazy loading with `loading="lazy"`
- Yielding between chunks gives other browser work a chance to run
- Chunked loading limits work per iteration; it does not guarantee a paint between chunks

### Scenario 4: Complex Form with Validation

Optimize forms with many fields:

```typescript
import { batch, computed, observable } from '@aurelia/runtime';
import { customElement } from 'aurelia';

@customElement({
  name: 'complex-form',
  // Debounce validation to avoid excessive checks
  template: `
    <form>
      <input value.bind="formData.personalInfo.firstName & debounce:200">
      <input value.bind="formData.personalInfo.lastName & debounce:200">
      <input value.bind="formData.personalInfo.email & debounce:300">
      <!-- More fields... -->
    </form>
  `
})
export class ComplexForm {
  @observable formData: FormData = {
    personalInfo: {},
    address: {},
    preferences: {},
    settings: {}
  };

  loadFormData(data: FormData): void {
    // Defer change notifications to subscribers while loading the fields
    batch(() => {
      Object.assign(this.formData.personalInfo, data.personalInfo);
      Object.assign(this.formData.address, data.address);
      Object.assign(this.formData.preferences, data.preferences);
      Object.assign(this.formData.settings, data.settings);
    });
  }

  @computed({ flush: 'async' })
  get isFormValid(): boolean {
    // Expensive validation runs asynchronously
    return this.validateAllFields();
  }

  private validateAllFields(): boolean {
    // Validation logic
    return true;
  }
}
```

**Performance Features Used:**
- `debounce` on inputs reduces validation frequency
- `batch()` when loading initial form data
- Async flush for validation computation
- Object.assign for efficient property updates

## Best Practices Summary

### 1. Framework Usage
- Use `batch` for multiple mutations of the same observed array
- Implement memoization with `createStateMemoizer` for expensive state computations
- Choose appropriate flush modes (`sync` or `async`) for computed properties
- Optimize watch expressions and prefer computed properties
- Use `throttle` for continuous events, `debounce` for discrete user input
- Enable `deep` observation only when needed for nested objects

### 2. Memory Management
- Always clean up event listeners and subscriptions in `detaching()`
- Use WeakMap for metadata storage that should be garbage collected
- Avoid circular references or use explicit cleanup
- Cancel persistent tasks when components detach
- Monitor memory usage during development

### 3. Data Handling
- Implement virtual-repeat for lists with 100+ items
- Use fixed `item-height` for best virtual-repeat performance
- Enable `variable-height` only when necessary
- Use pagination or infinite scroll for large datasets
- Yield between chunks of long-running data processing; `batch()` itself is synchronous
- Stream large datasets when possible using task queue

### 4. Binding Optimization
- Use `debounce` on form inputs (300-500ms for text, 200ms for other fields)
- Use `throttle` on scroll/resize/mousemove handlers (100-200ms)
- Batch multiple observable changes with `batch()`
- Prefer `@computed` with explicit `deps` over complex expressions in templates
- Use `flush: 'async'` (default) unless immediate updates are critical

### 5. Build Optimization
- Configure tree shaking properly in your bundler
- Use code splitting for routes and large components
- Optimize bundle size with selective imports
- Implement service worker caching for production apps
- Minify and compress assets

### 6. Performance Monitoring
- Monitor component lifecycle performance
- Track memory usage patterns with browser DevTools
- Use performance metrics to identify bottlenecks
- Test with realistic data volumes

These optimization techniques will help you build high-performance Aurelia applications that scale well and provide excellent user experiences.
