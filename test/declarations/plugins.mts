import { DelegateBindingInstruction, ListenerBindingRenderer } from '@aurelia/compat-v1';
import { itTranslationBind, TranslationBindBindingRenderer } from '@aurelia/i18n';
import type { IRenderer } from '@aurelia/runtime-html';
import type { IVirtualRepeater, VirtualRepeat } from '@aurelia/ui-virtualization';

export const delegateRenderer = ListenerBindingRenderer;
declare const renderer: InstanceType<typeof delegateRenderer>;
const listener: IRenderer = renderer;
const target: DelegateBindingInstruction['type'] = renderer.target;
// @ts-expect-error the event delegator is private
renderer._eventDelegator;

declare const translation: InstanceType<typeof TranslationBindBindingRenderer>;
const translationTarget: typeof itTranslationBind = translation.target;
// @ts-expect-error the renderer's target is read-only
translation.target = itTranslationBind;

declare const repeat: VirtualRepeat;
const repeater: IVirtualRepeater = repeat;
// @ts-expect-error only the iterate binding invokes this callback
repeat.handleItemsChangeChange([]);
