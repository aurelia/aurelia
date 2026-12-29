---
description: Scenario-based patterns for @aurelia/state so you can solve common state challenges quickly.
---

# State Management Outcome Recipes

Use these guides when you know the behavior you want and need the exact combination of actions, middleware, and bindings to deliver it.

## 1. Optimistic updates with rollback

**Goal:** Update the UI instantly when a user edits data and roll back if the server rejects the change.

### Steps

1. Write an action handler that applies a patch to one item. The same action later applies the new value and, if saving fails, the previous one:
   ```typescript
   type AppState = { todos: Todo[] };

   type UpdateTodo = { type: 'updateTodo'; id: string; patch: Partial<Todo> };

   export const updateTodo = (state: AppState, action: UpdateTodo) => {
     if (action.type !== 'updateTodo') return state;

     const { id, patch } = action;
     return {
       ...state,
       todos: state.todos.map(todo => todo.id === id ? { ...todo, ...patch } : todo)
     };
   };
   ```
2. Dispatch the optimistic action before the API call:
   ```typescript
   import { resolve } from 'aurelia';
   import { IStore } from '@aurelia/state';

   export class TodoService {
     private readonly store = resolve(IStore) as IStore<AppState>;

     // `todo` is an edited copy, not the object from the state
     async saveTodo(todo: Todo) {
       const previous = this.store.getState().todos.find(x => x.id === todo.id);
       this.store.dispatch({ type: 'updateTodo', id: todo.id, patch: { title: todo.title } });

       try {
         await api.save(todo);
       } catch (error) {
         this.store.dispatch({ type: 'updateTodo', id: todo.id, patch: previous });
         notifications.error('Saving failed, changes were reverted');
         throw error;
       }
     }
   }
   ```
3. Show a subtle status indicator (for example, `todo.pending = true`) by including an extra field in the patch and clearing it once the API responds.

### Checklist

- The UI reflects edits immediately, even before the API responds.
- Failed requests reapply the previous state via a second dispatch.
- Users see a toast or inline message when a rollback happens.

## 2. Persist slices of state to IndexedDB

**Goal:** Remember part of the global state between sessions without blocking the main thread.

### Steps

1. Create a persistence middleware:
   ```typescript
   import { IStateMiddleware } from '@aurelia/state';

   const persistMiddleware: IStateMiddleware<AppState> = state => {
     const subset = { filters: state.filters };
     indexedDBStorage.save('app-cache', subset);
   };
   ```
2. Hydrate the initial state from storage before registering the plugin:
   ```typescript
   const persisted = await indexedDBStorage.load('app-cache');
   const initialState = { ...defaultState, ...persisted };

   Aurelia.register(StateDefaultConfiguration.init(initialState, {
     middlewares: [{ middleware: persistMiddleware, placement: 'after' }]
   }, ...actionHandlers)).app(MyApp).start();
   ```

### Checklist

- Reloading the app restores the persisted filters without hitting the server.
- Only the desired slice is stored (inspect IndexedDB to confirm).
- Middleware placement `'after'` ensures the state snapshot reflects the latest changes.

## 3. Time-travel debugging / replay

**Goal:** Record every dispatched action so developers can scrub through state history or reproduce bugs.

### Steps

1. Add a logging middleware that pushes actions and snapshots into an array:
   ```typescript
   import { IStateMiddleware } from '@aurelia/state';

   const timeline: { action: any; state: AppState }[] = [];

   // Register it with placement: 'after', so it sees the new state
   const recordMiddleware: IStateMiddleware<AppState> = (state, action) => {
     timeline.push({ action, state });
   };
   ```
2. Expose helper functions on a debugging service:
   ```typescript
   import { resolve } from 'aurelia';
   import { IStore } from '@aurelia/state';

   // Register this handler with the others
   export const setState = (state: AppState, action: { type: string; state: AppState }) =>
     action.type === 'setState' ? action.state : state;

   export class TimelineService {
     private readonly store = resolve(IStore);

     jumpTo(index: number) {
       const snapshot = timeline[index];
       if (snapshot) {
         this.store.dispatch({ type: 'setState', state: snapshot.state });
       }
     }

     get entries() {
       return timeline;
     }
   }
   ```
3. Optionally connect the store to [Redux DevTools](./state.md#redux-devtools-integration).

### Checklist

- `TimelineService.entries` has one more entry after each dispatch.
- Calling `jumpTo(n)` restores the exact state at that point.
- Production builds can disable the middleware to reduce memory usage.

## 4. Micro-frontend friendly shared store

**Goal:** Let multiple Aurelia apps on the same page share a single store instance without clobbering each other.

### Steps

1. Create the store in a shared module and export the configured instance:
   ```typescript
   import { DI, ILogger } from '@aurelia/kernel';
   import { Store } from '@aurelia/state';

   export const sharedStore = new Store(initialState, actionHandlers, DI.createContainer().get(ILogger), () => null);
   ```
2. In each micro-frontend, add the shared store to the store registry under a name:
   ```typescript
   import Aurelia, { AppTask } from 'aurelia';
   import { IStoreRegistry, StateDefaultConfiguration } from '@aurelia/state';
   import { sharedStore } from './shared-store';

   Aurelia.register(
     StateDefaultConfiguration.init({}),
     AppTask.creating(IStoreRegistry, stores => stores.registerStore('shared', sharedStore))
   ).app(MyApp).start();
   ```

   Templates and view models then use it by its name, as in `textcontent.state:shared="user.name"` or `@fromState('shared', ...)`.
3. Namespaces actions or use tags to avoid collisions when different teams add handlers.

### Checklist

- All micro-frontends react to state changes regardless of which app dispatched the action.
- Both apps use the same store named `shared`. Each still has its own default store.
- Unmounting one micro-frontend leaves the store intact for the others.

## 5. Server-side pagination cache

**Goal:** Cache page results as users paginate through a large list so returning to earlier pages does not re-fetch data.

### Steps

1. Extend your state shape with a page cache and metadata:
   ```typescript
   interface AppState { pageCache: Record<number, User[]>; currentPage: number; }

   type StorePage = { type: 'storePage'; page: number; data: User[] };

   export const storePage = (state: AppState, action: StorePage) => action.type === 'storePage' ? {
     ...state,
     currentPage: action.page,
     pageCache: { ...state.pageCache, [action.page]: action.data }
   } : state;
   ```
2. In your view-model, consult the cache before calling the API:
   ```typescript
   const cached = store.getState().pageCache[page];
   if (cached) {
     store.dispatch({ type: 'storePage', page, data: cached });
     return cached;
   }

   const data = await api.fetchUsers(page);
   store.dispatch({ type: 'storePage', page, data });
   return data;
   ```
3. Optionally add a `lastFetched` timestamp per page so you can invalidate stale entries.

### Checklist

- Navigating back to a previous page renders instantly without network calls.
- Cache invalidation logic (timestamp or manual clear) keeps data fresh when needed.
- The global state clearly indicates which page is currently shown.

## 6. Live WebSocket feed reducer

**Goal:** Keep a list of items in sync with a WebSocket stream while reusing the same dispatch pipeline.

### Steps

1. Create an action that inserts or updates items when messages arrive:
   ```typescript
   type UpsertQuote = { type: 'upsertQuote'; quote: Quote };

   export const upsertQuote = (state: AppState, action: UpsertQuote) => action.type === 'upsertQuote' ? {
     ...state,
     quotes: { ...state.quotes, [action.quote.id]: action.quote }
   } : state;
   ```
2. Subscribe to the WebSocket once (for example in an `AppTask` or service) and dispatch on every message:
   ```typescript
   const socket = new WebSocket('/quotes');
   socket.addEventListener('message', event => {
     const quote = JSON.parse(event.data) as Quote;
     store.dispatch({ type: 'upsertQuote', quote });
   });
   ```
3. Return a cleanup handle so you can close the socket when the app tears down.

### Checklist

- The state updates in near real time as messages arrive.
- Unmounting the feature (or navigating away) closes the socket to avoid leaks.
- UI bindings use `.state` or selectors so they react automatically to each dispatch.

## Reference material

- [State plugin guide](./state.md)
- [Store plugin guide](./store/README.md)
- [Middleware](./store/middleware.md)
- [Configuration and setup](./state.md#configuration)
