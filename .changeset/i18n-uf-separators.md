---
"@aurelia/i18n": patch
---

`uf()` now reads numbers back correctly for locales that don't group four-digit numbers (such as `es`, `pl` and `pt-PT`), for locales with their own digits (such as `ar-EG`) and for locales that use `−` as the minus sign (such as `sv`). It used to return `NaN`, `0` or a positive number for these.
