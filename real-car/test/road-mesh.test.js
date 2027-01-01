/* node --test real-car/test/ — the shaped road can be seen: its top, its
 * shoulders and its embankment face up, its sides face out. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const window = { RC: {} };
window.window = window;
const context = vm.createContext(Object.assign(window, { THREE }));
for (const name of ['data/map-graph', 'world/road-profile', 'world/road-mesh']) {
  vm.runInContext(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
}
const RC = window.RC;
RC.roadProfile.init(RC.data.graph);

function faces(mesh) {
  const p = mesh.geometry.attributes.position, i = mesh.geometry.index.array, out = [];
  for (let k = 0; k < i.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map(n => new THREE.Vector3().fromBufferAttribute(p, i[k + n]));
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    if (normal.length() > 1e-6) out.push({ normal: normal.normalize(), mid: a.add(b).add(c).divideScalar(3) });
  }
  return out;
}

test('a crested country road faces up and out, from either end', () => {
  const s = RC.roadProfile.segments.find(seg => seg.bumpA > 0), m = new THREE.MeshBasicMaterial();
  const [a, b] = s.edge;
  for (const [ax, az, bx, bz, from, to] of [[s.ax, s.az, s.bx, s.bz, a, b], [s.bx, s.bz, s.ax, s.az, b, a]]) {
    const aside = f => (f.mid.x - s.ax) * s.nx + (f.mid.z - s.az) * s.nz;
    for (const f of faces(RC.roadMesh.surfaceRibbon(ax, az, bx, bz, s.cls, s.width, m, from, to))) {
      if (Math.abs(f.normal.y) > 0.5) assert.ok(f.normal.y > 0, 'road faces down');
      else assert.ok((f.normal.x * s.nx + f.normal.z * s.nz) * aside(f) > 0, 'side faces inward');
    }
    for (const side of [1, -1]) {
      faces(RC.roadMesh.profileStrip(ax, az, bx, bz, 1, side * (s.halfW + 0.5), m, from, to, 0.02))
        .concat(faces(RC.roadMesh.vergeSkirt(ax, az, bx, bz, s.cls, s.width, m, from, to, side)))
        .forEach(f => assert.ok(f.normal.y > 0, 'shoulder or embankment faces down'));
    }
  }
});
