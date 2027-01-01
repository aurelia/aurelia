[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/aurelia.svg?maxAge=3600)](https://www.npmjs.com/package/aurelia)
# aurelia

The Aurelia 2 framework for web applications: components, templates, data binding, and dependency injection.

## Installing

To create a new, ready-to-run application, install the latest LTS version of [Node.js](https://nodejs.org/), and run:

```bash
npx makes aurelia
```

To add Aurelia to an existing project:

```bash
npm i aurelia
```

## Usage

```js
import { Aurelia, CustomElement } from 'aurelia';

const MyApp = CustomElement.define({
  name: 'my-app',
  template: '<input value.bind="user"> <p>Hello ${user}!</p>',
}, class {
  user = 'Ada';
});

Aurelia.app(MyApp).start();
```

Your page needs a `<my-app></my-app>` element. That's where the application appears. With TypeScript, also set `"skipLibCheck": true` in `tsconfig.json`.

Most projects use Aurelia's plugin for [Vite](https://www.npmjs.com/package/@aurelia/vite-plugin) or [webpack](https://www.npmjs.com/package/@aurelia/webpack-loader). With the plugin, a component is a class and a template in two files with the same name, such as the class `MyApp` in `my-app.js` and its template in `my-app.html`, and you don't need `define()`.

See the [Complete Getting Started Guide](https://docs.aurelia.io/getting-started/complete-guide).

## Other packages

Install these separately. All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/router@2.0.0`.

| For | Package |
| --- | --- |
| Routing | [`@aurelia/router`](https://www.npmjs.com/package/@aurelia/router) |
| Form validation | [`@aurelia/validation-html`](https://www.npmjs.com/package/@aurelia/validation-html) |
| Translations | [`@aurelia/i18n`](https://www.npmjs.com/package/@aurelia/i18n) |
| Dialogs | [`@aurelia/dialog`](https://www.npmjs.com/package/@aurelia/dialog) |
| Shared state | [`@aurelia/state`](https://www.npmjs.com/package/@aurelia/state) |
| HTTP requests | [`@aurelia/fetch-client`](https://www.npmjs.com/package/@aurelia/fetch-client) |
| Long lists | [`@aurelia/ui-virtualization`](https://www.npmjs.com/package/@aurelia/ui-virtualization) |
| Native custom elements | [`@aurelia/web-components`](https://www.npmjs.com/package/@aurelia/web-components) |
| Testing | [`@aurelia/testing`](https://www.npmjs.com/package/@aurelia/testing) |
| Migrating from Aurelia 1 | [`@aurelia/compat-v1`](https://www.npmjs.com/package/@aurelia/compat-v1) |

## What this package contains

This is the umbrella package for Aurelia 2. It re-exports selected internals from the following Aurelia 2 packages:

```
@aurelia/expression-parser
@aurelia/kernel
@aurelia/runtime
@aurelia/runtime-html
@aurelia/template-compiler
```

It's designed to simplify app development, and we recommend all app authors to use this package. Ideally, unused Aurelia 2 features will be tree-shaken off by JavaScript bundlers.

If you write an Aurelia plugin, publish it as an ES module, import from `aurelia`, and list `aurelia` in `peerDependencies`. That way, the plugin uses the application's copy of Aurelia instead of bringing its own. See [Building plugins](https://docs.aurelia.io/developer-guides/building-plugins) in the Aurelia guide.
