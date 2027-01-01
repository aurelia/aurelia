[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/webpack-loader.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/webpack-loader)
# @aurelia/webpack-loader

The webpack loader for Aurelia 2. It turns classes and HTML templates into components and supports hot module replacement.

See [Modern Build Tools](https://docs.aurelia.io/developer-guides/bundlers) in the Aurelia guide.

## Installing

For the latest stable version:

```bash
npm i -D @aurelia/webpack-loader
```

Compiled components import three more packages, and pnpm only finds packages that are listed in your `package.json`. If you use pnpm, add them:

```bash
pnpm add @aurelia/kernel @aurelia/metadata @aurelia/runtime-html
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
    { test: /[/\\]src[/\\].+\.html$/i, use: '@aurelia/webpack-loader', exclude: /node_modules/ }
  ]
}
```

Aurelia adds a decorator to every component. If you use Babel, it needs [`@babel/plugin-proposal-decorators`](https://www.npmjs.com/package/@babel/plugin-proposal-decorators), for example in `babel.config.json`:

```json
{
  "presets": [["@babel/preset-env", { "modules": false }]],
  "plugins": [["@babel/plugin-proposal-decorators", { "version": "2023-11" }]]
}
```

If you want to use Shadow DOM or CSS modules, use this rule for `.html` files instead. Don't keep both rules, or each template will be compiled twice.

```js
{
  test: /[/\\]src[/\\].+\.html$/i,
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

With Shadow DOM, a component's stylesheet must not go through `style-loader`, or its styles end up in the page instead of in the component. Use these two rules for `.css` files:

```js
{ test: /\.css$/i, issuer: /\.html$/i, use: 'css-loader' },
{ test: /\.css$/i, issuer: { not: /\.html$/i }, use: ['style-loader', 'css-loader'] }
```

With CSS modules, set `modules: { namedExport: false }` in the options of `css-loader`.

With webpack-dev-server, a changed template appears without a reload. The template of the root component is the exception, so reload the page after you change that one.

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
