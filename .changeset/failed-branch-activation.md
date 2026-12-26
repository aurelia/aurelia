---
"@aurelia/runtime-html": patch
---

If a value change opens an `if`/`else` or `switch`/`case` branch and an async activation hook fails, Aurelia reports the original error once. Your app or test runner may now see it as an unhandled promise rejection.

After cleanup succeeds, you can reopen and close the branch again. Startup and navigation still report their own failures to the caller.
