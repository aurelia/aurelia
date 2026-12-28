# The guide

These pages are published at https://docs.aurelia.io. The root `AGENTS.md` applies as well.

## Examples

- Run each example you add or change as printed, against the version it teaches. Check the effect it promises: for a binding, change the source value and check what the view displays. If a prerequisite is missing, fix the page, not just your test. Use the stated context for fragments and check the expected failure for intentional errors.
- If a page and the code disagree, look for a missing step, an unreleased change, a mistake in the guide or a framework bug. Don't describe a bug as intended. Say in the pull request what you found.
- For an unreleased change, use matching Aurelia packages built from the same commit. Use the preview's install links if available. If you use another build, verify it contains the change and report the revision you tested.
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
- Use American spelling. Skip sales pitches, generic introductions and recaps. Keep an overview or summary when it helps readers choose a path or check their understanding.
