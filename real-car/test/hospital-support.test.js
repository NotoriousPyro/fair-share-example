/* node --test real-car/test/ — part of the hospital comes down: who stands on
 * what is left stays, who loses the floor falls to the next one. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

/* He climbs to `floor`, walks to (x, z) there; then `tops(x, z)` is what is
 * left standing, in the hospital's own frame. */
function hospital(floor, x, z, already) {
  const RC = {};
  const game = { window: { RC }, RC, THREE, performance };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'), game);
  const h = RC.hospitalFloors, world = new THREE.Group(), building = new THREE.Group(), scene = new THREE.Scene();
  world.name = 'world';
  building.name = 'hospital';
  building.position.set(-250, 0, -355);     /* not at the origin */
  world.add(building);
  scene.add(world);
  /* `already`: down before he gets here, as for a friend who joins late */
  let tops = already || (() => 6), version = already ? 1 : 0, harm = 0;
  RC.buildingDamage = { version: () => version, footprint: () => [],
    storeysAt: (b, wx, wz) => version ? tops(wx + 250, wz + 355) : null };
  RC.weapons = { playerBlastHarm: () => harm++ };
  const player = { mode: 'foot', pos: new THREE.Vector3(-250, 0, -335) };
  h.scene = scene;
  const go = (tx, tz) => {
    for (let n = 0; n < 2000; n++) {
      const dx = tx - 250 - player.pos.x, dz = tz - 355 - player.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.05) break;
      const from = player.pos.clone(), k = Math.min(0.1, d) / d;
      player.pos.x += dx * k;
      player.pos.z += dz * k;
      h.move(from, player.pos);
    }
  };
  const wait = () => { for (let n = 0; n < 100; n++) h.update(scene, player, 0.05); };
  go(0, 17.5);
  for (let f = 1; f <= floor; f++) { go(-1.5, 17); go(-1.5, 12); go(1.5, 12); go(1.5, 17.2); }
  go(x, 17.8);
  go(x, z);
  wait();
  return {
    h, go, wait, scene,
    get harm() { return harm; },
    get at() { return [player.pos.x + 250, player.pos.z + 355].map(v => Math.round(v)); },
    collapse(left) { tops = left; version++; wait(); }
  };
}

test('a wing comes down: he stays where he is in the other one', () => {
  const t = hospital(3, -12, 21);
  t.collapse(x => x > 6 ? 0 : 6);
  assert.deepStrictEqual([t.h.height, t.harm, t.at], [12, 0, [-12, 21]]);
  t.go(-12, 17.8);
  assert.deepStrictEqual(t.at, [-12, 18], 'and walks on');
  /* the floors that are left are drawn over the standing part only */
  const box = new THREE.Box3();
  t.scene.updateMatrixWorld(true);
  const floor = t.scene.getObjectByName('hospital-floor-3');
  floor.traverse(o => { if (o.isMesh && o.visible) box.expandByObject(o); });
  assert.ok(box.min.x < -279 && box.max.x < -240, JSON.stringify(box));
});

test('the floor under him goes: he falls to the one that is left, hurt', () => {
  const t = hospital(3, -12, 21);
  t.collapse(x => x < -6 ? 2 : 6);
  assert.deepStrictEqual([t.h.height, t.harm, t.at], [4, 1, [-12, 21]]);
});

test('with the stairs gone he stays, and can go over the broken edge', () => {
  const t = hospital(3, -12, 21);
  t.collapse((x, z) => x > -6 ? 0 : 6);
  assert.deepStrictEqual([t.h.height, t.harm], [12, 0]);
  t.go(-12, 17.8);
  t.go(-4, 17.8);
  t.wait();
  assert.ok(t.h.height === 0 && t.harm === 1);
});

test('joining after it came down: the same floor stands and ends in the same place', () => {
  const t = hospital(3, -12, 21, x => x > 6 ? 0 : 6);
  assert.deepStrictEqual([t.h.height, t.at], [12, [-12, 21]]);
  t.go(-12, 17.8);
  t.go(20, 17.8);
  assert.ok(t.at[0] <= 7 && t.h.height === 12 && t.harm === 0, 'stops at the broken edge: ' + t.at);
});

test('upstairs in the hospital the camera is up there with him', () => {
  const source = fs.readFileSync(__dirname + '/../js/player.js', 'utf8');
  const from = source.indexOf('var up = RC.hospitalFloors');
  const line = source.slice(from, source.indexOf(';', from) + 1);
  const game = { RC: { hospitalFloors: { active: true } }, footY: 12, state: { pos: { y: 0 } } };
  vm.runInNewContext(line, game);
  assert.strictEqual(game.state.pos.y + game.up, 12);
  /* and not twice as high where pos.y is the floor already */
  game.state.pos.y = 12;
  vm.runInNewContext(line, game);
  assert.strictEqual(game.state.pos.y + game.up, 12);
});
