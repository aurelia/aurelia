# Ionic

If the example doesn't seem obvious, the following prerequisite reads are recommended:

{% content-ref url="../../../developer-guides/scenarios/extending-templating-syntax.md" %}
[extending-templating-syntax.md](../../../developer-guides/scenarios/extending-templating-syntax.md)
{% endcontent-ref %}

* [extending templating syntax](../../../developer-guides/scenarios/extending-templating-syntax.md)

The following is a code example of how to teach Aurelia to work seamlessly with [Ionic Framework](https://ionicframework.com/):

```typescript
import { IAttrMapper, IContainer, NodeObserverLocator, type IRegistry } from 'aurelia';

export class IonicFramework implements IRegistry {
    register(container: IContainer) {
        const attrMapper = container.get(IAttrMapper);
        const nodeObserverLocator = container.get(NodeObserverLocator);
        attrMapper.useTwoWay((el, property) => {
            if (el.tagName === 'ION-CHECKBOX' ||
                el.tagName === 'ION-TOGGLE'
            ) {
                return property === 'checked';
            }

            return property === 'value' && [
                'ION-INPUT',
                'ION-TEXTAREA',
                'ION-SELECT',
                'ION-RADIO-GROUP',
                'ION-RANGE',
                'ION-SEARCHBAR',
                'ION-SEGMENT',
                'ION-DATETIME',
                'ION-ACCORDION-GROUP',
                'ION-INPUT-OTP',
                'ION-PICKER-COLUMN'
            ].includes(el.tagName);
        });
        const valuePropertyConfig = { events: ['ionInput', 'ionChange'] };
        nodeObserverLocator.useConfig({
            'ION-INPUT': {
                value: valuePropertyConfig
            },
            'ION-TEXTAREA': {
                value: valuePropertyConfig
            },
            'ION-SELECT': {
                value: valuePropertyConfig
            },
            'ION-RADIO-GROUP': {
                value: valuePropertyConfig
            },
            'ION-RANGE': {
                value: valuePropertyConfig
            },
            'ION-SEARCHBAR': {
                value: valuePropertyConfig
            },
            'ION-SEGMENT': {
                value: valuePropertyConfig
            },
            'ION-DATETIME': {
                value: valuePropertyConfig
            },
            'ION-ACCORDION-GROUP': {
                value: valuePropertyConfig
            },
            'ION-INPUT-OTP': {
                value: valuePropertyConfig
            },
            'ION-PICKER-COLUMN': {
                value: valuePropertyConfig
            },
            'ION-TOGGLE': {
                checked: valuePropertyConfig
            },
            'ION-CHECKBOX': {
                checked: valuePropertyConfig
            }
        });
        return container;
    }
}
```

Register an instance of `IonicFramework` when the application starts, **usually** in `main.ts`:

```typescript
import Aurelia from 'aurelia';
import { IonicFramework } from './ionic-framework';
import { MyApp } from './my-app';

Aurelia
  .register(new IonicFramework())
  .app(MyApp)
  .start();
```

The `new` **matters**: `register` is a method of the instance, so `register(IonicFramework)` configures nothing. Please look at the [FAST Integration](ms-fast.md) for a way without a class.
