# Writing a changeset

Somebody reads your text before they upgrade an application that works. They scan the release for something they know from their own code: an attribute, an option, an error code, a message.

## The file

Add one file for each change that people will notice, even if it touches several packages. For example, `.changeset/key-modifiers.md`:

```markdown
---
"@aurelia/runtime-html": patch
---

`keydown.trigger:space` and `keydown.trigger:tab` now run their handler. In the release candidates, they never did.

If a button has `click.trigger="save()"` and `keydown.trigger:space="save()"`, pressing Space now saves twice, because the browser also sends a click. Remove the `keydown` one.
```

- Name every package that you changed. Write each line like the one above, from the first column: the name in double quotes, then `patch` for a fix or `minor` for a feature. The release scripts silently skip any other form.
- A side effect of a fix, like the one above, is still a `patch`. If your change breaks code that worked as documented, agree on the bump with a maintainer first, and say in the text what breaks.
- The changelog lists features first, then fixes, and sorts each group by file name. Start the name with the area, as in `router-unknown-route.md`, so that related entries stay together. `npx changeset` gives the file a random name, so rename it.
- Start the text with a sentence, not with a heading or a list.
- Changes to documentation, tests, and unpublished code need no changeset.

## Before you write it

1. **Run your example on the last release,** not only on the commit before yours. `npm view aurelia dist-tags` shows its version under `latest`. In an empty project, install that version of each package that the example uses, as in `npm i aurelia@<version> @aurelia/router@<version>`. `git show v<version>:<file>` shows the source. If the example failed differently there, that's the failure your reader knows.

   If the release already behaves like your version, there's nothing for this reader to do. That happens when you repair something that was never released. Ask in the pull request whether the change still needs a changeset.
2. **Work out what people's code does about it today, and run that, too.** A handler that never ran now runs. A workaround now does its work a second time.
3. **Look at the tests that you had to change.** A changed expectation often points to a second effect.
4. **Try what you advise,** word for word, on a build of your branch. Once the pull request is open, you can install the example's Aurelia packages from its latest commit: `npm i https://pkg.pr.new/aurelia/aurelia/<package>@<commit>`.

## What to say

- First, what somebody sees, with the word that they'd search for. Then what's different now. Then what they have to do, if anything.
- Each effect that people will run into, even if it isn't what you set out to change.
- Only as much as that takes. For most changes, it's one to three sentences. Rare cases and how it works inside belong in the pull request.
- If you'd have to warn about something that nobody wants, such as names that now show up as `O&#39;Brien`, raise it in the pull request first. It may be fixed before the release, and then the warning would be wrong. The same goes for what's still broken.
- Don't write that nobody has to do anything. You can't know.

Then read it as somebody who has never seen your change. Does my application have this? What will be different? And if somebody has code that only looks similar, can they tell that it isn't affected?
