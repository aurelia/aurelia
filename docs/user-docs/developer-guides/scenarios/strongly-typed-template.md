# Strongly-typed Template

Many users may be familiar with libraries such as [FAST Element](https://fast.design/docs/1.x/fast-element/declaring-templates/) or [lit-html ](https://lit-html.polymer-project.org/). They want to know how to write strongly-typed templates with Aurelia.

In the following, we will see how to write a template as follows and introduce it to Aurelia.

```typescript
export const buttonTemplate = html<BootstrapButton>`
    <button class="btn btn-primary btn-${x => x.size} ${x => x.block ? 'btn-block' : ''}" ref="bsButtonTemplate">
        ${(x) => x.getName()}
    </button>
`;
```

To do this, we need two simple pieces of functionality so, create a `strongly-typed-template` file.

{% code title="strongly-typed-template.ts" %}
```typescript
type TemplateValue<T> = { [P in keyof T]: T[P] extends Function ? never : P }[keyof T] | ((val: T) => unknown);;

function parse(val: Function) {
    const variable = val.toString();
    const arrow = variable.indexOf("=>");
    const variableName = variable.substring(0, arrow).replace(/[()\s]/g, "");
    const regex = new RegExp(`(?<![\\w$.])${variableName}\\.`, "g");
    return variable
        .substring(arrow + 2)
        .trim()
        .replace(regex, "")
        // the result becomes part of the HTML, also inside of attributes
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;");
}

export const html = <TSource = any>(
    strings: TemplateStringsArray, // html text
    ...values: TemplateValue<TSource>[] // variables which they are functions.
) => {
    let html = "";
    for (let i = 0, ii = strings.length - 1; i < ii; ++i) {
        const currentString = strings[i];
        const value = values[i];
        html += currentString;
        if (typeof value === "function") {
            const parsed = parse(value);
            html += `\${${parsed}}`;
            continue;
        }
        html += `\${${String(value)}}`;
    }

    html += strings[strings.length - 1];
    return html;
}
```
{% endcode %}

The idea behind the code is really simple. First, we separate strings and variables parts inside `html` function.

string(s):

```html
<button class="btn btn-primary btn-lg" ref="atButtonTemplate">

</button>
```

variable(s):

```typescript
x => x.size

x => x.block ? 'btn-block' : ''

(x) => x.getName()
```

Then, for variable parts, we remove the lambda part (`VARIABLE => VARIABLE.`) by regex via `parse` function. Finally, an HTML is created according to the acceptable standards for the Aurelia template engine.

The generic parameter in this function is actually your **view-model**.

{% code title="bs-button-template.ts" %}
```typescript
import { html } from './strongly-typed-template';
import type { BootstrapButton } from './bs-button';

// BootstrapButton is my view-model
export const buttonTemplate = html<BootstrapButton>`
    <button class="btn btn-primary btn-${x => x.size} ${x => x.block ? 'btn-block' : ''}" ref="bsButtonTemplate">
        ${(x) => x.getName()}
    </button>
`;
```
{% endcode %}

Now, we have to introduce this strongly-typed template to Aurelia via `template` option.

{% code title="bs-button.ts" %}
```typescript
import { bindable, BindingMode, customElement } from "aurelia";
import { buttonTemplate } from "./bs-button-template";

@customElement({ name: "bs-button", template: buttonTemplate /* HERE */ })
export class BootstrapButton /* view-model */ {
    @bindable({ mode: BindingMode.toView }) public size: string;
    @bindable({ mode: BindingMode.toView }) public block: boolean;
    getName() {
        return "Primary Button";
    }
}
```
{% endcode %}
