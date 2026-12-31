---
"@aurelia/runtime-html": patch
---

Fixed a memory leak in production builds where repeatedly creating and removing views with `switch` left a logger behind for each `case` and `default-case` (#2514).
