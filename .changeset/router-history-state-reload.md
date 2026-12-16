---
"@aurelia/router": patch
---

Fix a page reload wiping the data in `history.state`. When the app starts on a history entry the router created, such as after a reload or after coming back from another site, the first navigation overwrote that entry's state with just the router's `au-nav-id`. The router now keeps the data stored there with the `state` option, or added alongside the router's `au-nav-id` with `history.replaceState`, and reports it in `NavigationStartEvent.managedState`.

pr: #2591
