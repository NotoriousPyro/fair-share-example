/* A landmark is walked into through the same list of doors as any home. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const added = [], shops = [];
global.window = { RC: { homes: { add: (id, kind, shell) => added.push([id, kind, shell]) },
  shopAccess: { register: id => { shops.push(id); return true; } },
  models: { buildings: { kit: { doorControl: () => ({}) } } } } };
global.RC = window.RC;
eval(fs.readFileSync(path.join(__dirname, '..', 'js', 'building-access.js'), 'utf8'));

const shell = data => ({ position: { x: -150, z: -450 }, userData: data || {}, getObjectByName: () => 'leaf' });
const plan = { kind: 'street:2:14:12:6', floorY: 0.28 };

test('a home, a business and a building of its own are registered', () => {
  RC.buildingAccess.provide('buildings.blueHouse', s => ({ home: plan }));
  const house = shell();
  assert.ok(RC.buildingAccess.register('buildings.blueHouse', house));
  assert.deepStrictEqual(added[0].slice(0, 2), ['buildings.blueHouse -150,-450', plan.kind]);
  assert.strictEqual(house.userData.plan, plan);
  assert.strictEqual(house.userData.door, 'leaf');
  assert.ok(RC.buildingAccess.register('airport', shell(), { premises: {} }));
  assert.deepStrictEqual(shops, ['airport -150,-450']);
  assert.strictEqual(RC.buildingAccess.register('buildings.bank', shell()), false);
});
