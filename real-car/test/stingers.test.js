/* node --test real-car/test/*.test.js — a tyre strip leaves no lane open. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const widths = { street: 12, arterial: 16, country: 8, highway: 17 };
let opts;
const strip = { state: 'deployed', deploy() {}, update() {}, retrieve() {}, dispose() {},
  line: () => ({}) };
const traffic = { vehicles: [] };
let rail = false;
const window = { RC: {
  roads: { widths }, traffic,
  /* a guard rail right at the edge of the widest road */
  car: { solidsNear: (x, z, r) => rail && Math.abs(Math.abs(-x + z) * Math.SQRT1_2 - 8.5) < r + 0.12 ? [{}] : [] },
  core: { scene: { add() {} } },
  models: {
    vehicles: { cruiser: () => ({ position: { set() {} }, rotation: {}, userData: {} }) },
    stinger: { create: (scene, o) => { opts = o; return strip; } }
  },
  stingerContact: { create: () => ({ update: () => 0 }) }
} };
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/stingers.js', 'utf8'),
  { window, RC: window.RC });
const stingers = window.RC.stingers;

/* a road running diagonally */
const f = Math.SQRT1_2;
const chase = cls => ({ wanted: 3, driving: true, speed: 20, pos: { x: -90, z: -90 },
  place: () => ({ x: 0, z: 0, fx: f, fz: f, cls, ang: 0 }),
  block: () => ({}), unblock() {}, unseen: () => false });
const out = (x, z) => -x * f + z * f;     /* m right of the road's middle */

for (const cls of Object.keys(widths)) {
  test('it reaches from edge to edge of a ' + cls, () => {
    rail = cls === 'highway';
    stingers.reset(chase(cls));
    for (let i = 0; i < 40; i++) stingers.update(0.1, chase(cls));
    const a = out(opts.x, opts.z);
    const l = Math.hypot(opts.dx, opts.dz);
    const b = out(opts.x + opts.dx / l * opts.length, opts.z + opts.dz / l * opts.length);
    assert.ok(Math.abs(Math.abs(a) - widths[cls] / 2) <= 0.2);
    assert.ok(Math.abs(a + b) < 1e-6, 'as far on the other side');
    assert.ok(Math.abs(stingers.obstacle().hx - Math.abs(a)) < 1e-6);
  });
}

test('others stop short of it from both directions', () => {
  rail = false;
  stingers.reset(chase('street'));
  const car = (on, way) => ({ x: on * f, z: on * f, fx: way * f, fz: way * f, mesh: { userData: {} } });
  const same = car(-20, 1), oncoming = car(20, -1), gone = car(20, 1);
  traffic.vehicles.push(same, oncoming, gone);
  for (let i = 0; i < 40; i++) stingers.update(0.1, chase('street'));
  assert.ok(same.passCap < 12 && oncoming.passCap < 12);
  assert.strictEqual(gone.passCap, undefined);
});
