---
description: A starting AGENTS.md for Aurelia 2 apps that works with Claude Code, Codex, Cursor, GitHub Copilot, Devin, and other coding agents.
---

# AGENTS.md template

Copy this into `AGENTS.md` at your repository root, then edit it. It fits a TypeScript project with routes and Vitest that was created with `npx makes aurelia`. Replace what's different in yours, and delete any rule that doesn't apply. Rules your project doesn't follow are worse than none, because the agent will apply them anyway.

The file is about 45 lines. Keep yours short, too: everything in it loads into every agent session. That's why it leaves out what fails with a clear message, such as `click.delegate` from Aurelia 1, and has the mistakes that Aurelia doesn't report.

```markdown
# AGENTS.md

This is Aurelia 2. Examples for Aurelia 1 don't work here. The docs at https://docs.aurelia.io describe
the newest version. `npm ls aurelia` shows the installed one, and its types are in `node_modules/@aurelia`.

## Commands

- `npm start`: dev server on http://localhost:9000. It opens a browser unless `CI` is set.
- `npm run build`: builds into `dist/`.
- `npm test`: ESLint and Stylelint first, then the tests. After a lint error, no test runs. In a terminal, it
  keeps watching. `npm test -- --run` runs the tests once.
- `node node_modules/typescript/bin/tsc --noEmit`: checks the types. The build and the tests don't.

A build without errors doesn't mean that the templates work. Most mistakes in them only show when the component
renders. Write a test that checks what the page shows.

## Files

- `src/main.ts` starts the app. `src/my-app.ts` and `src/my-app.html` are its root component.
- Tests are in `test/`, named `*.spec.ts`. `test/setup.ts` prepares Aurelia for them.
  After a change, `await tasksSettled()` from `@aurelia/runtime` before you check the page. With pnpm, add that
  package to `package.json` first, in the same version as `aurelia`.
  In a test, register only what an application registers. Otherwise it passes although the app fails.

## What fails without a clear error

- `export class UserCard` in `user-card.ts` uses `user-card.html`. The class and the file need the same name.
  A parent imports it in its HTML: `<import from="./user-card"></import>`. Without that, `<user-card>` stays empty.
- Don't name a field like a lifecycle hook: `created`, `binding`, `bound`, `attached`, and on a page also
  `loading` and `loaded`. A link to a page with `loading = false` does nothing. Write `isLoading`.
- Pass a callback as `on-save.bind="(item) => save(item)"`. With `on-save.bind="save"`, `this` is the wrong object.
- On your own component, `value.bind` only passes the value in, unless its `@bindable` has `mode: 'twoWay'`.
  To get changes back, write `value.two-way`.
- `${total()}` isn't updated when a field that `total` reads changes. Write a getter and `${total}`.
- Sort in the template: `repeat.for="item of items.slice().sort((a, b) => b.price - a.price)"`. In a getter,
  `[...this.items].sort(…)` gives the rows proxies. There, `this.items.indexOf(item)` is -1, so a Remove button
  deletes the wrong item.

## Routes

- They're in `src/my-app.ts`. Write links as paths from there, with a slash at the start: `<a load="/users/42">`.
  That works in every component.
- In code, keep the router in a field: `private readonly router = resolve(IRouter);`. Then call
  `this.router.load('/users/42')`. Inside a method, `resolve()` throws AUR0016.
- To test routes, the class with the routes has to be the root of the fixture:
  `createFixture('<au-viewport></au-viewport>', MyApp, [RouterConfiguration])`.
```

## Edit it for your app

Most edits fall into a few places:

- **Other commands.** Run each of your scripts once and write down what it really does. For example, many builds don't check the types, and an agent that doesn't know it will report that everything is fine.
- **No conventions.** If your components use `@customElement({ name, template })`, replace the first rule under "What fails without a clear error", and drop the part about `<import>` if you register resources another way.
- **Different test runner.** Change the path of the setup file, so that the agent doesn't create a second one.
- **Plugins.** Add one line per first-party plugin you use, such as `@aurelia/validation`, `@aurelia/state`, `@aurelia/i18n`, or `@aurelia/dialog`, with the pattern your app follows.
- **Monorepos.** Keep the root file short and put package-specific commands in an `AGENTS.md` inside each package. Name those files in the root file and tell the agent to read them, because many tools only load the root file.
- **Router choice.** If you use `@aurelia/router-direct`, change the Routes section. Its API is different.

## Check that it loads

Ask your agent: "Which instruction files did you load, and what does this project use for routing?" If it can't name `AGENTS.md` or answers with Aurelia 1 APIs, see the setup page for your tool.
