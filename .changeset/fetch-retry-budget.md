---
"@aurelia/fetch-client": patch
---

Returning `request.clone()` from an interceptor before `withRetry` no longer resets the retry count. With `maxRetries: 1`, a failed GET gets at most one retry, even if the interceptor returns the clone asynchronously.
