import { Aurelia } from 'aurelia';
import { RouterConfiguration, type ITypedNavigationInstruction_string } from '@aurelia/router';

new Aurelia().register(RouterConfiguration);
declare const instruction: ITypedNavigationInstruction_string;
export const instructionType = (input: ITypedNavigationInstruction_string) => input.type;
const value: string = instruction.value;
const kind: 0 = instruction.type;
// @ts-expect-error a string instruction has a specific discriminant
const invalidKind: 99 = instruction.type;
// @ts-expect-error the clone operation is internal
instruction._clone();
