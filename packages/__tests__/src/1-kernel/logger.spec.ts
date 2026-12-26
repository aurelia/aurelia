import {
  IConsoleLike,
  LoggerConfiguration,
  DI,
  ILogger,
  LogLevel,
  type ColorOptions,
  ISink,
  ILogEvent,
  sink,
  DefaultLogger,
  ConsoleSink,
  Registration,
  IPlatform,
} from '@aurelia/kernel';
import { assert, eachCartesianJoin } from '@aurelia/testing';

class ConsoleMock implements IConsoleLike {
  public readonly calls: [keyof ConsoleMock, unknown[]][] = [];

  public debug(...args: unknown[]): void {
    this.calls.push(['debug', args]);
    // console.debug(...args);
  }

  public info(...args: unknown[]): void {
    this.calls.push(['info', args]);
    // console.info(...args);
  }

  public warn(...args: unknown[]): void {
    this.calls.push(['warn', args]);
    // console.warn(...args);
  }

  public error(...args: unknown[]): void {
    this.calls.push(['error', args]);
    // console.error(...args);
  }
}

@sink({ handles: [LogLevel.error] })
class EventLog implements ISink {
  public readonly log: ILogEvent[] = [];
  public handleEvent(event: ILogEvent): void {
    this.log.push(event);
  }
}

const levels = [
  [
    LogLevel.trace,
    'trace',
    'debug',
    'TRC',
  ] as const,
  [
    LogLevel.debug,
    'debug',
    'debug',
    'DBG',
  ] as const,
  [
    LogLevel.info,
    'info',
    'info',
    'INF',
  ] as const,
  [
    LogLevel.warn,
    'warn',
    'warn',
    'WRN',
  ] as const,
  [
    LogLevel.error,
    'error',
    'error',
    'ERR',
  ] as const,
  [
    LogLevel.fatal,
    'fatal',
    'error',
    'FTL',
  ] as const,
  [
    LogLevel.none,
    'none',
    '',
    '',
  ] as const,
] as const;

describe('1-kernel/logger.spec.ts', function () {
  describe('console fallback', function () {
    let output: ConsoleMock;
    let original: IConsoleLike;
    beforeEach(function () {
      original = { debug: console.debug, info: console.info, warn: console.warn, error: console.error };
      output = new ConsoleMock();
      console.debug = output.debug.bind(output);
      console.info = output.info.bind(output);
      console.warn = output.warn.bind(output);
      console.error = output.error.bind(output);
    });
    afterEach(function () {
      Object.assign(console, original);
    });

    it('reports warnings and errors from a scoped logger in a container without a platform', function () {
      const logger = DI.createContainer().get(ILogger).scopeTo('app');
      logger.info('starting');
      logger.warn('retrying');
      logger.error('failed');

      assert.deepStrictEqual(output.calls.map(([method]) => method), ['warn', 'error']);
      assert.match(String(output.calls[0][1][0]), /\[WRN app\] retrying$/);
      assert.match(String(output.calls[1][1][0]), /\[ERR app\] failed$/);
    });

    it('uses the configured level even without explicit sinks', function () {
      const container = DI.createContainer().register(LoggerConfiguration.create({ level: LogLevel.debug }));
      container.get(ILogger).debug('starting');
      assert.strictEqual(output.calls.length, 1);
      assert.strictEqual(output.calls[0][0], 'debug');
    });

    it('does not fall back for levels that the registered sink filters out', function () {
      const container = DI.createContainer().register(LoggerConfiguration.create({ sinks: [EventLog] }));
      const logger = container.get(ILogger);
      logger.warn('retrying');
      logger.error('failed');
      assert.strictEqual((logger.sinks[0] as EventLog).log.length, 1);
      assert.deepStrictEqual(output.calls, []);
    });
  });

  function createFixture(level: LogLevel, colorOpts: ColorOptions, scopeTo: string[], deactivateConsoleLog = false) {
    const container = DI.createContainer();
    const mock = new ConsoleMock();
    const consoleSink = new ConsoleSink({ console: mock } as unknown as IPlatform);
    container.register(LoggerConfiguration.create({
      level,
      colorOptions: colorOpts,
      sinks: deactivateConsoleLog ? [EventLog] : [EventLog, Registration.instance(ISink, consoleSink)],
    }));

    let sut = container.get(ILogger);
    for (let i = 0; i < scopeTo.length; ++i) {
      sut = sut.scopeTo(scopeTo[i]);
    }

    return { sut, mock, container };
  }

  eachCartesianJoin(
    [
      levels.slice(0, -1),
      levels.slice(),
      [
        'no-colors',
        'colors',
      ] as ColorOptions[],
      [
        [
          'test',
        ],
        [
          () => 'test',
        ],
        [
          'test',
          {},
        ],
        [
          () => 'test',
          {},
        ],
      ],
      [
        [],
        ['foo'],
        ['foo', 'bar'],
      ]
    ],
    function (
      [methodLevel, loggerMethodName, consoleMethodName, abbrev],
      [configLevel, configName],
      colorOpts,
      [msgOrGetMsg, ...optionalParams],
      scopeTo,
    ) {
      const colorRE = colorOpts === 'colors' ? '\\u001b\\[\\d{1,2}m' : '';
      const timestampRE = `${colorRE}\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z${colorRE}`;

      const scopeRE = scopeTo.length === 0
        ? ''
        : ` ${scopeTo.map(x => `${colorRE}${x}${colorRE}`).join('\\.')}`;
      const abbrevRE = `\\[${colorRE}${abbrev}${colorRE}${scopeRE}\\]`;

      describe(`with configured level=${configName}, colors=${colorOpts}, msgOrGetMsg=${msgOrGetMsg}, optionalParams=${optionalParams}, scopeTo=${scopeTo}`, function () {
        if (methodLevel >= configLevel) {
          it(`logs ${loggerMethodName}`, function () {
            const { sut, mock } = createFixture(configLevel, colorOpts, scopeTo);

            sut[loggerMethodName](msgOrGetMsg, ...optionalParams);

            assert.strictEqual(mock.calls.length, 1, `mock.calls.length`);

            const [method, args] = mock.calls[0];
            assert.strictEqual(method, consoleMethodName, `method`);
            assert.strictEqual(args.length, optionalParams.length + 1, `args.length`);
            assert.match(args[0], new RegExp(`${timestampRE} ${abbrevRE} test`));
            if (optionalParams.length > 0) {
              assert.deepStrictEqual(args.slice(1), optionalParams);
            }
          });
        } else {
          it(`does NOT log ${loggerMethodName}`, function () {
            const { sut, mock } = createFixture(configLevel, colorOpts, scopeTo);

            sut[loggerMethodName](msgOrGetMsg, ...optionalParams);

            assert.strictEqual(mock.calls.length, 0, `mock.calls.length`);
          });

          it(`can change the level after instantiation`, function () {
            const { sut, mock } = createFixture(configLevel, colorOpts, scopeTo);

            sut.config.level = methodLevel;

            sut[loggerMethodName](msgOrGetMsg, ...optionalParams);

            assert.strictEqual(mock.calls.length, 1, `mock.calls.length`);

            const [method, args] = mock.calls[0];
            assert.strictEqual(method, consoleMethodName, `method`);
            assert.strictEqual(args.length, optionalParams.length + 1, `args.length`);
            assert.match(args[0], new RegExp(`${timestampRE} ${abbrevRE} test`));
            if (optionalParams.length > 0) {
              assert.deepStrictEqual(args.slice(1), optionalParams);
            }
          });
        }
      });
    }
  );

  it('additional sink registration works', function () {
    const { sut } = createFixture(LogLevel.error, 'no-colors', []);

    const sinks = (sut as DefaultLogger).sinks;
    const eventLog = sinks.find((s) => s instanceof EventLog) as EventLog;
    assert.notStrictEqual(eventLog, void 0);

    sut.error('foo');

    assert.strictEqual(eventLog.log.length, 1, `eventLog.log.length`);
    const event = eventLog.log[0];
    assert.strictEqual(event.severity, LogLevel.error);
    assert.includes(event.toString(), "foo");
  });

  it('respects the handling capabilities of sinks', function () {
    const { sut } = createFixture(LogLevel.trace, 'no-colors', []);

    const sinks = (sut as DefaultLogger).sinks;
    const eventLog = sinks.find((s) => s instanceof EventLog) as EventLog;
    assert.strictEqual(eventLog !== void 0, true);

    sut.info('foo');
    assert.strictEqual(eventLog.log.length, 0, `eventLog.log.length1`);

    sut.error('foo');

    assert.strictEqual(eventLog.log.length, 1, `eventLog.log.length2`);
    const event = eventLog.log[0];
    assert.strictEqual(event.severity, LogLevel.error);
    assert.includes(event.toString(), "foo");
  });

  it('console logging can be deactivated', function () {
    const { sut, mock } = createFixture(LogLevel.trace, 'no-colors', [], true);

    const sinks = (sut as DefaultLogger).sinks;
    const eventLog = sinks.find((s) => s instanceof EventLog) as EventLog;

    sut.error('foo');

    assert.strictEqual(eventLog.log.length, 1, `eventLog.log.length`);
    const event = eventLog.log[0];
    assert.strictEqual(event.severity, LogLevel.error);
    assert.includes(event.toString(), "foo");

    assert.strictEqual(mock.calls.length, 0, `mock.calls.length`);
  });

  it('logging an error instance without a message results in empty message', function () {
    const { sut, mock } = createFixture(LogLevel.trace, 'no-colors', []);

    const error = new Error('foo');
    sut.error(error);

    assert.strictEqual(mock.calls.length, 1, `mock.calls.length`);
    const [level, [message, $error]] = mock.calls[0];
    assert.strictEqual(level, 'error', `level`);
    assert.match(message, /\[ERR\] $/, `args[0]`);
    assert.strictEqual($error, error, `args[1]`);
  });

  it('logging error with message template', function () {
    const { sut, mock } = createFixture(LogLevel.trace, 'no-colors', []);

    sut.error('foo %s', '1', 42);

    assert.strictEqual(mock.calls.length, 1, `mock.calls.length`);
    const [level, [message, additionalParam]] = mock.calls[0];
    assert.strictEqual(level, 'error', `level`);
    assert.match(message, /\[ERR\] foo 1$/, `args[0]`);
    assert.strictEqual(additionalParam, 42, `args[1]`);
  });
});
