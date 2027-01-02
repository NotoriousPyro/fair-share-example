/* node --test real-car/test/*.test.js — the chase camera stays on his side of
 * a wall that is one large mesh, also after the wall has broken open. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

/* the camera in a scene with one wall behind the car, made of `materials` */
function behind(materials) {
  const context = { RC: {}, innerWidth: 960, innerHeight: 540, addEventListener() {},
    matchMedia: () => ({ matches: false }), performance: { now: () => 0 },
    document: { addEventListener() {} } };
  context.window = context.self = context;
  vm.createContext(context);
  const run = f => loadScript.run(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), context);
  run('vendor/three.min.js');
  run('data/tuning.js');
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { onResize() {}, scene };
  RC.player = { state: { mode: 'driving' } };
  run('camera.js');
  RC.camera.init();
  /* he looks along -z, so the camera is behind at +z */
  const geometry = new THREE.PlaneGeometry(20, 20, 40, 40).toNonIndexed();
  const plain = () => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  let material = plain();
  if (materials > 1) {
    material = [];
    const share = geometry.attributes.position.count / materials;
    for (let i = 0; i < materials; i++) {
      material.push(plain());
      geometry.addGroup(i * share, share, i);
    }
  }
  const wall = new THREE.Mesh(geometry, material);
  wall.position.set(0, 0, 3);
  scene.add(wall);
  scene.updateMatrixWorld(true);
  const pos = new THREE.Vector3();
  const look = () => {
    RC.camera.snap({ pos, heading: 0, speed: 0 });
    return RC.camera.camera.position.z;
  };
  return { wall, look, RC, THREE };
}

test('a large wall behind the car brings the camera in until it is gone', () => {
  const { wall, look } = behind(1);
  assert.ok(look() < 3, 'in front of the wall');
  wall.geometry.translate(40, 0, 0);          /* the same mesh, its corners moved */
  assert.ok(look() > 4, 'back at the chase distance');
});

test('a wall of several materials is searched a few triangles at a time', () => {
  const { wall, look } = behind(2);
  let most = 0;
  const cast = wall.raycast;
  wall.raycast = function (ray, hits) {
    most = Math.max(most, Math.min(wall.geometry.drawRange.count, wall.geometry.attributes.position.count));
    cast.call(this, ray, hits);
  };
  assert.ok(look() < 3, 'in front of the wall');
  assert.ok(most > 0 && most <= 96, most + ' corners at once');
});

test('triangles past the end of the sight ray are not searched', () => {
  const { wall, look } = behind(1);
  wall.geometry.translate(0, 0, 12);        /* origin by the car, corners beyond the camera */
  let searched = 0;
  wall.raycast = () => { searched++; };
  look();
  assert.strictEqual(searched, 0);
});

test('a scaled wall still stops the camera', () => {
  for (const scale of [0.1, 10]) {
    const { wall, look } = behind(1);
    wall.geometry.scale(1 / scale, 1 / scale, 1 / scale);
    wall.scale.setScalar(scale);
    wall.updateMatrixWorld(true);
    assert.ok(look() < 3, 'in front of a wall scaled ' + scale);
  }
});

test('another\'s ray, as a patrol\'s sight, meets what the stock test meets', () => {
  const { wall, RC, THREE } = behind(2);
  const ray = new THREE.Raycaster(new THREE.Vector3(1.1, 0.3, 10), new THREE.Vector3(0, 0, -1));
  const seen = hits => hits.map(h => [h.distance, h.faceIndex, h.face.materialIndex]);
  const stock = seen(ray.intersectObjects([wall], false));
  assert.ok(stock.length, 'the wall is in the way');
  assert.deepStrictEqual(seen(RC.camera.meshHits([wall], ray)), stock);
  ray.far = 5;                                   /* short of the wall at 7 m */
  assert.strictEqual(RC.camera.meshHits([wall], ray).length, 0);
});
