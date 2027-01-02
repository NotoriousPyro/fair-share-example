/* node --test real-car/test/*.test.js — a friend's aircraft rolls and lies as
 * its pilot's does. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

/* a friend's machine with one aircraft, as its pilot's rows reach it */
function game() {
  const on = {};
  let time = 0;
  const mesh = new THREE.Object3D();
  mesh.rotation.reorder('YXZ');
  const craft = { door: { x: -1.6, z: 0 }, yaw: 0, speed: 0, grounded: true, mesh };
  const flight = { craft: null, crafts: () => [craft], still() {}, stand(c) { c.burnt = false; },
    wreck(c) { c.burnt = true; },
    pose(c, s) { c.mesh.position.set(s.x, s.y, s.z); c.mesh.rotation.set(s.pitch, s.yaw, s.roll); c.yaw = s.yaw; } };
  const RC = { flight, player: { state: { mode: 'foot', pos: new THREE.Vector3() } }, car: {},
    lan: { role: 'guest', id: 3, on: (t, f) => { on[t] = f; }, define() {}, send() {} } };
  const context = { window: { RC }, RC, THREE, performance: { now: () => time } };
  for (const file of ['lan/vehicles.js', 'lan/aircraft-state.js', 'lan/aircraft.js', 'lan/flight-attitude.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), context);
    Object.assign(RC, context.window.RC);
  }
  RC.lanAircraft.init();
  return { RC, on, craft,
    hear(r) { time += 100; on.air([2, ...r], 1); },
    frames(n) { for (let i = 0; i < n; i++) RC.lanAircraft.update(1 / 60); } };
}

const PILOTED = 1, BURNT = 4;
const turn = (pitch, yaw, roll) => new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
const row = (pitch, roll, flags, q) => [0, 0, 3000, 0, 0, Math.round(pitch * 1000), Math.round(roll * 1000), 0, flags]
  .concat(q ? [q.x, q.y, q.z, q.w].map(v => Math.round(v * 1e4)) : []);
const near = (mesh, q) => assert.ok(mesh.quaternion.angleTo(q) < 0.02, 'off by ' + mesh.quaternion.angleTo(q));

test('a complete roll is followed all the way round, and a row of old is still read', () => {
  const g = game();
  for (let roll = 0; roll <= 6.4; roll += 0.4) {
    const q = turn(0.3, 0, roll), had = g.craft.mesh.quaternion.clone();
    g.hear(row(0.3, Math.atan2(Math.sin(roll), Math.cos(roll)), PILOTED, q));
    g.frames(1);
    if (roll) assert.ok(g.craft.mesh.quaternion.angleTo(had) < 0.4, 'no flip');
    g.frames(30);
    near(g.craft.mesh, q);
  }
  g.hear(row(0, 1, PILOTED));
  g.frames(40);
  near(g.craft.mesh, turn(0, 0, 1));
});

test('what a pilot says carries how his craft lies, and a wreck keeps its own pose', () => {
  const g = game();
  g.craft.mesh.quaternion.copy(turn(-0.5, 1, 2.8));
  const said = [];
  g.RC.lan.send = (t, d) => said.push(d);
  g.RC.flight.craft = g.craft;
  g.RC.lan.role = 'guest';
  g.RC.lanAircraft.update(0.2);
  const r = said.pop();
  assert.strictEqual(r.length, 13);
  assert.ok(g.RC.lanAircraftState.validRow(r));

  const other = game();
  other.hear(r);
  other.frames(40);
  near(other.craft.mesh, turn(-0.5, 1, 2.8));
  other.hear(row(-0.16, 0.38, BURNT));
  other.frames(40);
  near(other.craft.mesh, turn(-0.16, 0, 0.38));
});
