---
"@aurelia/router": patch
---

Fix the router restoring the wrong page after `canLoad` or `canUnload` had refused a navigation. When a later navigation named an unknown route, or failed (a hook threw) with `restorePreviousRouteTreeOnError` enabled, which is the default, the page of the refused navigation appeared or the viewport went empty. The router now restores the page that was on screen.

pr: #2605
