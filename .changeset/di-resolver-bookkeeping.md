---
"@aurelia/kernel": patch
---

A singleton whose construction throws can now be resolved again once the problem is fixed, instead of every later resolve reporting a cyclic dependency (AUR0003). Containers also dispose every disposable resolver registered under the same key, and `disposeResolvers()` removes disposed resource registrations, so `has()` no longer finds them and they can be registered again.
