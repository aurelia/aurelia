# Unit tests

The root `AGENTS.md` applies here. These specs cover the framework and plugins in `packages/`. For the `aurelia` entry point itself, see the browser test applications and run `npm run test:declarations` in the root.

## Run specs once

1. Rebuild the package you changed, as the root file says. The specs load its `dist`, not its source.
2. In this folder, run `npm run build`.
3. In this folder, run the specs you need: `node z-scripts/run-node-tests.cjs "router/**"` in Node, or `npm run test-chrome -- "router/**"` in Chrome. Keep the quotes. A plain `router` also matches other folders.

Both commands fail if no file matches. In Node, look for your spec's root suite in the output. Its name is the path of the spec file. A file with only browser-specific cases can match without running any tests. Watch for skipped cases and `0 passing` even if the command succeeds. In Chrome, check the test count.

Use the quoted selector above for a focused run. If you're repeating someone else's npm shortcut, check which files ran. A shell can expand an unquoted pattern to a subset of files, and the run can still pass. The Node runner excludes `store-v1` and `integration`. Run those specs in a browser, for example with `npm run test-chrome -- "store-v1/**" "integration/**"`.

## Rerun specs on every change

In the root, run `npm run dev -- --test "router/**" --node-tests --dev router`. Without `--node-tests`, it opens Chrome. Add `--log-file <path>` to keep the output. It never exits.

The loop empties this folder's `dist` on startup and builds what it needs. Don't build or test here at the same time. For a final check, stop the loop and follow **Run specs once** above.

## Reproducing a reported run

If a report uses an npm shortcut instead of the watcher, match the original command, selector and shell:

- Selectors are shared by TypeScript, Node, and Karma. They accept substrings or source/output paths using `*`, `?`,
  and `**`; quote `'*'` in a shell when selecting all specs.
- After changing tests in this package, run `npm run build` from `packages/__tests__` before running any targeted suite.
- Use targeted Node suites when possible, such as `npm run test-node:kernel`, `npm run test-node:runtime`, `npm run test-node:runtime-html`, `npm run test-node:router`, `npm run test-node:state`, or `npm run test-node:validation`.
  If you reproduce a failure with one of these shortcuts, check the fix with the quoted selector from **Run specs once**. For example, Bash can limit `test-node:runtime-html` to a fraction of the suite.

## Write a spec

- Add it to the file under `src` that already covers the feature.
- Give each file one root `describe` with its path: `describe('router/address-writing.spec.ts', function () { ... })`. The build doesn't check that. `node z-scripts/lint-tests.cjs` does.
- Do not run targeted suites against stale `dist` output.
- Prefer fixture query helpers such as `queryBy`, `getBy`, and `getAllBy` over querying `appHost` directly.
- Preserve the existing Jasmine/Mocha-style `describe` and `it` naming patterns.
- Show that a regression test fails without your change.
- If you change activation, disposal, observation, or cancellation, also test the neighboring cases that your change can affect, such as an async hook that is overtaken or canceled, stopping and starting again, a cached view that is shown again, and nested or repeated use.
- If a spec was removed or renamed, including by switching branches, stop processes using this workspace's output, clear only the generated `packages/__tests__/dist` and rebuild. Even `npm run build -- --force` can leave deleted specs behind.

## Change the runners in `z-scripts`

- Run `npm run test-node:runner` after a change.
- Keep compiler, Node, and Karma selection in `test-patterns.cjs`. Invalidate the per-invocation marker when each watch cycle starts, clean orphaned spec outputs, and write the marker only after a build without errors.
