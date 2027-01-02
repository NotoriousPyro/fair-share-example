/* node --test real-car/test/ — a jet carries into the hospital's upper floors:
 * the ward's walls and the edge of its floor are gone, and he can walk to it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const RC = {};
const game = { window: { RC }, RC, THREE, performance };
vm.createContext(game);
['jet-breach', 'hospital-floors'].forEach(name =>
  loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game));

const size = { x: 60, z: 50 };
const plan = (y, half) => RC.jetBreach.plan({ x: -12, y, z: 25.3 }, 0, 1, half, size);

test('a harder hit carries further, and reception is left to itself', () => {
  assert.ok(plan(14, 4.3).deep > 8 && plan(14, 2).deep < 2);
  assert.strictEqual(plan(14, 4.3).level, 3);
  assert.strictEqual(plan(2, 4.3), null);
});

test('he walks into the ward as far as the broken floor, and through its broken side', () => {
  const h = RC.hospitalFloors, world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  world.add(building);
  h.scene = { getObjectByName: () => world };
  const holes = [];
  RC.buildingDamage = { breaches: () => holes, storeysAt: () => null };
  const at = { x: 0, z: 20 };
  const go = (x, z) => {
    for (let n = 0; n < 2000; n++) {
      const dx = x - at.x, dz = z - at.z, d = Math.hypot(dx, dz);
      if (d < 0.05) break;
      const from = { x: at.x, z: at.z }, k = Math.min(0.1, d) / d;
      at.x += dx * k;
      at.z += dz * k;
      h.move(from, at);
    }
    return [at.x, at.z].map(v => Math.round(v * 10) / 10);
  };
  go(0, 17.5);
  for (let floor = 1; floor <= 3; floor++) {
    go(-1.5, 17); go(-1.5, 12); go(1.5, 12); go(1.5, 17.2);
  }
  go(-12, 17.8);
  assert.deepStrictEqual(go(-12, 21), [-12, 21]);
  assert.ok(go(-4, 21)[0] < -6, 'the wall between the rooms stands');
  go(-12, 21);
  holes.push(plan(14, 4.3));
  assert.ok(go(-12, 30)[1] < 22.8 && h.height === 12, 'stops where the floor broke off');
  assert.deepStrictEqual(go(-12, 17), [-12, 17], 'through where the corridor wall was');
  assert.ok(go(-17.5, 21)[0] > -18, 'beside the hole the wall stands');
});

/* from far off too: without those floors the sky shows through the building */
test('a broken hospital has its floors drawn from any distance', () => {
  loadScript.run(fs.readFileSync(__dirname + '/../js/hospital-floors.js', 'utf8'), game);   /* anew */
  const h = RC.hospitalFloors, world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  world.add(building);
  const pen = new Proxy({}, { get: () => () => ({ width: 1 }), set: () => true });
  game.document = { createElement: () => ({ getContext: () => pen }) };
  RC.buildingDamage = { breaches: () => [plan(14, 4.3)], storeysAt: () => null, version: () => 1,
    carve: function* () {} };
  h.reset();
  for (let frame = 0; frame < 6; frame++) {      /* a floor to a frame */
    h.update({ getObjectByName: () => world }, { mode: 'foot', pos: { x: 500, z: 0 } }, 0.05);
  }
  const floors = world.getObjectByName('hospital-floors');
  assert.ok(floors && floors.visible && floors.getObjectByName('hospital-floor-3').visible);
});
