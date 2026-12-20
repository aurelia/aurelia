---
"@aurelia/runtime-html": patch
---

During asynchronous startup, calling `stop(true)` from an `au-started` listener could leave the app mounted with the stop promise still pending. The app now stops and disposes its root.
