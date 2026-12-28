---
"@aurelia/fetch-client": patch
---

`RetryStrategy.exponential` no longer throws AUR5007 when `interval` is omitted or set to `1000`. Delays start at the configured interval and double each time (1 s, 2 s, 4 s by default). With `interval: 2000`, the third delay is now 8,000 ms instead of 8,000,000 ms.
