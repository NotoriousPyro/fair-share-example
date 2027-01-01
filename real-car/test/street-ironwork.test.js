/* node --test real-car/test/ — covers and drains lie on the drawn road
 * and face the people who look at them. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const window = { RC: {} };
window.window = window;
const context = vm.createContext(Object.assign(window, { THREE }));
for (const name of ['data/map-graph', 'world/road-profile', 'world/road-mesh', 'models/street-ironwork']) {
  vm.runInContext(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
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
