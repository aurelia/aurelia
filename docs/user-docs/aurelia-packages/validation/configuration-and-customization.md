# Configuration and Customization

Aurelia's validation system is highly customizable, allowing you to configure validation behavior, replace core components, and customize how validation integrates with your application. This guide covers all available configuration options.

## Overview

The validation system provides two levels of configuration:

1. **Core Validation Configuration** (`ValidationConfiguration`) - Configure the core validation engine
2. **HTML Integration Configuration** (`ValidationHtmlConfiguration`) - Configure how validation integrates with HTML/UI

## Basic Configuration

### Using Default Configuration

The simplest way to register validation is with the default configuration:

```typescript
import Aurelia from 'aurelia';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';
import { MyApp } from './my-app';

Aurelia
  .register(ValidationHtmlConfiguration)
  .app(MyApp)
  .start();
```

### Customizing Configuration

Use the `.customize()` method to modify configuration options:

```typescript
import Aurelia from 'aurelia';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';
import { ValidationTrigger } from '@aurelia/validation-html';
import { MyApp } from './my-app';

Aurelia
  .register(
    ValidationHtmlConfiguration.customize((options) => {
      // Change when validation triggers
      options.DefaultTrigger = ValidationTrigger.change;

      // Disable the validation-errors custom attribute
      options.UseSubscriberCustomAttribute = false;

      // Use a custom error container template
      options.SubscriberCustomElementTemplate = `
        <slot></slot>
        <div class="custom-error-container" repeat.for="error of errors">
          <span class="error-icon">⚠</span>
          <span class="error-text">\${error.result.message}</span>
        </div>
      `;
    })
  )
  .app(MyApp)
  .start();
```

## HTML Configuration Options

Most of the examples below only show the call to `customize()`. It registers nothing by itself, so pass its result to `Aurelia.register()` as shown above.


### DefaultTrigger

Controls when validation automatically runs for inputs using the `& validate` binding behavior.

**Type:** `ValidationTrigger` enum

**Default:** `ValidationTrigger.focusout`

**Available Triggers:**
- `ValidationTrigger.blur` - Validate when input loses focus
- `ValidationTrigger.focusout` - Validate when input or any descendant loses focus
- `ValidationTrigger.change` - Validate immediately on every change
- `ValidationTrigger.changeOrBlur` - Validate an edited field on blur and on each change after its first validation
- `ValidationTrigger.changeOrFocusout` - Validate an edited field on focusout and on each change after its first validation
- `ValidationTrigger.manual` - Only validate when explicitly called

**Example:**

```typescript
ValidationHtmlConfiguration.customize((options) => {
  // Validate immediately on every keystroke
  options.DefaultTrigger = ValidationTrigger.change;
});
```

You can also override the trigger per-binding in your templates:

```html
<!-- Use change trigger for this specific input -->
<input type="text" value.bind="username & validate:'change'">

<!-- Use manual trigger - only validate when controller.validate() is called -->
<input type="text" value.bind="email & validate:'manual'">
```

### UseSubscriberCustomAttribute

Controls whether the `validation-errors` custom attribute is registered.

**Type:** `boolean`

**Default:** `true`

**When to disable:**
Set to `false` if you don't need the `validation-errors` attribute (e.g., if you're using a custom error presentation strategy).

**Example:**

```typescript
ValidationHtmlConfiguration.customize((options) => {
  // Disable validation-errors attribute
  options.UseSubscriberCustomAttribute = false;
});
```

### SubscriberCustomElementTemplate

Customizes the template used for the validation container custom element.

**Type:** `string`

**Default:**
```html
<slot></slot>
<slot name='secondary'>
  <span repeat.for="error of errors">
    ${error.result.message}
  </span>
</slot>
```

**Usage:**

```typescript
ValidationHtmlConfiguration.customize((options) => {
  options.SubscriberCustomElementTemplate = `
    <slot></slot>
    <div class="error-message" repeat.for="error of errors">
      <i class="icon-warning">⚠</i>
      <span>\${error.result.message}</span>
    </div>
  `;
});
```

**Template Context:**
The container uses Shadow DOM, so your global CSS doesn't apply to the elements of this template. Put their styles into a `<style>` element in the template. The template needs a `<slot></slot>` for the inputs inside the container, and has access to an `errors` array containing the failed validation results. Each item has the following structure:
```typescript
{
  result: ValidationResult  // Contains: valid, message, propertyName, object, rule, etc.
  targets: Element[]        // The elements this result applies to
}
```

### ValidationControllerFactoryType

Specifies the factory class used to create validation controller instances.

**Type:** `Class<IFactory<Constructable<IValidationController>>>`

**Default:** `ValidationControllerFactory`

**When to customize:**
Create a custom factory if you need to modify how validation controllers are instantiated or add custom behavior to all controllers.

**Example:**

```typescript
import { IFactory, Constructable, IContainer, Key } from '@aurelia/kernel';
import { IValidationController, ValidationController, ValidationHtmlConfiguration } from '@aurelia/validation-html';

export class CustomValidationControllerFactory implements IFactory<Constructable<IValidationController>> {
  public Type: Constructable<IValidationController> = undefined!;

  public registerTransformer(): boolean {
    return false;
  }

  public construct(container: IContainer, dynamicDependencies?: Key[]): IValidationController {
    const controller = container.invoke(ValidationController, dynamicDependencies);

    // Add custom initialization
    console.log('Custom validation controller created');

    return controller;
  }
}

// Register the custom factory
ValidationHtmlConfiguration.customize((options) => {
  options.ValidationControllerFactoryType = CustomValidationControllerFactory;
});
```

## Core Validation Options

These options configure the core validation engine and can be set using `ValidationConfiguration` or through `ValidationHtmlConfiguration`.

### ValidatorType

Specifies the validator implementation to use.

**Type:** `Class<IValidator>`

**Default:** `StandardValidator`

**When to customize:**
Create a custom validator if you need to modify core validation behavior or add custom validation processing logic.

**Example:**

```typescript
import { IValidator, StandardValidator, ValidateInstruction, ValidationResult } from '@aurelia/validation';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';

export class CustomValidator extends StandardValidator {
  public async validate(instruction: ValidateInstruction): Promise<ValidationResult[]> {
    console.log('Custom validation starting...');
    const results = await super.validate(instruction);
    console.log('Custom validation completed with', results.length, 'results');
    return results;
  }
}

ValidationHtmlConfiguration.customize((options) => {
  options.ValidatorType = CustomValidator;
});
```

### MessageProviderType

Specifies the message provider implementation for validation error messages.

**Type:** `Class<IValidationMessageProvider>`

**Default:** `ValidationMessageProvider`

**When to customize:**
Replace the message provider to customize how validation messages are parsed, interpolated, or retrieved.

**Example:**

```typescript
import {
  IValidationMessageProvider,
  ValidationMessageProvider,
  IValidationRule
} from '@aurelia/validation';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';
import { Interpolation, PrimitiveLiteralExpression } from '@aurelia/expression-parser';

export class CustomMessageProvider extends ValidationMessageProvider {
  public getMessage(rule: IValidationRule): Interpolation | PrimitiveLiteralExpression {
    // Add custom logic for message retrieval
    const message = super.getMessage(rule);

    // You could modify messages, add prefixes, etc.
    console.log('Getting message for rule:', rule);

    return message;
  }
}

ValidationHtmlConfiguration.customize((options) => {
  options.MessageProviderType = CustomMessageProvider;
});
```

### CustomMessages

Provides custom messages for validation rules, either globally or for specific rules.

**Type:** `ICustomMessage[]`

**Default:** `[]`

**Structure:**
```typescript
interface ICustomMessage {
  rule: Class<IValidationRule>;    // Rule class (e.g., RequiredRule, RegexRule)
  aliases: ValidationRuleAlias[];  // The rule's message keys (e.g., 'required', 'email') and their message templates
}
```

**Example:**

```typescript
import { BaseValidationRule, LengthRule, RegexRule, RequiredRule } from '@aurelia/validation';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';

ValidationHtmlConfiguration.customize((options) => {
  options.CustomMessages = [
    // Override default "required" message
    {
      rule: RequiredRule,
      aliases: [{ name: 'required', defaultMessage: 'This field cannot be empty.' }]
    },

    // Override email validation message
    {
      rule: RegexRule,
      aliases: [{ name: 'email', defaultMessage: 'Please provide a valid email address.' }]
    },

    // Custom message for specific messageKey
    {
      rule: LengthRule,
      aliases: [{ name: 'minLength', defaultMessage: '${$displayName} needs at least ${$rule.length} characters.' }]
    },

    // Global fallback message, for rules without a message of their own
    {
      rule: BaseValidationRule,
      aliases: [{ name: undefined!, defaultMessage: 'The value you entered is not valid.' }]
    }
  ];
});
```

Messages can use interpolation:
- `${$displayName}` - The display name of the property
- `${$value}` - The current value
- `${$object}` - The object being validated
- `${$rule.propertyName}` - Access rule properties (e.g., `${$rule.min}`, `${$rule.max}`)

### HydratorType

Specifies the hydrator implementation for deserializing validation rules from data (e.g., JSON from a server).

**Type:** `Class<IValidationExpressionHydrator>`

**Default:** `ModelValidationExpressionHydrator`

**When to customize:**
Replace the hydrator if you need to support a different rule serialization format or add support for custom rule types in model-based validation.

**Example:**

```typescript
import {
  ModelValidationExpressionHydrator,
  IValidationRule,
  IValidationRules
} from '@aurelia/validation';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';
import { CustomRule } from './custom-rule';

export class CustomHydrator extends ModelValidationExpressionHydrator {
  protected hydrateRule(ruleName: string, ruleConfig: any): IValidationRule {
    // Handle custom rule types
    switch (ruleName) {
      case 'customRule':
        return new CustomRule(ruleConfig.customProperty);
      default:
        return super.hydrateRule(ruleName, ruleConfig);
    }
  }
}

ValidationHtmlConfiguration.customize((options) => {
  options.HydratorType = CustomHydrator;
});
```

## Complete Configuration Example

Here's a comprehensive example showing multiple customization options:

```typescript
import Aurelia from 'aurelia';
import { LengthRule, RangeRule, RegexRule, RequiredRule } from '@aurelia/validation';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';
import { ValidationTrigger } from '@aurelia/validation-html';
import { MyApp } from './my-app';

Aurelia
  .register(
    ValidationHtmlConfiguration.customize((options) => {
      // HTML-specific options
      options.DefaultTrigger = ValidationTrigger.changeOrFocusout;
      options.UseSubscriberCustomAttribute = true;
      options.SubscriberCustomElementTemplate = `
        <style>
          .alert-danger { color: #b00020; }
        </style>
        <slot></slot>
        <div class="alert alert-danger" repeat.for="error of errors">
          \${error.result.message}
        </div>
      `;

      // Core validation options
      options.CustomMessages = [
        {
          rule: RequiredRule,
          aliases: [{ name: 'required', defaultMessage: '⚠ ${$displayName} is required.' }]
        },
        {
          rule: RegexRule,
          aliases: [{ name: 'email', defaultMessage: '📧 Please enter a valid email address.' }]
        },
        {
          rule: LengthRule,
          aliases: [
            { name: 'minLength', defaultMessage: '${$displayName} must have at least ${$rule.length} characters.' },
            { name: 'maxLength', defaultMessage: '${$displayName} cannot exceed ${$rule.length} characters.' }
          ]
        },
        {
          rule: RangeRule,
          aliases: [{ name: 'range', defaultMessage: '${$displayName} must be between ${$rule.min} and ${$rule.max}.' }]
        }
      ];

      // Use custom implementations if needed
      // options.ValidatorType = CustomValidator;
      // options.MessageProviderType = CustomMessageProvider;
      // options.HydratorType = CustomHydrator;
      // options.ValidationControllerFactoryType = CustomValidationControllerFactory;
    })
  )
  .app(MyApp)
  .start();
```

## Per-Component Customization

You can also customize validation on a per-component basis by manually registering validation rules with custom settings:

```typescript
import { newInstanceForScope, resolve } from '@aurelia/kernel';
import { IValidationRules } from '@aurelia/validation';
import { IValidationController } from '@aurelia/validation-html';

export class MyForm {
  private validationController = resolve(newInstanceForScope(IValidationController));
  private validationRules = resolve(IValidationRules);

  public username: string = '';

  public constructor() {
    this.validationRules
      .on(this)
      .ensure('username')
      .required()
      .withMessage('Username cannot be empty!') // Custom message for this rule
      .minLength(3)
      .withMessage('Username too short - need at least 3 characters.');
  }
}
```

## See Also

- [Registering the Plugin](registering-the-plugin.md) - Basic plugin registration
- [Model-Based Validation](model-based-validation.md) - Using the hydrator for JSON rules
- [Validation Controller](validation-controller.md) - Working with validation controllers
- [Displaying Errors](displaying-errors.md) - Customizing error presentation
