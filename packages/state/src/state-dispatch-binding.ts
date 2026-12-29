
import { type Writable, type IServiceLocator } from '@aurelia/kernel';
import type { IsBindingBehavior } from '@aurelia/expression-parser';
import {
  connectable,
  type IObserverLocatorBasedConnectable,
  astEvaluate,
  astBind,
  astUnbind,
  type Scope,
  type IOverrideContext,
  type IAstEvaluator,
} from '@aurelia/runtime';
import {
  mixinAstEvaluator,
  mixingBindingLimited,
} from '@aurelia/runtime-html';
import {
  type IStoreSubscriber,
  type IStore,
  IStoreBinding
} from './interfaces';
import { createStateBindingScope } from './state-utilities';

/**
 * A binding that handles the connection of the global state to a property of a target object
 */
export interface StateDispatchBinding extends IAstEvaluator, IObserverLocatorBasedConnectable, IServiceLocator { }
export class StateDispatchBinding implements IStoreBinding, IStoreSubscriber<object> {
  static {
    connectable(StateDispatchBinding, null!);
    mixinAstEvaluator(StateDispatchBinding);
    mixingBindingLimited(StateDispatchBinding, () => 'callSource');
  }

  public isBound: boolean = false;

  /** @internal */
  public readonly l: IServiceLocator;

  /** @internal */
  public _scope?: Scope | undefined;
  public ast: IsBindingBehavior;

  /** @internal */ private readonly _target: HTMLElement;
  /** @internal */ private readonly _targetProperty: string;

  // see Listener binding for explanation
  /** @internal */
  public readonly boundFn = false;

  public strict: boolean;

  /** @internal */ private _store: IStore<object>;
  /** @internal */ private _originalScope?: Scope;

  public constructor(
    locator: IServiceLocator,
    expr: IsBindingBehavior,
    target: HTMLElement,
    prop: string,
    store: IStore<object>,
    strict: boolean,
  ) {
    this.l = locator;
    this._store = store;
    this.ast = expr;
    this._target = target;
    this._targetProperty = prop;
    this.strict = strict;
  }

  public callSource(e: Event) {
    const scope = this._scope!;
    scope.overrideContext.$event = e;
    const value = astEvaluate(this.ast, scope, this, null);
    delete scope.overrideContext.$event;
    void this._store.dispatch(value);
  }

  public handleEvent(e: Event) {
    this.callSource(e);
  }

  public bind(scope: Scope): void {
    if (this.isBound) {
      if (this._originalScope === scope) {
        return;
      }
      this.unbind();
    }
    this._originalScope = scope;
    astBind(this.ast, scope, this);
    this._scope = createStateBindingScope(this._store.getState(), scope);
    this._target.addEventListener(this._targetProperty, this);
    this._store.subscribe(this);
    this.isBound = true;
  }

  public unbind(): void {
    if (!this.isBound) {
      return;
    }
    this.isBound = false;

    astUnbind(this.ast, this._scope!, this);
    this._scope = void 0;
    this._target.removeEventListener(this._targetProperty, this);
    this._store.unsubscribe(this);
  }

  public handleStateChange(state: object): void {
    const scope = this._scope!;
    const overrideContext = scope.overrideContext as Writable<IOverrideContext>;
    scope.bindingContext = overrideContext.bindingContext = state;
  }

  public useStore(store: IStore<object>): boolean {
    const previous = this._store;
    if (previous === store) {
      return true;
    }
    this._store = store;
    // The state behavior can select a store during bind(), before the binding
    // has subscribed to any store. bind() will subscribe to the selected one.
    if (this.isBound) {
      previous.unsubscribe(this);
      store.subscribe(this);
      this.handleStateChange(store.getState());
    }
    return true;
  }
}
