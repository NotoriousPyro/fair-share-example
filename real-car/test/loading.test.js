'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const source = fs.readFileSync(path.join(__dirname, '../js/loading.js'), 'utf8');

function page(files) {
  const nodes = {}, added = [], timers = [], on = {};
  const node = id => nodes[id] || (nodes[id] = { style: {}, hidden: true, textContent: '',
    setAttribute(k, v) { this[k] = v; }, addEventListener() {}, focus() {}, remove() { delete nodes[id]; nodes.gone = true; } });
  const document = { getElementById: node, body: { appendChild: s => added.push(s) },
    createElement: () => ({}), querySelectorAll: () => files.map(f => ({ getAttribute: k => k === 'data-src' ? f : null })),
    addEventListener: (type, fn) => { on[type] = fn; }, dispatchEvent: e => { document.sent = e.type; } };
  const context = { document, Event: function (type) { this.type = type; }, clearTimeout() {},
    setTimeout: (fn, ms) => { if (ms < 20000) timers.push(fn); }, requestAnimationFrame: fn => timers.push(fn),
    addEventListener: (type, fn) => { on['window ' + type] = fn; } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(source, context);
  const frames = () => { while (timers.length) timers.shift()(); };
  return { context, loading: context.RC.loading, document, nodes, added, on, frames,
    percent: () => parseInt(node('loading-percent').textContent, 10) };
}

test('files run in order, the bar follows finished work and reaches 100 only at the end', () => {
  const p = page(['a.js', 'b.js']);
  p.on.DOMContentLoaded();
  p.frames();
  assert.deepStrictEqual(p.added.map(s => [s.src, s.async]), [['a.js', false], ['b.js', false]]);
  assert.strictEqual(p.percent(), 0);
  assert.strictEqual(p.document.readyState, 'loading');
  const ran = [];
  p.loading.game([['Building', () => { ran.push(1); }], ['Finishing', () => { ran.push(2); }]]);
  p.added[0].onload();
  assert.strictEqual(p.percent(), 27);
  p.added[1].onload();
  p.frames();
  assert.deepStrictEqual(ran, [1, 2]);
  assert.strictEqual(p.document.sent, 'DOMContentLoaded');
  p.loading.progress('draw', 1, 1);
  p.loading.progress('textures', 0, 1);
  assert.strictEqual(p.percent(), 97, 'the bar does not go back');
  p.loading.progress('views', 7, 7);
  assert.strictEqual(p.percent(), 99);
  p.loading.done();
  assert.ok(p.nodes.gone);
});

test('a file that does not arrive is named and can be tried again', () => {
  const p = page(['a.js', 'js/b.js']);
  p.on.DOMContentLoaded();
  p.frames();
  p.added[1].onerror();
  assert.match(p.nodes['loading-problem'].textContent, /js\/b\.js/);
  assert.strictEqual(p.nodes['loading-retry'].hidden, false);
});

test('the page paints its screen before any heavy file', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.deepStrictEqual(html.match(/<script src="[^"]+"/g), ['<script src="js/loading.js"']);
  assert.ok(html.indexOf('id="loading"') < html.indexOf('href="css/style.css"'));
  for (const [, file] of html.matchAll(/data-src="([^"]+)"/g)) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', file)), file);
  }
});

test('a game that cannot draw takes the screen away and keeps its own message', () => {
  const p = page(['a.js']);
  p.on.DOMContentLoaded();
  p.frames();
  const ran = [];
  p.loading.game([['Starting', () => false], ['Building', () => { ran.push(1); }]]);
  p.added[0].onload();
  p.frames();
  assert.deepStrictEqual(ran, []);
  assert.ok(p.nodes.gone);
});

test('work that comes in pieces is drawn between them, with what it says', () => {
  const p = page(['a.js']);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/startup-work.js'), 'utf8'), p.context);
  const work = p.context.RC.startupWork;
  p.on.DOMContentLoaded();
  p.frames();
  const ran = [], seen = [];
  const note = () => p.nodes['loading-stage'] && p.nodes['loading-stage'].textContent;
  const inner = function* () { seen.push(note()); yield { done: 1, total: 2 }; seen.push(note()); };
  p.loading.game([['Building the town', () => work.stages([
    ['Roads', () => { ran.push(note()); }],
    ['Settling', inner]
  ]), 8], ['Finishing', () => { ran.push('end'); }]]);
  p.added[0].onload();
  p.frames();
  assert.deepStrictEqual(ran, ['Roads (1 of 2)', 'end']);
  assert.deepStrictEqual(seen, ['Settling (2 of 2)', 'Settling (2 of 2) \u2013 1 of 2']);
  assert.strictEqual(p.document.sent, 'DOMContentLoaded');
});

test('a piece that breaks is named, and all at once does every piece', () => {
  const p = page(['a.js']);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/startup-work.js'), 'utf8'), p.context);
  const work = p.context.RC.startupWork, ran = [];
  work.run(work.stages([['A', () => { ran.push('a'); }], ['B', () => { ran.push('b'); }]]));
  assert.deepStrictEqual(ran, ['a', 'b']);
  p.on.DOMContentLoaded();
  p.frames();
  p.loading.game([['Building', () => work.stages([['Laying the roads', () => { throw new Error('no road'); }]])]]);
  p.added[0].onload();
  assert.throws(p.frames, /no road/);
  assert.match(p.nodes['loading-problem'].textContent, /laying the roads.*no road/);
});
