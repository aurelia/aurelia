import { optional, resolve } from '@aurelia/kernel';
import { INode, PartialCustomElementDefinition, bindable } from '@aurelia/runtime-html';
import { IValidationController, ValidationEvent, ValidationResultTarget, ValidationResultsSubscriber } from '../validation-controller';
import { removeStaleErrors, updateErrors } from './common';

export const defaultContainerTemplate = `
<slot></slot>
<slot name='secondary'>
  <span repeat.for="error of errors">
    \${error.result.message}
  </span>
</slot>
`;
export const defaultContainerDefinition: PartialCustomElementDefinition = {
  name: 'validation-container',
  shadowOptions: { mode: 'open' },
  hasSlots: true,
};
export class ValidationContainerCustomElement implements ValidationResultsSubscriber {
  @bindable public controller!: IValidationController;
  @bindable public errors: ValidationResultTarget[] = [];

  private readonly host: INode<HTMLElement> = resolve(INode) as INode<HTMLElement>;
  private readonly scopedController: IValidationController = resolve(optional(IValidationController)) as IValidationController;

  public handleValidationEvent(event: ValidationEvent): void {
    updateErrors(this.errors, this.host, event);
  }

  public binding() {
    this.controller = this.controller ?? this.scopedController;
    removeStaleErrors(this.errors, this.controller);
    this.controller.addSubscriber(this);
  }

  public unbinding() {
    this.controller.removeSubscriber(this);
  }
}
