[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/validation-html.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/validation-html)
# @aurelia/validation-html

Form validation for Aurelia 2. It checks inputs against rules and shows error messages.

## Installing

For the latest stable version:

```bash
npm i @aurelia/validation @aurelia/validation-html
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to each Aurelia package, as in `@aurelia/validation-html@2.0.0`.

## Usage

Register it in `main.ts`:

```ts
import Aurelia from 'aurelia';
import { ValidationHtmlConfiguration } from '@aurelia/validation-html';
import { MyApp } from './my-app';

Aurelia
  .register(ValidationHtmlConfiguration)
  .app(MyApp)
  .start();
```

Define the rules in a component, such as `sign-up.ts`:

```ts
import { newInstanceForScope, resolve } from 'aurelia';
import { IValidationRules } from '@aurelia/validation';
import { IValidationController } from '@aurelia/validation-html';

export class SignUp {
  controller = resolve(newInstanceForScope(IValidationController));
  password = '';

  constructor() {
    resolve(IValidationRules)
      .on(this)
      .ensure('password')
        .required()
        .minLength(8);
  }

  async save() {
    const result = await this.controller.validate();
    if (result.valid) {
      // Send the form
    }
  }
}
```

In `sign-up.html`, `& validate:'changeOrFocusout'` checks the input when somebody leaves it after a change, and from then on with every change. `<validation-container>` shows the error messages:

```html
<form submit.trigger="save()">
  <validation-container>
    <input type="password" value.bind="password & validate:'changeOrFocusout'">
  </validation-container>
  <p><button>Sign up</button></p>
</form>
```

See [Validation](https://docs.aurelia.io/aurelia-packages/validation) in the Aurelia guide.
