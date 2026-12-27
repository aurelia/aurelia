[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/i18n.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/i18n)
# @aurelia/i18n

Internationalization for Aurelia 2, based on i18next. It translates text and formats numbers, dates, and relative times.

## Installing

For the latest stable version:

```bash
npm i @aurelia/i18n
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/i18n@2.0.0`.

## Usage

Register it in `main.ts`, along with your translations:

```ts
import Aurelia from 'aurelia';
import { I18nConfiguration } from '@aurelia/i18n';
import { MyApp } from './my-app';

Aurelia
  .register(I18nConfiguration.customize(options => {
    options.initOptions = {
      lng: 'en',
      resources: {
        en: { translation: { greeting: 'Hello' } },
        de: { translation: { greeting: 'Hallo' } },
      },
    };
  }))
  .app(MyApp)
  .start();
```

Then, use a translation key in a template:

```html
<h1 t="greeting"></h1>
```

A component can change the language, for example, when a button is clicked:

```ts
import { resolve } from 'aurelia';
import { I18N } from '@aurelia/i18n';

export class MyApp {
  i18n = resolve(I18N);

  switchToGerman() {
    return this.i18n.setLocale('de');
  }
}
```

See [i18n Internationalization](https://docs.aurelia.io/aurelia-packages/internationalization) in the Aurelia guide.
