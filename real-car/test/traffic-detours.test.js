/* node --test real-car/test/ — a driver before a shut street waits, turns
 * round in three moves without jumping, and the street is remembered. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const window = { RC: {} };
vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/traffic-detours.js`, 'utf8'), { window, RC: window.RC });
const D = window.RC.trafficDetours;

const edge = { a: 'A', b: 'B' };
/* a road along -z; right of travel is +x */
function place(v) {
  const lat = 1.75 + v.swerve;
  v.fx = 0; v.fz = -v.dir;
  v.x = lat * v.dir;
  v.z = v.dir > 0 ? -v.progress : -(100 - v.progress);
  v.mesh.rotation.y = Math.atan2(-v.fx, -v.fz) + v.knockYaw - v.steerYaw;
}
const net = {
  lane: 1.75, length: () => 100, turnable: () => true, trafficNear: () => true,
  offset: v => 1.75 + v.swerve,
  shove(v, dx, dz, turn) {
    v.progress += dz * v.fz;
    v.swerve += dz * v.fx - dx * v.fz;
    v.knockYaw += turn;
    return true;
  }
};
function driver() {
  const v = { edge, dir: 1, progress: 60, swerve: 0, speed: 0, knockYaw: 0, steerYaw: 0,
    mesh: { userData: {}, rotation: { y: 0 } }, trip: { goal: {}, path: [1], stuck: 0 } };
  place(v);
  return v;
}

test('after a wait it turns round, ends in the other lane and never jumps', () => {
  D.reset();
  const v = driver(), wreck = { x: 1.75, z: -69, speed: 0, wreck: true, mesh: { userData: {} } };
  D.frame(0.1, net);
  for (let t = 0; t < 5; t += 0.1) D.watch(v, 0.1, [v, wreck], net);
  assert.ok(!D.turning(v), 'waits as in a queue first');
  for (let t = 0; t < 2; t += 0.1) { D.frame(0.1, net); if (!D.turning(v)) D.watch(v, 0.1, [v, wreck], net); }
  assert.ok(D.turning(v) && D.blocked(edge, 1) && !D.blocked(edge, -1));
  let last = { x: v.x, z: v.z, h: v.mesh.rotation.y };
  for (let i = 0; i < 300 && D.turning(v); i++) {
    D.drive(v, 0.05, net);
    place(v);
    assert.ok(Math.hypot(v.x - last.x, v.z - last.z) < 0.2, 'no jump in place');
    assert.ok(Math.abs(Math.sin((v.mesh.rotation.y - last.h) / 2)) < 0.05, 'nor in heading');
    last = { x: v.x, z: v.z, h: v.mesh.rotation.y };
  }
  assert.strictEqual(v.dir, -1);
  assert.ok(Math.abs(v.swerve) < 0.6, 'in the lane going back: ' + v.swerve);
  assert.strictEqual(v.trip.path.length, 0, 'plans anew');
});

test('a shut street is forgotten, and sirens are left to their own ways', () => {
  D.reset();
  D.mark(edge, 1, 2);
  assert.ok(D.blocked(edge, 1));
  D.frame(3, net);
  assert.ok(!D.blocked(edge, 1));
  const v = driver();
  v.emergency = true;
  assert.strictEqual(D.watch(v, 10, [{ x: 1.75, z: -69, speed: 0, wreck: true }], net), null);
});

test('his own car left in the road counts as something in the way, not one he sits in', () => {
  const v = driver();
  window.RC.car = { state: { pos: { x: v.x, z: v.z - 10 }, speed: 0, heading: 0 } };
  window.RC.player = { state: { mode: 'foot' } };
  const seen = D.obstacles(v, [], []);
  assert.strictEqual(seen.length, 1);
  assert.ok(seen[0].wreck && seen[0].z === v.z - 10);
  window.RC.player.state.mode = 'driving';
  assert.strictEqual(D.obstacles(v, [], []).length, 0);
  delete window.RC.car;
  delete window.RC.player;
});

test('the player\'s empty car counts as a thing in the road only after a wait', () => {
  D.reset();
  const car = { pos: { x: 1.75, z: -69 }, speed: 0, heading: 0 }, player = { mode: 'foot' };
  window.RC.car = { state: car };
  window.RC.player = { state: player };
  const v = driver();
  const run = s => { for (let t = 0; t < s; t += 0.1) D.frame(0.1, net); };
  run(5);
  assert.ok(!D.abandoned(v), 'at first drivers wait behind it');
  run(5);
  assert.ok(D.abandoned(v) && !D.abandoned({ type: 'cruiser' }));
  const ambulance = Object.assign(driver(), { emergency: true });
  assert.ok(D.abandoned(ambulance) && D.obstacles(ambulance, [], []).length === 1);
  assert.strictEqual(D.obstacles(v, [], []).length, 1, 'still there to be passed');
  player.mode = 'driving';
  run(0.2);
  assert.ok(!D.abandoned(v), 'not once he is back in it');
  delete window.RC.car;
  delete window.RC.player;
});
