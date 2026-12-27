[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/ui-virtualization.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/ui-virtualization)
# @aurelia/ui-virtualization

List virtualization for Aurelia 2. It renders only the visible rows of a long list, plus a few more.

## Installing

For the latest stable version:

```bash
npm i @aurelia/ui-virtualization
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/ui-virtualization@2.0.0`.

## Usage

Register it in `main.ts`:

```ts
import Aurelia from 'aurelia';
import { DefaultVirtualizationConfiguration } from '@aurelia/ui-virtualization';
import { MyApp } from './my-app';

Aurelia
  .register(DefaultVirtualizationConfiguration)
  .app(MyApp)
  .start();
```

Then, in a template, use `virtual-repeat.for` inside a `<div>` that scrolls:

```html
<div style="height: 400px; overflow: auto">
  <div virtual-repeat.for="item of items">${item.name}</div>
</div>
```

By default, all rows must have the same height. For a `<ul>` or a `<table>`, put the scrolling `<div>` around it.

See [UI virtualization](https://docs.aurelia.io/developer-guides/ui-virtualization) in the Aurelia guide.
