import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderTemplate } from '../lib/template.js';

const quiet = { onMissing: () => {} };

test('substitutes and HTML-escapes values', () => {
  assert.equal(renderTemplate('<b>{{name}}</b>', { name: "O'Neil & <Co>" }), '<b>O&#39;Neil &amp; &lt;Co&gt;</b>');
  assert.equal(renderTemplate('{{{html}}}', { html: '<i>x</i>' }), '<i>x</i>');
});

test('dot paths and array indexes', () => {
  const data = { a: { b: { c: 'deep' } }, list: ['x', 'y'] };
  assert.equal(renderTemplate('{{a.b.c}} {{list.1}} {{list.length}}', data), 'deep y 2');
});

test('sections repeat arrays and see outer keys', () => {
  const data = { org: 'Shop', rows: [{ n: 'A' }, { n: 'B' }] };
  assert.equal(renderTemplate('{{#rows}}[{{n}}@{{org}}]{{/rows}}', data), '[A@Shop][B@Shop]');
  assert.equal(renderTemplate('{{#tags}}<{{.}}>{{/tags}}', { tags: ['p', 'q'] }), '<p><q>');
});

test('nested sections (rows of cells)', () => {
  const data = { rows: [{ cells: [{ v: 1 }, { v: 2 }] }, { cells: [{ v: 3 }] }] };
  assert.equal(renderTemplate('{{#rows}}<tr>{{#cells}}<td>{{v}}</td>{{/cells}}</tr>{{/rows}}', data),
    '<tr><td>1</td><td>2</td></tr><tr><td>3</td></tr>');
});

test('truthy scalars render once, falsy and empty skip, inverted sections', () => {
  const tpl = '{{#flag}}on{{/flag}}{{^flag}}off{{/flag}}';
  assert.equal(renderTemplate(tpl, { flag: 'yes' }), 'on');
  assert.equal(renderTemplate(tpl, { flag: false }), 'off');
  assert.equal(renderTemplate(tpl, { flag: [] }), 'off');
  assert.equal(renderTemplate(tpl, {}, quiet), 'off');
  assert.equal(renderTemplate('{{#n}}[{{n}}]{{/n}}', { n: 0 }), '');
});

test('unknown keys stay visible and are reported once', () => {
  const missing = [];
  const out = renderTemplate('{{x}} {{x}} {{y}}', {}, { onMissing: n => missing.push(n) });
  assert.equal(out, '{{x}} {{x}} {{y}}');
  assert.deepEqual(missing, ['x', 'y']);
});

test('unbalanced sections throw', () => {
  assert.throws(() => renderTemplate('{{#a}}x', { a: 1 }), /never closed/);
  assert.throws(() => renderTemplate('{{#a}}x{{/b}}', { a: 1 }), /closes/);
});

test('leaves CSS braces alone', () => {
  const css = '@page { margin: 0 } .a{color:red}';
  assert.equal(renderTemplate(css, {}), css);
});
