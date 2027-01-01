# Utilities and Lifecycle Management

Use `buildRequest()` to inspect a request before sending it, `dispose()` to release resources on a client you own, and `json()` to serialize a request body. The browser examples use these imports as needed. Aurelia creates the classes that call `resolve`. A standalone `http` in a fragment is an `IHttpClient` you've already resolved.

```typescript
import { IHttpClient, json } from '@aurelia/fetch-client';
import { newInstanceOf, resolve } from '@aurelia/kernel';
```

## Advanced HttpClient Methods

### buildRequest()

The `buildRequest()` method allows you to construct a `Request` object using the HttpClient's configuration without actually sending the request. This is useful for request inspection, manual request manipulation, or integration with other libraries.

#### Method Signature

```typescript
buildRequest(input: string | Request, init: RequestInit | undefined): Request
```

#### How It Works

For a string URL, the client prepends `baseUrl` to a relative path, applies defaults and request options, and fills in missing headers. It doesn't run interceptors. In TypeScript, pass `undefined` as the second argument if you have no options.

For an existing `Request`, it returns **the same object** and can add missing default headers. It ignores the second argument and doesn't replace the URL, method or credentials. To change options, construct a new `Request` first.

#### Basic Usage

```typescript
export class RequestBuilderService {
  private http = resolve(newInstanceOf(IHttpClient));

  constructor() {
    this.http.configure(config => config
      .withBaseUrl('https://api.example.com')
      .withDefaults({
        headers: {
          'Accept': 'application/json'
        }
      })
    );
  }

  buildExampleRequest() {
    // Build a request without sending it
    const request = this.http.buildRequest('/users/123', undefined);

    console.log(request.url);        // 'https://api.example.com/users/123'
    console.log(request.method);     // 'GET'
    console.log(request.headers.get('Accept'));        // 'application/json'

    return request;
  }
}
```

#### Advanced Request Building

```typescript
export class AdvancedRequestBuilder {
  private http = resolve(IHttpClient);

  buildPostRequest() {
    // Build a POST request with body
    const request = this.http.buildRequest('/api/users', {
      method: 'POST',
      body: JSON.stringify({ name: 'John Doe', email: 'john@example.com' })
    });

    // Content-Type automatically set to 'application/json' when body is JSON
    console.log(request.headers.get('Content-Type')); // 'application/json'

    return request;
  }

  buildRequestWithCustomHeaders() {
    const request = this.http.buildRequest('/api/data', {
      headers: {
        'X-Custom-Header': 'CustomValue'
      }
    });

    // Default headers are merged with custom headers
    return request;
  }

  buildFromExistingRequest() {
    // You can also pass an existing Request object
    const originalRequest = new Request('https://example.com/api/data');
    return this.http.buildRequest(originalRequest, undefined); // same object
  }
}
```

#### Practical Use Cases

##### 1. Request Inspection and Debugging

```typescript
export class RequestDebugger {
  private http = resolve(IHttpClient);

  async inspectRequest(url: string, init?: RequestInit) {
    // Build the request to inspect it before sending
    const request = this.http.buildRequest(url, init);

    console.group('Request Details');
    console.log('Origin:', new URL(request.url).origin);
    console.log('Method:', request.method);
    console.log('Content-Type:', request.headers.get('Content-Type'));
    console.log('Mode:', request.mode);
    console.log('Credentials:', request.credentials);
    console.groupEnd();

    // Now send it
    return this.http.fetch(request);
  }
}
```

##### 2. Manual Request Queue Management

```typescript
export class RequestQueue {
  private http = resolve(IHttpClient);
  private queue: Request[] = [];

  queueRequest(url: string, init?: RequestInit) {
    // Build requests and add to queue
    const request = this.http.buildRequest(url, init);
    this.queue.push(request);
  }

  processQueue() {
    console.log(`Processing ${this.queue.length} queued requests`);

    // Take this batch before awaiting. New arrivals stay in the queue.
    const batch = this.queue.splice(0);
    return Promise.allSettled(
      batch.map(request => this.http.fetch(request))
    );
  }
}
```

##### 3. Integration with Third-Party Libraries

```typescript
export class RequestAdapter {
  private http = resolve(IHttpClient);

  buildForExternalLibrary(url: string) {
    return this.http.buildRequest(url, undefined);
  }
}
```

Pass the result only to a library that expects a `Request`. Sending it outside the client bypasses interceptors. A WebSocket's protocols argument is not a place for an HTTP Authorization header.

##### 4. Conditional Request Execution

```typescript
export class ConditionalRequestService {
  private http = resolve(IHttpClient);

  async fetchWithCondition(url: string, shouldFetch: () => boolean) {
    // Build the request early
    const request = this.http.buildRequest(url, undefined);

    // Perform expensive computation or wait for condition
    await this.waitForCondition();

    if (shouldFetch()) {
      // Send the pre-built request
      return this.http.fetch(request);
    } else {
      console.log('Request cancelled based on condition');
      return null;
    }
  }

  private waitForCondition(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 1000));
  }
}
```

#### Important Notes

1. **Base URL**: The client concatenates strings. Use one slash at the join, as in `https://api.example.com` and `/users/123`.
2. **Header merging**: Request headers take precedence over defaults. Even an absolute URL can receive default headers, so don't attach credentials indiscriminately.
3. **Content type**: For a string URL with a JSON string body, the client sets `Content-Type: application/json` unless you specified a content type in the request or the defaults.
4. **Request bodies**: A consumed body can't be sent again. If another read is necessary, clone the request before consuming it.

### dispose()

The `dispose()` method performs cleanup of the HttpClient instance, releasing resources and cleaning up interceptors.

#### Method Signature

```typescript
dispose(): void
```

#### What It Does

When `dispose()` is called:

1. Calls `dispose()` on all registered interceptors (if they implement it)
2. Clears the interceptor array
3. Removes the event dispatcher reference

It doesn't cancel in-flight requests or reset the base URL and defaults. Use an [abort signal](./abort-controller.md) to cancel requests.

#### Basic Usage

`resolve(IHttpClient)` normally returns a shared client. Don't dispose it when one component leaves: you'd remove the interceptors for everyone else too. For a private client, resolve `newInstanceOf(IHttpClient)` and dispose it when its owner is finished.

#### Interceptor Cleanup

If an interceptor registers a listener, remove it when the client calls its `dispose()`.

```typescript
import type { IFetchInterceptor } from '@aurelia/fetch-client';

export class RequestCounter implements IFetchInterceptor {
  private count = 0;
  private report = () => console.log('Requests:', this.count);

  constructor() {
    document.addEventListener('visibilitychange', this.report);
  }

  request(request: Request) {
    this.count++;
    return request;
  }

  dispose() {
    document.removeEventListener('visibilitychange', this.report);
  }
}
```

#### Component Lifecycle Integration

Using the interceptor above in a component view model:

```typescript
export class ReportPanel {
  private http = resolve(newInstanceOf(IHttpClient));

  constructor() {
    this.http.configure(config => config.withInterceptor(new RequestCounter()));
  }

  fetchData() {
    return this.http.get('/api/report');
  }

  dispose() {
    this.http.dispose();
  }
}
```

#### Complete Cleanup Example

When Aurelia disposes `ReportPanel`, the component disposes its own client, which calls `RequestCounter.dispose()`. Don't call both methods yourself. If you instantiate a service rather than a component, arrange for its owner to call its cleanup method. Adding a `dispose()` method to an ordinary service doesn't tie it to the component's lifetime.

#### Best Practices

In tests, dispose the client you created in teardown. To check the example, dispatch a `visibilitychange` event before and after disposal. The listener should report the count only before disposal.

## Utility Functions

### json()

A utility function for serializing objects to JSON strings, primarily for creating request bodies.

#### Function Signature

```typescript
function json(body: unknown, replacer?: (key: string, value: unknown) => unknown): string
```

#### Basic Usage

```typescript
import { json } from '@aurelia/fetch-client';

export class JsonUtilityExample {
  createJsonBody() {
    const user = {
      name: 'John Doe',
      email: 'john@example.com',
      age: 30
    };

    // Simple JSON serialization
    const jsonString = json(user);
    console.log(jsonString); // '{"name":"John Doe","email":"john@example.com","age":30}'

    return jsonString;
  }
}
```

#### With Request Body

These endpoints return JSON on success. For a 204 No Content response, skip the body read.

```typescript
import { IHttpClient, json } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class UserService {
  private http = resolve(IHttpClient);

  async createUser(userData: UserData) {
    // Use json() utility to create request body
    const response = await this.http.post('/api/users', json(userData));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  async updateUser(userId: string, updates: Partial<UserData>) {
    const response = await this.http.put(
      `/api/users/${userId}`,
      json(updates)
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }
}

interface UserData {
  name: string;
  email: string;
  age: number;
  preferences?: Record<string, unknown>;
}
```

#### Custom Replacer Function

The `replacer` parameter allows you to customize serialization:

```typescript
export class AdvancedJsonService {
  createFilteredJson() {
    const data = {
      name: 'John',
      password: 'secret123',  // Should not be serialized
      email: 'john@example.com',
      internalId: '12345'     // Should not be serialized
    };

    // Filter out sensitive fields
    const jsonString = json(data, (key, value) => {
      if (key === 'password' || key === 'internalId') {
        return undefined; // Exclude from JSON
      }
      return value;
    });

    console.log(jsonString); // '{"name":"John","email":"john@example.com"}'
    return jsonString;
  }

  createTransformedJson() {
    const data = {
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-15'),
      values: [1, 2, 3, 4, 5]
    };

    // Dates already reach the replacer as ISO strings.
    const jsonString = json(data, (key, value) => {
      // Convert arrays to comma-separated strings
      if (Array.isArray(value)) {
        return value.join(',');
      }
      return value;
    });

    console.log(jsonString);
    // '{"createdAt":"2024-01-01T00:00:00.000Z","updatedAt":"2024-01-15T00:00:00.000Z","values":"1,2,3,4,5"}'

    return jsonString;
  }
}
```

#### Handling Edge Cases

```typescript
export class EdgeCaseHandling {
  testEdgeCases() {
    // Undefined becomes empty object
    console.log(json(undefined));  // '{}'

    // Null is preserved
    console.log(json(null));       // 'null'

    // Empty object
    console.log(json({}));         // '{}'

    // Circular references will throw (use replacer to handle)
    const circular: any = { name: 'test' };
    circular.self = circular;

    try {
      json(circular);
    } catch (error) {
      console.error('Cannot serialize circular reference');
    }
  }

  handleCircularReferences() {
    const seen = new WeakSet();

    const data: any = { name: 'test' };
    data.self = data;

    const jsonString = json(data, (key, value) => {
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) {
          return '[Circular]';
        }
        seen.add(value);
      }
      return value;
    });

    console.log(jsonString); // '{"name":"test","self":"[Circular]"}'
  }
}
```

#### Practical Examples

##### API Request Builder

```typescript
export class ApiRequestBuilder {
  private http = resolve(IHttpClient);

  async createResource(type: string, data: Record<string, unknown>) {
    // Wrap data in API envelope format
    const envelope = {
      type,
      data,
      timestamp: new Date(),
      version: '1.0'
    };

    const response = await this.http.post(
      '/api/resources',
      json(envelope)
    );

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }
}
```

##### Data Sanitization

This example redacts only the exact field names listed. For an API with a fixed set of fields, send just those fields instead.

```typescript
export class DataSanitizer {
  private http = resolve(IHttpClient);
  private sensitiveFields = ['password', 'ssn', 'creditCard', 'apiKey'];

  async sendSanitizedData(url: string, data: Record<string, unknown>) {
    // Automatically filter sensitive fields
    const sanitized = json(data, (key, value) => {
      if (this.sensitiveFields.includes(key)) {
        return '[REDACTED]';
      }
      return value;
    });

    return this.http.post(url, sanitized);
  }
}
```

#### Comparison with JSON.stringify()

```typescript
// Using json() utility
import { json } from '@aurelia/fetch-client';
const body1 = json({ name: 'John' });        // Returns '{"name":"John"}'
const body2 = json(undefined);               // Returns '{}'

// Using JSON.stringify() directly
const body3 = JSON.stringify({ name: 'John' }); // Returns '{"name":"John"}'
const body4 = JSON.stringify(undefined);        // Returns undefined, not a string

// The json() utility treats undefined as an empty object,
// which is more convenient for optional request bodies
```

## Error Handling

### Error Code System

These codes identify Fetch Client configuration and interceptor errors. A network failure, cancellation or rejected `Response` need not have an Aurelia error code.

#### Error Codes Reference

The examples below show alternatives. Try each on a **fresh** client, not one after another: configuration can append interceptors even before a check fails. The wrong examples are deliberate failures. TypeScript can reject some before they reach the runtime check.

### AUR5000: Fetch Function Not Found

**Error Message**: "Could not resolve fetch function. Please provide a fetch function implementation or a polyfill for the global fetch function."

**Cause**: The global `fetch` function is not available.

**Solution**: For example, if you've installed `whatwg-fetch`, load it before creating the client:

```typescript
import 'whatwg-fetch';
```

Or register your own implementation of `fetch` on the Aurelia instance you start. Supply your app component and your fetch function in the two local modules:

```typescript
import Aurelia, { Registration } from 'aurelia';
import { IFetchFn } from '@aurelia/fetch-client';
import { MyApp } from './my-app';
import { myCustomFetchImplementation } from './custom-fetch';

Aurelia.register(
  Registration.instance(IFetchFn, myCustomFetchImplementation)
).app(MyApp).start();
```

### AUR5001: Invalid Configuration Return

**Error Message**: "The config callback did not return a valid HttpClientConfiguration like instance. Received {type}"

**Cause**: Configuration callback returned an invalid value.

**Solution**: Ensure your configuration callback returns a valid configuration:

```typescript
// Wrong - returning wrong type
http.configure(config => {
  return 'invalid'; // ❌ Returns string instead of configuration
});

// Correct - return configuration or void
http.configure(config => {
  config.withBaseUrl('https://api.example.com');
  return config; // ✅ Return the configuration object
});

// Also correct - no return (void)
http.configure(config => {
  config.withBaseUrl('https://api.example.com');
  // ✅ Void return is fine
});
```

### AUR5002: Invalid Configuration Type

**Error Message**: "invalid config, expecting a function or an object, received {type}"

**Cause**: Called `configure()` with an invalid argument type.

**Solution**: Pass either a function or RequestInit object:

```typescript
// Wrong - invalid type
http.configure('invalid'); // ❌

// Correct - function
http.configure(config => {
  config.withBaseUrl('https://api.example.com');
}); // ✅

// Correct - RequestInit object
http.configure({
  headers: { 'Accept': 'application/json' }
}); // ✅
```

### AUR5003: Invalid Default Headers

**Error Message**: "Default headers must be a plain object."

**Cause**: Provided a `Headers` instance instead of a plain object for default headers.

**Solution**: Use plain objects for default headers:

```typescript
// Wrong - Headers instance
http.configure(config => config.withDefaults({
  headers: new Headers({ 'Accept': 'application/json' }) // ❌
}));

// Correct - plain object
http.configure(config => config.withDefaults({
  headers: { 'Accept': 'application/json' } // ✅
}));
```

### AUR5004: Multiple Retry Interceptors

**Error Message**: "Only one RetryInterceptor is allowed."

**Cause**: Attempted to register more than one `RetryInterceptor`.

**Solution**: Use only one retry interceptor.

> **2.0.0-rc.2:** The retry examples below explain configuration errors. Leave out `withRetry` in your app on this version. A retry can [send a GET to the wrong URL and lose the retry limit](./setting-up.md#automatic-retries).

```typescript
// Wrong - multiple retry interceptors
http.configure(config => config
  .withRetry({ maxRetries: 3 })
  .withRetry({ maxRetries: 5 }) // ❌ Second retry interceptor
);

// Correct on 2.0.0; omit withRetry on RC.2
http.configure(config => config
  .withRetry({ maxRetries: 3 }) // ✅
);
```

### AUR5005: Retry Interceptor Not Last

**Error Message**: "The retry interceptor must be the last interceptor defined."

**Cause**: The retry interceptor was not registered as the final interceptor.

**Solution**: Register the retry interceptor last. Here `loggingInterceptor` is your own interceptor:

```typescript
// Wrong - retry not last
http.configure(config => config
  .withRetry({ maxRetries: 3 })        // ❌ Not last
  .withInterceptor(loggingInterceptor) // This comes after retry
);

// Correct on 2.0.0; omit withRetry on RC.2
http.configure(config => config
  .withInterceptor(loggingInterceptor)
  .withRetry({ maxRetries: 3 })        // ✅ Last interceptor
);
```

### AUR5006: Invalid Interceptor Result

**Error Message**: "An invalid result was returned by the interceptor chain. Expected a Request or Response instance, but got [{invalid]"

**Cause**: The request interceptor chain finished with something other than a `Request` or `Response`. The following fragments go inside `http.configure(config => { ... })`.

**Solution**: Ensure interceptors return valid types:

```typescript
// Wrong - returning invalid type
config.withInterceptor({
  request: (request) => {
    return 'invalid'; // ❌ Must return Request or Response
  }
});

// Correct - return Request
config.withInterceptor({
  request: (request) => {
    return request; // ✅ Return Request object
  }
});

// Correct - return Response to short-circuit
config.withInterceptor({
  request: (request) => {
    return new Response('cached'); // ✅ Return Response to bypass fetch
  }
});
```

### AUR5007: Invalid Exponential Interval

**Error Message**: "An interval less than 1 second is not allowed when using the exponential retry strategy. Received: {interval}"

**Cause**: Exponential retry strategy configured with too short an interval.

**Solution**: In the code for 2.0.0, use an interval of at least 1000 ms, or omit `interval` to use the one-second default.

**On 2.0.0-rc.2**, the message says “less than or equal to”. Both 1000 ms and an omitted interval throw [AUR5007](../../developer-guides/error-messages/5000-to-5008/aur5007.md). An interval of 2000 ms passes that check but doesn't fix the [retry behavior](./setting-up.md#automatic-retries). Leave out `withRetry` on RC.2.

```typescript
import { RetryStrategy } from '@aurelia/fetch-client';

// Wrong - interval too short for exponential
http.configure(config => config.withRetry({
  maxRetries: 3,
  strategy: RetryStrategy.exponential,
  interval: 500 // ❌ < 1000ms
}));
```

```typescript
import { RetryStrategy } from '@aurelia/fetch-client';

// Correct on 2.0.0; omit withRetry on RC.2
http.configure(config => config.withRetry({
  maxRetries: 3,
  strategy: RetryStrategy.exponential,
  interval: 1000
}));
```

### AUR5008: Invalid Retry Strategy

**Error Message**: "Invalid retry strategy: {strategy}"

**Cause**: The client tried to calculate a retry delay with an unsupported strategy. Configuration alone doesn't trigger this error. Use a `RetryStrategy` value or a function that returns the delay in milliseconds.

**Solution**: Use valid retry strategy constants:

```typescript
import { RetryStrategy } from '@aurelia/fetch-client';

// Wrong - invalid strategy
http.configure(config => config.withRetry({
  maxRetries: 3,
  strategy: 'invalid' // ❌
}));

// Correct on 2.0.0; omit withRetry on RC.2
http.configure(config => config.withRetry({
  maxRetries: 3,
  strategy: RetryStrategy.fixed // ✅
}));

// Available strategies:
// - RetryStrategy.fixed
// - RetryStrategy.incremental
// - RetryStrategy.exponential
// - RetryStrategy.random
```

### Error Handling Best Practices

#### Development vs Production

A development build includes a message and a documentation link. A production build can give just the code and details, such as `AUR5007:500`. Look up the code in the [error reference](../../developer-guides/error-messages/README.md). Don't assume a caught value has a `message` property.

## Cache Implementation Details

The following details explain the response interceptor, not a working HTTP caching recipe. On RC.2 and in the current implementation a second GET can fail instead of returning a readable response. See [Caching](./caching.md) for caching data with `ICacheService` instead.

### Cache Key Generation

The interceptor looks up GETs by `au:interceptor:` followed by the full `request.url`, including query parameters.

#### Cache Key Examples

A request to `https://api.example.com/users?page=1` uses `au:interceptor:https://api.example.com/users?page=1`. Page 2 has a different key. Two users requesting page 1 with different authorization headers have the **same** key.

### Cache Header Marker

The interceptor tries to set `x-au-fetch-cache: hit` on a cached response. That can fail with immutable headers. Even if it succeeds, a previously read response body cannot be consumed again.

### Refresh Stale Immediate

With `refreshStaleImmediate: true` and a positive `staleTime`, the interceptor asks the cache service to schedule a new request. That doesn't solve the response reuse problem.

## Summary

This guide covered:

- **buildRequest()**: Build requests without sending them
- **dispose()**: Proper cleanup of HttpClient and interceptors
- **json()**: Utility for JSON serialization with custom replacers
- **Error Codes**: Distinguish configuration problems from fetch failures
- **Cache Details**: Understand the limits of response caching
