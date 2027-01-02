import { DI, IContainer, IServiceLocator, resolve } from '@aurelia/kernel';
import { BindingBehaviorExpression } from '@aurelia/expression-parser';
import {
  connectable,
  type IConnectable,
  type IObserverRecord,
  IObserverLocator,
  type IObserverLocatorBasedConnectable,
  type IAstEvaluator,
  Scope,
  astEvaluate,
  mixinNoopAstEvaluator,
  queueAsyncTask,
} from '@aurelia/runtime';
import {
  type IBinding,
  type BindingBehaviorInstance,
  BindingBehavior,
  BindingTargetSubscriber,
  IFlushQueue,
  IPlatform,
  PropertyBinding,
  type ICustomElementViewModel,
} from '@aurelia/runtime-html';
import { PropertyRule } from '@aurelia/validation';
import { BindingInfo, BindingWithBehavior, IValidationController, ValidationController, ValidationEvent, ValidationResultsSubscriber } from './validation-controller';
import { ErrorNames, createMappedError } from './errors';

/**
 * Validation triggers.
 */
export enum ValidationTrigger {
  /**
   * Manual validation.  Use the controller's `validate()` and  `reset()` methods to validate all bindings.
   */
  manual = 'manual',

  /**
   * Validate the binding when the binding's target element fires a DOM 'blur' event.
   */
  blur = 'blur',

  /**
   * Validate the binding when the binding's target element fires a DOM 'focusout' event.
   */
  focusout = 'focusout',

  /**
   * Validate the binding when it updates the model due to a change in the source property (usually triggered by some change in view)
   */
  change = 'change',

  /**
   * Validate the binding when the binding's target element fires a DOM 'blur' event and when it updates the model due to a change in the view.
   */
  changeOrBlur = 'changeOrBlur',

  /**
   * Validate the binding when the binding's target element fires a DOM 'focusout' event and when it updates the model due to a change in the view.
   */
  changeOrFocusout = 'changeOrFocusout',
}

export const IDefaultTrigger = /*@__PURE__*/DI.createInterface<ValidationTrigger>('IDefaultTrigger');

const validationConnectorMap = new WeakMap<IBinding, ValidationConnector>();
const validationTargetSubscriberMap = new WeakMap<PropertyBinding, WithValidationTargetSubscriber>();

export class ValidateBindingBehavior implements BindingBehaviorInstance {

  /** @internal */
  private readonly _platform = resolve(IPlatform);

  /** @internal */
  private readonly _observerLocator = resolve(IObserverLocator);

  public bind(scope: Scope, binding: IBinding) {
    if (!(binding instanceof PropertyBinding)) {
      throw createMappedError(ErrorNames.validate_binding_behavior_on_invalid_binding_type);
    }
    let connector = validationConnectorMap.get(binding);
    if (connector == null) {
      validationConnectorMap.set(binding, connector = new ValidationConnector(
        this._platform,
        this._observerLocator,
        binding.get(IDefaultTrigger),
        binding as BindingWithBehavior,
        binding.get(IContainer)
      ));
    }
    let targetSubscriber = validationTargetSubscriberMap.get(binding);
    if (targetSubscriber == null) {
      validationTargetSubscriberMap.set(binding, targetSubscriber = new WithValidationTargetSubscriber(
        connector,
        binding as BindingWithBehavior,
        binding.get(IFlushQueue)
      ));
    }

    connector.start(scope);
    // target subscriber will notify connector to validate
    // only need to connect the target subscriber to the binding via .useTargetSubscriber
    binding.useTargetSubscriber(targetSubscriber);
  }

  public unbind(scope: Scope, binding: IBinding) {
    validationConnectorMap.get(binding)?.stop();
    // targetSubscriber is automatically unsubscribed by the binding
    // there's no need to do anything
  }
}
BindingBehavior.define('validate', ValidateBindingBehavior);

interface ValidationConnector extends IAstEvaluator, IObserverLocatorBasedConnectable, IConnectable {}
/**
 * Binding behavior. Indicates the bound property should be validated.
 */
class ValidationConnector implements ValidationResultsSubscriber {
  private readonly propertyBinding: BindingWithBehavior;
  private target!: HTMLElement;
  private trigger?: ValidationTrigger;
  private readonly scopedController?: IValidationController;
  private controller?: IValidationController;
  private isChangeTrigger: boolean = false;
  private readonly defaultTrigger: ValidationTrigger;
  public scope?: Scope;
  private isDirty: boolean = false;
  private validatedOnce: boolean = false;
  private triggerEvent: 'blur' | 'focusout' | null = null;
  private bindingInfo?: BindingInfo;
  /** @internal */ public readonly l: IServiceLocator;
  /** @internal */ private readonly _platform: IPlatform;
  /** @internal */ private readonly _sourceMediator: BindingMediator<'handleSourceChange'>;
  /** @internal */ private readonly _triggerMediator: BindingMediator<'handleTriggerChange'>;
  /** @internal */ private readonly _controllerMediator: BindingMediator<'handleControllerChange'>;
  /** @internal */ private readonly _rulesMediator: BindingMediator<'handleRulesChange'>;
  /** @internal */ private _isQueued: boolean = false;

  public constructor(
    platform: IPlatform,
    observerLocator: IObserverLocator,
    defaultTrigger: ValidationTrigger,
    propertyBinding: BindingWithBehavior,
    locator: IServiceLocator,
  ) {
    this.propertyBinding = propertyBinding;
    this.target = propertyBinding.target as HTMLElement;
    this.defaultTrigger = defaultTrigger;
    this._platform = platform;
    this.oL = observerLocator;
    this.l = locator;
    this._sourceMediator = new BindingMediator('handleSourceChange', this, observerLocator, locator);
    this._triggerMediator = new BindingMediator('handleTriggerChange', this, observerLocator, locator);
    this._controllerMediator = new BindingMediator('handleControllerChange', this, observerLocator, locator);
    this._rulesMediator = new BindingMediator('handleRulesChange', this, observerLocator, locator);

    if (locator.has(IValidationController, true)) {
      this.scopedController = locator.get(IValidationController);
    }
  }

  /**
   * Entry trigger for when the view value gets changed, either from user input or view model prop changes
   *
   * @internal
   */
  public _onUpdateSource() {
    this.isDirty = true;
    const event = this.triggerEvent;
    if (this.isChangeTrigger && (event === null || event !== null && this.validatedOnce)) {
      this.validateBinding();
    }
  }

  public handleEvent(_event: Event) {
    if (!this.isChangeTrigger || this.isChangeTrigger && this.isDirty) {
      this.validateBinding();
    }
  }

  public start(scope: Scope) {
    this.scope = scope;
    this.target = this._getTarget();
    this._processDelta(this._processBindingExpressionArgs());
  }

  public stop() {
    this._isQueued = false;
    this.scope = void 0;

    if (this.triggerEvent !== null) {
      this.target.removeEventListener(this.triggerEvent, this);
      this.triggerEvent = null;
    }
    this.trigger = void 0;
    this.controller?.unregisterBinding(this.propertyBinding);
    this.controller?.removeSubscriber(this);
    this.controller = void 0;
    this.bindingInfo = void 0;
    // Unregistering resets the field and can observe its source again.
    getExistingObservers(this._sourceMediator)?.clearAll();
    getExistingObservers(this._triggerMediator)?.clearAll();
    getExistingObservers(this._controllerMediator)?.clearAll();
    getExistingObservers(this._rulesMediator)?.clearAll();
  }

  public handleTriggerChange(newValue: unknown, _previousValue: unknown): void {
    this._processDelta(new ValidateArgumentsDelta(void 0, this._ensureTrigger(newValue), void 0));
  }

  public handleControllerChange(newValue: unknown, _previousValue: unknown): void {
    this._processDelta(new ValidateArgumentsDelta(this._ensureController(newValue), void 0, void 0));
  }

  public handleRulesChange(newValue: unknown, _previousValue: unknown): void {
    this._processDelta(new ValidateArgumentsDelta(void 0, void 0, this._ensureRules(newValue)));
  }

  public handleSourceChange(): void {
    // A shared editor can switch rows without recreating the binding.
    // The new row must not inherit the previous row's validation state.
    this.bindingInfo!.propertyInfo = void 0;
    this.validatedOnce = false;
    this.isDirty = false;
  }

  public handleValidationEvent(event: ValidationEvent): void {
    if (this.validatedOnce || !this.isChangeTrigger) return;

    const triggerEvent = this.triggerEvent;
    if(triggerEvent === null) return;

    const property = this.bindingInfo!.propertyInfo;
    if (property === void 0) return;

    this.validatedOnce = event.addedResults.some(({ result }) =>
      result.object === property.object && result.propertyName === property.propertyName);
  }

  /** @internal */
  private _processBindingExpressionArgs(): ValidateArgumentsDelta {
    const scope = this.scope!;
    let rules: PropertyRule[] | undefined;
    let trigger: ValidationTrigger | undefined;
    let controller: ValidationController | undefined;

    let ast = this.propertyBinding.ast as BindingBehaviorExpression;
    while (ast.name !== 'validate' && ast !== void 0) {
      ast = ast.expression as BindingBehaviorExpression;
    }

    const args = ast.args;
    for (let i = 0, ii = args.length; i < ii; i++) {
      const arg = args[i];
      switch (i) {
        case 0:
          trigger = this._ensureTrigger(astEvaluate(arg, scope, this, this._triggerMediator));
          break;
        case 1:
          controller = this._ensureController(astEvaluate(arg, scope, this, this._controllerMediator));
          break;
        case 2:
          rules = this._ensureRules(astEvaluate(arg, scope, this, this._rulesMediator));
          break;
        default:
          throw createMappedError(ErrorNames.validate_binding_behavior_extraneous_args, i + 1, astEvaluate(arg, scope, this, null));
      }
    }

    return new ValidateArgumentsDelta(this._ensureController(controller), this._ensureTrigger(trigger), rules);
  }

  // todo(sayan): we should not be spying on a private method to do assertion
  //              if it's not observable from a high level, then we should tweak the tests
  //              or make assumption, rather than breaking encapsulation
  private validateBinding() {
    if (this._isQueued) {
      return;
    }
    this._isQueued = true;
    void queueAsyncTask(() => {
      // A bubbling focusout can switch records before this task runs. Stop clears the pending request.
      if (!this._isQueued) return;
      this._isQueued = false;
      return this.controller!.validateBinding(this.propertyBinding);
    });
  }

  /** @internal */
  private _processDelta(delta: ValidateArgumentsDelta): void {
    const { trigger, rules } = delta;
    const controller = delta.controller ?? this.controller;
    if (trigger !== void 0 && this.trigger !== trigger) {
      let event = this.triggerEvent;
      if (event !== null) {
        this.target.removeEventListener(event, this);
      }

      this.validatedOnce = false;
      this.isDirty = false;
      this.trigger = trigger;
      this.isChangeTrigger = trigger === ValidationTrigger.change
        || trigger === ValidationTrigger.changeOrBlur
        || trigger === ValidationTrigger.changeOrFocusout;

      event = this.triggerEvent = this._getTriggerEvent(this.trigger);
      if (event !== null) {
        this.target.addEventListener(event, this);
      }
    }
    if (controller != null && (this.controller !== controller || rules !== void 0)) {
      this.controller?.removeSubscriber(this);
      this.controller?.unregisterBinding(this.propertyBinding);

      this.controller = controller;
      this.bindingInfo = new BindingInfo(this._sourceMediator, this.target, this.scope!, rules);
      controller.registerBinding(this.propertyBinding, this.bindingInfo);
      controller.addSubscriber(this);
    }
  }

  /** @internal */
  private _ensureTrigger(trigger: unknown): ValidationTrigger {
    if (trigger === (void 0) || trigger === null) {
      trigger = this.defaultTrigger;
    } else if (!Object.values(ValidationTrigger).includes(trigger as ValidationTrigger)) {
      throw createMappedError(ErrorNames.validate_binding_behavior_invalid_trigger_name, trigger);
    }
    return trigger as ValidationTrigger;
  }

  /** @internal */
  private _ensureController(controller: unknown): ValidationController {
    if (controller == null) {
      controller = this.scopedController;
    } else if (!(controller instanceof ValidationController)) {
      throw createMappedError(ErrorNames.validate_binding_behavior_invalid_controller, controller);
    }
    return controller as ValidationController;
  }

  /** @internal */
  private _ensureRules(rules: unknown): PropertyRule[] | undefined {
    if (Array.isArray(rules) && rules.every((item) => item instanceof PropertyRule)) {
      return rules;
    }
  }

  /** @internal */
  private _getTarget() {
    const target = this.propertyBinding.target;
    if (target instanceof this._platform.Node) {
      return target as HTMLElement;
    } else {
      const controller = (target as ICustomElementViewModel)?.$controller;
      if (controller === void 0) {
        throw createMappedError(ErrorNames.validate_binding_behavior_invalid_binding_target);
      }
      return controller.host;
    }
  }

  /** @internal */
  private _getTriggerEvent(trigger: ValidationTrigger) {
    let triggerEvent: 'blur' | 'focusout' | null = null;
    switch (trigger) {
      case ValidationTrigger.blur:
      case ValidationTrigger.changeOrBlur:
        triggerEvent = 'blur';
        break;
      case ValidationTrigger.focusout:
      case ValidationTrigger.changeOrFocusout:
        triggerEvent = 'focusout';
        break;
    }
    return triggerEvent;
  }
}

connectable(ValidationConnector, null!);
mixinNoopAstEvaluator(ValidationConnector);

class WithValidationTargetSubscriber extends BindingTargetSubscriber {
  public constructor(
    private readonly _validationSubscriber: ValidationConnector,
    binding: BindingWithBehavior,
    flushQueue: IFlushQueue
  ) {
    super(binding, flushQueue);
  }

  public handleChange(value: unknown, _: unknown): void {
    super.handleChange(value, _);
    this._validationSubscriber._onUpdateSource();
  }
}

class ValidateArgumentsDelta {
  public constructor(
    public controller?: ValidationController,
    public trigger?: ValidationTrigger,
    public rules?: PropertyRule[],
  ) { }
}

type MediatedBinding<K extends string> = {
  [key in K]: (newValue: unknown, previousValue: unknown) => void;
};

function getExistingObservers<K extends string>(mediator: BindingMediator<K>): IObserverRecord | undefined {
  // Reading the connectable getter would allocate a record even for an unused argument.
  return Object.prototype.hasOwnProperty.call(mediator, 'obs') ? mediator.obs : void 0;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export interface BindingMediator<K extends string> extends IConnectable, IAstEvaluator {
  /** @internal */ readonly obs: IObserverRecord;
}
export class BindingMediator<K extends string> {
  public constructor(
    public readonly key: K,
    public readonly binding: MediatedBinding<K>,
    public oL: IObserverLocator,
    public readonly l: IServiceLocator,
  ) {
  }

  public handleChange(newValue: unknown, previousValue: unknown): void {
    // The subscriber snapshot can still notify a mediator cleared earlier in this change.
    if (getExistingObservers(this)?.count === 0) return;
    this.binding[this.key](newValue, previousValue);
  }
}

connectable(BindingMediator, null!);
mixinNoopAstEvaluator(BindingMediator);
