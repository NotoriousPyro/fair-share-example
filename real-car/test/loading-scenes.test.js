'use strict';
/* The loading scenes: the inline script in index.html, run against a stub
 * page. What must hold: the stills are fetched one at a time and only after
 * a short hold-back, the first decoded still takes over from the inline
 * preview, the rotation crossfades through the decoded stills and skips a
 * failed one, everything stops when the loader leaves, and reduced motion
 * fetches and shows only the first view. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const inline = html.match(/<script>([\s\S]*?)<\/script>/);
const source = inline && inline[1];

function element(tag) {
  const el = { tagName: tag, className: '', style: {}, children: [], parentNode: null,
    offsetWidth: 100,
    appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
    removeChild(c) {
      const i = el.children.indexOf(c);
      if (i >= 0) el.children.splice(i, 1);
      c.parentNode = null;
      return c;
    } };
  Object.defineProperty(el, 'firstChild', { get: () => el.children[0] || null });
  Object.defineProperty(el, 'lastChild', { get: () => el.children[el.children.length - 1] || null });
  Object.defineProperty(el, 'previousSibling', { get: () => {
    if (!el.parentNode) return null;
    const sib = el.parentNode.children, i = sib.indexOf(el);
    return i > 0 ? sib[i - 1] : null;
  } });
  return el;
}

function page(opts) {
  opts = opts || {};
  const box = element('div'), screen = element('div');
  const preview = element('div');
  preview.className = 'loading-scene on';
  box.appendChild(preview);
  const nodes = { 'loading-scenes': box, loading: screen };
  const timers = [], images = [], observers = [];
  const document = { getElementById: id => nodes[id] || null,
    createElement: tag => element(tag), body: element('body') };
  function ImageStub() { this.onload = null; this.onerror = null;
    this.fetchPriority = 'auto'; images.push(this); }
  const context = { document, Image: ImageStub,
    setTimeout: (fn, ms) => { const t = { fn, ms, cleared: false, fired: false }; timers.push(t); return t; },
    clearTimeout: t => { t.cleared = true; },
    addEventListener() {},
    matchMedia: () => ({ matches: !!opts.reduced }) };
  if (!opts.noObserver) {
    context.MutationObserver = class {
      constructor(fn) { this.fn = fn; observers.push(this); }
      observe() {}
      disconnect() { this.disconnected = true; }
    };
  }
  context.window = context;
  vm.createContext(context);
  loadScript.run(source, context);
  const fire = ms => {
    const due = timers.filter(t => !t.cleared && !t.fired && t.ms === ms);
    due.forEach(t => { t.fired = true; t.fn(); });
  };
  const pending = ms => timers.filter(t => !t.cleared && !t.fired && t.ms === ms).length;
  const top = () => box.children[box.children.length - 1];
  return { box, nodes, timers, images, observers, fire, pending, top,
    leave: () => { delete nodes.loading; } };
}

test('the stills exist, are referenced, and the labels say what the numbers mean', () => {
  assert.ok(source, 'index.html carries an inline script');
  for (const name of ['street', 'dusk', 'flight']) {
    const file = path.join(__dirname, '../css/loading', name + '.webp');
    assert.ok(fs.existsSync(file), file + ' exists');
    assert.ok(source.includes('css/loading/' + name + '.webp'), name + ' is in the sequence');
  }
  assert.ok(html.includes('aria-label="Overall loading progress"'));
  assert.ok(html.includes('id="loading-overall"'));
  const loading = fs.readFileSync(path.join(__dirname, '../js/loading.js'), 'utf8');
  assert.ok(loading.includes('current file '), 'the file count names the current file');
  assert.ok(loading.includes('files: [0, 55'), 'file work keeps the first 55% of the bar');
});

test('nothing is fetched before the hold-back, then one still at a time, low priority', () => {
  const p = page();
  assert.strictEqual(p.images.length, 0);
  p.fire(1500);
  assert.strictEqual(p.images.length, 1);
  assert.strictEqual(p.images[0].src, 'css/loading/street.webp');
  assert.strictEqual(p.images[0].fetchPriority, 'low');
  p.images[0].onload();
  assert.strictEqual(p.images.length, 2, 'the next still starts only once this one decoded');
  assert.strictEqual(p.images[1].src, 'css/loading/dusk.webp');
});

test('the first decoded still takes over from the preview, and the rotation crossfades', () => {
  const p = page();
  p.fire(1500);
  p.images[0].onload();
  assert.strictEqual(p.box.children.length, 2, 'the preview stays under the fading still');
  assert.ok(p.top().className.includes('on'));
  assert.ok(p.top().style.backgroundImage.includes('street.webp'));
  p.fire(1750);
  assert.strictEqual(p.box.children.length, 1, 'the old layer goes once the new is fully in');
  p.images[1].onload();
  assert.strictEqual(p.box.children.length, 1, 'a later still waits for the rotation');
  p.images[2].onload();
  p.fire(5000);
  assert.ok(p.top().style.backgroundImage.includes('dusk.webp'));
  p.fire(1750);
  p.fire(5000);
  assert.ok(p.top().style.backgroundImage.includes('flight.webp'));
  p.fire(1750);
  p.fire(5000);
  assert.ok(p.top().style.backgroundImage.includes('street.webp'), 'the sequence wraps around');
});

test('a still that fails is skipped and the rest still shows', () => {
  const p = page();
  p.fire(1500);
  p.images[0].onerror();
  assert.strictEqual(p.images.length, 2, 'the chain goes on after a failure');
  p.images[1].onload();
  assert.ok(p.top().style.backgroundImage.includes('dusk.webp'),
    'the first still that arrives takes over from the preview');
  assert.strictEqual(p.images.length, 3, 'the chain reaches the last still');
});

test('all work stops when the loader leaves', () => {
  const p = page();
  p.fire(1500);
  p.images[0].onload();
  p.leave();
  p.observers[0].fn();
  assert.strictEqual(p.pending(5000), 0, 'the rotation timer is cleared');
  assert.strictEqual(p.images[1].onload, null, 'a pending fetch is dropped');
  p.fire(5000);
  assert.strictEqual(p.box.children.length, 2, 'no new scene appears after the loader left');
});

test('the rotation itself notices a loader that left without an observer', () => {
  const p = page({ noObserver: true });
  p.fire(1500);
  p.images[0].onload();
  p.images[1].onload();
  p.leave();
  p.fire(5000);
  assert.strictEqual(p.box.children.length, 2, 'the tick stops instead of showing another scene');
  assert.strictEqual(p.pending(5000), 0);
});

test('reduced motion fetches and shows only the first view, without fading', () => {
  const p = page({ reduced: true });
  assert.ok(p.box.className.includes('reduced'));
  p.fire(1500);
  assert.strictEqual(p.images.length, 1);
  assert.strictEqual(p.pending(5000), 0, 'no rotation is scheduled');
  p.images[0].onload();
  assert.strictEqual(p.images.length, 1, 'the later stills are never fetched');
  assert.strictEqual(p.box.children.length, 1, 'the full still replaces the preview at once');
  assert.ok(p.top().style.backgroundImage.includes('street.webp'));
  assert.strictEqual(p.pending(1750), 0, 'no fade is scheduled');
});
