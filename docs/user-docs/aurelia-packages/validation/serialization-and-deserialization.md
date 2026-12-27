# Serialization and Deserialization

Aurelia's validation system supports serializing and deserializing validation rules to and from JSON. Use it to store the rules of a form and read them back later. If your server defines the rules, use [model-based validation](model-based-validation.md) instead, which takes plain JSON.

## Overview

The validation system provides three main tools for working with serialized rules:

1. **ValidationSerializer** - Converts validation rules to JSON strings
2. **ValidationDeserializer** - Converts JSON strings back to validation rules
3. **ModelValidationExpressionHydrator** - Converts model-based rule definitions (covered in [Model-Based Validation](model-based-validation.md))

## ValidationSerializer

The `ValidationSerializer` class converts validation rules and property rules into JSON format that can be transmitted, stored, or logged.

### Supported Rule Types

The serializer supports these built-in validation rules:
- `RequiredRule`
- `RegexRule` (including email)
- `LengthRule` (minLength, maxLength)
- `SizeRule` (minItems, maxItems)
- `RangeRule` (min, max, range, between)
- `EqualsRule`

### Basic Serialization

```typescript
import { ValidationSerializer } from '@aurelia/validation';
import { IValidationRules } from '@aurelia/validation';
import { resolve } from '@aurelia/kernel';

export class Person {
  private validationRules = resolve(IValidationRules);

  public name: string = '';
  public email: string = '';
  public age: number = 0;

  public constructor() {
    this.validationRules
      .on(this)
      .ensure('name')
      .required()
      .minLength(3)
      .ensure('email')
      .required()
      .email()
      .ensure('age')
      .required()
      .range(18, 120);
  }

  public serializeRules(): string {
    // The rules of the object that was last passed to .on()
    const rules = this.validationRules.rules;
    const serialized = rules.map(rule => JSON.parse(ValidationSerializer.serialize(rule)));
    return JSON.stringify(serialized, null, 2);
  }
}
```

### Serialized Rule Format

Here's an example of what serialized rules look like:

```json
[
  {
    "$TYPE": "PropertyRule",
    "property": {
      "$TYPE": "Property",
      "name": "\"name\"",
      "expression": {
        "$TYPE": "AccessMemberExpression",
        "name": "name",
        "object": {
          "$TYPE": "AccessScopeExpression",
          "name": "$root",
          "ancestor": 0
        }
      },
      "displayName": "undefined"
    },
    "$rules": [
      [
        {
          "$TYPE": "RequiredRule",
          "messageKey": "required",
          "tag": "undefined"
        },
        {
          "$TYPE": "LengthRule",
          "messageKey": "minLength",
          "tag": "undefined",
          "length": 3,
          "isMax": false
        }
      ]
    ]
  },
  {
    "$TYPE": "PropertyRule",
    "property": {
      "$TYPE": "Property",
      "name": "\"email\"",
      "expression": {
        "$TYPE": "AccessMemberExpression",
        "name": "email",
        "object": {
          "$TYPE": "AccessScopeExpression",
          "name": "$root",
          "ancestor": 0
        }
      },
      "displayName": "undefined"
    },
    "$rules": [
      [
        {
          "$TYPE": "RequiredRule",
          "messageKey": "required",
          "tag": "undefined"
        },
        {
          "$TYPE": "RegexRule",
          "messageKey": "email",
          "tag": "undefined",
          "pattern": {
            "source": "\"^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$\"",
            "flags": ""
          }
        }
      ]
    ]
  }
]
```

This JSON is meant for the deserializer, so don't write it yourself. Some of its strings have a second pair of quotes, and a missing `tag` or `displayName` is the string `"undefined"`.

### Serializing Individual Rules

You can serialize individual rules, properties, or property rules:

```typescript
import { ValidationSerializer } from '@aurelia/validation';
import { RequiredRule, RegexRule, LengthRule } from '@aurelia/validation';

// Serialize a single rule
const requiredRule = new RequiredRule();
const serialized = ValidationSerializer.serialize(requiredRule);
console.log(serialized);
// {"$TYPE":"RequiredRule","messageKey":"required","tag":"undefined"}

// Serialize a regex rule
const emailRule = new RegexRule(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'email');
const serialized2 = ValidationSerializer.serialize(emailRule);
console.log(serialized2);
// {"$TYPE":"RegexRule","messageKey":"email","tag":"undefined","pattern":{"source":"\"^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$\"","flags":""}}
```

## ValidationDeserializer

The `ValidationDeserializer` class converts JSON strings back into validation rules that can be used at runtime.

### Setup

The validation plugin registers the deserializer for you:

```typescript
import Aurelia from 'aurelia';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';
import { MyApp } from './my-app';

Aurelia
  .register(ValidationHtmlConfiguration)
  .app(MyApp)
  .start();
```

### Basic Deserialization

```typescript
import { ValidationDeserializer } from '@aurelia/validation';
import { IValidationRules, PropertyRule } from '@aurelia/validation';
import { IValidationController } from '@aurelia/validation-html';
import { newInstanceForScope, resolve } from '@aurelia/kernel';

export class DynamicValidation {
  private validationRules = resolve(IValidationRules);
  private validationController = resolve(newInstanceForScope(IValidationController));

  public applyStoredRules(rulesJson: string): void {
    // The JSON comes from ValidationSerializer
    const rules: PropertyRule[] = JSON.parse(rulesJson).map((rule: unknown) =>
      ValidationDeserializer.deserialize(JSON.stringify(rule), this.validationRules)
    );

    // From now on, the controller validates this object against these rules instead of any it had before
    this.validationController.addObject(this, rules);
  }
}
```

### Complete Round-Trip Example

Here's an example showing serialization on one component and deserialization on another:

```typescript
// rule-provider.ts
import { ValidationSerializer } from '@aurelia/validation';
import { IValidationRules } from '@aurelia/validation';
import { resolve } from '@aurelia/kernel';

export class RuleProvider {
  private validationRules = resolve(IValidationRules);

  public name: string = '';
  public age: number = 0;

  public constructor() {
    // Define rules
    this.validationRules
      .on(this)
      .ensure('name')
      .required()
      .minLength(3)
      .maxLength(50)
      .ensure('age')
      .required()
      .range(0, 120);
  }

  public exportRules(): string {
    // The rules of the object that was last passed to .on()
    const rules = this.validationRules.rules;
    return JSON.stringify(
      rules.map(rule => JSON.parse(ValidationSerializer.serialize(rule)))
    );
  }
}

// rule-consumer.ts
import { ValidationDeserializer } from '@aurelia/validation';
import { IValidationRules, PropertyRule } from '@aurelia/validation';
import { IValidationController } from '@aurelia/validation-html';
import { newInstanceForScope, resolve } from '@aurelia/kernel';

export class RuleConsumer {
  private validationRules = resolve(IValidationRules);
  private validationController = resolve(newInstanceForScope(IValidationController));

  public name: string = '';
  public age: number = 0;

  public importRules(rulesJson: string): void {
    const rulesArray = JSON.parse(rulesJson);
    const rules: PropertyRule[] = [];

    for (const ruleJson of rulesArray) {
      const deserializedRule = ValidationDeserializer.deserialize(
        JSON.stringify(ruleJson),
        this.validationRules
      ) as PropertyRule;

      rules.push(deserializedRule);
    }

    // From now on, the controller validates this object against these rules instead of any it had before
    this.validationController.addObject(this, rules);
  }
}
```

## Server-Side Validation Rules

If your server defines the rules, let it send a ruleset for [model-based validation](model-based-validation.md). It's plain JSON:

```json
{
  "email": {
    "displayName": "E-mail",
    "rules": [{ "required": {}, "regex": { "pattern": { "source": "^\\S+@\\S+$" } } }]
  },
  "age": {
    "rules": [{ "range": { "min": 18 } }]
  }
}
```

The form applies the ruleset to the object that it validates:

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { newInstanceForScope, resolve } from '@aurelia/kernel';
import { IValidationRules, ModelBasedRule } from '@aurelia/validation';
import { IValidationController } from '@aurelia/validation-html';

export class ServerDrivenForm {
  private validationRules = resolve(IValidationRules);
  private validationController = resolve(newInstanceForScope(IValidationController));
  private http = resolve(IHttpClient);

  public customer = { email: '', age: 0 };

  public async loadValidationRules(formType: string): Promise<void> {
    const response = await this.http.get(`/api/validation-rules/${formType}`);
    const ruleset = await response.json();

    this.validationRules.applyModelBasedRules(this.customer, [new ModelBasedRule(ruleset)]);
    this.validationController.addObject(this.customer);
  }
}
```

## Limitations and Considerations

### Unsupported Rule Types

The following rule types **cannot** be serialized:

1. **StateRule** - State-based validation rules use functions that cannot be serialized to JSON
2. **GroupRule** - Group validation rules also use functions
3. **Custom rules without their own `accept` method** - Rules that extend `BaseValidationRule`, including those added with `.satisfies()`, throw an error. A rule that extends a built-in rule is written as that built-in rule, without a warning

A `StateRule` or a `GroupRule` is left out of the result. If the property has other rules, the result usually isn't valid JSON, and parsing it throws an error. In development mode, you'll also receive a warning in the console.

### Functions and Closures

Since JSON cannot represent functions, any rule that depends on function execution cannot be fully serialized:

```typescript
// This rule is serialized WITHOUT its condition, so it always applies after deserialization
validationRules
  .on(this)
  .ensure('username')
  .required()
  .when((obj) => obj.accountType === 'premium'); // Function cannot be serialized

// This rule CAN be serialized
validationRules
  .on(this)
  .ensure('username')
  .required()
  .minLength(3);
```

### Messages

A message from `.withMessage()` isn't part of the JSON, so the rule has its default message after deserialization. Use `.withMessageKey()` with a message from [`CustomMessages`](configuration-and-customization.md#custommessages) instead.

### Tagged Rules

Rules with tags are fully supported in serialization:

```typescript
validationRules
  .on(this)
  .ensure('email')
  .required()
  .tag('registration')
  .email()
  .tag('registration');

// Tags are preserved in serialization
const serialized = validationRules.rules.map(rule => ValidationSerializer.serialize(rule));
// The tag property will be included in the JSON
```

## Advanced: Custom Rule Serialization

If you have custom validation rules that you want to serialize, you'll need to give each rule an `accept` method that generates its JSON, and extend the deserializer.

### Serializing the Rule

```typescript
import { BaseValidationRule, serializePrimitive, ValidationSerializer } from '@aurelia/validation';
import { IValidationVisitor } from '@aurelia/validation';

export class CustomRule extends BaseValidationRule {
  public static readonly $TYPE: string = 'CustomRule';

  public constructor(public customProperty: string) {
    super('customRule');
  }

  public execute(value: unknown): boolean {
    // Custom validation logic
    return true;
  }

  public accept(visitor: IValidationVisitor): string {
    if (visitor instanceof ValidationSerializer) {
      return `{"$TYPE":"${CustomRule.$TYPE}","messageKey":"${this.messageKey}","tag":${serializePrimitive(this.tag)},"customProperty":${JSON.stringify(this.customProperty)}}`;
    }
    return '';
  }
}
```

### Extending the Deserializer

```typescript
import {
  ValidationDeserializer,
  IValidationRules,
  IValidationRule
} from '@aurelia/validation';

export class CustomValidationDeserializer extends ValidationDeserializer {
  public hydrate(raw: any, validationRules: IValidationRules): any {
    if (raw.$TYPE === 'CustomRule') {
      const rule = new CustomRule(raw.customProperty);
      rule.messageKey = raw.messageKey;
      rule.tag = this.astDeserializer.hydrate(raw.tag);
      return rule;
    }

    return super.hydrate(raw, validationRules);
  }
}
```

Then create an instance in a component or service, and call its `hydrate()` method instead of `ValidationDeserializer.deserialize()`:

```typescript
import { resolve } from '@aurelia/kernel';
import { IValidationRules, PropertyRule } from '@aurelia/validation';

export class CustomRuleConsumer {
  private validationRules = resolve(IValidationRules);
  private deserializer = new CustomValidationDeserializer();

  public readRule(ruleJson: string): PropertyRule {
    return this.deserializer.hydrate(JSON.parse(ruleJson), this.validationRules);
  }
}
```

## Use Cases

### 1. Storing Validation Rules

Persist validation rules to a database through your server, and load them dynamically:

```typescript
import { IHttpClient, json } from '@aurelia/fetch-client';
import { resolve } from '@aurelia/kernel';
import {
  IValidationRules,
  PropertyRule,
  ValidationDeserializer,
  ValidationSerializer
} from '@aurelia/validation';

export class ValidationRuleRepository {
  private http = resolve(IHttpClient);
  private validationRules = resolve(IValidationRules);

  public async saveRules(entityType: string, rules: PropertyRule[]): Promise<void> {
    const serialized = rules.map(r => ValidationSerializer.serialize(r));
    const response = await this.http.post(`/api/stored-rules/${entityType}`, json(serialized));
    if (!response.ok) throw new Error(`Saving the rules failed: ${response.status}`);
  }

  public async loadRules(entityType: string): Promise<PropertyRule[]> {
    const response = await this.http.get(`/api/stored-rules/${entityType}`);
    const serialized: string[] = await response.json();
    return serialized.map(r =>
      ValidationDeserializer.deserialize(r, this.validationRules) as PropertyRule
    );
  }
}
```

### 2. Sharing Validation Rules

To use the same rules on the client and the server, keep them in a file with a ruleset for [model-based validation](model-based-validation.md). The server can read the same file in its own way:

```json
{
  "email": {
    "displayName": "Email Address",
    "rules": [{ "required": {}, "regex": { "pattern": { "source": "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$" } } }]
  }
}
```

### 3. API-Driven Validation

Build forms dynamically from API responses that include a ruleset:

```typescript
import { IHttpClient } from '@aurelia/fetch-client';
import { newInstanceForScope, resolve } from '@aurelia/kernel';
import { IValidationRules, ModelBasedRule } from '@aurelia/validation';
import { IValidationController } from '@aurelia/validation-html';

export class DynamicForm {
  private http = resolve(IHttpClient);
  private validationRules = resolve(IValidationRules);
  private validationController = resolve(newInstanceForScope(IValidationController));

  public model: Record<string, unknown> = {};

  public async loadForm(formId: string): Promise<void> {
    // formConfig includes the field definitions and a ruleset for model-based validation
    const response = await this.http.get(`/api/forms/${formId}`);
    const formConfig = await response.json();

    this.validationRules.applyModelBasedRules(this.model, [new ModelBasedRule(formConfig.ruleset)]);
    this.validationController.addObject(this.model);
  }
}
```

## See Also

- [Model-Based Validation](model-based-validation.md) - Using JSON to define validation rules
- [Defining Rules](defining-rules.md) - Creating validation rules programmatically
- [Configuration and Customization](configuration-and-customization.md) - Customizing the hydrator
