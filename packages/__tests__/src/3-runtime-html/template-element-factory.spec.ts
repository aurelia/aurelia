
import { DI, IPlatform, Registration } from '@aurelia/kernel';
import { Aurelia, CustomElement, StandardConfiguration } from '@aurelia/runtime-html';
import { ITemplateElementFactory } from '@aurelia/template-compiler';
import { TestContext, assert } from '@aurelia/testing';

describe('3-runtime-html/template-element-factory.spec.ts', function () {
  let sut: ITemplateElementFactory;
  let ctx: TestContext;

  beforeEach(function () {
    ctx = TestContext.create();
    sut = ctx.container.get(ITemplateElementFactory);
  });

  it('template-wrapped markup string', function () {
    const markup = `<template><div class="au">foo</div></template>`;

    const expectedHTML = markup;
    const actualHTML = sut.createTemplate(markup).outerHTML;

    assert.strictEqual(actualHTML, expectedHTML, `actualHTML`);
  });

  it('non-template-wrapped markup string', function () {
    const markup = `<div class="au">foo</div>`;

    const expectedHTML = `<template>${markup}</template>`;
    const actualHTML = sut.createTemplate(markup).outerHTML;

    assert.strictEqual(actualHTML, expectedHTML, `actualHTML`);
  });

  it('double template-wrapped markup string', function () {
    const markup = `<template><div class="au">foo</div></template>`.repeat(2);

    const expectedHTML = `<template>${markup}</template>`;
    const actualHTML = sut.createTemplate(markup).outerHTML;

    assert.strictEqual(actualHTML, expectedHTML, `actualHTML`);
  });

  it('double non-template-wrapped markup string', function () {
    const markup = `<div class="au">foo</div>`.repeat(2);

    const expectedHTML = `<template>${markup}</template>`;
    const actualHTML = sut.createTemplate(markup).outerHTML;

    assert.strictEqual(actualHTML, expectedHTML, `actualHTML`);
  });

  it('template node', function () {
    const markup = `<div class="au">foo</div>`;
    const template = ctx.createElement('template');
    template.innerHTML = markup;
    const node = template;

    const expectedHTML = `<template>${markup}</template>`;
    const actualHTML = sut.createTemplate(node).outerHTML;

    assert.strictEqual(actualHTML, expectedHTML, `actualHTML`);
  });

  it('non-template node', function () {
    const markup = `<div class="au">foo</div>`;
    const template = ctx.createElement('template') as HTMLTemplateElement;
    template.innerHTML = markup;
    const node = template.content.firstElementChild;

    const expectedHTML = `<template>${markup}</template>`;
    const actualHTML = sut.createTemplate(node).outerHTML;

    assert.strictEqual(actualHTML, expectedHTML, `actualHTML`);
  });

  it('template node with parent', function () {
    const markup = `<template><div class="au">foo</div></template>`;
    const template = ctx.createElement('template') as HTMLTemplateElement;
    template.innerHTML = markup;
    const node = template.content.firstElementChild;

    assert.notStrictEqual(node.parentNode, null, `node.parentNode`);

    const expectedHTML = markup;
    const actualNode = sut.createTemplate(node);

    assert.strictEqual(actualNode.outerHTML, expectedHTML, `actualNode.outerHTML`);
    assert.strictEqual(actualNode.parentNode, null, `actualNode.parentNode`);
  });

  it('#2494 caches templates per factory instance and ownerDocument', function () {
    const markup = `<div class="au">same</div>`;
    const t1 = sut.createTemplate(markup);
    assert.strictEqual(t1.ownerDocument, ctx.doc, 'first template ownerDocument');

    const secondDoc = ctx.doc.implementation.createHTMLDocument('second');
    const secondContainer = DI.createContainer().register(
      Registration.instance(IPlatform, { document: secondDoc } as unknown as IPlatform),
    );
    const secondFactory = secondContainer.get(ITemplateElementFactory);
    const t2 = secondFactory.createTemplate(markup);

    assert.strictEqual(t2.ownerDocument, secondDoc, 'second template ownerDocument');
    assert.notStrictEqual(t2.ownerDocument, t1.ownerDocument, 'templates must not share ownerDocument');
    assert.strictEqual(t2.outerHTML, `<template>${markup}</template>`, 'second template outerHTML');

    const t1Repeat = sut.createTemplate(markup);
    assert.strictEqual(t1Repeat.ownerDocument, ctx.doc, 'repeated template ownerDocument');
    assert.notStrictEqual(t1Repeat, t1, 'repeated template must be a clone');

    // Also verify <template>-wrapped markup does not leak across factory instances
    const wrapped = `<template><div class="au">wrapped</div></template>`;
    const w1 = sut.createTemplate(wrapped);
    const w2 = secondFactory.createTemplate(wrapped);
    assert.notStrictEqual(w2.ownerDocument, w1.ownerDocument, 'wrapped templates must not share ownerDocument');
    assert.strictEqual(w2.outerHTML, wrapped, 'wrapped template outerHTML');
  });

  it('renders the same template in an iframe after disposing the first app', async function () {
    const App = CustomElement.define({ name: 'price-tag', template: '<p>${price}</p>' }, class {
      public price = '';
    });
    async function render(doc: Document, price: string) {
      const host = doc.createElement('div');
      const component = new App();
      component.price = price;
      const au = new Aurelia().register(StandardConfiguration);
      await au.app({ host, component }).start();
      assert.strictEqual(host.textContent, price);
      await au.stop(true);
      au.dispose();
    }

    const frame = ctx.doc.body.appendChild(ctx.doc.createElement('iframe'));
    try {
      await render(ctx.doc, '12');
      await render(frame.contentDocument!, '24');
    } finally {
      frame.remove();
    }
  });

  it('#2494 handles Object.prototype property names as markup', function () {
    const markup = 'constructor';
    const actualHTML = sut.createTemplate(markup).outerHTML;
    assert.strictEqual(actualHTML, `<template>${markup}</template>`, 'actualHTML');
  });
});
