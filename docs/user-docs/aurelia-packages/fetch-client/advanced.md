# Advanced Configuration and Features

The examples below are alternatives. Resolve each service you use through Aurelia's DI. For a configuration function, pass the client you actually use and call the function once, before the first request. The examples use the browser's Fetch API and assume no base URL is configured.

## Advanced Header Management

### Dynamic Authorization Headers

Read the current token in a request interceptor. Don't put it in defaults on a shared client: those headers also apply to absolute URLs outside your API. The client can evaluate a synchronous function in a default header at runtime, but `RequestInit` doesn't type header values as functions, and the client won't await a promise there.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function authorize(http: IHttpClient, currentToken: () => string | null) {
  http.configure(config => config.withInterceptor({
    request(request) {
      if (new URL(request.url).origin === 'https://api.example.com') {
        const token = currentToken();
        if (token) request.headers.set('Authorization', `Bearer ${token}`);
      }
      return request;
    }
  }));
}
```

Pass a function that returns a valid token or `null`. This assumes a fresh request each time. If you reuse a `Request`, it can still carry an earlier header. For an asynchronous token provider, see [Async Interceptors](./interceptors.md#async-interceptors-and-promise-handling).

### Conditional Headers

Here the app puts its CSRF token in a meta tag. Check the origin as well as the path. That's not enough on its own: a redirect can forward the custom header to another origin without running the hook again. This example rejects redirects on requests that carry the token.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function addCsrfToken(http: IHttpClient) {
  http.configure(config => config.withInterceptor({
    request(request) {
      const url = new URL(request.url);
      if (url.origin === location.origin && url.pathname.startsWith('/api/')
          && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
        const token = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
        if (token) {
          request = new Request(request, { redirect: 'error' });
          request.headers.set('X-CSRF-Token', token);
        }
      }
      return request;
    }
  }));
}
```

## Built-in Cache Interceptor

Don't rely on `CacheInterceptor` to replay HTTP responses on RC.2 or the unreleased `master` branch. On a second GET, marking a hit on a fetched response can throw because its headers are immutable. Even with mutable headers, a response body you've already read can't be read again. The interceptor also stores responses to non-GET requests under the same URL key. See [issue #2503](https://github.com/aurelia/aurelia/issues/2503).

### Custom Cache Storage

To cache **data** rather than a `Response`, read the body and store the result with [the cache service](./caching.md). Choose keys and invalidation rules that account for the user and request. `ICacheService` resolves [`ICacheStorage` through DI](./caching.md#storage-backends); `storage` isn't an option on `CacheInterceptor`. Changing storage doesn't fix response replay.

## Request Tracking and Lifecycle Management

The client counts active calls, not bytes transferred. A call stays active through its interceptors. If the caller reads the response body after `await http.get(...)`, the count can already be back to zero.

### Built-in Request Properties

With no other calls or retries on this client:

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class RequestTrackerService {
  private http = resolve(IHttpClient);

  checkRequestStatus() {
    // Get the current number of active requests
    console.log('Active requests:', this.http.activeRequestCount);

    // Check if any requests are currently active
    console.log('Is requesting:', this.http.isRequesting);
  }

  async makeTrackedRequest() {
    console.log('Before request:', this.http.activeRequestCount);  // 0
    console.log('Is requesting:', this.http.isRequesting);         // false

    const promise = this.http.get('/api/data');

    console.log('During request:', this.http.activeRequestCount);  // 1
    console.log('Is requesting:', this.http.isRequesting);         // true

    await promise;

    console.log('After request:', this.http.activeRequestCount);   // 0
    console.log('Is requesting:', this.http.isRequesting);         // false
  }
}
```

**Key Properties:**

- **`activeRequestCount`**: The current number of active requests (including those being processed by interceptors)
- **`isRequesting`**: Boolean indicating whether one or more requests are currently active

These counts assume the request can be constructed. For example, a GET with a body can throw synchronously after the count has gone up, leaving the client marked busy.

### Request Lifecycle Events

If you need DOM events outside a binding, configure a dispatcher using `withDispatcher()`.

#### Available Events

```typescript
import { HttpClientEvent } from '@aurelia/fetch-client';

// Available lifecycle events:
HttpClientEvent.started  // 'aurelia-fetch-client-request-started'
HttpClientEvent.drained  // 'aurelia-fetch-client-requests-drained'
```

- **`started`**: Scheduled for each request, even if another is active.
- **`drained`**: Scheduled when the count returns to zero.

Two overlapping requests schedule two starts and one drain. There is no event for the drop from two active calls to one. The events arrive asynchronously. Check the current count rather than adding one for each start and subtracting one for each drain.

#### Configuring Event Dispatcher

Run this after the page has a body. It samples the count on setup and on each event, not on every change. Keep the returned function and call it when you're done listening.

```typescript
import { HttpClientEvent, type IHttpClient } from '@aurelia/fetch-client';

export function watchRequests(http: IHttpClient, update: (count: number) => void) {
  const target = document.body;
  http.configure(config => config.withDispatcher(target));
  const refresh = () => update(http.activeRequestCount);
  target.addEventListener(HttpClientEvent.started, refresh);
  target.addEventListener(HttpClientEvent.drained, refresh);
  refresh();

  return () => {
    target.removeEventListener(HttpClientEvent.started, refresh);
    target.removeEventListener(HttpClientEvent.drained, refresh);
  };
}
```

### Building a Loading Indicator

In an Aurelia component, bind directly to the client making the requests. You don't need a dispatcher or a second loading flag.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class RequestMonitor {
  http = resolve(IHttpClient);
}
```

```html
<p if.bind="http.isRequesting" role="status">Loading…</p>
```

### Advanced Request Monitoring

To tell which of two overlapping requests finished or failed, [log a start and a result with the same ID](./outcome-recipes.md#id-5.-correlated-requests-with-logging). That measures time to the response headers.

For the time spent fetching **and reading** a response, measure the operation itself. A `finally` block runs on a network failure or invalid JSON too.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export async function loadReport(http: IHttpClient) {
  const start = performance.now();
  try {
    const response = await http.get('/api/reports');
    if (!response.ok) throw response;
    return await response.json();
  } finally {
    console.log('Report duration (ms):', performance.now() - start);
  }
}
```

### Progress Tracking Component

To count calls instead, use the same `RequestMonitor` with this template:

```html
<p role="status">Active requests: ${http.activeRequestCount}</p>
```

### Request Queue Visualization

Queued work doesn't count until it calls the client. To display waiting uploads separately, show the queue's length alongside the active count. See [Request Queuing](#request-queuing).

### Best Practices for Request Tracking

#### 1. Use Events for UI Updates

Outside Aurelia, use the events above instead of polling. A quick request can finish before the start event arrives.

#### 2. Single Event Dispatcher

Configure the dispatcher on the client you want to monitor. Events bubble, so clients dispatching to the same element can wake up each other's listeners.

#### 3. Cleanup Event Listeners

When using `watchRequests` in a component, pair setup in `attached` with the returned cleanup function in `detaching`. Don't dispose a shared client just to remove your listeners.

#### 4. Combine with Interceptors

Use [interceptors](./interceptors.md) to record individual attempts. The count inside a response hook still includes the current call.

### Summary

Use `isRequesting` for busy state and `activeRequestCount` for the number of active calls. Neither tells you how many bytes have been uploaded or downloaded.

## Advanced Authentication Patterns

### Automatic Token Refresh

If an API GET returns 401, refresh once and try the GET again. A second 401 should reach your caller. Don't send the refresh request through the same interceptor or replay a POST with a spent body.

On **RC.2**, omit `withRetry()`: it can lose the URL and retry limit. You can limit the attempts in the calling code on either version. Here `http` has no bearer interceptor and uses the default behavior of resolving HTTP errors. Supply `refresh` from your app; it must update the token before it resolves.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function createProfileLoader(
  http: IHttpClient,
  currentToken: () => string,
  refresh: () => Promise<void>
) {
  let refreshing: Promise<void> | undefined;
  const getProfile = () => http.get('https://api.example.com/profile', {
    headers: { Authorization: `Bearer ${currentToken()}` }
  });

  return async () => {
    let response = await getProfile();
    if (response.status === 401) {
      refreshing ??= refresh().finally(() => { refreshing = undefined; });
      await refreshing;
      response = await getProfile();
    }
    if (!response.ok) throw response;
    return response.json();
  };
}
```

Create the loader once per session: `const loadProfile = createProfileLoader(http, currentToken, refresh);`. To fetch the profile, call `await loadProfile()`. Calls that reach the refresh step while a refresh is pending share it. A failed refresh rejects the call without repeating the GET.

If you also need automatic retries for 5xx responses, use the [token-aware client recipe](./outcome-recipes.md#id-1.-token-aware-api-client-with-automatic-retries) **instead**. Don't combine them: that recipe rejects a 401, but this loader needs to read its status.

## Request Batching and Coordination

### Request Deduplication

For identical requests for public data, share the pending result, not a `Response` body. Here the catalog varies only by language. Use the same URL for the lookup and the GET, and share one service instance between callers.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class RequestDeduplicationService {
  private http = resolve(IHttpClient);
  private pending = new Map<string, Promise<unknown>>();

  getCatalog(language = 'en') {
    const url = '/api/catalog?lang=' + encodeURIComponent(language);
    const existing = this.pending.get(url);
    if (existing) return existing;

    const result = this.loadCatalog(url).finally(() => this.pending.delete(url));
    this.pending.set(url, result);
    return result;
  }

  private async loadCatalog(url: string): Promise<unknown> {
    const response = await this.http.get(url);
    if (!response.ok) throw response;
    return response.json();
  }
}
```

Start two `getCatalog('en')` calls and one `getCatalog('fr')` before any finishes. Expect two GETs. The English callers share one parsed value, so don't mutate it. After success or failure the next call for that language starts a new GET.

Don't combine calls if the user, request options or cancellation requirements differ. Starting a separate `fetch(request)` inside a request interceptor and returning the request still lets the client send it again.

### Request Queuing

Limit uploads to three active calls per service instance. Don't set a default content type for these uploads; the browser adds the multipart boundary.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class RequestQueueService {
  private http = resolve(IHttpClient);
  private requestQueue: Array<() => Promise<void>> = [];
  private maxConcurrent = 3;
  private activeRequests = 0;

  get waiting() {
    return this.requestQueue.length;
  }

  queueRequest<T>(requestFn: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      this.requestQueue.push(async () => {
        try {
          resolve(await requestFn());
        } catch (error) {
          reject(error);
        }
      });

      void this.processQueue();
    });
  }

  private async processQueue() {
    if (this.activeRequests >= this.maxConcurrent) return;
    const request = this.requestQueue.shift();
    if (!request) return;

    this.activeRequests++;
    try {
      await request();
    } finally {
      this.activeRequests--;
      void this.processQueue();
    }
  }

  async uploadFiles(files: File[]) {
    const uploadPromises = files.map(file =>
      this.queueRequest(async () => {
        const response = await this.http.post('/api/upload', this.createFormData(file));
        if (!response.ok) throw response;
        return response;
      })
    );

    return Promise.all(uploadPromises);
  }

  private createFormData(file: File): FormData {
    const formData = new FormData();
    formData.append('file', file);
    return formData;
  }
}
```

If one upload fails, `Promise.all` rejects but the other uploads still run.

## Performance Optimization

### Request Timeout Management

Pass a signal when you make the request. This example uses a browser that supports `AbortSignal.timeout` and `AbortSignal.any`. Use it without a retry interceptor.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function getReport(http: IHttpClient, caller?: AbortSignal, timeoutMs = 120_000) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
  return http.get('/api/reports', { signal });
}
```

Before the headers arrive, a timeout rejects this call with `TimeoutError` and a plain `controller.abort()` with `AbortError`. After that, either can interrupt a body read with `AbortError`. To tell them apart, move the read and its `catch` inside `getReport` so you can check the combined signal's `reason` if it was aborted. [Time-boxed requests](./outcome-recipes.md#id-4.-time-boxed-requests-with-automatic-timeout) shows this for a deadline alone.

### Response Compression Handling

The browser negotiates compression and decodes the response. Don't try to set `Accept-Encoding` from a browser interceptor. If the server exposes `Content-Encoding`, you can inspect it with `response.headers.get('Content-Encoding')`.

## Testing and Debugging Support

### Request/Response Logging

To follow a call from the browser to the server, [give each request an ID](./outcome-recipes.md#id-5.-correlated-requests-with-logging).

In development, log the method, status and elapsed time rather than credentials, query strings or bodies. To see the difference between HTTP and network errors, try a 404 and then go offline. With no rejection interceptor, only the network error goes to `responseError`. See [Error Handling Interceptor](./interceptors.md#error-handling-interceptor).
