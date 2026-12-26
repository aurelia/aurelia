import { I18N, I18nConfiguration, type I18nInitOptions } from '@aurelia/i18n';
import { tasksSettled } from '@aurelia/runtime';
import { bindable, customElement } from '@aurelia/runtime-html';
import { assert, createFixture } from '@aurelia/testing';
import i18next, { type PostProcessorModule } from 'i18next';

describe('i18n/t/translation-escaping.spec.ts', function () {
  const value = `A & B's "label" <br>`;
  const escaped = 'A &amp; B&#39;s &quot;label&quot; &lt;br&gt;';

  @customElement({ name: 'message-box', template: '${label}${outerHtml}' })
  class MessageBox {
    @bindable public label: string;
    @bindable public outerHtml: string;
  }

  function start(template: string, options?: I18nInitOptions) {
    return createFixture(template, { value, key: 'label' }, [
      MessageBox,
      I18nConfiguration.customize(config => {
        config.i18nextWrapper = { i18next: i18next.createInstance() };
        config.initOptions = {
          resources: {
            en: { translation: { label: '{{value}}', rich: '<b>{{value}}</b>', nested: '$t(label)!', custom: '{value}' } },
            de: { translation: { label: 'Neu: {{value}}' } },
          },
          ...options,
        };
      }),
    ]).started;
  }

  it('renders parameters literally in text, attributes, form values and bindables', async function () {
    const { getBy } = await start(`
      <p t="label" t-params.bind="{ value }"></p>
      <span t="[text,title]label" t-params.bind="{ value }"></span>
      <input t="[value,placeholder]label" t-params.bind="{ value }">
      <message-box t="[label]label" t-params.bind="{ value }"></message-box>
    `);
    assert.strictEqual(getBy('p').textContent, value);
    assert.strictEqual(getBy('p').childElementCount, 0);
    assert.strictEqual(getBy('span').textContent, value);
    assert.strictEqual(getBy('span').title, value);
    assert.strictEqual(getBy('input').value, value);
    assert.strictEqual(getBy('input').placeholder, value);
    assert.strictEqual(getBy('message-box').textContent, value);
  });

  it('updates bound keys, parameters and locales without decoding literal entities', async function () {
    const { getBy, component, container } = await start('<span t.bind="key" t-params.bind="{ value }"></span>');
    const span = getBy('span');
    component.value = 'R&D &amp; QA';
    await tasksSettled();
    assert.strictEqual(span.textContent, component.value);
    component.key = 'nested';
    await tasksSettled();
    assert.strictEqual(span.textContent, `${component.value}!`);
    await container.get(I18N).setLocale('de');
    await tasksSettled();
    assert.strictEqual(span.textContent, `Neu: ${component.value}!`);
  });

  it('keeps parameters literal when one key targets both HTML and an attribute', async function () {
    const { getBy } = await start(`
      <p t="[html,title]rich" t-params.bind="{ value }"></p>
      <span t="[title,prepend,append]rich" t-params.bind="{ value }">|</span>
    `);
    assert.strictEqual(getBy('p').textContent, value);
    assert.strictEqual(getBy('p').title, `<b>${value}</b>`);
    assert.strictEqual(getBy('span').textContent, `${value}|${value}`);
    assert.strictEqual(getBy('span').title, `<b>${value}</b>`);
    assert.strictEqual(getBy('span').querySelectorAll('b').length, 2);
  });

  it('parses resource markup but not parameter markup in HTML targets', async function () {
    const { getBy } = await start(`
      <p t="[innerHTML]rich" t-params.bind="{ value }"></p>
      <span t="[prepend]rich;[append]rich" t-params.bind="{ value }">|</span>
      <section><i t="[outerHTML]rich" t-params.bind="{ value }"></i></section>
      <iframe t="[srcdoc]rich" t-params.bind="{ value }"></iframe>
      <message-box t="[outerHTML]label" t-params.bind="{ value }"></message-box>
    `);
    assert.strictEqual(getBy('p > b').textContent, value);
    assert.strictEqual(getBy('span').textContent, `${value}|${value}`);
    assert.strictEqual(getBy('section > b').textContent, value);
    assert.strictEqual(getBy('iframe').srcdoc, `<b>${escaped}</b>`);
    assert.strictEqual(getBy('message-box').textContent, value);
  });

  it('preserves explicit interpolation options and string defaults', async function () {
    const { getBy } = await start(`
      <p t="[title]label" t-params.bind="{ value, interpolation: { escapeValue: true } }"></p>
      <span t="[html]label" t-params.bind="{ value, interpolation: { escapeValue: false } }"></span>
      <b t="custom" t-params.bind="{ value, interpolation: { prefix: '{', suffix: '}' } }"></b>
      <i t="missing" t-params.bind="'Default text'"></i>
    `);
    assert.strictEqual(getBy('p').title, escaped);
    assert.strictEqual(getBy('span').firstElementChild.tagName, 'BR');
    assert.strictEqual(getBy('i').textContent, 'Default text');
    assert.strictEqual(getBy('b').textContent, value);
  });

  it('uses default variables even without t-params', async function () {
    const { getBy } = await start('<p t="label;[title]nested"></p>', { interpolation: { defaultVariables: { value } } });
    assert.strictEqual(getBy('p').textContent, value);
    assert.strictEqual(getBy('p').title, `${value}!`);
  });

  it('respects disabled global escaping and per-binding opt-in on HTML', async function () {
    const { getBy } = await start(`
      <p t="[html,title]label" t-params.bind="{ value }"></p>
      <span t="[html]label" t-params.bind="{ value, interpolation: { escapeValue: true } }"></span>
    `, { interpolation: { escapeValue: false } });
    assert.strictEqual(getBy('p').firstElementChild.tagName, 'BR');
    assert.strictEqual(getBy('p').title, value);
    assert.strictEqual(getBy('span').textContent, value);
  });

  it('runs postprocessors once per required interpolation mode, not once per target', async function () {
    const calls: string[] = [];
    const track: PostProcessorModule = {
      name: 'trackInterpolation',
      type: 'postProcessor',
      process(result, key) {
        calls.push(String(key));
        return result;
      },
    };
    await start(`
      <p t="[prepend,append]rich" t-params.bind="{ value }"></p>
      <p t="[title,html,append]label" t-params.bind="{ value }"></p>
      <p t="[title,html]custom"></p>
      <p t="[title,html]rich" t-params.bind="{ value, interpolation: { escapeValue: true } }"></p>
    `, { plugins: [track], postProcess: track.name });
    assert.deepStrictEqual(calls, ['rich', 'label', 'label', 'custom', 'rich']);
  });

  it('leaves tr, evaluate, the converter and the binding behavior unchanged', async function () {
    const { getBy, container } = await start('<p>${"label" | t: { value }}</p><span>${"label" & t: { value }}</span>');
    const i18n = container.get(I18N);
    assert.strictEqual(getBy('p').textContent, escaped);
    assert.strictEqual(getBy('span').textContent, escaped);
    assert.strictEqual(i18n.tr('label', { value }), escaped);
    assert.strictEqual(i18n.evaluate('[title]label', { value })[0].value, escaped);
  });
});
