---
"@aurelia/validation-html": patch
"@aurelia/validation-i18n": patch
---

Clear `ValidationConnector` mediator observers in `stop()` so unbound `& validate` behaviors cannot re-register on later `rules`/`controller`/`trigger` changes, and add `dispose()` to `LocalizedValidationController` to unsubscribe from locale changes (#2506).
