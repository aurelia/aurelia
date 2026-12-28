# Unit tests

These specs cover the packages in `packages/`, except for `aurelia` itself, which the browser test applications and `npm run test:declarations` in the root use. The root `AGENTS.md` applies as well.

## Run specs once

1. Rebuild the package you changed, as the root file says. The specs load its `dist`, not its source.
2. In this folder, run `npm run build`.
3. In this folder, run the specs you need: `node z-scripts/run-node-tests.cjs "router/**"` in Node, or `npm run test-chrome -- "router/**"` in Chrome. Keep the quotes. A plain `router` also selects `router-direct` and other folders.

Both commands fail if no file matches. In Node, look for the paths of your spec files in the output. In Chrome, check the test count. A case that needs a real browser is skipped in Node, and a file with only such cases isn't listed at all. The run still passes, even with `0 passing`.

Don't use the `test-node` scripts for this. Depending on the shell, several of them skip files or run nothing, and still pass. The specs in `store-v1` and `integration` only run in Chrome.

## Rerun specs on every change

In the root, run `npm run dev -- --test "router/**" --node-tests --dev router`. Without `--node-tests`, it opens Chrome. Add `--log-file <path>` to keep the output. It never exits.

When it starts, it empties the `dist` in this folder. So don't build or test here at the same time. When you're done, run the specs once, as above.

## Write a spec

- Add it to the file under `src` that already covers the feature.
- Give each file one root `describe` with its path: `describe('router/links.spec.ts', function () { ... })`. The build doesn't check that. `node z-scripts/lint-tests.cjs` does.
- Show that a regression test fails without your change.
- If you change activation, disposal, observation, or cancellation, also test the neighboring cases that your change can affect, such as an async hook that is overtaken or canceled, stopping and starting again, a cached view that is shown again, and nested or repeated use.
- If a spec was removed or renamed, including by switching branches, stop processes using this workspace's output, clear only the generated `packages/__tests__/dist` and rebuild. Even `npm run build -- --force` can leave deleted specs behind.

## Change the runners in `z-scripts`

- Run `npm run test-node:runner` after a change.
- Keep compiler, Node, and Karma selection in `test-patterns.cjs`. Invalidate the per-invocation marker when each watch cycle starts, clean orphaned spec outputs, and write the marker only after a build without errors.
