import { resolve } from '@aurelia/kernel';
import { Scope } from '@aurelia/runtime';
import { IRenderLocation } from '../../dom';
import { IPlatform } from '../../platform';
import { IViewFactory } from '../../templating/view';
import { replaceBindingContext, trackScope } from '../../templating/scope-bindings';
import { adoptSSRView, isSSRTemplateController } from '../../templating/ssr';
import { CustomAttributeStaticAuDefinition, attrTypeName } from '../custom-attribute';
import type { ICustomAttributeController, ICustomAttributeViewModel, IHydratedController, IHydratedParentController, ControllerVisitor, ISyntheticView } from '../../templating/controller';

export class With implements ICustomAttributeViewModel {
  public static readonly $au: CustomAttributeStaticAuDefinition = {
    type: attrTypeName,
    name: 'with',
    isTemplateController: true,
    bindables: ['value'],
  };

  public readonly $controller!: ICustomAttributeController<this>; // This is set by the controller after this instance is constructed

  public value?: object;

  /** @internal */ private readonly _factory = resolve(IViewFactory);
  /** @internal */ private readonly _location = resolve(IRenderLocation);
  /** @internal */ private readonly _platform = resolve(IPlatform);
  /** @internal */ private _rebinding = false;
  public view!: ISyntheticView;

  public valueChanged(_newValue: unknown, _oldValue: unknown): void {
    const view = this.view;
    // Clearing a ref can synchronously change the selection again.
    // Finish this pass before rebinding to the latest value.
    if (this._rebinding || !this.$controller.isActive || !view?.isActive) return;

    this._rebinding = true;
    try {
      let value: object | undefined;
      do {
        value = this.value;
        replaceBindingContext(view.scope, value === void 0 ? {} : value);
      } while (view.isActive && !Object.is(value, this.value));
    } finally {
      this._rebinding = false;
    }
  }

  public attaching(
    _initiator: IHydratedController,
    _parent: IHydratedParentController,
  ): void | Promise<void> {
    const { $controller, value } = this;
    const ssrScope = $controller.ssrScope;
    if (ssrScope != null && isSSRTemplateController(ssrScope) && ssrScope.type === 'with') {
      const result = adoptSSRView(ssrScope, this._factory, $controller, this._location, this._platform);
      $controller.ssrScope = void 0;
      if (result !== null) {
        this.view = result.view;
      }
    }

    // Keep the view we created or adopted until disposal.
    // The bound value can change while the view is detached.
    const view = this.view ??= this._factory.create($controller).setLocation(this._location);
    const scope = Scope.fromParent($controller.scope, value === void 0 ? {} : value);
    trackScope(scope);
    return view.activate(view, $controller, scope);
  }

  public detaching(
    initiator: IHydratedController,
    _parent: IHydratedParentController,
  ): void | Promise<void> {
    return this.view.deactivate(initiator, this.$controller);
  }

  public dispose(): void {
    this.view?.dispose();
    this.view = (void 0)!;
  }

  public accept(visitor: ControllerVisitor): void | true {
    if (this.view?.accept(visitor) === true) {
      return true;
    }
  }
}
