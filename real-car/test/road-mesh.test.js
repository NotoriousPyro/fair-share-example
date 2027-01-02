/* node --test real-car/test/ — the shaped road can be seen: its top, its
 * shoulders and the land under it face up, its sides face out. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const window = { RC: {} };
window.window = window;
const context = vm.createContext(Object.assign(window, { THREE }));
for (const name of ['data/map-graph', 'world/road-profile', 'world/road-mesh']) {
  loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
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

test('a dipping country road faces up and out, from either end', () => {
  const s = RC.roadProfile.segments.find(seg => seg.cls === 'country' && seg.bumpA < 0), m = new THREE.MeshBasicMaterial();
  const [a, b] = s.edge;
  for (const [ax, az, bx, bz, from, to] of [[s.ax, s.az, s.bx, s.bz, a, b], [s.bx, s.bz, s.ax, s.az, b, a]]) {
    const aside = f => (f.mid.x - s.ax) * s.nx + (f.mid.z - s.az) * s.nz;
    for (const f of faces(RC.roadMesh.surfaceRibbon(ax, az, bx, bz, s.cls, s.width, m, from, to))) {
      if (Math.abs(f.normal.y) > 0.5) assert.ok(f.normal.y > 0, 'road faces down');
      else assert.ok((f.normal.x * s.nx + f.normal.z * s.nz) * aside(f) > 0, 'side faces inward');
    }
    for (const side of [1, -1]) {
      faces(RC.roadMesh.profileStrip(ax, az, bx, bz, 1, side * (s.halfW + 0.5), m, from, to, 0.02))
        .forEach(f => assert.ok(f.normal.y > 0, 'shoulder faces down'));
    }
  }
});

test('a piece of a shoulder lies at the height of the road beside it', () => {
  const P = RC.roadProfile, m = new THREE.MeshBasicMaterial();
  const s = P.segments.find(seg => seg.cls === 'country' && seg.bumpA !== 0);
  const along = d => [s.ax + s.ux * d, s.az + s.uz * d];
  for (const [from, to] of [[0.2, 0.4], [0.4, 0.2], [0.3, 1]]) {
    const strip = RC.roadMesh.profileStrip(...along(s.len * from), ...along(s.len * to), 1,
      s.halfW + 0.5, m, ...s.edge, 0);
    const p = strip.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const d = (p.getX(i) - s.ax) * s.ux + (p.getZ(i) - s.az) * s.uz;
      assert.ok(Math.abs(p.getY(i) - P.centerHeight(s, d)) < 1e-4, `at ${d.toFixed(1)} m`);
    }
  }
});

test('the ground follows the slopes, and long things on it are cut and bent', () => {
  const P = RC.roadProfile;
  const s = P.segments.find(seg => seg.cls === 'street' && seg.bumpA > 0);
  const ground = RC.roadMesh.terrain(4800, 128), p = ground.attributes.position;
  let off = 0, high = 0;
  for (let i = 0; i < p.count; i++) {
    const h = P.groundAt(p.getX(i), -p.getY(i));
    off = Math.max(off, Math.abs(p.getZ(i) - h));
    high = Math.max(high, p.getZ(i));
  }
  assert.ok(off < 0.01 && high > 0.3, off + ' ' + high);

  const world = new THREE.Group();
  const kerb = new THREE.Mesh(new THREE.BoxGeometry(s.len, 0.15, 3), new THREE.MeshBasicMaterial());
  kerb.position.set((s.ax + s.bx) / 2, 0.075, (s.az + s.bz) / 2);
  kerb.rotation.y = Math.atan2(-s.uz, s.ux);
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2, 0.2), new THREE.MeshBasicMaterial());
  sign.position.set(kerb.position.x, 1, kerb.position.z);
  world.add(kerb, sign);
  RC.roadMesh.drape(world);
  assert.ok(Math.abs(sign.position.y - 1 - s.bumpA) < 1e-6, 'moved');
  const box = new THREE.Box3().setFromObject(kerb);
  assert.ok(Math.abs(box.max.y - 0.15 - s.bumpA) < 0.02 && Math.abs(box.min.y) < 0.001, 'bent');
});
