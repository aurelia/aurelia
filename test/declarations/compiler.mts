import type { IContainer } from '@aurelia/kernel';
import {
  type ICompiledElementComponentDefinition,
  type IElementComponentDefinition,
  type IInstruction,
  ITemplateCompiler,
  TemplateCompiler,
} from '@aurelia/template-compiler';

declare const container: IContainer;
declare const instruction: IInstruction;
const definition = { type: 'custom-element', name: 'status-label' } as const;
const compiled: ICompiledElementComponentDefinition = {
  ...definition,
  template: document.createElement('template'),
  instructions: [[instruction]],
  surrogates: [instruction],
};
const hostType: number = compiled.surrogates[0].type;
const targetType: number = compiled.instructions[0][0].type;
// @ts-expect-error a surrogate entry is a single instruction
compiled.surrogates[0].map(() => 0);
// @ts-expect-error the surrogate list may be frozen
compiled.surrogates.push(instruction);

const compiler = container.get(ITemplateCompiler);
export const forward = (input: IElementComponentDefinition) => compiler.compile(input, container);
const first: number | undefined = forward(definition).surrogates?.[0]?.type;
// @ts-expect-error a definition without a template can pass through unchanged
compiler.compile(definition, container).instructions.length;
const bypass = new TemplateCompiler().compile({ ...definition, template: '<span></span>', needsCompile: false }, container);
// @ts-expect-error skipping compilation does not create surrogate instructions
bypass.surrogates.length;
