---
"@aurelia/router": patch
"@aurelia/state": patch
---

If a page fails to load after a link click, the console now shows the error and its stack by default. The router and store pass the original `Error` as a separate log argument in development and production. If your sink reads only `event.toString()`, use `event.getFormattedLogInfo(true)` to get the message and arguments.

Catching a failed `router.load()` or store action does not suppress the log. The router also logs a page load failure if the user has since clicked another link. If a sink throws while reporting a failed navigation, the router can now navigate again.
