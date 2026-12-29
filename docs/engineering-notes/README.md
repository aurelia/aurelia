# Engineering Documentation

For initial instructions on setting up this repo, building, and running tests, see [building and testing Aurelia](../user-docs/community-contribution/building-and-testing-aurelia.md). Additional information can be found below but remember that these docs are a work in progress, so any information below is overridden by the most up to date documentation in the user documentation linked above.

----

These docs cover more detailed aspects of Aurelia which are useful for those implementing framework features and fixing bugs.

- [Building and Testing](#building-and-testing)

## Building and testing

In order to build Aurelia, ensure that you have [Git](https://git-scm.com/downloads), and [Node.js](https://nodejs.org/) and npm in the versions that the root `package.json` names.

The tests for core packages run in Chrome and in Node. Build them first with `npm run build` in the `packages/__tests__` folder. Then run one of these there:

```
npm run test-chrome
node z-scripts/run-node-tests.cjs "*"
```

This documentation will be expanded upon in the future.
