[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/platform.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/platform)
# @aurelia/platform

The part of Aurelia 2 that provides access to the global functions of the environment it runs in.

This package is included with [`aurelia`](https://www.npmjs.com/package/aurelia), and most applications never import it directly. In a browser, Aurelia uses [`@aurelia/platform-browser`](https://www.npmjs.com/package/@aurelia/platform-browser), which builds on this package.

## Installing

For the latest stable version:

```bash
npm i @aurelia/platform
```

All Aurelia packages in your project must have the same version. If the others are older, update them as well, for example with `npm update`.
