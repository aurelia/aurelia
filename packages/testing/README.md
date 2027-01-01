[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/testing.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/testing)
# @aurelia/testing

Helpers for testing Aurelia 2 components. They render a component in a test and check the result.

## Installing

For the latest stable version:

```bash
npm i -D @aurelia/testing @aurelia/platform-browser
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to each Aurelia package, as in `@aurelia/testing@2.0.0`.

## Usage

Your test runner has to compile components: Vitest with [`@aurelia/vite-plugin`](https://www.npmjs.com/package/@aurelia/vite-plugin), Jest with [`@aurelia/ts-jest`](https://www.npmjs.com/package/@aurelia/ts-jest) or [`@aurelia/babel-jest`](https://www.npmjs.com/package/@aurelia/babel-jest). It also has to provide a DOM, such as the `jsdom` environment. In your test setup file, tell Aurelia about the DOM:

```ts
import { BrowserPlatform } from '@aurelia/platform-browser';
import { setPlatform } from '@aurelia/testing';

const platform = new BrowserPlatform(window);
setPlatform(platform);
BrowserPlatform.set(globalThis, platform);
```

In a test, `createFixture()` renders a template and returns helpers, such as `assertText` and `trigger`:

```ts
import { createFixture } from '@aurelia/testing';
import { it } from 'vitest'; // With Jest, remove this line
import { HelloName } from '../src/hello-name';

it('greets by name', async () => {
  const { assertText, stop } = await createFixture(
    '<hello-name name="Ada"></hello-name>',
    {},
    [HelloName],
  ).started;

  assertText('Hello Ada!', { compact: true });

  await stop(true);
});
```

After an event, such as `trigger.click('button')`, wait with `await tasksSettled()` from `@aurelia/runtime` before you check the page. See [Testing](https://docs.aurelia.io/developer-guides/testing/overview) in the Aurelia guide.
