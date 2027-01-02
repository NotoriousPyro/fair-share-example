/* node --test real-car/test/ — the lawn reads the paving round the view only,
 * and grows none on it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('no grass on paving near or far, and what is far off is not read', () => {
  const RC = { app: { getState: () => 'play' }, sceneryQuality: {}, textures: { grass: () => null },
    models: { grassCabin: { update() {}, cut() {} } } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/world/grass.js', 'utf8'), { window: { RC }, RC, THREE });
  const scene = new THREE.Scene(), root = new THREE.Group();
  scene.add(root);
  /* a road 4 m wide and 2 km long, and a small yard half a kilometre off */
  const paving = (w, d, x, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d, 1, Math.ceil(d / 8)).rotateX(-Math.PI / 2));
    m.position.set(x, 0.02, z);
    root.add(m);
    return m;
  };
  paving(4, 2000, 0, 0);
  const yard = paving(6, 6, 8, 500);
  let read = 0;
  const at = yard.geometry.attributes.position, get = at.getX.bind(at);
  at.getX = i => { read++; return get(i); };
  const grass = RC.worldParts.grass({ root, lawnSurvey: () => null });
  const camera = new THREE.PerspectiveCamera();
  const roots = z => {
    camera.position.set(0, 2, z);
    grass.update(scene, camera);
    const m = root.getObjectByName('lawn-blades');
    return Array.from({ length: m.count }, (_, i) =>
      [m.instanceMatrix.array[i * 16 + 12], m.instanceMatrix.array[i * 16 + 14]]);
  };
  const here = roots(0);
  assert.ok(here.length > 1000, 'grass grows: ' + here.length);
  assert.ok(here.every(([x]) => Math.abs(x) > 2), 'none on the road');
  read = 0;
  const there = roots(500);
  assert.ok(read > 0, 'the yard is read when he gets there');
  assert.ok(there.every(([x, z]) => Math.abs(x) > 2 && !(Math.abs(x - 8) < 3 && Math.abs(z - 500) < 3)));
  for (let z = -900; z <= 900; z += 30) roots(z);
  assert.deepStrictEqual(roots(0), here, 'the same lawn when he comes back');
});
