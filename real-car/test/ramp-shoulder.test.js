/* node --test real-car/test/ramp-shoulder.test.js — the gravel shoulders
 * stay off the ramp pavement at every join. The ramp arcs' approaches run
 * along the country roads past the node and their bends cross the
 * shoulders, and on sloped ground the drape can lift gravel over tarmac,
 * so each shoulder side is split at the true pavement edge: no shoulder
 * triangle may overlap any ramp pavement triangle, in the draped state the
 * game shows, while the gravel keeps its run along every join road. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

/* the world's own start-up order, up to the draped roads */
function builtWorld() {
  const window = { RC: {} };
  window.window = window;
  const context = vm.createContext(Object.assign(window, { THREE }));
  for (const name of ['data/map-graph', 'world/road-profile', 'world/road-mesh', 'roads',
    'world/shared']) {
    loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  }
  const RC = window.RC;
  RC.models = { vergeSurface() {} }; /* the verges' own look is not under test */
  const W = RC.worldParts.shared();
  W.graph = RC.data.graph;
  W.root = new THREE.Group();
  W.prepGraph();
  const roads = RC.roads.build(W.graph);
  Array.from(RC.roadMesh.drapeWork(roads));   /* the state the game shows */
  roads.updateMatrixWorld(true);
  return { RC, roads, graph: RC.data.graph };
}

function triangles(mesh) {
  const g = mesh.geometry, pos = g.attributes.position, idx = g.index;
  const out = [], v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const n = idx ? idx.count : pos.count;
  for (let i = 0; i + 2 < n; i += 3) {
    for (let k = 0; k < 3; k++) {
      const j = idx ? idx.getX(i + k) : i + k;
      v[k].fromBufferAttribute(pos, j).applyMatrix4(mesh.matrixWorld);
    }
    out.push([v[0].clone(), v[1].clone(), v[2].clone()]);
  }
  return out;
}

function boxOf(tris) {
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const t of tris) for (const p of t) {
    if (p.x < b.minX) b.minX = p.x;
    if (p.x > b.maxX) b.maxX = p.x;
    if (p.z < b.minZ) b.minZ = p.z;
    if (p.z > b.maxZ) b.maxZ = p.z;
  }
  return b;
}

function boxesOverlap(a, b, margin) {
  return a.minX <= b.maxX + margin && b.minX <= a.maxX + margin &&
    a.minZ <= b.maxZ + margin && b.minZ <= a.maxZ + margin;
}

/* 2D triangle overlap in XZ: separating axes over both triangles' edges */
function overlap2D(t1, t2) {
  for (const t of [t1, t2]) {
    for (let i = 0; i < 3; i++) {
      const a = t[i], b = t[(i + 1) % 3];
      const ex = b.x - a.x, ez = b.z - a.z;
      const l = Math.hypot(ex, ez) || 1;
      const ax = -ez / l, az = ex / l;
      let min1 = Infinity, max1 = -Infinity, min2 = Infinity, max2 = -Infinity;
      for (const p of t1) { const d = p.x * ax + p.z * az; if (d < min1) min1 = d; if (d > max1) max1 = d; }
      for (const p of t2) { const d = p.x * ax + p.z * az; if (d < min2) min2 = d; if (d > max2) max2 = d; }
      if (max1 <= min2 + 1e-9 || max2 <= min1 + 1e-9) return false;
    }
  }
  return true;
}

const { roads, graph } = builtWorld();

const shoulders = [], ramps = [], patches = [];
roads.traverse(o => {
  if (!o.isMesh) return;
  const ud = o.userData || {};
  if (ud.kind === 'shoulder') shoulders.push(o);
  else if (ud.arc || (ud.kind === 'surface' && ud['class'] === 'ramp')) ramps.push(o);
  else if (ud.kind === 'intersection') patches.push(o);
});

function meshTris(list) {
  return list.map(m => ({ mesh: m, ud: m.userData, tris: triangles(m), box: null }))
    .map(e => Object.assign(e, { box: boxOf(e.tris) }));
}

test('no gravel shoulder triangle lies on ramp pavement, at any join', () => {
  const sh = meshTris(shoulders), rp = meshTris(ramps);
  assert.ok(sh.length > 40, 'shoulders exist: ' + sh.length);
  assert.strictEqual(rp.length, 4, 'four ramp arcs');
  let worst = null;
  for (const s of sh) {
    for (const r of rp) {
      if (!boxesOverlap(s.box, r.box, 0)) continue;
      for (const t1 of s.tris) {
        const b1 = boxOf([t1]);
        if (!boxesOverlap(b1, r.box, 0)) continue;
        for (const t2 of r.tris) {
          if (!boxesOverlap(b1, boxOf([t2]), 0)) continue;
          if (overlap2D(t1, t2)) {
            worst = { shoulder: s.ud.edge, side: s.ud.side, ramp: r.ud.nodes || r.ud.edge,
              at: [t1[0].x.toFixed(1), t1[0].z.toFixed(1)] };
            break;
          }
        }
        if (worst) break;
      }
      if (worst) break;
    }
    if (worst) break;
  }
  assert.strictEqual(worst, null, worst && JSON.stringify(worst));
});

test('gravel still runs along every join road, on both sides', () => {
  /* every node a ramp chain starts or ends at (a non-ramp node with a
     ramp edge) keeps shoulder geometry on both sides of each incident
     country edge, running to within 30 m of the node */
  const nodes = graph.nodes, edges = graph.edges;
  const incident = {};
  for (const e of edges) {
    (incident[e.a] = incident[e.a] || []).push(e);
    (incident[e.b] = incident[e.b] || []).push(e);
  }
  const joins = Object.keys(incident).filter(id =>
    incident[id].some(e => e.class === 'ramp') &&
    incident[id].some(e => e.class !== 'ramp'));
  assert.strictEqual(joins.length, 4, 'four ramp join nodes: ' + joins);
  const spans = {};   /* edge|side -> furthest t reached from each end */
  for (const m of shoulders) {
    const [ea, eb] = m.userData.edge;
    const a = nodes[ea], b = nodes[eb];
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    const pos = m.geometry.attributes.position, v = new THREE.Vector3();
    let tMin = Infinity, tMax = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const t = (v.x - a.x) * ux + (v.z - a.z) * uz;
      if (t < tMin) tMin = t;
      if (t > tMax) tMax = t;
    }
    const key = ea + '|' + eb + '|' + m.userData.side;
    const cur = spans[key] || { near: Infinity, far: -Infinity };
    cur.near = Math.min(cur.near, tMin);
    cur.far = Math.max(cur.far, tMax);
    spans[key] = cur;
  }
  for (const id of joins) {
    const n = nodes[id];
    for (const e of incident[id]) {
      if (e.class !== 'country') continue;
      const other = e.a === id ? e.b : e.a;
      const o = nodes[other];
      const len = Math.hypot(o.x - n.x, o.z - n.z);
      for (const side of [-1, 1]) {
        const key = [e.a, e.b].join('|') + '|' + side;
        const sp = spans[key];
        assert.ok(sp, 'shoulders on ' + key);
        /* the strip reaches to within 30 m of the join node */
        const reach = e.a === id ? sp.far : len - sp.near;
        assert.ok(len - reach <= 30,
          key + ' stops ' + (len - reach).toFixed(1) + ' m short of ' + id);
        assert.ok(reach > 10, key + ' still runs ' + reach.toFixed(1) + ' m');
      }
    }
  }
});

test('shoulders still keep clear of the junction patches', () => {
  const sh = meshTris(shoulders), pt = meshTris(patches);
  let bad = null;
  for (const s of sh) {
    for (const p of pt) {
      if (!boxesOverlap(s.box, p.box, 0)) continue;
      for (const t1 of s.tris) {
        for (const t2 of p.tris) {
          if (overlap2D(t1, t2)) { bad = { shoulder: s.ud.edge, patch: p.ud.node }; break; }
        }
        if (bad) break;
      }
      if (bad) break;
    }
    if (bad) break;
  }
  assert.strictEqual(bad, null, bad && JSON.stringify(bad));
});
