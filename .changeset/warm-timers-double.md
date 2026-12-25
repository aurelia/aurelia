---
"@aurelia/fetch-client": patch
---

Fix the exponential retry strategy and relax its minimum interval:

- `interval` is now accepted at exactly 1000ms; `AUR5007` is only thrown for intervals below one second (previously the check rejected 1000 itself and required 1001 or more).
- Each retry waits double the previous delay (`interval * 2 ** (retryCount - 1)`). The previous formula (`interval ** retryCount / 1000`) produced exploding delays from the third retry on — with `interval: 2000` the third retry waited 8,000,000ms instead of 8,000ms.
