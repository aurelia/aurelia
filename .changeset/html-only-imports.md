---
"@aurelia/vite-plugin": patch
---

Fix HTML-only components imported from JavaScript or TypeScript disappearing from Vite 7 and 8 production builds. Both `import * as Home from './home.html'` and `import('./home.html')` worked in development but could prevent the built app from starting.
