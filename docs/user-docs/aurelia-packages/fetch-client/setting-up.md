# Setup and Configuration

After [installing the matching package](./overview.md), decide who should share the configuration. Use the default client for common settings or create a separate one for a single API. The examples below are alternatives, not steps to apply to one client. Let Aurelia construct the services.

## Quick Start

The simplest way to get started is by resolving the fetch client through Aurelia's dependency injection:

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class ApiService {
  private http = resolve(IHttpClient);

  async getUsers() {
    const response = await this.http.get('/api/users');
    if (!response.ok) throw response;
    return response.json();
  }
}
```

## Creating Instances

### Using Dependency Injection (Recommended)

By default, services in the same application that resolve `IHttpClient` share a client. To configure it before the services use it, register an app task on the **same instance** you start. In `main.ts`, keep your other registrations and supply your root component, `MyApp`.

```typescript
import Aurelia, { AppTask } from 'aurelia';
import { IHttpClient } from '@aurelia/fetch-client';
import { MyApp } from './my-app';

Aurelia.register(AppTask.creating(IHttpClient, http => {
  http.configure(config => config.withBaseUrl('https://api.example.com/'));
})).app(MyApp).start();
```

Now `http.get('users')` requests `https://api.example.com/users`. Don't set a shared base if other services expect paths such as `/api/users` to start at your site's root.

### Creating New Instances

Use a new client if the settings should apply only to this service.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve, newInstanceOf } from '@aurelia/kernel';

export class UserService {
  private httpClient = resolve(newInstanceOf(IHttpClient));

  constructor() {
    this.httpClient.configure(config => config
      .withBaseUrl('https://api.example.com/')
    );
  }

  async getUsers() {
    const response = await this.httpClient.get('users');
    if (!response.ok) throw response;
    return response.json();
  }
}
```

### Multiple Configured Instances

For applications that need to communicate with different APIs, each with its own base URL or configuration, use `newInstanceOf(IHttpClient)` to create separate instances:

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve, newInstanceOf } from '@aurelia/kernel';

export class UserApi {
  // Create a new instance specifically for user API
  private http = resolve(newInstanceOf(IHttpClient));

  constructor() {
    this.http.configure(config => config
      .withBaseUrl('https://api.example.com/users/')
    );
  }

  async getUser(id: string) {
    const response = await this.http.get(encodeURIComponent(id));
    if (!response.ok) throw response;
    return response.json();
  }
}

export class TodoApi {
  // Create a separate new instance for todo API
  private http = resolve(newInstanceOf(IHttpClient));

  constructor() {
    this.http.configure(config => config
      .withBaseUrl('https://api.example.com/todos/')
      .withDefaults({
        headers: { 'X-Custom-Header': 'todo-value' }
      })
    );
  }

  async getTodos() {
    const response = await this.http.get('');
    if (!response.ok) throw response;
    return response.json();
  }
}
```

Each service above gets its own `HttpClient` instance with its own configuration. The `UserApi` will use base URL `https://api.example.com/users/` while `TodoApi` uses `https://api.example.com/todos/`, and their configurations won't interfere with each other.

You can also combine multiple instances in a single service:

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve, newInstanceOf } from 'aurelia';

export class MultiApiService {
  // Separate instances for different APIs
  private mainApi = resolve(newInstanceOf(IHttpClient));
  private authApi = resolve(newInstanceOf(IHttpClient));

  constructor() {
    this.mainApi.configure(config => config
      .withBaseUrl('https://api.example.com/v1/')
    );

    this.authApi.configure(config => config
      .withBaseUrl('https://auth.example.com/')
      .withDefaults({
        headers: { 'X-Client-ID': 'your-client-id' }
      })
    );
  }
}
```

A new client starts without the shared client's base URL, defaults or interceptors. It doesn't copy them.

## Configuration Options

In the fragments below, `http` is an injected `IHttpClient`. Put lines that start with `config.` inside `http.configure(config => { ... })`, and run requests afterwards in an async method. Each callback starts with the existing configuration. Don't keep adding the same interceptor on every request.

### Basic Configuration

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class ApiService {
  private http = resolve(IHttpClient);

  constructor() {
    this.http.configure(config => config
      .withBaseUrl('https://api.example.com/v1/')
      .withDefaults({
        credentials: 'same-origin',
        mode: 'cors',
        headers: {
          'Accept': 'application/json'
        }
      })
      .withInterceptor({
        request(request) {
          console.log('Request:', request.method);
          return request;
        },
        response(response) {
          console.log('Response:', response.status);
          return response;
        }
      })
    );
  }
}
```

### Configuration Methods

#### `withBaseUrl(url: string)`
The client prefixes a relative **string** with the base URL. It doesn't add or remove a slash. An absolute URL bypasses this prefix, not your interceptors or default headers.
```typescript
http.configure(config => config.withBaseUrl('https://api.example.com/v1/'));

// Later, in an async method:
await http.get('users');       // → https://api.example.com/v1/users
await http.get('posts');       // → https://api.example.com/v1/posts
// '/users' would give https://api.example.com/v1//users
```

#### `withDefaults(options: RequestInit)`

Calling `withDefaults` again replaces the previous defaults. Put the credentials and headers you want to keep in the same object.

Supply a plain object for default headers, not `new Headers()`. A header set on the request takes precedence over a default of the same name. Avoid a default `Content-Type` on a client that also sends `FormData`. Don't put tokens in defaults that could be sent to another origin.

```typescript
config.withDefaults({
  headers: { Accept: 'application/json' }
});
```

With a string URL you can override options per request. With a prebuilt `Request` the client uses that request, including its method and signal, and can still add default headers. Don't pass a second set of options to change it.

#### `withInterceptor(interceptor: IFetchInterceptor)`
Adds request/response interceptors for cross-cutting concerns:
```typescript
config.withInterceptor({
  request(request) {
    // Modify outgoing requests
    request.headers.set('X-Timestamp', Date.now().toString());
    return request;
  },

  response(response) {
    // Process incoming responses
    if (!response.ok) {
      console.warn(`HTTP ${response.status}: ${response.statusText}`);
    }
    return response;
  }
});
```

#### `useStandardConfiguration()`
On a fresh client this sets `credentials: 'same-origin'` and rejects non-OK responses. Use one of these alternatives:
```typescript
config.useStandardConfiguration();

// Equivalent to:
config
  .withDefaults({ credentials: 'same-origin' })
  .rejectErrorResponses();
```

#### `rejectErrorResponses()`
Rejects with the `Response` when `response.ok` is false. Network failures and cancellation can reject with something else.
```typescript
http.configure(config => config.rejectErrorResponses());

// Now 4xx/5xx responses will reject the promise
try {
  await http.get('/api/invalid-endpoint');
} catch (error) {
  if (!(error instanceof Response)) throw error;
  console.log('HTTP error:', error.status); // e.g., 404
}
```

#### `withRetry(options?: IRetryConfiguration)`
**On 2.0.0-rc.2, leave out `withRetry()`.** A retry can go to `[object Object]` instead of the original URL and keep retrying past the limit. Raising the interval doesn't fix that. The retry examples here target 2.0.0. See [Retries in the fetch client](../../developer-guides/migrating-to-aurelia-2/from-release-candidates.md#retries-in-the-fetch-client).

Register the retry interceptor last. To retry GET requests on 5xx responses, reject HTTP errors first:
```typescript
import { RetryStrategy } from '@aurelia/fetch-client';

config.rejectErrorResponses().withRetry({
  maxRetries: 3,
  strategy: RetryStrategy.exponential,
  doRetry: (error, request) =>
    request.method === 'GET' && error instanceof Response && error.status >= 500 && error.status < 600
});
```

See [Exponential Backoff](#exponential-backoff) for the interval check.

### Advanced Configuration

#### Dynamic Headers

To compute a header for each request, set it in a request interceptor. This keeps `withDefaults` compatible with the standard `RequestInit` type: its header values are strings, not callbacks.

```typescript
config.withInterceptor({
  request(request) {
    request.headers.set('X-Timestamp', new Date().toISOString());
    return request;
  }
});
```

#### Request Event Dispatcher
To watch requests on a page, set the dispatcher when configuring the client. Here the page owns the listeners. Use the body of the browser document, not the document itself.

```typescript
import { HttpClientEvent, type IHttpClient } from '@aurelia/fetch-client';

export function trackRequests(http: IHttpClient) {
  const target = document.body;
  http.configure(config => config.withDispatcher(target));

  function started() { console.log('Request started'); }
  function drained() { console.log('No active requests'); }
  target.addEventListener(HttpClientEvent.started, started);
  target.addEventListener(HttpClientEvent.drained, drained);

  return () => {
    target.removeEventListener(HttpClientEvent.started, started);
    target.removeEventListener(HttpClientEvent.drained, drained);
  };
}
```

Call `trackRequests(http)` once when attaching the page. Save the returned function and call it when detaching. This removes your listeners, not other users of the shared client. The events are delivered asynchronously; for current activity, read `http.isRequesting`.

## Making Requests

### HTTP Methods
Import `json` from `@aurelia/fetch-client`. The following calls are independent examples with your own `userId`, `updatedUser` and endpoints. Configure `rejectErrorResponses()` first if a failed status should stop the code.

```typescript
// GET request
const users = await http.get('/api/users');
const userData = await users.json();

// POST with JSON body (body is second parameter)
const newUser = await http.post('/api/users', json({ name: 'John', email: 'john@example.com' }));

// PUT request
await http.put(`/api/users/${userId}`, json(updatedUser));

// PATCH request
await http.patch(`/api/users/${userId}`, json({ status: 'active' }));

// DELETE request
await http.delete(`/api/users/${userId}`);
```

### JSON Helper
The `json()` helper serializes the object. The fetch client recognizes the JSON body and sets `Content-Type: application/json` unless you've supplied a content type.

If you also need an [asynchronous token provider](./interceptors.md#async-interceptors-and-promise-handling), set the header in the interceptor and return the request. You don't need to serialize the body again.

```typescript
import { IHttpClient, json } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class CommentService {
  private http = resolve(IHttpClient);

  createComment(commentData: unknown) {
    return this.http.post('/api/comments', json(commentData));
  }

  // For a JSON object, you can also set the header explicitly:
  createCommentManual(commentData: unknown) {
    return this.http.post('/api/comments', JSON.stringify(commentData), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
```

### Request Options
Pass request options after the URL for GET, or after the body for POST. Here `data` is your payload and `json` is imported as above.

Pass a fresh options object each time. The write helpers currently set `method` and, when supplied, `body` on the object you pass in. If you reuse it, even `http.get` can send the previous POST again.

```typescript
// GET with custom headers
const response = await http.get('/api/data', {
  headers: {
    'Accept': 'application/xml',
    'X-Custom-Header': 'value'
  }
});

// POST with credentials
await http.post('/api/secure-endpoint', json(data), {
  credentials: 'include'
});
```

For cancellation and deadlines see [AbortController](./abort-controller.md) and [time-boxed requests](./outcome-recipes.md#id-4.-time-boxed-requests-with-automatic-timeout).

### Response Handling

By default, check the status before consuming the body:

```typescript
const response = await http.get('/api/users');
if (!response.ok) throw response;
const users = await response.json();
```

Alternatively, configure `rejectErrorResponses()` once as shown next.

## Error Handling Strategies

### Basic Error Handling
The client below rejects failed HTTP responses. Cancellation, network failure or invalid JSON can also reach the catch block. Here `redirectToLogin()` and `showServerErrorMessage()` are application functions.

```typescript
http.configure(config => config.rejectErrorResponses());

try {
  const response = await http.get('/api/users');
  const users = await response.json();
} catch (error) {
  if (error instanceof Response) {
    // HTTP error (4xx, 5xx)
    console.error(`HTTP ${error.status}: ${error.statusText}`);

    if (error.status === 401) {
      // Handle unauthorized
      redirectToLogin();
    } else if (error.status >= 500) {
      // Handle server errors
      showServerErrorMessage();
    }
  } else {
    throw error;
  }
}
```

### Centralized Error Handling

With default status handling, log non-OK responses without reading their bodies. Re-throw rejected requests so the caller still sees the failure.

```typescript
http.configure(config => config.withInterceptor({
  response(response) {
    if (!response.ok) console.warn('HTTP status:', response.status);
    return response;
  },

  responseError(error) {
    console.error('Request failed');
    throw error;
  }
}));
```

### Recovery Patterns

Don't call `client.fetch(request)` unconditionally on a 401. A second 401 can trigger the same handler again, and an uploaded body may already be consumed. See the [token-aware client](./outcome-recipes.md#id-1.-token-aware-api-client-with-automatic-retries) for a bounded GET retry and the RC.2 alternative.

## Automatic Retries

**On 2.0.0-rc.2, leave out `withRetry()`.** A retry can go to `[object Object]` instead of the original URL and keep retrying past the limit. Raising the interval doesn't fix that. The retry examples here target 2.0.0. See [Retries in the fetch client](../../developer-guides/migrating-to-aurelia-2/from-release-candidates.md#retries-in-the-fetch-client).

The examples below are alternatives for 2.0.0. Import `RetryStrategy` from `@aurelia/fetch-client`. Choose **one** policy per client and register it last. `maxRetries: 3` permits up to four attempts including the original call.

### Basic Retry Configuration
```typescript
// For 2.0.0; omit withRetry on RC.2.
import { RetryStrategy } from '@aurelia/fetch-client';

http.configure(config => config.withRetry({
  maxRetries: 3,
  interval: 1000,
  strategy: RetryStrategy.exponential
}));
```

Without `doRetry`, only failed GET, HEAD, OPTIONS, PUT and DELETE requests are eligible for retry. To include HTTP errors such as 503, call `rejectErrorResponses()` before `withRetry()`.

### Retry Strategies

#### Fixed Interval
Retries with the same delay between attempts:
```typescript
// For 2.0.0; omit withRetry on RC.2.
config.withRetry({
  maxRetries: 3,
  interval: 2000,
  strategy: RetryStrategy.fixed
});
// Retries after: 2s, 2s, 2s
```

#### Incremental Backoff
Increases delay with each retry:
```typescript
// For 2.0.0; omit withRetry on RC.2.
config.withRetry({
  maxRetries: 3,
  interval: 1000,
  strategy: RetryStrategy.incremental
});
// Retries after: 1s, 2s, 3s
```

#### Exponential Backoff
On 2.0.0, this strategy doubles the delay with each retry. The first retry waits `interval`; an interval below 1000 ms throws `AUR5007`. [On RC.2 leave retries off](#automatic-retries).
```typescript
config.withRetry({
  maxRetries: 3,
  interval: 1000,
  strategy: RetryStrategy.exponential
});
// Retries after: 1s, 2s, 4s
```

The default interval is 1000 ms. On RC.2, omitting `interval` or setting it to `1000` throws [AUR5007](../../developer-guides/error-messages/5000-to-5008/aur5007.md). Setting it to 2000 passes that configuration check **only**. [Leave retries off on RC.2](#automatic-retries).

#### Random Interval
Random delay within specified bounds:
```typescript
// For 2.0.0; omit withRetry on RC.2.
config.withRetry({
  maxRetries: 3,
  strategy: RetryStrategy.random,
  minRandomInterval: 500,
  maxRandomInterval: 2000
});
// Retries after random intervals between 500ms-2000ms
```

#### Custom Strategy
Provide your own retry timing logic:
```typescript
// For 2.0.0; omit withRetry on RC.2.
config.withRetry({
  maxRetries: 5,
  strategy: (retryCount) => {
    // Custom backoff: 100ms, 200ms, 400ms, 800ms, 1600ms
    return Math.min(100 * Math.pow(2, retryCount - 1), 5000);
  }
});
```

### Conditional Retries
On 2.0.0, retry only GET requests that receive a 5xx response. The first retry sends `X-Retry-Count: 1`. [On RC.2 leave retries off](#automatic-retries).

```typescript
import { RetryStrategy, type IRetryableRequest } from '@aurelia/fetch-client';

config.rejectErrorResponses().withRetry({
  maxRetries: 3,
  strategy: RetryStrategy.exponential,
  doRetry: (error, request) =>
    request.method === 'GET' && error instanceof Response && error.status >= 500 && error.status < 600,
  beforeRetry: (request: IRetryableRequest) => {
    request.headers.set('X-Retry-Count', String(request.retryConfig?.counter));
    return request;
  }
});
```

Without `doRetry`, only the idempotent methods — GET, HEAD, OPTIONS, PUT and DELETE — are retried. POST and PATCH are skipped because the server may already have applied them before the failure surfaced. Supplying `doRetry` replaces that default entirely, so opt non-idempotent methods in deliberately. The first argument is a `Response` when the server replied (with `rejectErrorResponses` configured) or an `Error`, such as a `TypeError`, for network failures. On 2.0.0, the client skips `doRetry` if the signal is already aborted or the failure is an `AbortError`. See [cancellation during a retry](./abort-controller.md#abortcontroller-and-retries).

### Complete Retry Configuration
Import the type from `@aurelia/fetch-client`. This excerpt shows the options, not fields you need to declare. Despite the `Response` annotation on `doRetry`, check the actual value at runtime: a network error isn't a response.

```typescript
import type { HttpClient } from '@aurelia/fetch-client';

interface IRetryConfiguration {
  maxRetries: number;                                    // Maximum retry attempts
  interval?: number;                                     // Base interval in milliseconds
  strategy?: number | ((retryCount: number) => number);   // RetryStrategy constant or custom delay
  minRandomInterval?: number;                            // Min random interval (for random strategy)
  maxRandomInterval?: number;                            // Max random interval (for random strategy)
  doRetry?(response: Response, request: Request): boolean | Promise<boolean>; // Conditional retry logic; defaults to retrying only idempotent methods
  beforeRetry?(request: Request, client: HttpClient): Request | Promise<Request>; // Request modification before retry
}
```

### Real-world Example
Use a 2.0.0 client dedicated to `https://api.example.com`. [On RC.2 leave retries off](#automatic-retries). The app supplies `refreshTokenIfNeeded()`, which returns the latest token and uses a separate client for refresh. This policy retries a GET after a network failure or 5xx, not after a 401.

```typescript
import { RetryStrategy } from '@aurelia/fetch-client';

http.configure(config => config.rejectErrorResponses().withRetry({
  maxRetries: 3,
  strategy: RetryStrategy.exponential,
  interval: 1000,

  doRetry: (error, request) => {
    if (request.method !== 'GET' || new URL(request.url).origin !== 'https://api.example.com') return false;
    return error instanceof TypeError ||
      (error instanceof Response && error.status >= 500 && error.status < 600);
  },

  beforeRetry: async request => {
    // Refresh auth token before retry if needed
    if (request.headers.get('Authorization')) {
      const newToken = await refreshTokenIfNeeded();
      request.headers.set('Authorization', `Bearer ${newToken}`);
    }

    // Add retry tracking
    request.headers.set('X-Retry-Time', Date.now().toString());

    return request;
  }
}));
```

This example retries GET requests on 5xx responses and `TypeError` failures. A network failure normally reaches `doRetry` as a `TypeError`, not an absent response.

> **Important**: Only one retry interceptor can be configured per client, and it must be the last interceptor in the chain.
