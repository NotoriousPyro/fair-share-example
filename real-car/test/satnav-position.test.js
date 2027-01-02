/* node --test real-car/test/*.test.js — the coordinate readout speaks the
 * planner's axes (signed metres, north negative, written like the
 * planner's own readout) and follows whatever he is on: his own feet, a
 * car, an aircraft. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  let now = 1000, writes = 0;
  const row = { style: {}, className: '' };
  Object.defineProperty(row, 'textContent', {
    get() { return this._t || ''; },
    set(v) { writes++; this._t = v; }
  });
  const context = {
    performance: { now: () => now },
    document: { createElement: () => row },
    RC: {
      player: { state: { mode: 'driving', pos: { x: 1, z: 2 } } },
      satnav: { state: { target: null } }
    }
  };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'satnav-position.js'), 'utf8'), context);
  return { api: context.RC.satnavPosition, row, context,
    writes: () => writes,
    setNow: n => { now = n; } };
}

function ctx() {
  const fills = [];
  return { fills,
    save() {}, restore() {},
    strokeText() {},
    fillText(s, x, y) { fills.push([s, x, y]); } };
}

test('the text is signed metres in the planner axes, north negative', () => {
  const { api } = load();
  assert.strictEqual(api.text({ x: -497.4, z: -158.6 }), 'X -497, Z -159');
  assert.strictEqual(api.text({ x: 120, z: -300 }), 'X 120, Z -300');
  assert.strictEqual(api.text({ x: 0, z: 0 }), 'X 0, Z 0');
});

test('on foot it reads his own position, in anything driven the hud state', () => {
  const { api, row, context, setNow } = load();
  api.mount(null);
  const car = { pos: { x: -497.4, z: -158.6 } };
  context.RC.player.state.mode = 'foot';
  context.RC.player.state.pos = { x: 10, z: 20 };
  api.update(car);
  assert.strictEqual(row.textContent, 'X 10, Z 20');
  context.RC.player.state.mode = 'driving';
  setNow(2000);
  api.update(car);
  assert.strictEqual(row.textContent, 'X -497, Z -159');
  setNow(3000);
  api.update({ pos: { x: 5, z: 6 }, aloft: true });   /* an aircraft */
  assert.strictEqual(row.textContent, 'X 5, Z 6');
});

test('updates are throttled and write only when the text changes', () => {
  const { api, row, setNow, writes } = load();
  api.mount(null);
  const base = writes();                 /* mount clears the row once */
  const car = { pos: { x: 1, z: 2 } };
  api.update(car);
  assert.strictEqual(writes(), base + 1);
  car.pos.x = 50;                       /* moved, but inside the throttle */
  setNow(1100);
  api.update(car);
  assert.strictEqual(writes(), base + 1);
  assert.strictEqual(row.textContent, 'X 1, Z 2');
  setNow(2000);
  api.update(car);
  assert.strictEqual(writes(), base + 2);
  assert.strictEqual(row.textContent, 'X 50, Z 2');
  setNow(3000);                         /* same reading: no write */
  api.update(car);
  assert.strictEqual(writes(), base + 2);
});

test('the label block is reserved so the map labels keep clear of it', () => {
  const { api } = load();
  const c = ctx();
  c.measureText = s => ({ width: s.length * 6 });
  const one = JSON.parse(JSON.stringify(api.rect(c, { width: 440 }, { x: -497, z: -159 })));
  assert.deepStrictEqual(one, { x: 378, y: 15.5, w: 58, h: 10.5 });
  assert.strictEqual(api.rect(c, { width: 440 }, null), null);
});

test('the large map labels him, never the selected point', () => {
  const { api, context } = load();
  const c = ctx();
  api.draw(c, { width: 440 }, { x: -497, z: -159 });
  assert.deepStrictEqual(c.fills, [['You X -497, Z -159', 432, 8]]);
  /* a selected point changes nothing: its own readout gives its numbers */
  context.RC.satnav.state.target = { x: -250, z: -355, name: 'Hospital' };
  const c2 = ctx();
  api.draw(c2, { width: 440 }, { x: -497, z: -159 });
  assert.deepStrictEqual(c2.fills, [['You X -497, Z -159', 432, 8]]);
  const c3 = ctx();
  api.draw(c3, { width: 440 }, null);
  assert.deepStrictEqual(c3.fills, []);
});

test('the large map reads what the radar reads, not the car he left', () => {
  const { api, context } = load();
  api.mount(null);
  context.RC.player.state.mode = 'tank';
  api.update({ pos: { x: 40, z: -70 } });          /* the tank's dials */
  assert.deepStrictEqual(api.here(), { x: 40, z: -70 });
});

test('in a tank or a friend\'s vehicle the map and routes follow him, not his parked car', () => {
  const { api, context } = load();
  context.RC.car = { state: { pos: { x: 5, z: 5 }, heading: 0 } };
  const aboard = { pos: { x: 300, z: -40 }, heading: 1.5 };
  for (const mode of ['tank', 'passenger']) {
    context.RC.player.state = { mode, pos: { x: 5, z: 5 } };
    api.update(aboard);
    assert.strictEqual(api.state(), aboard, mode);
    assert.strictEqual(api.here(), aboard.pos, mode);
  }
  context.RC.player.state = { mode: 'foot', pos: { x: 9, z: 9 } };
  assert.strictEqual(api.state(), context.RC.player.state);
});
