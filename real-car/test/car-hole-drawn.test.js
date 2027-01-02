/* node --test real-car/test/*.test.js — the hole a car breaks is seen: the
 * boards in it leave the wall. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

test('a car breach knocks the boards out of the wall it goes through', () => {
  const punched = [];
  const RC = { models: { fracturedWall: { punch: (body, rect) => punched.push(rect) } } };
  const context = vm.createContext({ window: { RC }, RC, performance: { now: () => 0 }, console });
  vm.runInContext(fs.readFileSync(__dirname + '/../js/vendor/three.min.js', 'utf8'), context);
  context.THREE = context.THREE || context.window.THREE;
  for (const file of ['world/building-registry.js', 'models/support-motion.js', 'building-damage.js']) {
    vm.runInContext(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
  }
  const house = new context.THREE.Object3D();
  house.name = 'home';
  house.userData = { plan: { outline: [], windows: [], front: { x: 0, z: 4 } }, size: { x: 10, z: 8 } };
  const rect = { x0: 4, x1: 5, z0: 0, z1: 2 };
  RC.buildingDamage.breach(house, rect, { x: 5, z: 1, nx: 1, nz: 0 }, { x: -15, z: 0 });
  assert.deepStrictEqual(punched, [rect]);
});
