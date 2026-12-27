[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/ts-jest.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/ts-jest)
# @aurelia/ts-jest

The Jest transformer for Aurelia 2 projects written in TypeScript. It handles components and HTML templates, and uses ts-jest.

See [Testing](https://docs.aurelia.io/developer-guides/testing/overview) in the Aurelia guide.

## Installing

For the latest stable version:

```bash
npm i -D @aurelia/ts-jest
```

## Usage

In `jest.config.js` or `package.json`:

```js
"transform": {
  "\\.(ts|html)$": "@aurelia/ts-jest"
}
```

`ts-jest` doesn't work with TypeScript 7 yet. If your project uses TypeScript 7, install version 6 instead: `npm i -D typescript@6`.

If a component has a stylesheet, its tests load that file, too, and Jest can't read it. Stub it with [`jest-transform-stub`](https://www.npmjs.com/package/jest-transform-stub):

```js
"transform": {
  "\\.(ts|html)$": "@aurelia/ts-jest",
  "\\.css$": "jest-transform-stub"
}
```

Use ShadowDOM:

```js
"transform": {
  "\\.(ts|html)$": ["@aurelia/ts-jest", { "defaultShadowOptions": { "mode": "open" } }]
}
```

Use CSS Modules:

```js
"transform": {
  "\\.(ts|html)$": ["@aurelia/ts-jest", { "useCSSModule": true }]
}
```
