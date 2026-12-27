[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](http://www.typescriptlang.org/)
[![CircleCI](https://circleci.com/gh/aurelia/aurelia.svg?style=shield)](https://circleci.com/gh/aurelia/aurelia)
[![npm](https://img.shields.io/npm/v/@aurelia/web-components.svg?maxAge=3600)](https://www.npmjs.com/package/@aurelia/web-components)

# @aurelia/web-components

Use Aurelia 2 components as native custom elements, even on pages without an Aurelia application.

## Installing

For the latest stable version:

```bash
npm i aurelia @aurelia/web-components
npm i -D vite @aurelia/vite-plugin
```

All Aurelia packages in your project must have the same version, so update them together. `npm ls aurelia` shows which one you have. If it isn't the latest, add it to each Aurelia package, as in `@aurelia/web-components@2.0.0`.

## Usage

Here is an example `webcomponents.js` that registers an Aurelia component as a web component:

```js
import { Aurelia } from 'aurelia';
import { IWcElementRegistry } from '@aurelia/web-components';
import { HelloName } from './components/hello-name';

const registry = new Aurelia().container.get(IWcElementRegistry);

// The name of the web component, and the class of the Aurelia component
registry.define('my-hello-name', HelloName);
```

If a component's template uses other components, an `<import>` in the template isn't enough. Register those components first:

```js
import { NameTag } from './components/name-tag';

const registry = new Aurelia()
  .register(NameTag)
  .container.get(IWcElementRegistry);
```

An example `vite.webcomponents.config.js`:

```js
import { defineConfig } from 'vite';
import aurelia from '@aurelia/vite-plugin';

export default defineConfig({
  plugins: [aurelia()], // Compiles the components and their templates
  build: {
    lib: {
      entry: './src/webcomponents.js', // Entry point for the web components
      name: 'MyComponents', // Global name for the library
      fileName: (format) => `my-components.${format}.js`, // Output file name
      cssFileName: 'style', // Vite uses the name of your package otherwise
    },
    rollupOptions: {
      external: [], // Add external dependencies here if needed
      output: {
        globals: {}, // Define global variables for external libraries if any
      },
    },
    outDir: './dist-webcomponents', // Output directory for the web components
  },
});
```
You can also add a separate `buildwc` script to `package.json` for building web components:

```json
"scripts": {
  "buildwc": "vite build --config vite.webcomponents.config.js"
}
```

Then run `npm run buildwc`, copy the resulting files from `dist-webcomponents` to where you need them, and use the `<my-hello-name></my-hello-name>` web component in `index.html`:

```html
<!DOCTYPE html>
<html>
  <head>
    <script src="my-components.es.js" type="module"></script>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <my-hello-name></my-hello-name>
  </body>
</html>
```

If your components have stylesheets and don't use Shadow DOM, the build also writes `style.css`. Otherwise, leave out the `<link>` line.

Open the page through a web server, because browsers don't load modules from a file on disk. For a page that is opened from disk, use `<script src="my-components.umd.js" defer></script>` instead.

See [Web Components](https://docs.aurelia.io/developer-guides/web-components) in the Aurelia guide, which also covers using them inside an Aurelia application.
