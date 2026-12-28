---
description: Ask VS Code what a binding in the Hello World tutorial does, then change it and predict the result.
---

# Inspect a binding in VS Code

This page uses the app from the [Hello World tutorial](README.md). Follow the tutorial to the end of Step 5 first, and leave `npm start` running.

In that app, the heading updates as you type. This line in `src/hello-name.html` makes that happen:

```html
<input type="text" value.bind="name">
```

The tutorial called this a two-way binding, but the line itself only says `bind`. With the Aurelia 2 extension, you can ask VS Code which way the value of a form field goes. Try it here first, where you know the answer.

1. Install [Aurelia 2](https://marketplace.visualstudio.com/items?itemName=AureliaEffect.aurelia-2) from the Marketplace.
2. Open the whole `hello-world` folder, not just the file. If the status bar says **Restricted Mode**, click it. The extension only runs if you decide to [trust the folder](https://code.visualstudio.com/docs/editing/workspaces/workspace-trust). Then close the trust page.
3. Open `src/hello-name.html` and click inside `value.bind`.
4. Choose **View > Command Palette** and run **Aurelia: Inspect Binding**. The first answer can take a few seconds.

A short list opens at the top of the window. The first row says *Writes text to 'name'*, with *Two-way* next to it. Press **Esc** to close the list.

## Change one word

If you use Auto Save, turn it off for this step. Leave the development server running and don't reload the page while you change the binding.

In the browser, replace *World* with **Ada**. The heading says *Hello, Ada!*

In `hello-name.html`, change `bind` to `to-view`:

```html
<input type="text" value.to-view="name">
```

Don't save yet. Once you do, what will the heading do when somebody types? Make a guess, then click inside `value.to-view` and run **Aurelia: Inspect Binding** again. VS Code goes by the text in front of you, even though it isn't saved: *Reads 'name'. Changes to this control don't write back through this binding.* Close the list.

Save the file, and replace the name with **Grace** in the browser. The box says *Grace*, but the heading still says *Hello, Ada!* If the page reloaded, the heading says *Hello, World!* instead. Either way, typing no longer changes the heading.

Now bring the old behavior back. What will the box show after you undo your change and save the file? Make a guess before you do it.

The box shows the name in the heading again: *Ada*, or *World* if the page reloaded. From here on, the heading updates as you type.

## Try it on a number box

Add a number to the class in `src/hello-name.ts` (`src/hello-name.js` for JavaScript) and save the file:

```typescript
export class HelloName {
  name = 'World';
  age = 30;
}
```

Then add these lines at the end of `src/hello-name.html`, before the closing `</div>`, and save this file too:

```html
<input type="number" value.bind="age">
<p>Next year: ${age + 1}</p>
```

The page says *Next year: 31*. What will it say when you change the number in the new box to 31? Make a guess, then try it.

It says *Next year: 311*. Click inside this `value.bind` and ask VS Code. The title of the list starts with *Type mismatch*, because the binding writes text, and `age` expects a number. The `value` of an input is a string, even with `type="number"`. So `age + 1` put the text `31` and the number `1` together.

Change `value.bind` to `value-as-number.bind`, save, and change the number to 41. Now it says *Next year: 42*. TypeScript didn't notice the mistake, because it doesn't look inside your templates. [Check templates against your code](../../developer-guides/developing-with-ai.md#check-templates-against-your-code) shows how to find such mistakes in the whole app.

On a `<select>`, `value-as-number` doesn't work. Keep `value.bind` there, and give each `<option>` its number with [`model.bind`](../../templates/forms/collections.md#select-with-objects).

## When `bind` isn't two-way

`bind` picks the direction that fits the attribute. It's two-way for `value` on an `<input>`, a `<textarea>`, or a `<select>`, and for `value-as-number` on a number box. On a checkbox or a radio button, it's two-way for `checked` instead. For most other attributes, such as `title`, it means `to-view`. The same goes for a property of your own component, unless its `@bindable` sets another `mode`. The list under *Keyword Binding* in [Binding techniques](../../templates/template-syntax/attribute-binding.md#binding-techniques-and-syntax) has the words that set the direction explicitly.

## If you don't get an answer

- **The command isn't in the Command Palette.** It's only there while a template or a script is the active file, so click into `hello-name.html` first. If the status bar says **Restricted Mode**, see step 2. Otherwise, check under **Extensions** that you have *Aurelia 2*, version 0.7.0 or later. The extension called just *Aurelia* is an older one.
- **The list only says *Recheck Binding*.** Press **Enter**.
- **You get a message about the Aurelia service.** Run the command again. If it comes back, open the `hello-world` folder itself with **File > Open Folder**. [Troubleshooting](https://github.com/aurelia/aurelia-ls/blob/main/packages/vscode/README.md#troubleshooting) in the extension's README covers more causes.
- **"No single form binding could be confirmed here."** The command only works on form fields, not on the `${name}` in the heading. Click inside `value.bind` or `value.to-view`, or on the `name` after it. Just past the last letter is too far.
