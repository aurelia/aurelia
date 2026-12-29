---
description: A starting AGENTS.md for Aurelia 2 apps that works with Claude Code, Codex, Cursor, GitHub Copilot, Devin, and other coding agents.
---

# AGENTS.md template

This example fits the Default TypeScript app with npm and Vitest from `npx makes aurelia`. Before copying it to `AGENTS.md` at the repository root, compare its commands and paths with your project. Keep the routes section only if you configured the router. Having the package installed is not the same as registering it.

For ESNext, use the existing `.js` files rather than adding `.ts` files beside them, and omit the TypeScript command. If your preset has no tests, omit the test command and setup notes.

```markdown
# AGENTS.md

This is an Aurelia 2 app. Check the installed version with `npm ls aurelia` before using an example from the docs.
Use imports from dependencies declared in this project's `package.json`, not a transitive package that happens to resolve.

## Commands

- `npm start`: open the URL Vite prints.
- `npm run build`: bundle into `dist/`.
- `node node_modules/typescript/bin/tsc --noEmit`: check `src/`. This config doesn't check the specs or templates.
- `npm test -- --run`: lint, then run Vitest once. Check that the intended test ran.

## Files and tests

- `src/main.ts` starts the app. Edit the existing `src/my-app.ts` and `src/my-app.html` for the root component.
- Keep specs in `test/*.spec.ts` and use the existing `test/setup.ts`.
- Check the effect the user cares about. After typing in a field, check the displayed result and the value the
  parent will save. A build or a test that only finds the component can pass with a broken binding.
- Wait for the result you expect, for example with Vitest's `vi.waitFor`. If you import `tasksSettled` from
  `@aurelia/runtime`, first declare that dependency at the matching version, even if npm hoisted it.

## What to check when the view is wrong

- With conventions, pair `user-card.ts` and `user-card.html` with `export class UserCard`. If it isn't registered
  elsewhere, import it from the parent's template: `<import from="./user-card"></import>`.
- Use `isLoading` for a flag. Keep lifecycle names such as `binding`, `attached` and a routed page's `loading` for hooks.
- On a custom element, `value.bind` follows the bindable's mode. Use `value.two-way` if this caller should receive
  edits. Keep a preview one-way when the parent must not change until the user confirms.
- In a sorted view, a row can be a proxy. To remove an item, look it up by a stable unique ID and check the
  index is nonnegative before calling `splice`. Verify which item disappeared and which ones remain.

## Routes (only if this app configures @aurelia/router)

- Check where the route is registered. From a nested page, `load="/users/42"` starts at the app root;
  `load="../users/42"` starts at the parent. Check the destination as well as the URL.
- Import `resolve` from `aurelia` and `IRouter` from `@aurelia/router`. During DI construction, use a field such
  as `private readonly router = resolve(IRouter);`. In the click handler call `this.router.load('/users/42')`
  for a root route. Don't rely on a DI container being active in an event handler.
```

## Edit it for your app

Most edits fall into a few places:

- **Other commands.** Run each of your scripts once and write down what it really does. For example, many builds don't check the types, and an agent that doesn't know it will report that everything is fine.
- **No conventions.** If your components use `@customElement({ name, template })`, replace the first rule under "What to check when the view is wrong", and drop the part about `<import>` if you register resources another way.
- **Different test runner.** Change the path of the setup file, so that the agent doesn't create a second one.
- **Plugins.** Add one line per first-party plugin you use, such as `@aurelia/validation`, `@aurelia/state`, `@aurelia/i18n`, or `@aurelia/dialog`, with the pattern your app follows.
- **Monorepos.** Keep the root file short and put package-specific commands in an `AGENTS.md` inside each package. Name those files in the root file and tell the agent to read them, because many tools only load the root file.
- **Router choice.** If you use `@aurelia/router-direct`, change the Routes section. Its API is different.

## Check that it loads

Ask your agent: "Which instruction files did you load, and what does this project use for routing?" If it can't name `AGENTS.md` or answers with Aurelia 1 APIs, see the setup page for your tool.
