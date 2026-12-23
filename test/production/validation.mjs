import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
for (const { RuleWithDynamicMessage } of [await import('@aurelia/validation'), require('@aurelia/validation')]) {
  class QuantityRule extends RuleWithDynamicMessage {
    t = key => key.toUpperCase();

    execute(value) {
      this._messageKey = value == null ? 'required' : 'range';
      return value > 0;
    }
  }

  // The fallback must change before an override and must not replace it afterward.
  const rule = new QuantityRule('initial');
  rule.execute(null);
  assert.equal(rule.t(rule.messageKey), 'REQUIRED');
  rule.messageKey = 'explicit';
  rule.execute(0);
  assert.equal(rule.t(rule.messageKey), 'EXPLICIT');
}
