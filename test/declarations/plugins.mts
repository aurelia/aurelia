import { DelegateBindingInstruction, ListenerBindingRenderer } from '@aurelia/compat-v1';
import type { IRenderer } from '@aurelia/runtime-html';
import type { IVirtualRepeater, VirtualRepeat } from '@aurelia/ui-virtualization';

export const delegateRenderer = ListenerBindingRenderer;
declare const renderer: InstanceType<typeof delegateRenderer>;
const listener: IRenderer = renderer;
const target: DelegateBindingInstruction['type'] = renderer.target;
// @ts-expect-error the event delegator is private
renderer._eventDelegator;

declare const repeat: VirtualRepeat;
const repeater: IVirtualRepeater = repeat;
// @ts-expect-error only the iterate binding invokes this callback
repeat.handleItemsChangeChange([]);
