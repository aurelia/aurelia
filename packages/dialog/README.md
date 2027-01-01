[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/dialog.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/dialog)

# @aurelia/dialog

Dialogs for Aurelia 2. The dialog service opens any component as a dialog and returns the result.

## Installing

For the latest stable version:

```bash
npm i @aurelia/dialog
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/dialog@2.0.0`.

## Usage

Register it in `main.ts`:

```ts
import Aurelia from 'aurelia';
import { DialogConfigurationStandard } from '@aurelia/dialog';
import { MyApp } from './my-app';

Aurelia
  .register(DialogConfigurationStandard)
  .app(MyApp)
  .start();
```

Any component can be a dialog. Here's an example, `confirm-delete.ts`:

```ts
import { resolve } from 'aurelia';
import { IDialogController } from '@aurelia/dialog';

export class ConfirmDelete {
  controller = resolve(IDialogController);
  fileName = '';

  activate(fileName: string) {
    this.fileName = fileName;
  }
}
```

Its template is `confirm-delete.html`:

```html
<p>Delete ${fileName}?</p>
<button click.trigger="controller.cancel()">Cancel</button>
<button click.trigger="controller.ok()">Delete</button>
```

Open it from another component, and wait for the result:

```ts
import { resolve } from 'aurelia';
import { IDialogService } from '@aurelia/dialog';
import { ConfirmDelete } from './confirm-delete';

export class MyApp {
  dialogs = resolve(IDialogService);

  async deleteFile(fileName: string) {
    const { status } = await this.dialogs
      .open({ component: ConfirmDelete, model: fileName })
      .whenClosed();

    if (status === 'ok') {
      // Delete the file
    }
  }
}
```

See [Dialog](https://docs.aurelia.io/aurelia-packages/dialog) in the Aurelia guide.
