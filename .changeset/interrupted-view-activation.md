---
"@aurelia/runtime-html": patch
---

An `if.bind` panel now closes correctly after you hide and reopen it while several child components are still loading.

If `stop(true)` interrupts a `<template pending>` view while it’s attaching, Aurelia now waits for the children’s asynchronous `detaching()` hooks to finish before disposing of the view.
