---
description: Get setup to build and test the Aurelia 2 source!
---

# Building and testing aurelia

If you're looking to contribute directly to Aurelia or its test suite, you've come to the right place!

{% hint style="success" %}
**Here's what you'll learn...**

* Setting up your machine and cloning the Aurelia repository.
* Building the entire Aurelia 2 monorepo.
* Running tests in the browser and Node.js.
{% endhint %}

## Setup

In order to build Aurelia, ensure that you have [Git](https://git-scm.com/downloads), [Node.js](https://nodejs.org/) `22.22.2`, and `npm@10.9.0` installed (these versions match the repository's Volta configuration).

Run the following commands to clone, install, and build:

```bash
git clone https://github.com/aurelia/aurelia.git && cd aurelia
npm ci
npm run build
```

### packages

For tests, run `npm run dev` with `--test` or `--e2e`. A bare test name matches a substring. Use `"router/**"` for just the router folder and `--dev router` to watch its source. For the Playwright example, first run `npx playwright install chromium`.

```bash
# watch the core suite in Chrome
npm run dev -- --test "*"

# focus on router specs only
npm run dev -- --test "router/**" --dev router

# watch router specs and a router e2e scenario together
npm run dev -- --test "router/**" --dev router --e2e 6-router
```

When the command succeeds it will:

* build & watch the `kernel`, `runtime`, `runtime-html`, and `template-compiler` packages
* with `--test`, build & watch `packages/__tests__` so that Karma/Mocha reruns the matching specs
* optionally spin up extra package/tooling/app/e2e watchers based on the flags you pass

| Flag | What it controls | Accepted values (validated in `scripts/dev.ts`) | Example |
| ---- | ---------------- | ---------------------------------------------- | ------- |
| `--test`, `-t` | Selects matching specs for the compiler and Karma/Mocha | Substrings or paths with `*`, `?`, and `**`; quote `'*'` for everything | `--test repeater integration` |
| `--e2e`, `-e` | Starts Playwright watch mode inside selected fixtures | `1-gh-issues`, `2-hmr-vite`, `3-hmr-webpack`, `4-i18n`, `5-router-direct`, `6-router`, `7-select-safari16`, `8-ui-virtualization`, `15-ts6-webpack-smoke`, `16-ts7-webpack-smoke` | `--e2e 4-i18n --e2e 7-select-safari16` |
| `--dev`, `-d` | Adds more framework packages to the watch list | Any package from `metadata`, `platform`, `router`, `state`, etc. | `--dev router --dev validation` |
| `--tooling`, `-l` | Runs tooling packages alongside the core harness | `plugin-conventions`, `plugin-gulp`, `ts-jest`, `babel-jest`, `parcel-transformer`, `vite-plugin`, `webpack-loader` | `--tooling vite-plugin` |
| `--app`, `-a` | Launches sample apps for manual QA | `router-direct-animation`, `router-direct-hooks` | `--app router-direct-hooks` |
| `--node-tests` | Runs the selected compiled specs through Node and Mocha instead of the Chrome debugger | Boolean; combine with `--test` | `--test eventaggregator --node-tests` |
| `--log-file` | Mirrors prefixed development output to a file | Any writable path | `--log-file .tmp/dev.log` |

> 💡 Tip: stack the flags. For example, `npm run dev -- --test "state/**" --dev state --e2e 8-ui-virtualization` keeps the state package, its specs, and the virtualization e2e harness in sync.

The Node and browser runners wait for a fresh, zero-error compiler cycle before starting. Later test edits publish the
same completion marker, so Node reruns and Karma refreshes its file list only after the selected output is coherent.
Active framework package output also triggers focused reruns:

```bash
npm run dev -- --test eventaggregator --node-tests --log-file .tmp/eventaggregator.log
```

### packages-tooling

Tooling development follows the same pattern: `npm run dev:tooling -- --test <pattern>`. Passing a test pattern is mandatory—the script aborts otherwise—so start with:

```bash
npm run dev:tooling -- --test '*'
```

Key behaviors:

* `kernel` and `packages-tooling/plugin-conventions` are always built and watched.
* Additional tooling packages can be added via `--dev <name>` where `<name>` is one of `plugin-conventions`, `plugin-gulp`, `ts-jest`, `babel-jest`, `parcel-transformer`, or `webpack-loader`.
* The harness recompiles the relevant tooling dist files and streams focused Mocha output from `packages-tooling/__tests__`.

### Targeted unit-test commands

Stop the watcher first. Build the package you changed, then run `npm run build` in the matching test workspace: `packages/__tests__` for the framework or `packages-tooling/__tests__` for build tools. These commands are for the framework. Run each from the repo root:

| Scenario | Command | Notes |
| --- | --- | --- |
| Core suite in Chrome | `npm run test` | Root script that shells into `packages/__tests__` and executes `test-chrome`. |
| Watch Chrome specs locally | `npm run test:watch` | Keeps Karma + ChromeHeadlessOpt running via `test-chrome:watch`. |
| All specs for Node | `cd packages/__tests__ && node z-scripts/run-node-tests.cjs "*"` | Lists each spec file that ran. Excludes `integration` and `store-v1`. Browser-only cases can be skipped even when the run passes. |
| Some specs in Node | `cd packages/__tests__ && node z-scripts/run-node-tests.cjs "router/**"` | The pattern is a path under `packages/__tests__/src`. Keep the quotes. |
| Some specs in Chrome | `cd packages/__tests__ && npm run test-chrome -- "router/**"` | The same patterns, in a real browser. |
| Cross-check in Safari | `cd packages/__tests__ && npm run test-safari` | Only on a Mac. |
| Debugging UI hangs | `npm run test:debugger` | Wraps `test-chrome:debugger`, which launches the Chrome debugging profile. |

The scripts `test-node`, `test-node:runtime-html`, `test-node:validation`, and `test-node:i18n` skip some of their files in shells such as Bash, and still pass. The runner above doesn't have that problem.

### End-to-end fixtures

The monorepo ships dedicated Playwright fixtures under `packages/__e2e__` for scenarios that are hard to cover with unit tests (router regressions, virtualization performance, HMR, etc.). You can work with them in two ways:

1. **Via the dev harness** – pass `--e2e <name>` to `npm run dev` (see table above) to keep a fixture’s `npm run test:watch` process running next to your unit tests.
2. **Directly inside the fixture** – `cd packages/__e2e__/6-router && npm run test:e2e` (or `test:e2e:watch`, `test:e2e:debugger`) to reproduce Playwright failures in isolation. Each fixture exposes its own port via `package.json` so multiple apps can run concurrently.

Available workspaces (see the `package.json` workspaces array) include:

* `packages/__e2e__/1-gh-issues` – reproductions for GitHub-reported bugs
* `packages/__e2e__/2-hmr-vite` / `3-hmr-webpack` – hot-module-reload stress tests
* `packages/__e2e__/4-i18n` / `5-router-direct` / `6-router` – routing + localization coverage
* `packages/__e2e__/7-select-safari16` / `8-ui-virtualization` – UI quirks and virtualization perf
* `packages/__e2e__/9-vite-wo-convention` through `13-hmr-convention-routing-memory-leak` – advanced fixtures for build and memory-leak investigations

Use `npm run dev -- --e2e <name>` only for fixtures listed in the flags table. For the others, run the fixture’s own `npm run test:e2e` directly.
