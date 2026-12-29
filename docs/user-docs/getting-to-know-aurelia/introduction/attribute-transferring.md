---
description: Forward bindings from a custom element to its inner template using Aurelia's spread operators.
---

# Attribute Transferring (Spread Attributes)

Attribute transferring lets a custom element pass bindings it receives down to elements inside its own template. It keeps component APIs small while still exposing the flexibility callers need.

As an application grows, the components inside it also grow. Something that starts simple like the following component

```typescript
export class FormInput {
  @bindable label
  @bindable value
}
```

with the template

```html
<label>${label}
  <input value.bind="value">
</label>
```
can quickly grow out of hand with a number of needs for configuration: aria, type, min, max, pattern, tooltip, validation etc...

After a while, the `FormInput` component above will become more and more like a relayer that simply passes bindings through. The number of `@bindable` properties increases and maintenance becomes tedious:

```typescript
export class FormInput {
  @bindable label
  @bindable value
  @bindable type
  @bindable tooltip
  @bindable arias
  @bindable etc
}
```

And the usage of such element may look like this

```html
<form-input
  label.bind="label"
  value.bind="message"
  tooltip="Did you know Aurelia syntax comes from an idea of an Angular community member? We greatly appreciate Angular and its community for this."
  validation.bind="...">
```

to be repeated like this inside:

```html
<label>${label}
  <input value.bind tooltip.bind validation.bind min.bind max.bind>
</label>
```

Coordinating all of those bindings isn't difficult, just repetitive. Attribute transferring, conceptually similar to JavaScript spread syntax, reduces the template to:

```html
<label>${label}
  <input ...$attrs>
</label>
```

This moves the bindings declared on `<form-input>` onto the `<input>` element inside the component.

## Aurelia Spread Operators Overview

Aurelia provides several spread operators for different use cases:

| Operator | Purpose | Example |
|----------|---------|---------|
| `...$attrs` | Spread captured attributes from parent element | `<input ...$attrs>` |
| `...$bindables` | Spread object properties to bindable properties | `<my-component ...$bindables="user">` |
| `...expression` | Shorthand for bindable spreading | `<my-component ...user>` |

Each operator serves a specific purpose in component composition and data flow.

## Usage

To transfer attributes and bindings from a custom element, there are two steps:

- Set `capture` to `true` on a custom element via `@customElement` decorator:

```typescript
@customElement({
  ...,
  capture: true
})
```

This tells the template compiler to capture bindings and attributes (with some exceptions) for later reuse.

- Spread the captured attributes onto an element:

```html
<input ...$attrs>
```

{% hint style="warning" %}
Avoid chaining attribute transfer across many component layers. Deep “prop drilling” is difficult to follow and can become a maintenance burden. Keep transfers to at most one or two levels.
{% endhint %}


## How it works

### What attributes are captured

Everything except template controller and custom element bindables are captured. For the following example:

View model:
```typescript
export class FormInput {
  @bindable label
}
```

Usage:
```html
<form-input if.bind="needsComment" label.bind="label" value.bind="extraComment" class="form-control" style="background: var(--theme-purple)" tooltip="Hello, ${tooltip}">
```

What are captured:
  - `value.bind="extraComment"`
  - `class="form-control"`
  - `style="background: var(--theme-purple)"`
  - `tooltip="Hello, ${tooltip}"`
What are not captured:
  - `if.bind="needsComment"` (`if` is a template controller)
  - `label.bind="label"` (`label` is a bindable property)

### How will attributes be applied in ...$attrs

Attributes that are spread onto an element will be compiled as if it was declared on that element.

This means `.bind` command will work as expected when it's transferred from some element onto some element that uses `.two-way` for `.bind`.

It also means that spreading onto a custom element will also work: if a captured attribute is targeting a bindable property of the applied custom element. An example:

```html
app.html
<input-field value.bind="message">

input-field.html
<my-input ...$attrs>
```

if `value` is a bindable property of `my-input`, the end result will be a binding that connects the `message` property of the corresponding `app.html` view model with `<my-input>` view model `value` property. Binding mode is also preserved like normal attributes.

## Advanced Spread Patterns

### Mixed Binding Patterns

You can combine multiple spread operators and explicit bindings on the same element:

```html
<!-- Spread bindables, then attributes, then explicit bindings -->
<input-field ...user ...$attrs id.bind="fieldId" class="form-control">
```

**Binding Priority (last wins):**
1. `...$bindables` / `...expression`, and explicit bindings to bindable properties, in the order they are written
2. `...$attrs`, and all other explicit bindings, in the order they are written

So on a custom element, a transferred binding wins over an explicit binding to the same bindable property. A plain attribute such as `value="text"` is set before all bindings, so a binding to the same property wins.

Note: According to the existing documentation, `...$attrs` will always result in bindings after `...$bindables`/`$bindables.spread`/`...expression`, regardless of their order in the template.

```html
<!-- The explicit value.bind will override any value from spreading -->
<input ...$attrs value.bind="explicitValue">
```

### Complex Member Access

`...$bindables="..."` supports complex expressions. The shorthand `...expression` is part of an attribute name. HTML converts it to lowercase and ends it at a space, so use it only for lowercase expressions without spaces:

```html
<!-- Deep property access -->
<user-card ...user.profile.details>
<user-card ...user.addresses[0]>

<!-- Method calls and computed properties -->
<user-card ...$bindables="user.getDetails()">
<user-card ...$bindables="user.details | processUser">

<!-- For complex expressions, use the full syntax -->
<user-card ...$bindables="user.addresses.find(addr => addr.primary)">
```

### Conditional Spreading

You can conditionally spread attributes based on expressions:

```html
<!-- Only spread if user exists -->
<user-card ...$bindables="user || {}">

<!-- Spread different objects based on condition -->
<user-card ...$bindables="isAdmin ? adminUser : regularUser">

<!-- Combine with template controllers -->
<user-card if.bind="user" ...user>
```

## Automatic Expression Inference

Aurelia can automatically infer property names in certain binding scenarios:

### Shorthand Binding Syntax

```html
<!-- These are equivalent -->
<input value.bind="value">
<input value.bind>  <!-- Auto-infers 'value' property -->

<!-- Works with different binding commands -->
<input value.two-way="value">
<input value.two-way>  <!-- Auto-infers 'value' property -->

<!-- Attribute binding -->
<div textcontent.bind="textcontent">
<div textcontent.bind>  <!-- Auto-infers 'textcontent' property -->

<!-- Custom attributes -->
<div tooltip.bind="tooltip">
<div tooltip.bind>  <!-- Auto-infers 'tooltip' property -->
```

### Inference Rules

- The property name is the camelCase form of the attribute name
- Only works with simple property access (no expressions)
- Works with `.bind`, `.two-way`, `.to-view`, `.from-view`, `.one-time`, and `.attr`, but not with `.class`, `.style`, or `.trigger`
- HTML converts attribute names to lowercase: `first-name.bind` infers `firstName`, but `firstName.bind` infers `firstname`

## Performance Considerations

### Binding Creation Optimization

Spread operators include several performance optimizations:

```typescript
// Aurelia optimizes repeated spread operations
class UserCard {
  @bindable user = { name: 'John', age: 30 };
  
  updateUser() {
    // If the same object reference is returned, bindings aren't recreated
    this.user = this.user; // No rebinding
    
    // The same bindings now read from the new object
    this.user = { ...this.user, age: 31 }; // Rebinding occurs
  }
}
```

### One-time Change Detection

Spread operations are optimized to prevent unnecessary binding updates:

```html
<!-- Bindings are created once and reused when possible -->
<user-card ...user>
```

### Memory Usage Guidelines

- Spreading an object creates one binding for each bindable property of the component whose name is also a key of the object
- Other properties of the object create no bindings, so a large object costs no more than a small one
- Consider using specific bindable properties for frequently changing data
- Use spreading primarily for configuration and setup data

## Error Handling & Edge Cases

### Null and Undefined Handling

Spread operators handle null and undefined values gracefully:

```html
<!-- Safe spreading - handles null/undefined gracefully -->
<user-card ...user>           <!-- Safe even if user is null/undefined -->
<user-card ...$bindables="user || {}">  <!-- Explicit fallback -->

<!-- Member access on null/undefined -->
<user-card ...user?.profile>  <!-- Safe with optional chaining -->
```

### Invalid Expressions

```html
<!-- These will be handled gracefully -->
<user-card ...undefined>      <!-- No bindings created -->
<user-card ...nonExistentVar> <!-- No bindings created -->
<user-card ...user.invalid>   <!-- No bindings created -->
```

### Type Safety with TypeScript

By default, TypeScript does not check templates. At runtime, only the bindable properties of the component are bound:

```typescript
interface User {
  name: string;
  email: string;
  age: number;
}

export class UserCard {
  @bindable name: string;
  @bindable email: string;
  // age is not a bindable, so it won't be bound even if present in the object
}

const user: User = { name: 'John', email: 'john@example.com', age: 30 };
```

```html
<!-- Only name and email will be bound based on component's @bindable properties -->
<user-card ...user>
```

## Advanced Capture Patterns

### Capture Filtering

Filter which attributes are captured using a function:

```typescript
import { customElement } from 'aurelia';

@customElement({
  name: 'secure-input',
  template: '<input ...$attrs>',
  capture: attr => !attr.startsWith('on') // Exclude inline handlers such as onclick. For click.trigger, attr is 'click'
})
export class SecureInput {}
```

```typescript
import { bindable, BindingMode, customElement } from 'aurelia';

@customElement({
  name: 'styled-input',
  template: '<input value.bind="value" ...$attrs>',
  capture: attr => ['class', 'style', 'disabled'].includes(attr) // Only style-related
})
export class StyledInput {
  @bindable({ mode: BindingMode.twoWay }) value: string;
}
```

### Multi-level Capture Guidelines

```html
<!-- Level 1: App uses form-group -->
<form-group title="User Info" value.bind="email"></form-group>

<!-- Level 2: the template of form-group uses input-field -->
<input-field label="Email" ...$attrs></input-field>

<!-- Level 3: the template of input-field uses input -->
<input ...$attrs>
```

{% hint style="warning" %}
**Best Practice**: Limit capture levels to 2-3 maximum to maintain code clarity and avoid prop-drilling anti-patterns.
{% endhint %}

### Template Controller Compatibility

Spread operators work with template controllers:

```html
<!-- Template controllers are not captured -->
<input-field if.bind="showField" ...$bindables="fieldProps">

<!-- Multiple template controllers -->
<input-field if.bind="showField" repeat.for="field of fields" ...field>
```

## Integration Examples

### Component Composition

```typescript
import { bindable, BindingMode, customElement } from 'aurelia';

// Base input component
export class BaseInput {
  @bindable({ mode: BindingMode.twoWay }) value: string;
  @bindable type: string;
  @bindable placeholder: string;
  @bindable disabled: boolean;
}

// Specialized email input
@customElement({
  name: 'email-input',
  template: '<base-input type="email" ...$attrs>',
  capture: true
})
export class EmailInput {}

// Form field wrapper
@customElement({
  name: 'form-field',
  template: `
    <div class="form-field">
      <label if.bind="label">\${label}</label>
      <div class="input-wrapper">
        <au-slot name="input">
          <input ...$attrs>
        </au-slot>
      </div>
      <div class="error" if.bind="error">\${error}</div>
    </div>
  `,
  capture: true
})
export class FormField {
  @bindable label: string;
  @bindable error: string;
}
```

Usage:
```html
<!-- Complex composition -->
<form-field label="Email Address" error.bind="emailError">
  <email-input au-slot="input" value.bind="email" placeholder="Enter email">
</form-field>
```

### Working with Third-party Components

```typescript
import { customElement } from 'aurelia';

// Wrapper for third-party component
@customElement({
  name: 'material-input',
  template: '<mat-input ...$attrs>',
  capture: attr => !attr.startsWith('au-') // Exclude Aurelia-specific attributes
})
export class MaterialInput {}
```

### Dynamic Component Creation

```typescript
import { bindable } from 'aurelia';

export class DynamicForm {
  @bindable fieldConfigs: FieldConfig[];
  
  createField(config: FieldConfig) {
    return {
      component: config.component,
      props: config.props
    };
  }
}
```

```html
<div repeat.for="config of fieldConfigs">
  <au-compose
    component.bind="config.component"
    model.bind="config.props">
  </au-compose>
</div>
```

`<au-compose>` passes the model to the `activate(model)` method of the component, not to its bindable properties. To set a bindable property, bind it on `<au-compose>`, as in `label.bind="config.props.label"`.

## Common Patterns and Best Practices

### 1. Configuration Objects

```typescript
// Good: Use spreading for configuration
interface ButtonConfig {
  variant: 'primary' | 'secondary';
  size: 'small' | 'medium' | 'large';
  icon?: string;
}

const submitConfig: ButtonConfig = {
  variant: 'primary',
  size: 'medium',
  icon: 'save'
};
```

```html
<custom-button ...$bindables="submitConfig">Submit</custom-button>
```

### 2. Conditional Properties

```typescript
// Good: Build objects conditionally
const inputProps = {
  value: userInput,
  ...(isRequired && { required: true }),
  ...(hasError && { ariaInvalid: true }),
  ...(isDisabled && { disabled: true })
};
```

```html
<my-input ...$bindables="inputProps">
```

If the object can change later, give every key a value, as in `disabled: isDisabled`. If a key is missing in the new object, the component keeps the last value.

### 3. Proxy Objects for Transformation

```typescript
// Good: Transform data before spreading
const transformedUser = {
  displayName: user.fullName,
  email: user.contactInfo.email,
  isActive: user.status === 'active'
};
```

```html
<user-card ...$bindables="transformedUser">
```

### 4. Default Values with Spreading

```typescript
// Good: Provide defaults
const defaultFieldProps = {
  size: 'medium',
  variant: 'outline'
};

const fieldProps = {
  ...defaultFieldProps,
  ...customProps
};
```

```html
<form-field ...$bindables="fieldProps">
```

This comprehensive documentation now covers all the advanced patterns and edge cases developers might encounter when working with Aurelia's spread operators.
