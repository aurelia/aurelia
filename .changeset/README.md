# Writing a changeset

A changeset tells the release tools which packages changed. Its text goes into the changelog for people deciding whether they need to change their application.

## Name the packages you changed

Run `npx changeset` from the repository root or write the file yourself. Select the published packages you changed directly. The packages are versioned together, but the release summary uses your list to identify the affected packages. Select `aurelia` only if you changed that package itself.

One changeset can cover a single fix across several packages. Give each package its own line. For a handwritten file, use a unique name that identifies the area and change, like `.changeset/runtime-html-space.md`. The name the CLI generates works too.

```markdown
---
"@aurelia/runtime-html": patch
---

`keydown.trigger:space` now fires when you press Space.

If a button has both `click.trigger="save()"` and `keydown.trigger:space="save()"`, pressing Space can save twice because the browser also sends a click. Keep just the click handler on the button.
```

Start each package line in the first column and use double quotes around the name. The release scripts look for that format. Choose `patch` for a fix or `minor` for a feature.

If a change could break existing code, raise it in the issue or PR. Agree on the bump with a maintainer before adding the changeset. Explain the break in both the changeset and the PR.

Stage the new file with your changes. For the example above, run `git add .changeset/runtime-html-space.md`. A PR that only changes docs, tests or unpublished code needs no changeset.

## Write for someone upgrading

Run the same example with the last published versions of the affected packages and with the build you want to ship. A comparison with the preceding commit can miss what changed for users. Record the versions and commit you tried in the PR.

- Start with a sentence naming the option, attribute or error people will search for. Say when the change affects them and what they need to do, if anything.
- Check the test expectations you changed for other effects a user might notice. Raise unexpected behavior in the PR before recommending a workaround.
- Try the old workaround on the new build. If the reader needs to change something, try the steps you recommend.

If a bug appeared and was fixed between releases, don't tell users they have to migrate. A change to a published package can still need release metadata. Ask a maintainer if you're unsure what to include.
