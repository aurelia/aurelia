[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/router.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/router)
# @aurelia/router

The router for Aurelia 2. It shows the component that matches the URL, and supports child routes, parameters, and navigation hooks.

## Installing

For the latest stable version:

```bash
npm i @aurelia/router
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/router@2.0.0`.

## Usage

Register the router in `main.ts`:

```ts
import Aurelia from 'aurelia';
import { RouterConfiguration } from '@aurelia/router';
import { MyApp } from './my-app';

Aurelia
  .register(RouterConfiguration)
  .app(MyApp)
  .start();
```

In `my-app.ts`, give each page a path. `Home` and `About` are components like any other.

```ts
import { route } from '@aurelia/router';
import { About } from './about';
import { Home } from './home';

@route({
  routes: [
    { path: ['', 'home'], component: Home, title: 'Home' },
    { path: 'about', component: About, title: 'About' },
  ],
})
export class MyApp {}
```

The pages appear in the `<au-viewport>` element in `my-app.html`:

```html
<nav>
  <a href="/home">Home</a>
  <a href="/about">About</a>
</nav>

<au-viewport></au-viewport>
```

Your `index.html` needs `<base href="/">` in its `<head>`. If your application is in a subfolder, use that folder instead, as in `<base href="/my-app/">`.

See [Getting started with the router](https://docs.aurelia.io/router/getting-started) in the Aurelia guide.
