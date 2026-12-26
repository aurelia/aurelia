---
"@aurelia/router": patch
"@aurelia/state": patch
---

The router and store now pass the original `Error` as a separate log argument so the console can show its stack. If your sink reads only `event.toString()`, use `event.getFormattedLogInfo(true)` to get the message and arguments.

A failed link click goes to the logger rather than raising an unhandled rejection. Register a sink to see these failures in production. Catching a failed `router.load()` or store action does not suppress logging.

If a sink throws while reporting a failed navigation, the router can now navigate again.
