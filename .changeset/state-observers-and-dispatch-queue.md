---
"@aurelia/state": patch
---

Version and clear `StateBinding` observer records on state changes and `unbind()`, return a promise from queued `Store.dispatch()` calls, and continue draining queued dispatches in order after an error (#2504).
