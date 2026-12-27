[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/webpack-loader.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/webpack-loader)
# @aurelia/webpack-loader

The webpack loader for Aurelia 2. It turns classes and HTML templates into components and supports hot module replacement.

## Installing

For the latest stable version:

```bash
npm i -D @aurelia/webpack-loader
```

## Usage

In `webpack.config.js`:

```js
module: {
  rules: [
    // For apps in esnext with babel
    { test: /\.js$/i, use: ['babel-loader', '@aurelia/webpack-loader'], exclude: /node_modules/ },
    // For apps in TypeScript with ts-loader
    { test: /\.ts$/i, use: ['ts-loader', '@aurelia/webpack-loader'], exclude: /node_modules/ },
    // For apps don't want to use ShadowDOM or CSSModule
    { test: /\.html$/i, use: '@aurelia/webpack-loader', exclude: /node_modules/ }
  ]
}
```

If you want to use Shadow DOM or CSS modules, use this rule for `.html` files instead. Don't keep both, or each template is compiled twice.

```js
{
  test: /\.html$/i,
  use: {
    loader: '@aurelia/webpack-loader',
    options: {
      // available defaultShadowOptions are { mode: 'open' }, or { mode: 'closed' }, or null (default).
      defaultShadowOptions: { mode: 'open' },
      // by default, option useCSSModule is false. https://github.com/css-modules/css-modules
      // Normally you would not use ShadowDOM and CSSModule together, but our tooling doesn't prevent you from doing that.
      useCSSModule: false
    }
  },
  exclude: /node_modules/
}
```

For apps in TypeScript, an extra typing definition is required for html module. You can add following file to your typing folder.

`html.d.ts`
```ts
declare module '*.html' {
  import { IContainer, PartialBindableDefinition } from 'aurelia';
  export const name: string;
  export const template: string;
  export default template;
  export const dependencies: string[];
  export const containerless: boolean | undefined;
  export const bindables: Record<string, PartialBindableDefinition>;
  export const shadowOptions: { mode: 'open' | 'closed' } | undefined;
  export function register(container: IContainer): void;
}
```
