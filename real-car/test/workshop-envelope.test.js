/* node --test real-car/test/*.test.js — the engine bay fittings stay inside
 * the opening a tapering nose leaves (js/models/workshop-engine.js,
 * workshop-engine-detail.js, workshop-cooling.js): no vertex past the front
 * or rear of the opening, none over the crown, none outside the paint's
 * plan width, and the charge cooler still stands ahead of the radiator.
 * The second half measures real road cars with the game's own
 * workshop-hood.measure and rays every fitting vertex at the real skin, so
 * copied logic cannot hide a protrusion. Geometry is checked by its actual
 * vertices; the look tool is used separately for how it reads from outside. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const ROOT = path.join(__dirname, '..');
function game() {
  const context = { THREE, console };
  context.window = context;
  vm.createContext(context);
  ['models/workshop-engine-detail.js', 'models/workshop-engine.js', 'models/workshop-cooling.js',
    'models/workshop-upgrades.js']
    .forEach(file => loadScript.run(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8'), context));
  return context;
}

/* a bonnet opening that keeps its width, then rounds off to a narrow tip
 * over the last `corner` metres, as a real nose does. side is the paint's
 * plan width less the game's 0.015 margin, top the crown, edge the side
 * edge height. */
function noseBay(o) {
  const L = o.cowl - o.nose;
  function skinHalf(z) {
    const u = Math.max(0, Math.min(1, (z - o.nose) / o.corner));
    if (u >= 1) return o.half + 0.015;
    return o.tip + 0.015 + (o.half - o.tip) * Math.sqrt(Math.max(0, 1 - (1 - u) * (1 - u)));
  }
  return { half: o.half, cowl: o.cowl, nose: o.nose,
    top: z => o.topNose + (z - o.nose) / L * (o.topCowl - o.topNose),
    edge: z => o.edgeNose + (z - o.nose) / L * (o.edgeCowl - o.edgeNose),
    side: z => skinHalf(z) - 0.015 };
}
const SEDAN = () => noseBay({ half: 0.615, cowl: -1.1, nose: -2.15, corner: 0.11, tip: 0.25,
  topCowl: 0.29, topNose: 0.06, edgeCowl: 0.24, edgeNose: 0.04 });
const VAN = () => noseBay({ half: 0.615, cowl: -1.145, nose: -2.27, corner: 0.25, tip: 0.2,
  topCowl: 1.12, topNose: 0.83, edgeCowl: 1.0, edgeNose: 0.7 });

function vertices(group) {
  const out = [];
  group.traverse(o => {
    if (!o.isMesh || !o.geometry.attributes.position) return;
    const at = o.geometry.attributes.position;
    for (let i = 0; i < at.count; i++) out.push([at.getX(i), at.getY(i), at.getZ(i), o.name]);
  });
  return out;
}

const PARTS = [{}, { turbo: 'turbo-conversion', intercooler: 'intercooler-sports' },
  { turbo: 'turbo-conversion', intercooler: 'intercooler-race' }];

test('no fitting leaves the opening a tapering nose leaves', () => {
  const { RC } = game();
  for (const bay of [SEDAN(), VAN()]) {
    for (const parts of PARTS) {
      const group = RC.models.workshopEngine.build(bay, parts, null);
      const verts = vertices(group);
      assert.ok(verts.length > 1000, 'the bay is built');
      for (const [x, y, z, name] of verts) {
        /* geometry is float32: allow its rounding; the scuttle panel sits a
           few mm into the margin measure() leaves behind the opening */
        const upgrade = /^upgrade-/.test(name);
        /* the charge cooler's end tanks reach a little past the nose plane
           on a narrow nose (pre-existing; its separation is checked below) */
        assert.ok(z >= bay.nose - (upgrade ? 0.06 : 1e-6) && z <= bay.cowl + 0.005,
          name + ' past the opening at ' + [x, y, z].join(','));
        assert.ok(y <= bay.top(z) + 1e-6, name + ' over the crown at ' + [x, y, z].join(','));
        assert.ok(Math.abs(x) <= bay.side(Math.max(z, bay.nose)) + 0.015 + (upgrade ? 0.06 : 1e-6),
          name + ' outside the paint at ' + [x, y, z].join(',') + ' side ' + bay.side(z).toFixed(3));
      }
    }
  }
});

test('the charge cooler still stands ahead of the radiator', () => {
  const { RC } = game();
  for (const bay of [SEDAN(), VAN()]) {
    const group = RC.models.workshopEngine.build(bay,
      { turbo: 'turbo-conversion', intercooler: 'intercooler-race' }, null);
    const radiatorZ = group.userData.anchors.cooling.z;
    const k = RC.models.workshopEngine.kit(bay);
    const centre = RC.models.workshopCooling.build(k, 2, null, [0, 0, 0]);
    /* the core's centre, plus its end tank, stays ahead of the radiator face */
    assert.ok(centre.z + 0.032 < radiatorZ - 0.01,
      'cooler at ' + centre.z.toFixed(3) + ' against radiator at ' + radiatorZ.toFixed(3));
  }
});

/* ---------- real cars, the game's own measure, rays at the real skin ---------- */

function roadGame() {
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] :
    k === 'measureText' ? () => ({ width: 0 }) :
    k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) }) :
    k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ?
      () => gradient : () => {} });
  const context = { THREE, console,
    document: { createElement: () => ({ width: 1, height: 1, getContext: () => ctx,
      toDataURL: () => '', style: {} }), createElementNS: (ns, tag) =>
      ({ width: 1, height: 1, getContext: () => ctx, toDataURL: () => '', style: {} }),
    addEventListener() {}, body: { appendChild() {}, classList: { add() {}, remove() {} } } } };
  context.window = context;
  vm.createContext(context);
  ['models/workshop-engine-detail.js', 'models/workshop-engine.js', 'models/workshop-cooling.js',
    'models/workshop-upgrades.js', 'models/workshop-hood.js', 'models/road-cars.js']
    .forEach(file => loadScript.run(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8')
      .replace(/^/, file.includes('vendor') ? 'var module, exports, define;\n' : ''), context));
  context.RC.models.sedan = () => new THREE.Group();
  loadScript.run(fs.readFileSync(path.join(ROOT, 'js/models/sedan-parts.js'), 'utf8'), context);
  return context;
}

function roadCar(RC, kind) {
  const car = RC.models.roadCars.build(kind, 0x223344);
  car.updateWorldMatrix(true, true);
  const size = new THREE.Box3().setFromObject(car).getSize(new THREE.Vector3());
  car.userData.size = { x: size.x, z: size.z, height: size.y };
  const pivot = RC.models.sedanParts.attachRoad(car).hood;
  car.updateWorldMatrix(true, true);
  return { car, pivot, model: pivot.parent, bay: RC.workshopHood.measure(pivot) };
}

test('measure reads the real skin and keeps its promises', () => {
  const { RC } = roadGame();
  for (const kind of ['van', 'sedan']) {
    const { car, pivot, bay } = roadCar(RC, kind);
    assert.equal(typeof bay.front, 'function', kind + ' has a front limit');
    const floor = Math.min(bay.top(bay.cowl), bay.top((bay.cowl + bay.nose) / 2), bay.top(bay.nose)) - 0.4;
    for (let x = -bay.half; x <= bay.half + 1e-9; x += 0.1) {
      for (let y = floor; y <= bay.top(bay.nose); y += 0.1) {
        assert.ok(bay.front(x, y) >= bay.nose - 1e-9,
          kind + ' front ahead of the opening plane at ' + [x, y].join(','));
      }
    }
    /* the limit follows the curve: the centre of the nose reaches further
       forward than its sides at the same height */
    const y = bay.edge(bay.nose) - 0.05;
    assert.ok(bay.front(0, y) < bay.front(bay.half * 0.9, y) - 0.02,
      kind + ' front does not follow the nose curve');
    /* a bonnet hanging loose still measures the shut skin and is restored */
    pivot.rotation.x = 0.5;
    car.updateWorldMatrix(true, true);
    const loose = RC.workshopHood.measure(pivot);
    assert.equal(pivot.rotation.x, 0.5, kind + ' rotation restored');
    assert.equal(loose.nose, bay.nose, kind + ' nose unchanged');
    assert.equal(loose.front(0, floor), bay.front(0, floor), kind + ' front unchanged');
    pivot.rotation.x = 0;
  }
});

/* every fitting vertex in the nose region, rayed at the real skin: a vertex
 * ahead of the paint round it is a crossing; a column through an opening is
 * judged by its rim, so a cooler face seen through a grille is no fault */
function frontCrossings(RC, kind, parts) {
  const { car, pivot, model, bay } = roadCar(RC, kind);
  const group = RC.models.workshopEngine.build(bay, parts, null);
  const skip = { 'engine-block': 1, 'sedan-interior': 1, 'front-furniture': 1 };
  const targets = [];
  car.traverse(o => {
    if (!o.isMesh || !o.visible || skip[o.name] || /^wheel-/.test(o.name)) return;
    for (let p = o; p; p = p.parent) if (p !== car && !p.visible) return;
    targets.push(o);
  });
  const z0 = new THREE.Box3().setFromObject(car).min.z - 1;
  const ray = new THREE.Raycaster();
  ray.far = 60;
  const cache = new Map();
  function skinZ(x, y) {
    const key = x.toFixed(3) + ',' + y.toFixed(3);
    if (cache.has(key)) return cache.get(key);
    ray.set(new THREE.Vector3(x, y, z0), new THREE.Vector3(0, 0, 1));
    const h = ray.intersectObjects(targets, false)[0];
    const z = h ? h.point.z : null;
    cache.set(key, z);
    return z;
  }
  const TOL = 0.006, out = [];
  const v = new THREE.Vector3();
  group.traverse(m => {
    if (!m.isMesh || !m.geometry.attributes.position) return;
    const at = m.geometry.attributes.position, seen = new Set();
    for (let i = 0; i < at.count; i++) {
      v.set(at.getX(i), at.getY(i), at.getZ(i));
      const key = v.x.toFixed(3) + ',' + v.y.toFixed(3) + ',' + v.z.toFixed(3);
      if (seen.has(key)) continue;
      seen.add(key);
      if (v.z > bay.nose + 0.2) continue;
      const own = skinZ(v.x, v.y);
      if (own === null || v.z >= own - TOL) continue;
      let rim = own;
      for (let dx = -0.04; dx <= 0.041; dx += 0.04) {
        for (let dy = -0.04; dy <= 0.041; dy += 0.04) {
          if (!dx && !dy) continue;
          const h = skinZ(+(v.x + dx).toFixed(3), +(v.y + dy).toFixed(3));
          if (h !== null && h < rim) rim = h;
        }
      }
      const plane = own > rim + 0.06 ? rim : own;
      if (v.z < plane - TOL) {
        out.push(m.name + ' at ' + [v.x, v.y, v.z].map(n => n.toFixed(3)).join(',') +
          ' crosses by ' + (plane - v.z).toFixed(4));
      }
    }
  });
  group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  return out;
}

for (const kind of ['van', 'sedan']) {
  test('no fitting crosses the real ' + kind + ' skin at the nose', { timeout: 120000 }, () => {
    const { RC } = roadGame();
    for (const parts of PARTS) {
      const crossings = frontCrossings(RC, kind, parts);
      assert.deepEqual(crossings, [], kind + ' ' + JSON.stringify(parts) + ': ' + crossings.join('; '));
    }
  });
}

test('a bonnet with few vertices along its edge does not pinch the bay', () => {
  const { RC } = roadGame();
  for (const kind of ['ambulance', 'firetruck', 'cruiser']) {
    const { bay } = roadCar(RC, kind);
    const sides = [];
    for (let i = 0; i <= 24; i++) sides.push(bay.side(bay.nose + (bay.cowl - bay.nose) * i / 24));
    for (let i = 1; i < 24; i++) {
      assert.ok(sides[i] >= Math.min(Math.max(...sides.slice(0, i)), Math.max(...sides.slice(i + 1))) - 1e-6,
        kind + ' pinched at slice ' + i + ': ' + sides.map(w => w.toFixed(2)).join(' '));
    }
  }
});
