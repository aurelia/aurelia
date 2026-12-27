[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/state.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/state)
# @aurelia/state

State management for Aurelia 2. Templates bind to a store, and actions change its state.

## Installing

For the latest stable version:

```bash
npm i @aurelia/state
```

## Multiple Stores

Register additional stores with `withStore()`, and give each one a name:

```ts
import Aurelia from 'aurelia';
import { StateDefaultConfiguration } from '@aurelia/state';

Aurelia.register(
  StateDefaultConfiguration
    .init({ counter: 0 }) // default store
    .withStore('users', { users: [] }),
);
```

In templates, target a specific store with the `& state:'name'`:

```html
<div textcontent.state="users.length & state:'users'"></div>
<button click.dispatch="{ type: 'reload' } & state:'users'">Refresh Users</button>
```

Other integrations understand named stores as well:

```ts
import { fromState } from '@aurelia/state';

class UserPanel {
  @fromState('users', state => state.users)
  users!: User[];
}
```

Binding behavior accepts an argument for the store identifier:

```html
<span textcontent.bind="name & state:'users'"></span>
```
