---
description: Outcome-focused validation scenarios that show how to wire Aurelia's validation controller, rules, and presenters for real forms.
---

# Validation Outcome Recipes

These recipes start with the result you want and walk through the minimal steps to get there with `@aurelia/validation` + `@aurelia/validation-html`.

## 1. Instant inline validation feedback

**Goal:** Highlight invalid inputs as soon as a user edits and leaves a field, with errors listed next to each control.

### Steps

1. Register the HTML adapter as usual:
   ```typescript
   Aurelia.register(ValidationHtmlConfiguration).app(MyApp).start();
   ```
2. In your form component, define rules for the model:
   ```typescript
   import { IValidationRules } from '@aurelia/validation';
   import { IValidationController } from '@aurelia/validation-html';
   import { newInstanceForScope, resolve } from '@aurelia/kernel';

   export class SignupForm {
     person = { name: '', email: '' };
     controller = resolve(newInstanceForScope(IValidationController));

     constructor(private rules = resolve(IValidationRules)) {
       this.rules
         .on(this.person)
         .ensure('name').required()
         .ensure('email').required().email();
     }
   }
   ```
3. Use the `validate` binding behavior with a trigger (`changeOrBlur` validates an edited field on blur, and then on every change) and capture errors with the `validation-errors` attribute:
   ```html
   <form submit.trigger="controller.validate()">
     <div validation-errors.from-view="nameErrors">
       <label>
         Name
         <input value.bind="person.name & validate:'changeOrBlur'">
       </label>
       <ul if.bind="nameErrors?.length">
         <li repeat.for="error of nameErrors">${error.result.message}</li>
       </ul>
     </div>

     <div validation-errors.from-view="emailErrors">
       <label>
         Email
         <input value.bind="person.email & validate:'changeOrBlur'">
       </label>
       <p class="error" repeat.for="error of emailErrors">${error.result.message}</p>
     </div>

     <button>Sign up</button>
   </form>
   ```

### Checklist

- Typing and blurring a field shows validation messages immediately.
- Submitting runs `controller.validate()`. Send the data only if its result has `valid: true`.
- Removing the `validation-errors` attribute stops error collections, confirming the bindings are wired correctly.

## 2. Step-by-step wizard gating

**Goal:** Prevent users from advancing to the next wizard step until the current step’s model is valid, while keeping previous steps untouched.

### Steps

1. Model each step separately and register them with the controller:
   ```typescript
   import { IValidationRules } from '@aurelia/validation';
   import { IValidationController } from '@aurelia/validation-html';
   import { newInstanceForScope, resolve } from '@aurelia/kernel';

   export class CheckoutWizard {
     currentStep: 'shipping' | 'payment' = 'shipping';
     shipping = { street: '', city: '' };
     payment = { cardNumber: '', expiry: '' };
     controller = resolve(newInstanceForScope(IValidationController));

     constructor(private rules = resolve(IValidationRules)) {
       this.rules.on(this.shipping)
         .ensure('street').required()
         .ensure('city').required();

       this.rules.on(this.payment)
         .ensure('cardNumber').required().matches(/^[0-9]{16}$/)
         .ensure('expiry').required();
     }

     async goTo(step: 'shipping' | 'payment') {
       if (step === 'payment') {
         const { valid } = await this.controller.validate({ object: this.shipping });
         if (!valid) return;
       }
       this.currentStep = step;
     }
   }
   ```
2. Bind each step’s inputs to the respective object and call `goTo('payment')` on the “Continue” button.
3. Use `controller.reset(new ValidateInstruction<IValidateable>(this.payment))` (import both names from `@aurelia/validation`) when users move backward so stale errors disappear.

### Checklist

- Clicking “Continue” on shipping does nothing until the required fields pass validation.
- Moving back to shipping clears payment errors (thanks to `controller.reset`).
- Each step validates only its own object, so partial progress is preserved.

## 3. Merge API validation errors

**Goal:** Display server-side validation failures next to the relevant controls after submitting the form.

### Steps

1. Submit the form through the controller so client rules run first:
   ```typescript
   async submit() {
     const result = await this.controller.validate();
     if (!result.valid) return;

     const response = await saveUser(this.person);
     if (!response.ok) {
       const payload = await response.json();
       payload.errors.forEach(err => {
         this.controller.addError(err.message, this.person, err.property);
       });
     }
   }
   ```
2. Store references to server errors (the return value from `addError`) and call `controller.removeError(error)` after the next successful submission or when the user edits that field.

### Checklist

- When the API returns `{ errors: [{ property: 'email', message: 'Email already used' }] }`, the message appears under the email input without reloading.
- Editing the field and re-validating removes the manual error via `removeError`.
- Server-only properties (like `paymentToken`) can still be surfaced by passing a `propertyName` even if there is no binding. `validation-errors` only collects errors of bound inputs, so show these from `controller.results`.

## 4. Validate only changed fields on large forms

**Goal:** Skip expensive validation when only one field changes by using validation triggers strategically.

### Steps

1. Leave the global configuration at the default `focusout` trigger.
2. Override the behavior per binding using `& validate:'manual'` for fields that should only validate on submit.
3. Call `controller.validate({ object: this.model, propertyName: 'taxId' })` inside a watcher or setter when you do want to validate a single property.

### Checklist

- Fields marked with `validate:'manual'` don’t show inline errors until submit.
- Calling `validate({ object, propertyName })` updates only the specified property’s errors.
- Until submit, the controller’s `results` array only contains the results of the fields that were validated.

## 5. Cross-field confirmation (password + confirm password)

**Goal:** Enforce matching values across multiple properties while keeping the error message attached to the confirmation input.

### Steps

1. Define both rules within the same `on(this.account)` chain so the validator has access to the whole object:
   ```typescript
   import { IValidationRules } from '@aurelia/validation';
   import { IValidationController } from '@aurelia/validation-html';
   import { newInstanceForScope, resolve } from '@aurelia/kernel';

   export class AccountForm {
     account = { password: '', confirmPassword: '' };
     controller = resolve(newInstanceForScope(IValidationController));

     constructor(private rules = resolve(IValidationRules)) {
       this.rules.on(this.account)
         .ensure('password')
           .required()
           .minLength(8)
         .ensure('confirmPassword')
           .required()
           .satisfies((value, obj) => value === obj.password)
             .withMessage('Passwords must match');
     }
   }
   ```
2. Bind both inputs with `& validate:'changeOrBlur'`. An edit only validates its own field.
3. In a watcher on the password, call `controller.validate({ object: this.account, propertyName: 'confirmPassword' })` if a confirmation has been entered, so that it is checked against the new password.

### Checklist

- Editing the primary password re-validates the confirmation rule.
- The error message appears under the confirm field, not both fields.
- Submitting the form when passwords differ keeps the user on the form with clear feedback.

## 6. Async validation against a backend

**Goal:** Check username availability by calling an API and surface the response inline without spamming the server.

### Steps

1. Create an async rule that calls your service and returns `true` or `false`:
   ```typescript
   import { IValidationRules } from '@aurelia/validation';
   import { IValidationController } from '@aurelia/validation-html';
   import { newInstanceForScope, resolve } from '@aurelia/kernel';
   import { UserService } from './user-service';

   export class UsernameForm {
     model = { username: '' };
     controller = resolve(newInstanceForScope(IValidationController));

     constructor(private rules = resolve(IValidationRules), private users = resolve(UserService)) {
       this.rules.on(this.model)
         .ensure('username')
           .required()
           .satisfies(async value => {
             if (!value) return true; // required() reports the empty field
             return await this.users.isAvailable(value);
           })
           .withMessage('That username is already taken');
     }

     async checkAvailability() {
       await this.controller.validate({ object: this.model, propertyName: 'username' });
     }
   }
   ```
2. Bind the input with `& validate:'manual'`, so that the default trigger doesn't call the API a second time. Trigger `checkAvailability` from a blur handler or a debounced input event to limit API calls.
3. Display errors with `validation-errors` or `validation-container` as in earlier recipes.

### Checklist

- Valid values resolve quickly and remove the error state.
- The API only executes on your explicit call, and when `controller.validate()` validates the whole form.
- A network error can have a message of its own: catch the exception inside [`satisfiesState`](./state-based-validation.md) and return a separate state.

## Validation flow cheat sheet

| Outcome | Use this controller call | Template helpers |
| --- | --- | --- |
| Validate everything before submit | `controller.validate()` | `& validate` on inputs |
| Validate one object/step | `controller.validate({ object })` | Bind errors via `validation-errors` |
| Validate one property on demand | `controller.validate({ object, propertyName: 'email' })` | `validate:'manual'` on that input |
| Display API errors | `controller.addError(message, object, 'property')` | Render via `validation-errors` |

Refer back to the core docs for deeper dives:
- [Validation controller](./validation-controller.md)
- [Validate binding behavior](./validate-binding-behavior.md)
- [Displaying errors](./displaying-errors.md)
