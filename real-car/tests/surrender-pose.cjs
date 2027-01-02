require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
global.THREE = require('../js/vendor/three.min.js');
require('../js/models/surrender-pose.js');

const root = new THREE.Group();
const rig = {};
for (const name of ['armR', 'elbowR', 'armL', 'elbowL']) {
  rig[name] = new THREE.Group();
  root.add(rig[name]);
}
const weapon = new THREE.Group();
weapon.position.y = 0.25;
rig.elbowR.add(weapon);
const pose = RC.models.surrenderPose.create({ rig }, weapon);
assert.equal(pose.update(0.24, true), null);
assert.equal(pose.update(0.24, false), null);
assert.equal(pose.released, false);
assert.equal(rig.armR.quaternion.angleTo(new THREE.Quaternion()), 0);

assert.equal(pose.update(0.3, true), null);
const drop = pose.update(0.4, true);
assert.ok(drop.position.isVector3 && drop.quaternion.isQuaternion);
assert.equal(pose.released, true);
assert.equal(pose.update(1, true), null);
assert.equal(pose.handsUp, true);
assert.equal(pose.update(1, false), null);
assert.equal(rig.armR.quaternion.angleTo(new THREE.Quaternion()), 0);
console.log('Surrender pose cancels before release and emits one drop transform.');
