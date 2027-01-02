/* node --test real-car/test/*.test.js — how far a blast reaches furniture. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* one coffee table in the middle of a room, floor 0.3 m up, 2.6 m high */
function room(down) {
  const window = {};
  const context = vm.createContext({ window, console });
  const run = file => loadScript.run(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
  run('vendor/three.min.js');
  context.THREE = context.THREE || window.THREE;
  context.RC = window.RC = {};
  run('models/furniture-impact.js');
  const THREE = context.THREE, RC = window.RC;
  const geo = new THREE.BoxGeometry(0.8, 0.4, 0.8);
  geo.translate(0, 0.2, 0);
  const box = { x0: -0.4, x1: 0.4, z0: -0.4, z1: 0.4, top: 0.4 };
  const inside = { children: [{ children: [] }], userData: { floorY: 0.3, height: 2.6,
    colliders: [box], valuables: [], pieces: [{ name: 'coffeeTable', colliders: [box], valuables: [],
      parts: [{ geo, first: 0, count: geo.attributes.position.count }] }] } };
  const shell = new THREE.Object3D();
  shell.updateMatrixWorld();
  RC.homes = { list: [{ id: 'a', shell, inside }] };
  RC.buildingDamage = { holed: () => false, fallenAt: () => !!down, refresh() {} };
  return {
    /* a car just past the table, its nose over it */
    drive(speed) {
      return RC.furnitureImpact.strike(RC.homes.list[0], { x: 0, z: 1.5, heading: 0, hx: 1, hz: 2 },
        { x: 0, z: -speed }, 1400);
    },
    hit(x, y, z) {
      RC.furnitureImpact.blast({ x, y, z }, 7, 140000);
      return !!(inside.userData.state || {})[0];
    }
  };
}

test('a blast in the room reaches the table', () => {
  assert.ok(room().hit(1.5, 1.1, 0));
});

test('one further off than its radius does not, measured in height too', () => {
  assert.ok(!room(true).hit(0, 12, 0));
  assert.ok(!room(true).hit(5, 6.5, 0));
});

test('the floor above and the roof cover the room', () => {
  assert.ok(!room().hit(0, 3.8, 0));
});

test('where that part of the house has come down they cover nothing', () => {
  assert.ok(room(true).hit(0, 3.8, 0));
});

test('a car pushes what it drives into, and backs away from it freely', () => {
  const g = room();
  assert.strictEqual(g.drive(-1), 0);
  assert.ok(g.drive(3) > 0);
});
