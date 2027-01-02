const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

test('a tall vehicle queues behind the chase camera, a car close behind the player', () => {
  const RC = { data: { tuning: { camera: { chaseDistance: 8 } } } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/traffic.js', 'utf8'), { window: { RC }, RC });
  const van = { mesh: { userData: { size: { x: 2.4, z: 6, height: 2.8 } } } };
  const sedan = { mesh: { userData: { size: { x: 1.9, z: 4.4, height: 1.5 } } } };
  assert.equal(RC.traffic.gapBehind(sedan, true), 5.5);
  assert.ok(RC.traffic.gapBehind(van, true) - van.mesh.userData.size.z / 2 > 8);
  assert.equal(RC.traffic.gapBehind(van, false), 5.5, 'a moving player is followed as before');
});
