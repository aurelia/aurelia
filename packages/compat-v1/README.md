[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/compat-v1.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/compat-v1)
# @aurelia/compat-v1

Keeps some Aurelia 1 syntax, such as .delegate and .call, working in Aurelia 2 while you migrate.

## Installing

For the latest stable version:

```bash
npm i @aurelia/compat-v1
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/compat-v1@2.0.0`.

## Usage

Register it in `main.ts`:

```ts
import Aurelia from 'aurelia';
import { compatRegistration } from '@aurelia/compat-v1';
import { MyApp } from './my-app';

Aurelia
  .register(compatRegistration)
  .app(MyApp)
  .start();
```

You can then use `click.delegate`, `.call`, and `<au-compose view-model.bind="...">` in templates. Some things differ from Aurelia 1: `<compose>` is now `<au-compose>`, `.call` passes its arguments in `$event`, as in `run.call="save($event.item)"`, and `view-model` needs a component class instead of a module path. For use in your classes, the package exports `BindingEngine`, `computedFrom`, and `noView`.

As in Aurelia 1, every `.trigger` and `.delegate` in your application now calls `preventDefault()`, unless the handler returns `true`. When the application starts, the package logs a warning about AST prototype methods. You can ignore it unless your code calls them.

This package doesn't let you run an Aurelia 1 application unchanged. See [Migrating to Aurelia 2](https://docs.aurelia.io/migrating-to-aurelia-2/migrating-to-aurelia-2) in the Aurelia guide.
