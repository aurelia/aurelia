[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/runtime.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/runtime)
# @aurelia/runtime

The part of Aurelia 2 that observes data, evaluates expressions, and queues tasks.

This package is included with [`aurelia`](https://www.npmjs.com/package/aurelia), which re-exports the parts that applications use most: `observable`, `computed`, `batch`, and `queueTask`. If `aurelia` doesn't export what you need, install this package as well. See [Observation](https://docs.aurelia.io/getting-to-know-aurelia/observation) and [Task Queue](https://docs.aurelia.io/getting-to-know-aurelia/task-queue) in the Aurelia guide.

## Installing

For the latest stable version:

```bash
npm i @aurelia/runtime
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/runtime@2.0.0`.
