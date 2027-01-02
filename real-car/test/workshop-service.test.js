/* node --test real-car/test/*.test.js — the illustrated service, plate and
 * paint views (js/workshop-service.js): the condition card shows the real
 * damage and repair cost, the plate preview mirrors the input, the respray
 * swatches are painted panels tagged current and trying, and refresh writes
 * only when the state changed. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function town() {
  const ids = {}, keys = [];
  let focused = null;
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  function match(node, sel) {
    return sel.split(',').some(s => {
      s = s.trim();
      return s[0] === '.' && (' ' + node._class + ' ').indexOf(' ' + s.slice(1) + ' ') >= 0;
    });
  }
  function all(root, sel, out) {
    out = out || [];
    root.children.forEach(c => {
      if (match(c, sel)) out.push(c);
      all(c, sel, out);
    });
    return out;
  }
  function node(tag) {
    const on = {};
    const n = {
      tagName: (tag || 'div').toUpperCase(), children: [], style: {}, _class: '', _id: '',
      _text: '', innerHTML: '', hidden: false, disabled: false, type: '', parent: null, _on: on,
      set className(v) { n._class = v; },
      get className() { return n._class; },
      set id(v) { n._id = v; ids[v] = n; },
      get id() { return n._id; },
      set textContent(v) { n._text = v; n.children = []; },
      get textContent() { return n._text; },
      classList: {
        add(c) { if (!n.classList.contains(c)) n._class = (n._class + ' ' + c).trim(); },
        remove(c) { n._class = n._class.split(' ').filter(x => x && x !== c).join(' '); },
        toggle(c, force) {
          const want = force === undefined ? !n.classList.contains(c) : !!force;
          if (want) n.classList.add(c); else n.classList.remove(c);
        },
        contains(c) { return (' ' + n._class + ' ').indexOf(' ' + c + ' ') >= 0; }
      },
      appendChild(c) { c.parent = n; n.children.push(c); return c; },
      insertBefore(c, ref) {
        c.parent = n;
        const i = n.children.indexOf(ref);
        if (i < 0) n.children.push(c); else n.children.splice(i, 0, c);
        return c;
      },
      get firstChild() { return n.children[0] || null; },
      get parentNode() { return n.parent; },
      setAttribute() {}, getContext: () => ink,
      getBoundingClientRect() { return { right: 0, left: 0, top: 0, bottom: 0 }; },
      getClientRects() { return []; },
      addEventListener(type, fn) { (on[type] = on[type] || []).push(fn); },
      removeEventListener() {},
      click() { (on.click || []).forEach(fn => fn({ target: n, detail: 1 })); },
      focus() { focused = n; },
      blur() { if (focused === n) focused = null; },
      closest(sel) { let p = n; while (p) { if (match(p, sel)) return p; p = p.parent; } return null; },
      querySelector(sel) { return all(n, sel)[0] || null; },
      querySelectorAll(sel) { return all(n, sel); }
    };
    return n;
  }
  const context = { console, setTimeout: () => 0, clearTimeout() {}, innerWidth: 960, innerHeight: 540,
    matchMedia: () => ({ matches: false }), THREE, navigator: {},
    document: { createElement: node, body: node(), getElementById: id => ids[id] || null,
      addEventListener() {} },
    addEventListener(type, fn) { if (type === 'keydown') keys.push(fn); } };
  context.window = context.self = context;
  vm.createContext(context);
  ['data/pois.js', 'data/inputMap.js', 'data/tuning.js', 'data/physicsTuning.js',
    'vehicle-handling.js', 'data/transmissions.js', 'transmission.js',
    'tuning-parts.js', 'workshop-art.js', 'workshop-service.js', 'garage-paint.js',
    'workshop-session.js', 'garage.js'
  ].forEach(f =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
  const RC = context.RC, save = { carParts: {}, ownedCars: [],
    garage: { damage: 40, engine: 0, handling: 0, plate: 'RC 01' } };
  let wallet = 500;
  RC.save = { load: () => save, save() {}, wallet: () => wallet,
    spendWallet: n => n <= wallet && (wallet -= n, true) };
  RC.core = { input: { keys: {}, touch: {} }, scene: new THREE.Scene() };
  RC.car = { state: { pos: new THREE.Vector3(), speed: 0, heading: -Math.PI / 2 }, mesh: {} };
  RC.player = { state: { mode: 'driving', car: { kind: 'own', mesh: RC.car.mesh } } };
  RC.police = { state: { wanted: 0 } };
  const bay = RC.data.pois.garage.building, car = RC.car.state;
  function driveIn() {
    car.pos.set(bay.x - 9, 0, bay.z - 2.9);
    car.speed = 4;
    RC.garage.update(0.05);
    car.pos.set(bay.x - 2, 0, bay.z - 2.9);
    for (let t = 0; t < 4; t += 0.05) RC.garage.update(0.05);
    return ids['garage-panel'].style.display === 'block';
  }
  function textOf(n) {
    return (n._text || '') + n.children.map(textOf).join('');
  }
  function type(input, value) {
    input.value = value;
    (input._on.input || []).forEach(fn => fn({ target: input }));
  }
  return { RC, ids, driveIn, textOf, type, save,
    update: () => RC.garage.update(0.05) };
}

test('the condition card shows the real damage, wear marks and repair cost', () => {
  const t = town();
  assert.ok(t.driveIn(), 'the panel opened');
  const card = t.ids['workshop-service-card'];
  assert.ok(card, 'the condition card exists');
  assert.strictEqual(card.style.display, '', 'shown on the service view');
  const text = t.textOf(card);
  assert.ok(/60%/.test(text), 'condition follows the saved damage: ' + text);
  assert.ok(/Repair — \$80/.test(text), 'the real repair cost: ' + text);
  assert.ok(/2 of 5 wear marks/.test(text), 'wear marks follow the damage steps: ' + text);
  const marks = card.querySelector('.ws-svc-marks');
  assert.strictEqual((marks.innerHTML.match(/<path/g) || []).length, 2, 'two scratch paths');
  /* the pane opens for the service view so the card has somewhere to show */
  assert.ok(t.ids['garage-panel'].classList.contains('ws-compare'), 'the pane is on');
  /* a clean car reads clean */
  t.save.garage.damage = 0;
  t.update();
  const clean = t.textOf(card);
  assert.ok(/100%/.test(clean) && /No damage to repair/.test(clean) &&
    /No wear marks/.test(clean), 'clean car: ' + clean);
  assert.strictEqual((card.querySelector('.ws-svc-marks').innerHTML.match(/<path/g) || []).length, 0);
  /* a wreck reads as a wreck */
  t.save.garage.damage = 100;
  t.update();
  const wreck = t.textOf(card);
  assert.ok(/0%/.test(wreck) && /Repair — \$200/.test(wreck) && /5 of 5 wear marks/.test(wreck),
    'wreck: ' + wreck);
});

test('the card hides off the service view and refresh writes only on change', () => {
  const t = town();
  t.driveIn();
  const card = t.ids['workshop-service-card'];
  /* the tuning menu is not loaded in this harness; stub its interface */
  t.RC.tuningMenu = { isOpen: true, open() {}, close() {}, refresh() {} };
  t.ids['tuning-tab-engine'].click();
  t.update();
  assert.strictEqual(card.style.display, 'none', 'hidden on the engine view');
  t.ids['workshop-service'].click();
  t.update();
  assert.strictEqual(card.style.display, '', 'back on service');
  /* the same state twice must not rewrite the DOM */
  const condition = card.querySelector('.ws-svc-condition');
  condition.textContent = 'sentinel';
  t.update();
  assert.strictEqual(condition.textContent, 'sentinel', 'unchanged state writes nothing');
  t.save.garage.damage = 10;
  t.update();
  assert.strictEqual(condition.textContent, '90%', 'changed state rewrites');
});

test('the plate preview mirrors the input, sanitized like the applied plate', () => {
  const t = town();
  t.driveIn();
  const input = t.ids['garage-plate-input'];
  const pre = t.ids['workshop-plate-preview'];
  assert.ok(pre, 'the preview exists');
  assert.ok(input.classList.contains('ws-svc-input'), 'the input is the dark field');
  assert.strictEqual(t.textOf(pre), 'RC 01', 'shows the saved plate at first');
  t.type(input, 'gk 42!!');
  assert.strictEqual(t.textOf(pre), 'GK 42', 'follows the typing, sanitized');
  t.type(input, 'abcdefghij');
  assert.strictEqual(t.textOf(pre), 'ABCDEFGH', 'eight characters at most');
  t.type(input, '');
  assert.strictEqual(t.textOf(pre), '\u2014', 'empty reads as a dash');
  assert.strictEqual(t.RC.workshopService.previewText('gk 42!!'), 'GK 42');
  assert.strictEqual(t.RC.workshopService.previewText('ab-cd'), 'ABCD',
    'sanitized like the applied plate');
  assert.strictEqual(t.RC.workshopService.previewText('  ab   cd  '), 'AB CD');
});

test('the respray swatches are painted panels tagged current and trying', () => {
  const t = town();
  t.driveIn();
  /* garage-paint built its buttons through the module handshake */
  const b0 = t.ids['garage-swatch-0'], b1 = t.ids['garage-swatch-1'];
  assert.ok(b0 && b1, 'the swatch buttons exist');
  assert.ok(b0.classList.contains('ws-svc-swatch'), 'the first is a painted card');
  assert.ok(b0.innerHTML.indexOf('<svg') >= 0 || b0.children.length > 0, 'it carries art');
  const art = b0.querySelector('.ws-svc-swatch-art');
  assert.ok(art && /9e2a2b/.test(art.innerHTML), 'the art carries the paint colour');
  assert.ok(/Signal red/.test(t.textOf(b0)), 'the name stays');
  /* the tags follow the finish on the car and the one being tried */
  t.RC.workshopService.markSwatches(0x9e2a2b, 0x1f3a68);
  assert.strictEqual(t.textOf(b0.querySelector('.ws-svc-tag')), 'Current');
  assert.strictEqual(t.textOf(b1.querySelector('.ws-svc-tag')), 'Trying');
  assert.ok(b1.classList.contains('ws-svc-on'), 'the tried card is marked');
  t.RC.workshopService.markSwatches(0x9e2a2b, 0x9e2a2b);
  assert.strictEqual(t.textOf(b0.querySelector('.ws-svc-tag')), 'Current');
  assert.strictEqual(t.textOf(b1.querySelector('.ws-svc-tag')), '', 'nothing tried, no tag');
});
