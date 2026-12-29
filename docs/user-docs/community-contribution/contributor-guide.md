---
description: Learn about our coding rules and contributing process.
---

# Contributor guide

We'd love for you to contribute to Aurelia's source code and help make our projects even better than they are today! :heart: To help you out, we've put together some guidelines we all like to follow.

{% hint style="success" %}
**Here's what you'll learn...**

* How to handle bugs, small changes, and major feature work.
* Guidelines for submitting issues and pull requests.
* Git/GitHub practices for contributing to our project.
* Coding rules.
* Legal
{% endhint %}

## Got a Question or Problem?

If you have questions about how to use Aurelia, please direct these to [Discord](https://discordapp.com/channels/448698263508615178/448698263508615180), [Discourse](https://discourse.aurelia.io/), or [StackOverflow](https://stackoverflow.com/questions/tagged/aurelia).

## Found an Issue?

You can report a bug or documentation error, share a reproduction or test case, join the discussion, or send a typo fix without waiting. To report a problem, [search the issues](https://github.com/aurelia/aurelia/issues) and open one if it's new.

## Before you start a code change

While we prepare Aurelia 2.0, the public API is frozen and review time is limited. Check the [issue labels](https://github.com/aurelia/aurelia/labels), latest comments and related pull requests.

* If someone has started the same change, ask how you can help.
* If not, go ahead with the agreed change when a maintainer has invited you or the issue is marked [**PR welcome**](https://github.com/aurelia/aurelia/labels/PR%20welcome).
* Otherwise, propose the change on the issue and wait for a maintainer to confirm the scope and that they can review it. A suggested fix alone isn't an invitation.

## Want a Feature?

You can request a new feature by submitting an issue. If you would like to implement a new feature then consider what kind of change it is.

* **Major Changes** that you wish to contribute to the project should be discussed first via an RFC so that we can better coordinate our efforts, prevent duplication of work, and help you to craft the change so that it is successfully accepted into the project.
* **Small Changes**: While we prepare 2.0, [check the scope with us first](#before-you-start-a-code-change).

## Developing

Check out [building and testing Aurelia](building-and-testing-aurelia.md) to get started with setting up the repo, building, testing, and debugging.

## Submission Guidelines

### Submitting an Issue

Before you submit your issue, search the archive. It may be that it was already addressed. If your issue appears to be a bug and hasn't been reported, open a new issue. Help us to maximize the effort we can spend fixing issues and adding new features by not reporting duplicate issues. Please provide all the information requested in the issue template. This will increase the chances of your issue being dealt with quickly.

### Submitting a Pull Request

For focused checks, build tooling or end-to-end fixtures, follow the [instructions for the area you changed](https://github.com/aurelia/aurelia/blob/master/AGENTS.md). For documentation only, check links and try examples instead of running the repository suites. The test steps below are for the full **core suite in Chrome** on a fresh checkout after `npm ci`, which doesn't install Git hooks here.

* Search the appropriate GitHub Repository for an open or closed Pull Request that relates to your submission. You don't want to duplicate effort.
*   Make your changes in a new git branch:

    ```bash
    git checkout -b my-fix-branch master
    ```
* Create your patch, **including appropriate test cases**.
* Follow our code rules (see below).
* If you changed code, run the tests for it and ensure that they pass. The command for all of them is below.
*   Commit your changes using a descriptive commit message that follows our commit message conventions (see below). Adherence to the commit message conventions is required. No hook or check enforces them, so look at the message yourself.

    **Changes to published packages** need a changeset. Run `npx changeset` in the repository root or [write the file by hand](https://github.com/aurelia/aurelia/blob/master/.changeset/README.md).

    1. Name the published packages you changed directly. They release together, but the changelog uses this list to show where the change was made.
    2. Use `patch` for a fix or `minor` for a feature. For a breaking change, agree on the bump with a maintainer in the issue or PR, then add the changeset. Explain the break in both the changeset and the PR.
    3. Describe what changes for someone upgrading. You can edit the generated text before committing. Stage the new `.changeset/<name>.md` file explicitly. `git commit -a` skips new files.

    > **When to skip:** Documentation-only changes, test-only changes, and changes to non-published code (examples, e2e tests, benchmarks) don't need changesets.

*   If you changed code, build your changes and the tests, and ensure that all the tests in `__tests__` pass:

    ```bash
    npm run build
    cd packages/__tests__
    npm run build
    npm run test-chrome
    ```

*   Push your branch to GitHub:

    ```bash
    git push origin my-fix-branch
    ```
* In GitHub, send a Pull Request to the master branch.
* If we suggest changes then:
  * Make the required updates.
  * Re-run the checks affected by the review changes.
  *   Rebase your branch and force push to your GitHub Repository (this will update your Pull Request):

      ```bash
      git rebase master -i
      git push -f
      ```

{% hint style="warning" %}
**Important**

The first time you submit a PR to a project under the Aurelia organization on GitHub, you will be prompted to sign the Contributor License Agreement (CLA). We cannot accept the PR without this (see below for details).
{% endhint %}

### After Your Pull Request is Merged

After your pull request is merged, you can safely delete your branch and pull the changes from the main (upstream) repository:

*   Delete the remote branch on GitHub either through the GitHub web UI or your local shell as follows:

    ```bash
    git push origin --delete my-fix-branch
    ```
*   Check out the master branch:

    ```bash
    git checkout master -f
    ```
*   Delete the local branch:

    ```bash
    git branch -D my-fix-branch
    ```
*   Update your master with the latest upstream version:

    ```bash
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

Each commit message consists of a **header**, a **body** and a **footer**. The header has a special format that includes a **type**, a **scope**, and a **subject**:

```
<type>(<scope>): <subject>
<BLANK LINE>
<body>
<BLANK LINE>
<footer>
```

The subject line of the commit message cannot be longer than 100 characters. This allows the message to be easier to read on GitHub as well as in various git tools.

#### Type

Please use one of the following:

* **feat**: A new feature
* **fix**: A bug fix
* **docs**: Documentation only changes
* **style**: Changes that do not affect the meaning of the code (white-space, formatting, missing semi-colons, etc.)
* **refactor**: A code change that neither fixes a bug or adds a feature
* **perf**: A code change that improves performance
* **test**: Adding missing tests
* **chore**: Changes to the build process or auxiliary tools and libraries such as documentation generation

#### Scope

The scope could be anything specifying the location of the commit change. For example `template-compiler` or `reporter`.

#### Subject

The subject contains a succinct description of the change:

* Use the imperative, present tense: "change" not "changed" nor "changes".
* Don't capitalize the first letter.
* Do not add a dot (.) at the end.

#### Body

The body should include the motivation for the change and contrast this with previous behavior.

#### Footer

The footer should contain any information about **Breaking Changes** and is also the place to reference GitHub issues that this commit **Closes**.

## Joining the Core Team

[The Aurelia Core Team](https://github.com/orgs/aurelia/people) is made up of select community members who are committed to maintaining and evolving Aurelia over the long-term. The team may grow or shrink depending on project needs, member availability, and other factors. Core team members are typically long-time Aurelia community members who have shown enthusiasm while taking the initiative to improve Aurelia in various ways, including fixing bugs, implementing features, writing documentation/books/blogs, triaging issues, and more. Each member has shown a consistency of quality and cadence in their contributions. If you are interested in joining the core team, please reach out to aurelia-team@bluespire.com. We'd be happy to discuss opportunities with you.
