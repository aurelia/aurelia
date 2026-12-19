# Testing Custom Attributes

A custom attribute doesn't have a template of its own. To test it, put it on an element in a fixture and check what happens to that element.

## Example Custom Attribute

The `color-square` attribute gives an HTML element a background color and sets its width and height to the same size.

{% code title="color-square.ts" %}
```typescript
import { resolve } from '@aurelia/kernel';
import { bindable, customAttribute } from 'aurelia';

@customAttribute('color-square')
export class ColorSquareCustomAttribute {
  @bindable color = 'red';
  @bindable size = '100px';

  private readonly element = resolve(HTMLElement);

  bound() {
    this.element.style.backgroundColor = this.color;
    this.element.style.width = this.size;
    this.element.style.height = this.size;
  }

  colorChanged(newColor: string) {
    this.element.style.backgroundColor = newColor;
  }

  sizeChanged(newSize: string) {
    this.element.style.width = newSize;
    this.element.style.height = newSize;
  }
}
```
{% endcode %}

By the time `bound()` runs, Aurelia has assigned the initial values. If the caller supplies neither a color nor a size, the element is a red square, 100 pixels on each side. The change callbacks handle later updates.

## Testing the Custom Attribute

### Test Setup

Use the [Jest and DOM setup](./README.md) and save the spec next to `color-square.ts`. The third argument to `createFixture` registers the attribute for use in the template.

### Writing Tests

Check the defaults first. Then bind both properties and change them one at a time on the component that uses the attribute.

{% code title="color-square.spec.ts" %}
```typescript
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';
import { ColorSquareCustomAttribute } from './color-square';

describe('ColorSquareCustomAttribute', () => {
  it('applies the default color and size', async () => {
    const fixture = createFixture(
      '<div color-square></div>',
      class App {},
      [ColorSquareCustomAttribute],
    );

    try {
      await fixture.startPromise;
      const square = fixture.getBy('div');

      expect(square.style.backgroundColor).toBe('red');
      expect(square.style.width).toBe('100px');
      expect(square.style.height).toBe('100px');
    } finally {
      await fixture.stop(true);
    }
  });

  it('updates the square when the bound color and size change', async () => {
    const fixture = createFixture(
      '<div color-square="color.bind: fill; size.bind: side"></div>',
      class App {
        fill = 'blue';
        side = '150px';
      },
      [ColorSquareCustomAttribute],
    );

    try {
      await fixture.startPromise;
      const square = fixture.getBy('div');

      expect(square.style.backgroundColor).toBe('blue');
      expect(square.style.width).toBe('150px');
      expect(square.style.height).toBe('150px');

      fixture.component.fill = 'green';
      await tasksSettled();
      expect(square.style.backgroundColor).toBe('green');
      expect(square.style.width).toBe('150px');

      fixture.component.side = '80px';
      await tasksSettled();
      expect(square.style.width).toBe('80px');
      expect(square.style.height).toBe('80px');
      expect(square.style.backgroundColor).toBe('green');
    } finally {
      await fixture.stop(true);
    }
  });
});
```
{% endcode %}

### Testing Approach

Change `fill` on `fixture.component` and let Aurelia call `colorChanged`. After `tasksSettled()`, read the style on the same element. Calling the callback yourself would let the test pass even if the binding stopped updating the attribute.

## Conclusion

To see what the second test catches, temporarily rename `colorChanged` to `applyColor`. The square still starts out blue, but the assertion that it turns green fails.
