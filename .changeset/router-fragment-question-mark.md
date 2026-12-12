---
"@aurelia/router": patch
---

Fix URLs such as `/items/#notes?expanded`, where a fragment that contains `?` follows a `/`, failing in history mode with AUR3500 (a parse error). The route now opens, with the fragment `notes?expanded`.

pr: #2590
