---
description: Set up Claude Code, Codex, Cursor, GitHub Copilot, Devin, and other coding agents to write correct Aurelia 2 code.
---

# Developing with AI

Coding agents write Aurelia 2 code well when they have two things: the current documentation, and a short instruction file that describes your project. Without them, most models fall back on Aurelia 1 patterns or habits from React and Angular, because those dominate their training data.

This page covers both, then lists the mistakes agents make most often in Aurelia code so you know what to check in review.

## Connect the docs

The Aurelia docs are available in formats that agents can read directly. Use whichever your tool supports.

| Source | URL | Use it for |
| --- | --- | --- |
| MCP server | `https://docs.aurelia.io/~gitbook/mcp` | Search and fetch pages on demand. Best option when your tool supports MCP. |
| Page index | `https://docs.aurelia.io/llms.txt` | A list of every page with a one-line summary. |
| Full docs | `https://docs.aurelia.io/llms-full.txt` | The entire docs as one Markdown file (about 1.4 MB, so too large for most context windows). |
| Single page | Add `.md` to any page URL | Paste a specific page into a chat, for example `https://docs.aurelia.io/router/getting-started.md`. |

The MCP server has three read-only tools: `searchDocumentation`, `getPage`, and `askQuestion`. A fourth one, `sendFeedback`, reports a problem in the docs. The server needs no API key. Once it's connected, an agent can look up the current router or DI API instead of guessing.

{% tabs %}
{% tab title="Claude Code" %}
```bash
claude mcp add --transport http aurelia-docs https://docs.aurelia.io/~gitbook/mcp
```
{% endtab %}

{% tab title="Codex" %}
```bash
codex mcp add aurelia-docs --url https://docs.aurelia.io/~gitbook/mcp
```
{% endtab %}

{% tab title="Cursor" %}
Add to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "aurelia-docs": {
      "url": "https://docs.aurelia.io/~gitbook/mcp"
    }
  }
}
```
{% endtab %}

{% tab title="GitHub Copilot" %}
In VS Code, run **MCP: Add Server** from the Command Palette, choose **HTTP**, and enter the URL.

For the Copilot cloud agent, go to the repository's **Settings → Copilot → MCP servers** and add:

```json
{
  "mcpServers": {
    "aurelia-docs": {
      "type": "http",
      "url": "https://docs.aurelia.io/~gitbook/mcp",
      "tools": ["searchDocumentation", "getPage"]
    }
  }
}
```
{% endtab %}

{% tab title="Devin" %}
Open **Customize → MCPs**, add a custom server, choose the HTTP transport, and enter `https://docs.aurelia.io/~gitbook/mcp`.
{% endtab %}
{% endtabs %}

## Add an AGENTS.md file

[`AGENTS.md`](https://agents.md/) is a plain Markdown file in your repository root that tells coding agents how your project works. Codex, Cursor, GitHub Copilot, Devin, Zed, Antigravity, and many other tools read it automatically. Claude Code reads it when there is no `CLAUDE.md`, and it can import it from one when there is.

Write one `AGENTS.md` and let each tool read it. Keeping separate rule files per tool means they drift apart over time, and the agent ends up following whichever copy is out of date.

Start from the [Aurelia AGENTS.md template](developing-with-ai/agents-md-template.md) and edit it to match your app. A good file:

- **Lists the exact commands** for dev, build, test, and lint. Agents run these to check their own work, so a wrong command means unchecked code.
- **States the Aurelia version and packages.** Write "Aurelia 2" and name the router package. This one line prevents most Aurelia 1 output.
- **Records decisions the code doesn't show.** Examples: "We use conventions, not `@customElement`" or "State lives in `@aurelia/state`, not in services."
- **Stays short.** Agents load the whole file into every session. Claude Code recommends staying under 200 lines, Devin reads only the first 64 KiB automatically, and Codex stops at 32 KiB by default. Move detail into skills, or into an `AGENTS.md` in the folder that it's about. Name those files in the root file, because many tools only load that one.

Leave out generic advice such as "write clean code" or "use TypeScript best practices". Models already know it, and it takes space that project-specific rules need.

## Where agents go wrong

Most bad Aurelia output comes from a short list of patterns. Put the ones that bite your team into your instruction file, and check for them in review.

| Agents write | Aurelia 2 uses |
| --- | --- |
| `@inject(Foo)` or `@autoinject` with constructor parameters | `private foo = resolve(Foo);` |
| `<require from="./x">` | `<import from="./x">` |
| A `<template>` wrapper around the component's HTML | Plain HTML, no wrapper |
| `click.delegate` | `click.trigger` (`.delegate` exists only in `@aurelia/compat-v1`) |
| `.call` binding command | A lambda: `on-save.bind="(item) => save(item)"` |
| `view-model.ref` | `component.ref` |
| `@computedFrom('a', 'b')` | A plain getter, since dependencies are tracked automatically. Use `@computed` only to control tracking. |
| `PLATFORM.moduleName('./page')` | A normal import or `() => import('./page')` |
| `<router-view>`, `route-href`, `router.navigate()` | `<au-viewport>`, `load`, `router.load()` |
| `activate()` and `canActivate()` route hooks | `loading()` and `canLoad()` |
| Expecting `preventDefault()` by default | `click.trigger:prevent` when you need it |
| React or Angular idioms such as `useState`, `className`, `*ngFor`, or `(click)` | `${}` interpolation, `class.bind`, `repeat.for`, and `click.trigger` |

The [migration guide](migrating-to-aurelia-2/README.md) covers the Aurelia 1 patterns in more detail.

Agents also tend to over-build. They register every resource globally, add a state library to a five-component app, or wrap a simple value converter in a service. Ask for the smallest change that works, and say so in your instruction file if it keeps happening.

## Let the agent check its work

Give the agent a way to check the result in the running app.

- **Test templates, not just types.** A successful build alone doesn't show that a binding works. A misspelled property in a heading like the one below can render as empty text. A misspelled or unregistered custom element fails silently: the browser renders it as an unknown HTML element. A component test with `createFixture` from `@aurelia/testing` renders the template and lets the agent assert on the output. See [testing components](testing/testing-components.md).
- **Give it the browser.** Agents with browser access, such as Claude Code with Chrome, Cursor's browser, Copilot's Playwright MCP, or Devin's built-in browser, can open the dev server and read console errors. For UI work, that catches mistakes a type check misses.
- **Tell it when to stop.** "Run `npm test` and `npm run build`; do not report done until both pass" in your instruction file works better than asking in each prompt.

## Check templates against your code

By default, neither your build nor your type check compares your templates with your classes. Try it in the app from the [Hello World tutorial](../getting-started/quick-start-guide/README.md). In `src/hello-name.html`, misspell the property in the heading and save the file:

```html
<h2>Hello, ${nmae}!</h2>
```

Leave `npm start` running. In a second terminal, open the app folder and run `npm run build`. It succeeds. In the TypeScript starter, the type check doesn't mention the heading either. The page opens without an error, too. It only says "Hello, !". The build alone won't catch the typo.

The docs server above doesn't know your app. A second one does: the [Aurelia MCP server](https://github.com/aurelia/aurelia-ls/blob/main/packages/mcp/README.md) reads your templates together with your classes. It runs on your machine and reads your project's saved files. It doesn't change them, and it doesn't run the app.

In that terminal, [install the package](https://github.com/aurelia/aurelia-ls/blob/main/packages/mcp/README.md#install-the-published-release) using the Node.js and TypeScript versions listed there. From that folder, ask its command-line tool:

```bash
node ./node_modules/@aurelia-ls/mcp/au-query.js check
```

The answer includes these lines. The numbers count characters from the start of the file. Indentation and line endings can change the range:

{% code overflow="wrap" %}
```text
src/hello-name.html@21..25
  [error missing-expression-member] Template expression root "nmae" is not available on the current binding scope.
```
{% endcode %}

Correct the word, save the file, and ask again. Now it finds nothing. In VS Code, the [Aurelia 2 extension](../getting-started/quick-start-guide/inspect-a-binding.md) shows the same message while you type, before you save. The check also warns about the number box on that page **before** you change its `value.bind` to `value-as-number.bind`.

### Ask what only your code can answer

In the tutorial, the heading updates as you type, because `value.bind` is two-way on a text box. Now give the box its own component. Create `src/name-field.ts` (`src/name-field.js` for JavaScript) and `src/name-field.html`:

```typescript
import { bindable } from 'aurelia';

export class NameField {
  @bindable value = '';
}
```

```html
<label>Enter your name:</label>
<input type="text" value.bind="value">
```

Save both files. Replace the contents of `src/hello-name.html` with the following and save it:

```html
<import from="./name-field"></import>

<div>
  <h2>Hello, ${name}!</h2>
  <name-field value.bind="name"></name-field>
</div>
```

Does the heading still update as you type? Make a guess, then reload the page and try it.

It doesn't, and `check` has nothing to report. The docs give you the rule: for a property of a component, `bind` only passes the value in, unless its `@bindable` sets another `mode`. But only your code shows whether this component does that. So ask about this one binding. Give the line and the character where `value.bind` starts, both counted from 0. The numbers below assume the line breaks and indentation shown above:

{% code overflow="wrap" %}
```bash
node ./node_modules/@aurelia-ls/mcp/au-query.js explain --filePath src/hello-name.html --line 4 --character 14
```
{% endcode %}

```text
Bindable: value → value. Mode here: toView (framework-fallback)
```

That's one line of the answer. `toView` means that the name goes into the component, but nothing comes back. `framework-fallback` means that neither this tag nor the component sets a direction. On `<name-field>` in `hello-name.html`, change `value.bind` to `value.two-way`, save, and ask again. Now it says `twoWay (explicit-command)`. Type another name in the browser. The heading now follows what you type.

In VS Code, you can also hover over `value` in this tag. The extension says *Effective mode: to view*, or *two way* after the change.

### Let your agent ask

An agent doesn't need you to count characters. [Connect it to the server](https://github.com/aurelia/aurelia-ls/blob/main/packages/mcp/docs/providers/README.md), and ask in your own words: "In `hello-name.html`, does typing into `<name-field>` change `name`?" In your `AGENTS.md`, tell it to run the check after each change.

If you'd rather not connect it, put the `check` command in `AGENTS.md`, next to your build and test commands. Tell the agent to read the answer. The command exits with code 0 even when it finds errors, and it shows only a few of them, below a line with the total. So the agent has to fix those, and then ask again.

### What the check doesn't find

- It says nothing about a misspelled tag or attribute, such as `<helo-name>` or `valeu.bind`.
- `Templates: partial` in the answer means that it didn't check every template. That happens, for example, when you forget to import a component.

In a [component test](testing/testing-components.md), register only the parent. Check that the input starts with **World**, type **Ada** and check that the heading changes to **Hello, Ada!**

### Which tool to ask

| You want to know | Ask | It knows |
| --- | --- | --- |
| Which way does `value.bind` go on a text box? How do I pass a parameter to a route? | The [docs server](#connect-the-docs) | The published guide, not your code |
| Does a template use something that my class doesn't have? Which way does `value.bind` go on `<name-field>`? | The Aurelia MCP server | Your app's saved files |
| Is the line I'm typing right? | The VS Code extension | The text in your editor, saved or not |

## Review what it produces

Review agent output the way you would review a pull request from a new teammate who has read the docs but never seen your app.

- Check templates as closely as TypeScript. By default, type checks don't cover binding expressions.
- Look for subscriptions, timers, and event listeners added in `attached` or `binding` without cleanup in `detaching` or `unbinding`.
- Watch for new dependencies. Agents add packages to solve problems Aurelia already handles, such as a date library for a value converter or an event bus when `IEventAggregator` exists.
- Be careful with router and DI changes. Lifecycle timing and container scope bugs look correct in a diff and fail only when components are reused or navigated away from.

## Tool setup

Each tool reads instructions from slightly different places. These pages show the setup for each one, using the shared `AGENTS.md`:

- [Claude Code](developing-with-ai/claude-code.md)
- [OpenAI Codex](developing-with-ai/codex.md)
- [Cursor](developing-with-ai/cursor.md)
- [GitHub Copilot](developing-with-ai/github-copilot.md)
- [Devin](developing-with-ai/devin.md)
- [Other AI agents](developing-with-ai/other-ai-agents.md): Antigravity, Zed, Aider, Junie, and others
