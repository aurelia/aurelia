import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import aurelia, { type AureliaPluginOptions } from '@aurelia/vite-plugin';
import type { Plugin } from 'vite';

test.use({ deviceScaleFactor: 2 });

test('rewrites template assets and preserves ignored or missing references', async function ({ page, baseURL }) {
  await page.goto(baseURL!, { waitUntil: 'networkidle' });

  const asset = page.locator('#template-asset');
  await expect(asset).toBeVisible();
  await expect(asset).toHaveJSProperty('complete', true);
  expect(await asset.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(asset).toHaveAttribute('src', /^data:image\/svg\+xml/);

  const ignoredAsset = page.locator('#ignored-template-asset');
  await expect(ignoredAsset).toBeVisible();
  await expect(ignoredAsset).not.toHaveAttribute('au-vite-ignore');
  await expect(ignoredAsset).toHaveAttribute('src', './ignored-logo.svg');
  expect(await ignoredAsset.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  const missingAsset = page.locator('#missing-template-asset');
  await expect(missingAsset).toHaveJSProperty('complete', true);
  await expect(missingAsset).toHaveAttribute('src', './missing-logo.svg');
  expect(await missingAsset.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(0);
});

for (const selector of ['#template-asset', '#single-quoted-template-asset']) {
  test(`preserves the inlined SVG in ${selector}`, async function ({ page, baseURL }) {
    await page.goto(baseURL!, { waitUntil: 'networkidle' });

    const asset = page.locator(selector);
    await expect(asset).toHaveJSProperty('complete', true);
    expect(await asset.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(120);

    // Inlining introduces quotes and entities that a plain file path never had.
    // Read the browser's parsed URL so this also catches HTML attribute corruption.
    expect(await asset.evaluate(async (image: HTMLImageElement) => {
      const svg = new DOMParser().parseFromString(await (await fetch(image.src)).text(), 'image/svg+xml');
      return svg.querySelector('title')?.textContent;
    })).toBe('Shapes & colors');
  });
}

test('loads emitted URLs, encoded filenames, and responsive image candidates', async function ({ page, baseURL }) {
  await page.goto(baseURL!, { waitUntil: 'networkidle' });

  const emittedAsset = page.locator('#emitted-template-asset');
  await expect(emittedAsset).toHaveAttribute('src', /\/assets\/aurelia-logo-[\w-]+\.svg(?:\?[^#]*)?#logo$/);
  expect(await emittedAsset.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(120);
  expect(await page.locator('#encoded-template-asset').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(12);

  const responsiveAsset = page.locator('#responsive-template-asset');
  await expect(responsiveAsset).toHaveAttribute('srcset', /^data:image\/svg\+xml,%3Csvg.+ 1x, data:image\/svg\+xml,.+ 2x$/);
  // At 2x density the local candidate must load, rather than falling back to the
  // one-pixel data URL or treating the comma inside that URL as a separator.
  expect(await responsiveAsset.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(60);
});

test('loads CSS, JSON, and HTML references as URLs', async function ({ page, baseURL }) {
  await page.goto(baseURL!, { waitUntil: 'networkidle' });

  await expectResourceContents(page);
  await expect(page.locator('#styled-asset')).toHaveCSS('background-image', /url\("data:image\/svg\+xml/);
});

test('renders HTML-only routes imported from a script', async function ({ page, baseURL }) {
  await page.goto(baseURL!);
  await expectHtmlOnlyRoutes(page);
});

async function expectHtmlOnlyRoutes(page: Page) {
  await expect(page.locator('au-viewport h2')).toHaveText('Overview');
  await page.getByRole('link', { name: 'Details' }).click();
  await expect(page.locator('au-viewport h2')).toHaveText('Details');
}

async function buildWithTemplatePlugin(plugin: Plugin, script?: string, options?: AureliaPluginOptions) {
  const { build } = await import(process.env.VITE_PACKAGE ?? 'vite') as typeof import('vite');
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, rollupOptions: { input: script ? 'src/index.ts' : 'src/app.ts' } },
    plugins: [aurelia(options), plugin, script != null && {
      name: 'test-entry',
      load(id) {
        if (id.endsWith('/src/index.ts')) return script;
      },
    }],
  });
  if (!('output' in result)) throw new Error('Expected a single Vite build.');
  return result.output[0].code;
}

async function runScript(page: Page, plugin: Plugin, script: string) {
  const content = await buildWithTemplatePlugin(plugin, script);
  await page.addScriptTag({ content });
  return JSON.parse(await page.locator('body').innerText());
}

test('respects exact matches and exclusions in aliased raw HTML globs', async ({ page }) => {
  const [exact, filtered] = await runScript(page, {
    name: 'raw-globs',
    config: () => ({ resolve: { alias: { '@pages': resolve('src') } } }),
  }, `
    const exact = import.meta.glob('@pages/overview.html', { query: '?raw', import: 'default', eager: true });
    const filtered = import.meta.glob(['@pages/*.html', '!@pages/details.html'], { query: '?raw', import: 'default', eager: true });
    document.body.textContent = JSON.stringify([Object.values(exact), Object.keys(filtered)]);
  `);

  expect.soft(exact).toEqual([expect.stringContaining('<h2>Overview</h2>')]);
  expect(filtered).toContain('/src/overview.html');
  expect(filtered).not.toContain('/src/details.html');
});

test('lets a query plugin resolve the same HTML file imported as a component', async ({ page }) => {
  let source: string | undefined;
  const [template, register, email] = await runScript(page, {
    name: 'email',
    enforce: 'pre',
    async resolveId(id, importer, options) {
      if (!id.endsWith('?email')) return;
      const file = await this.resolve(id.slice(0, -6), importer, { ...options, skipSelf: true });
      source = file?.id;
      return file && `${file.id}?raw`;
    },
  }, `
    import * as Overview from './overview.html';
    import email from './overview.html?email';
    document.body.textContent = JSON.stringify([Overview.template, typeof Overview.register, email]);
  `);
  expect(source).toMatch(/\/src\/overview\.html$/);
  expect(template).toContain('<h2>Overview</h2>');
  expect(register).toBe('function');
  expect(email).toEqual(template);
});

test('keeps external HTML imports relative in the emitted script', async () => {
  const code = await buildWithTemplatePlugin({
    name: 'external-html',
    config: () => ({ build: { rollupOptions: { external: ['./overview.html', './details.html'] } } }),
  }, `
    import * as Overview from './overview.html';
    console.log(Overview, () => import('./details.html'));
  `);
  expect(code).toContain('../overview.html');
  expect(code).toContain('../details.html');
});

test('lets a template compiler resolve the original HTML behind its own query', async function () {
  const query = '?compile';
  let source: string | undefined;
  await buildWithTemplatePlugin({
    name: 'template-compiler',
    enforce: 'pre',
    async resolveId(id, importer, options) {
      if (!id.endsWith(query)) return;
      const file = await this.resolve(id.slice(0, -query.length), importer, { ...options, skipSelf: true });
      source = file?.id;
      return '\0compiled-view';
    },
    load(id) {
      if (id === '\0compiled-view') return 'export const template = "<p>Compiled</p>";';
    },
  }, undefined, { transformHtmlImportSpecifier: id => id + query });
  expect(source).toMatch(/\/src\/app\.html$/);
});

test('preserves metadata from a second plugin resolving an HTML-only route', async function () {
  let template = '';
  await buildWithTemplatePlugin({
    name: 'route-metadata',
    enforce: 'pre',
    async resolveId(id, importer, options) {
      if (id !== './overview.html') return;
      const file = await this.resolve(id, importer, { ...options, skipSelf: true });
      if (file) return { ...file, meta: { page: 'overview' } };
    },
    transform(code, id) {
      if (this.getModuleInfo(id)?.meta.page === 'overview') template = code;
    },
  });
  expect(template).toContain('<h2>Overview</h2>');
});

test('fails a production build when missing template assets are errors', async function () {
  const { build } = await import(process.env.VITE_PACKAGE ?? 'vite') as typeof import('vite');
  await expect(build({
    root: process.cwd(),
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
    },
    plugins: [aurelia({ templateAssets: { onMissing: 'error' } })],
  })).rejects.toThrow(/Unable to resolve template asset "\.\/missing-logo\.svg"/);
});

test('rewrites template assets during development', async function ({ page }) {
  const { createServer } = await import(process.env.VITE_PACKAGE ?? 'vite') as typeof import('vite');
  const server = await createServer({
    root: process.cwd(),
    configFile: false,
    logLevel: 'silent',
    server: {
      host: '127.0.0.1',
      port: 0,
    },
    plugins: [aurelia()],
  });

  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (address == null || typeof address === 'string') {
      throw new Error('Unable to determine the Vite development server address.');
    }

    await page.goto(`http://127.0.0.1:${address.port}`, { waitUntil: 'networkidle' });

    const asset = page.locator('#template-asset');
    await expect(asset).not.toHaveAttribute('src', './assets/aurelia-logo.svg');
    expect(await asset.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    expect(await page.locator('#encoded-template-asset').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(12);
    await expectResourceContents(page);

    const ignoredAsset = page.locator('#ignored-template-asset');
    await expect(ignoredAsset).not.toHaveAttribute('au-vite-ignore');
    await expect(ignoredAsset).toHaveAttribute('src', './ignored-logo.svg');

    await expect(page.locator('#missing-template-asset')).toHaveAttribute('src', './missing-logo.svg');
    await expectHtmlOnlyRoutes(page);
  } finally {
    await server.close();
  }
});

async function expectResourceContents(page: Page) {
  const sprite = page.locator('#template-sprite');
  await expect(sprite).toHaveAttribute('href', /\.svg(?:\?[^#]*)?#marker$/);
  expect(await sprite.evaluate((use: SVGUseElement) => use.getBBox().width)).toBe(12);
  await expect(page.locator('#styled-asset')).toHaveCSS('color', 'rgb(12, 34, 56)');
  expect(await page.locator('#template-manifest').evaluate(async (link: HTMLLinkElement) => {
    return (await fetch(link.href)).json();
  })).toMatchObject({ name: 'Template assets' });
  expect(await page.locator('#template-document').evaluate((object: HTMLObjectElement) => {
    return object.contentDocument?.title;
  })).toBe('Embedded document');
}
