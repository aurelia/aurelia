# How to Mock, Stub, and Spy on DI Dependencies

Testing in Aurelia often involves testing components that have dependencies injected into them. Using dependency injection (DI) simplifies the process of replacing these dependencies with mocks, stubs, or spies during testing. This can be particularly useful when you need to isolate the component under test from external concerns like API calls or complex logic.

Use the [Jest and JSDOM setup](README.md#how-do-i-set-up-my-test-environment), including the `afterEach` hook that disposes fixtures if a test fails. The TypeScript blocks below form **one spec file, in order**. Install the Aurelia packages imported below at matching versions, including `@aurelia/router` for the first example.

## Understanding Mocks, Stubs, and Spies

- **Mocks** are objects that replace real implementations with fake methods and properties that you define. They are useful for simulating complex behavior without relying on the actual implementation.
- **Stubs** are like mocks but typically focus on replacing specific methods or properties rather than entire objects. They are useful when you want to control the behavior of a dependency for a particular test case.
- **Spies** allow you to wrap existing methods so that you can record information about their calls, such as the number of times they were called or the arguments they received.

## Using Sinon for Mocking, Stubbing, and Spying

Sinon is a popular library for creating mocks, stubs, and spies in JavaScript tests. It provides a rich API for controlling your test environment and can significantly simplify the process of testing components with dependencies.

### Installing Sinon

To make use of Sinon in your Aurelia project, you need to install it along with its type definitions for TypeScript support:

```shell
npm install -D --save-exact sinon@19.0.5 @types/sinon@17.0.4
```

{% hint style="warning" %}
If you are not using TypeScript, you can omit the `@types/sinon`.
{% endhint %}

### Using Sinon in Your Tests

After installing Sinon, import it in your test files to access its functionality. Let's look at how to apply Sinon to mock, stub, and spy on dependencies in Aurelia components.

These examples use Jest 29, TypeScript compiled to CommonJS and `@types/node`. Under JSDOM, Jest can select Sinon's browser ES module and fail on `export`. The `require` below loads Sinon's bundled script for this spec.

{% code title="my-component.spec.ts" %}
```typescript
import { IRouter, RouterConfiguration } from '@aurelia/router';
import { customElement } from 'aurelia';
import { DI, ILogger, Registration, inject, lazy, optional, resolve } from '@aurelia/kernel';
import { tasksSettled } from '@aurelia/runtime';
import { createFixture } from '@aurelia/testing';

const sinon: typeof import('sinon') = require('sinon/pkg/sinon.js');

afterEach(() => {
    sinon.restore();
    jest.restoreAllMocks();
});

@customElement('my-component')
export class MyComponent {
    constructor(private router: Pick<IRouter, 'load'> = resolve(IRouter)) {}

    navigate(path: string) {
        return this.router.load(path);
    }
}
```
{% endcode %}

In this example, the `MyComponent` class has a dependency on `IRouter` and a method `navigate` that delegates to the router's `load` method.

### Stubbing Individual Methods

The second argument to `createFixture` is the root component. If you mounted `class App {}` with a `<my-component>` child, `component` would be the parent. Put registrations in the third argument, before Aurelia constructs the root. The fourth controls automatic startup. The setup above restores Sinon stubs and Jest spies even if an assertion fails.

`IRouter.load` returns a promise for a boolean, not the path you passed in.

To stub the `load` method of the router, use Sinon's `stub` method:

```typescript
describe('MyComponent', () => {
    it('should stub the load method of the router', async () => {
        const { startPromise, component, container, stop } = createFixture(
            '<au-viewport></au-viewport>',
            MyComponent,
            [RouterConfiguration.customize({ historyStrategy: 'none' })]
        );

        await startPromise;

        // Get the router instance from the container
        const router = container.get(IRouter);
        const stub = sinon.stub(router, 'load').resolves(false);

        // Test the component method that uses the router
        expect(await component.navigate('nowhere')).toBe(false);
        expect(stub.calledOnceWithExactly('nowhere')).toBe(true);

        await stop(true);
    });
});
```

### Mocking an Entire Dependency

When you need to replace the entire dependency, create a mock object and register it in place of the real one:

```typescript
const mockRouter = {
    load: jest.fn().mockResolvedValue(true)
};

describe('MyComponent', () => {
    it('should use a mock router', async () => {
        const { startPromise, component, stop } = createFixture(
            '',
            MyComponent,
            [Registration.instance(IRouter, mockRouter)]
        );

        await startPromise;

        expect(await component.navigate('nowhere')).toBe(true);
        expect(mockRouter.load).toHaveBeenCalledWith('nowhere');

        await stop(true);
    });
});
```

By using `Registration.instance`, we can ensure that `MyComponent` will receive our mock implementation when asking for the `IRouter` dependency.

### Spying on Methods

To observe and assert the behavior of methods, use Sinon's spies:

{% code title="my-component.spec.ts" %}
```typescript
@customElement('magic-button')
export class MagicButton {
    callbackFunction(event: Event, id: number) {
        return this.save(event, id);
    }

    save(event: Event, id: number) {
        // Pretend to call an API or perform some action...
        return `${id}__special`;
    }
}
```
{% endcode %}

To test that the `save` method is called correctly, wrap it with a spy:

{% code title="my-component.spec.ts" %}
```typescript
describe('MagicButton', () => {
    it('calls save when callbackFunction is invoked', async () => {
        const { startPromise, component, getBy, stop } = createFixture(
            '<button click.trigger="callbackFunction($event, 123)">Save</button>',
            MagicButton
        );

        await startPromise;

        const spy = sinon.spy(component, 'save');
        const testEvent = new MouseEvent('click', { bubbles: true });
        getBy('button')!.dispatchEvent(testEvent);

        expect(spy.calledOnceWithExactly(testEvent, 123)).toBeTruthy();

        expect(spy.returnValues[0]).toBe('123__special');
        await stop(true);
    });
});
```
{% endcode %}

## Mocking Dependencies Directly in the Constructor

Unit tests may require you to instantiate classes manually rather than using Aurelia's `createFixture`. In such cases, you can mock dependencies directly in the constructor:

{% code title="my-component.spec.ts" %}
```typescript
describe('MyComponent', () => {
    const mockRouter = {
        load: jest.fn().mockResolvedValue(true)
    };

    it('should navigate using the mock router', async () => {
        const component = new MyComponent(mockRouter);

        expect(await component.navigate('somewhere')).toBe(true);
        expect(mockRouter.load).toHaveBeenCalledWith('somewhere');
    });
});
```
{% endcode %}

In this test, we directly provide a mock router object when creating an instance of `MyComponent`. This technique is useful for more traditional unit testing where you want to test methods in isolation.

## Conclusion

Mocking, stubbing, and spying are powerful techniques that can help you write more effective and isolated tests for your Aurelia components. By leveraging tools like Sinon and Aurelia's dependency injection system, you can create test environments that are both flexible and easy to control. Whether you're writing unit tests or integration tests, these methods will enable you to test your components' behavior accurately and with confidence.

## Comprehensive Dependency Injection Mocking

### Testing Components with `@inject` Decorator

Modern Aurelia 2 supports both constructor injection and the `resolve()` function. Here's how to test both patterns:

```typescript
import { IHttpClient } from '@aurelia/fetch-client';

// Component using @inject decorator (traditional pattern)
@inject(ILogger, IHttpClient)
export class UserService {
  constructor(
    private logger: ILogger,
    private http: IHttpClient
  ) {}

  async getUser(id: number) {
    this.logger.info(`Fetching user ${id}`);
    const response = await this.http.fetch(`/api/users/${id}`);
    return response.json();
  }
}

// Component using resolve() function (modern pattern)
export class ProfileComponent {
  private userService = resolve(UserService);
  private logger = resolve(ILogger);

  async loadProfile(userId: number) {
    this.logger.debug('Loading profile');
    return this.userService.getUser(userId);
  }
}
```

**Testing the @inject pattern:**

Keep the fixture's real `ILogger` and spy on its methods. A partial replacement like `{ info: jest.fn() }` also replaces the logger Aurelia uses at startup. In a development build, Aurelia can read `logger.root.config` before your test even calls the service.

```typescript
describe('UserService with @inject', () => {
  it('uses injected dependencies correctly', async () => {
    const mockHttpClient = {
      fetch: jest.fn().mockResolvedValue({
        json: async () => ({ id: 1, name: 'John' })
      })
    };

    const { component, container, startPromise, stop } = createFixture(
      '',
      UserService,
      [Registration.instance(IHttpClient, mockHttpClient)]
    );

    await startPromise;
    const mockLogger = container.get(ILogger);
    jest.spyOn(mockLogger, 'info');

    const result = await component.getUser(1);

    expect(mockLogger.info).toHaveBeenCalledWith('Fetching user 1');
    expect(mockHttpClient.fetch).toHaveBeenCalledWith('/api/users/1');
    expect(result).toEqual({ id: 1, name: 'John' });

    await stop(true);
  });
});
```

**Testing the resolve() pattern:**

```typescript
describe('ProfileComponent with resolve()', () => {
  it('resolves dependencies correctly', async () => {
    const mockUserService = {
      getUser: jest.fn().mockResolvedValue({ id: 1, name: 'John' })
    };

    const { component, container, startPromise, stop } = createFixture(
      '',
      ProfileComponent,
      [Registration.instance(UserService, mockUserService)]
    );

    await startPromise;
    const mockLogger = container.get(ILogger);
    jest.spyOn(mockLogger, 'debug');

    const result = await component.loadProfile(1);

    expect(mockLogger.debug).toHaveBeenCalledWith('Loading profile');
    expect(mockUserService.getUser).toHaveBeenCalledWith(1);
    expect(result).toEqual({ id: 1, name: 'John' });

    await stop(true);
  });
});
```

### Testing Interface-Based Dependency Injection

When using interface tokens (the recommended Aurelia 2 pattern):

```typescript
// Define interface and token
export interface IDataService {
  fetchData(id: string): Promise<{ id: string; data: string }>;
  saveData(data: { id: string; data: string }): Promise<void>;
}

export const IDataService = DI.createInterface<IDataService>('IDataService', x => x.singleton(DataServiceImpl));

// Implementation
export class DataServiceImpl implements IDataService {
  private readonly records = new Map<string, string>();

  async fetchData(id: string) {
    return { id, data: this.records.get(id) ?? '' };
  }

  async saveData(data: { id: string; data: string }) {
    this.records.set(data.id, data.data);
  }
}

// Component using the interface
export class DataComponent {
  private dataService = resolve(IDataService);

  async load(id: string) {
    return this.dataService.fetchData(id);
  }
}
```

**Testing interface-based injection:**

Use the same key as the component. Creating another key with the same description won't find the registration.

```typescript
describe('Interface-based DI testing', () => {
  it('mocks interface implementations', async () => {
    // Create a complete mock implementing the interface
    const mockDataService: IDataService = {
      fetchData: jest.fn().mockResolvedValue({ id: '1', data: 'test' }),
      saveData: jest.fn().mockResolvedValue(undefined)
    };

    const { component, container, startPromise, stop } = createFixture(
      '',
      DataComponent,
      [Registration.instance(IDataService, mockDataService)]
    );

    await startPromise;
    expect(container.get(IDataService)).toBe(mockDataService);
    const otherKey = DI.createInterface<IDataService>('IDataService');
    expect(container.get(optional(otherKey))).toBeUndefined();

    const result = await component.load('1');

    expect(mockDataService.fetchData).toHaveBeenCalledWith('1');
    expect(result).toEqual({ id: '1', data: 'test' });

    await stop(true);
  });
});
```

### Testing Optional Dependencies

For services with optional dependencies:

```typescript
const ICacheService = DI.createInterface<{
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}>('ICacheService');

export class OptionalDependencyComponent {
  private cacheService = resolve(optional(ICacheService));
  private logger = resolve(ILogger);

  async fetchFromApi(key: string) {
    const response = await fetch('/api/data/' + encodeURIComponent(key));
    return response.json();
  }

  async loadData(key: string) {
    let data: unknown;

    // Use cache if available
    if (this.cacheService) {
      data = await this.cacheService.get(key);
      if (data != null) {
        this.logger.info('Data loaded from cache');
        return data;
      }
    }

    data = await this.fetchFromApi(key);
    this.logger.info('Data loaded from API');

    return data;
  }
}
```

**Testing with and without the optional dependency:**

```typescript
describe('Optional dependencies', () => {
  it('uses cache when available', async () => {
    const mockCacheService = {
      get: jest.fn().mockResolvedValue({ cached: true }),
      set: jest.fn()
    };

    const { component, container, startPromise, stop } = createFixture(
      '',
      OptionalDependencyComponent,
      [Registration.instance(ICacheService, mockCacheService)]
    );

    await startPromise;
    const mockLogger = container.get(ILogger);
    jest.spyOn(mockLogger, 'info');
    const fetchFromApi = jest.spyOn(component, 'fetchFromApi').mockResolvedValue({ fromApi: true });

    const result = await component.loadData('test-key');

    expect(mockCacheService.get).toHaveBeenCalledWith('test-key');
    expect(mockLogger.info).toHaveBeenCalledWith('Data loaded from cache');
    expect(fetchFromApi).not.toHaveBeenCalled();
    expect(result).toEqual({ cached: true });

    await stop(true);
  });

  it('falls back when cache unavailable', async () => {
    // Don't register ICacheService - it will be undefined
    const { component, container, startPromise, stop } = createFixture(
      '',
      OptionalDependencyComponent
    );

    await startPromise;
    const mockLogger = container.get(ILogger);
    jest.spyOn(mockLogger, 'info');

    // Mock the fetchFromApi method
    jest.spyOn(component, 'fetchFromApi').mockResolvedValue({ fromApi: true });

    const result = await component.loadData('test-key');

    expect(component.fetchFromApi).toHaveBeenCalledWith('test-key');
    expect(mockLogger.info).toHaveBeenCalledWith('Data loaded from API');
    expect(result).toEqual({ fromApi: true });

    await stop(true);
  });
});
```

### Testing Service Dependency Chains

When Service A depends on Service B which depends on Service C:

```typescript
// Service C (leaf dependency)
export interface DatabaseService {
  query(sql: string, params: number[]): Promise<{ id: number; name: string }[]>;
}

export const DatabaseService = DI.createInterface<DatabaseService>('DatabaseService');

// Service B (middle dependency)
export class RepositoryService {
  private db = resolve(DatabaseService);

  async findUser(id: number) {
    const rows = await this.db.query('SELECT * FROM users WHERE id = ?', [id]);
    return rows[0];
  }
}

// Service A (top-level dependency)
export class UserLookupService {
  private repository = resolve(RepositoryService);
  private logger = resolve(ILogger);

  async getUser(id: number) {
    this.logger.info(`Getting user ${id}`);
    return this.repository.findUser(id);
  }
}

// Component using Service A
export class UserComponent {
  private userService = resolve(UserLookupService);

  async loadUser(id: number) {
    return this.userService.getUser(id);
  }
}
```

**Testing the entire chain:**

```typescript
describe('Service dependency chains', () => {
  it('mocks the database and keeps the rest of the chain', async () => {
    // Mock the leaf dependency
    const mockDatabaseService = {
      query: jest.fn().mockResolvedValue([{ id: 1, name: 'John' }])
    };

    const { component, container, startPromise, stop } = createFixture(
      '',
      UserComponent,
      [UserLookupService, RepositoryService, // Let middle services be real
        Registration.instance(DatabaseService, mockDatabaseService)
      ]
    );

    await startPromise;
    const mockLogger = container.get(ILogger);
    jest.spyOn(mockLogger, 'info');

    const result = await component.loadUser(1);

    expect(mockLogger.info).toHaveBeenCalledWith('Getting user 1');
    expect(mockDatabaseService.query).toHaveBeenCalledWith('SELECT * FROM users WHERE id = ?', [1]);
    expect(result).toEqual({ id: 1, name: 'John' });

    await stop(true);
  });

  it('mocks individual layers for isolation', async () => {
    // Mock only the repository layer to test UserLookupService in isolation
    const mockRepository = {
      findUser: jest.fn().mockResolvedValue({ id: 1, name: 'John' })
    };

    const { component, container, startPromise, stop } = createFixture(
      '',
      UserComponent,
      [UserLookupService, // Don't include RepositoryService
        Registration.instance(RepositoryService, mockRepository)
      ]
    );

    await startPromise;
    const mockLogger = container.get(ILogger);
    jest.spyOn(mockLogger, 'info');

    const result = await component.loadUser(1);

    expect(mockLogger.info).toHaveBeenCalledWith('Getting user 1');
    expect(mockRepository.findUser).toHaveBeenCalledWith(1);
    expect(result).toEqual({ id: 1, name: 'John' });

    await stop(true);
  });
});
```

### Testing Mixed DI Patterns

Components that use both `@inject` in constructor and `resolve()` for some dependencies:

```typescript
const IApiService = DI.createInterface<{
  process(data: unknown): Promise<{ processed: boolean }>;
}>('IApiService');

@inject(ILogger)
export class MixedDIComponent {
  private apiService = resolve(IApiService); // resolved dependency
  private cacheService = resolve(optional(ICacheService)); // optional resolved dependency

  constructor(
    private logger: ILogger // injected dependency
  ) {}

  async processData(data: any) {
    this.logger.info('Processing data');

    // Use cache if available
    if (this.cacheService) {
      await this.cacheService.set('data', data);
    }

    return this.apiService.process(data);
  }
}
```

**Testing mixed patterns:**

```typescript
describe('Mixed DI patterns', () => {
  it('handles both inject and resolve patterns', async () => {
    const mockApiService = {
      process: jest.fn().mockResolvedValue({ processed: true })
    };

    const mockCacheService = {
      get: jest.fn(),
      set: jest.fn().mockResolvedValue(undefined)
    };

    const { component, container, startPromise, stop } = createFixture(
      '',
      MixedDIComponent,
      [
        Registration.instance(IApiService, mockApiService), // For resolve()
        Registration.instance(ICacheService, mockCacheService) // For optional resolve()
      ]
    );

    await startPromise;
    const mockLogger = container.get(ILogger);
    jest.spyOn(mockLogger, 'info');

    const result = await component.processData({ test: 'data' });

    expect(mockLogger.info).toHaveBeenCalledWith('Processing data');
    expect(mockCacheService.set).toHaveBeenCalledWith('data', { test: 'data' });
    expect(mockApiService.process).toHaveBeenCalledWith({ test: 'data' });
    expect(result).toEqual({ processed: true });

    await stop(true);
  });
});
```

### Testing Factory and Transient Dependencies

When services are registered as transient (new instance each time) or factories:

```typescript
import { transient } from 'aurelia';

// Transient service - new instance each time
@transient
export class TransientService {
  private id = Math.random();

  getId() {
    return this.id;
  }
}

export class TransientUsingComponent {
  private resolveService = resolve(lazy(TransientService));

  getService() {
    return this.resolveService();
  }
}

// Factory service
export interface INotification {
  send(message: string): Promise<{ sent: boolean; via: string }>;
}

export interface INotificationFactory {
  createNotification(type: string): INotification;
}

export const INotificationFactory = DI.createInterface<INotificationFactory>('INotificationFactory');

// Component using factory
export class NotificationComponent {
  private notificationFactory = resolve(INotificationFactory);

  async sendNotification(type: string, message: string) {
    const notification = this.notificationFactory.createNotification(type);
    return notification.send(message);
  }
}
```

**Testing factory patterns:**

Here `lazy(TransientService)` defers the lookup until you call `getService()`. The singleton test expects the same instance twice. The transient test expects two different instances.

```typescript
describe('Factory and transient testing', () => {
  it('mocks factory methods', async () => {
    const mockEmailNotification = {
      send: jest.fn().mockResolvedValue({ sent: true, via: 'email' })
    };

    const mockSmsNotification = {
      send: jest.fn().mockResolvedValue({ sent: true, via: 'sms' })
    };

    const mockNotificationFactory = {
      createNotification: jest.fn().mockImplementation((type: string) => {
        return type === 'email' ? mockEmailNotification : mockSmsNotification;
      })
    };

    const { component, startPromise, stop } = createFixture(
      '',
      NotificationComponent,
      [Registration.instance(INotificationFactory, mockNotificationFactory)]
    );

    await startPromise;

    const result = await component.sendNotification('email', 'Test message');

    expect(mockNotificationFactory.createNotification).toHaveBeenCalledWith('email');
    expect(mockEmailNotification.send).toHaveBeenCalledWith('Test message');
    expect(mockSmsNotification.send).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: true, via: 'email' });

    await stop(true);
  });

  it('reuses a singleton across the same two requests', async () => {
    const { component } = await createFixture(
      '',
      TransientUsingComponent,
      [Registration.singleton(TransientService, TransientService)]
    ).started;

    expect(component.getService()).toBe(component.getService());
  });

  it('handles transient services', async () => {
    // For transient services, you might want to mock the class itself
    const mockTransientService = jest.fn().mockImplementation(() => ({
      getId: jest.fn().mockReturnValue('mocked-id')
    }));

    const { component, startPromise, stop } = createFixture(
      '',
      TransientUsingComponent,
      [Registration.transient(TransientService, mockTransientService)]
    );

    await startPromise;

    // Test that each resolve creates a new mocked instance
    const service1 = component.getService();
    const service2 = component.getService();

    expect(mockTransientService).toHaveBeenCalledTimes(2);
    expect(service1).not.toBe(service2);
    expect(service1.getId()).toBe('mocked-id');
    expect(service2.getId()).toBe('mocked-id');

    await stop(true);
  });
});
```

### Testing Circular Dependencies and Complex DI Scenarios

When you have complex DI scenarios with potential circular dependencies:

```typescript
// Service A depends on Service B
export class ServiceA {
  private getServiceB = resolve(lazy(ServiceB)); // Lazy resolve to handle circularity

  processA(data: string): string {
    return this.getServiceB().processB(`A:${data}`);
  }
}

// Service B depends on Service A
export class ServiceB {
  private serviceA = resolve(ServiceA);

  processB(data: string): string {
    if (data === 'A:recursive') {
      return this.serviceA.processA('recursive-handled');
    }
    return `B:${data}`;
  }
}

// Component using both services
export class CircularDependencyComponent {
  private serviceA = resolve(ServiceA);

  process(data: string) {
    return this.serviceA.processA(data);
  }
}
```

**Testing circular dependencies:**

```typescript
describe('Circular dependency testing', () => {
  it('constructs the real services before following the circular reference', async () => {
    const { component } = await createFixture('', CircularDependencyComponent, [
      Registration.singleton(ServiceA, ServiceA),
      Registration.singleton(ServiceB, ServiceB)
    ]).started;

    expect(component.process('recursive')).toBe('B:A:recursive-handled');
  });

  it('mocks circular dependencies', async () => {
    // Create mocks that can reference each other
    const mockServiceA = {
      processA: jest.fn()
    };

    const mockServiceB = {
      processB: jest.fn().mockImplementation((data: string) => {
        if (data === 'A:recursive') {
          return mockServiceA.processA('recursive-handled');
        }
        return `B:${data}`;
      })
    };

    // Set up the circular reference in the mock
    mockServiceA.processA.mockImplementation((data: any) => {
      return mockServiceB.processB(`A:${data}`);
    });

    const { component, startPromise, stop } = createFixture(
      '',
      CircularDependencyComponent,
      [
        Registration.instance(ServiceA, mockServiceA),
        Registration.instance(ServiceB, mockServiceB)
      ]
    );

    await startPromise;

    const result = component.process('test');

    expect(mockServiceA.processA).toHaveBeenCalledWith('test');
    expect(mockServiceB.processB).toHaveBeenCalledWith('A:test');
    expect(result).toBe('B:A:test');

    await stop(true);
  });
});
```

### Testing Scoped/Hierarchical DI

When you have child containers or scoped dependencies:

```typescript
import { IContainer } from '@aurelia/kernel';

// Parent service
export class ParentService {
  getParentData() {
    return 'parent-data';
  }
}

// Child service that might override parent
export class ChildService extends ParentService {
  getParentData() {
    return 'child-override-data';
  }

  getChildData() {
    return 'child-specific-data';
  }
}

// Component that creates child scopes
export class ScopedComponent {
  private parentService = resolve(ParentService);
  private parent = resolve(IContainer);

  createChildScope() {
    const child = this.parent.createChild();
    child.register(Registration.aliasTo(ChildService, ParentService));
    return {
      child,
      parentData: this.parentService.getParentData(),
      childService: child.get(ChildService)
    };
  }
}
```

**Testing hierarchical DI:**

```typescript
describe('Hierarchical DI testing', () => {
  it('handles parent-child service relationships', async () => {
    const mockParentService = {
      getParentData: jest.fn().mockReturnValue('mocked-parent')
    };

    const mockChildService = {
      getParentData: jest.fn().mockReturnValue('mocked-child-override'),
      getChildData: jest.fn().mockReturnValue('mocked-child-specific')
    };

    const { component, container, startPromise, stop } = createFixture(
      '',
      ScopedComponent,
      [
        Registration.instance(ParentService, mockParentService),
        Registration.instance(ChildService, mockChildService)
      ]
    );

    await startPromise;

    const scope = component.createChildScope();
    try {
      expect(mockParentService.getParentData).toHaveBeenCalled();
      expect(scope.parentData).toBe('mocked-parent');
      expect(scope.childService.getChildData()).toBe('mocked-child-specific');
      expect(scope.child.get(ParentService).getParentData()).toBe('mocked-child-override');
      expect(container.get(ParentService)).toBe(mockParentService);
    } finally {
      scope.child.dispose();
    }

    await stop(true);
  });
});
```

### Testing Conditional DI and Dynamic Registration

When services are conditionally registered or resolved based on runtime conditions:

```typescript
const IAppConfig = DI.createInterface<{ useCache: boolean }>('IAppConfig');

interface DataSource {
  getData(id: string): Promise<unknown>;
}

const ICachedDataService = DI.createInterface<DataSource>('ICachedDataService');
const IDirectDataService = DI.createInterface<DataSource>('IDirectDataService');

// Configuration-based service resolution
export class ConfigurableComponent {
  private config = resolve(IAppConfig);
  private dataService: DataSource;

  constructor() {
    // Conditional resolution based on configuration
    if (this.config.useCache) {
      this.dataService = resolve(ICachedDataService);
    } else {
      this.dataService = resolve(IDirectDataService);
    }
  }

  async loadData(id: string) {
    return this.dataService.getData(id);
  }
}
```

**Testing conditional DI:**

```typescript
describe('Conditional DI testing', () => {
  it('resolves cached service when cache is enabled', async () => {
    const mockConfig = {
      useCache: true,
      apiEndpoint: 'http://test.api'
    };

    const mockCachedDataService = {
      getData: jest.fn().mockResolvedValue({ cached: true, data: 'test' })
    };

    const { component, startPromise, stop } = createFixture(
      '',
      ConfigurableComponent,
      [
        Registration.instance(IAppConfig, mockConfig),
        Registration.instance(ICachedDataService, mockCachedDataService)
      ]
    );

    await startPromise;

    const result = await component.loadData('test-id');

    expect(mockCachedDataService.getData).toHaveBeenCalledWith('test-id');
    expect(result).toEqual({ cached: true, data: 'test' });

    await stop(true);
  });

  it('resolves direct service when cache is disabled', async () => {
    const mockConfig = {
      useCache: false,
      apiEndpoint: 'http://test.api'
    };

    const mockDirectDataService = {
      getData: jest.fn().mockResolvedValue({ direct: true, data: 'test' })
    };

    const { component, startPromise, stop } = createFixture(
      '',
      ConfigurableComponent,
      [
        Registration.instance(IAppConfig, mockConfig),
        Registration.instance(IDirectDataService, mockDirectDataService)
      ]
    );

    await startPromise;

    const result = await component.loadData('test-id');

    expect(mockDirectDataService.getData).toHaveBeenCalledWith('test-id');
    expect(result).toEqual({ direct: true, data: 'test' });

    await stop(true);
  });
});
```

## Advanced Mocking Patterns

### Testing with Aurelia's Built-in Testing Utilities

Aurelia provides built-in testing utilities for common scenarios:

```typescript
import { createSpy } from '@aurelia/testing';
const ProcessingService = DI.createInterface<{ process(value: string): void }>('ProcessingService');

class ProcessingComponent {
  private service = resolve(ProcessingService);

  processData(value: string) {
    this.service.process(value);
  }
}

describe('Component with built-in spy', () => {
  it('tracks method calls', async () => {
    const spy = createSpy();
    const mockService = {
      process: spy
    };

    const { component, startPromise, stop } = createFixture(
      '',
      ProcessingComponent,
      [Registration.instance(ProcessingService, mockService)]
    );

    await startPromise;

    component.processData('test');

    expect(spy.calls.length).toBe(1);
    expect(spy.calls[0]).toEqual(['test']);

    await stop(true);
  });
});
```

### Mocking Complex Dependencies

For services with multiple methods and properties:

```typescript
const IUserApi = DI.createInterface<{
  currentUser: { id: number; name: string };
  get(path: string): Promise<{ data: string }>;
}>('IUserApi');

class ApiComponent {
  private api = resolve(IUserApi);
  userData?: { data: string };

  async loadUserData() {
    this.userData = await this.api.get(`/user/${this.api.currentUser.id}`);
  }
}

describe('Complex service mocking', () => {
  it('mocks a complex service', async () => {
    const mockApiService = {
      baseUrl: 'http://test-api.com',
      get: jest.fn().mockResolvedValue({ data: 'test' }),
      post: jest.fn().mockResolvedValue({ success: true }),
      isAuthenticated: jest.fn().mockReturnValue(true),
      currentUser: { id: 1, name: 'Test User' }
    };

    const { component, assertText, startPromise, stop } = createFixture(
      '<output>${userData?.data}</output>',
      ApiComponent,
      [Registration.instance(IUserApi, mockApiService)]
    );

    await startPromise;

    await component.loadUserData();

    expect(mockApiService.get).toHaveBeenCalledWith('/user/1');
    expect(component.userData).toEqual({ data: 'test' });
    await tasksSettled();
    assertText('output', 'test');

    await stop(true);
  });
});
```

### Mocking Multiple Related Services

```typescript
const AuthService = DI.createInterface<{ isLoggedIn(): boolean }>('AuthService');
const PermissionService = DI.createInterface<{ hasPermission(name: string): boolean }>('PermissionService');

class AdminPanel {
  private auth = resolve(AuthService);
  private permissions = resolve(PermissionService);
  private logger = resolve(ILogger);

  performAdminAction() {
    if (this.auth.isLoggedIn() && this.permissions.hasPermission('admin')) {
      this.logger.info('Admin action performed');
    }
  }
}

describe('Multiple service mocking', () => {
  it('mocks multiple interdependent services', async () => {
    const mockAuthService = {
      isLoggedIn: jest.fn().mockReturnValue(true),
      getCurrentUser: jest.fn().mockReturnValue({ id: 1, role: 'admin' })
    };

    const mockPermissionService = {
      hasPermission: jest.fn().mockReturnValue(true),
      getUserPermissions: jest.fn().mockReturnValue(['read', 'write'])
    };

    const { component, container, startPromise, stop } = createFixture(
      '',
      AdminPanel,
      [
        Registration.instance(AuthService, mockAuthService),
        Registration.instance(PermissionService, mockPermissionService)
      ]
    );

    await startPromise;
    const mockLogger = container.get(ILogger);
    jest.spyOn(mockLogger, 'info');

    component.performAdminAction();

    expect(mockAuthService.isLoggedIn).toHaveBeenCalled();
    expect(mockPermissionService.hasPermission).toHaveBeenCalledWith('admin');
    expect(mockLogger.info).toHaveBeenCalledWith('Admin action performed');

    mockPermissionService.hasPermission.mockReturnValue(false);
    component.performAdminAction();
    expect(mockLogger.info).toHaveBeenCalledTimes(1);

    await stop(true);
  });
});
```

### Testing Error Scenarios

```typescript
class ErrorHandlingComponent {
  private dataService = resolve(IDataService);
  errorMessage = '';
  data = '';

  async loadData() {
    try {
      const result = await this.dataService.fetchData('1');
      this.data = result.data;
      this.errorMessage = '';
    } catch {
      this.errorMessage = 'Failed to load data';
    }
  }
}

describe('Error handling', () => {
  it('handles service errors gracefully', async () => {
    const mockService = {
      fetchData: jest.fn().mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValue({ id: '1', data: 'Ready' })
    };

    const { component, appHost, assertText, startPromise, stop } = createFixture(
      '<p if.bind="errorMessage" class="error-display">${errorMessage}</p><output>${data}</output>',
      ErrorHandlingComponent,
      [Registration.instance(IDataService, mockService)]
    );

    await startPromise;

    // Trigger the error scenario
    await component.loadData();

    await tasksSettled();
    // Verify error handling
    expect(component.errorMessage).toBe('Failed to load data');
    expect(appHost.querySelector('.error-display')?.textContent).toBe('Failed to load data');
    expect(mockService.fetchData).toHaveBeenCalledWith('1');

    // Retry on the same component
    await component.loadData();
    await tasksSettled();
    expect(appHost.querySelector('.error-display')).toBeNull();
    assertText('output', 'Ready');
    expect(mockService.fetchData.mock.calls).toEqual([['1'], ['1']]);

    await stop(true);
  });
});
```

### Spy Verification Patterns

```typescript
interface User {
  id: number;
  name: string;
  email: string;
}

const IUserEditor = DI.createInterface<{ updateUser(user: User): void }>('IUserEditor');

class UserEditor {
  private service = resolve(IUserEditor);

  saveUser(user: User) {
    this.service.updateUser(user);
  }
}

describe('Spy verification patterns', () => {
  it('verifies method calls with complex arguments', async () => {
    const mockService = {
      updateUser: jest.fn()
    };

    const { component, startPromise, stop } = createFixture(
      '',
      UserEditor,
      [Registration.instance(IUserEditor, mockService)]
    );

    await startPromise;

    component.saveUser({ id: 1, name: 'John', email: 'john@example.com' });

    // Verify selected properties of the argument
    expect(mockService.updateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        name: 'John',
        email: 'john@example.com'
      })
    );

    // Verify call count
    expect(mockService.updateUser).toHaveBeenCalledTimes(1);

    // Verify call order (if multiple calls)
    component.saveUser({ id: 2, name: 'Jane', email: 'jane@example.com' });
    expect(mockService.updateUser).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: 1 }));
    expect(mockService.updateUser).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: 2 }));

    await stop(true);
  });
});
```

## Testing with Official Aurelia Packages

When your application uses official Aurelia packages, you'll need specific testing strategies for each package. Here's comprehensive guidance for testing with the most commonly used Aurelia packages.

### Testing with @aurelia/validation

The validation package provides form validation capabilities. Here's how to test components that use validation:

```typescript
import { IValidationRules } from '@aurelia/validation';
import { IValidationController, ValidationHtmlConfiguration } from '@aurelia/validation-html';
import { newInstanceForScope } from '@aurelia/kernel';

// Component using validation with @inject decorator and newInstanceForScope
@inject(newInstanceForScope(IValidationController))
export class UserForm {
  firstName = '';
  lastName = '';
  email = '';

  constructor(private validationController: IValidationController) {
    resolve(IValidationRules).on(this)
      .ensure('firstName').required()
      .ensure('lastName').required()
      .ensure('email').required().email();
    this.validationController.addObject(this);
  }

  async submit() {
    const result = await this.validationController.validate();
    if (result.valid) {
      // Submit form
      return { success: true };
    }
    return { success: false, errors: result.results.filter(error => !error.valid) };
  }
}

// Alternative using resolve() function with newInstanceForScope (modern Aurelia 2 pattern)
export class UserFormModern {
  firstName = '';
  lastName = '';
  email = '';

  private validationController = resolve(newInstanceForScope(IValidationController));

  constructor() {
    resolve(IValidationRules).on(this)
      .ensure('firstName').required()
      .ensure('lastName').required()
      .ensure('email').required().email();
    this.validationController.addObject(this);
  }

  async submit() {
    const result = await this.validationController.validate();
    if (result.valid) {
      return { success: true };
    }
    return { success: false, errors: result.results.filter(error => !error.valid) };
  }
}
```

**Testing validation behavior:**

Use the real [validation controller](../../aurelia-packages/validation/validation-controller.md). Both components request a new controller for their scope. Supplying a fixed result wouldn't exercise the rules.

```typescript
describe('UserForm with validation', () => {
  it('validates required fields', async () => {

    const { component, type, startPromise, stop } = createFixture(
      '<input value.bind="lastName">',
      UserForm,
      [ValidationHtmlConfiguration]
    );

    await startPromise;

    type('input', 'Doe');
    const result = await component.submit();

    expect(result.success).toBe(false);
    expect(result.errors).toHaveLength(2);
    expect(result.errors?.map(error => error.propertyName).sort()).toEqual(['email', 'firstName']);

    await stop(true);
  });

  it('submits when validation passes', async () => {
    const { component, startPromise, stop } = createFixture(
      '',
      UserFormModern,
      [ValidationHtmlConfiguration]
    );

    await startPromise;

    component.firstName = 'John';
    component.lastName = 'Doe';
    component.email = 'john@example.com';

    const result = await component.submit();

    expect(result.success).toBe(true);

    await stop(true);
  });
});
```

### Testing with @aurelia/router

The router package handles navigation and routing. Here's how to test router-dependent components:

```typescript
import type { Params } from '@aurelia/router';

// Component using router with @inject decorator
@inject(IRouter)
export class NavigationComponent {
  hasUnsavedChanges = false;

  constructor(private router: IRouter) {}

  async navigateToUser(userId: number) {
    return this.router.load(`/users/${userId}`);
  }

  async navigateWithState(path: string, state: any) {
    return this.router.load(path, { state });
  }

  canUnload(): boolean {
    // Navigation guard logic
    return this.hasUnsavedChanges === false;
  }
}

// Alternative using resolve() function
export class NavigationComponentModern {
  hasUnsavedChanges = false;
  private router = resolve(IRouter);

  async navigateToUser(userId: number) {
    return this.router.load(`/users/${userId}`);
  }

  async navigateWithState(path: string, state: any) {
    return this.router.load(path, { state });
  }

  canUnload(): boolean {
    return this.hasUnsavedChanges === false;
  }
}
```

**Testing router interactions:**

The mock records the navigation request, not the page that opens. Use [the router testing guide](../../router/testing-guide.md) to check a real navigation or whether the router calls a guard.

```typescript
describe('NavigationComponent with router', () => {
  it('requests the user page', async () => {
    const mockRouter = {
      load: jest.fn().mockResolvedValue(true)
    };

    const { trigger, startPromise, stop } = createFixture(
      '<button click.trigger="navigateToUser(123)">Details</button>',
      NavigationComponent,
      [Registration.instance(IRouter, mockRouter)]
    );

    await startPromise;

    trigger.click('button');

    expect(mockRouter.load).toHaveBeenCalledWith('/users/123');

    await stop(true);
  });

  it('navigates with state', async () => {
    const mockRouter = {
      load: jest.fn().mockResolvedValue(true)
    };

    const { component, startPromise, stop } = createFixture(
      '',
      NavigationComponentModern,
      [Registration.instance(IRouter, mockRouter)]
    );

    await startPromise;

    const testState = { previousPage: 'dashboard' };
    expect(await component.navigateWithState('/profile', testState)).toBe(true);

    expect(mockRouter.load).toHaveBeenCalledWith('/profile', { state: testState });

    await stop(true);
  });

  it('checks the canUnload guard directly', async () => {
    const { component, startPromise, stop } = createFixture(
      '',
      NavigationComponent,
      [Registration.instance(IRouter, { load: jest.fn() })]
    );

    await startPromise;

    // Test guard when changes exist
    component.hasUnsavedChanges = true;
    expect(component.canUnload()).toBe(false);

    // Test guard when no changes
    component.hasUnsavedChanges = false;
    expect(component.canUnload()).toBe(true);

    await stop(true);
  });
});
```

**Testing route parameters:**

```typescript
// The router passes route parameters to loading().
export class UserDetailComponent {
  userId = '';
  user?: { id: string; name: string };

  loading(params: Params) {
    this.userId = params.id ?? '';
    return this.loadUser();
  }

  async loadUser() {
    // Load user logic
    this.user = { id: this.userId, name: 'Test User' };
  }
}
```

```typescript
describe('UserDetailComponent route params', () => {
  it('loads user from route parameters', async () => {
    const { component, assertText, startPromise, stop } = createFixture(
      '<output>${userId}</output>',
      UserDetailComponent
    );

    await startPromise;

    await component.loading({ id: '456' });
    await tasksSettled();
    assertText('output', '456');

    expect(component.userId).toBe('456');
    expect(component.user).toEqual({ id: '456', name: 'Test User' });

    await stop(true);
  });
});
```

### Testing with @aurelia/state

The state package provides state management capabilities. Here's how to test state-connected components:

```typescript
import { IStore, StateDefaultConfiguration, fromState } from '@aurelia/state';

interface Profile {
  id: number;
  name: string;
}

// Actions
export const updateUser = (user: Profile) => ({ type: 'UPDATE_USER', user });

// Component connected to state using @inject
@customElement({ name: 'user-profile-component', template: '<output>${user.name}</output>' })
@inject(IStore)
export class UserProfileComponent {
  @fromState((state: { user: Profile }) => state.user) user!: Profile;

  constructor(private store: IStore<object>) {}

  updateProfile(userData: Profile) {
    return this.store.dispatch(updateUser(userData));
  }
}

// To test dispatch alone, the component only needs the store's dispatch method.
export class UserProfileComponentModern {
  private store = resolve(IStore);

  updateProfile(userData: Profile) {
    return this.store.dispatch(updateUser(userData));
  }
}
```

**Testing state connections:**

Use the [state plugin](../../aurelia-packages/state.md) for the first test. It creates the default store during startup, so mount the profile as a child. Dispatch an action instead of calling a change handler yourself.

```typescript
describe('UserProfileComponent with state', () => {
  it('updates when state changes', async () => {
    const state = StateDefaultConfiguration.init(
      { user: { id: 1, name: 'John' } },
      (current, action) => action === 'rename'
        ? { user: { ...current.user, name: 'Jane' } }
        : current
    );

    const { container, assertText, startPromise, stop } = createFixture(
      '<user-profile-component></user-profile-component>',
      class App {},
      [UserProfileComponent, state]
    );

    await startPromise;

    assertText('output', 'John');
    await container.get(IStore).dispatch('rename');
    await tasksSettled();
    assertText('output', 'Jane');

    await stop(true);
  });

  it('dispatches actions correctly', async () => {
    const mockStore = {
      dispatch: jest.fn()
    };

    const { component, startPromise, stop } = createFixture(
      '',
      UserProfileComponentModern,
      [Registration.instance(IStore, mockStore)]
    );

    await startPromise;

    const newUserData = { id: 2, name: 'Bob' };
    await component.updateProfile(newUserData);

    expect(mockStore.dispatch).toHaveBeenCalledWith({
      type: 'UPDATE_USER',
      user: newUserData
    });

    await stop(true);
  });
});
```

### Testing with @aurelia/dialog

The dialog package provides modal dialog functionality:

```typescript
import { DialogCloseResult, IDialogService, IDialogController } from '@aurelia/dialog';

// Component that opens dialogs using @inject
@inject(IDialogService)
export class DialogOpenerComponent {
  constructor(private dialogService: IDialogService) {}

  async openConfirmDialog(message: string) {
    const result = await this.dialogService.open({
      component: () => ConfirmDialog,
      model: { message }
    }).whenClosed();
    return result.status === 'cancel';
  }
}

// Alternative using resolve() function
export class DialogOpenerComponentModern {
  private dialogService = resolve(IDialogService);

  async openConfirmDialog(message: string) {
    const result = await this.dialogService.open({
      component: () => ConfirmDialogModern,
      model: { message }
    }).whenClosed();
    return result.status === 'cancel';
  }
}

// Dialog component using @inject
@customElement({ name: 'confirm-dialog', template: '<p>${message}</p><button click.trigger="confirm()">Confirm</button><button click.trigger="cancel()">Cancel</button>' })
@inject(IDialogController)
export class ConfirmDialog {
  message = '';

  constructor(private dialogController: IDialogController) {}

  activate(model: any) {
    this.message = model.message;
  }

  confirm() {
    return this.dialogController.ok('confirmed');
  }

  cancel() {
    return this.dialogController.cancel('cancelled');
  }
}

// Alternative dialog using resolve()
@customElement({ name: 'confirm-dialog-modern', template: '<p>${message}</p><button click.trigger="confirm()">Confirm</button><button click.trigger="cancel()">Cancel</button>' })
export class ConfirmDialogModern {
  message = '';
  private dialogController = resolve(IDialogController);

  activate(model: any) {
    this.message = model.message;
  }

  confirm() {
    return this.dialogController.ok('confirmed');
  }

  cancel() {
    return this.dialogController.cancel('cancelled');
  }
}
```

**Testing dialog interactions:**

Awaiting `open()` tells you whether the dialog opened. To check the user's decision, use `open(...).whenClosed()`. The following tests stub just that part of the [dialog service](../../aurelia-packages/dialog.md); they don't open a modal.

```typescript
describe('DialogOpenerComponent', () => {
  it('requests a confirmation dialog', async () => {
    const mockDialogResult = DialogCloseResult.create('ok', 'confirmed');

    const mockDialogService = {
      open: jest.fn().mockReturnValue({
        whenClosed: jest.fn().mockResolvedValue(mockDialogResult)
      })
    };

    const { component, startPromise, stop } = createFixture(
      '',
      DialogOpenerComponent,
      [Registration.instance(IDialogService, mockDialogService)]
    );

    await startPromise;

    const wasCancelled = await component.openConfirmDialog('Are you sure?');

    expect(mockDialogService.open).toHaveBeenCalledWith({
      component: expect.any(Function),
      model: { message: 'Are you sure?' }
    });
    expect(wasCancelled).toBe(false);

    await stop(true);
  });

  it('handles dialog cancellation', async () => {
    const mockDialogResult = DialogCloseResult.create('cancel', 'cancelled');

    const mockDialogService = {
      open: jest.fn().mockReturnValue({
        whenClosed: jest.fn().mockResolvedValue(mockDialogResult)
      })
    };

    const { component, startPromise, stop } = createFixture(
      '',
      DialogOpenerComponentModern,
      [Registration.instance(IDialogService, mockDialogService)]
    );

    await startPromise;

    const wasCancelled = await component.openConfirmDialog('Delete item?');

    expect(wasCancelled).toBe(true);

    await stop(true);
  });
});

describe('ConfirmDialog component', () => {
  it('activates with model data', async () => {
    const mockDialogController = {
      ok: jest.fn(),
      cancel: jest.fn(),
      error: jest.fn()
    };

    const { component, assertText, startPromise, stop } = createFixture(
      '<p>${message}</p>',
      ConfirmDialog,
      [Registration.instance(IDialogController, mockDialogController)]
    );

    await startPromise;

    component.activate({ message: 'Test message' });

    expect(component.message).toBe('Test message');
    await tasksSettled();
    assertText('p', 'Test message');

    await stop(true);
  });

  it.each(['confirm', 'cancel'])('handles the %s button', async button => {
    const mockDialogController = {
      ok: jest.fn(async (value?: unknown) => DialogCloseResult.create('ok', value)),
      cancel: jest.fn(async (value?: unknown) => DialogCloseResult.create('cancel', value))
    };

    const { trigger, startPromise, stop } = createFixture(
      '<button id="confirm" click.trigger="confirm()">Confirm</button><button id="cancel" click.trigger="cancel()">Cancel</button>',
      ConfirmDialogModern,
      [Registration.instance(IDialogController, mockDialogController)]
    );

    await startPromise;

    trigger.click('#' + button);
    if (button === 'confirm') {
      expect(mockDialogController.ok).toHaveBeenCalledWith('confirmed');
      expect(mockDialogController.cancel).not.toHaveBeenCalled();
    } else {
      expect(mockDialogController.cancel).toHaveBeenCalledWith('cancelled');
      expect(mockDialogController.ok).not.toHaveBeenCalled();
    }

    await stop(true);
  });
});
```

### Testing with @aurelia/fetch-client

The fetch client provides HTTP request capabilities:

```typescript
import { HttpClient } from '@aurelia/fetch-client';

// Using @inject decorator
@inject(HttpClient)
export class ApiService {
  constructor(private http: Pick<HttpClient, 'fetch'>) {}

  async getUsers() {
    const response = await this.http.fetch('/api/users');
    return response.json();
  }

  async createUser(userData: any) {
    const response = await this.http.fetch('/api/users', {
      method: 'POST',
      body: JSON.stringify(userData),
      headers: { 'Content-Type': 'application/json' }
    });
    return response.json();
  }
}

// Alternative using resolve() function
export class ApiServiceModern {
  private http = resolve(HttpClient);

  async getUsers() {
    const response = await this.http.fetch('/api/users');
    return response.json();
  }

  async createUser(userData: any) {
    const response = await this.http.fetch('/api/users', {
      method: 'POST',
      body: JSON.stringify(userData),
      headers: { 'Content-Type': 'application/json' }
    });
    return response.json();
  }
}
```

**Testing HTTP operations:**

The mocks return just the response method the service uses. They bypass the [client's interceptors](../../aurelia-packages/fetch-client/interceptors.md). A rejected request is different from an HTTP error response.

```typescript
describe('ApiService', () => {
  it('fetches users from API', async () => {
    const mockResponse = {
      json: jest.fn().mockResolvedValue([{ id: 1, name: 'John' }])
    };

    const mockHttpClient = {
      fetch: jest.fn().mockResolvedValue(mockResponse)
    };

    const { component, startPromise, stop } = createFixture(
      '',
      ApiServiceModern,
      [Registration.instance(HttpClient, mockHttpClient)]
    );

    await startPromise;

    const users = await component.getUsers();

    expect(mockHttpClient.fetch).toHaveBeenCalledWith('/api/users');
    expect(users).toEqual([{ id: 1, name: 'John' }]);

    mockHttpClient.fetch.mockRejectedValueOnce(new Error('Offline'));
    await expect(component.getUsers()).rejects.toThrow('Offline');
    await stop(true);
  });

  it('creates user via API', async () => {
    const mockResponse = {
      json: jest.fn().mockResolvedValue({ id: 2, name: 'Jane' })
    };

    const mockHttpClient = {
      fetch: jest.fn().mockResolvedValue(mockResponse)
    };

    const service = new ApiService(mockHttpClient);
    const userData = { name: 'Jane', email: 'jane@example.com' };

    const result = await service.createUser(userData);

    expect(mockHttpClient.fetch).toHaveBeenCalledWith('/api/users', {
      method: 'POST',
      body: JSON.stringify(userData),
      headers: { 'Content-Type': 'application/json' }
    });
    expect(result).toEqual({ id: 2, name: 'Jane' });
  });
});
```

### Testing with @aurelia/i18n

The internationalization package provides translation capabilities:

```typescript
import { I18N, I18nConfiguration } from '@aurelia/i18n';

// Using @inject decorator
@inject(I18N)
export class LocalizedComponent {
  userName = '';

  constructor(private i18n: I18N) {}

  get welcomeMessage() {
    return this.i18n.tr('welcome.message', { name: this.userName });
  }

  changeLanguage(locale: string) {
    return this.i18n.setLocale(locale);
  }
}

// Alternative using resolve() function
export class LocalizedComponentModern {
  userName = '';
  private i18n = resolve(I18N);

  get welcomeMessage() {
    return this.i18n.tr('welcome.message', { name: this.userName });
  }

  changeLanguage(locale: string) {
    return this.i18n.setLocale(locale);
  }
}
```

**Testing i18n functionality:**

The first two tests check calls. The last uses the [i18n plugin](../../aurelia-packages/internationalization.md) to check the translation on screen. The `t` attribute follows the locale. A getter such as `welcomeMessage` doesn't: if a template shows it, the text stays in the old language.

```typescript
describe('LocalizedComponent', () => {
  it('requests the translation with the user name', async () => {
    const mockI18N = {
      tr: jest.fn().mockReturnValue('Welcome, John!'),
      setLocale: jest.fn().mockResolvedValue(undefined)
    };

    const { component, startPromise, stop } = createFixture(
      '',
      LocalizedComponent,
      [Registration.instance(I18N, mockI18N)]
    );

    await startPromise;

    component.userName = 'John';
    const message = component.welcomeMessage;

    expect(mockI18N.tr).toHaveBeenCalledWith('welcome.message', { name: 'John' });
    expect(message).toBe('Welcome, John!');

    await stop(true);
  });

  it('requests the new locale', async () => {
    const mockI18N = {
      tr: jest.fn(),
      setLocale: jest.fn().mockResolvedValue(undefined)
    };

    const { component, startPromise, stop } = createFixture(
      '',
      LocalizedComponentModern,
      [Registration.instance(I18N, mockI18N)]
    );

    await startPromise;

    await component.changeLanguage('es');

    expect(mockI18N.setLocale).toHaveBeenCalledWith('es');

    await stop(true);
  });

  it('updates the displayed text when the locale changes', async () => {
    const i18n = I18nConfiguration.customize(options => {
      options.initOptions = {
        lng: 'en',
        resources: {
          en: { translation: { welcome: 'Welcome' } },
          es: { translation: { welcome: 'Bienvenido' } }
        }
      };
    });
    const { assertText, container } = await createFixture(
      '<span t="welcome"></span>',
      class App {},
      [i18n]
    ).started;

    assertText('span', 'Welcome');
    await container.get(I18N).setLocale('es');
    await tasksSettled();
    assertText('span', 'Bienvenido');
  });
});
```

### Testing Package Integration Best Practices

1. **Mock Package Services**: Mock the methods your component calls. Use the actual package when testing its behavior.
2. **Test Package-Specific Behavior**: Focus on how your components interact with package APIs
3. **Verify Method Calls**: Use spies to ensure package methods are called with correct parameters
4. **Test Error Scenarios**: Mock package errors to test error handling
5. **Integration Testing**: Test the full flow of package interactions when needed

### Common Package Testing Patterns

This last example uses an application-defined service. The component calls `initialize` when it binds and `cleanup` when it unbinds.

```typescript
const IPackageService = DI.createInterface<{
  initialize(): void;
  cleanup(): void;
}>('IPackageService');

class PackageComponent {
  private service = resolve(IPackageService);
  binding() { this.service.initialize(); }
  unbinding() { this.service.cleanup(); }
}

// Pattern for testing package initialization
describe('Package integration', () => {
  beforeEach(() => {
    // Reset mocks before each test
    jest.clearAllMocks();
  });

  it('initializes and cleans up the package service', async () => {
    const packageMock = createPackageMock();

    const { startPromise, stop } = createFixture(
      '',
      PackageComponent,
      [Registration.instance(IPackageService, packageMock)]
    );

    await startPromise;

    // Verify package was initialized
    expect(packageMock.initialize).toHaveBeenCalled();
    expect(packageMock.cleanup).not.toHaveBeenCalled();

    await stop(true);
    expect(packageMock.cleanup).toHaveBeenCalledTimes(1);
  });
});

function createPackageMock() {
  return {
    initialize: jest.fn(),
    process: jest.fn(),
    cleanup: jest.fn()
  };
}
```
