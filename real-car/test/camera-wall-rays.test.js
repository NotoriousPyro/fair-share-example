/* node --test real-car/test/*.test.js — the chase camera stays on his side of
 * a wall that is one large mesh, also after the wall has broken open. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

test('a large wall behind the car brings the camera in until it is gone', () => {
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
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(20, 20, 40, 40).toNonIndexed(),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  wall.position.set(0, 0, 3);
  scene.add(wall);
  scene.updateMatrixWorld(true);
  const pos = new THREE.Vector3();
  const look = () => {
    RC.camera.snap({ pos, heading: 0, speed: 0 });
    return RC.camera.camera.position.z;
  };
  assert.ok(look() < 3, 'in front of the wall');
  wall.geometry.translate(40, 0, 0);          /* the same mesh, its corners moved */
  assert.ok(look() > 4, 'back at the chase distance');
});
