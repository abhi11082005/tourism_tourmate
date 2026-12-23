import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AssistantMessage, { repairAssistantMarkdown } from '../src/components/assistant/AssistantMessage.js';
const render = (text, streaming=false) => renderToStaticMarkup(createElement(AssistantMessage,{text,streaming}));

test('bold booking references, headings, bullets and line breaks render rather than show markers', () => {
  const html = render('### Booking\n\n**TM-12345678**\n\n- Pending\n- Amount ₹500');
  assert.match(html, /<strong[^>]*>TM-12345678<\/strong>/);
  assert.match(html, /<ul/); assert.match(html, /<li[^>]*>Pending<\/li>/);
  assert.doesNotMatch(html, /\*\*|###/);
});
test('GFM table and emphasis render on the same shared renderer',()=>{
  const html=render('| Tour | Base price |\n| --- | --- |\n| Jaipur | ₹8499 |\n\n_Compare_ ~~old~~');
  assert.match(html,/<table/); assert.match(html,/<em>Compare<\/em>/); assert.match(html,/<del>old<\/del>/);
});
test('in-progress and interrupted emphasis do not show raw double stars', () => {
  for (const streaming of [true,false]) {
    const html=render('Refund status: **Pending',streaming);
    assert.match(html,/<strong[^>]*>Pending<\/strong>/);
    assert.doesNotMatch(html,/\*\*/);
  }
  assert.equal(repairAssistantMarkdown('Refund **',true),'Refund');
  assert.equal(repairAssistantMarkdown('Refund **',false),'Refund');
});
test('no raw HTML, remote image, or generated clickable link',()=>{
  const html=render('<script>alert(1)</script>\n\n![remote](https://example.com/pixel)\n\n[Pay](javascript:alert(1))');
  assert.doesNotMatch(html,/<script|<img|href=/i);
  assert.match(html,/Pay/);
});
test('code and literal multiplication are preserved',()=>{
  assert.match(render('Use `2 ** 3`.'),/2 \*\* 3/);
  assert.match(render('```js\nconst x = 2 ** 3;',true),/<pre/);
});
