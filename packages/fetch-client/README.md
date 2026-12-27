[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/fetch-client.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/fetch-client)
# @aurelia/fetch-client

An HTTP client for Aurelia 2, based on the Fetch API, with interceptors and retries.

## Installing

For the latest stable version:

```bash
npm i @aurelia/fetch-client
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to the command, as in `npm i @aurelia/fetch-client@2.0.0`.

## Usage

You don't need to register anything. Inject the client where you need it, for example, in a service:

```ts
import { resolve } from 'aurelia';
import { IHttpClient, json } from '@aurelia/fetch-client';

export class UserService {
  http = resolve(IHttpClient);

  async getUsers() {
    const response = await this.http.get('/api/users');
    return response.json();
  }

  addUser(name: string) {
    return this.http.post('/api/users', json({ name }));
  }
}
```

As with `fetch`, an error status such as 404 doesn't throw anything. If you configure the client with `rejectErrorResponses()`, it throws the `Response`.

See [Fetch Client](https://docs.aurelia.io/aurelia-packages/fetch-client/overview) in the Aurelia guide.
