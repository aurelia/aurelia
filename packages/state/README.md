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

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/state@2.0.0`.

## Usage

Register it in `main.ts`, with the initial state and a function that handles the actions:

```ts
import Aurelia from 'aurelia';
import { StateDefaultConfiguration } from '@aurelia/state';
import { MyApp } from './my-app';

const initialState = { count: 0 };

function handleAction(state: typeof initialState, action: any) {
  return action.type === 'increment'
    ? { ...state, count: state.count + 1 }
    : state;
}

Aurelia
  .register(StateDefaultConfiguration.init(initialState, handleAction))
  .app(MyApp)
  .start();
```

In any template, `& state` reads from the store, and `.dispatch` sends an action:

```html
<p>${count & state}</p>
<button click.dispatch="{ type: 'increment' }">Add one</button>
```

Both look up names such as `count` in the store's state, not in the component. For a property of the component, use `$parent`, as in `click.dispatch="{ type: 'add', amount: $parent.amount }"`. Inside a `repeat.for`, `$parent.item` is the current item, and `$parent.$parent.amount` is the property of the component.

On HTML elements, `textcontent.state="count"` is short for `textcontent.bind="count & state"`. For custom attributes such as `if`, and for properties of your own components, use `& state`.

See [State](https://docs.aurelia.io/aurelia-packages/state) in the Aurelia guide.

## Multiple Stores

Register additional stores with `withStore()`. Give each one a name, an initial state, and a function that handles its actions, like `handleAction` above:

```ts
import Aurelia from 'aurelia';
import { StateDefaultConfiguration } from '@aurelia/state';

Aurelia.register(
  StateDefaultConfiguration
    .init({ counter: 0 }) // default store
    .withStore('users', { users: [] }, handleUserAction),
);
```

In templates, target a specific store with `& state:'name'`:

```html
<div textcontent.state="users.length & state:'users'"></div>
<button click.dispatch="{ type: 'reload' } & state:'users'">Refresh Users</button>
```

Other integrations understand named stores as well:

```ts
import { fromState } from '@aurelia/state';

class UserPanel {
  @fromState('users', (state: { users: User[] }) => state.users)
  users!: User[];
}
```

Binding behavior accepts an argument for the store identifier:

```html
<span textcontent.bind="name & state:'users'"></span>
```
