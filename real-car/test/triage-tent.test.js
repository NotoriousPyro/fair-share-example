/* node --test real-car/test/ — the tent stands clear of what has fallen. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('the tent goes up only at a fallen hospital, clear of the rubble, and comes down again', () => {
  let down = false, boxes = [], front = true;
  const scene = new THREE.Group(), world = new THREE.Group(), building = new THREE.Group();
  world.name = 'world';
  building.name = 'hospital';
  building.position.set(-250, 0, -355);
  building.userData.size = { x: 60, z: 50 };
  world.add(building);
  scene.add(world);
  const solids = new Set();
  let standing = [];          /* vehicles about the forecourt */
  const RC = { core: { scene }, buildingDamage: { fallen: () => down, footprint: () => boxes, fallenAt: () => down && front },
    car: { groundHeight: () => 0, state: { pos: { x: 0, z: 0 } }, solidsNear: () => standing,
      addDynamicStatic: m => solids.add(m), removeDynamicStatic: m => solids.delete(m) } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/triage-tent.js', 'utf8'), { RC, THREE });
  const door = { x: -250, z: -330 }, tent = RC.triageTent;
  assert.strictEqual(tent.update(door), null);
  down = true;
  front = false;                /* a wing is down, reception is not */
  assert.strictEqual(tent.update(door), null);
  front = true;
  const first = tent.update(door);
  assert.deepStrictEqual([first.x, first.z, solids.size], [-258, -316, 1]);
  /* a slab lands on that spot */
  boxes = [{ x: -8, z: 37, hx: 3, hz: 3 }];
  assert.strictEqual(tent.update(door, true).x, -258, 'held while a patient is carried in');
  assert.strictEqual(tent.update(door).x, -242);
  assert.strictEqual(solids.size, 1);
  down = false;
  assert.strictEqual(tent.update(door), null);
  assert.deepStrictEqual([solids.size, scene.getObjectByName('triage-tent')], [0, undefined]);

  /* an ambulance parked on the first spot: the tent goes beside it, and one
     that pulls up later does not move it */
  boxes = [];
  standing = [{ x: -262, z: -317, cos: 1, sin: 0, hx: 1.06, hz: 2.6 }];
  down = true;
  assert.strictEqual(tent.update(door).x, -242);
  standing = [{ x: -242, z: -317, cos: 1, sin: 0, hx: 1.06, hz: 2.6 }];
  assert.strictEqual(tent.update(door).x, -242);
});
