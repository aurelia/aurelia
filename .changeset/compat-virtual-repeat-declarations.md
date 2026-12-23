---
"@aurelia/compat-v1": patch
"@aurelia/ui-virtualization": patch
---

Fix TypeScript errors when checking the declarations for `ListenerBindingRenderer` and `VirtualRepeat`. The compat renderer exposes its target and render method, and the virtual repeat binding callback stays internal.
