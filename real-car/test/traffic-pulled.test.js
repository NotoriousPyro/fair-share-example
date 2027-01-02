/* A vehicle whose driver was pulled out, and that the player then did not take. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('it stands where it is, and is recycled once left far behind', () => {
  const pos = { x: 0, z: 0 };
  const RC = { vehicleEntry: {}, car: { state: { pos } }, data: { graph: { nodes: {}, edges: [] } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/traffic.js'), 'utf8'), { window: { RC }, RC });
  const car = { pulled: true, x: 5, z: 0, speed: 0, mesh: { userData: {}, traverse() {} } };
  RC.traffic.vehicles.push(car);
  RC.traffic.update(0.1);
  assert.ok(!car.dead && car.x === 5, 'still there, and not driving');
  pos.x = 1000;
  RC.traffic.update(0.1);
  assert.ok(car.dead);
});
