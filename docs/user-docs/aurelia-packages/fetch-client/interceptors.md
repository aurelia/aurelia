# Interceptors in Aurelia Fetch Client

Interceptors are a powerful feature of Aurelia's Fetch Client, allowing you to modify requests and responses or perform side effects like logging and authentication. They enable developers to implement centralized logic that handles various aspects of HTTP communication.

## Understanding Interceptors

Interceptors can be attached to the Fetch Client configuration and consist of four optional methods: `request`, `requestError`, `response`, and `responseError`, plus an optional `dispose` that runs when the client is disposed. Here’s how each method operates:

- `request`: Invoked before a request is sent. This method receives the `Request` object and can modify it or return a new one. It can also return a `Response` object to short-circuit the fetch operation.
- `requestError`: Handles a rejection from an earlier request hook. Return a `Request` or `Response` to recover, or throw to propagate it. A failure constructing the original request happens before the hooks run.
- `response`: Receives the server's response or a response supplied by a request hook. Return a response for the caller. Returning a `Request` starts another request cycle, so an unconditional retry can loop.
- `responseError`: Handles a fetch rejection or a rejection from an earlier response hook. Return a `Response` to recover, or throw to propagate it.

Both chains run in registration order. Each pair works like `promise.then(success, failure)`: a hook's own error handler doesn't catch what that hook throws. An unhandled request rejection never enters the response chain.

The four hooks may return promises. The client calls `dispose()` synchronously when you dispose the client.

## Example Interceptors

The following services configure the shared client in their constructors. Resolve the service you need through Aurelia's DI before making the first request. For example, call `resolve(LoggingInterceptorService)` in your root component's constructor.

### Logging Interceptor

This example logs the method and response status for calls on this client. For overlapping calls or a failure before any response arrives, [match each result to its request ID](./outcome-recipes.md#id-5.-correlated-requests-with-logging) instead.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class LoggingInterceptorService {
  private http = resolve(IHttpClient);

  constructor() {
    this.http.configure(config => {
      config.withInterceptor({
          request(request) {
              console.log(`Requesting: ${request.method}`);
              return request;
          },
          response(response) {
              console.log(`Received: ${response.status}`);
              return response;
          }
      });
    });
  }
}
```

### Authentication Interceptor

This interceptor adds a bearer token only for the API origin. Replace the placeholder with a call to your token provider, as in [Dynamic Authorization Headers](./advanced.md#dynamic-authorization-headers).

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class AuthInterceptorService {
  private http = resolve(IHttpClient);

  constructor() {
    this.http.configure(config => {
      config.withInterceptor({
          request(request) {
              if (new URL(request.url).origin === 'https://api.example.com') {
                  const token = 'YOUR_AUTH_TOKEN';
                  request.headers.set('Authorization', `Bearer ${token}`);
              }
              return request;
          }
      });
    });
  }
}
```

### Error Handling Interceptor

By default a 404 goes to `response`: this example reports it and still returns the response. A network failure goes to `responseError`, which reports and rethrows. To reject non-2xx responses instead, call `config.rejectErrorResponses()` before registering this interceptor.

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';

export class ErrorHandlingInterceptorService {
  private http = resolve(IHttpClient);

  constructor() {
    this.http.configure(config => {
      config.withInterceptor({
          response(response) {
              if (!response.ok) {
                  handleError(response);
              }
              return response;
          },
          responseError(error) {
              handleError(error);
              throw error; // Rethrow error after handling
          }
      });
    });
  }
}

function handleError(error: unknown) {
    console.error('Fetch error:', error instanceof Response ? error.status : 'request failed');
    // Implement error logging, user notifications, etc.
}
```

### Transfer Cache Interceptor

For server-rendered apps, `TransferCacheInterceptor` records `GET` and `HEAD` responses during the server render and replays them during hydration, so the client does not request the same data twice:

```typescript
import { IContainer } from '@aurelia/kernel';
import { IHttpClient, TransferCacheInterceptor } from '@aurelia/fetch-client';
import { AppTask, ITransferState } from '@aurelia/runtime-html';

export const TransferCacheTask = AppTask.creating(IContainer, container => {
  container.get(IHttpClient).configure(config => config
    .withInterceptor(new TransferCacheInterceptor(container.get(ITransferState))));
});
```

Requests carrying an `Authorization` or `Cookie` header are never recorded. The server checks the request after every request interceptor has run, so an authentication interceptor keeps its requests out of the cache wherever it sits in the chain. Register `TransferCacheInterceptor` after any interceptor that changes the request URL: the client looks up the URL as it reaches this interceptor, while the server records the final one. Register it before any interceptor that rewrites responses, or the replayed copy is rewritten twice. See [Transferring server state](../../getting-to-know-aurelia/transfer-state.md) for the server setup and the full list of rules.

## Advanced Interceptor Patterns

### Async Interceptors and Promise Handling

In the next examples, call the configuration function once with your client. For this one, also pass your app's async token provider. If it rejects, the request isn't sent. If the provider needs to make a request of its own, use a separate client to avoid calling the same hook again.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function addAuthentication(http: IHttpClient, getToken: () => Promise<string>) {
  http.configure(config => config.withInterceptor({
    async request(request) {
      if (new URL(request.url).origin === 'https://api.example.com') {
        const token = await getToken();
        request.headers.set('Authorization', `Bearer ${token}`);
      }
      return request;
    }
  }));
}
```

If a hook needs the service instance as `this`, use an arrow function defined in the service. In `request(request) { ... }`, `this` is the interceptor object.

### Request Transformation Chain

The second interceptor sees the headers set by the first. An explicit `Accept` header on the request still wins.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function configureRequests(http: IHttpClient) {
  http.configure(config => config
    .withInterceptor({
      request(request) {
        if (!request.headers.has('Accept')) {
          request.headers.set('Accept', 'application/json');
        }
        return request;
      }
    })
    .withInterceptor({
      request(request) {
        console.log('Accept:', request.headers.get('Accept'));
        return request;
      }
    })
  );
}
```

### Conditional Interceptor Application

Here the app's sign-in endpoints don't redirect. Check the origin as well as the path: another site can use the same path. The hook sees the initial URL, not the destination of a redirect. For sensitive headers, see [Conditional Headers](./advanced.md#conditional-headers).

To change the response for just one endpoint, see [Response Transformation with Interceptors](./response-types.md#response-transformation-with-interceptors).

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function configureSignIn(http: IHttpClient) {
  http.configure(config => config.withInterceptor({
    request(request) {
      const url = new URL(request.url);
      if (url.origin === location.origin && url.pathname.startsWith('/api/auth/')) {
        request.headers.set('X-Auth-Client', 'web-app');
      }
      return request;
    }
  }));
}
```

### Interceptor Disposal and Cleanup

Use `dispose` for resources the interceptor owns. Here it stops a timer that reports the number of responses seen in each interval.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function countResponses(http: IHttpClient) {
  let count = 0;
  const timer = setInterval(() => {
    console.log('Responses:', count);
    count = 0;
  }, 60_000);

  http.configure(config => config.withInterceptor({
    response(response) {
      count++;
      return response;
    },
    dispose() {
      clearInterval(timer);
    }
  }));
}
```

The owner should call `http.dispose()` when finished with the client. It removes **all** the client's interceptors; don't do that just because a component using a shared client detached.

## Best Practices and Advanced Considerations

### Interceptor Ordering Strategy

On **RC.2**, omit `withRetry()`. The exponential default interval throws `AUR5007`. Raising it doesn't fix replay: a retry can target `[object Object]` instead of the original URL and lose the retry limit. See [Exponential Backoff](./setting-up.md#exponential-backoff).

This example targets the 2.0.0 client with the retry fix. Supply `http` and the interceptors from your application. Transform the request before the metrics interceptor sees it. Register `withRetry()` once, last.

```typescript
import { RetryStrategy } from '@aurelia/fetch-client';
import { security, auth, transform, metrics } from './interceptors';

http.configure(config => config
  .withInterceptor(security)
  .withInterceptor(auth)
  .withInterceptor(transform)
  .withInterceptor(metrics)
  .withRetry({ maxRetries: 3, strategy: RetryStrategy.exponential })
);
```

Without `doRetry`, the fixed client limits retries to GET, HEAD, OPTIONS, PUT and DELETE. Check whether replay is safe for your API. A 503 alone doesn't trigger a retry unless an interceptor rejects it. For a narrower policy see [Conditional Retries](./setting-up.md#conditional-retries).

### Performance Optimization

Keep request hooks short. If you only need a status or a header, read it directly. Don't read the body in a logging hook: the caller may still need it. Cloning and reading a large body just to log it can also increase memory use.

### Debugging and Testing Support

To test a response handler without a server, install a request hook on a test client. Returning a `Response` skips later request hooks and the network, but the response chain still runs.

```typescript
import type { IHttpClient } from '@aurelia/fetch-client';

export function simulateUnavailable(http: IHttpClient) {
  http.configure(config => config
    .withInterceptor({
      request() {
        return new Response('Try again later', { status: 503 });
      }
    })
    .rejectErrorResponses()
  );
}
```

With no other interceptors, `await http.get('/api/items')` rejects with that 503 response. Remove `.rejectErrorResponses()` and it resolves with the same status.

## Key Takeaways

- Choose where an HTTP error becomes a rejection, then put the handler after it.
- Return the request or response you want the next hook to see.
- Keep token providers and retries from re-entering the same chain without a limit.
- Test both the successful path and the error your caller should receive.
