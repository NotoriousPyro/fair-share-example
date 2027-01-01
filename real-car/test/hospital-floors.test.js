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

/* a hospital whose east end is down to `east` storeys */
function broken() {
  const RC = { car: { groundHeight: () => 0 }, weapons: { harm: [], playerBlastHarm(d) { this.harm.push(d); } } };
  const state = { east: null, version: 0 };
  RC.buildingDamage = {
    version: () => state.version,
    storeysAt: (b, x) => state.east === null ? null : x - b.position.x > 5 ? state.east : 6,
    footprint: () => null
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'),
    { window: { RC }, RC, THREE });
  const scene = new THREE.Scene(), world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  world.add(building);
  scene.add(world);
  const h = RC.hospitalFloors, pos = new THREE.Vector3(0, 0, 20), player = { pos, mode: 'foot' };
  const go = (x, z) => {
    for (let n = 0; n < 2000 && Math.hypot(x - pos.x, z - pos.z) >= 0.05; n++) {
      const from = { x: pos.x, z: pos.z }, k = Math.min(0.1 / Math.hypot(x - pos.x, z - pos.z), 1);
      pos.x += (x - pos.x) * k;
      pos.z += (z - pos.z) * k;
      h.move(from, pos);
    }
    h.update(scene, player, 0.05);
  };
  const collapse = east => { state.east = east; state.version++; h.update(scene, player, 0.05); };
  const reach = k => {                /* how far east storey k's meshes go */
    const box = new THREE.Box3();
    const floor = world.getObjectByName('hospital-floor-' + k);
    floor.updateMatrixWorld(true);
    floor.traverse(o => { if (o.isMesh && o.geometry.attributes.position.count) box.expandByObject(o); });
    return box.max.x;
  };
  h.scene = scene;
  const climb = () => {               /* to the first floor, then out to the east */
    go(0, 17.5); go(-1.5, 17); go(-1.5, 12); go(1.5, 12); go(1.5, 17.2); go(1.5, 17.8);
  };
  return { RC, h, pos, go, collapse, reach, climb, update: () => h.update(scene, player, 0.05) };
}

test('the floors over a fallen part go with it and come back with the rebuild', () => {
  const t = broken();
  t.climb();
  for (let i = 0; i < 6; i++) t.update();
  assert.ok(t.reach(1) > 29);
  t.go(-10, 17.8);
  t.collapse(1);                      /* only the ground floor is left out east */
  for (let i = 0; i < 6; i++) t.update();
  assert.ok(t.h.upstairs, 'he is clear of it and can still get down');
  assert.ok(t.reach(1) < 8, 'nothing of floor 1 out east: ' + t.reach(1));
  assert.ok(t.reach(0) > 2);
  t.go(12, 17.8);
  assert.ok(t.pos.x < 8, 'no walking into the air');
  t.collapse(null);
  for (let i = 0; i < 6; i++) t.update();
  assert.ok(t.reach(1) > 29, 'rebuilt');
  t.go(12, 17.8);
  assert.ok(t.pos.x > 11);
});

test('upstairs where it falls, he ends up hurt on the ground outside', () => {
  const t = broken();
  t.climb();
  t.go(12, 17.8);
  assert.strictEqual(t.h.height, 4);
  t.collapse(0);
  assert.strictEqual(t.h.active, false);
  assert.ok(Math.abs(t.pos.z) >= 28 || Math.abs(t.pos.x) >= 33, 'outside: ' + t.pos.x + ',' + t.pos.z);
  assert.strictEqual(t.RC.weapons.harm.length, 1);
});
