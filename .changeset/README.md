# Writing a changeset

A changeset tells the release tools which packages changed. Its text goes into the changelog for people deciding whether they need to change their application.

## Name the packages you changed

Run `npx changeset` from the repository root or write the file yourself. Select the published packages you changed directly. The packages are versioned together, but the release summary uses your list to identify the affected packages. Select `aurelia` only if you changed that package itself.

For example, here is a changeset for a keyboard fix in `.changeset/runtime-html-space.md`:

```markdown
---
"@aurelia/runtime-html": patch
---

`keydown.trigger:space` now fires when you press Space.

If a button calls `save()` on both `click.trigger` and `keydown.trigger:space`, pressing Space can save twice. Keep just the click handler on the button.
```

Start each package line in the first column and use double quotes around the name. The release scripts look for that format. Choose `patch` for a fix or `minor` for a feature. For a breaking change, agree on the bump with a maintainer first and explain the break in both the changeset and the PR.

Stage the new file with your changes. For the example above, run `git add .changeset/runtime-html-space.md`. A PR that only changes docs, tests or unpublished code needs no changeset.

## Write for someone upgrading

Compare the last published versions of the affected packages with the build you want to ship, not just the preceding commit. Record the versions you tried in the PR.

- Start with what the user sees. Name the option, attribute or error they would search for.
- Try the old workaround on the new build. If the reader needs to change something, try the steps you recommend.

If a bug appeared and was fixed between releases, don't tell users they have to migrate. A change to a published package can still need release metadata. Ask a maintainer if you're unsure what to include.
