/* node --test real-car/test/ — a falling wall comes down in pieces. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('the cut wall breaks into pieces from where it was, windows stay holes, a restart clears them', () => {
  const RC = { core: { scene: new THREE.Scene() }, car: { state: { pos: new THREE.Vector3() } } };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/fractured-wall.js', 'utf8'),
    { window, RC, THREE, performance });
  const wall = RC.models.fracturedWall;
  const body = new THREE.Group();
  body.userData.size = { x: 8, z: 6 };
  /* the front above the ground floor, as two piers with a window between */
  const group = new THREE.Group(), paint = new THREE.MeshStandardMaterial();
  const piers = [-3, 3].map(x => {
    const geo = new THREE.PlaneGeometry(2, 3).translate(x, 3.5, 3);
    const mesh = new THREE.Mesh(geo, paint);
    group.add(mesh);
    return mesh;
  });
  const made = wall.shatter(body, group, 2, false);
  assert.ok(made > 50 && made <= 700);
  assert.ok(piers.every(m => m.geometry.index.count === 0), 'the sheet is gone');
  const batch = RC.core.scene.children[0], m = new THREE.Matrix4(), at = new THREE.Vector3();
  for (let i = 0; i < batch.count; i++) {
    batch.getMatrixAt(i, m);
    at.setFromMatrixPosition(m);
    assert.ok(Math.abs(at.x) > 1.99 && at.y >= 2 && at.y <= 5 && Math.abs(at.z - 3) < 0.2);
  }
  wall.update(3);
  wall.update(3);
  batch.getMatrixAt(0, m);
  assert.ok(at.setFromMatrixPosition(m).y < 1, 'they have fallen');
  wall.clear();
  assert.strictEqual(RC.core.scene.children.length, 0);
});
