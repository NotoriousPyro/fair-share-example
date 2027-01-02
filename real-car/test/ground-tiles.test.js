/* node --test — the ground is drawn in tiles, so what lies behind the camera
 * is not submitted; together they are the same ground. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const window = { RC: {} };
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/world/road-mesh.js', 'utf8'),
  { window, RC: window.RC, THREE });

test('a tiled mesh keeps every triangle and culls the tiles out of view', () => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 8, 8), new THREE.MeshBasicMaterial());
  mesh.receiveShadow = true;
  const all = Array.from(mesh.geometry.index.array);
  const position = mesh.geometry.attributes.position;
  window.RC.roadMesh.tiles(mesh, 200);
  const parts = [mesh, ...mesh.children];
  assert.strictEqual(parts.length, 4);
  const triangles = index => {
    const out = [];
    for (let i = 0; i < index.length; i += 3) out.push(index.slice(i, i + 3).join());
    return out.sort();
  };
  assert.deepStrictEqual(triangles(parts.flatMap(p => Array.from(p.geometry.index.array))), triangles(all));
  parts.forEach(p => {
    assert.strictEqual(p.geometry.attributes.position, position, 'corners are shared');
    assert.strictEqual(p.material, mesh.material);
    assert.ok(p.receiveShadow);
    assert.ok(p.geometry.boundingSphere.radius < 150, 'bounds of its own triangles alone');
  });
});
