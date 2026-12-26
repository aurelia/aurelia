import { ConsoleSink, DI, ILogger, IPlatform, ISink, LogLevel, LoggerConfiguration, Registration, sink } from '@aurelia/kernel';
import { Platform } from '@aurelia/platform';
import { StandardConfiguration } from '@aurelia/runtime-html';
import { assert } from '@aurelia/testing';

describe('3-runtime-html/standard-configuration.spec.ts', function () {
  it('can resolve a development logger before app() supplies a platform', function () {
    const container = DI.createContainer().register(StandardConfiguration);
    const logger = container.get(ILogger);
    assert.strictEqual(logger.config.level, LogLevel.warn);
    assert.strictEqual(logger.sinks.length, 1);
    assert.instanceOf(logger.sinks[0], ConsoleSink);
  });

  for (const explicit of [false, true]) {
    it(`logs once at the configured level with ${explicit ? 'an explicit' : 'the fallback'} console sink`, function () {
      const messages: string[] = [];
      const platform = new Platform(globalThis, {
        console: { ...console, debug(message: string) { messages.push(message); } },
      });
      const container = DI.createContainer().register(
        StandardConfiguration.customize(),
        Registration.instance(IPlatform, platform),
        LoggerConfiguration.create({ level: LogLevel.debug, sinks: explicit ? [ConsoleSink] : [] }),
      );
      container.get(ILogger).scopeTo('app').debug('starting');
      assert.strictEqual(messages.length, 1);
      assert.match(messages[0], /\[DBG app\] starting$/);
    });
  }

  @sink({ handles: [LogLevel.error] })
  class Monitor implements ISink {
    public handleEvent(): void { /* only errors */ }
  }

  for (const first of [true, false]) {
    it(`uses only the application's sink registered ${first ? 'before' : 'after'} StandardConfiguration`, function () {
      const monitoring = LoggerConfiguration.create({ sinks: [Monitor] });
      const container = DI.createContainer();
      if (first) container.register(monitoring, StandardConfiguration);
      else container.register(StandardConfiguration, monitoring);
      const logger = container.get(ILogger);
      assert.strictEqual(logger.sinks.length, 1);
      assert.instanceOf(logger.sinks[0], Monitor);
    });
  }
});
