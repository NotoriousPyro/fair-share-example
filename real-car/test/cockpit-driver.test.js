/* node --test real-car/test/ — the driver's right foot follows the pedals and
 * his arms stay joined. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('the right foot crosses to the brake and back, the arms reach the elbows', () => {
  const RC = { models: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/cockpit-driver.js', 'utf8'),
    { window: { RC }, RC, THREE });
  const car = new THREE.Group(), driver = RC.models.cockpitDriver(undefined, 0.12);
  const elbow = new THREE.Object3D();
  elbow.name = 'driver-elbow-L';
  car.add(driver, elbow);
  const foot = () => driver.children.filter(o => o.type === 'Group' && o.children.length === 2)
    .map(o => o.position).sort((a, b) => b.x - a.x)[0].clone();
  const run = (gas, brake) => { for (let i = 0; i < 30; i++) driver.userData.update(0.05, gas, brake); };
  run(false, false);
  const rest = foot();
  run(true, false);
  assert.ok(foot().z < rest.z - 0.03, 'presses the accelerator');
  run(false, true);
  assert.ok(foot().x < rest.x - 0.1 && foot().z < rest.z - 0.03, 'on the brake, pressed');
  elbow.position.set(-0.5, 0.7, -0.1);
  run(false, false);
  assert.ok(Math.abs(foot().x - rest.x) < 1e-6);
  const ends = driver.children.filter(o => o.type === 'Group' && o.children.length === 3).map(b =>
    b.position.clone().add(new THREE.Vector3(0, b.children[0].scale.y, 0).applyQuaternion(b.quaternion)));
  assert.ok(ends.some(p => p.distanceTo(elbow.position) < 1e-4));
});
