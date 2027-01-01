---
description: Handle expired tokens, reuse public data, cancel an upload, set a deadline and trace requests.
---

# Fetch Client Outcome Recipes

Try each recipe separately in a browser app, starting with the [default client](./setting-up.md#quick-start). If you combine interceptors, retry must come last.

## 1. Token-aware API client with automatic retries

**Goal:** Send the access token with requests to this API. For GET requests, refresh it once if the first attempt returns 401, and retry transient 5xx failures.

**On 2.0.0-rc.2, leave out `withRetry()`.** A retry can go to `[object Object]` instead of the original URL and keep retrying past the limit. Raising the interval doesn't fix that. The retry examples here target 2.0.0. See [Retries in the fetch client](../../developer-guides/migrating-to-aurelia-2/from-release-candidates.md#retries-in-the-fetch-client).

For a GET that can refresh once on either version, use [Automatic Token Refresh](./advanced.md#automatic-token-refresh) instead.

This configures the app's shared client. Use a [separate client](./setting-up.md#creating-new-instances) for services that need other defaults.

The example assumes a `tokenStore` with a `current` access token and an async `refresh()` method that updates it. Use a separate client for the refresh request so it can't trigger another refresh.

### Steps

1. Register the configuration on the same Aurelia instance you start. **On RC.2, remove the entire `.withRetry({ ... })` call and its retry imports.** The client still sends the token and rejects non-OK responses, but a 401 reaches the caller immediately.
   ```typescript
   import Aurelia, { AppTask } from 'aurelia';
   import { IHttpClient, RetryStrategy, type IRetryableRequest } from '@aurelia/fetch-client';
   import { MyApp } from './my-app';
   import { tokenStore } from './token-store';

   const api = 'https://api.example.com';

   Aurelia.register(AppTask.creating(IHttpClient, http => {
     http.configure(config => config
       .withBaseUrl(api + '/')
       .rejectErrorResponses()
       .withInterceptor({
         request(request) {
           if (new URL(request.url).origin === api) {
             request.headers.set('Authorization', `Bearer ${tokenStore.current}`);
           }
           return request;
         }
       })
       .withRetry({
         maxRetries: 3,
         strategy: RetryStrategy.exponential,
         interval: 2000,
         async doRetry(error, request: IRetryableRequest) {
           if (request.method !== 'GET' || new URL(request.url).origin !== api) return false;
           if (!(error instanceof Response)) return false;
           if (error.status === 401 && request.retryConfig?.counter === 0) {
             await tokenStore.refresh();
             return true;
           }
           return error.status >= 500 && error.status < 600;
         }
       })
     );
   })).app(MyApp).start();
   ```
2. Resolve `IHttpClient` in your services. For example, `http.get('items')` sends the current token to `https://api.example.com/items`.

### Checklist

- With retries enabled on 2.0.0, only a 401 on the first GET attempt triggers a token refresh. A later 401 reaches the caller.
- The GET after a refresh counts toward the same `maxRetries` limit as retries after 5xx responses.
- Requests using other methods aren't repeated.

## 2. Stale-while-revalidate dashboards

**Goal:** Show the last successful public data while a dashboard checks for updates.

Don't use `CacheInterceptor` for this. A cache hit can give you a response that can't be read again, and a POST or an error can replace a cached GET ([#2503](https://github.com/aurelia/aurelia/issues/2503)).

### Steps

1. For a public list you can reuse for one minute, start with [CategoryService](./caching.md#simple-caching-setup). It stores **parsed values**, not responses.
2. Keep the displayed list while refreshing. In a convention-based app, put this component beside `category-service.ts` and render it with `<import from="./category-list"></import>` and `<category-list></category-list>` in `my-app.html`.

   ```typescript
   // category-list.ts
   import { resolve } from 'aurelia';
   import { CategoryService } from './category-service';

   export class CategoryList {
     private service = resolve(CategoryService);
     categories: readonly string[] = [];
     loading = false;
     message = '';

     attached() {
       return this.load();
     }

     async load(refresh = false) {
       if (this.loading) return;
       this.loading = true;
       this.message = '';
       try {
         if (refresh) this.service.invalidate();
         this.categories = await this.service.getCategories();
       } catch {
         this.message = 'Could not load categories. Try again.';
       } finally {
         this.loading = false;
       }
     }
   }
   ```

   ```html
   <!-- category-list.html -->
   <button type="button" disabled.bind="loading" click.trigger="load(true)">Refresh</button>
   <p role="status">${message}</p>
   <ul>
     <li repeat.for="category of categories">${category}</li>
   </ul>
   ```

3. If you also need automatic refresh, decide when the page should start and stop it. The service doesn't poll, update the view or combine concurrent loads for you.

### Checklist

- Call `getCategories()` twice in succession within the minute. The second call uses the stored list. The Refresh button deliberately bypasses it.
- Change a category on the server and click Refresh. Check for a second GET and the new name. Try again offline: the last list stays visible beside the error.

## 3. Abortable uploads with progress feedback

**Goal:** Cancel one upload without stopping another. Fetch doesn't report upload percentages. Show a spinner for this upload until its promise settles. For [byte progress](./forms.md#upload-with-progress-tracking), use `XMLHttpRequest`.

### Steps

1. Let Aurelia create this service. The endpoint accepts multipart form data and returns JSON. Don't set a default `Content-Type` on the client; the browser adds the boundary.

   ```typescript
   import { resolve } from 'aurelia';
   import { IHttpClient } from '@aurelia/fetch-client';

   export class UploadService {
     private http = resolve(IHttpClient);

     upload(file: File) {
       const controller = new AbortController();
       const body = new FormData();
       body.append('file', file);

       const ready = this.http.post('/files', body, { signal: controller.signal })
         .then(response => {
           if (!response.ok) throw response;
           return response.json();
         });

       return { cancel: () => controller.abort(), ready };
     }
   }
   ```

2. Keep the object returned by `upload(file)`. Connect the Cancel button to its `cancel()` method. Await its `ready` promise in a `try` block, handle `AbortError` in `catch` and clear the spinner in `finally`.

### Checklist

- Start two uploads, then cancel one while it's pending. Its promise rejects with `AbortError`; the other upload can finish.
- A 500 response isn't a successful upload. Show a failure, not a cancellation.
- `http.isRequesting` describes activity on the client, not one upload. Cancelling a request doesn't undo work already done by the server.

## 4. Time-boxed requests with automatic timeout

**Goal:** Give a report request, including reading the JSON body, eight seconds. Show a timeout message without confusing a server error with a timeout.

### Steps

1. In browsers with `AbortSignal.timeout`, pass a fresh signal for each call. The helper takes the client as an argument so it can also run outside Aurelia's construction context.

   ```typescript
   import type { IHttpClient } from '@aurelia/fetch-client';

   export async function loadReport(http: IHttpClient, timeoutMs = 8000) {
     const signal = AbortSignal.timeout(timeoutMs);
     try {
       const response = await http.get('/reports/slow', { signal });
       if (!response.ok) throw response;
       return await response.json();
     } catch (error) {
       if (signal.aborted) throw signal.reason;
       throw error;
     }
   }
   ```

   Keep the `await` on `response.json()`. The deadline can expire after the headers arrive. Reading the body can then reject with `AbortError`, so the helper reports this timeout signal's own reason instead.

2. In an async method, use your injected `http` and your app's `toast` service. Handle the timeout here; pass other failures to the caller.

   ```typescript
   try {
     return await loadReport(http);
   } catch (error) {
     if (error instanceof DOMException && error.name === 'TimeoutError') {
       toast.show('Request timed out. Please try again.');
       return;
     }
     throw error;
   }
   ```

### Checklist

- Try a fast report, then delay the response headers or the body. Only the delayed requests should time out.
- Return a 503 immediately. The caller gets the `Response`, not the timeout message.
- The client can finish tracking the request when the headers arrive. Wait for `loadReport` itself to finish before clearing a report-specific spinner.

## 5. Correlated requests with logging

**Goal:** Match a request in the server logs to a response in the browser without logging tokens, query strings or bodies.

### Steps

1. Configure `http` once. This example uses `crypto.randomUUID()` in a secure context. It adds the header when the initial URL has the same origin as the page. Use endpoints that don't redirect: the browser can forward this header to another origin. Use a client with no other interceptors so the same `Request` reaches both hooks.

   ```typescript
   const timings = new WeakMap<Request, { id: string; start: number }>();

   http.configure(config => config.withInterceptor({
     request(request) {
       if (new URL(request.url).origin === location.origin) {
         const id = crypto.randomUUID();
         request.headers.set('X-Request-Id', id);
         timings.set(request, { id, start: performance.now() });
       }
       return request;
     },
     response(response, request) {
       const timing = request && timings.get(request);
       if (request && timing) {
         const elapsed = (performance.now() - timing.start).toFixed(1);
         console.info(`[${timing.id}] ${response.status} in ${elapsed}ms`);
         timings.delete(request);
       }
       return response;
     }
   }));
   ```

2. Have the server record `X-Request-Id`. Match it to the browser console entry.

### Checklist

- A same-origin GET and POST carry different IDs. With the default status handling even a 404 gets a timing entry.
- The measurement ends when the response arrives, not after reading its body. A network failure has no response and won't produce this log.

## Pattern picker

| Outcome | Key APIs |
| --- | --- |
| Resilient, authenticated API calls | On 2.0.0, `rejectErrorResponses`, `withInterceptor`, then `withRetry`. On RC.2, [refresh once for a GET](./advanced.md#automatic-token-refresh) without `withRetry`. |
| Reuse public dashboard data | `ICacheService` and explicit invalidation |
| Abortable uploads | `AbortController`, `http.post` and `FormData` |
| Time-boxed requests | `AbortSignal.timeout` |
| Correlated logging | Custom interceptors, request headers |

See the rest of the fetch-client docs for deep dives:
- [Setup & configuration](./setting-up.md)
- [Interceptors](./interceptors.md)
- [Caching](./caching.md)
- [Abort controller](./abort-controller.md)
