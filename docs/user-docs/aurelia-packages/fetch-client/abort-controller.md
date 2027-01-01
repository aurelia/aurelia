# Request Cancellation with AbortController

Pass a native `AbortSignal` to the Fetch Client. To cancel the request, call `abort()` on the controller that owns the signal. This stops the browser waiting for a response; it doesn't undo work on the server.

These browser examples use the imports below in classes created by Aurelia. They assume a client without retries unless noted.

## Basic Request Cancellation

### Simple Abort Example

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class CancellableRequestService {
  private http = resolve(IHttpClient);

  fetchDataWithCancellation() {
    const controller = new AbortController();

    const dataPromise = this.http.get('/api/large-dataset', {
      signal: controller.signal
    }).then(response => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      return response.json();
    });

    return {
      data: dataPromise,
      abort: () => controller.abort()
    };
  }

  // Usage example
  async loadDataWithTimeout() {
    const { data, abort } = this.fetchDataWithCancellation();

    const timeoutId = setTimeout(abort, 10000);
    try {
      return await data;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return null;
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
```

### Component Integration

Start a second search before the first finishes. Only the latest search should update the list, even if the earlier response is already on its way. An older search must not clear the new one's controller.

```typescript
export class SearchComponent {
  private http = resolve(IHttpClient);
  private currentSearchController: AbortController | null = null;

  results: string[] = [];

  async search(query: string) {
    this.currentSearchController?.abort();
    const controller = new AbortController();
    this.currentSearchController = controller;

    try {
      const response = await this.http.get(`/api/search?q=${encodeURIComponent(query)}`, {
        signal: controller.signal
      });
      if (!response.ok) {
        throw new Error(`Search failed: ${response.status}`);
      }

      const results: string[] = await response.json();
      if (!controller.signal.aborted) {
        this.results = results;
      }
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      if (this.currentSearchController === controller) {
        this.currentSearchController = null;
      }
    }
  }

  unbinding() {
    this.currentSearchController?.abort();
  }
}
```

## AbortController with Interceptors

### Interceptor Handling

Here `http` is the client you resolved. Add this interceptor when configuring it. If fetch rejects, `responseError` can see the request's signal. Rethrow the original reason so the caller still sees the failure.

```typescript
http.configure(config => config.withInterceptor({
  responseError(error, request) {
    if (request?.signal.aborted) {
      console.log('Request cancelled');
    }
    throw error;
  }
}));
```

An exception thrown by a `request` hook goes to a **later** `requestError` handler, not that interceptor's `responseError`. If you abort after receiving the headers, reading the body can reject instead. Catch that at the call site.

## AbortController and Retries

> **2.0.0-rc.2:** Leave out `withRetry`. Even an aborted request can enter the retry loop, [send a GET to the wrong URL](../../developer-guides/migrating-to-aurelia-2/from-release-candidates.md#retries-in-the-fetch-client) and exceed the retry limit.

In the code for 2.0.0, the retry interceptor stops retrying when the caller's signal is aborted or it receives an `AbortError`, even when `doRetry` is configured. Cancellation reasons can also be custom values or a `TimeoutError`, so do not rely solely on the error's name. An error already received from fetch or an earlier interceptor can be propagated unchanged.

During a retry delay, aborting cancels the timer and rejects the call promptly, without starting `beforeRetry`. An asynchronous `doRetry` or `beforeRetry` is still awaited. If `doRetry` allows another attempt after cancellation, the interceptor stops before scheduling the delay. If `beforeRetry` is already running, the interceptor waits for it to finish, then checks the signal before sending the retry. Aborting does not interrupt these application promises.

Retries follow the signal on the request that reaches the retry interceptor. If an earlier request hook builds a new request, carry the caller's signal across. A replacement `Request` returned by `beforeRetry` keeps its method, body, and headers, but the caller's signal replaces any signal on that replacement; the signals are not combined. Use a fresh AbortController for each logical call, since an aborted controller cannot be reset.

If you need each attempt to have its own timeout budget, wrap the calls yourself instead of relying on `withRetry` — use a fresh controller for each attempt. This example retries only a timed-out GET, not a 4xx response or a JSON parse error. `maxRetries` counts attempts **after** the first.

```typescript
export class TimeoutRetryService {
  private http = resolve(IHttpClient);

  async fetchWithTimeoutPerAttempt<T>(url: string, timeoutMs: number, maxRetries = 3): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await this.http.get(url, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        return await response.json();
      } catch (error) {
        if (!controller.signal.aborted || attempt >= maxRetries) throw error;
      } finally {
        clearTimeout(timeoutId);
      }
    }
  }
}
```

## Advanced Cancellation Patterns

### Timeout with Custom Error Messages

```typescript
export class TimeoutService {
  private http = resolve(IHttpClient);

  async fetchWithTimeout<T>(url: string, timeoutMs: number): Promise<T> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.http.get(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      return await response.json();
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`Request timeout after ${timeoutMs}ms: ${url}`);
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
```

Keep the timer running through `await response.json()`. Clearing it as soon as the headers arrive leaves the body read without a timeout.

### Race Conditions and Multiple Requests

```typescript
export class RaceConditionService {
  private http = resolve(IHttpClient);
  private activeControllers = new Map<string, AbortController>();

  async fetchExclusive(key: string, url: string): Promise<unknown> {
    this.cancel(key);
    const controller = new AbortController();
    this.activeControllers.set(key, controller);

    try {
      const response = await this.http.get(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      const data = await response.json();
      return controller.signal.aborted ? null : data;
    } catch (error) {
      if (controller.signal.aborted) return null;
      throw error;
    } finally {
      if (this.activeControllers.get(key) === controller) {
        this.activeControllers.delete(key);
      }
    }
  }

  cancelAll() {
    for (const controller of this.activeControllers.values()) {
      controller.abort();
    }
    this.activeControllers.clear();
  }

  cancel(key: string) {
    this.activeControllers.get(key)?.abort();
    this.activeControllers.delete(key);
  }
}
```

### File Upload Cancellation

If you only need a Cancel button, [start two uploads and cancel one](./outcome-recipes.md#id-3.-abortable-uploads-with-progress-feedback) with the Fetch Client. That service returns `cancel` and a `ready` promise for JSON.

For upload progress, this example uses the browser's `XMLHttpRequest` directly. It bypasses the Fetch Client, including its base URL and interceptors. Use `xhr.abort()` rather than forwarding a second controller's signal.

```typescript
export class CancellableUploadService {
  uploadFileWithCancellation(file: File, onProgress?: (percentage: number) => void) {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('file', file);

    const result = new Promise<string>((resolve, reject) => {
      xhr.upload.onprogress = event => {
        if (event.lengthComputable && event.total > 0) {
          onProgress?.(Math.round(event.loaded / event.total * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(xhr.responseText);
        } else {
          reject(new Error(`Upload failed: ${xhr.status}`));
        }
      };
      xhr.onerror = () => reject(new Error('Upload failed due to network error'));
      xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
      xhr.onloadend = () => {
        xhr.upload.onprogress = null;
        xhr.onload = xhr.onerror = xhr.onabort = xhr.onloadend = null;
      };
      xhr.open('POST', '/api/files/upload');
      xhr.send(formData);
    });

    return { result, cancel: () => xhr.abort() };
  }
}
```

Offer the returned `cancel` action as soon as the upload starts, not on each progress event. Await `result` for the response text and remove the action in `finally`.

## Best Practices

### Error Handling

Calling `abort()` without a reason normally rejects fetch with an `AbortError`. A custom reason or a timeout can produce a different value. If your policy is to discard any result from a cancelled operation, check its signal, as in the search example. That doesn't prove that cancellation caused a particular error.

### Resource Cleanup

Clear timers in `finally`. If you add an abort listener to a long-lived signal, remove it when the operation finishes, even on success. A listener registered with `{ once: true }` removes itself only when it fires.

### Avoid Common Pitfalls

- Start each independent operation with a fresh controller. An aborted signal stays aborted.
- Don't let an earlier request's cleanup remove a later request. Check which controller still owns the slot.
- Check [retry behavior on your version](#abortcontroller-and-retries) before combining cancellation with retries.

## Integration with Aurelia Lifecycle

In a component, cancel requests in `unbinding()` if they should stop when the view is unbound. The component may be used again. The search example does this for one request; use a set if several can run together.

```typescript
export class ComponentWithRequests {
  private http = resolve(IHttpClient);
  private activeRequests = new Set<AbortController>();

  async makeRequest(url: string) {
    const controller = new AbortController();
    this.activeRequests.add(controller);

    try {
      const response = await this.http.get(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } finally {
      this.activeRequests.delete(controller);
    }
  }

  unbinding() {
    for (const controller of this.activeRequests) {
      controller.abort();
    }
    this.activeRequests.clear();
  }
}
```

Here the caller still handles rejection. If a service owns the requests, have its owner explicitly cancel them. Implementing `IDisposable` alone doesn't make a service follow the component's lifecycle. Don't [dispose a shared client](./utilities-and-lifecycle.md#dispose) to stop one component's work.
