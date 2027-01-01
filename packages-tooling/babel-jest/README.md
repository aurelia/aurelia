[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/babel-jest.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/babel-jest)
# @aurelia/babel-jest

The Jest transformer for Aurelia 2 projects written in JavaScript. It handles components and HTML templates, and uses babel-jest.

See [Testing](https://docs.aurelia.io/developer-guides/testing/overview) in the Aurelia guide.

## Installing

For the latest stable version:

```bash
npm i -D @aurelia/babel-jest
```

## Usage

In `jest.config.js` or `package.json`:

```js
"transform": {
  "\\.(js|html)$": "@aurelia/babel-jest"
}
```

Aurelia adds a decorator to every component. So Babel needs [`@babel/plugin-proposal-decorators`](https://www.npmjs.com/package/@babel/plugin-proposal-decorators), for example in `babel.config.json`:

```json
{
  "presets": [["@babel/preset-env", { "targets": { "node": "current" } }]],
  "plugins": [["@babel/plugin-proposal-decorators", { "version": "2023-11" }]]
}
```

If a component has a stylesheet, its tests load that file, too, and Jest can't read it. Stub it with [`jest-transform-stub`](https://www.npmjs.com/package/jest-transform-stub):

```js
"transform": {
  "\\.(js|html)$": "@aurelia/babel-jest",
  "\\.css$": "jest-transform-stub"
}
```

Use ShadowDOM:

```js
"transform": {
  "\\.(js|html)$": ["@aurelia/babel-jest", { "defaultShadowOptions": { "mode": "open" } }]
}
```

Use CSS Modules:

```js
"transform": {
  "\\.(js|html)$": ["@aurelia/babel-jest", { "useCSSModule": true }]
}
```
