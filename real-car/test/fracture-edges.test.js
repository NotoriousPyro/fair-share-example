'use strict';
/* A standing wall shows its thickness where a piece has gone, and only there
 * (js/models/fracture-edges.js). */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const context = { THREE, RC: {} };
context.window = context;
vm.createContext(context);
loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models/fracture-edges.js'), 'utf8'), context);
const edges = context.RC.models.fractureEdges;

/* a wall facing +z, one metre square to a sheet */
function wall(columns) {
  const points = [];
  for (const x of columns) {
    for (const y of [0, 1]) {
      points.push(x, y, 0, x + 1, y, 0, x + 1, y + 1, 0, x, y, 0, x + 1, y + 1, 0, x, y + 1, 0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

test('the torn side gets depth behind it, facing the gap', () => {
  const made = edges.between(wall([0, 1, 2]), wall([0, 1]), false);
  const box = new THREE.Box3().setFromBufferAttribute(made.attributes.position);
  assert.deepStrictEqual([box.min.x, box.max.x], [2, 2], 'along the break alone');
  assert.deepStrictEqual([box.min.y, box.max.y, box.max.z], [0, 2, 0]);
  assert.ok(box.min.z < -0.15 && box.min.z > -0.25, 'as thick as masonry');
  const at = made.attributes.position;
  for (let i = 0; i < at.count; i += 3) {
    const tri = new THREE.Triangle(...[0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(at, i + k)));
    assert.ok(tri.getNormal(new THREE.Vector3()).x > 0.9, 'wound toward the gap');
  }
  assert.strictEqual(edges.between(wall([0, 1]), wall([0, 1]), false), null, 'a whole wall has none');
});
