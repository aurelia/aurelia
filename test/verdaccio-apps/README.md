# Verdaccio test apps

Each folder is a small app that CI installs the way a user would. The `e2e_verdaccio` job in `.circleci/config.yml` publishes this commit's packages (the published build) to a local Verdaccio registry, installs the app from it, and runs the app's test. The job runs for each app on master, and on a pull request when a maintainer comments `/ci full`.

## Lock files

Each app has a `package-lock.json` for its third-party packages, so that a new release of one of them isn't pulled into the job automatically. The exception is a package that the published build needs and the lock file doesn't have, or has only at a version that the build doesn't accept: npm resolves that one at install time.

The Aurelia packages aren't in the lock file. Before the install, the job sets them in `package.json` to the version it just published (`scripts/verdaccio-app.cjs pin`). After the install, it checks that every Aurelia package in the app's `node_modules` has that version (`scripts/verdaccio-app.cjs verify`).

With a lock file, the job no longer notices when a fresh install of an app's toolchain breaks for users.

## Updating a lock file

From the repository root:

```shell
node scripts/verdaccio-app.cjs lock test/verdaccio-apps/parcel-conventions
```

The command resolves the lock file in a temporary folder and leaves the Aurelia packages out. Don't commit a lock file that `npm install` wrote in the app's folder: it has the Aurelia packages in it, and the job refuses it. With them in the lock file, npm replaces them during the job's install and can then resolve the third-party dependencies below a replaced package again.

In the repository, each app's `package.json` lists the Aurelia packages at `latest`. That decides which release a new lock file is resolved from, so update the lock files after a release that changes a third-party dependency of an Aurelia package that these apps use.

To test a new lock file on Linux, comment `/ci full` on the pull request.

## Adding an app

Write its lock file with the command above. `.gitignore` ignores `package-lock.json`, so add the file with `git add -f`. Give the app an `e2e_verdaccio` entry in both the `build_test` and `pr_full` workflows in `.circleci/config.yml`.

## The `@lezer/lr` override

The Parcel app (`parcel-conventions`) pins `@lezer/lr` to 1.4.13 with an `overrides` entry. Parcel reads `package.json` with `@mischnic/json-sourcemap` 0.1.1, which passes a dialect name that `@lezer/lr` 1.4.14 rejects, so with a fresh install, a Parcel 2 build fails until the bug is fixed upstream. To see whether the override can go, remove it, write the lock file again, and comment `/ci full` on the pull request. Removing the override alone changes nothing, because the lock file keeps 1.4.13.
