/* node --test real-car/test/*.test.js — turning fast in a hospital doorway
 * must not bring the camera into his head, nor change the way he walks. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const context = { RC: {}, innerWidth: 960, innerHeight: 540, addEventListener() {},
  matchMedia: () => ({ matches: false }), performance: { now: () => 0 }, console,
  document: { addEventListener() {} } };
context.window = context.self = context;
vm.createContext(context);
['vendor/three.min.js', 'data/tuning.js', 'hospital-floors.js', 'camera.js'].forEach(f =>
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
const { RC, THREE } = context;

test('in the doorway of a hospital room the camera keeps off his head', () => {
  const floors = RC.hospitalFloors;
  const building = { position: new THREE.Vector3(), parent: {} };
  floors.scene = { getObjectByName: () => ({ getObjectByName: () => building }) };
  RC.core = { onResize() {} };
  RC.armyBunker = { inside: () => false };
  RC.save = { load: () => ({}) };
  const pos = new THREE.Vector3(0, 0, 19.3);
  RC.player = { state: { mode: 'foot', pos }, crouch: () => ({ active: false }), hideBody() {} };
  function go(x, z) {
    for (let i = 0; i < 2000 && Math.hypot(x - pos.x, z - pos.z) > 0.06; i++) {
      const d = Math.hypot(x - pos.x, z - pos.z), step = Math.min(0.05, d), from = pos.clone();
      pos.x += (x - pos.x) / d * step;
      pos.z += (z - pos.z) / d * step;
      floors.move(from, pos);
      pos.y = floors.height;
    }
  }
  /* up the stairs to the first floor, then into the doorway of the room ahead */
  [[0, 18], [-1.4, 17], [-1.4, 12], [1.4, 12], [1.4, 17.9], [0, 18], [0, 19.2]].forEach(p => go(...p));
  assert.equal(floors.height, 4);
  RC.camera.init();
  let yaw = 0, nearest = Infinity;
  for (let i = 0; i < 240; i++) {
    yaw += 0.1;
    RC.camera.update(1 / 30, { pos, heading: yaw, speed: 0, guarding: true });
    const head = pos.clone();
    head.y += 1.55;
    nearest = Math.min(nearest, RC.camera.camera.position.distanceTo(head));
    const off = RC.camera.look().moveYaw - yaw;
    assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.3, 'he walks the way the mouse turned');
  }
  assert.ok(nearest > 0.8, 'nearest ' + nearest.toFixed(2));
});
