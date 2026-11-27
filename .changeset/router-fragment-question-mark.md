---
"@aurelia/router": patch
---

Fix addresses whose fragment contains `?`, such as `/items/#notes?expanded`, failing with AUR3500 in history mode.
