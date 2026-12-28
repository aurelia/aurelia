# Applications for browser tests

The root `AGENTS.md` applies as well.

- The applications use the built packages, so first build what you changed. The first time, run `npx playwright install chromium` for most applications. For `7-select-safari16`, run `npx playwright install webkit` instead.
- Work in the folder of one application, and use its own scripts, usually `npm run test`. In `6-router`, CI also runs `test:e2e:webpack`, `test:e2e:prod:webpack`, and `test:e2e:prod:vite`.
- By default, the checks on a pull request only run `1-gh-issues`. For a PR from a branch in this repository targeting `master`, a maintainer can comment `/ci full` to run additional applications. `master` runs nearly all of them. Say in the pull request what you ran.
- A new application needs its folder in `workspaces` in the root `package.json` and a free port: the same number in `port` and in every `APP_PORT`. To run in CI, it also needs a job in `.circleci/config.yml`. Ask the maintainers whether it belongs in every pull request, in the full run, or only on `master`.
- The applications use different bundlers and commands on purpose. Don't unify them.
- If a failure depends on the browser, report the application, the command, and what failed.
