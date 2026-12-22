import { onResolve, resolve, isPromise, isString } from '@aurelia/kernel';
import { IRenderLocation, setEffectiveParentNode } from '../../dom';
import { IPlatform } from '../../platform';
import { IViewFactory } from '../../templating/view';
import { CustomAttributeStaticAuDefinition, attrTypeName } from '../custom-attribute';
import { runReported } from '../../templating/error-handling';
import { rethrow } from '../../utilities';
import { createLocation, insertManyBefore } from '../../utilities-dom';
import type { ControllerVisitor, ICustomAttributeController, ICustomAttributeViewModel, IHydratedController, ISyntheticView } from '../../templating/controller';
import { ErrorNames, createMappedError } from '../../errors';

export type PortalTarget = string | Element | null | undefined;
type ResolvedTarget = Element;

export type PortalLifecycleCallback = (target: Element, view: ISyntheticView) => void | Promise<void>;

export class Portal implements ICustomAttributeViewModel {
  public static readonly $au: CustomAttributeStaticAuDefinition<keyof Pick<
    Portal,
    'target' | 'position' | 'renderContext' | 'strict' | 'deactivating' | 'deactivated' | 'activated' | 'activating' | 'callbackContext'
  >> = {
    type: attrTypeName,
    name: 'portal',
    isTemplateController: true,
    defaultProperty: 'target',
    bindables: [
      'target',
      'position',
      'activated',
      'activating',
      'callbackContext',
      { name: 'renderContext', callback: 'targetChanged' },
      'strict',
      'deactivated',
      'deactivating'
    ],
  };

  public readonly $controller!: ICustomAttributeController<this>;

  public target: PortalTarget;
  public position: InsertPosition = 'beforeend';
  public renderContext: PortalTarget;
  public strict: boolean = false;
  public deactivating?: PortalLifecycleCallback;
  public activating?: PortalLifecycleCallback;
  public deactivated?: PortalLifecycleCallback;
  public activated?: PortalLifecycleCallback;
  public callbackContext: unknown;

  public view: ISyntheticView;

  /**
   * The target and position the content is currently placed at.
   *
   * @internal
   */
  private _resolvedTarget: ResolvedTarget | null = null;
  /** @internal */ private _resolvedPosition: InsertPosition = 'beforeend';
  /**
   * The in-flight attach, move or detach. Each one waits for the previous to finish, so async
   * callbacks can't interleave and leave the content behind in an old target.
   *
   * @internal
   */
  private _pending: Promise<void> | undefined = void 0;
  /** Whether a step is running synchronously, outside of `_pending`. @internal */
  private _running: boolean = false;
  /** Starts the changes a synchronous callback queued behind the running step. @internal */
  private _release: (() => void) | null = null;
  /** @internal */ private readonly _platform: IPlatform;
  /** @internal */ private readonly _targetLocation: IRenderLocation;

  public constructor() {
    const factory = resolve(IViewFactory);
    const originalLoc = resolve(IRenderLocation);
    const p = resolve(IPlatform);
    this._platform = p;

    (this.view = factory.create()).setLocation(
      this._targetLocation = createLocation(p)
    );
    setEffectiveParentNode(this.view.nodes, originalLoc as unknown as Node);
  }

  public attaching(
    initiator: IHydratedController,
  ): void | Promise<void> {
    return this._enqueue(() => {
      const target = this._resolvedTarget = this._getTarget();
      this._moveLocation(target, this._resolvedPosition = this.position);
      return this._activating(initiator, target);
    });
  }

  public detaching(
    initiator: IHydratedController,
  ): void | Promise<void> {
    return this._enqueue(() => this._deactivating(initiator, this._resolvedTarget!));
  }

  public targetChanged(): void {
    if (!this.$controller.isActive) {
      return;
    }
    // a failed move is reported to an enclosing error boundary, and keeps
    // its rejection when none takes it over
    const ret = runReported(this.$controller, () => this._enqueue(() => this._move()));
    if (isPromise(ret)) { ret.catch(rethrow); }
  }

  public positionChanged(): void {
    this.targetChanged();
  }

  /** @internal */
  private _enqueue(fn: () => void | Promise<void>): void | Promise<void> {
    if (this._running) {
      // a synchronous callback of the running step made this change. Applying it now would let the
      // step carry on with the old placement afterwards, so it waits until the step is done
      if (this._pending === void 0) {
        this._pending = new Promise<void>(r => { this._release = r; });
      }
    }
    let ret: void | Promise<void> = void 0;
    const current = this._pending;
    if (current !== void 0) {
      ret = current.then(fn);
    } else {
      this._running = true;
      try {
        ret = fn();
      } finally {
        this._running = false;
        const release = this._release;
        if (release !== null) {
          this._release = null;
          // A synchronous callback can replace the gate with queued work.
          // Its cleanup runs later, so a release here still implies a pending promise.
          const queued = this._pending!;
          // start the queued changes once the step settles, even if it failed, and keep the queue
          // busy until they're done. `queued` never rejects, so a failure is passed on after it
          ret = isPromise(ret)
            ? ret.finally(release).then(() => queued, err => queued.then(() => { throw err; }))
            : (release(), queued);
        }
      }
    }
    if (isPromise(ret)) {
      // clear the queue once idle so changes are applied synchronously again.
      // the caller handles a rejection, the queue only needs to know it settled
      const clear = () => {
        if (this._pending === pending) {
          this._pending = void 0;
        }
      };
      const pending: Promise<void> = this._pending = ret.then(clear, clear);
    }
    return ret;
  }

  /** @internal */
  private _move(): void | Promise<void> {
    // a detach queued behind this move has already started
    if (!this.$controller.isActive) {
      return;
    }
    const oldTarget = this._resolvedTarget!;
    // resolve before tearing anything down, so an invalid target leaves the content where it is
    const newTarget = this._getTarget();
    const position = this.position;
    if (newTarget === oldTarget && position === this._resolvedPosition) {
      return;
    }

    return onResolve(
      this._deactivating(null, oldTarget),
      () => {
        this._resolvedTarget = newTarget;
        this._moveLocation(newTarget, this._resolvedPosition = position);
        return this._activating(null, newTarget);
      },
    );
  }

  // A cached portal can reattach with a different binding context. Storing the
  // default in callbackContext would make it look like an explicit override.
  /** @internal */
  private get _callbackReceiver(): unknown {
    return this.callbackContext ?? this.$controller.scope.bindingContext;
  }

  /** @internal */
  private _activating(
    initiator: IHydratedController | null,
    target: ResolvedTarget,
  ): void | Promise<void> {
    return onResolve(
      this.activating?.call(this._callbackReceiver, target, this.view),
      () => {
        return this._activate(initiator, target);
      },
    );
  }

  /** @internal */
  private _activate(
    initiator: IHydratedController | null,
    target: ResolvedTarget,
  ): void | Promise<void> {
    const { $controller, view } = this;

    if (initiator === null) {
      view.nodes.insertBefore(this._targetLocation);
    } else {
      // TODO(fkleuver): fix and test possible race condition
      return onResolve(
        view.activate(initiator ?? view, $controller, $controller.scope),
        () => {
          return this._activated(target);
        },
      );
    }

    return this._activated(target);
  }

  /** @internal */
  private _activated(
    target: ResolvedTarget,
  ): void | Promise<void> {
    return this.activated?.call(this._callbackReceiver, target, this.view);
  }

  /** @internal */
  private _deactivating(
    initiator: IHydratedController | null,
    target: ResolvedTarget,
  ): void | Promise<void> {
    return onResolve(
      this.deactivating?.call(this._callbackReceiver, target, this.view),
      () => {
        return this._deactivate(initiator, target);
      },
    );
  }

  /** @internal */
  private _deactivate(
    initiator: IHydratedController | null,
    target: ResolvedTarget,
  ): void | Promise<void> {
    const { $controller, view } = this;

    if (initiator === null) {
      view.nodes.remove();
    } else {
      return onResolve(
        view.deactivate(initiator, $controller),
        () => {
          return this._deactivated(target);
        },
      );
    }

    return this._deactivated(target);
  }

  /** @internal */
  private _deactivated(
    target: ResolvedTarget,
  ): void | Promise<void> {
    return onResolve(
      this.deactivated?.call(this._callbackReceiver, target, this.view),
      () => this._removeLocation()
    );
  }

  /** @internal */
  private _getTarget(): ResolvedTarget {
    const target = this._queryTarget();
    const position = this.position;
    // without a parent the location markers can't be inserted, and the view would fail later
    // with a TypeError when inserting its nodes
    if (target.parentNode == null && (position === 'beforebegin' || position === 'afterend')) {
      throw createMappedError(ErrorNames.portal_target_no_parent, position);
    }
    return target;
  }

  /** @internal */
  private _queryTarget(): ResolvedTarget {
    const p = this._platform;
    // with a $ in front to make it less confusing/error prone
    const $document = p.document;
    let target = this.target;
    let context = this.renderContext;

    if (target === '') {
      if (this.strict) {
        throw createMappedError(ErrorNames.portal_query_empty);
      }
      return $document.body;
    }

    if (isString(target)) {
      let queryContext: ParentNode = $document;
      if (isString(context)) {
        context = $document.querySelector(context) as ResolvedTarget;
      }
      if (context instanceof p.Node) {
        queryContext = context;
      }
      target = queryContext.querySelector(target) as ResolvedTarget;
    }

    if (target instanceof p.Node) {
      return target;
    }

    if (target == null) {
      if (this.strict) {
        throw createMappedError(ErrorNames.portal_no_target);
      }
      return $document.body;
    }

    return target;
  }

  /** @internal */
  private _removeLocation(): void {
    this._targetLocation.remove();
    this._targetLocation.$start!.remove();
  }

  /** @internal */
  private _moveLocation(target: Element, position: InsertPosition) {
    const end = this._targetLocation;
    const start = end.$start!;
    const parent = target.parentNode;
    const nodes = [start, end];
    switch (position) {
      case 'beforeend':
        insertManyBefore(target, null, nodes);
        break;
      case 'afterbegin':
        insertManyBefore(target, target.firstChild, nodes);
        break;
      case 'beforebegin':
        insertManyBefore(parent, target, nodes);
        break;
      case 'afterend':
        insertManyBefore(parent, target.nextSibling, nodes);
        break;
      /* istanbul ignore next */
      default:
        throw createMappedError(ErrorNames.portal_invalid_insert_position, position);
    }
  }

  public dispose(): void {
    this.view.dispose();
    this.view = (void 0)!;
    this.callbackContext = null;
  }

  public accept(visitor: ControllerVisitor): void | true {
    if (this.view?.accept(visitor) === true) {
      return true;
    }
  }
}
