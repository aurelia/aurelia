import { ILogger, isPromise, onResolve } from '@aurelia/kernel';
import { IActionHandler, IStore, IStoreSubscriber, IStateMiddleware, MiddlewarePlacement, IMiddlewareSettings } from './interfaces';
import { IDevToolsExtension, IDevToolsOptions, IDevToolsPayload } from './interfaces-devtools';

interface QueuedDispatch<TAction> {
  action: TAction;
  resolve: () => void;
  reject: (reason?: unknown) => void;
}

export class Store<T extends object, TAction = unknown> implements IStore<T> {
  /** @internal */ private readonly _initialState: any;
  /** @internal */ private _state: any;
  /** @internal */ private readonly _subs = new Set<IStoreSubscriber<T>>();
  /** @internal */ private readonly _logger: ILogger;
  /** @internal */ private readonly _handlers: readonly IActionHandler<T>[];
  /** @internal */ private readonly _middlewares = new Map<IStateMiddleware<T>, IMiddlewareSettings>();
  /** @internal */ private _dispatching = false;
  /** @internal */ private readonly _dispatchQueues: QueuedDispatch<TAction>[] = [];
  /** @internal */ private readonly _getDevTools: () => IDevToolsExtension;
  /** @internal */ public readonly name?: string;

  public constructor(
    initialState: T,
    handlers: readonly IActionHandler<T>[],
    logger: ILogger,
    getDevTools: () => IDevToolsExtension,
    name?: string,
  ) {
    this._initialState = this._state = initialState ?? new State() as T;
    this._handlers = handlers;
    this._logger = logger;
    this._getDevTools = getDevTools;
    this.name = name;
  }

  public subscribe(subscriber: IStoreSubscriber<T>): void {
    if (__DEV__) {
      if (this._subs.has(subscriber)) {
        this._logger.warn('A subscriber is trying to subscribe to state change again.');
        return;
      }
    }
    this._subs.add(subscriber);
  }

  public unsubscribe(subscriber: IStoreSubscriber<T>): void {
    if (__DEV__) {
      if (!this._subs.has(subscriber)) {
        this._logger.warn('Unsubscribing a non-listening subscriber');
        return;
      }
    }
    this._subs.delete(subscriber);
  }

  public registerMiddleware<S = any>(middleware: IStateMiddleware<T, S>, placement: MiddlewarePlacement, settings?: S): void {
    this._middlewares.set(middleware, { placement, settings });
  }

  public unregisterMiddleware(middleware: IStateMiddleware<T>): void {
    if (this._middlewares.has(middleware)) {
      this._middlewares.delete(middleware);
    }
  }

  /** @internal */
  private _setState(state: T): void {
    const prevState = this._state;
    this._state = state;
    this._subs.forEach(sub => sub.handleStateChange(state, prevState));
  }

  public getState(): T {
    if (__DEV__) {
      return new Proxy(this._state, new StateProxyHandler(this, this._logger));
    }
    return this._state;
  }

  /** @internal */
  private _executeMiddlewares(state: T, placement: MiddlewarePlacement, action: unknown): T | false | Promise<T | false> {
    const middlewares = Array.from(this._middlewares.entries())
      .filter(([_, settings]) => settings.placement === placement);

    if (middlewares.length === 0) {
      return state;
    }

    // Chain the middleware execution using `onResolve` so that each middleware
    // receives the resolved state from the previous middleware, regardless of
    // whether that result is synchronous or asynchronous.
    let result: T | false | Promise<T | false> = state;

    for (const [middleware, settings] of middlewares) {
      result = onResolve(result, (currentStateOrFlag: T | false) => {
        // If a previous middleware signalled blocking, keep propagating the flag.
        if (currentStateOrFlag === false) {
          return false;
        }

        try {
          const ret = onResolve(middleware(currentStateOrFlag, action, settings.settings), (middlewareResult) => {
            if (middlewareResult === false) {
              return false;
            }

            if (middlewareResult != null) {
              return middlewareResult;
            }

            // If the middleware did not return a value, propagate the current state.
            return currentStateOrFlag;
          });

          if (isPromise(ret)) {
            return ret.catch(error => {
              this._logger.error('Middleware execution failed:', error);
              return currentStateOrFlag;
            });
          }
          return ret;
        } catch (error) {
          this._logger.error('Middleware execution failed:', error);
          return currentStateOrFlag;
        }
      });
    }

    return result;
  }

  /** @internal */
  private _handleAction<T>(handlers: readonly IActionHandler<T>[], $state: T | Promise<T>, $action: unknown): T | Promise<T> {
    // Ensure we work with either promise or value uniformly
    let currentState: T | Promise<T> = $state;

    for (const handler of handlers) {
      currentState = onResolve(currentState, state => handler(state, $action));
    }

    return currentState;
  }

  /** @internal */
  private _runSingleAction(action: TAction): void | Promise<void> {
    const middlewareResultBefore = this._executeMiddlewares(this._state, 'before', action);

    return onResolve(middlewareResultBefore, (beforeState: T | false) => {
      if (beforeState === false) {
        return;
      }

      const handlerResult = this._handleAction(this._handlers, beforeState, action);

      return onResolve(handlerResult, (newState: T) => {
        const middlewareResultAfter = this._executeMiddlewares(newState, 'after', action);

        return onResolve(middlewareResultAfter, (afterState: T | false) => {
          if (afterState !== false) {
            this._setState(afterState);
          }
        });
      });
    });
  }

  /** @internal */
  private _drainQueue(): void {
    while (this._dispatchQueues.length > 0) {
      const next = this._dispatchQueues.shift()!;
      try {
        const result = this._runSingleAction(next.action);
        if (isPromise(result)) {
          void result.then(() => {
            next.resolve();
            this._drainQueue();
          }, (error) => {
            this._logger.error('Action or middleware failed:', error);
            next.reject(error);
            this._drainQueue();
          });
          return;
        }
        next.resolve();
      } catch (error) {
        this._logger.error('Action or middleware failed:', error);
        next.reject(error);
      }
    }
    this._dispatching = false;
  }

  public dispatch(action: TAction): void | Promise<void> {
    if (this._dispatching) {
      return new Promise<void>((resolve, reject) => {
        this._dispatchQueues.push({ action, resolve, reject });
      });
    }

    this._dispatching = true;

    let result: void | Promise<void>;
    try {
      result = this._runSingleAction(action);
    } catch (error) {
      this._logger.error('Action or middleware failed:', error);
      this._drainQueue();
      throw error;
    }

    if (isPromise(result)) {
      return result.then(() => {
        this._drainQueue();
      }, (error) => {
        this._logger.error('Action or middleware failed:', error);
        this._drainQueue();
        throw error;
      });
    }

    this._drainQueue();
    return;
  }

  /* istanbul ignore next */
  public connectDevTools(options: IDevToolsOptions) {
    const extension = this._getDevTools();
    const hasDevTools = extension != null;
    if (!hasDevTools) {
      throw new Error('Devtools extension is not available');
    }
    if (options.name == null) {
      options.name = this.name == null ? 'Aurelia State plugin' : `Aurelia State: ${this.name}`;
    }

    const devTools = extension.connect(options);
    devTools.init(this._initialState);
    devTools.subscribe((message) => {
      this._logger.info(`DevTools sent a message: ${JSON.stringify(message)}`);
      const payload: IDevToolsPayload = typeof message.payload === 'string'
        ? tryParseJson(message.payload)
        : message.payload;

      if (payload === void 0) {
        return;
      }

      if (message.type === "ACTION") {
        if (payload == null) {
          throw new Error('DevTools sent an action with no payload');
        }
        void new Promise<void>(r => {
          r(this.dispatch(payload as TAction));
        }).catch((ex) => {
          throw new Error(`Issue when trying to dispatch an action through devtools:\n${ex}`);
        }).then(() => {
          devTools.send('ACTION', this._state);
        });
        return;
      }

      if (message.type === "DISPATCH" && payload != null) {
        switch (payload.type) {
          case "JUMP_TO_STATE":
          case "JUMP_TO_ACTION":
            this._setState(JSON.parse(message.state));
            return;
          case "COMMIT":
            devTools.init(this._state);
            return;
          case "RESET":
            devTools.init(this._initialState);
            this._setState(this._initialState);
            return;
          case "ROLLBACK": {
            const parsedState = JSON.parse(message.state) as T;
            this._setState(parsedState);
            devTools.send('ROLLBACK', parsedState);
            return;
          }
        }
      }
    });
  }
}

class State { }

class StateProxyHandler<T extends object> implements ProxyHandler<T> {
  public constructor(
    /** @internal */ private readonly _owner: Store<T>,
    /** @internal */ private readonly _logger: ILogger,
  ) { }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public set(target: T, prop: string | symbol, value: unknown, receiver: unknown): boolean {
    this._logger.warn(`State is immutable. Dispatch an action to create a new state`);
    return true;
  }
}

/* eslint-disable */
function typingsTest() {
  const store = {} as unknown as IStore<{ a: number }, { type: 'edit'; value: string } | { type: 'clear' }>;

  store.dispatch({ type: 'clear' });
  // @ts-expect-error
  store.dispatch({ type: 'edit' });
  // @ts-expect-error
  store.dispatch({ type: 'edit', value: 5 });
  // @ts-expect-error
  store.dispatch({ type: 'hello' });
}
/* eslint-enable */

function tryParseJson(str: string) {
  try {
    return JSON.parse(str);
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.log(`Error parsing JSON:\n${(str ?? '').slice(0, 200)}\n${ex}`);
    return undefined;
  }
}
