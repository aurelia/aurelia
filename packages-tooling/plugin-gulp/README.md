[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/plugin-gulp.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/plugin-gulp)
# @aurelia/plugin-gulp

The Gulp plugin for Aurelia 2. It turns classes and HTML templates into components.

## Installing

For the latest stable version:

```bash
npm i -D @aurelia/plugin-gulp
```

## Usage

In `gulpfile.js`, for a project that uses Babel:

```js
const gulp = require('gulp');
const babel = require('gulp-babel');
const au2 = require('@aurelia/plugin-gulp').default;

// For js or ts files
function scripts() {
  return gulp.src('src/**/*.js')
    .pipe(au2()) // inject aurelia conventions
    .pipe(babel())
    .pipe(gulp.dest('dist'));
}

// For html files. Each one becomes a module, such as my-app.html.js
function templates() {
  return gulp.src('src/**/*.html')
    .pipe(au2())
    .pipe(gulp.dest('dist'));
}

exports.default = gulp.parallel(scripts, templates);
```

Aurelia adds a decorator to every component. So Babel needs [`@babel/plugin-proposal-decorators`](https://www.npmjs.com/package/@babel/plugin-proposal-decorators), for example in `babel.config.json`:

```json
{
  "presets": [["@babel/preset-env", { "modules": false }]],
  "plugins": [["@babel/plugin-proposal-decorators", { "version": "2023-11" }]]
}
```

If you want to use Shadow DOM or CSS modules, pass options for the HTML files:

```js
// available defaultShadowOptions are { mode: 'open' }, or { mode: 'closed' }, or null (default).
// by default, option useCSSModule is false. https://github.com/css-modules/css-modules
// Normally you would not use ShadowDOM and CSSModule together, but our tooling doesn't prevent you from doing that.
au2({ defaultShadowOptions: { mode: 'open' }, useCSSModule: false })
```

The browser can't load the output files directly. They still need a bundler, such as [Dumber](https://dumber.js.org). Give it the stylesheets of your components as well.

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
