import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { JSDOM } from 'jsdom';
import { ILogger } from '@aurelia/kernel';
import { Aurelia, CustomElement, StandardConfiguration } from '@aurelia/runtime-html';

const { window } = new JSDOM('', { pretendToBeVisual: true });
const host = window.document.createElement('div');
const au = new Aurelia().register(StandardConfiguration);
const scopeTo = mock.method(au.container.get(ILogger), 'scopeTo');
const App = CustomElement.define({
  name: 'switch-test',
  template: '<div switch.bind="status"><span case="ready">Ready</span><span default-case>Waiting</span></div>',
}, class { status = 'ready'; });

await au.app({ host, component: App }).start();
assert.equal(host.textContent, 'Ready');
await au.stop(true);
au.dispose();
window.close();

// Even without a log sink, the root logger retains each distinct scope.
for (const call of scopeTo.mock.calls) {
  assert.doesNotMatch(call.arguments[0], /^Case-#/);
}
