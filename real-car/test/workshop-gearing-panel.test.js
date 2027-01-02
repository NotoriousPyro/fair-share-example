/* node --test real-car/test/*.test.js — the gearing panel: the chart and its
 * buttons stay apart from the rows, and a key press keeps its button. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* a page with only what the panel touches */
function page() {
  const doc = { activeElement: null };
  function node() {
    const listeners = {};
    const n = {
      children: [], style: {}, scrollTop: 0, id: '', className: '', disabled: false,
      set textContent(value) {
        /* as a browser does: what is taken out loses the focus */
        if (n.children.some(child => find(child, doc.activeElement && doc.activeElement.id))) doc.activeElement = null;
        n._text = String(value); n.children = [];
      },
      setAttribute() {},
      get textContent() { return n._text || ''; },
      appendChild(child) { n.children.push(child); return child; },
      addEventListener(type, fn) { listeners[type] = fn; },
      getContext() { return new Proxy({}, { get: () => () => {} }); },
      /* a keyboard's click has no detail, a pointer's counts the taps */
      press(detail) { doc.activeElement = n; listeners.click({ detail }); },
      blur() { doc.activeElement = null; },
      focus() { doc.activeElement = n; }
    };
    return n;
  }
  const find = (n, id) => n.id === id ? n
    : n.children.reduce((hit, child) => hit || find(child, id), null);
  doc.createElement = node;
  return { doc, node, find };
}

function panel(opts) {
  const dom = page(), host = dom.node(), live = dom.node(), context = { document: dom.doc };
  context.window = context;
  if (opts && opts.innerHeight) context.innerHeight = opts.innerHeight;
  vm.createContext(context);
  ['data/tuning', 'data/transmissions', 'vehicle-handling', 'transmission', 'transmission-setup',
    'tuning-parts', 'workshop-gearing-chart', 'workshop-transmission']
    .forEach(f => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  const RC = context.RC, data = { carParts: {}, ownedCars: [] };
  RC.vehicleHandling.of = () => RC.vehicleHandling.PROFILES.sedan;
  RC.save = { load: () => data, save() {}, wallet: () => 2000, spendWallet: () => true };
  dom.doc.getElementById = id => dom.find(live, id) || dom.find(host, id);
  RC.tuningParts.fit('own', 'gearbox-race-6');
  assert.strictEqual(RC.workshopTransmission.render(host, { id: 'own', mesh: null },
    'gearbox-race-6', () => {}, live), true);
  return { dom, host, live, context };
}

test('the chart and what applies it stay out of the list of gears', () => {
  const t = panel();
  ['gearing-chart', 'gear-apply'].forEach(id => {
    assert.ok(t.dom.find(t.live, id), id);
    assert.ok(!t.dom.find(t.host, id), id);
  });
  assert.ok(t.dom.find(t.host, 'gear-more-final'));
});

test('a step from the keyboard keeps its button, a tap lets go of it', () => {
  const t = panel(), more = () => t.dom.find(t.host, 'gear-more-final');
  const value = () => t.dom.find(t.host, 'gear-value-final').textContent;
  const before = value();
  more().press(0);
  assert.strictEqual(t.dom.doc.activeElement, more());
  more().press(0);
  assert.notStrictEqual(value(), before);
  more().press(1);
  assert.strictEqual(t.dom.doc.activeElement, null);
});

test('a part chosen from the keyboard keeps the focus when the list is redrawn', () => {
  const t = panel(), list = t.dom.node(), actions = t.dom.node(), detail = t.dom.node();
  const RC = t.context.RC;
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/tuning-menu.js'), 'utf8'), t.context);
  t.dom.doc.getElementById = id => t.dom.find(list, id);
  RC.tuningMenu.open({ system: 'Transmission', car: () => ({ id: 'own', mesh: null }),
    base: { maxSpeed: 50, knots: [] }, list, actions, detail, onChange() {},
    condition: () => 100, wear: () => 0 });
  const id = 'tuning-part-gearbox-road-6';
  t.dom.find(list, id).press(0);
  assert.strictEqual(t.dom.doc.activeElement, t.dom.find(list, id));
});

test('stepping the last gear and the bottom setting keeps the keyboard focus', () => {
  const t = panel();
  ['gear-more-ratio6', 'gear-more-time'].forEach(id => {
    const button = () => t.dom.find(t.host, id);
    assert.ok(button(), id + ' exists');
    button().press(0);
    assert.strictEqual(t.dom.doc.activeElement, button(), id + ' keeps focus');
    button().press(0);
    assert.strictEqual(t.dom.doc.activeElement, button(), id + ' still focused after the redraw');
  });
});

test('a short screen still draws a legible chart, not a sliver', () => {
  const height = t => t.dom.find(t.live, 'gearing-chart').height;
  assert.strictEqual(height(panel()), 190, 'a laptop keeps the full chart');
  assert.strictEqual(height(panel({ innerHeight: 390 })), 118,
    'a phone held sideways keeps a readable trace');
});
