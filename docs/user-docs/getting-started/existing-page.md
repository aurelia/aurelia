---
description: Add one useful behavior to a page that your server already sends, without changing how its form works.
---

# Add Aurelia to an existing page

You don't need a new application to use Aurelia. The page in this example has a form with an account name. As somebody types, Aurelia shows how the name will look on an invoice. The form itself stays as it is: the browser submits it and **Reset** works, all without JavaScript.

Before you look at the code, think about one case. Your server sends the form with **Retail** in the field. The connection is slow, and somebody types **Trade** before your script arrives. What should the preview show?

It should show **Trade**, because that's what **Save** will send. The HTML your server sent doesn't know what somebody has typed since. The field does, so the preview asks the field.

## Try it

Save this page as `account.html` and open the file in your browser. You don't need a server, and there's nothing to install.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Account</title>
  </head>
  <body>
    <form>
      <label>Account name <input name="account" value="Retail"></label>
      <button type="reset">Reset</button>
      <button>Save</button>
    </form>

    <div id="invoice-preview"></div>

    <script type="module">
      import { Aurelia, CustomElement } from 'https://esm.sh/aurelia@2.0.0-rc.2';

      const field = document.querySelector('input[name="account"]');

      const InvoicePreview = CustomElement.define({
        name: 'invoice-preview',
        template: `
          <p>On the invoice: <strong>\${account}</strong></p>
        `,
      }, class {
        account = field.value;

        attached() {
          field.addEventListener('input', this);
          field.form.addEventListener('reset', this);
          window.addEventListener('pageshow', this);
        }

        detaching() {
          field.removeEventListener('input', this);
          field.form.removeEventListener('reset', this);
          window.removeEventListener('pageshow', this);
        }

        handleEvent() {
          setTimeout(() => {
            this.account = field.value;
          });
        }
      });

      new Aurelia()
        .app({
          component: InvoicePreview,
          host: document.querySelector('#invoice-preview'),
        })
        .start();
    </script>
  </body>
</html>
```

Replace **Retail** with **Trade**, and the preview updates. Then click **Save**. The address now ends in `?account=Trade`. That's what your server would receive. The field can show **Retail** again because this file doesn't read the name from the address. The form in this example has no `method`, so you can see the data in the address. With `method="post"`, the browser sends the same data in the body of the request.

## How the preview stays correct

Aurelia only gets the empty `<div>` below the form. Without JavaScript, the `<div>` stays empty, and the form works as before.

`InvoicePreview` is a component: a class with a template. Aurelia calls `attached` when the component is on the page, and `detaching` before it's removed. The component itself (`this`) is the listener, so the browser calls its `handleEvent`. In a template string with backticks, write `\${account}` so that JavaScript leaves the expression to Aurelia.

Typing isn't the only thing that changes the field:

| What the user does | What the browser does | The event that tells you |
| --- | --- | --- |
| Types, pastes, or undoes | Changes the field right away | `input` |
| Clicks **Reset** | Puts **Retail** back, right after the event | `reset` on the form |
| Clicks **Save**, then goes back | Usually puts **Trade** into the field again, without an `input` event | `pageshow` on the window |

The answer to all three is the same: read the field again. That's all `handleEvent` does. The `setTimeout` waits until a reset has changed the field.

## Three things to try

**Somebody is faster than your script.** Add this line below the `import` to delay the preview by five seconds:

```javascript
await new Promise(resolve => setTimeout(resolve, 5000));
```

Reload the page, and type **Trade** before the preview appears. It starts with **Trade**.

Now change the first line of the class to `account = 'Retail'` and do the same again. What will the preview show, and what will **Save** send? The preview says **Retail**, but the address ends in `?account=Trade`. There's no error, and it stays wrong until somebody changes the field again. Change the line back, and remove the delay.

**Nothing listens for Reset.** Remove the line in `attached` that adds the listener for `reset`. Type **Trade** and click **Reset**. The field says **Retail** again, but the preview still says **Trade**. Put the line back.

**A name contains an expression.** Change the field to `value="${account}"`, as if a customer had stored that name. The preview shows it as text, because it's a value and not part of a template. Aurelia runs `${...}` only in a template, so never let your server write text from users into one. Change the field back to `Retail`.

## Add suggestions

For a single line of text, a little plain JavaScript would do as well, and it would load faster. Aurelia pays off when there's more to show. Give the same component a list of suggestions. This is the new template:

```javascript
template: `
  <p>On the invoice: <strong>\${account}</strong></p>
  <ul>
    <li repeat.for="name of suggestions">
      <button type="button" click.trigger="choose(name)">\${name}</button>
    </li>
  </ul>
`,
```

And these members go into the class:

```javascript
names = ['Retail', 'Retail North', 'Trade', 'Trade Partners', 'Wholesale'];

get suggestions() {
  return this.names.filter(name => name !== this.account && name.startsWith(this.account));
}

choose(name) {
  field.value = name;
  this.account = name;
}
```

Replace the name with a capital **T**, and the list shows two names. You don't have to say when the list changes. Aurelia sees that the getter reads `this.account`. If it read `field.value`, the list would never change, because in a getter, Aurelia doesn't watch the form field.

Why does `choose` need its second line? Remove it and click a suggestion. The field gets the new name, but the preview doesn't. When a script sets `field.value`, the browser fires no `input` event.

## On your own page

- Change the selector in `const field = ...`. It takes the first match on the page. If your field isn't in a form, remove the two lines with `field.form`. A `<textarea>` or a `<select>` works like the text field. For a checkbox, radio buttons, or a `<select multiple>`, `value` doesn't tell you what's chosen.
- Move the script into its own file and load it with `<script type="module" src="/invoice-preview.js"></script>`. From now on you need your server, because browsers won't load that file into a page that you opened from disk.
- If your site uses a bundler, install `aurelia` with npm and import from `'aurelia'`. The rest of the code stays the same. In the `<script>` tag, `src` is now the file that the bundler writes.
- If your site sends a [Content Security Policy](../developer-guides/security.md), allow `https://esm.sh` in it or bundle Aurelia with your own script.
- If another script sets the value of the field, for example after a click, the preview doesn't notice. Have that script call `dispatchEvent(new Event('input'))` on the field. A script that changes the field in the field's own `input` listener doesn't need this call, which would loop until the browser stops it with an error.
- Leave the `<div>` outside the form. In a form, a button without `type="button"` is a submit button, and **Enter** in the field can trigger it instead of **Save**.
- To remove the preview while the page stays open, keep the application in a variable and stop it. This also removes the listeners. To show the preview again, start a new application in a new element.

```javascript
const app = new Aurelia().app({
  component: InvoicePreview,
  host: document.querySelector('#invoice-preview'),
});
app.start();

// Later:
app.stop(true);
```

## Next steps

- [Essentials: templates](../essentials/templates.md) shows what else a template can do.
- [Run Aurelia in the browser without a build step](browser-no-build.md) explains how to pin versions and add other Aurelia packages.
- [Enhance](../getting-to-know-aurelia/enhance.md) binds HTML that your server has already written. Aurelia treats that HTML as a template, so pass text from users as data instead of writing it into the template. By default, Aurelia stops a form inside the enhanced area from submitting if its `action` is missing or empty.
- When the page grows into an application, [create a project](quick-install-guide.md). Components there have the same classes and templates, in files of their own. In an HTML file, write `${account}` without the backslash.
