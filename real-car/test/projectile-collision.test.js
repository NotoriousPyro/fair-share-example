/* What a thrown thing meets: the same contact as three's own ray cast, without
 * testing the whole town for it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const context = vm.createContext({ console, performance });
context.window = context.self = context;
['vendor/three.min', 'projectile-collision'].forEach(name =>
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), context));
const { THREE, RC } = context;

const ray = (from, dir, far) => new THREE.Raycaster(new THREE.Vector3(...from),
  new THREE.Vector3(...dir).normalize(), 0, far);
const every = () => 'test';

/* a street: ground of many triangles, a thin fence, and far off a row of
   houses that count how often they are asked */
function street() {
  const scene = new THREE.Scene(), look = new THREE.MeshBasicMaterial();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 200, 200).rotateX(-Math.PI / 2), look);
  const fence = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.2, 6).translate(3, 0.6, 0), look);
  const town = new THREE.Group();
  let asked = 0;
  for (let i = 0; i < 500; i++) {
    const house = new THREE.Mesh(new THREE.BoxGeometry(6, 6, 6), look);
    house.position.set(40 + (i % 25) * 10, 3, 40 + Math.floor(i / 25) * 10);
    house.raycast = function (r, hits) { asked++; THREE.Mesh.prototype.raycast.call(this, r, hits); };
    town.add(house);
  }
  scene.add(ground, fence, town);
  scene.updateMatrixWorld(true);
  return { scene, ground, fence, town, asked: () => asked };
}

test('it meets what three would meet, thin things and large meshes alike', () => {
  const s = street();
  for (const cast of [ray([2.8, 0.8, 1], [1, 0, 0], 0.4), ray([17.3, 0.2, -8.7], [0.3, -1, 0.1], 0.4),
    ray([2.9, 0.15, 0], [1, -1, 0], 0.4), ray([0, 5, 0], [1, 0, 0], 0.4)]) {
    const hit = RC.projectileCollision.first(s.scene, cast, every);
    const truth = cast.intersectObjects(s.scene.children, true)[0];
    assert.strictEqual(hit && hit.object, truth && truth.object);
    if (!truth) continue;
    assert.ok(Math.abs(hit.distance - truth.distance) < 1e-6);
    assert.ok(hit.face.normal.distanceTo(truth.face.normal) < 1e-6);
  }
});

test('a step asks only what is near it, and of a large mesh only a few triangles', () => {
  const s = street(), cast = ray([0, 0.1, 0], [0, -1, 0], 0.3);
  const cut = THREE.Ray.prototype.intersectTriangle;
  let triangles = 0;
  THREE.Ray.prototype.intersectTriangle = function () { triangles++; return cut.apply(this, arguments); };
  try {
    assert.strictEqual(RC.projectileCollision.first(s.scene, cast, every).object, s.ground);
  } finally {
    THREE.Ray.prototype.intersectTriangle = cut;
  }
  assert.strictEqual(s.asked(), 0, 'no house 50 m off');
  assert.ok(triangles < 100, triangles + ' of 80000 triangles');
});

test('what is ruled out is not met, and what is built later is', () => {
  const s = street(), through = ray([2.8, 0.8, 0], [1, 0, 0], 0.4);
  assert.strictEqual(RC.projectileCollision.first(s.scene, through,
    o => o === s.fence ? 'skip' : 'test'), undefined);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3, 3), s.fence.material);
  wall.position.set(45, 1.5, -45);
  const at = ray([44.7, 1, -45], [1, 0, 0], 0.4);
  assert.strictEqual(RC.projectileCollision.first(s.scene, at, every), undefined);
  s.town.add(wall);
  wall.updateMatrixWorld();
  assert.strictEqual(RC.projectileCollision.first(s.scene, at, every).object, wall);
});

test('a skinned figure is posed only for a step that reaches its bones', () => {
  const scene = new THREE.Scene(), bone = new THREE.Bone();
  const geo = new THREE.BoxGeometry(1, 2, 1).translate(0, 1, 0), n = geo.attributes.position.count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  const weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) weights[i * 4] = 1;
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const figure = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  figure.add(bone);
  figure.bind(new THREE.Skeleton([bone]));
  let posed = 0;
  figure.raycast = function (r, hits) { posed++; THREE.SkinnedMesh.prototype.raycast.call(this, r, hits); };
  scene.add(figure);
  scene.updateMatrixWorld(true);
  RC.projectileCollision.first(scene, ray([9, 0.2, 0], [1, 0, 0], 0.4), every);
  assert.strictEqual(posed, 0);
  assert.strictEqual(RC.projectileCollision.first(scene, ray([-0.7, 0.2, 0], [1, 0, 0], 0.4), every).object, figure);
});

test('a bullet\u2019s long way meets the same, and asks few triangles and no far houses', () => {
  const s = street();
  for (const cast of [ray([-190, 40, -170], [1, -0.21, 0.9], Infinity), ray([2, 0.9, -1], [1, 0, 0.5], Infinity),
    ray([-150, 0.5, 3], [1, 0, -0.01], Infinity)]) {
    const hit = RC.projectileCollision.first(s.scene, cast, every);
    const truth = cast.intersectObjects(s.scene.children, true)[0];
    assert.strictEqual(hit && hit.object, truth && truth.object);
    assert.ok(!truth || Math.abs(hit.distance - truth.distance) < 1e-6);
  }
  const before = s.asked(), cut = THREE.Ray.prototype.intersectTriangle;
  let triangles = 0;
  THREE.Ray.prototype.intersectTriangle = function () { triangles++; return cut.apply(this, arguments); };
  try {
    RC.projectileCollision.first(s.scene, ray([-190, 40, -170], [1, -0.21, 0.9], Infinity), every);
  } finally {
    THREE.Ray.prototype.intersectTriangle = cut;
  }
  assert.ok(triangles < 2000, triangles + ' triangles');      /* the ground has 80 000 */
  assert.strictEqual(s.asked(), before);
});

test('a line goes on past what it is told to pass through', () => {
  const s = street(), cast = ray([0, 0.6, 0], [1, -0.1, 0], 20);
  assert.strictEqual(RC.projectileCollision.first(s.scene, cast, every).object, s.fence);
  const hit = RC.projectileCollision.first(s.scene, cast, every, h => h.object === s.fence);
  assert.strictEqual(hit.object, s.ground);
});

test('a large mesh that has opted out of rays stops nothing', () => {
  const s = street(), cast = ray([0, 0.6, 0], [1, -0.1, 0], 20);
  s.ground.raycast = function () {};
  assert.ok(!RC.projectileCollision.first(s.scene, cast, every, h => h.object === s.fence));
});
