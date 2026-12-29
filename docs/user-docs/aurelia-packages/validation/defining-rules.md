---
description: Creating and customing Aurelia Validation rules to ensure data is validated.
---

# Defining & Customizing Rules

Let us also consider the following `Person` class, and we want to define validation rules for this class or instance of this class.

```typescript
export interface Address {
  line1: string;
  line2?: string;
  city: string;
  pin: number;
}

export class Person {
  public constructor(
    public name: string,
    public age: number,
    public email: string,
    public pets: string[],
    public address: Address,
  ) { }
}
```

To define rules use the `IValidationRules` fluent API. In order to do that you need to inject the `IValidationRules`. This is shown in the following example.

{% tabs %}
{% tab title="awesome-component.ts" %}
```typescript
import { resolve } from 'aurelia';
import { IValidationRules } from '@aurelia/validation';

export class AwesomeComponent {
  public constructor(
    validationRules: IValidationRules = resolve(IValidationRules)
  ) { }
}
```
{% endtab %}
{% endtabs %}

The fluent API syntax has following parts.

1. Start applying ruleset on a target using `.on`. The target can be an object instance or class.
2. Select a property from the target using `.ensure`.
3. Associate rules with the property using `.required`, `.matches` etc.
4. Customize the property rules using `.withMessage`, `.when` etc.

## Specify validation target using `.on`

Be it is an object instance or class, both can be used as validation target using `.on`.

{% tabs %}
{% tab title="targeting instance" %}
```typescript
const person: Person = new Person(...);
validationRules
  .on(person);
```
{% endtab %}

{% tab title="targeting class" %}
```typescript
validationRules
  .on(Person);
```
{% endtab %}
{% endtabs %}

Specifying the target serves two purposes. Firstly, this selects the target’s ruleset, creating one if needed. Secondly, this helps providing the typing information from the target to the subsequent methods which in turn provides with intellisense for the property names (see next section).

Rules stay on their target. If a form defines them each time it opens, and it opens for the same object again, each message appears once more. If the form adds its own rules in `attaching()`, remove them with `validationRules.off()` in `detaching()`. Define the rules of a class only once, not in the constructor of a component.

A field looks for its rules on a single object:

- For `value.bind="person.address.line1 & validate"`, that's `person`, the first object in the path. Write `.on(this.person).ensure((p) => p.address.line1)`.
- For `value.bind="name & validate"`, it's the component. Write `.on(this).ensure('name')`.

A rule on `this.person.address` alone won't run for `person.address.line1 & validate`. The field can look valid even though validating `this.person.address` directly would fail. Watch out for two cases:

- **The object is replaced.** Before you assign another person, for example one from the server, remove the old rules and messages with `validationRules.off(this.person)` and `validationController.reset()`. If you used `addObject` and no longer want to validate the old person, call `removeObject` for that person and register the new one. Define the rules for the new person. Rules on the class `Person` apply to all of its objects, but not to plain JSON.
- **A property of the component is bound inside a `repeat`, a `promise`, or a `with`.** The field doesn't find its rules there. For radio buttons or checkboxes from a list, bind `order.color` instead of `color`, and write `.on(this.order).ensure('color')`.

## Specifying target property for validation using `.ensure`

The `.ensure` method can be used to select a property of the target for validation. This adds an instance of `PropertyRule` to the ruleset for the object. The property can be defined using a string or an arrow function expression.

```typescript
validationRules
  .on(person)
  .ensure('name')                   // string literal
  //...
  .ensure((p) => p.age)             // arrow function expression
  //...
  .ensure("address.line1")          // nested property using string literal
  //...
  .ensure((p) => p.address.line2)   // nested property using an arrow function expression
  //...
```

With TypeScript support, intellisense is available for both the variants.

## Associating validation rules with property

After selecting a property with `.ensure` the next step is to associate rules. The rules can be built-in or custom. Irrespective of what kind of rule it is, at the low-level it is nothing but an instance of the rule class. For example, the "required" validation is implemented by the `RequiredRule` class. This will be more clear when you will define custom validation rules. However, let us take a look at the built-in rules first.

**`required`**

Considers the property to be valid if the value is not `null`, and not `undefined`. In case of string, it must contain at least one character that isn't white space.

```typescript
validationRules
  .on(person)
  .ensure('name')
    .required();
```

This instantiates a `RequiredRule` for the property.

> Note that this is the only built-in rule that considers `null`, `undefined`, or empty string as invalid value. The other built-in rules purposefully consider `null`, `undefined`, or empty string as valid value. This is done to ensure single responsibility for the built-in rules. The numeric rules (`min`, `max`, `range`, and `between`) are an exception: they compare an empty string as `0`.

**`matches`**

Considers the string property to be valid if the value matches the given pattern described by a regular expression.

```typescript
validationRules
  .on(person)
  .ensure('name')
    .matches(/foo/); // name is valid if it contains the string 'foo'
```

This instantiates a `RegexRule` for the property.

**`email`**

This also instantiates a `RegexRule` for the property, but with a specific regex for matching emails. The rule is deprecated and writes a warning to the console in development, because the regex doesn't cover all valid email addresses. For full support, use an email parser in a [custom rule](defining-rules.md#associating-validation-rules-with-property).

```typescript
validationRules
  .on(person)
  .ensure('email')
    .email();     // person's email need to be valid
```

**`minLength`**

Considers the string property to be valid if the value is at least of the specified length. Under the hood, it instantiates a `LengthRule` with minimum length constraint.

```typescript
validationRules
  .on(person)
  .ensure('name')
    .minLength(42);     // name must be at least 42 characters long
```

**`maxLength`**

Considers the string property to be valid if the value is at most of the specified length. Under the hood, it instantiates a `LengthRule` with maximum length constraint.

```typescript
validationRules
  .on(person)
  .ensure('name')
    .maxLength(42);     // name must be at most 42 characters long
```

**`minItems`**

Considers the collection (array) property to be valid if the array has at least the number of items specified by the constraint. Under the hood, it instantiates a `SizeRule` with minimum size constraint.

```typescript
validationRules
  .on(person)
  .ensure('pets')
    .minItems(42);    // a person should have at least 42 pets
```

**`maxItems`**

Considers the collection (array) property to be valid if the array has at most the number of items specified by the constraint. Under the hood, it instantiates a `SizeRule` with maximum size constraint.

```typescript
validationRules
  .on(person)
  .ensure('pets')
    .maxItems(42);    // a person should have at most 42 pets
```

**`min`**

Considers the numeric property to be valid if the value is greater than or equal to the given lower bound. Under the hood, it instantiates a `RangeRule` with `[min,]` interval (if your unfamiliar with the interval notation, you can refer [this](https://en.wikipedia.org/wiki/Interval\_\(mathematics\)#Notations\_for\_intervals).

```typescript
validationRules
  .on(person)
  .ensure('age')
   .min(42);     // a person should be at least 42 years old
```

**`max`**

Considers the numeric property to be valid if the value is less than or equal to the given upper bound. Under the hood, it instantiates a `RangeRule` with `[,max]` interval (if your unfamiliar with the interval notation, you can refer [this](https://en.wikipedia.org/wiki/Interval\_\(mathematics\)#Notations\_for\_intervals).

```typescript
validationRules
  .on(person)
  .ensure('age')
   .max(42);     // a person should be at most 42 years old
```

**`range`**

Considers the numeric property to be valid if the value is greater than or equal to the given lower bound and less than or equal to the given upper bound. Under the hood, it instantiates a `RangeRule` with `[min,max]` interval (if your unfamiliar with the interval notation, you can refer [this](https://en.wikipedia.org/wiki/Interval\_\(mathematics\)#Notations\_for\_intervals).

```typescript
validationRules
  .on(person)
  .ensure('age')
   .range(42, 84);     // a person's age should be between 42 and 84 or equal to these values
```

**`between`**

Considers the numeric property to be valid if the value is strictly greater than the given lower bound and strictly less than the given upper bound. If the value matches any of the boundary value, it is considered invalid. Under the hood, it instantiates a `RangeRule` with `(min,max)` interval (if your unfamiliar with the interval notation, you can refer [this](https://en.wikipedia.org/wiki/Interval\_\(mathematics\)#Notations\_for\_intervals).

```typescript
validationRules
  .on(person)
  .ensure('age')
   .between(42, 84);     // a person's age should be between 42 and 84, but cannot be equal to any these values
```

**`equals`**

Considers the property to be valid if the value is strictly equal to the expected value. Under the hood, it instantiates a `EqualsRule`.

```typescript
validationRules
  .on(person)
  .ensure('name')
   .equals('John Doe');  // Only people named 'John Doe' are valid
```

The following demo has a field for each of the built-in rules, with smaller limits for the lengths and the number of pets.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/validation/built-in-rules?file=src/my-app.ts" %}

> Have you noticed that the same rule implementation is "alias"ed for multiple validation rules? You will get know another aspect of aliasing rules in the [customizing validation messages](defining-rules.md#customizing-rules) section.

**Custom rules**

There are two ways custom rules can be defined.

*   `satisfies`

    This is the easiest way of defining a custom rule using an arrow function that has loosely the following signature.

    ```typescript
      (value: any, object?: any) => boolean | Promise<boolean>;
    ```

    The value of the first argument provides the value being validated, whereas the value of the second argument provides the containing object. You can use it as follows.

    ```typescript
      // Let us assume that we do not want to accept "John Doe"s as the input for name
      const testNames = [ "John Doe", "Max Mustermann" ];
      validationRules
        .on(person)
        .ensure('name')
          .satisfies((name) => !testNames.includes(name));
    ```

    This is useful for the rules that are used only in one place. For example, in one of view-model you need to apply a very specific rule that is not needed elsewhere. However, if you want to reuse you rule, then you need to use the `satisfiesRule`.

*   `satisfiesRule`

    This lets reuse a rule implementation. For this we need to remember two things. Firstly, as mentioned before at the [start of this section](defining-rules.md#associating-validation-rules-with-property) any rule can be applied on a property just by instantiating the rule, and associating with the property. Secondly, every rule needs to be a subtype of `BaseValidationRule`.

    The method `satisfiesRule` accepts such an instance of a rule implementation and associates it with the property. It can be used as follows.

    ```typescript
    import { BaseValidationRule, IValidateable } from '@aurelia/validation';

    class NotTestName extends BaseValidationRule {
      public constructor(
        private testNames: string[],
      ) {
        super();
      }
      public execute(value: any, _object?: IValidateable): boolean {
        return !this.testNames.includes(value);
      }
    }

    //...

    validationRules
      .on(person)
      .ensure('name')
        .satisfiesRule(new NotTestName([ "John Doe", "Max Mustermann" ]));
    ```

You must have noticed that the API for the built rules instantiates a rule implementation. For example, the following two are synonymous.

```typescript
  validationRules
    .on(person)
    .ensure('name')
      .required();

  // same can be done by this as well
  import { RequiredRule } from "@aurelia/validation";

  validationRules
    .on(person)
    .ensure('name')
      .satisfiesRule(new RequiredRule());
```

Let us look at one last example before moving to next section. The following example implements a integer range rule by inheriting the `RangeRule`.

```typescript
  import { IValidateable, RangeRule } from "@aurelia/validation";

  class IntegerRangeRule extends RangeRule {
    public execute(value: any, object?: IValidateable): boolean {
      return value === null
      || value === undefined
      || (Number.isInteger(Number(value))
        && (this.isInclusive
          ? value >= this.min && value <= this.max
          : value > this.min && value < this.max
        ));
    }
  }

  //...

  validationRules
    .on(person)
    .ensure('age')
      .satisfiesRule(new IntegerRangeRule(true, { min:42, max: 84 })); // the age must between 42 and 84 (inclusive) and must be an integer.
```

The following demo contains all three custom rules: the one with `satisfies`, `NotTestName`, and `IntegerRangeRule`.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/validation/custom-rules?file=src/my-app.ts" %}

> In the light of using rule _instance_, note that the the lambda in `satisfies` is actually wrapped in an instance of anonymous subclass of `BaseValidationRule`.

**State rule using `satisfiesState`**

Typically a validation rule has two states, valid and invalid.
Although it is generally true that a rule has a single valid state, it is possible for a rule to have multiple invalid states.
Consider a certificate validation rule.
In that case, it is possible to have [multiple invalid states](https://x509errors.org/), such as "expired", "revoked", "not yet valid", etc.
Naturally, we would like to provide a custom message for each invalid state.

This can be done using the `.satisfiesState` method.
An example will look like as follows.

```typescript
type certificateErrors = 'ok' | 'expired' | 'revoked' | 'not-yet-valid';
function validateCertificate(x509Certificate): certificateErrors {
  // some logic to determine the state of the certificate
}

validationRules
  .on(this)
  .ensure('certificate')
    .satisfiesState(
      /* valid state                 */'ok',
      /* state (validation) function */ (value: string) => validateCertificate(value),
      /* state to message lookup     */ {
        expired: 'The certificate was expired.',
        revoked: 'The certificate was revoked.',
        'not-yet-valid': 'The certificate is not yet valid.',
        // no message for 'ok' state, as it is the valid state
      }
    );
```

{% hint style="info" %}
When using `@aurelia/validation-i18n` to localize the messages, the message lookup can have the key of the localized message instead of the message itself.
{% endhint %}

**Group rule using `.ensureGroup`**

The `.ensureGroup` method allows you to define a validation rule that depends on the values of multiple properties at once. This is useful for cross-field validation scenarios, such as ensuring consistency between related fields.

The method takes an array of string property names (or property accessors in the form of arrow functions) and a validation function. The validation function receives the values of the specified properties (in order) and should return a result object of the shape `true | {property: string, message?: string}`. If the validation function returns `true` then the group of properties are considered valid for the rule. Otherwise, `property` specified in the result is considered invalid. The function can be synchronous or asynchronous (returning a `Promise<true | {property: string, message?: string}>`).

To demonstrate the usage, let us consider a `Flight` class with properties `direction`, `departureDate`, and `returnDate` and the following rules:
- The direction must be either 'one-way' or 'round-trip'.
- For 'one-way' flights, `returnDate` must not be set.
- For 'round-trip', `returnDate` must not be before `departureDate`.

You can use `.ensureGroup` as follows:

```typescript
validationRules
  .on(flight)
  .ensure('direction')
    .required()
  .ensureGroup(
    ['direction', 'departureDate', 'returnDate'],
    (direction: 'one-way' | 'round-trip', departureDate?: Date, returnDate?: Date) => {
      // if the direction is not yet specified, we don't have to validate anything
      if (!direction) return true;
      const $departureDate = departureDate ? new Date(departureDate) : undefined;
      const $returnDate = returnDate ? new Date(returnDate) : undefined;
      switch (direction) {
        case 'round-trip':
          return $departureDate > $returnDate
            ? { property: 'departureDate', message: 'Not possible to go back in time' }
            : true;
        case 'one-way':
          if ($returnDate) return { property: 'returnDate', message: 'One way flight has no return' };
          return true;
        default:
          return { property: 'direction', message: 'Invalid flight direction' };
      }
  });
```

Note that when a property in the group changes, using the `.ensureGroup` API, validation error for other properties can be returned as well.
Therefore, if the `direction` property is changed, and by doing that it results in invalid `returnDate`, using this API the inconsistency is now reported.
This is distinctively different from the other rules where only the property that is changed is validated.

**Defining rules for multiple objects**

Rules on multiple objects can be defined by simply using the API in sequence for multiple objects. An example is shown below.

```typescript
validationRules
  .on(person1)
  .ensure('name')
   .required()

  .on(person2)
  .ensure('age')
    .required()
```

Note that there is no limitation on how many times `on` is applied on an object or in what order. The following is a perfectly valid rule definition, although such definition can be difficult to understand.

```typescript
validationRules
  .on(person1)
  .ensure('name')
    .required()

  .on(person2)
  .ensure('name')
    .required()
  .ensure('age')
    .required()

  .on(person1)
  .ensure((o) => o.address.line1)
    .required()
  .on(person1)
    .ensure((o) => o.age)
      .required();
```

## Customizing rules

In this section you will learn about how to customize the rule definition. A common use-case of that will be to customize the validation messages, as in most of the cases, the default validation messages might not fit the real-life requirements. Apart from that this section also discusses further ways to change the chaining of the rules.

**Customize the display name**

By default, the display name of the property is computed by splitting on capital letters and capitalizing the first letter of the property name. For example, the property named `age` will appear as "Age" in the validation messages for `age`, or `firstName` becomes "First Name", etc. It is quite evident that this is limiting in a sense. However, the display name of the property can easily be changed using `.displayName`.

```typescript
validationRules
  .on(person)
  .ensure("address.line1")
    .displayName("First line of address")
    .required();  // results in validation message: "First line of address is required."
```

Note that instead of a literal string, a function can also be used to customize the display name. The function signature is `() => string`; The following example shows a use case for this where the attempt for a guessing game is validated, and the attempt count is increased with each attempt and shown in the validation message. Note that some parts of the example is not yet discussed, but those will be addressed in respective sections. The first field of the demo is the address from above.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/validation/display-name?file=src/my-app.ts" %}

**Customize the validation message**

Apart from customizing the display name, you can in fact customize the whole message. Messages can be customized on a per-instance basis or globally. Let us first consider the per-instance based customization.

For this, we need to use the `withMessage` method. The example below shows how it can be used to define different messages for different rule instances.

```typescript
validationRules
  .on(person)
  .ensure((p) => p.address.line1)
    .required()
      .withMessage("Enter the address line1 to continue.")
    .maxLength(7)
      .withMessage("The address line1 is too long.");
```

The above examples shows usage of string literal as custom message. A message template can also be used instead. The expressions supported in the template are as follows.

* `$object`: The object being validated. Note that any property of the object can thus be accessed in the template.
* `$value`: The value being validated.
* `$displayName`: The display name of the property.
* `$propertyName`: The name of the property.
* `$rule`: The associated rule instance. This is useful to access the properties of the rule instance. For example, you have a custom validation rule, and you want to access the value of some of your rule property in the validation message, this property is what you need to use. This is used in the messages of `RangeRule` to access the "min", and "max" values of the rule instance.
* `$getDisplayName`: It is a function that returns the display name of another given property. It computes the name from the property name and doesn't know a name that was set with `.displayName`. This is useful if you want to create a message associating another property.

Let us look at the following example, to understand these better. Its first field has the two messages from above.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/validation/custom-messages?file=src/my-app.ts" %}

Apart from this the messages the can be customized globally. You must have noted that same rule implementations are aliased quite frequently. The same concept is used here as well.

The messages can be customized globally during registering the plugin, using the `CustomMessages` property of the configuration object.

{% tabs %}
{% tab title="main.ts" %}
```typescript
import { ICustomMessage, RequiredRule, RangeRule, } from '@aurelia/validation';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';
import Aurelia from 'aurelia';
import { MyApp } from './my-app';

const customMessages: ICustomMessage[] = [
  {
    rule: RequiredRule,
    aliases: [
      { name: 'required', defaultMessage: `\${$displayName} is non-optional.` }
    ],
  },
  {
    rule: RangeRule,
    aliases: [
      { name: 'min', defaultMessage: `\${$displayName} should be at least \${$rule.min}.` },
      { name: 'max', defaultMessage: `\${$displayName} should be at most \${$rule.max}.` },
      { name: 'range', defaultMessage: `\${$displayName} should be between or equal to \${$rule.min} and \${$rule.max}.` },
      { name: 'between', defaultMessage: `\${$displayName} should be between but not equal to \${$rule.min} and \${$rule.max}.` },
    ],
  },
  // ...
];

Aurelia
  .register(
    ValidationHtmlConfiguration
      .customize((options) => {
        options.CustomMessages = customMessages;
      })
  )
  .app(MyApp)
  .start();
```
{% endtab %}
{% endtabs %}

You are encouraged to play with the following demo; define more rules, change the custom messages, etc. to see it in action.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/validation/global-messages?file=src/main.ts" %}

Following is the complete list of default messages for the out of the box validation rules.

*   `RequiredRule`

    | Alias    | Message template              |
    | -------- | ----------------------------- |
    | required | `${$displayName} is required.` |
*   `RegexRule`

    | Alias   | Message template                              |
    | ------- | --------------------------------------------- |
    | matches | `${$displayName} is not correctly formatted.` |
    | email   | `${$displayName} is not a valid email.`       |
*   `LengthRule`

    | Alias     | Message template                                                                                   |
    | --------- | -------------------------------------------------------------------------------------------------- |
    | minLength | `${$displayName} must be at least ${$rule.length} character${$rule.length === 1 ? '' : 's'}.`      |
    | maxLength | `${$displayName} cannot be longer than ${$rule.length} character${$rule.length === 1 ? '' : 's'}.` |
*   `SizeRule`

    | Alias    | Message template                                                                               |
    | -------- | ---------------------------------------------------------------------------------------------- |
    | minItems | `${$displayName} must contain at least ${$rule.count} item${$rule.count === 1 ? '' : 's'}.`    |
    | maxItems | `${$displayName} cannot contain more than ${$rule.count} item${$rule.count === 1 ? '' : 's'}.` |
*   `RangeRule`

    | Alias   | Message template                                                                  |
    | ------- | --------------------------------------------------------------------------------- |
    | min     | `${$displayName} must be at least ${$rule.min}.`                                  |
    | max     | `${$displayName} must be at most ${$rule.max}.`                                   |
    | range   | `${$displayName} must be between or equal to ${$rule.min} and ${$rule.max}.`      |
    | between | `${$displayName} must be between but not equal to ${$rule.min} and ${$rule.max}.` |
*   `EqualsRule`

    | Alias  | Message template                                  |
    | ------ | ------------------------------------------------- |
    | equals | `${$displayName} must be ${$rule.expectedValue}.` |

Note that a new key can also be added to any out of the box rule, and can be referred from the code using `withMessageKey`.

{% tabs %}
{% tab title="main.ts" %}
```typescript
import { RequiredRule, ICustomMessage } from '@aurelia/validation';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';
import Aurelia from 'aurelia';
import { MyApp } from './my-app';

const customMessages: ICustomMessage[] = [
  {
    rule: RequiredRule,
    aliases: [
      { name: 'foobar', defaultMessage: `\${$displayName} is required in foo bar.` }
    ],
  }
];

Aurelia
  .register(
    ValidationHtmlConfiguration
      .customize((options) => {
        options.CustomMessages = customMessages;
      })
  )
  .app(MyApp)
  .start();
```
{% endtab %}

{% tab title="awesome-component.ts" %}
```typescript
// ...
validationRules
  .on(person)
  .ensure('name')
    .required()
      .withMessageKey('foobar');
// ...
```
{% endtab %}
{% endtabs %}

If you want to define aliases for your custom rules, you need to decorate the rule class with `validationRule`.

```typescript
import { validationRule, BaseValidationRule } from '@aurelia/validation';

@validationRule({
  aliases: [
    { name: 'key1', defaultMessage: `Message1` },
    { name: 'key2', defaultMessage: `Message2` },
  ]
})
class CustomRule extends BaseValidationRule {
  //...
}
```

Then you can refer the second message by using `.withMessageKey('key2')`. Refer the demo below, to see this and the `foobar` key in action.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/validation/message-keys?file=src/my-app.ts" %}

**Conditional Rule**

Often you would want to execute a rule conditionally. This can be done using the `.when` method. This method takes a function, with signature `(object: any) => boolean`, as input which is later evaluated during rule evaluation to decide whether or not to execute this rule. The `object` in the argument of the function is the object being validated.

```typescript
validationRules
  .on(person)
    .ensure("guardianName")
      .required()
      .when((p) => p.age < 18 ); // guardianName is required for a minor
```

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/validation/conditional-rule?file=src/my-app.ts" %}

**Sequencing Rules**

When multiple rules are defined on a property, the rules are all executed on parallel. Using `then`, the rules can be chained and executed serially. This means that if the first rule fails, the second rule is not executed. A common example is shown below.

```typescript
validationRules
  .on(person)
    .ensure('email')
      .required()
      .email()
      .then()
      .satisfiesRule(new UniqueRule());
```

Assuming there is an implementation of `UniqueRule` that validates the data against the records, existing in data store/backend service. Such rules can be expensive in nature, and thus it makes sense to execute those when all other preconditions are validated. In the above example if either of the `required` or `email` rules fails, the `UniqueRule` will never be executed. Verify this in the demo shown below.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/validation/rule-sequence?file=src/my-app.ts" %}

## Validating object

So far we have seen how to define validation rules on properties. Validation rules can also be applied on an object using `ensureObject`, and validate the object as a whole.

```typescript
validationRules
  .on(person)
    .ensureObject()
      .satisfies((p: any) => p.name === 'Foo' && p.age === 42)
        .withMessage('The person must be Foo and 42 years old.'); // the default message needs a property name
```

To check this rule when you call `validationController.validate()` without an argument, [register the same object](validation-controller.md#addobject-and-removeobject) with `validationController.addObject(person)`. Binding `person.name & validate` registers the field, not the whole person.

The demo uses `value-as-number.bind="person.age"` on a number input so the rule compares numbers. Submit Bar and 41 to see the message in `validationController.results`, then try Foo and 42.

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/validation/object-rule?file=src/my-app.ts" %}

## Validator and validate instruction

In all the demos so far we have seen usage of validation controller. Under the hood, validation controller uses the `IValidator` API to perform the validation.

Loosely the interface looks as follows.

```typescript
interface IValidator {
  validate(instruction: ValidateInstruction<any>): Promise<ValidationResult[]>;
}
```

It has only a single method called `validate`, which accepts an instruction that describes what needs to be be validated.

The plugin ships a standard implementation of the `IValidator` interface. This can be injected to manually perform the validation on objects. Note that validator is the core component that executes the validation rules without any connection with the view. This is the main difference between validator and validation controller. The following example shows how to use it.

```typescript
import { resolve } from 'aurelia';
import { IValidationRules, IValidator, ValidateInstruction } from '@aurelia/validation';
import { Person } from './person';

export class AwesomeComponent {

  private person: Person;
  private errors: string[];

  public constructor(
     private validator: IValidator = resolve(IValidator),
     validationRules: IValidationRules = resolve(IValidationRules)
  ) {
      this.person = new Person('', 42, '', [], { line1: '', city: '', pin: 1234 });
      validationRules
        .on(this.person)
          .ensure("name")
            .required();
    }

  public async submit(){
    const result = await this.validator.validate(new ValidateInstruction(this.person));
    console.log(result);
    this.errors = result.filter((r) => !r.valid).map((r) => r.message);
  }
}
```

{% embed url="https://stackblitz.com/github/aurelia/docs-demos/tree/main/examples/validation/validator?file=src/my-app.ts" %}

> An important aspect of the demo above is that it shows how to use `@aurelia/validation` without the `@aurelia/validation-html`.

Let us now focus on the `ValidateInstruction`, which basically instructs the validator, on what to validate. The instruction can be manipulated using the following optional class properties.

* `object`: The object to validate.
* `propertyName`: The property name to validate.
* `rules`: The specific rules to execute.
* `objectTag`: When present instructs to validate only specific ruleset defined for a object. Tagging is discussed in detail in the [tagging rules guide](tagging-rules.md)
* `propertyTag`: When present instructs to validate only specific ruleset for a property. Tagging is discussed in detail in the [same guide](tagging-rules.md)

Some of the useful combinations are as follows.

| `object` | `propertyName` | `rules` | `objectTag` | `propertyTag` | Details                                                                                    |
| -------- | -------------- | ------- | ----------- | ------------- | ------------------------------------------------------------------------------------------ |
| ✔        |                |         |             |               | The default ruleset defined on the instance or the class are used for validation.          |
| ✔        | ✔              |         |             |               | Only the rules defined for the particular property are used for validation.                |
| ✔        |                | ✔       | -           |               | Only the specified rules are used for validation.                                          |
| ✔        | ✔              | ✔       | -           |               | Only the specified rules that are associated with the property are used for validation.    |
| ✔        |                |         | ✔           |               | Only the tagged ruleset for the object is used for validation.                             |
| ✔        | ✔              |         | ✔           |               | Only the rules for the property in the tagged ruleset are used for validation.             |
| ✔        | ✔              |         | ✔           | ✔             | Only the tagged rules for the property in the tagged ruleset for the object are validated. |

Note that in the presence of `rules` the `objectTag` is ignored. However, we strongly encourage the usage of tags for executing specific set of rules. You can find more details on tagging in the [tagging rules](tagging-rules.md) section. Note that the validate instruction is also respected by the [validation controller](validation-controller.md).
