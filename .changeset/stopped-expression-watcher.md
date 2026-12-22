---
"@aurelia/runtime": patch
---

An expression watcher that is stopped while another subscriber of the same property is being notified no longer evaluates its expression again and subscribes itself back to its dependencies.
