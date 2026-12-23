---
"@aurelia/validation": patch
---

In production builds, subclasses of `RuleWithDynamicMessage` can now update the fallback `_messageKey` just as in development. An explicit key set with `withMessageKey` still takes precedence.
