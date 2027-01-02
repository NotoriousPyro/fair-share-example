/* node --test real-car/test/*.test.js — the high country's ground query
 * stands on the same slope as its rendered mesh, so a foot or a low
 * flight meets the hill that is drawn instead of passing through it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function backdrop() {
  const context = { console, THREE };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', 'backdrop.js'), 'utf8'), context);
  return context.RC.models.backdrop;
}

/* the rendered height at (x, z): a ray down onto the real mesh */
function meshHeight(mesh, x, z) {
  const rc = new THREE.Raycaster(new THREE.Vector3(x, 300, z), new THREE.Vector3(0, -1, 0), 0, 600);
  const hits = rc.intersectObject(mesh, false);
  return hits.length ? hits[0].point.y : null;
}

/* a point on the ray at `ang` whose superellipse radius is exactly r */
function at(ang, r) {
  const c = Math.cos(ang), n = Math.sin(ang);
  const s = Math.pow(Math.pow(Math.abs(c), 4) + Math.pow(Math.abs(n), 4), 0.25);
  const out = r / s;
  return [c * out, n * out];
}

test('the range ground query is flat inside its first row and beyond its last', () => {
  const B = backdrop();
  assert.strictEqual(B.rangeHeight(0, 0), 0, 'the middle of the map is flat');
  assert.strictEqual(B.rangeHeight(799, 0), 0, 'inside the first row');
  assert.strictEqual(B.rangeHeight(1090, 0), 0, 'the last row lies on the ground');
  assert.strictEqual(B.rangeHeight(1200, 1200), 0, 'beyond the last row');
});

test('the range ground query matches the rendered mesh on its slopes', () => {
  const B = backdrop();
  const mesh = B.range();
  let worst = 0, checked = 0;
  for (let a = 0; a < 64; a++) {
    const ang = a * 2 * Math.PI / 64;
    for (let r = 805; r <= 1085; r += 20) {
      const p = at(ang, r);
      const m = meshHeight(mesh, p[0], p[1]);
      if (m === null) continue;
      const q = B.rangeHeight(p[0], p[1]);
      worst = Math.max(worst, Math.abs(q - m));
      checked++;
    }
  }
  assert.ok(checked > 100, 'samples hit the mesh: ' + checked);
  assert.ok(worst < 1.0, 'ground query within 1 m of the drawn slope, worst ' + worst.toFixed(2));
});

test('the range ground query reaches the high country on the drawn rows', () => {
  const B = backdrop();
  const mesh = B.range();
  /* due east, on the row distances themselves (angle 0 is a mesh step):
     the rows roll up and down, and the query rolls with them */
  let highest = 0;
  for (const x of [835, 870, 900, 935, 975, 1000, 1035]) {
    const m = meshHeight(mesh, x, 0);
    const q = B.rangeHeight(x, 0);
    assert.ok(m !== null, 'the mesh stands at x=' + x);
    assert.ok(Math.abs(q - m) < 0.5, 'x=' + x + ' query ' + q.toFixed(2) + ' mesh ' + m.toFixed(2));
    highest = Math.max(highest, q);
  }
  assert.ok(highest > 40, 'the high country is ground too, highest ' + highest.toFixed(1));
});