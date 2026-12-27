[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/template-compiler.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/template-compiler)
# @aurelia/template-compiler

The part of Aurelia 2 that compiles templates into instructions for the runtime.

## Installing

For the latest stable version:

```bash
npm i @aurelia/template-compiler
```

## SSR integration

Compiler and AOT producers should follow the [SSR producer protocol](https://github.com/aurelia/aurelia/blob/master/packages/runtime-html/README.md#ssr-producer-protocol) for native textarea/title content instructions and serialized output.
