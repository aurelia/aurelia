---
"@aurelia/kernel": patch
"@aurelia/runtime-html": patch
"@aurelia/router": patch
"@aurelia/state": patch
---

With no log sink registered, Aurelia now writes to the global console, **including in production**. The default level is `warn`. If you set a different level without a sink, that level now takes effect.

To silence logging in production or in tests, register `LoggerConfiguration.create({ level: LogLevel.none })` before `ILogger` is first resolved. An empty list (`sinks: []`) does not turn logging off. Your own sinks replace the default; include `ConsoleSink` if you also want console output.

In development, `promise.bind` no longer warns for `undefined` or `null`, and `.state` and `.dispatch` no longer warn about duplicate or missing subscriptions when you select a named store. The router now warns about an empty path (AUR3176) only with `useEagerLoading` enabled.
