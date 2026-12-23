import { preprocess, preprocessHtmlTemplate, preprocessOptions, preprocessResource, type IFileUnitHost } from '@aurelia/plugin-conventions';

declare const host: IFileUnitHost;
const unit = { path: 'example.html', contents: '<p>Hello</p>' };
const options = preprocessOptions({});
export const result = preprocess(unit, options, host);
if (result !== undefined) {
  const code: string = result.code;
  const mappings: string = result.map.mappings;
  // @ts-expect-error the transformed code is text
  const invalidCode: number = result.code;
  // @ts-expect-error source map mappings are encoded as a string
  const invalidMappings: number = result.map.mappings;
}
preprocessHtmlTemplate(unit, options).code.toUpperCase();
preprocessResource({ path: 'example.ts', contents: '' }, options).map.mappings.toUpperCase();
