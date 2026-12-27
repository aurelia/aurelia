[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/kernel.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/kernel)
# @aurelia/kernel

The foundation of Aurelia 2: dependency injection, logging, and publish/subscribe events.

This package is included with [`aurelia`](https://www.npmjs.com/package/aurelia), which re-exports the parts that applications use most: `resolve`, `DI`, `ILogger`, and `IEventAggregator`. If `aurelia` doesn't export what you need, install this package as well. See [Dependency injection](https://docs.aurelia.io/getting-to-know-aurelia/dependency-injection) in the Aurelia guide.

## Installing

For the latest stable version:

```bash
npm i @aurelia/kernel
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/kernel@2.0.0`.
