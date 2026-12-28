# Plugins for build tools and test runners

Use the root toolchain in the test workspace too: its local Volta pin is older. The root `AGENTS.md` applies as well.

- Rebuild the package you changed, and lint it and the specs, as the root file says.
- The specs are in `packages-tooling/__tests__`. There, run `npm run build`, then the folder you need, such as `npm run ::mocha -- "dist/cjs/vite-plugin/**/*.spec.js"`. Keep the quotes. Without them, as in `test-node` and `test-node:plugin-conventions`, some shells skip files, and the run still passes.
- The default checks on a pull request don't run these specs. Say in the pull request what you ran.
- To rerun specs on every change, run `npm run dev:tooling -- --test <pattern> --dev <package>` in the root. Without `--test`, it does nothing. Among tooling packages it always watches `plugin-conventions`; add others with `--dev` where supported. `--dev vite-plugin` isn't supported. The command never exits.
- A successful build doesn't mean the page works. If the problem is in what an application shows, check a built application.
- Keep `exports`, `main`, `module`, and `types` in line with what the build puts into `dist`. `npm run test:declarations` in the root checks the types of `plugin-conventions` and `vite-plugin`.
