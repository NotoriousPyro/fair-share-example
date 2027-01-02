/* node --test real-car/test/ — covers and drains lie on the drawn road
 * and face the people who look at them. */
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
for (const name of ['data/map-graph', 'world/road-profile', 'world/road-mesh', 'models/street-ironwork', 'world/road-details']) {
  loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
}
const RC = window.RC;
RC.roadProfile.init(RC.data.graph);
const built = RC.models.streetIronwork.build({
  graph: RC.data.graph, patchHalf: () => 8, laneOffset: 1.75, marks: [],
  hash: n => Math.abs(Math.sin(n * 12.9898)) % 1
});

test('iron on the road is flush with the asphalt mesh and faces up', () => {
  const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  assert.ok(built.covers.length > 20 && built.inlets.length > 20);
  for (const spot of [built.covers[0], built.inlets[0], built.inlets[built.inlets.length - 1]]) {
    const [a, b] = spot.edge.map(id => RC.data.graph.nodes[id]);
    const s = RC.roadProfile.segmentFor(...spot.edge);
    const road = RC.roadMesh.surfaceRibbon(a.x, a.z, b.x, b.z, s.cls, s.width,
      new THREE.MeshBasicMaterial(), ...spot.edge);
    ray.set(new THREE.Vector3(spot.x, 5, spot.z), down);
    assert.ok(Math.abs(5 - ray.intersectObject(road)[0].distance - spot.y) < 1e-4);
  }
  const p = built.group.children[0].geometry.attributes.normal;
  assert.ok(p.getY(p.count - 1) > 0.9);
});

test('the opening in the kerb faces the carriageway', () => {
  const normal = built.group.children[1].geometry.attributes.normal;
  /* each drain: 48 grate corners, then 24 for its kerb face */
  built.inlets.slice(0, 4).forEach((spot, i) => {
    const s = RC.roadProfile.segmentFor(...spot.edge), k = i * 72 + 48;
    assert.ok((normal.getX(k) * s.nx + normal.getZ(k) * s.nz) * spot.side < -0.9);
    assert.ok(normal.getY(i * 72) > 0.9);
  });
});

test('gullies stand at the bottom of each dip and the feet of each hump', () => {
  const P = RC.roadProfile;
  for (const e of RC.data.graph.edges) {
    const s = P.segmentFor(e.a, e.b);
    if (e.class !== 'country' || !s || s.bumpA >= 0) continue;
    const here = built.inlets.filter(i => String(i.edge) === String(s.edge));
    assert.equal(here.length, 2);
    for (const i of here) {
      assert.ok(i.low && !i.kerb && !i.fall && Math.abs(i.y - P.centerHeight(s, s.len / 2)) < 0.05);
    }
  }
  const feet = built.inlets.filter(i => i.low && i.fall);
  assert.ok(feet.length > 0);
  for (const i of feet) {
    /* water running the way `fall` says goes down */
    assert.ok(P.heightAt(i.x + i.fall.x, i.z + i.fall.z) < P.heightAt(i.x - i.fall.x, i.z - i.fall.z));
  }
});

test('repairs lie on the asphalt beside their manhole, inside one lane', () => {
  const marks = [{ x: built.covers[0].x, z: built.covers[0].z }];
  const made = RC.roadDetails.build({ covers: built.covers, marks: marks,
    hash: n => Math.abs(Math.sin(n * 78.233)) % 1 });
  assert.ok(made.cuts.length > 5);
  for (const cut of made.cuts) {
    const s = RC.roadProfile.segmentFor(...cut.edge);
    assert.ok(cut.lat0 * cut.lat1 > 0, 'clear of the centre line');
    assert.ok(Math.max(Math.abs(cut.lat0), Math.abs(cut.lat1)) < s.halfW - 0.5, 'clear of the edge line');
  }
  const pos = made.mesh.geometry.attributes.position, normal = made.mesh.geometry.attributes.normal;
  for (let i = 0; i < pos.count; i += 97) {
    const over = pos.getY(i) - RC.roadProfile.heightAt(pos.getX(i), pos.getZ(i));
    assert.ok(Math.abs(over) < 0.03 && normal.getY(i) > 0.9);
    assert.ok(Math.hypot(pos.getX(i) - marks[0].x, pos.getZ(i) - marks[0].z) > 1.5);
  }
});

test('laying the land leaves iron and repairs at the road\'s height', () => {
  const group = built.group;
  const made = RC.roadDetails.build({ covers: built.covers, marks: [], hash: () => 0.5 });
  const all = new THREE.Group();
  all.add(group, made.mesh);
  const heights = () => [group.children[0], group.children[1], made.mesh].map(mesh =>
    mesh.position.y + '|' + Array.from(mesh.geometry.attributes.position.array).join());
  const before = heights();
  RC.roadMesh.drape(all);
  assert.deepEqual(heights(), before);
});
