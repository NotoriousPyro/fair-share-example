/* node --test real-car/test/*.test.js — driving into the garage's open bay
 * stops the car and opens the workshop once; closing it lets him leave. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function town() {
  const ids = {}, keys = [];
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  function node() {
    const on = {};
    return { style: {}, children: [], appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { return c; },
      setAttribute() {}, classList: { add() {}, remove() {}, toggle() {} }, blur() {}, focus() {},
      getContext: () => ink, addEventListener(type, fn) { on[type] = fn; }, click() { on.click(); },
      set id(v) { ids[v] = this; } };
  }
  const context = { console, setTimeout: () => 0, clearTimeout() {}, innerWidth: 960, innerHeight: 540,
    matchMedia: () => ({ matches: false }), THREE, navigator: {},
    document: { createElement: node, body: node(), getElementById: id => ids[id] || null,
      addEventListener() {} },
    addEventListener(type, fn) { if (type === 'keydown') keys.push(fn); } };
  context.window = context.self = context;
  vm.createContext(context);
  ['data/pois.js', 'data/inputMap.js', 'data/tuning.js', 'tuning-parts.js', 'garage.js'].forEach(f =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
  const RC = context.RC, save = { carParts: {}, ownedCars: [] };
  RC.save = { load: () => save, save() {}, wallet: () => 500 };
  RC.core = { input: { keys: {}, touch: {} }, scene: new THREE.Scene() };
  RC.car = { state: { pos: new THREE.Vector3(), speed: 0 } };
  RC.player = { state: { mode: 'driving' } };
  RC.police = { state: { wanted: 0 } };
  const bay = RC.data.pois.garage.building, car = RC.car.state;
  const panel = () => ids['garage-panel'].style.display === 'block';
  /* metres east of the building's middle, in line with the open bay */
  function at(dx, speed, seconds) {
    car.pos.set(bay.x + dx, 0, bay.z - 2.9);
    car.speed = speed;
    for (let t = 0; t < (seconds || 1); t += 0.05) RC.garage.update(0.05);
  }
  const press = (code, repeat) => {
    let stopped = false;
    keys.forEach(fn => fn({ code, repeat, preventDefault() {}, stopImmediatePropagation() { stopped = true; } }));
    return !stopped;
  };
  return { RC, car, at, panel, press, close: () => ids['garage-close'].click() };
}

test('the forecourt and the front of the bay do not open it', () => {
  const t = town();
  t.at(-9, 2);
  t.at(-4, 2);
  assert.ok(!t.panel());
});

test('driving in stops the car and opens it once, on two visits', () => {
  const t = town();
  for (let visit = 0; visit < 2; visit++) {
    t.at(-9, 4);
    t.RC.core.input.keys.KeyW = true;
    t.at(-2, 4);
    assert.ok(t.panel(), 'visit ' + visit);
    assert.strictEqual(t.car.speed, 0);
    assert.ok(!t.RC.core.input.keys.KeyW, 'the held pedal is let go');
    t.close();
    t.at(-2, 0);
    assert.ok(!t.panel(), 'closed, it stays closed in the bay');
    t.at(-6, -3);
    t.at(-2, 3);
    assert.ok(!t.panel(), 'half way out and back is not a new visit');
    assert.strictEqual(t.car.speed, 3, 'and he has the car');
  }
});

test('a key held from before does not drive until it is pressed anew', () => {
  const t = town();
  t.at(-9, 4);
  t.at(-2, 4);
  assert.ok(!t.press('KeyW', true));
  t.close();
  assert.ok(!t.press('KeyW', true));
  assert.ok(t.press('KeyW', false));
  assert.ok(t.press('KeyW', true));
});

test('getting out with the workshop open leaves him free to walk', () => {
  const t = town();
  t.at(-9, 4);
  t.at(-2, 4);
  t.RC.player.state.mode = 'foot';
  t.RC.player.state.pos = t.car.pos;
  t.RC.garage.update(0.05);
  t.RC.core.input.keys.KeyW = true;
  t.RC.garage.update(0.05);
  assert.ok(t.RC.core.input.keys.KeyW);
});

test('wanted by the police or coming too fast, nothing takes the car', () => {
  const t = town();
  t.RC.police.state.wanted = 2;
  t.at(-2, 4);
  assert.ok(!t.panel());
  assert.strictEqual(t.car.speed, 4);
  t.RC.police.state.wanted = 0;
  t.at(-2, 12);
  assert.ok(!t.panel());
});

test('Esc or the garage key shuts it, without pausing or opening it again', () => {
  for (const code of ['Escape', 'KeyE']) {
    const t = town();
    t.at(-9, 4);
    t.at(-2, 4);
    assert.ok(!t.press(code, false), code + ' goes no further');
    assert.ok(!t.panel());
    assert.ok(t.press('Escape', false), 'shut, Esc pauses as ever');
  }
});
