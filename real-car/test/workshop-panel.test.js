/* node --test real-car/test/*.test.js — the workshop panel's new presentation:
 * the rail carries a drawn icon with its label, the head carries the emblem
 * and the model strip, labels update without wiping the drawings, and the
 * arrow keys walk the rail. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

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
    'tuning-parts.js', 'workshop-art.js', 'garage-paint.js', 'workshop-session.js', 'garage.js'
  ].forEach(f =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
  const RC = context.RC, save = { carParts: {}, ownedCars: [],
    garage: { damage: 40, engine: 0, handling: 0, plate: 'RC 01' } };
  let wallet = 5000;
  RC.save = { load: () => save, save() {}, wallet: () => wallet,
    spendWallet: n => n <= wallet && (wallet -= n, true) };
  RC.core = { input: { keys: {}, touch: {} }, scene: new THREE.Scene() };
  RC.car = { state: { pos: new THREE.Vector3(), speed: 0, heading: -Math.PI / 2 }, mesh: {} };
  RC.player = { state: { mode: 'driving', car: { kind: 'own', mesh: RC.car.mesh } } };
  RC.police = { state: { wanted: 0 } };
  const bay = RC.data.pois.garage.building, car = RC.car.state;
  /* out in the clear so the bay arms, then driven fully in, as in
   * garage-bay.test.js */
  function driveIn() {
    car.pos.set(bay.x - 9, 0, bay.z - 2.9);
    car.speed = 4;
    RC.garage.update(0.05);
    car.pos.set(bay.x - 2, 0, bay.z - 2.9);
    for (let t = 0; t < 4; t += 0.05) RC.garage.update(0.05);
    return ids['garage-panel'].style.display === 'block';
  }
  function key(target, code) {
    const ev = { target, code, preventDefault() {}, stopPropagation() {} };
    (ids['garage-panel']._on.keydown || []).forEach(fn => fn(ev));
  }
  function textOf(n) {
    return (n._text || '') + n.children.map(textOf).join('');
  }
  return { RC, ids, driveIn, key, textOf, wallet: v => { wallet = v; },
    focused: () => focused, update: () => RC.garage.update(0.05) };
}

test('the rail carries a drawn icon and a label for every category', () => {
  const t = town();
  assert.ok(t.driveIn(), 'the panel opened');
  const expected = {
    'workshop-service': /^Repair & plate$/, 'garage-respray': /^Paint/,
    'tuning-tab-engine': /^Engine$/, 'tuning-tab-turbo': /^Turbo$/, 'tuning-tab-chassis': /^Chassis$/
  };
  Object.keys(expected).forEach(id => {
    const b = t.ids[id];
    assert.ok(b, id + ' exists');
    const ico = b.querySelector('.ws-ico');
    assert.ok(ico && ico.innerHTML.indexOf('<svg') === 0, id + ' has a drawing');
    const label = b.querySelector('.ws-cat-label');
    assert.ok(label, id + ' has a label span');
    assert.match(label.textContent, expected[id], id + ' label');
  });
});

test('the head carries the emblem and the model strip with its gearbox', () => {
  const t = town();
  t.driveIn();
  const emblem = t.ids['workshop-brand'].querySelector('.ws-emblem');
  assert.ok(emblem && emblem.innerHTML.indexOf('<svg') === 0, 'the roundel');
  assert.ok(emblem.innerHTML.indexOf('#f5b01e') >= 0, 'in the garage amber');
  const model = t.ids['workshop-model'];
  const thumb = model.querySelector('.ws-thumb');
  assert.ok(thumb && thumb.innerHTML.indexOf('<svg') === 0, 'the car thumbnail');
  assert.ok(/Your car/.test(t.textOf(model)), 'the car name');
  assert.ok(/5-speed/.test(t.textOf(model)), 'the gearbox tag');
  assert.ok(t.RC.tuningParts.fit('own', 'gearbox-road-6').ok);
  t.update();
  assert.ok(/6-speed/.test(t.textOf(model)), 'the tag follows the fitted gearbox');
  t.RC.tuningParts.remove('own', 'transmission');
  t.update();
  assert.ok(/5-speed/.test(t.textOf(model)), 'the tag returns to stock');
});

test('labels update without wiping the drawings', () => {
  const t = town();
  t.driveIn();
  const repair = t.ids['garage-repair'];
  assert.ok(/Repair/.test(t.textOf(repair)), 'damaged car: a price to repair');
  assert.ok(repair.querySelector('.ws-ico').innerHTML.indexOf('<svg') === 0, 'icon kept');
  const wallet = t.ids['garage-wallet'];
  assert.ok(/\$5,000/.test(t.textOf(wallet)), 'the balance');
  assert.ok(wallet.querySelector('.ws-ico').innerHTML.indexOf('<svg') === 0, 'coin kept');
  t.wallet(700);
  t.update();
  assert.ok(/\$700/.test(t.textOf(wallet)), 'the balance follows');
  assert.ok(wallet.querySelector('.ws-ico').innerHTML.indexOf('<svg') === 0, 'coin still kept');
  assert.ok(/\$5,000/.test(t.textOf(wallet)) === false, 'old text gone');
});

test('the arrow keys walk the category rail', () => {
  const t = town();
  t.driveIn();
  const order = ['workshop-service', 'garage-respray', 'tuning-tab-engine',
    'tuning-tab-turbo', 'tuning-tab-chassis', 'tuning-tab-transmission'].map(id => t.ids[id]);
  t.key(order[0], 'ArrowDown');
  assert.strictEqual(t.focused(), order[1], 'down moves to the next category');
  t.key(order[1], 'ArrowDown');
  assert.strictEqual(t.focused(), order[2]);
  t.key(order[2], 'ArrowUp');
  assert.strictEqual(t.focused(), order[1], 'up moves back');
  t.key(order[1], 'End');
  assert.strictEqual(t.focused(), order[5], 'End jumps to the last');
  t.key(order[5], 'Home');
  assert.strictEqual(t.focused(), order[0], 'Home jumps to the first');
  t.key(order[0], 'ArrowUp');
  assert.strictEqual(t.focused(), order[5], 'up from the first wraps to the last');
});

test('engine work looks under the bonnet, but the exhaust is left to the camera', () => {
  const t = town();
  let view, slot = 'intake';
  t.RC.workshopCamera = { update: (mesh, building, v) => { view = v; }, release() {} };
  t.RC.workshopHood = { update() {}, close() {}, anchor: () => new THREE.Vector3(), selection: () => null };
  t.driveIn();
  t.RC.workshop.state = () => ({ system: 'Engine', slot });
  t.RC.tuningMenu = { isOpen: false, refresh() {}, step() {}, close() {} };
  t.RC.tuningParts.current = () => null;
  t.update();
  assert.ok(view && view.atWorld, 'over the nose for the intake');
  slot = 'exhaust';
  t.update();
  assert.strictEqual(view, null);
});

test('a tuning tab closes when the car he is in stops being his', () => {
  const t = town(), menu = t.RC.tuningMenu = { isOpen: false,
    open() { menu.isOpen = true; }, close() { menu.isOpen = false; }, refresh() {} };
  t.driveIn();
  t.ids['tuning-tab-engine'].click();
  t.update();
  assert.ok(menu.isOpen, 'his own car is tuned');
  /* a bought car whose record is gone */
  t.RC.player.state.car = { kind: 'parked', mesh: t.RC.car.mesh,
    entry: { edgeId: 'dealership', t: 'van', owned: true } };
  t.update();
  assert.ok(!menu.isOpen);
  t.ids['tuning-tab-engine'].click();
  assert.ok(!menu.isOpen, 'and stays shut');
  t.RC.player.state.car = { kind: 'own', mesh: t.RC.car.mesh };
  t.update();
  t.ids['tuning-tab-engine'].click();
  assert.ok(menu.isOpen, 'his own car is tuned again');
});
