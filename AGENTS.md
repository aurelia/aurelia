# Working on Aurelia

While we prepare 2.0, the public API is frozen. [Before starting a code change](docs/CONTRIBUTING.md#before-you-start-a-code-change), check the issue and related pull requests. If someone has started the same change, ask your user how to help rather than starting a second implementation.

If a maintainer asked you or your user to make this change, or the issue is marked **PR welcome**, stick to the agreed scope. Otherwise, ask your user to confirm the scope and review availability with a maintainer on the issue first. Investigation, reproductions, test cases and typo fixes can go ahead.

Before you edit, read the instructions for the area you change and for the tests that observe it, even if your tool didn't load them.

| You change | Read |
| --- | --- |
| Framework or plugin in `packages/` | [Core tests](packages/__tests__/AGENTS.md). Its specs are in `packages/__tests__/src/`, not beside the implementation. |
| Build tooling in `packages-tooling/` | [Tooling](packages-tooling/AGENTS.md). Its specs are in `packages-tooling/__tests__/src/`. |
| Browser application fixture | [E2E](packages/__e2e__/AGENTS.md) and that app's scripts |
| Published guide | [User docs](docs/user-docs/AGENTS.md) and `docs/user-docs/TOC.md` |
| Benchmarks | [README](benchmarks/README.md), then [maintenance rules](benchmarks/AGENTS.md) |

## Documentation only

Skip repository builds, lint and test suites. Check changed links and anchors. Run each runnable example you add or change as printed, against the version it teaches, in a small separate project or a suitable playground. For fragments, use the stated context. For intentional errors, check the expected failure. Don't silently supply a missing prerequisite. Say what you couldn't verify. Don't restyle a page in the pull request that corrects it.

## Package code

- Use the Node.js and npm versions from the root `package.json`. On a clean checkout, run `npm ci`, then `npm run build` in the root. Build from the root again after you change dependencies or a public API.
- Reproduce a bug through the affected caller. Add a regression test that fails without the fix, and check a neighboring case that must still work.
- For a one-shot check, run `npx cross-env AURELIA_STRICT_BUILD=true npm run build` in the folder of each Rollup package you changed. This makes type errors fail the build, as in release CI. A plain package build can succeed despite them.
- Then, in the matching **test workspace** from the table, run `npm run build` and its focused checks. A cached root build can miss a changed spec. Confirm that your specs actually ran: Node skips browser-only cases and still passes. Root `npm test` runs the core Chrome tests, not tooling or E2E.
- For ongoing core work, run `npm run dev -- --test "router/**" --node-tests --dev router` in the root. The watcher clears the compiled specs on startup. Don't run other builds or tests in `packages/__tests__` at the same time.
- A package type error can leave the watcher running and the tests passing. A type error in a selected spec blocks the next test run until the specs compile again. Stop the watcher and do the one-shot check before reporting results.
- Run `npm run lint:ci` in each changed library, tooling package and test workspace, and `npm run lint:other:ci` in the root if you changed `scripts/`. Neither the hooks nor the checks on a pull request do this for you.

## Code and pull requests

- Match the file you edit. Reuse existing facilities. Keep helpers local unless extracting them makes the behavior clearer or avoids duplication. Avoid new allocations on hot paths without evidence.
- Mark new underscore-prefixed internals `/** @internal */`. Production builds can rename them. Follow the package's error conventions. Document new public error codes, and update the guide where your change makes it wrong or incomplete.
- For changes to published packages, run `npx changeset` or [write a changeset by hand](.changeset/README.md). Name the packages you changed directly. Use `patch` for fixes and `minor` for features. For a breaking change, agree on the bump with a maintainer in the issue or PR before adding the changeset. Explain the break in the changeset and PR. Stage the new file. Skip this for docs-only, test-only or unpublished changes.
- Write for someone upgrading: name the trigger, what changes and any action they need to take. Compare the last published versions of the affected packages with the build you want to ship, not just the preceding commit. Try any migration steps you recommend.
- Use Conventional Commits, such as `fix(router): preserve the previous page after cancellation`. Type and scope are lower case, and there's no final period. Keep the title within 100 characters, and leave room for the pull request number that GitHub adds.
- Review the staged diff. Use the applicable PR template from `.github/` for the PR body, omitting YAML front matter. Report the commands you ran, their results, and what you didn't run. Verify the combined work if you delegate.

*Codex only:* Prefer native subagents for delegation. Don't start headless `codex exec` processes unless the user requests that fallback or native subagents aren't available.
