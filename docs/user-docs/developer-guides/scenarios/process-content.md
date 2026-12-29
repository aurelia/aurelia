---
description: >-
  Learn how to manipulate the DOM from the usage-side of a custom element using the processContent hook.
---

# The 'processContent' hook

Use `processContent` to read or transform the markup a caller supplies to a custom element. The hook receives the host element, not the component's own template.

For example, this panel reads a label from a child and uses it in its own template:

```html
<x-panel title.bind="heading">
  <span au-slot="value" data-label="Status">${status}</span>
</x-panel>
```

```typescript
import { resolve } from '@aurelia/kernel';
import { bindable, customElement } from '@aurelia/runtime-html';
import { IInstruction, type HydrateElementInstruction } from '@aurelia/template-compiler';

@customElement({
  name: 'x-panel',
  template: '<p>${title} ${label}<au-slot name="value"></au-slot></p>',
  processContent(node, _platform, data) {
    data.label = node.firstElementChild?.getAttribute('data-label');
    return false;
  }
})
export class Panel {
  @bindable title = '';
  readonly label = (resolve(IInstruction) as HydrateElementInstruction).data.label;
}
```

**Only an explicit `false` skips automatic compilation and projection of the supplied children.** Aurelia still processes `title.bind` and renders the panel's own template. If `heading` is `'Order'`, the paragraph reads “Order Status”. Aurelia doesn't evaluate `${status}` or project the span into the slot.

If the hook leaves the span in place, what happens to it depends on the host:

- On a regular host, the span can remain inside `<x-panel>` as uncompiled markup. Remove it in the hook if you only need its data.
- With `containerless` on the definition or on `<x-panel>`, Aurelia removes the host along with any children left inside it.

**Return `true` or nothing** to let Aurelia process the remaining markup normally. In the example above, the span then goes into the `value` slot and `${status}` is evaluated, even with `containerless`.

The hook's second argument provides platform APIs. The third, `data`, passes values to the component through its hydration instruction. For a registered class, `this` in the hook refers to the class, not an instance.

You can pass a standalone function to `@customElement` or use a static method named `processContent`:

```typescript
import { customElement } from '@aurelia/runtime-html';

// Use a standalone function
function processContent(node: HTMLElement) { }
@customElement({ name: 'my-element', processContent })
export class MyElement { }

// ... or use a static method named 'processContent' (convention)
@customElement({ name: 'other-element' })
export class OtherElement {
  static processContent(node: HTMLElement) { }
}
```

You can also use `@processContent` on the class or on a static method:

```typescript
import { customElement, processContent } from '@aurelia/runtime-html';

function processChildren(node: HTMLElement) { }
@customElement('my-element')
@processContent(processChildren)
export class MyElement { }

@customElement('other-element')
export class OtherElement {
  @processContent()
  static processChildren(node: HTMLElement) { }
}
```

The tabs control below needs Aurelia to compile the bindings the hook creates. Its template has a slot for the headers and one for the content:

```html
<!--tabs.html-->
<div class="header">
  <au-slot name="header"></au-slot>
</div>
<div class="content">
  <au-slot name="content"></au-slot>
</div>
```

The markup has 2 slots for the header and content projection.
While using the `tabs` custom element we want to have the following markup.

{% hint style="info" %}
See [Aurelia slots](../../components/shadow-dom-and-slots.md#au-slot) for how `au-slot` matches content to a named slot.
{% endhint %}

```html
<!--app.html-->
<import from="./tabs"></import>

<tabs>
  <tab header="Tab one">
    <span>content for first tab.</span>
  </tab>
  <tab header="Tab two">
    <span>content for second tab.</span>
  </tab>
  <tab header="Tab three">
    <span>content for third tab.</span>
  </tab>
</tabs>
```

There is no `tab` component. The hook replaces each `<tab>` with a header button and a content panel. It returns nothing so Aurelia can compile the new `click.trigger` and `if.bind` expressions and project both templates.

{% hint style="info" %}
Note the use of `$host` scope reference that is used when generating markup that will be projected into the slot. Host is required to access the `activeTabId` property and the `showTab` function of the `Tabs` custom element that is _hosting_ the projected markup. More details available at [Slotted content](../../components/shadow-dom-and-slots.md#binding-scope).
{% endhint %}

```typescript
// tabs.ts
import { bindable, processContent } from '@aurelia/runtime-html';
import type { IDomPlatform } from '@aurelia/template-compiler';

export class Tabs {

  @processContent()
  public static processTabs(el: HTMLElement, p: IDomPlatform): void {
    // At first we prepare two templates that will provide the projections to the `header` and `content` slot respectively.
    const headerTemplate = p.document.createElement('template');
    headerTemplate.setAttribute('au-slot', 'header');
    const contentTemplate = p.document.createElement('template');
    contentTemplate.setAttribute('au-slot', 'content');

    // Read the caller’s <tab> elements before replacing them.
    const tabs = Array.from(el.querySelectorAll('tab'));
    for (let i = 0; i < tabs.length; i++) {
      const tab = tabs[i];

      // Add header.
      const header = p.document.createElement('button');
      // Add a class binding to mark the active tab.
      header.setAttribute('class.bind', `$host.activeTabId=='${i}'?'active':''`);
      // Activate the tab when its header is clicked.
      header.setAttribute('click.trigger', `$host.showTab('${i}')`);
      header.appendChild(p.document.createTextNode(tab.getAttribute('header') ?? ''));
      headerTemplate.content.appendChild(header);

      // Add content.
      const content = p.document.createElement('div');
      // Show the content if the tab is activated.
      content.setAttribute('if.bind', `$host.activeTabId=='${i}'`);
      content.append(...Array.from(tab.childNodes));
      contentTemplate.content.appendChild(content);

      el.removeChild(tab);
    }
    // Set the first tab as the initial active tab.
    el.setAttribute('active-tab-id', '0');

    el.append(headerTemplate, contentTemplate);
  }

  @bindable public activeTabId!: string;
  public showTab(tabId: string) {
    this.activeTabId = tabId;
  }
}
```

<!-- TODO add a live example later after a new dev version is released post merge of #1068. -->

**Projecting into the default slot**

For a custom element without Shadow DOM, children without an `au-slot` attribute go to the [default slot](../../components/shadow-dom-and-slots.md#basic-templating-usage) automatically. You don't need a hook to wrap them. If a hook transforms those children, return `true` or nothing to keep that projection.
