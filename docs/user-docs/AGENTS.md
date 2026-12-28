# The guide

These pages are published at https://docs.aurelia.io. The root `AGENTS.md` applies as well.

## Examples

- Run every example that you add or change, as it's printed, against the version it teaches. If it needs something that the page doesn't show, fix the page, not your test. A fragment has to work in the context that the page gives. An example that shows an error has to give that error.
- If a page and the code disagree, find out why before you change the page: a missing step, a change that isn't on npm yet, a mistake in the guide, or a bug in the framework. For a change that isn't on npm yet, install all the Aurelia packages the example uses from a commit that contains it: `npm i https://pkg.pr.new/aurelia/aurelia/<package>@<commit>`. A commit that gives a 404 has no preview, so take the next one on `master`. Don't describe a bug as intended. Say in the pull request what you found.
- Check that each imported name is exported by the package it comes from, and that the example's application has that package. Import `resolve` from a package that it already uses, usually `aurelia`. Leave an import alone if it works.
- Don't use members whose name starts with `_`. Production builds can rename them.
- Inject with `resolve()` in a field or in the constructor, not with decorators on constructor parameters. Standard decorators don't support those.
- Don't wrap the HTML of a component in a `<template>` without attributes.

## Pages

- `TOC.md` is the menu. When you add, move, or rename a page, update the menu in the same change. Most pages that aren't in it can't be opened on the site, so open the address before you link to one.
- Link to other pages with relative links, and check the anchors.
- Keep GitBook's blocks, such as `{% hint %}`, `{% tabs %}`, and `{% content-ref %}`. Don't replace them with raw HTML. Use `style="danger"` only for data loss and security.

## Writing

- Start with what the reader can do, then say why it works. Name the limits and the usual mistakes.
- Promise only what the code does in every case. Check each "always" and "every".
- Use American spelling. No sales words, no introduction about the page itself, and no summary at the end.
