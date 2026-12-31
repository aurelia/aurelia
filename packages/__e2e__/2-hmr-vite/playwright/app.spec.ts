import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

test.describe.serial('examples/hmr-webpack-e2e/app.spec.ts', function () {

  test.beforeEach(async ({ page, baseURL }) => {
    page.on('console', msg => console.log(msg.text()));
    test.setTimeout(15000);
    await page.goto(baseURL!, { waitUntil: 'domcontentloaded' });
  });

  test.describe('normal usage', function () {

    test('import aliasing with [as] works', async function ({ page }) {
      await expect(page.locator('text=42')).toBeVisible();
    });
  });

  test.describe('with hmr', function () {
    const contentMap = new Map<string, string>();

    let appFilePath: string;
    let inputFilePath: string;
    let textFilePath: string;
    const rootTemplate = path.resolve(__dirname, '../src/app.html');
    const childTemplate = path.resolve(__dirname, '../src/components/my-input.html');

    [
      rootTemplate,
      childTemplate,
      appFilePath = '../src/app.ts',
      inputFilePath = '../src/components/my-input.ts',
      textFilePath = '../src/components/my-text.html',
    ].forEach(file => {
      const filePath = path.resolve(__dirname, file);
      const originalContent = fs.readFileSync(filePath, { encoding: 'utf-8' });

      contentMap.set(filePath, originalContent);
    });

    let reloads: number;
    test.beforeEach(({ page }) => {
      reloads = 0;
      page.on('framenavigated', frame => {
        if (frame === page.mainFrame()) ++reloads;
      });
    });

    async function save(file: string, contents: string) {
      // Vite's watcher coalesces writes to the same file within 50 ms.
      await new Promise(resolve => setTimeout(resolve, 100));
      fs.writeFileSync(file, contents);
    }

    test.afterEach(async () => {
      for (const [filePath, originalContent] of contentMap) {
        if (fs.readFileSync(filePath, 'utf8') !== originalContent) {
          await save(filePath, originalContent);
        }
      }
    });

    test('reloads once per root template edit without recreating the app on the old page', async ({ page }) => {
      await expect(page.locator('app > div')).toHaveText('Hello World!');
      await save(rootTemplate, '<h1>First</h1>');
      await expect(page.locator('app > h1')).toHaveText('First');
      expect(reloads).toBe(1);

      await save(rootTemplate, '<h1>Second</h1>');
      await expect(page.locator('app > h1')).toHaveText('Second');
      expect(reloads).toBe(2);
      expect(await page.evaluate(() => sessionStorage.getItem('appCreations'))).toBe('3');
    });

    test('recovers after a root template edit prevents startup', async ({ page }) => {
      await expect(page.locator('app > div')).toHaveText('Hello World!');
      const error = page.waitForEvent('pageerror');
      await save(rootTemplate, '<h1 textcontent.bind="("></h1>');
      expect((await error).message).toContain('AUR0155');
      expect(reloads).toBe(1);

      await save(rootTemplate, '<h1>Corrected</h1>');
      await expect(page.locator('app > h1')).toHaveText('Corrected');
      expect(reloads).toBe(2);
    });

    test('reloads when a separate edit adds only the root template import', async ({ page }) => {
      await expect(page.locator('app > div')).toHaveText('Hello World!');
      const element = '<my-text text="hello"></my-text>';
      await save(rootTemplate, element);
      await expect(page.locator('app > my-text')).toHaveText('');
      expect(reloads).toBe(1);

      await save(rootTemplate, `<import from="./components/my-text.html"></import>${element}`);
      await expect(page.locator('app > my-text')).toHaveText('42');
      expect(reloads).toBe(2);
    });

    test('keeps updating a child after a class edit adds a created field', async ({ page }) => {
      await expect(page.locator('app p')).toHaveText('Hello 2!');
      await page.fill('input', 'draft');
      const child = path.resolve(__dirname, inputFilePath);
      await save(child, contentMap.get(child)!.replace('export class MyInput {', 'export class MyInput { created = () => {};'));
      await page.waitForFunction(() => sessionStorage.getItem('inputCreations') === '2');

      await save(childTemplate, `<p>First: \${value}</p>`);
      await expect(page.locator('app p')).toHaveText('First: Hello 2!');
      await save(childTemplate, `<p>Second: \${value}</p>`);
      await expect(page.locator('app p')).toHaveText('Second: Hello 2!');
      expect(await page.evaluate(() => sessionStorage.getItem('inputCreations'))).toBe('4');
      expect(await page.evaluate(() => sessionStorage.getItem('appCreations'))).toBe('1');
      await expect(page.locator('input')).toHaveValue('draft');
    });

    test('preserves input through repeated child template edits and a root class edit', async ({ page }) => {
      await expect(page.locator('app p')).toHaveText('Hello 2!');
      await page.fill('input', 'draft');
      await save(childTemplate, `<p>Updated: \${value}</p>`);
      await expect(page.locator('app p')).toHaveText('Updated: Hello 2!');
      await save(childTemplate, `<p>Updated again: \${value}</p>`);
      await expect(page.locator('app p')).toHaveText('Updated again: Hello 2!');
      expect(await page.evaluate(() => sessionStorage.getItem('inputCreations'))).toBe('3');
      const app = path.resolve(__dirname, appFilePath);
      await save(app, contentMap.get(app)!.replace('export class App {', 'export class App { id = 1;'));
      await page.waitForFunction(() => sessionStorage.getItem('appCreations') === '2');
      await expect(page.locator('input')).toHaveValue('draft');
      expect(reloads).toBe(0);
    });

    test(`rerenders without flushing <input> state`, async function ({ page }) {

      await expect(page.locator('app > div')).toHaveText('Hello World!');
      await page.fill('input', 'abc');
      await expect(page.locator('input')).toHaveValue('abc');

      const newContent = `import { IEventAggregator, resolve } from '@aurelia/kernel';

    export class App {
      public message = ''
      public id = 1;

      private readonly ea: IEventAggregator = resolve(IEventAggregator);
      public constructor(){
        (window as any).app = this;
      }
    }
    `;
      fs.writeFileSync(path.resolve(__dirname, appFilePath), newContent, { encoding: 'utf-8' });

      await new Promise(r => setTimeout(r, 10000));
      expect(await page.evaluate('window.app?.id')).toEqual(1);

      await expect(page.locator('app > div')).toHaveText('Hello World!');
      await expect(page.locator('input')).toHaveValue('abc');
    });

    test(`multiple rerenders without flushing <input> state`, async function ({ page }) {
      await expect(page.locator('app > div')).toHaveText('Hello World!');
      await page.fill('input', 'abc');
      await expect(page.locator('input')).toHaveValue('abc');

      const firstEdit = `import { IEventAggregator, resolve } from '@aurelia/kernel';

    export class App {
      public message = ''
      public id = 1;

      private readonly ea: IEventAggregator = resolve(IEventAggregator);
      public constructor(){
        (window as any).app = this;
      }
    }
    `;

      const secondEdit = `import { IEventAggregator, resolve } from '@aurelia/kernel';

    export class App {
      public message = ''
      public id = 10; // ensure file write triggers hmr

      private readonly ea: IEventAggregator = resolve(IEventAggregator);
      public constructor(){
        (window as any).app = this;
      }
    }
    `;

      fs.writeFileSync(path.resolve(__dirname, appFilePath), firstEdit, { encoding: 'utf-8' });
      // unfortunately more sophsiticated promises based on console.log etc. seems not to work reliably here
      await new Promise(r => setTimeout(r, 1000));

      fs.writeFileSync(path.resolve(__dirname, appFilePath), secondEdit, { encoding: 'utf-8' });
      // unfortunately more sophsiticated promises based on console.log etc. seems not to work reliably here
      await new Promise(r => setTimeout(r, 1000));

      await page.waitForFunction(() => (window as any).app?.id === 10, { timeout: 5000 });
      await expect(page.locator('app > div')).toHaveText('Hello World!');
      await expect(page.locator('input')).toHaveValue('abc');
    });

    test('retains bindable values', async function ({ page }) {
      await expect(page.locator('app p')).toHaveText('Hello 2!');

      const newContent = `import { bindable } from 'aurelia';

    export class MyInput {
        @bindable value = 'hello';
    }
    `;
      fs.writeFileSync(path.resolve(__dirname, inputFilePath), newContent, { encoding: 'utf-8' });

      await expect(page.locator('app p')).toHaveText('Hello 2!');
      await expect(page.locator('textarea')).toHaveValue('Hello 2!');
    });

    test.skip('reloads html only module', async function ({ page }) {
      await expect(page.locator('my-text')).toHaveText('Hello 2!');
      const newContent = `<bindable name="text"></bindable>new: \${text}`;
      await fs.promises.writeFile(path.resolve(__dirname, textFilePath), newContent, { encoding: 'utf-8' });

      // it should, but it's not working in test
      // doing normal app development works???
      await expect(page.locator('my-text')).toHaveText('new: Hello 2!');
    });

    test.skip('invokes binding lifecycle', function () {/* empty */ });
    test.skip('invokes bound lifecycle', function () {/* empty */ });
    test.skip('invokes attaching lifecycle', function () {/* empty */ });
    test.skip('invokes attached lifecycle', function () {/* empty */ });
    test.skip('invokes detaching lifecycle', function () {/* empty */ });
    test.skip('invokes unbinding lifecycle', function () {/* empty */ });
  });
});
