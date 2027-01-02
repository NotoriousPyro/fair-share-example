/* node --test real-car/test/ — flat out he leans into it and drives his arms. */
'use strict';
const test = require('./helpers/test.js');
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

test('the lowered pistol arm swings with the walk, the raised one is held still', () => {
  const window = { RC: {}, addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/player.js', 'utf8'),
    { window, RC: window.RC, THREE });
  window.RC.models = { characters: { reachGrip() {} } };
  function arm(swing, elbow, blend) {
    const { rig } = figure();
    rig.palmR = new THREE.Vector3();
    rig.grip = () => {};
    rig.armR.rotation.x = swing;
    rig.elbowR.rotation.x = elbow;
    const gun = new THREE.Object3D();
    window.RC.player.holdPistol(rig, gun, { scale: { x: 1 } }, blend, new THREE.Quaternion(), 0, 0);
    return [rig.armR.rotation.x, rig.elbowR.rotation.x];
  }
  const back = arm(-0.5, 0.2, 0), forward = arm(0.5, 1.4, 0);
  assert.ok(forward[0] - back[0] > 0.6, 'the arm swings');
  assert.ok(forward[1] - back[1] > 0.6, 'the elbow bends');
  assert.ok(Math.abs(arm(-0.5, 0.2, 1)[1] - arm(0.5, 1.4, 1)[1]) < 1e-9, 'held still');
});

test('the shoulders go into a turn first, and the knees give on pulling up', () => {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/gait.js', 'utf8'),
    { window, RC: window.RC, THREE });
  const f = figure(), walk = window.RC.gait.make(f.rig, f.root);
  let z = 0, yaw = 0;
  for (let i = 0; i < 90; i++) walk.step(1 / 60, 0, 0, z -= 4 / 60, yaw);
  for (let i = 0; i < 14; i++) walk.step(1 / 60, 0, 0, z, yaw += 0.1);
  assert.ok(f.rig.spine.rotation.y > 0.2, 'left turn: ' + f.rig.spine.rotation.y);
  walk.rest();
  for (let i = 0; i < 90; i++) walk.step(1 / 60, 0, 0, z -= 4 / 60, 0);
  const running = f.rig.spine.position.y;
  let lowest = running;
  for (let i = 0; i < 20; i++) {
    walk.step(1 / 60, 0, 0, z, 0);
    lowest = Math.min(lowest, f.rig.spine.position.y);
  }
  assert.ok(lowest < running - 0.02, lowest + ' ' + running);
});
