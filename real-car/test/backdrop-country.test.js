/* node --test real-car/test/*.test.js — the outer country's ground query
 * stands on the same rows and roll as its rendered mesh, and its inner
 * boundary is the range's outer row vertex for vertex, so the join between
 * the two meshes is seamless. */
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

test('the country ground query is flat inside the boundary and beyond its last row', () => {
  const B = backdrop();
  assert.strictEqual(B.countryHeight(0, 0), 0, 'the middle of the map is flat');
  assert.strictEqual(B.countryHeight(500, 500), 0, 'inside the boundary');
  assert.strictEqual(B.countryHeight(1089, 0), 0, 'just inside the shared boundary');
  assert.strictEqual(B.countryHeight(1090, 0), 0, 'the boundary row lies on the range outer row');
  assert.strictEqual(B.countryHeight(2900, 0), 0, 'the last row is the edge');
  assert.strictEqual(B.countryHeight(2600, 2600), 0, 'beyond the last row in the corner');
});

test('the country inner boundary is the range outer row, vertex for vertex', () => {
  const B = backdrop();
  const range = B.range(), country = B.country();
  const rp = range.geometry.getAttribute('position'), cp = country.geometry.getAttribute('position');
  /* the range's last row: (RANGE_ROWS.length - 1) * RANGE_BETWEEN + 1 rows
     of RANGE_STEPS vertices; the country's first row is its only row at y=0 */
  const steps = 512, rangeRows = 33;
  const base = (rangeRows - 1) * steps;
  const countryEdge = new Set();
  for (let i = 0; i < cp.count; i++) {
    if (cp.getY(i) === 0) {
      countryEdge.add(cp.getX(i) + ',' + cp.getY(i) + ',' + cp.getZ(i));
    }
  }
  assert.strictEqual(countryEdge.size, steps, 'one boundary vertex per angle step');
  for (let i = 0; i < steps; i++) {
    const key = rp.getX(base + i) + ',' + rp.getY(base + i) + ',' + rp.getZ(base + i);
    assert.ok(countryEdge.has(key), 'boundary vertex ' + i + ' matches the range outer row');
  }
});

test('the country ground query matches the rendered mesh on its rows', () => {
  const B = backdrop();
  const mesh = B.country();
  let worst = 0, checked = 0;
  for (let a = 0; a < 64; a++) {
    const ang = a * 2 * Math.PI / 64;
    for (let r = 1100; r <= 2890; r += 90) {
      const p = at(ang, r);
      const m = meshHeight(mesh, p[0], p[1]);
      if (m === null) continue;
      const q = B.countryHeight(p[0], p[1]);
      worst = Math.max(worst, Math.abs(q - m));
      checked++;
    }
  }
  assert.ok(checked > 100, 'samples hit the mesh: ' + checked);
  assert.ok(worst < 1.0, 'ground query within 1 m of the drawn ground, worst ' + worst.toFixed(2));
});

test('the country rolls low behind the range crests', () => {
  const B = backdrop();
  const mesh = B.country();
  const pos = mesh.geometry.getAttribute('position');
  let highest = 0, lowest = Infinity;
  for (let i = 0; i < pos.count; i++) {
    highest = Math.max(highest, pos.getY(i));
    if (pos.getY(i) > 0) lowest = Math.min(lowest, pos.getY(i));
  }
  assert.ok(highest > 2, 'the country rolls, highest ' + highest.toFixed(1));
  assert.ok(highest < 20, 'far below the 70 m range crest, highest ' + highest.toFixed(1));
  assert.ok(lowest > 1, 'every row but the boundary stays clear of the ground plane, lowest ' + lowest.toFixed(2));
});

test('the country is one mesh named for the snow', () => {
  const B = backdrop();
  const mesh = B.country();
  assert.ok(mesh.isMesh, 'one mesh, not a group');
  assert.strictEqual(mesh.name, 'outer-country');
});
