/* node --test real-car/test/ — from reception up the hospital's stairs to the
 * top floor and back. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('he walks to the top floor and back, and not through walls', () => {
  const RC = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'),
    { window: { RC }, RC, THREE });
  const h = RC.hospitalFloors, world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  building.position.set(100, 0, 50);
  world.add(building);
  h.scene = { getObjectByName: () => world };
  const at = { x: 100, z: 70 };
  const go = (x, z) => {
    for (let n = 0; n < 2000; n++) {
      const dx = 100 + x - at.x, dz = 50 + z - at.z, d = Math.hypot(dx, dz);
      if (d < 0.05) break;
      const from = { x: at.x, z: at.z }, k = Math.min(0.1, d) / d;
      at.x += dx * k;
      at.z += dz * k;
      h.move(from, at);
    }
    return [at.x - 100, at.z - 50, h.height].map(v => Math.round(v * 10) / 10);
  };
  go(0, 17.5);
  assert.ok(h.active, 'through the door behind reception');
  for (let floor = 1; floor <= 5; floor++) {
    go(-1.5, 17);
    go(-1.5, 12);
    go(1.5, 12);
    assert.deepStrictEqual(go(1.5, 17.2), [1.5, 17.2, floor * 4]);
  }
  go(-12, 17.8);
  assert.deepStrictEqual(go(-12, 23), [-12, 23, 20], 'into a room by its door');
  assert.ok(go(-12, 30)[1] < 24.5, 'the outside wall holds');
  go(-12, 17.8);
  go(1.5, 17.8);
  for (let floor = 4; floor >= 0; floor--) {
    go(1.5, 17);
    go(1.5, 12);
    go(-1.5, 12);
    assert.strictEqual(go(-1.5, 17.2)[2], floor * 4);
  }
  go(0, 18);
  go(0, 21);
  assert.strictEqual(h.active, false, 'back in reception');
  assert.strictEqual(h.rooms.length, 80);
});
