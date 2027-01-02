---
"@aurelia/router": patch
---

An unknown URL under a layout, such as `/shop/unknown`, could fail to open instead of showing the inherited not-found page. Layouts with a start page now honor inherited fallbacks by route ID or path. This also works for layouts listed directly as `routes: [Shop]`.

If `fallback: 'reports'` matches one route’s explicit ID and another’s path in the same route table, the ID wins regardless of declaration order. To select the other route, give it a distinct ID and use that for `fallback`.
