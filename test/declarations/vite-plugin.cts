import plugin = require('@aurelia/vite-plugin');

plugin.default({ useDev: true });
// @ts-expect-error require returns the module, not the factory
plugin();
// @ts-expect-error useDev must be a boolean
plugin.default({ useDev: 'yes' });
