# Contributing to Aurelia

We'd love for you to contribute to our source code and to make our projects even better than they are today! Here are the guidelines we'd like you to follow.

## Got a Question or Problem?

If you have questions about how to use Aurelia, please direct these to Gitter, Discourse, or StackOverflow.

## Found an Issue?

You can report a bug or documentation error, share a reproduction or test case, join the discussion, or send a typo fix without waiting. To report a problem, [search the issues](https://github.com/aurelia/aurelia/issues) and open one if it's new.

## Before you start a code change

While we prepare Aurelia 2.0, the public API is frozen and review time is limited. Check the latest comments and related pull requests. If someone has started the same change, ask how you can help instead of duplicating their work.

For work that hasn't started, a **PR welcome** label or a direct invitation from a maintainer means you can go ahead with the agreed change. Otherwise, describe what you'd change on the issue and wait for a maintainer to confirm the scope and that they can review it. A **Bug** label or a suggested fix alone isn't an invitation.

* [**PR welcome**](https://github.com/aurelia/aurelia/labels/PR%20welcome): We've agreed on the scope and can review a pull request. This doesn't guarantee a merge or inclusion in 2.0.
* **In discussion**: We're still deciding what should happen or how much to change.
* **In progress**: Work has started or a pull request is awaiting review.
* **Post-GA**: Outside the 2.0 release, with no commitment to ship it later.

## Want a Feature?

You can request a new feature by submitting an issue. If you would like to implement a new feature then consider what kind of change it is.

* **Major Changes** that you wish to contribute to the project should be discussed first via an RFC so that we can better coordinate our efforts, prevent duplication of work, and help you to craft the change so that it is successfully accepted into the project.
* **Small Changes**: While we prepare 2.0, [check the scope with us first](#before-you-start-a-code-change).

## Developing

Check out [building and testing Aurelia](user-docs/community-contribution/building-and-testing-aurelia.md) to get started with setting up the repo, building, testing and debugging.

## Submission Guidelines

### Submitting an Issue

Before you submit your issue, search the archive. It may be that it was already addressed. If your issue appears to be a bug, and hasn't been reported, open a new issue. Help us to maximize the effort we can spend fixing issues and adding new features by not reporting duplicate issues. Please provide all the information requested in the issue template. This will increase the chances of your issue being dealt with quickly.

### Submitting a Pull Request

For focused checks, build tooling or end-to-end fixtures, follow the [instructions for the area you changed](../AGENTS.md). For documentation only, check links and try examples instead of running the repository suites. The test steps below are for the full **core suite in Chrome** on a fresh checkout after `npm ci`, which doesn't install Git hooks here.

* Search the appropriate GitHub Repository for an open or closed Pull Request that relates to your submission. You don't want to duplicate effort.
* Make your changes in a new git branch:

  ```shell
  git checkout -b my-fix-branch master
  ```

* Create your patch, **including appropriate test cases**.
* Follow our code rules (see below).
* If you changed code, run the tests for it and ensure that they pass. The command for all of them is below.
* Commit your changes using a descriptive commit message that follows our
  commit message conventions (see below). Adherence to the commit message conventions is required. The release notes are generated from the changesets.

  **Changes to published packages** need a changeset. Run `npx changeset` in the repository root or [write the file by hand](../.changeset/README.md).

  1. Name the published packages you changed directly. They release together, but the changelog uses this list to show where the change was made.
  2. Use `patch` for a fix or `minor` for a feature. For a breaking change, agree on the bump with a maintainer in the issue or PR, then add the changeset. Explain the break in both the changeset and the PR.
  3. Describe what changes for someone upgrading. You can edit the generated text before committing. Stage the new `.changeset/<name>.md` file explicitly. `git commit -a` skips new files.

  > **When to skip:** Documentation-only changes, test-only changes, and changes to non-published code (examples, e2e tests, benchmarks) don't need changesets.

* If you changed code, build your changes and the tests, and ensure that all the tests in `__tests__` pass:

  ```shell
  npm run build
  cd packages/__tests__
  npm run build
  npm run test-chrome
  ```

* Push your branch to GitHub:

  ```shell
  git push origin my-fix-branch
  ```

* In GitHub, send a Pull Request to the master branch.
* If we suggest changes then:
  * Make the required updates.
  * Re-run the checks affected by the review changes.
  * Rebase your branch and force push to your GitHub Repository (this will update your Pull Request):

    ```shell
    git rebase master -i
    git push -f
    ```

> Note: The first time you submit a PR to a project under the Aurelia organization on GitHub, you will be prompted to sign the Contributor License Agreement (CLA). We cannot accept the PR without this (see below for details).

### After Your Pull Request is Merged

After your pull request is merged, you can safely delete your branch and pull the changes from the main (upstream) repository:

* Delete the remote branch on GitHub either through the GitHub web UI or your local shell as follows:

  ```shell
  git push origin --delete my-fix-branch
  ```

* Check out the master branch:

  ```shell
  git checkout master -f
  ```

* Delete the local branch:

  ```shell
  git branch -D my-fix-branch
  ```

* Update your master with the latest upstream version:

  ```shell
  git pull --ff upstream master
  ```

## Coding Rules

To ensure consistency throughout the source code, keep these rules in mind as you are working:

* All features or bug fixes **must be tested** by one or more specs.
* All public API methods **must be documented**. To see how we document our APIs, please check out the existing docs.
* Instead of complex inheritance hierarchies, we **prefer simple objects**.
* Ensure that your code passes the lint check.

## Git Commit Guidelines

We have very precise rules over how our git commit messages can be formatted. This leads to **more readable messages** that are easy to follow when looking through the **project history**. The **changelog** is generated from the changesets.

### Commit Message Format

Each commit message consists of a **type** (mandatory), a **scope** (optional) and a **description** (mandatory).

```
<type>(<scope>): <description>
```

or

```
<type>: <description>
```

Examples:
```
feat(custom-element): add the strict option to the @customElement decorator
fix(metadata): do not throw when a function is passed into decorate
chore(all): fix no-unused-vars violations
ci: fix an issue with the e2e test job
docs: make some adjustments to git commit guidelines
```


Keep the first line, including type and scope, within 100 characters.

#### Type

Please use one of the following:

The version and the changelog come from the changesets. The table shows which bump usually fits.

> Note: the semver bump is always at minimum "patch", so in practice, everything that is not "feat" will behave like "fix".
We make the distinction, however, for the purpose of this document because it adds a clearer meaning to the idea of "affects the semver bump".

This shorthand applies to routine, non-breaking changes to published packages. The commit type alone doesn't decide whether a change needs a changeset.

|            | Usual bump  | Kind of change           | Applicable to | Clarification |
| -----------|-------------|--------------------------|---------------|---------------|
| "feat"     | minor       | Features                 | Code that is published to npm | New capabilities / additions to public api |
| "fix"      | patch       | Bugfixes                 | Code that is published to npm | Bugfixes, directly or indirectly related to public api |
| "perf"     | -           | Performance improvements | Code that is published to npm | Performance improvements, directly or indirectly related to public api |
| "refactor" | -           | Refactorings             | Code that is published to npm | Improvements, directly or indirectly related to public api, that don't fit the description of any other type |
| "docs"     | -           | -                        | Code/content that may or may not be published to npm | Markdown documents, jsdoc comments |
| "style"    | -           | -                        | Code that may or may not be published to npm | Linting fixes in code |
| "test"     | -           | -                        | Code that is NOT published to npm | Code that tests code that is published to npm: additions/changes to unit, integration, e2e tests |
| "build"    | -           | -                        | Code/config that is NOT published to npm | Code or config that produces the artifacts that are published to npm |
| "ci"       | -           | -                        | Code/config that is NOT published to npm | Code or config that affects the CI/CD pipeline |
| "chore"    | -           | -                        | Anything that may or may not be published to npm | Any kind of house-keeping that does not clearly belong to any other type |
| "revert"   | -           | -                        | A previous commit | Check whether its changeset still describes what will ship. |

For practical reasons, different degrees of strictness apply depending on the type of commit.

- The types "feat", "fix", "perf" and "refactor" MUST be used when they are applicable as per the description above, and not in any other case.
- The types "perf" and "refactor" MAY be used interchangeably if the changes in code have aspects of both these types (pick the intended or dominant type).
- Type types "feat" and "fix" MUST be used exclusively in isolation. If necessary, split up the changes into multiple commits to ensure that a single commit does not contain fixes as well as features, or multiple fixes / multiple features.
- In all other cases, when in doubt, "chore" MAY be used as a 'catch-all' type. For clarity of the commit history, prefer a more specific type when one fits.

#### Scope

The scope could be anything specifying the package, file, or theme of the commit change. For example `kernel`, `di` or `examples`.

## Signing the CLA

Please sign our Contributor License Agreement (CLA) as part of the pull request process. You will see GitHub prompt you in the "checks" section of the PR after you have made your submission. For any code changes to be accepted, the CLA must be signed. It's a quick process, we promise! You can view the CLA in advance [here](https://gist.github.com/EisenbergEffect/fda70f8bf335118dd4fb84ee6d49e64a).

## Joining the Core Team

[The Aurelia Core Team](https://github.com/orgs/aurelia/people) is made up of select community members who are committed to maintaining and evolving Aurelia over the long-term. The team may grow or shrink depending on project needs, member availability, and other factors. Core team members are typically long-time Aurelia community members who have shown enthusiasm while taking initiative to improve Aurelia in various ways, including fixing bugs, implementing features, writing documentation/books/blogs, triaging issues, and more. Each member has shown a consistency of quality and cadence in their contributions. If you are interested in joining the core team, please reach out to aurelia-team@bluespire.com. We'd be happy to discuss opportunities with you.
