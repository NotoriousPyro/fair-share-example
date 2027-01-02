/* node --test real-car/test/ — what stands still is not worked out again, and
 * whatever moves, however it is moved, is where the engine would have it. */
'use strict';
const test = require('./helpers/test.js');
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

test('a level of detail that is not shown rests, and is where it belongs when shown', () => {
  const scene = new THREE.Scene(), building = new THREE.LOD(), camera = new THREE.PerspectiveCamera();
  const near = new THREE.Group(), far = new THREE.Group(), door = new THREE.Object3D();
  near.add(door);
  building.addLevel(near, 0);
  building.addLevel(far, 100);
  scene.add(building);
  RC.staticTransforms.adopt(scene);
  const draw = z => { camera.position.z = z; camera.updateMatrixWorld(); scene.updateMatrixWorld(); building.update(camera); };
  const where = () => new THREE.Vector3().setFromMatrixPosition(door.matrixWorld).toArray();
  draw(500);
  door.position.x = 2;
  draw(500);
  assert.deepStrictEqual(where(), [0, 0, 0], 'not visited while it is not shown');
  building.position.y = 3;
  draw(500);
  assert.deepStrictEqual(where(), [2, 3, 0], 'a moved building takes it along');
  /* damaged, the hidden level wakes for the damage and then rests between
     mutations: an unchanged tree is not walked again */
  door.position.x = 4;
  RC.buildingDamage = { harmed: b => b === building };
  draw(500);
  assert.deepStrictEqual(where(), [4, 3, 0], 'the damage itself wakes the level');
  door.position.x = 6;
  draw(500);
  draw(500);
  assert.deepStrictEqual(where(), [4, 3, 0], 'unchanged, it rests between mutations');
  /* an immediate query is correct through the damage all the same */
  door.updateWorldMatrix(true, false);
  assert.deepStrictEqual(where(), [6, 3, 0], 'asked at once, it is where it was put');
  door.position.x = 7;
  draw(500);
  assert.deepStrictEqual(where(), [6, 3, 0], 'still resting until something moves');
  /* a mutation of the building wakes the level again */
  building.userData.damageStamp = 1;
  draw(500);
  assert.deepStrictEqual(where(), [7, 3, 0], 'a moved damage stamp wakes it');
  delete RC.buildingDamage;
  door.position.x = 5;
  draw(10);
  assert.deepStrictEqual(where(), [5, 3, 0], 'brought up to date as it is shown');
});
