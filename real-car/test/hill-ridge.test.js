/* node --test real-car/test/*.test.js — the perimeter hills are one
 * hillside: no hidden gap lies behind a crest, straight or round a corner. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const context = { console, THREE };
context.window = context;
vm.createContext(context);
for (const file of ['backdrop.js', 'hill-corners.js']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', file), 'utf8'), context);
}

/* the height a foot meets at (x, z): the highest surface under a ray */
function heightAt(mesh, x, z) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0));
  const hits = ray.intersectObject(mesh, false);
  return hits.length ? hits[0].point.y : 0;
}

/* Walks from the front crest to the back one along each line and wants the
   ground never lower than the lower of the two crests it lies between. */
function assertNoGap(ridge, crests, point) {
  ridge.updateMatrixWorld(true);
  for (const level of ridge.levels) {
    level.object.traverse((mesh) => {
      if (!mesh.isMesh) return;
      for (let along = -0.45; along <= 0.45; along += 0.05) {
        const h = crests.map((z) => heightAt(mesh, ...point(along, z)));
        for (let c = 1; c < crests.length; c++) {
          const low = Math.min(h[c - 1], h[c]);
          assert.ok(low > 0, 'a crest stands here');
          for (let t = 0.1; t < 1; t += 0.1) {
            const z = crests[c - 1] + (crests[c] - crests[c - 1]) * t;
            const y = heightAt(mesh, ...point(along, z));
            assert.ok(y > low - 0.05, 'gap of ' + (low - y).toFixed(2) + ' m at ' + along.toFixed(2));
          }
        }
      }
    });
  }
}

/* the crest lines of a straight ridge: where its raised vertices lie */
function crestLines(ridge) {
  const p = ridge.levels[0].object.getObjectByProperty('isMesh', true).geometry.attributes.position;
  const lines = new Set();
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.01) lines.add(+p.getZ(i).toFixed(3));
  return [...lines].sort((a, b) => b - a);
}

const LENGTH = 140;
const straight = context.RC.models.backdrop.hillRidge(LENGTH, 12);
const crests = crestLines(straight);

test('no gap lies between the crests of a ridge', () => {
  assert.strictEqual(crests.length, 3);
  assertNoGap(straight, crests, (along, z) => [along * LENGTH, z]);
});

test('no gap lies between the crests round a corner', () => {
  const bend = context.RC.models.hillCorners.corner(1, 1);
  /* the bend turns a quarter circle of 25 m about the corner at 560 */
  assertNoGap(bend, crests, (along, z) => {
    const angle = (along + 0.5) * Math.PI / 2;
    return [560 + (25 + z) * Math.cos(angle), 560 + (25 + z) * Math.sin(angle)];
  });
});
