/* node --test real-car/test/*.test.js — which places of the bunker and the
 * hospital's reception can leave the town out (world/indoor-visibility.js). */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load(file, RC) {
  const context = { window: { RC }, RC, THREE };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), context);
  return context.window.RC;
}

test('reception looks out through its front only', () => {
  const world = new THREE.Group(), hospital = new THREE.Group(), scene = new THREE.Scene();
  hospital.name = 'hospital';
  hospital.userData.size = { x: 60, z: 50 };
  world.name = 'world';
  world.add(hospital);
  scene.add(world);
  const RC = load('hospital.js', {});
  RC.hospital.update(scene, { mode: 'foot', pos: new THREE.Vector3() }, 0);
  const spot = RC.hospital.shelter(new THREE.Vector3(0, 1.7, 22));
  assert.strictEqual(spot.building, hospital);
  assert.strictEqual(spot.openings.length, 1);
  assert.ok(spot.openings[0].containsPoint(new THREE.Vector3(5, 1.5, 24.5)));
  assert.ok(spot.openings[0].min.z > 23);
  assert.strictEqual(RC.hospital.shelter(new THREE.Vector3(0, 1.7, 27)), null, 'outdoors');
  assert.strictEqual(RC.hospital.shelter(new THREE.Vector3(0, 6, 22)), null, 'upstairs');
});
