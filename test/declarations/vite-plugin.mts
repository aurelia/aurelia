import au, { type AureliaPluginOptions, type TemplateAssetOptions } from '@aurelia/vite-plugin';
import * as plugin from '@aurelia/vite-plugin';
import { defineConfig } from 'vite';

const assets: TemplateAssetOptions = { onMissing: 'warn' };
const options: AureliaPluginOptions = { useDev: true, templateAssets: assets };
defineConfig({ plugins: [au(options)] });
plugin.default();
// @ts-expect-error the ESM default is the factory, not a CommonJS namespace
au.default();
// @ts-expect-error useDev must be a boolean
au({ useDev: 'yes' });
