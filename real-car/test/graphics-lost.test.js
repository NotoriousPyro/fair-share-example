/* node --test real-car/test/*.test.js — the panel offered when the driver
 * drops the GL context and may never restore it: it says what happened,
 * reloads on the button, stands once, and goes away on a restore. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function harness() {
  const queue = [];
  let reloaded = 0;
  function el(tag) {
    const e = {
      tagName: tag, children: [], style: {}, _text: '', id: '', type: '',
      listeners: {}, parentNode: null,
      set textContent(v) { this._text = String(v); },
      get textContent() { return this._text; },
      appendChild(c) { this.children.push(c); c.parentNode = e; return c; },
      removeChild(c) {
        const i = this.children.indexOf(c);
        if (i >= 0) this.children.splice(i, 1);
        c.parentNode = null;
      },
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
      click() { (this.listeners.click || []).forEach(f => f()); }
    };
    return e;
  }
  const body = el('body');
  const context = {
    console,
    document: { createElement: el, body: body },
    setTimeout: (fn, ms) => { const t = { fn: fn, ms: ms, cleared: false }; queue.push(t); return t; },
    clearTimeout: t => { t.cleared = true; },
    location: { reload: () => { reloaded++; } }
  };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'graphics-lost.js'), 'utf8'), context);
  function flush() {
    const due = queue.splice(0, queue.length);
    due.forEach(t => { if (!t.cleared) t.fn(); });
  }
  function find(node, pred) {
    if (pred(node)) return node;
    for (const c of node.children) {
      const hit = find(c, pred);
      if (hit) return hit;
    }
    return null;
  }
  return { gl: context.RC.graphicsLost, body: body, flush: flush, find: find,
    reloaded: () => reloaded };
}

test('the panel says the graphics stopped and its button reloads', () => {
  const h = harness();
  h.gl.show(0);
  h.flush();
  assert.strictEqual(h.body.children.length, 1, 'one panel stands');
  const panel = h.body.children[0];
  assert.strictEqual(panel.id, 'graphics-lost');
  const head = h.find(panel, n => n._text === 'The graphics stopped responding.');
  assert.ok(head, 'the panel says what happened');
  const button = h.find(panel, n => n.id === 'graphics-lost-reload');
  assert.ok(button, 'a reload button stands');
  button.click();
  assert.strictEqual(h.reloaded(), 1, 'the button reloads the page');
});

test('a second show while the panel stands changes nothing', () => {
  const h = harness();
  h.gl.show(0);
  h.flush();
  h.gl.show(0);
  h.flush();
  assert.strictEqual(h.body.children.length, 1, 'still one panel');
});

test('a hide before the delay leaves no panel at all', () => {
  const h = harness();
  h.gl.show(5000);
  h.gl.hide();
  h.flush();
  assert.strictEqual(h.body.children.length, 0, 'the pending panel never appears');
});

test('a hide after the panel stands removes it, and a new loss shows it again', () => {
  const h = harness();
  h.gl.show(0);
  h.flush();
  h.gl.hide();
  assert.strictEqual(h.body.children.length, 0, 'the panel is gone on a restore');
  h.gl.show(0);
  h.flush();
  assert.strictEqual(h.body.children.length, 1, 'a later loss shows it again');
});