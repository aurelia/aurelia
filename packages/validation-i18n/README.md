[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/validation-i18n.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/validation-i18n)
# @aurelia/validation-i18n

Translates validation messages in Aurelia 2, using @aurelia/i18n.

## Installing

For the latest stable version:

```bash
npm i @aurelia/i18n @aurelia/validation @aurelia/validation-html @aurelia/validation-i18n
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to each Aurelia package, as in `@aurelia/validation-i18n@2.0.0`.

## Usage

In `main.ts`, register `ValidationI18nConfiguration` instead of `ValidationHtmlConfiguration` from [`@aurelia/validation-html`](https://www.npmjs.com/package/@aurelia/validation-html):

```ts
import Aurelia from 'aurelia';
import { I18nConfiguration } from '@aurelia/i18n';
import { ValidationI18nConfiguration } from '@aurelia/validation-i18n';
import { MyApp } from './my-app';

Aurelia
  .register(
    I18nConfiguration.customize(options => {
      options.initOptions = {
        lng: 'de',
        resources: {
          en: { translation: { password: 'Password', required: 'Please fill in "${$displayName}".' } },
          de: { translation: { password: 'Passwort', required: 'Bitte "${$displayName}" ausfüllen.' } },
        },
      };
    }),
    ValidationI18nConfiguration,
  )
  .app(MyApp)
  .start();
```

Each message is looked up by rule name, and each field label by property name. See [I18n Internationalization](https://docs.aurelia.io/aurelia-packages/validation/i18n-internationalization) in the Aurelia guide.
