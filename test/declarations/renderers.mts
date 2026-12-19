import { DefaultRenderers, type IHydratableController, ListenerBindingRenderer, renderer } from '@aurelia/runtime-html';
import { type ListenerBindingInstruction, itListenerBinding } from '@aurelia/template-compiler';
import { DispatchBindingInstructionRenderer, StateBindingInstructionRenderer } from '@aurelia/state';

@renderer
export class ListenerSpy {
  readonly target = itListenerBinding;
  readonly events: string[] = [];

  render(_controller: IHydratableController, _target: HTMLElement, instruction: ListenerBindingInstruction) {
    this.events.push(instruction.to);
  }
}

const listener: typeof ListenerBindingRenderer = ListenerSpy;
const renderers: typeof DefaultRenderers = [listener];
declare const instance: InstanceType<typeof ListenerBindingRenderer>;
const target: typeof itListenerBinding = instance.target;
// @ts-expect-error injected services are private to the renderer
instance._modifierHandler;

function spy<T extends number>(target: T) {
  return class {
    readonly target = target;
    render() {}
  };
}

const state: typeof StateBindingInstructionRenderer = spy(120);
// @ts-expect-error the replacement must target the same instruction type
const dispatch: typeof DispatchBindingInstructionRenderer = state;

export class TracingDispatch extends DispatchBindingInstructionRenderer {
  override render(...args: Parameters<InstanceType<typeof DispatchBindingInstructionRenderer>['render']>) {
    super.render(...args);
  }
}
