/* node --test real-car/test/ — flat out he leans into it and drives his arms. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function figure() {
  const bone = (parent, x, y, z) => {
    const b = new THREE.Object3D();
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const root = new THREE.Group(), rig = { spine: bone(root, 0, 0.9, 0) };
  [['L', -1], ['R', 1]].forEach(([n, s]) => {
    rig['leg' + n] = bone(root, 0.1 * s, 0.9, 0);
    rig['knee' + n] = bone(rig['leg' + n], 0, -0.43, 0);
    rig['foot' + n] = bone(rig['knee' + n], 0, -0.4, 0);
    rig['foot' + n].userData.sole = { height: 0.07, heel: 0.06, ball: -0.13 };
    rig['arm' + n] = bone(rig.spine, 0.2 * s, 0.5, 0);
    rig['elbow' + n] = bone(rig['arm' + n], 0, -0.3, 0);
  });
  return { root, rig };
}

function move(speed) {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/gait.js', 'utf8'),
    { window, RC: window.RC, THREE });
  const f = figure(), walk = window.RC.gait.make(f.rig, f.root);
  let z = 0, low = 0, high = 0;
  for (let i = 0; i < 180; i++) {
    walk.step(1 / 60, 0, 0, z -= speed / 60, 0);
    if (i < 90) continue;
    low = Math.min(low, f.rig.armL.rotation.x);
    high = Math.max(high, f.rig.armL.rotation.x);
  }
  return { lean: -f.rig.spine.rotation.x, swing: high - low };
}

test('a sprint leans and drives the arms more than a walk', () => {
  const walk = move(1.6), sprint = move(4.2);
  assert.ok(sprint.lean > walk.lean + 0.12, sprint.lean + ' ' + walk.lean);
  assert.ok(sprint.swing > walk.swing + 0.5, sprint.swing + ' ' + walk.swing);
});
