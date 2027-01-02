/* node --test real-car/test/ — the paint and the centre line of the curved
 * highway ramps follow the bend after the terrain has cut up the road. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

/* the world's own start-up order, up to the paint */
function paintedWorld(weak) {
  const window = { RC: {} };
  window.window = window;
  const context = vm.createContext(Object.assign(window, { THREE }));
  for (const name of ['data/map-graph', 'world/road-profile', 'world/road-mesh', 'roads',
    'world/shared', 'world/markings']) {
    loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  }
  const RC = window.RC;
  RC.models = { vergeSurface() {} }; /* the verges' own look is not under test */
  if (weak) RC.core = { weak: true, renderer: { capabilities: { isWebGL2: true } } };
  const W = RC.worldParts.shared();
  const markings = RC.worldParts.markings(W);
  W.graph = RC.data.graph;
  W.root = new THREE.Group();
  W.prepGraph();
  const roads = RC.roads.build(W.graph);
  /* the path of each ramp, read before the terrain cuts the road up:
     the middle of each left and right pair */
  const paths = rampMeshes(roads).map(mesh => {
    const v = vertices(mesh);
    return Array.from({ length: v.length / 2 },
      (_, i) => v[2 * i].clone().add(v[2 * i + 1]).divideScalar(2).setY(0));
  });
  Array.from(RC.roadMesh.drapeWork(roads));
  markings.textureRoads(roads);
  W.buildSegments(roads);
  /* only the ramps' paint: other roads' lines run past them */
  W.graph = { nodes: W.graph.nodes, edges: [] };
  markings.buildMarkings(roads);
  return { W, ramps: rampMeshes(roads).map((mesh, i) => ({ mesh, path: paths[i] })) };
}

function rampMeshes(roads) {
  const found = [];
  roads.traverse(o => { if (o.isMesh && o.userData.arc) found.push(o); });
  return found;
}

function vertices(mesh) {
  const p = mesh.geometry.attributes.position;
  return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
}

/* how far a point is beside a ramp's path, and how far along it; null off
   the ramp and near its ends, where other roads have their own paint */
const END = 15;
function place({ mesh, path }, x, z) {
  const p = new THREE.Vector3(x, 0, z), near = new THREE.Vector3();
  let best = null, length = 0;
  for (let i = 1; i < path.length; i++) {
    new THREE.Line3(path[i - 1], path[i]).closestPointToPoint(p, true, near);
    const beside = near.distanceTo(p);
    if (!best || beside < best.beside) best = { beside, along: length + near.distanceTo(path[i - 1]) };
    length += path[i].distanceTo(path[i - 1]);
  }
  return best.beside < mesh.userData.width / 2 + 0.5 && best.along > END && best.along < length - END
    ? best : null;
}

for (const weak of [false, true]) {
  test(`all four ramps are painted along their shoulders${weak ? ' on weak graphics' : ''}`, () => {
    const { W, ramps } = paintedWorld(weak);
    assert.strictEqual(ramps.length, 4);
    const paint = W.root.children.filter(o => o.name === 'markings-white').flatMap(vertices);
    for (const ramp of ramps) {
      const line = ramp.mesh.userData.width / 2 - 0.1; /* the lines run just inside the edges */
      const found = paint.map(p => place(ramp, p.x, p.z)).filter(Boolean);
      assert.ok(found.length > 100, 'the bend has paint');
      const astray = found.filter(at => Math.abs(at.beside - line) > 0.2);
      assert.strictEqual(astray.length, 0, `${astray.length} of ${found.length} points off the shoulders`);
    }
  });
}

test('each ramp keeps one centre line, in order', () => {
  const { W, ramps } = paintedWorld(false);
  const centre = W.roadSegments.filter(s => s.cls === 'ramp');
  for (const ramp of ramps) {
    const own = centre.map(s => [place(ramp, s.ax, s.az), place(ramp, s.bx, s.bz), s])
      .filter(([a, b]) => a && b);
    assert.ok(own.length > 5);
    for (const [a, b, s] of own) {
      assert.ok(a.beside < 0.1 && b.beside < 0.1, 'the line stays in the middle');
      assert.ok(!place(ramp, s.bx, s.bz) || centre.some(next => next.ax === s.bx && next.az === s.bz),
        'the next piece starts where this one ends');
    }
  }
});

test('a ramp changes colour along its path, not across it', () => {
  for (const ramp of paintedWorld(false).ramps) {
    const shade = ramp.mesh.geometry.attributes.color;
    const along = vertices(ramp.mesh)
      .map((p, i) => [place(ramp, p.x, p.z), shade.getX(i)])
      .filter(([at]) => at)
      .sort((a, b) => a[0].along - b[0].along);
    for (let i = 1; i < along.length; i++) {
      assert.ok(Math.abs(along[i][1] - along[i - 1][1]) < 0.05, 'no stripes of colour across the ramp');
    }
  }
});
