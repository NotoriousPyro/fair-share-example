/* node --test real-car/test/*.test.js — the hole a car breaks is seen: the
 * boards in it leave the wall. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

test('a car breach knocks the boards out of the wall it goes through', () => {
  const punched = [];
  const RC = { models: { fracturedWall: { punch: (body, rect) => punched.push(rect) } } };
  const context = vm.createContext({ window: { RC }, RC, performance: { now: () => 0 }, console });
  loadScript.run(fs.readFileSync(__dirname + '/../js/vendor/three.min.js', 'utf8'), context);
  context.THREE = context.THREE || context.window.THREE;
  for (const file of ['models/wall-courses.js', 'world/building-registry.js', 'models/support-motion.js', 'building-damage.js']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
  }
  const house = new context.THREE.Object3D();
  house.name = 'home';
  house.userData = { plan: { outline: [], windows: [], front: { x: 0, z: 4 } }, size: { x: 10, z: 8 } };
  const rect = { x0: 4, x1: 5, z0: 0, z1: 2 };
  RC.buildingDamage.breach(house, rect, { x: 5, z: 1, nx: 1, nz: 0 }, { x: -15, z: 0 });
  assert.deepStrictEqual(punched, [rect]);

  /* and is seen through: as the car's gap, and as the boards gone */
  const board = { detached: true, center: { x: 4.9, y: 1, z: 1 }, size: { x: 0.2, y: 0.4, z: 1 } };
  RC.models.fracturedWall.pieces = () => [board, { center: board.center, size: board.size }];
  RC.vehicleBreach = { gaps: () => [rect] };
  const holes = JSON.parse(JSON.stringify(RC.buildingDamage.sightHoles(house)));
  assert.strictEqual(holes.length, 2, 'a board still up hides what is behind it');
  assert.deepStrictEqual(holes[1], [4, 5, 0, 2.16, 0, 2]);
});
