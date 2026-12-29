---
description: >-
  Master list rendering in Aurelia with repeat.for. Learn efficient data binding,
  performance optimization, advanced patterns, and real-world techniques for
  dynamic collections including arrays, maps, sets, and custom data structures.
---

# List Rendering

The `repeat.for` binding turns collection data into efficient, reactive UI. Aurelia observes changes and reuses row views, keeping DOM work focused on what changed. Built-in values such as `$index` and `$first` keep common list patterns straightforward in the template.

## Core Concepts

### The `repeat.for` Binding

`repeat.for` creates a template instance for each item in a collection, similar to a `for...of` loop but with intelligent DOM management:

```html
<ul>
  <li repeat.for="item of items">
    ${item.name}
  </li>
</ul>
```

**JavaScript Analogy:**
```js
for (let item of items) {
  // Aurelia creates DOM element for each item
  console.log(item.name);
}
```

### Change Detection and Updates

Aurelia automatically observes collection changes and updates the DOM efficiently:

```typescript
export class MyComponent {
  items = [{ name: 'John' }, { name: 'Jane' }];

  addItem() {
    // Aurelia detects this change and updates DOM
    this.items.push({ name: 'Bob' });
  }

  updateFirst() {
    // splice reports the replacement to the collection observer
    this.items.splice(0, 1, { name: 'Johnny' });
  }
}
```

Use observed array methods such as `push`, `pop`, `splice`, `reverse`, and `sort` for in-place updates. You can also assign a new array reference. Native index assignment bypasses the collection observer.

## Stable Item Identity with Keys

### Why Keys Matter

By default, `repeat.for` matches object items by reference and primitive items by value. When the same object moves, its DOM and component state move with it. Add a key when refreshed data represents the same logical item with a new object instance:

```html
<!-- The object reference identifies this row -->
<div repeat.for="user of users">
  <input value.bind="user.name">
</div>

<!-- The user id preserves the row across refreshed objects -->
<div repeat.for="user of users; key.bind: user.id">
  <input value.bind="user.name">
</div>
```

### Key Strategies

**Property-based keys (recommended):**
```html
<!-- Use stable, unique properties -->
<li repeat.for="product of products; key.bind: product.id">
  ${product.name}
</li>
```

A stable, unique key identifies one item across collection updates. When keys are duplicated, Aurelia matches their occurrences in order: the first new occurrence reuses the first old occurrence with that key.

**Literal property keys (more efficient):**
```html
<!-- Avoids expression evaluation -->
<li repeat.for="product of products; key: id">
  ${product.name}
</li>
```

**Expression-based keys (flexible but slower):**
```html
<!-- For complex key logic -->
<li repeat.for="item of items; key.bind: item.category + '-' + item.id">
  ${item.name}
</li>
```

### When to Use Keys

Use a stable key when a data refresh creates new object instances for existing records. The key lets form state and component state remain with the logical item across those replacements.

The default identity is sufficient when object references remain stable. Primitive values also provide their own identity.

## Contextual Properties

Every repeat iteration provides rich contextual information:

```html
<div repeat.for="item of items">
  <span class="index">Item ${$index + 1} of ${$length}</span>
  <span class="status">
    ${$first ? 'First' : $last ? 'Last' : $middle ? 'Middle' : ''}
  </span>
  <div class="item ${$even ? 'even' : 'odd'}">
    ${item.name}
  </div>
</div>
```

### Complete Property Reference

| Property | Type | Description |
|----------|------|-------------|
| `$index` | `number` | Zero-based index (0, 1, 2...) |
| `$first` | `boolean` | `true` for the first item |
| `$last` | `boolean` | `true` for the last item |
| `$middle` | `boolean` | `true` for items that aren't first or last |
| `$even` | `boolean` | `true` for even indices (0, 2, 4...) |
| `$odd` | `boolean` | `true` for odd indices (1, 3, 5...) |
| `$length` | `number` | Total number of items |
| `$previous` | `any` | Previous item, or `undefined` on the first row or when `contextual` is disabled |
| `$parent` | `object` | Parent binding context |

### Nested Repeats and $parent

Access parent contexts in nested structures:

```html
<div repeat.for="department of departments">
  <h2>${department.name}</h2>
  <div repeat.for="employee of department.employees">
    <span>
      Dept: ${$parent.department.name},
      Employee #${$index + 1}: ${employee.name}
    </span>
    <!-- Access root context -->
    <span>Company: ${$parent.$parent.companyName}</span>
  </div>
</div>
```

### Accessing Previous Items with $previous

`$previous` is enabled by default. It holds the item in the preceding row, or `undefined` on the first row. For example, repeating over `[null, 'a', 'b']` gives `undefined`, `null` and `'a'` as the three values of `$previous`.

Use `$first` to check the row's position. A previous item can itself be `null`, `undefined`, `0` or `false`.

**Basic usage:**
```html
<!-- $previous is enabled by default (disable with contextual: false) -->
<div repeat.for="item of items">
  <div class="item">
    ${item.name}
    <span if.bind="!$first">
      (Previous: ${$previous.name})
    </span>
  </div>
</div>
```

**Key characteristics:**
- `$previous` is `undefined` on every row when `contextual: false`
- Computed property with minimal overhead when enabled (contextual is enabled by default)
- Works with all collection types (arrays, Maps, Sets, etc.)
- Compatible with keyed repeats

#### Section Headers and Dividers

A common use case is rendering section headers only when data changes:

```typescript
export class ProductList {
  products = [
    { category: 'Electronics', name: 'Laptop' },
    { category: 'Electronics', name: 'Mouse' },
    { category: 'Books', name: 'JavaScript Guide' },
    { category: 'Books', name: 'TypeScript Handbook' }
  ];
}
```

```html
<!-- Show category header only when it changes -->
<div repeat.for="product of products">
  <h2 if.bind="product.category !== $previous?.category">
    ${product.category}
  </h2>
  <div class="product">${product.name}</div>
</div>
```

**Output:**
```
Electronics
  Laptop
  Mouse
Books
  JavaScript Guide
  TypeScript Handbook
```

#### Comparison and Change Indicators

Highlight changes from previous values:

```typescript
export class StockTracker {
  prices = [
    { time: '09:00', price: 100 },
    { time: '09:01', price: 102 },
    { time: '09:02', price: 98 },
    { time: '09:03', price: 98 }
  ];
}
```

```html
<table>
  <tr repeat.for="entry of prices">
    <td>${entry.time}</td>
    <td class="${entry.price > $previous?.price ? 'up' :
                  entry.price < $previous?.price ? 'down' : ''}">
      $${entry.price}
      <span if.bind="$previous && entry.price !== $previous.price">
        ${entry.price > $previous.price ? '↑' : '↓'}
      </span>
    </td>
  </tr>
</table>
```

#### Combining with Keys

In a keyed repeat, `$previous` refers to the preceding row, not an earlier value of the current item.

```html
<!-- Multiple iterator properties separated by semicolons -->
<div repeat.for="item of items; key: id">
  <div class="item-${item.id}">
    ${item.name}
    <span if.bind="!$first">
      Previous: ${$previous.name}
    </span>
  </div>
</div>
```

#### Conditional Contextual Properties

Use `contextual.bind` to choose whether `$index`, `$previous`, and the other properties of the row are set. Without them, `$previous` is `undefined`, and every row has `$index` 0 and `$length` 1, so `$first` and `$last` are always `true`. Aurelia evaluates the expression once when the repeat binds:

```typescript
export class ConfigurableList {
  items = [{ name: 'Tea' }, { name: 'Coffee' }];
  showContextual = true;
}
```

```html
<!-- Enable/disable contextual based on component state -->
<div repeat.for="item of items; contextual.bind: showContextual">
  ${item.name}
  <span if.bind="$previous !== undefined">(Previous: ${$previous.name})</span>
</div>
```

#### Performance Considerations

**When contextual is disabled:**
- Zero memory overhead - `$previous` is not computed
- Negligible CPU cost - single conditional check per item

**When contextual is enabled (default):**
- Computed on demand via contextual getter
- Minimal CPU cost

**Best practices:**
- Keep contextual enabled unless you have a strong reason to disable it
- If needed, disable per-instance with `contextual: false` or `contextual.bind: someBoolean`

## Data Types and Collections

### Arrays

The most common and optimized collection type:

```typescript
export class ProductList {
  products = [
    { id: 1, name: 'Laptop', price: 999 },
    { id: 2, name: 'Mouse', price: 25 }
  ];

  sortByPrice() {
    // Aurelia detects and updates DOM
    this.products.sort((a, b) => a.price - b.price);
  }
}
```

```html
<div repeat.for="product of products; key.bind: product.id">
  <h3>${product.name}</h3>
  <span class="price">$${product.price}</span>
</div>
```

### Sets

Useful for unique collections:

```typescript
export class TagManager {
  selectedTags = new Set(['javascript', 'typescript']);

  toggleTag(tag: string) {
    if (this.selectedTags.has(tag)) {
      this.selectedTags.delete(tag);
    } else {
      this.selectedTags.add(tag);
    }
  }
}
```

```html
<div repeat.for="tag of selectedTags">
  <span class="tag">${tag}</span>
</div>
```

### Maps

Perfect for key-value pairs:

```typescript
export class LocalizationDemo {
  translations = new Map([
    ['en', 'Hello'],
    ['es', 'Hola'],
    ['fr', 'Bonjour']
  ]);
}
```

```html
<!-- Destructure map entries -->
<div repeat.for="[language, greeting] of translations">
  <strong>${language}:</strong> ${greeting}
</div>

<!-- Or access as entry object -->
<div repeat.for="entry of translations">
  <strong>${entry[0]}:</strong> ${entry[1]}
</div>
```

### Number Ranges

Generate sequences quickly:

```html
<!-- Create pagination -->
<nav>
  <a repeat.for="page of totalPages"
     href="/products?page=${page + 1}">
    ${page + 1}
  </a>
</nav>

<!-- Star ratings -->
<div class="rating">
  <span repeat.for="star of 5"
        class="star ${star < rating ? 'filled' : ''}">
    ★
  </span>
</div>
```

## Advanced Patterns

### Destructuring Declarations

Extract multiple values in the repeat declaration:

```typescript
export class OrderHistory {
  orders = [
    { id: 1, items: [{ name: 'Coffee', qty: 2 }] },
    { id: 2, items: [{ name: 'Tea', qty: 1 }] }
  ];
}
```

```html
<!-- Destructure objects -->
<div repeat.for="{ id, items } of orders">
  Order #${id}: ${items.length} items
</div>

<!-- Rename a property while destructuring -->
<div repeat.for="{ id: orderId, items } of orders">
  Order #${orderId}: ${items.length} items
</div>

<!-- Destructure arrays -->
<div repeat.for="[index, value] of arrayOfPairs">
  ${index}: ${value}
</div>
```

Object repeat declarations support shallow property names and aliases. Each
local is a reactive, one-way projection: changing the selected property on an
order updates the local, but assigning the local does not write back to the
order.

Nested patterns, default values, rest properties, and expression targets are
not supported. For more complex access, repeat the object itself:

```html
<div repeat.for="order of orders">
  Order #${order.id}: ${order.customer.name}
</div>
```

### Integration with Other Template Controllers

**Conditional rendering within repeats:**
```html
<div repeat.for="user of users">
  <div if.bind="user.isActive">
    <strong>${user.name}</strong> - Active
  </div>
  <div else>
    <em>${user.name}</em> - Inactive
  </div>
</div>
```

**Nested conditionals and repeats:**
```html
<div repeat.for="category of categories">
  <h2>${category.name}</h2>
  <div if.bind="category.products.length > 0">
    <div repeat.for="product of category.products; key.bind: product.id">
      ${product.name}
    </div>
  </div>
  <p else>No products in this category</p>
</div>
```

### Working with Async Data

Handle loading states and async operations:

```typescript
export class AsyncDataExample {
  items: Item[] = [];
  isLoading = true;
  error: string | null = null;

  async attached() {
    try {
      this.items = await this.dataService.getItems();
    } catch (err) {
      this.error = err.message;
    } finally {
      this.isLoading = false;
    }
  }
}
```

```html
<div if.bind="isLoading">
  <spinner></spinner> Loading...
</div>

<div else>
  <div if.bind="error">
    <div class="error">Error: ${error}</div>
  </div>

  <div else>
    <div if.bind="items.length === 0">
      <p>No items found</p>
    </div>

    <div else>
      <div repeat.for="item of items; key.bind: item.id">
        ${item.name}
      </div>
    </div>
  </div>
</div>
```

### Asynchronous Row Lifecycles

Components rendered by a repeat use their normal lifecycle hooks. When a row's activation or teardown returns a Promise, Aurelia finishes that list update before beginning the next one. Collection changes made in the meantime are applied from the latest collection once the row lifecycle settles. Rows with synchronous hooks still update immediately.

If a row hook rejects, Aurelia waits for row work already in progress and reports the original lifecycle error. That list update fails, and the affected `repeat` should be treated as terminal.

### Hiding and Showing a List

A `repeat` keeps its rows while it is deactivated, for example inside a cached `if` that is hidden, or after `au.stop(false)`. When it is activated again, a row is reused if its position still holds the identical item (`===`). Rows for any other item, and rows adopted from server-rendered HTML, are disposed and created again.

```html
<div if.bind="showList">
  <todo-row repeat.for="todo of todos" todo.bind="todo"></todo-row>
</div>
```

Hiding and showing this list reuses every `todo-row`, so local state in those components is kept, the same as for components directly under a cached `if`. If `todos` changed while the list was hidden, only rows whose position still holds the same object are reused. Rows are not matched by `key` here, so a reordered list or a replaced object gets a new row. Use `if="value.bind: showList; cache: false"` if every row should start fresh each time the list is shown.

### Complex Object Iteration

Use value converters for non-standard collections:

```typescript
// Object keys converter
export class KeysValueConverter {
  toView(obj: Record<string, any>): string[] {
    return obj ? Object.keys(obj) : [];
  }
}

// Object entries converter
export class EntriesValueConverter {
  toView(obj: Record<string, any>): [string, any][] {
    return obj ? Object.entries(obj) : [];
  }
}
```

```html
<!-- Iterate object keys -->
<div repeat.for="key of settings | keys">
  <label>${key}:</label>
  <input value.bind="settings[key]">
</div>

<!-- Iterate object entries -->
<div repeat.for="[key, value] of configuration | entries">
  <strong>${key}:</strong> ${value}
</div>
```

## Performance Best Practices

### Optimizing Large Lists

**Use stable keys when refreshed records are new objects:**
```html
<!-- Reuse each row by logical item identity -->
<div repeat.for="item of largeList; key.bind: item.id">
  ${item.name}
</div>
```

**Consider virtual scrolling for very large lists:**
```html
<!-- Use ui-virtualization for very large collections of items -->
<div virtual-repeat.for="item of hugeList">
  ${item.name}
</div>
```

This requires using the virtual repeat plugin.

### Memory Management

**Avoid memory leaks in complex scenarios:**
```typescript
export class ListComponent {
  private subscription?: IDisposable;

  attached() {
    // Subscribe to external data changes
    this.subscription = this.dataService.changes.subscribe(
      items => this.items = items
    );
  }

  detaching() {
    // Clean up subscriptions
    this.subscription?.dispose();
  }
}
```

## Custom Collection Handlers

### Built-in Handlers

Aurelia includes handlers for:
- **Arrays** (`Array`, `[]`)
- **Sets** (`Set`)
- **Maps** (`Map`)
- **Numbers** (`5` → creates range 0-4)
- **Array-like objects** (NodeList, HTMLCollection, etc.), after you register `ArrayLikeHandler` from `aurelia`: `Aurelia.register(ArrayLikeHandler).app(MyApp).start()`
- **Null/undefined** (renders nothing)

### Creating Custom Handlers

For specialized collections:

```typescript
import { Aurelia, IRepeatableHandler, Registration } from 'aurelia';
import { MyApp } from './my-app';

// Custom handler for immutable lists
class ImmutableListHandler implements IRepeatableHandler {
  handles(value: unknown): boolean {
    return value && typeof value === 'object' && 'size' in value && 'get' in value;
  }

  iterate(value: any, func: (item: unknown, index: number, value: any) => void): void {
    for (let i = 0; i < value.size; i++) {
      func(value.get(i), i, value);
    }
  }
}

// Register the handler
Aurelia.register(
  Registration.singleton(IRepeatableHandler, ImmutableListHandler)
).app(MyApp).start();
```

### Observable Collections

Create reactive custom collections:

```typescript
export class ReactiveCustomCollection {
  private _items: any[] = [];

  // Aurelia observes this array: repeat.for="item of collection.items"
  get items() { return this._items; }

  add(item: any) {
    this._items.push(item);
  }
}
```

## Troubleshooting Common Issues

### Issue: Changes Not Reflecting

**Problem:** Direct array index assignment doesn't trigger updates
```typescript
// This won't update the DOM
this.items[0] = newItem;
```

**Solution:** Use array methods or replace the array
```typescript
// These will update the DOM
this.items.splice(0, 1, newItem);
// or
this.items = [...this.items.slice(0, 0), newItem, ...this.items.slice(1)];
```

### Issue: Form State Resets After a Data Refresh

**Problem:** A refresh replaces existing records with new object instances, resetting row state
```html
<!-- New objects have new reference identities -->
<div repeat.for="item of items">
  <input value.bind="item.name">
</div>
```

**Solution:** Use stable keys
```html
<!-- Row state stays with each item id -->
<div repeat.for="item of items; key.bind: item.id">
  <input value.bind="item.name">
</div>
```

### Issue: Performance with Large Lists

**Problem:** Slow rendering with 1000+ items

**Solutions:**
1. **Use virtual scrolling** for very large lists
2. **Implement pagination** or infinite scroll
3. **Optimize templates** - minimize complex expressions
4. **Preserve item references**, or add a key when refreshed records are new objects

### Issue: Memory Leaks

**Problem:** Components not disposing properly

**Solution:** Clean up in lifecycle hooks
```typescript
export class MyComponent {
  detaching() {
    // Dispose of subscriptions, timers, etc.
    this.cleanup();
  }
}
```

## Real-World Examples

### Dynamic Product Catalog

```typescript
export class ProductCatalog {
  products: Product[] = [];
  categories: string[] = [];
  searchTerm = '';
  selectedCategory = '';

  get filteredProducts(): Product[] {
    return this.products.filter(product => {
      const matchesSearch = !this.searchTerm ||
        product.name.toLowerCase().includes(this.searchTerm.toLowerCase());
      const matchesCategory = !this.selectedCategory ||
        product.category === this.selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }
}
```

```html
<div class="filters">
  <input value.bind="searchTerm" placeholder="Search products...">
  <select value.bind="selectedCategory">
    <option value="">All Categories</option>
    <option repeat.for="category of categories"
            value.bind="category">${category}</option>
  </select>
</div>

<div class="product-grid">
  <div repeat.for="product of filteredProducts; key.bind: product.id"
       class="product-card">
    <img src.bind="product.image" alt.bind="product.name">
    <h3>${product.name}</h3>
    <p class="price">$${product.price}</p>
    <button click.trigger="addToCart(product)">Add to Cart</button>
  </div>
</div>

<div if.bind="filteredProducts.length === 0" class="no-results">
  No products found matching your criteria.
</div>
```

### Data Table with Sorting

```typescript
export class DataTable {
  data: TableRow[] = [];
  columns: { key: string; title: string }[] = [];
  sortColumn = '';
  sortDirection: 'asc' | 'desc' = 'asc';

  sort(column: string) {
    if (this.sortColumn === column) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortColumn = column;
      this.sortDirection = 'asc';
    }

    this.data.sort((a, b) => {
      const aVal = a[column];
      const bVal = b[column];
      const modifier = this.sortDirection === 'asc' ? 1 : -1;

      return aVal < bVal ? -modifier : aVal > bVal ? modifier : 0;
    });
  }
}
```

```html
<table class="data-table">
  <thead>
    <tr>
      <th repeat.for="column of columns"
          click.trigger="sort(column.key)"
          class="${sortColumn === column.key ? 'sorted ' + sortDirection : ''}">
        ${column.title}
        <span if.bind="sortColumn === column.key"
              class="sort-indicator">
          ${sortDirection === 'asc' ? '↑' : '↓'}
        </span>
      </th>
    </tr>
  </thead>
  <tbody>
    <tr repeat.for="row of data; key.bind: row.id">
      <td repeat.for="column of columns">
        ${row[column.key]}
      </td>
    </tr>
  </tbody>
</table>
```

## TypeScript Integration

### Type-Safe Repeats

```typescript
interface User {
  id: number;
  name: string;
  email: string;
  isActive: boolean;
}

export class UserList {
  users: User[] = [];

  // Type-safe filtering
  get activeUsers(): User[] {
    return this.users.filter(user => user.isActive);
  }

  // Type-safe operations
  toggleUserStatus(user: User): void {
    user.isActive = !user.isActive;
  }
}
```

```html
<!-- By default, TypeScript checks the class, but not the expressions in the template -->
<div repeat.for="user of activeUsers; key.bind: user.id">
  <span>${user.name}</span>
  <span>${user.email}</span>
  <button click.trigger="toggleUserStatus(user)">
    ${user.isActive ? 'Deactivate' : 'Activate'}
  </button>
</div>
```
