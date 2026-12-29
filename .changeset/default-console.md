---
"@aurelia/kernel": patch
"@aurelia/runtime-html": patch
"@aurelia/router": patch
"@aurelia/state": patch
---

In development builds, `StandardConfiguration` now logs to the console when no sink is registered. The default level is `warn`. The first time it logs a message, the fallback also explains how to enable console output in production.

Production builds and bare DI containers still need an explicit sink; setting a level alone does not enable output.

For console output in both builds, register `LoggerConfiguration.create({ sinks: [ConsoleSink] })` before `ILogger` is first resolved. Your own sinks replace the fallback; include `ConsoleSink` if you want both. Use `LogLevel.none` to silence logging.

In development, `promise.bind` no longer warns for `undefined` or `null`, and `.state` and `.dispatch` no longer warn about duplicate or missing subscriptions when you select a named store. The router now warns about an empty path (AUR3176) only with `useEagerLoading` enabled.
