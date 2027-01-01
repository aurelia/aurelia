# Advanced Caching with Fetch Client

To reuse the result of a GET, cache the **parsed data** with `ICacheService`, not the `Response`. You can read the same list twice without trying to read the same response body twice.

## Overview

`ICacheService` lets you choose what to store, under which key, and when to fetch again. It's shared by default. You don't need an interceptor to use it.

Avoid `CacheInterceptor` for response caching in 2.0.0-rc.2 and the current development build ([#2503](https://github.com/aurelia/aurelia/issues/2503)):

- A second GET can fail when the interceptor tries to add a header to a response with immutable headers, even if you haven't read the body yet. With writable headers you can get back a response whose body you've already read.
- Only GETs look up cached responses, but a POST or an HTTP error can populate the same entry. The key uses the URL, not the method, authorization or other headers.

## Basic Cache Configuration

### Simple Caching Setup

Suppose `GET /api/categories` returns a public list such as `["Books", "Music"]`, the same for every visitor. In a browser app using the [default client](./setting-up.md), save this as `category-service.ts`. Don't register `CacheInterceptor` or enable background refresh.

```typescript
import { ICacheService, IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

const key = 'catalog:categories';
const minute = 60_000;

export class CategoryService {
  private cache = resolve(ICacheService);
  private http = resolve(IHttpClient);

  async getCategories(): Promise<readonly string[]> {
    const cached = this.cache.get<readonly string[]>(key);
    if (cached !== undefined) return cached;

    const request = new Request('/api/categories', { cache: 'no-store' });
    const response = await this.http.get(request);
    if (!response.ok) throw new Error(`Loading categories failed: ${response.status}`);

    const categories: string[] = await response.json();
    this.cache.set(key, categories, { staleTime: minute, cacheTime: minute }, request);
    return categories;
  }

  invalidate() {
    this.cache.delete(key);
  }
}
```

Here `cache: 'no-store'` bypasses the browser's HTTP cache. Otherwise, even after `invalidate()`, the browser could return its own copy of the old list. The one minute of reuse comes from `ICacheService`.

The `Request` points to the app's origin. If your API is on another server, use its full URL here: a prebuilt request doesn't pick up the client's base URL.

Only a successful response with readable JSON reaches `set`. The example assumes the API returns the stated shape. The cache doesn't combine simultaneous requests: two callers that both see a miss can both fetch.

## Cache Configuration Options

### Understanding Cache Timing

Pass **both** times in milliseconds to `set`. Here they are equal because we want one minute of reuse. Once more than a minute has passed, `get` returns `undefined` and the next call to `getCategories()` fetches again.

In RC.2 and the current development build:

- Omitting `staleTime` or setting it to zero skips the time checks, even with `cacheTime` set.
- With a positive `staleTime`, a missing `cacheTime` counts as zero. The service checks for staleness first and expiration second. Either condition makes the value unavailable; neither deletes it nor refreshes it.

For example, with `staleTime: 60_000` and `cacheTime: 300_000`, a read after two minutes will **not** return the old value while you fetch a new one.

## Cache Service API

### Accessing the Cache Service

Use `resolve(ICacheService)` in a field initializer of a class Aurelia creates, as above. The default storage is in memory.

### Cache Service Methods

#### set() and get()

`set(key, data, options, request)` stores your data and records the request. `get<T>(key)` returns the data or `undefined`. The type argument doesn't validate the data. With the default memory storage, editing a cached object in place changes what the next caller sees.

#### setItem() and getItem()

`setItem(key, item, request)` takes an `ICacheItem<T>` containing `data` and the timing options. It sets `lastCached` for you. `getItem<T>(key)` returns the item, including that timestamp, subject to the same time checks as `get`.

#### delete() and clear()

Call `delete(key)` to invalidate one value, for example after a successful edit. This doesn't forget the stored request or cancel timers. Avoid an unbounded set of keys.

`clear()` clears the default memory storage and recorded requests, stops background refresh and cancels pending stale timers. It doesn't unsubscribe listeners or cancel requests already in flight. Reserve it for the owner of the whole cache. `dispose()` also disposes the service's subscriptions.

## Cache Events System

### Available Cache Events

Use the constants on `CacheEvent`. Read events describe lookups, not network requests.

| Action | Events |
| --- | --- |
| Store | `Set` |
| Read | `CacheHit`, `CacheMiss` (absent key), `CacheStale` or `CacheExpired`. Don't rely on `Get`: these builds don't emit it. |
| Remove | `Clear` for one key, `Reset` for the whole cache |
| Refresh | `CacheStaleRefreshed`, `CacheBackgroundRefreshing`, `CacheBackgroundRefreshed`, `CacheBackgroundStopped` |
| Dispose | `Dispose`, after the service unsubscribes its listeners |

A miss carries a key but no value. Events such as `Reset` don't carry an item.

### Subscribing to Cache Events

Use `subscribe` or `subscribeOnce`. Keep the returned subscription and call `dispose()` when you're done, even if the operation fails.

### Practical Event Monitoring Examples

#### Cache Performance Monitoring

For the three calls below, compare `CacheHit` with the number of GETs. A hit means a lookup succeeded, not that the data was refreshed.

#### Cache Debugging Dashboard

To see what the user sees, [keep the last successful list on screen](./outcome-recipes.md#id-2.-stale-while-revalidate-dashboards) and make the next refresh fail. An empty cache doesn't have to mean an empty dashboard.

## Complete Caching Example

To check the [category service](#simple-caching-setup), use this as `my-app.ts` next to `category-service.ts` in a test app. A plain `my-app.html` containing `Categories` is enough. Start with an empty cache and watch the console and Network panel as the component binds.

```typescript
import { CacheEvent, ICacheService } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';
import { CategoryService } from './category-service';

export class MyApp {
  private cache = resolve(ICacheService);
  private categories = resolve(CategoryService);

  async binding() {
    const subscription = this.cache.subscribe(CacheEvent.CacheHit, ({ key }) => {
      console.log('Cache hit:', key);
    });
    try {
      await this.categories.getCategories();
      await this.categories.getCategories();
      this.categories.invalidate();
      await this.categories.getCategories();
    } finally {
      subscription.dispose();
    }
  }
}
```

Expect **two GETs and one cache hit**. The first call fetches the list. The second logs `Cache hit: catalog:categories` instead. After invalidation the third call goes back to the client. To check the failure path, return a 503 on the first call. Binding fails, no list is stored, and the subscription is still disposed.

## Background Refresh

Leave the interceptor options `refreshInterval` and `refreshStaleImmediate` off. Neither provides stale-while-revalidate for the category list.

### Basic Background Refresh

`startBackgroundRefresh(interval)` can replay stored requests, including writes. The service deletes values before requesting them again and doesn't know how to parse and store your list. A refresh event doesn't prove that a new value was stored. `stopBackgroundRefresh()` stops the interval, not requests already sent.

### Conditional Background Refresh

Hiding the tab and stopping the interval doesn't make the requests safe to replay. To refresh the list when the page becomes visible, call `getCategories()` again. It checks the age of the entry before making a request. To force a fresh lookup, call `invalidate()` first.

## Storage Backends

`ICacheStorage` is a dependency of the cache service, **not** a `storage` option on `CacheInterceptor`. Register a replacement before the first resolution of `ICacheService`.

For session storage, import `Registration` from `aurelia` and `ICacheStorage` and `BrowserSessionStorage` from `@aurelia/fetch-client`. Pass `Registration.singleton(ICacheStorage, BrowserSessionStorage)` to `register` on the Aurelia instance you start.

### Choosing the Right Storage Backend

Start with memory. To keep public JSON across page reloads, consider session or local storage and decide how to remove the entries. Changing the storage doesn't make `Response` objects reusable.

### Memory Storage (Default)

`MemoryStorage` keeps the items in a map. They don't survive a page reload.

### LocalStorage Backend

`BrowserLocalStorage` stores JSON across browser sessions. It can't round-trip a `Response`. Use only non-sensitive, JSON-compatible data. For keys like `catalog:categories`, use `delete(key)` explicitly: the browser storage's `clear()` only removes keys starting with `au:interceptor:`.

### SessionStorage Backend

`BrowserSessionStorage` uses session storage with the same JSON and key restrictions. It survives a reload in the same tab.

### IndexedDB Backend

Avoid `BrowserIndexDBStorage` in these builds. It reads a result before the asynchronous database open completes.

## Custom Storage Implementation

`ICacheStorage` requires synchronous `has`, `get`, `set`, `delete` and `clear` methods. Store the complete item, not just its data, and limit `clear` to entries your cache owns. A promise-returning database read isn't a drop-in replacement.

## Best Practices

### 1. Choose Appropriate Cache Times

Set both times. [Check what happens just after the first deadline](#understanding-cache-timing) before using different values.

### 2. Monitor Cache Performance

Two concurrent callers can both miss. Compare that with the sequential calls in [the complete example](#complete-caching-example).

### 3. Use Background Refresh Strategically

If you want to refresh one public list, reload that list rather than replaying unrelated requests in the cache.

### 4. Handle Cache Invalidation

Choose a key for each distinct result. If the list varies by language, include the language in both the request and the key. Don't share a single key across users for private data. If a read is still in flight when you invalidate the entry, it can store its old result afterward; coordinate reads and writes in your app.

## Summary

Use `invalidate()` when the data changes, `clear()` to reset the whole in-memory cache and `dispose()` on the subscription when you stop listening. None of these cancels a GET already in progress.
