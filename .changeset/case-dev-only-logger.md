---
"@aurelia/runtime-html": patch
---

Only create the scoped logger in Case when __DEV__ is enabled, avoiding unbounded _scopedLoggers retention on the root logger in production builds (#2514).
