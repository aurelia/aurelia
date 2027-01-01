[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/platform-browser.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/platform-browser)
# @aurelia/platform-browser

The part of Aurelia 2 that provides access to window, document, and other browser globals.

This package is included with [`aurelia`](https://www.npmjs.com/package/aurelia). In tests, you use it to give Aurelia the test environment's `window`. See [Testing](https://docs.aurelia.io/developer-guides/testing/overview) in the Aurelia guide.

## Installing

For the latest stable version:

```bash
npm i @aurelia/platform-browser
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/platform-browser@2.0.0`.
