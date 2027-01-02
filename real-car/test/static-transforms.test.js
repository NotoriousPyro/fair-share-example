/* node --test real-car/test/ — what stands still is not worked out again, and
 * whatever moves, however it is moved, is where the engine would have it. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const RC = {};
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/world/static-transforms.js', 'utf8'),
  { window: { RC }, RC, THREE });

function town() {
  const scene = new THREE.Scene(), world = new THREE.Group(), house = new THREE.Group(), door = new THREE.Group();
  const leaf = new THREE.Object3D();
  house.position.set(10, 0, 0);
  leaf.position.set(1, 0, 0);
  door.add(leaf);
  house.add(door);
  world.add(house);
  scene.add(world);
  RC.staticTransforms.adopt(scene);
  scene.updateMatrixWorld();
  return { scene, world, house, door, leaf };
}

function at(scene, object) {
  scene.updateMatrixWorld();
  return new THREE.Vector3().setFromMatrixPosition(object.matrixWorld).toArray().map(v => Math.round(v * 100) / 100 + 0);
}

test('nothing moved, nothing is worked out', () => {
  const t = town();
  let sums = 0;
  const multiply = THREE.Matrix4.prototype.multiplyMatrices, compose = THREE.Matrix4.prototype.compose;
  THREE.Matrix4.prototype.multiplyMatrices = function (a, b) { sums++; return multiply.call(this, a, b); };
  THREE.Matrix4.prototype.compose = function (p, q, s) { sums++; return compose.call(this, p, q, s); };
  try {
    t.scene.updateMatrixWorld();
    assert.strictEqual(sums, 0);
  } finally {
    THREE.Matrix4.prototype.multiplyMatrices = multiply;
    THREE.Matrix4.prototype.compose = compose;
  }
});

test('a swung door, a moved house and a grown wall are where they were put', () => {
  const t = town();
  t.door.rotation.y = Math.PI / 2;
  assert.deepStrictEqual(at(t.scene, t.leaf), [10, 0, -1]);
  t.house.position.x = 20;
  assert.deepStrictEqual(at(t.scene, t.leaf), [20, 0, -1]);
  t.door.scale.x = 3;
  assert.deepStrictEqual(at(t.scene, t.leaf), [20, 0, -3]);
});

test('put under another parent, or back after it moved, it follows', () => {
  const t = town(), cart = new THREE.Group();
  cart.position.set(0, 5, 0);
  t.world.add(cart);
  cart.add(t.door);
  assert.deepStrictEqual(at(t.scene, t.leaf), [1, 5, 0]);
  cart.remove(t.door);
  cart.position.y = 7;
  t.scene.updateMatrixWorld();
  cart.add(t.door);
  assert.deepStrictEqual(at(t.scene, t.leaf), [1, 7, 0]);
});

test('what is built later is taken in, and one with sums of its own keeps them', () => {
  const t = town(), hands = new THREE.Group();
  let turns = 0;
  hands.updateMatrix = function () { turns++; THREE.Object3D.prototype.updateMatrix.call(this); };
  const late = new THREE.Group();
  late.add(hands);
  t.house.add(late);
  t.scene.updateMatrixWorld();
  t.scene.updateMatrixWorld();
  assert.ok(late.poseKnown, 'taken in');
  assert.strictEqual(hands.poseKnown, null);
  assert.strictEqual(turns, 2);
});
