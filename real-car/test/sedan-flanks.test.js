'use strict';
/* The player's car must not look dented before anything has hit it: its
 * flanks' normals are faired, and the rest of the body keeps its own. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = { RC: {} };
vm.createContext(Object.assign(window, { window }));
for (const name of ['vendor/three.min', 'models/starter-body', 'models/starter-detail', 'models/sedan']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), window);
}

test('waves along a door are ironed out, and the bonnet is left as it was', () => {
  const points = [], normals = [];
  for (const side of [-1, 1]) {
    for (let y = -0.4; y <= 0.1; y += 0.1) {
      for (let z = -1.5; z <= 1.5; z += 0.1) {
        const ny = y * 0.4 + 0.25 * Math.sin(z * 23 + y * 31), nz = 0.25 * Math.sin(z * 17 - y * 29);
        points.push([side * 0.85, y, z]);
        normals.push([side * Math.sqrt(1 - ny * ny - nz * nz), ny, nz]);
      }
    }
  }
  points.push([0.1, 0.2, -1.4]);
  normals.push([0.05, 0.99, -0.13]);
  const out = window.RC.models.sedan.fairFlanks(points, normals);
  const wave = list => {
    let most = 0;
    for (let i = 1; i < points.length - 1; i++) {
      if (points[i][1] === points[i - 1][1] && points[i][0] === points[i - 1][0]) {
        most = Math.max(most, Math.abs(list[i][1] - list[i - 1][1]), Math.abs(list[i][2] - list[i - 1][2]));
      }
    }
    return most;
  };
  assert.ok(wave(normals) > 0.3);
  assert.ok(wave(out) < 0.06, 'still wavy: ' + wave(out));
  assert.deepStrictEqual(out[out.length - 1], normals[normals.length - 1]);
});
