---
description: What can change in your application when you upgrade from an Aurelia 2 release candidate to 2.0, and how to find the places in your code.
---

# Upgrading from a release candidate

This page is for applications that run on a release candidate of Aurelia 2. The [changelog](https://github.com/aurelia/aurelia/blob/master/docs/CHANGELOG.md) lists changes by release.

**Check the version first.** “Now” means 2.0.0, not 2.0.0-rc.2. If `npm view aurelia version` still shows a release candidate, installing `latest` won't give you these changes. If you aren't on RC.2 yet, also read [From an older version](#from-an-older-version). It covers some changes from the betas, not every step from an early beta.

**While you're still on the RC**, keep a working copy of the application and its lockfile. Use the table below to pick the checks that apply to you. Record what your app does on the RC. Try the replacements after the upgrade.

**When you upgrade**, update `aurelia` and the `@aurelia/*` packages you use together, including the build and test packages in `devDependencies`. Check the versions your plugins support. With npm, run `npm ls aurelia @aurelia/kernel @aurelia/runtime-html --all` and look for more than one version of the same package. Even one installed version can [load twice](../error-messages/0001-to-0023/aur0016.md). Test the production build, including any HTML-only components you import from scripts.

**To go back**, restore the application, `package.json` and the lockfile together and run `npm ci`.

## Does this concern you?

| If your application… | After the upgrade |
| --- | --- |
| uses the router | [Some links need a different path or a route id.](router-from-release-candidates.md) [A bookmark can open the right page with the wrong id.](router-from-release-candidates.md#old-urls) |
| loads data in a component behind an `if` | [A failed request can keep the whole page from opening.](#components-behind-if-that-fail-to-load) |
| has a `repeat` or a `with` inside an `if` or a `switch` | [A reopened form can still contain text someone typed for another record.](#lists-and-with-keep-their-components) |
| calls the same action on `click` and `keydown.trigger:space` on a button | [Pressing Space can run the action twice.](#smaller-changes) |
| has HTML in its translations | [The tags show up as text.](#html-in-translations) |
| passes `t-params` values to a component that renders HTML | [The values are no longer escaped.](#values-in-translations) |
| sends errors to a tracker, or has no logging set up in production | [Failed link clicks now go to Aurelia's log. In production, that log writes nothing until you set it up.](#errors-in-the-console-and-in-your-error-tracker) |
| repeats requests with `withRetry` | [By default, the client won't retry a POST. A `doRetry` callback replaces that check and can allow a second POST.](#retries-in-the-fetch-client) |
| is built with Vite | [`vite build` uses Aurelia's production build, and errors show only codes, unless your configuration says `useDev: true`, as the Vite starter's does.](#building-your-application) |
| has a value converter or a custom attribute in the file of a component | [It has to be exported.](#building-your-application) |

[Smaller changes](#smaller-changes) also covers Tab, dots between event modifiers, `reduce()` in getters, cleaning up in `detaching()` and `dispose()`, `@watch` in a base class, and stopping after a failed start.

"Before" means RC.0, RC.1, and RC.2, except in the last section, where each row names its versions. The searches are [ripgrep](https://github.com/BurntSushi/ripgrep) commands for a POSIX shell. On Windows, run them in Git Bash or WSL.

## Components behind `if` that fail to load

**Before.** A component behind an `if` could fail in an async `binding`, `bound`, `attaching`, or `attached` while its page was loading. The page then opened without that component.

**Now.** The whole page fails to open. The navigation fails, and the previous page comes back. If it's the first page of the application, `start()` rejects. The menu and the rest of the root component appear, but the viewport stays empty. A component without an `if` has always worked this way.

You only see this when something fails, such as a request. Testing with a healthy server doesn't show it.

**What to write.** If the page should open without the failed part, catch the error in the component:

```typescript
// user-panel.ts
import { resolve } from 'aurelia';
import { IUserApi, type User } from './user-api';

export class UserPanel {
  user: User | null = null;
  error: unknown = null;
  private readonly api = resolve(IUserApi);

  async binding(): Promise<void> {
    this.error = null;
    try {
      this.user = await this.api.loadUser();
    } catch (error) {
      this.error = error;
    }
  }
}
```

```html
<!-- user-panel.html -->
<p if.bind="error">The user isn't available right now.</p>
<p else>${user.name}</p>
```

If the `if` only becomes true after the page has opened, a failure in the component doesn't affect the page. As before, the error becomes an unhandled promise rejection. What's new is that the component can be hidden and shown again afterward.

**How to find it.** Look for hooks that are `async` or return a promise and have no `catch`, and check whether their component is behind an `if`:

```bash
rg -n "\b(binding|bound|attaching|attached)\(" src
```

## Lists and `with` keep their components

**Before.** When an `if` or a `switch` hid its content, the components inside a `repeat` or a `with` were thrown away. Each time the content was shown again, they were created from scratch.

**Now.** A `with` keeps its components even if you open it for another record. A `repeat` keeps a row if the same item is at the same position when you reopen the list. For an object, the same id isn't enough. On a component that's kept, `binding` and `attached` run again, but the constructor and `created` don't.

So a form that you open for one record can still contain the text that somebody typed for another. A row that loads its data in the constructor still shows the old data. Nothing is logged.

**What to write.** To get new components each time, turn off the cache of the `if`:

```html
<section if="value.bind: open; cache: false">
  <template with.bind="selectedOrder">
    <order-form order.bind="$this"></order-form>
  </template>
</section>
```

Or reset the state in the component. In a `switch`, which has no `cache` setting, do it this way:

```typescript
binding(): void {
  this.note = '';
}
```

**How to find it.** Look at the components in your lists and inside `with`. Check the ones that contain form fields, or that load data in the constructor or in `created`. The `if` or `switch` can also be in the template of a parent: if `<order-list>` is behind an `if`, the rows inside it are kept as well.

```bash
rg -n "repeat\.for|with\.bind" src
```

## HTML in translations

**Before.** The `t` attribute rendered a translation as HTML.

**Now.** It renders text. `Press <b>Save</b>` shows up with its tags, and `&copy;` shows up as `&copy;` instead of ©. Nothing is logged.

**What to write.** If the translation is meant to render as HTML, add `[html]` to that binding. Check [where the values in the translation come from](#values-in-translations) before rendering them as HTML:

```html
<!-- "save": "Press <b>Save</b>" -->
<p t="[html]save"></p>
<p t.bind="`[html]${key}`"></p>
```

If it's only a single entity, write the character itself into the translation: `©` instead of `&copy;`.

**How to find it.** Search your translation files for tags and entities, here in `src/locales`. Then look for the keys in your templates:

```bash
rg -n -g '*.json' '<[a-zA-Z/][^>]*>|&(#[0-9]+|#x[0-9a-fA-F]+|[a-zA-Z]+[0-9]*);' src/locales
```

### Values in translations

A value from `t-params` is no longer escaped in attributes or bindable properties, so a tooltip that read `Hi O&#39;Brien` now reads `Hi O'Brien`. If one of your components renders such a value with `innerhtml`, any HTML in the value is now rendered, too. That's a security risk if the value comes from a user. Show it as text, or escape it:

```html
<my-tooltip
  t="[label]greeting"
  t-params.bind="{ name: userName, interpolation: { escapeValue: true } }">
</my-tooltip>
```

To find these components, search for `innerhtml`, and check whether a translation is passed to them.

## Errors in the console and in your error tracker

**Before.** Aurelia's logger wrote nothing until the application registered a sink, such as `ConsoleSink`. When a click on a link led to a page that failed, or to a path that no route has, the error became an unhandled promise rejection. In a production build, even with a sink, the AUR3271 log entry lacked the original error.

**Now.** The router logs a failed link click ([AUR3271](../error-messages/router/aur3271.md), with the original error), and it's no longer an unhandled rejection. In development, warnings and errors go to the console without any setup. In production, the logger still writes nothing without a sink, so there you don't see failed link clicks until you register one.

**If you send errors to a tracker,** it no longer hears about failed link clicks through unhandled rejections. Pass them on from the log. Register the sink before anything asks for a logger. This example keeps the router registration and imports types from `@aurelia/kernel`; add that package at the same version as `aurelia` if it isn't a direct dependency:

```typescript
import Aurelia, { ConsoleSink, LoggerConfiguration, LogLevel } from 'aurelia';
import type { ILogEvent, ISink } from '@aurelia/kernel';
import { RouterConfiguration } from '@aurelia/router';
import { MyApp } from './my-app';
import { tracker } from './tracker'; // your error tracker

class ErrorTrackerSink implements ISink {
  handleEvent(event: ILogEvent): void {
    if (event.severity < LogLevel.error) return;
    const error = [event.message, ...(event.optionalParams ?? [])].find(x => x instanceof Error);
    tracker.captureException(error ?? new Error(event.toString()));
  }
}

Aurelia
  .register(LoggerConfiguration.create({ sinks: [ConsoleSink, ErrorTrackerSink] }), RouterConfiguration)
  .app(MyApp)
  .start();
```

Your own sink replaces the console, so keep `ConsoleSink` in the list if you want both. Keep listening for unhandled rejections, too. If `router.load({ route: 'missing' })` names no route, the call rejects before navigation starts. There's no log entry or router event.

If a page's `loading` hook throws, the same error reaches the sink and `au:router:navigation-error`. If you also leave the rejection from `router.load()` unhandled, your tracker can receive the same error again. Use `try { await router.load(target); } catch (error) { ... }` and avoid forwarding the same error from the sink and the event.

**If you set a level but no sink,** everything from that level up now goes to the console during development.

**If you don't want any logging,** for example in tests that fail on console output, set the level to `none`:

```typescript
Aurelia
  .register(LoggerConfiguration.create({ level: LogLevel.none }))
  .app(MyApp)
  .start();
```

**How to find it.** Most trackers listen for unhandled rejections on their own, so also search for the name of yours, here Sentry:

```bash
rg -n "unhandledrejection|LoggerConfiguration|Sentry" src
```

## Retries in the fetch client

**Before.** `withRetry` never repeated your request. Each retry was a GET request to `[object Object]`, and if that failed too, the retries never stopped.

**Now.** A failed request can be sent again, up to `maxRetries` times. A 503 response by itself isn't a rejection. To retry on HTTP errors, put `rejectErrorResponses()` before `withRetry()` unless you've already enabled it. Without a `doRetry` function, only GET, HEAD, OPTIONS, PUT and DELETE are retried.

**What to write.** A `doRetry` function replaces the method check. If yours only looks at the status, your server may create the same order twice. Name the requests that are safe to repeat. This example retries only GET requests that received a server error, not network failures:

```typescript
http.configure(config => config.rejectErrorResponses().withRetry({
  maxRetries: 3,
  doRetry: (response, request) =>
    request.method === 'GET' && response instanceof Response && response.status >= 500,
}));
```

**How to find it.**

```bash
rg -n "withRetry|doRetry" src
```

## Building your application

**`vite build` now uses Aurelia's production build,** unless your `vite.config.ts` says `useDev: true`. Check for that line in projects created with the Vite starter and remove it. Otherwise you keep shipping the development build and its warnings. On RC.2, after removing it, run `vite build --mode production` or set `useDev: false`. Plain `vite build` can still bundle the development files there.

With the production build, the bundle gets smaller, and errors from the deployed application show only a code and a value, such as `AUR0713:delegate`. [Error messages](../error-messages/README.md) explains the codes. A build with a different mode, such as `vite build --mode staging`, still gets the development build. Set `useDev: false` to change that.

**Helpers in the file of a component must be exported.** A value converter, a binding behavior, or a custom attribute next to a component is no longer registered without `export`, and the build doesn't complain. A template that uses such a converter fails with AUR0009. A custom attribute does nothing, and nothing is logged. This concerns every build that uses Aurelia's conventions, not only Vite.

```typescript
// my-app.ts
export class ShoutValueConverter {
  toView(value: string) { return value.toUpperCase(); }
}

export class MyApp {
  message = 'Hello';
}
```

```bash
rg -n "^(abstract )?class \w+(ValueConverter|BindingBehavior|BindingCommand|CustomAttribute|TemplateController)\b" src
rg -nU "@(valueConverter|bindingBehavior|bindingCommand|customAttribute|templateController)\(.*\)\s+class " src
```

**Vite bundles files with a relative path in a template.** `<img src="./logo.svg">` now works for a file next to the template. For a file in `public/`, start the path with a slash: `src="/images/hero.svg"`. Without the slash, Vite warns that it can't find the file, and the path stays as you wrote it. If your site is under `/shop/`, include it: `src="/shop/images/hero.svg"`. With `au-vite-ignore`, the browser resolves a relative path such as `images/hero.svg` against the document's base URL, not Vite's `base`. Check it on a nested page. [Asset Handling](../bundlers/README.md#asset-handling) has the details.

## Smaller changes

| What you have | What changed | What to do |
| --- | --- | --- |
| `keydown.trigger:space` or `keydown.trigger:tab` | The handler never ran. Now it does. On a button that also has a `click` handler, the space bar runs the action twice. | Remove the `:space` handler from buttons. The browser already turns the space bar into a click. |
| Dots between modifiers, as in `click.trigger:left.stop.prevent` | The handler never ran. Now it does. | Check that you still want it, and write `+` instead: `click.trigger:left+stop+prevent`. |
| A getter that is used in a template and calls `reduce()` without an initial value | On an empty array, it now throws, as it does everywhere else in JavaScript. If the array is empty at the start, the page stays blank. If it becomes empty later, the old value stays on the page. | Pass an initial value, or check the length first. |
| A component behind an `if` that creates something in `attached()` and cleans it up in `detaching()` | If the `if` closes while the component is still loading, `detaching()` can now run without `attached()`. If it throws, the component stays on the page or doesn't open again. | Check before you clean up: `this.chart?.destroy()`. |
| A `dispose()` method in a component that a `repeat`, an `<au-compose>`, or an `if` with `cache: false` removes | It didn't run when the component was removed. Now it does. | Don't close anything there that others still use, such as a shared connection. |
| A component that extends another one, with `@watch` in the base class | The subclass now always inherits the `@watch`. Before, it often didn't. If you repeated it in the subclass, both run. | Keep one of them. If the subclass overrides the method, name the method above the base class, as in `@watch('value', 'onValue')`. Then the subclass's `onValue` runs. For a bindable, `valueChanged` already runs without a watch. |
| A `catch` around `start()` that calls `stop()` or `dispose()` | After a failed start, both went through. Now they throw, and nothing after them runs. | Show your error page before these calls, or leave them out. |

The first search finds the handlers. The second finds every `reduce()`: check whether each has a second argument. The third finds the methods that clean up, every `@watch`, and the start of the application:

```bash
rg -n "(trigger|capture):\S*\b(space|tab)\b|(trigger|capture):[^=\s]*\.\w" src
rg -n "\.reduce(Right)?\(" src
rg -n "^\s*(public\s+|async\s+)*(detaching|dispose)\(|@watch\b|\.start\(\)" src
```

## From an older version

These changes come on top of the rest of this page. Every row that includes your version applies to you. On beta.25, for example, that's all but the last two.

| You have | What changed | What to write |
| --- | --- | --- |
| RC.1 or older | In a layout or a page, a link that starts with `/` starts at the root of the application. Before, `load="/members"` in a layout opened its child route. | `load="members"`, or the whole path: `load="/users/members"` |
| RC.1 or older | `<let order_id.bind="...">` now creates `order_id` instead of `orderId`. A template that reads `orderId` shows nothing. | `<let order-id.bind="...">` |
| RC.1 or older | The Vite plugin now uses the version of Vite that your project installs. | Vite 7 (7.0.2 or later) or 8 in your `package.json` |
| beta.27 or older | `my-attr="red"` sets the property `value`. Before, it set the bindable with `primary`, or else the first bindable. `primary` and the `defaultBindingMode` of a custom attribute are ignored. Nothing is logged. | [`defaultProperty`](../../components/bindable-properties.md) on every custom attribute whose main property isn't called `value`, and `mode` on the bindable |
| beta.26 or older | `platform.taskQueue` and `platform.domQueue` are gone. | [`queueAsyncTask`, `queueRecurringTask`, and `tasksSettled`](../../getting-to-know-aurelia/task-queue.md) |
| beta.24 or older | `@aurelia/router-lite` is now `@aurelia/router`. The router that had this name is now `@aurelia/router-direct`. | For `@aurelia/router-lite`, change the name to `@aurelia/router` in `package.json` and your imports. Moving from the old `@aurelia/router` to the current one takes more than a rename. |
| beta.24 or older | `DialogDefaultConfiguration` is now `DialogConfigurationClassic`. Settings such as `lock` and `keyboard` are ignored outside of `options`. | `open({ component, options: { lock: false } })` |

If `npm ls @aurelia/runtime-html` shows a second version, it usually comes from a package that you haven't replaced, such as `@aurelia/router-lite`, which ends at beta.24.
