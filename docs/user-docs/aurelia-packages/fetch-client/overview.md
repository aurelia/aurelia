# Fetch Client

Use `@aurelia/fetch-client` to share a base URL, headers or error handling across requests. You still get a Fetch `Response`. Check its status before reading the body.

In an Aurelia app, run `npm ls aurelia`. Install the matching version of `@aurelia/fetch-client`, for example `npm i @aurelia/fetch-client@2.0.0-rc.2` for an RC.2 app. You don't need to register the client. Let Aurelia create your service: `resolve` runs while the container is constructing it. If an example imports from `@aurelia/kernel`, install that matching dependency too, or import `resolve` and `newInstanceOf` from `aurelia`.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from 'aurelia';

export class ApiService {
  private http = resolve(IHttpClient);

  async getUsers() {
    const response = await this.http.get('/api/users');
    if (!response.ok) throw response;
    return response.json();
  }
}
```

## Why Use Aurelia's Fetch Client?

### **Built for Production**
[Handle non-OK responses](./setting-up.md#error-handling-strategies) in one place. A server can return a 404 with valid JSON. Parsing that JSON alone won't tell you that the request failed.

### **Developer Experience**
[Set up one client for the application](./setting-up.md#creating-instances) or isolate a service's settings. See [the recipes](./outcome-recipes.md) for authentication and uploads.

### **Performance Features**
[Cancel a request](./abort-controller.md) when you no longer need its result. For identical calls to a public endpoint, [share a pending read](./advanced.md#request-deduplication) in your service. The client doesn't combine them automatically.

## Quick Start

For a service with its own API, resolve a separate client. Here `rejectErrorResponses()` makes a non-OK response reject with the `Response` itself. The two methods expect an API that accepts JSON and returns JSON for a user lookup.

```typescript
import { IHttpClient, json } from '@aurelia/fetch-client';
import { newInstanceOf, resolve } from 'aurelia';

export class UserService {
  private http = resolve(newInstanceOf(IHttpClient));

  constructor() {
    // One-time configuration
    this.http.configure(config => config
      .withBaseUrl('https://api.example.com/')
      .rejectErrorResponses() // Reject on 4xx/5xx status codes
    );
  }

  createUser(userData: unknown) {
    return this.http.post('users', json(userData));
  }

  async getUser(id: number) {
    const response = await this.http.get(`users/${id}`);
    return response.json();
  }
}
```

## Core Features

### **HTTP Methods**
For `post`, `put`, `patch` and `delete`, pass the body as the second argument and any request options as the third. Use `undefined` for the body if you only need to pass options.

Use a fresh [options object](./setting-up.md#request-options) for each call. Reusing the options from a POST can make a later GET repeat the POST.

```text
http.get(url, options?)
http.post(url, body?, options?)
http.put(url, body?, options?)
http.patch(url, body?, options?)
http.delete(url, body?, options?)
http.fetch(url, options?) // For custom methods
```

### **Request Status Tracking**
In the remaining snippets, `http` is an injected client. Run requests in an async method. Try configurations separately: calling `configure` again with a callback can add to the existing interceptors. The counters cover client calls, not reading the response body or measuring upload progress.
```typescript
console.log(http.isRequesting);        // boolean
console.log(http.activeRequestCount);  // number of active requests
console.log(http.isConfigured);        // configuration status
```

### **Smart Base URL Handling**
Use a trailing slash on the base or a leading slash on the path, not both. The client joins the strings as written.

Try each request separately on a fresh client without credentials. Replace the example URLs with endpoints you control.

```typescript
http.configure(config => config.withBaseUrl('https://api.example.com/v1/'));

// Relative URLs use the base
await http.get('users');      // → https://api.example.com/v1/users

// An absolute URL bypasses the base, not the headers or interceptors.
await http.get('https://other.example.com/data'); // → https://other.example.com/data
```

## Advanced Capabilities

### **Intelligent Caching**

Cache **parsed data** you can safely reuse, not a `Response` whose body a caller may already have read. [The caching guide](./caching.md#simple-caching-setup) shows how to store a public list with `ICacheService` and invalidate it. Don't use `CacheInterceptor` for this: [#2503](https://github.com/aurelia/aurelia/issues/2503) also affects which requests can populate the cache.

### **Automatic Retries**
**On 2.0.0-rc.2, leave out `withRetry()`.** A retry can go to `[object Object]` instead of the original URL and keep retrying past the limit. Raising the interval doesn't fix that. The retry examples here target 2.0.0. See [Retries in the fetch client](../../developer-guides/migrating-to-aurelia-2/from-release-candidates.md#retries-in-the-fetch-client).

Retry GET requests that receive a 5xx response:
```typescript
import { RetryStrategy } from '@aurelia/fetch-client';

http.configure(config => config.rejectErrorResponses().withRetry({
  maxRetries: 3,
  strategy: RetryStrategy.exponential,
  doRetry: (error, request) =>
    request.method === 'GET' && error instanceof Response && error.status >= 500 && error.status < 600
}));
```

`rejectErrorResponses()` makes HTTP errors eligible for retry. `doRetry` replaces the default method filter, so the example checks both the method and the status.

For the timing and the RC.2 configuration error, see [Exponential Backoff](./setting-up.md#exponential-backoff).

### **Powerful Interceptors**

To inspect a response before the caller reads it, return it without consuming its body. With the default configuration, the following interceptor also sees HTTP errors:

```typescript
http.configure(config => config.withInterceptor({
  response(response) {
    console.log(response.status);
    return response;
  }
}));
```

## What's Different from Native Fetch?

| Feature | Native Fetch | Aurelia Fetch Client |
|---------|--------------|---------------------|
| Error Handling | HTTP status alone doesn't reject | `rejectErrorResponses()` rejects non-OK responses |
| Configuration | Pass options to each call | Set client defaults and override them per call |
| Caching | Browser HTTP cache | The browser cache still applies. Store parsed values separately if needed |
| Retries | Application code | Opt in with `withRetry()` after RC.2 |
| Interceptors | Application code | Request, response and error hooks |
| JSON Handling | Serialize and parse | `json(data)` serializes a body. Use `response.json()` to read one |
| Base URLs | Resolve relative to the document in a browser | Prefix relative strings with the configured base |
| Request Tracking | Application code | `isRequesting` and `activeRequestCount` |

## Common Use Cases

**Authentication:** [Send the token only to your API and handle an expired session](./outcome-recipes.md#id-1.-token-aware-api-client-with-automatic-retries). A base URL alone doesn't restrict where the client can send a header.

**Form submissions:** In an async method with a selected `file: File`, let the browser supply the multipart boundary. Don't set a default JSON content type on this client.

```typescript
const formData = new FormData();
formData.append('file', file);
formData.append('description', 'Profile photo');

const response = await http.post('/upload', formData);
if (!response.ok) throw response;
```

## Integration with Aurelia DI

Two services that resolve `IHttpClient` in the same app normally share one instance. Configuring it in one service affects the other. The `newInstanceOf(IHttpClient)` in [Quick Start](#quick-start) gives that service a fresh client, **not** a copy of the shared configuration.

## Next Steps

- **[Setting Up](./setting-up.md)**: Basic configuration and usage patterns
- **[Interceptors](./interceptors.md)**: Implement cross-cutting concerns
- **[Advanced Configuration](./advanced.md)**: Authentication, request tracking and queues
- **[Forms](./forms.md)**: File uploads and form data handling
- **[Response Types](./response-types.md)**: Working with different response formats
