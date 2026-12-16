---
"@aurelia/route-recognizer": patch
---

Fix `RouteRecognizer.recognize(path, relativeTo)` returning the parent route itself when no route below it matches the path. It now returns `null`.

pr: #2593
