---
"@aurelia/router": patch
---

Fix route parameters in `params` that contain `%`. `load({ component: 'detail', params: { id: '100%' } })` no longer throws `URIError`, and `'a%2Fb'` reaches the component as written instead of as `'a/b'`.

- If you encoded such values yourself as a workaround, remove that encoding: the component would now receive your encoded text

pr: #2592
