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

The **mounted component** keeps its list on screen, not the cache. A new component can reuse a fresh entry. If the entry is missing or stale, it starts empty and waits for the GET.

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
     pending: AbortController | null = null;
     message = '';

     attached() {
       document.addEventListener('visibilitychange', this.onVisibilityChange);
       void this.load();
     }

     detaching() {
       document.removeEventListener('visibilitychange', this.onVisibilityChange);
       this.pending?.abort();
       this.pending = null;
     }

     private onVisibilityChange = () => {
       if (document.visibilityState === 'visible') void this.load();
     };

     async load(refresh = false) {
       if (this.pending) return;
       const controller = new AbortController();
       this.pending = controller;
       this.message = '';
       try {
         if (refresh) this.service.invalidate();
         const list = await this.service.getCategories(controller.signal);
         if (!controller.signal.aborted) this.categories = list;
       } catch {
         if (!controller.signal.aborted) this.message = 'Could not load categories. Try again.';
       } finally {
         if (this.pending === controller) this.pending = null;
       }
     }
   }
   ```

   ```html
   <!-- category-list.html -->
   <button type="button" disabled.bind="!!pending" click.trigger="load(true)">Refresh</button>
   <p role="status">${pending ? 'Loading…' : message}</p>
   <ul>
     <li repeat.for="category of categories">${category}</li>
   </ul>
   ```

3. Switch tabs and come back. Within the minute the list comes from the cache. Wait more than a minute and come back again: the component requests a new list. It ignores visibility changes during a load. Removing the component stops it listening and cancels its pending request.

### Checklist

- Call `getCategories()` twice in succession within the minute. The second call uses the stored list. The Refresh button deliberately bypasses it.
- Change a category on the server and click Refresh. Check for another GET and the new name. Try again offline: the last list stays visible beside the error.

## 3. Abortable uploads with progress feedback

**Goal:** Cancel one upload without stopping another. Show which file is still uploading. Fetch doesn't report upload percentages. For [byte progress](./forms.md#upload-with-progress-tracking), use `XMLHttpRequest`.

### Steps

1. In a convention-based app, save this as `upload-service.ts` beside `my-app.html`. The endpoint accepts multipart form data and returns JSON. Don't set a default `Content-Type` on the client; the browser adds the boundary.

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

2. Put these files in the same folder. Each component keeps its own handle from `upload(file)`. Cancel is available as soon as the upload starts.

   ```typescript
   // file-upload.ts
   import { resolve } from 'aurelia';
   import { UploadService } from './upload-service';

   export class FileUpload {
     private service = resolve(UploadService);
     pending: ReturnType<UploadService['upload']> | undefined;
     status = '';

     async start(input: HTMLInputElement) {
       const file = input.files?.[0];
       if (!file || this.pending) return;
       input.value = '';
       const task = this.service.upload(file);
       this.pending = task;
       this.status = 'Uploading ' + file.name;
       let result: string;
       try {
         await task.ready;
         result = 'Uploaded';
       } catch (error) {
         result = error instanceof DOMException && error.name === 'AbortError'
           ? 'Canceled' : 'Failed';
       }
       if (this.pending === task) {
         this.pending = undefined;
         this.status = result + ': ' + file.name;
       }
     }

     detaching() {
       this.pending?.cancel();
       this.pending = undefined;
       this.status = '';
     }
   }
   ```

   ```html
   <!-- file-upload.html -->
   <label>Upload a file
     <input type="file" disabled.bind="!!pending" change.trigger="start($event.currentTarget)">
   </label>
   <button type="button" if.bind="pending" click.trigger="pending.cancel()">Cancel</button>
   <p role="status">${status}</p>
   ```

3. In `my-app.html`, give each upload its own control. The file names can even be identical. Removing a component cancels its pending upload. The identity check keeps a late result from replacing a newer status.

   ```html
   <import from="./file-upload"></import>
   <file-upload></file-upload>
   <file-upload></file-upload>
   ```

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

1. Call `traceRequests(http)` once with the default client, before making requests. Use a secure context for `crypto.randomUUID()`, a fresh request per call and no other interceptors. The same `Request` then reaches both hooks. The header goes on same-origin requests. Use endpoints that don't redirect: the browser can forward this header to another origin.

   ```typescript
   import type { IHttpClient } from '@aurelia/fetch-client';

   export function traceRequests(http: IHttpClient) {
     const timings = new WeakMap<Request, { id: string; start: number }>();

     function finish(request: Request | undefined, result: string) {
       if (!request) return;
       const timing = timings.get(request);
       if (!timing) return;
       timings.delete(request);
       const elapsed = (performance.now() - timing.start).toFixed(1);
       console.info(`[${timing.id}] ${result} in ${elapsed}ms`);
     }

     http.configure(config => config.withInterceptor({
       request(request) {
         if (new URL(request.url).origin === location.origin) {
           const id = crypto.randomUUID();
           request.headers.set('X-Request-Id', id);
           timings.set(request, { id, start: performance.now() });
           console.info(`[${id}] ${request.method} started`);
         }
         return request;
       },
       response(response, request) {
         finish(request, `HTTP ${response.status}`);
         return response;
       },
       responseError(error, request) {
         finish(request, 'No response');
         throw error;
       }
     }));
   }
   ```

2. Have the server record `X-Request-Id`. Start two requests and let the second finish first. Match each start to its result by ID, not by the order of the messages.

### Checklist

- A same-origin GET and POST carry different IDs. With the default status handling even a 404 gets a timing entry.
- Go offline and try again. A failed fetch logs `No response` and still rejects. An abort before headers can give the same log. A request that can't even be constructed never reaches the first hook.
- The measurement ends at the response headers. A 200 followed by invalid JSON still logs `HTTP 200`. To include the body, [time the operation in the caller](./advanced.md#advanced-request-monitoring).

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
