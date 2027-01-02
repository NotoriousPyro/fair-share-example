/* node --test real-car/test/workshop-oil-cooler.test.js — the separate oil
 * cooler (js/models/workshop-oil-cooler.js) stands inside the opening a
 * tapering nose leaves: no vertex past the front or rear of the opening,
 * none over the crown, none outside the paint's plan width, none under the
 * bay floor, and the core ahead of the radiator face. Level 0 builds
 * nothing, so stock cars never see it. When the charge cooler's selection
 * box leaves no room in the pocket, the module builds nothing and offers no
 * 'oilcooler' bounds: on the real cars measured here that is every build
 * with a charge cooler core fitted, which the caller reads as "does not fit
 * with this build". The real-car half rays every fitting vertex at the real
 * skin with the game's own workshop-hood.measure, so copied logic cannot
 * hide a protrusion. Geometry is checked by its actual vertices; the look
 * tool is used separately for how it reads from outside. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const ROOT = path.join(__dirname, '..');
const MODELS = ['models/workshop-engine-detail.js', 'models/workshop-engine.js',
  'models/workshop-cooling.js', 'models/workshop-upgrades.js', 'models/workshop-oil-cooler.js'];

function game() {
  const context = { THREE, console };
  context.window = context;
  vm.createContext(context);
  MODELS.forEach(file => loadScript.run(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8'), context));
  return context;
}

/* a bonnet opening shaped like the real cars measure: full width, then
 * rounding off to a narrow tip over the last `corner` metres, with the
 * bumper skin receding behind the opening plane towards the sides, as the
 * game's own workshop-hood.measure reads it. side is the paint's plan width
 * less the game's 0.015 margin, top the crown, edge the side edge height. */
function noseBay(o) {
  const L = o.cowl - o.nose;
  function skinHalf(z) {
    const u = Math.max(0, Math.min(1, (z - o.nose) / o.corner));
    if (u >= 1) return o.half + 0.015;
    return o.tip + 0.015 + (o.half - o.tip) * Math.sqrt(Math.max(0, 1 - (1 - u) * (1 - u)));
  }
  return { half: o.half, cowl: o.cowl, nose: o.nose,
    top: z => o.topNose + (z - o.nose) / L * (o.topCowl - o.topNose),
    edge: z => o.topNose - 0.09 + (z - o.nose) / L * (o.topCowl - o.topNose),
    side: z => skinHalf(z) - 0.015,
    front: (x, y) => Math.max(o.nose, o.nose + 0.015 + 0.08 * Math.pow(Math.abs(x) / o.half, 2)) };
}
const SEDAN = () => noseBay({ half: 0.615, cowl: -1.05, nose: -2.25, corner: 0.20, tip: 0.051,
  topCowl: 0.955, topNose: 0.704 });
const VAN = () => noseBay({ half: 0.615, cowl: -1.145, nose: -2.27, corner: 0.25, tip: 0.046,
  topCowl: 1.03, topNose: 0.818 });

function vertices(group) {
  const out = [];
  group.traverse(o => {
    if (!o.isMesh || !o.geometry.attributes.position) return;
    const at = o.geometry.attributes.position;
    for (let i = 0; i < at.count; i++) out.push([at.getX(i), at.getY(i), at.getZ(i), o.name]);
  });
  return out;
}

/* the bay first (it records floorY and radiatorFront and builds the charge
 * cooler whose box the oil cooler must avoid), then the oil cooler on a
 * fresh kit, finished the way the upgrades group finishes its own parts */
function fit(RC, bay, parts, level, avoidOverride) {
  const bayGroup = RC.models.workshopEngine.build(bay, parts, null);
  const sel = bayGroup.userData.selection.intercooler;
  const avoid = avoidOverride !== undefined ? avoidOverride : (sel ? sel.box : null);
  const k = RC.models.workshopEngine.kit(bay);
  const centre = RC.models.workshopOilCooler.build(k, level, null, avoid);
  const group = new THREE.Group();
  k.finish(group, 'upgrade');
  return { centre, group, target: k.target('oilcooler'), bayGroup };
}

function dispose(group) {
  group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
}

test('level 0 builds nothing, so stock cars never see it', () => {
  const { RC } = game();
  for (const bay of [SEDAN(), VAN()]) {
    const { centre, group, target } = fit(RC, bay, {}, 0);
    assert.ok(centre instanceof THREE.Vector3, 'still returns the pocket centre');
    assert.equal(target, undefined, 'no selection bounds');
    assert.equal(vertices(group).length, 0, 'no shapes');
    dispose(group);
  }
});

test('a pocket already filled refuses the core and offers no bounds', () => {
  const { RC } = game();
  for (const bay of [SEDAN(), VAN()]) {
    const bayGroup = RC.models.workshopEngine.build(bay, {}, null);
    const full = new THREE.Box3(new THREE.Vector3(-9, bay.floorY - 9, bay.nose - 9),
      new THREE.Vector3(9, bay.top(bay.cowl) + 9, bay.cowl + 9));
    for (const level of [1, 2]) {
      const { centre, group, target } = fit(RC, bay, {}, level, full);
      assert.ok(centre instanceof THREE.Vector3, 'still returns the pocket centre');
      assert.equal(target, undefined, 'no selection bounds when it does not fit');
      assert.equal(vertices(group).length, 0, 'nothing built');
      dispose(group);
    }
    dispose(bayGroup);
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
  MODELS.concat(['models/workshop-hood.js', 'models/road-cars.js'])
    .forEach(file => loadScript.run(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8'), context));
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

/* every fitting vertex in the nose region, rayed at the real skin: a vertex
 * ahead of the paint round it is a crossing; a column through an opening is
 * judged by its rim, so a cooler face seen through a grille is no fault */
function skinCrossings(RC, kind, group, bay) {
  const { car } = roadCar(RC, kind);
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
  return out;
}

/* the core does not see the engine's own parts: the turbo build stands for stock */
const REAL_PARTS = [['turbo', { turbo: 'turbo-conversion', stage: 'turbo-stage-3' }],
  ['sports-ic', { turbo: 'turbo-conversion', stage: 'turbo-stage-3', intercooler: 'intercooler-sports' }],
  ['race-ic', { turbo: 'turbo-conversion', stage: 'turbo-stage-3', intercooler: 'intercooler-race' }]];

for (const kind of ['van', 'sedan']) {
  test('the oil cooler on the real ' + kind + ': fits where there is room, refuses where there is not',
    { timeout: 120000 }, () => {
      const { RC } = roadGame();
      for (const [label, parts] of REAL_PARTS) {
        const { car, pivot, bay } = roadCar(RC, kind);
        for (const level of [1, 2]) {
          const { centre, group, target, bayGroup } = fit(RC, bay, parts, level);
          /* with a charge cooler core fitted its assembly fills the nose
             pocket on these cars, so the module must refuse; without one
             it must build and stay inside the real skin */
          const expectFit = !parts.intercooler;
          assert.equal(!!target, expectFit,
            kind + ' ' + label + ' level ' + level + (expectFit ? ' should fit' : ' should refuse'));
          if (target) {
            const crossings = skinCrossings(RC, kind, group, bay);
            assert.deepEqual(crossings, [],
              kind + ' ' + label + ' level ' + level + ': ' + crossings.join('; '));
            for (const [x, y, z, name] of vertices(group)) {
              assert.ok(y >= bay.floorY - 1e-6, name + ' under the floor at ' + [x, y, z].join(','));
              assert.ok(y <= bay.top(z) + 1e-6, name + ' over the crown at ' + [x, y, z].join(','));
              assert.ok(z >= bay.nose - 0.06 - 1e-6 && z <= bay.cowl + 0.005,
                name + ' past the opening at ' + [x, y, z].join(','));
              assert.ok(Math.abs(x) <= bay.side(Math.max(z, bay.nose)) + 0.015 + 0.06 + 1e-6,
                name + ' outside the paint at ' + [x, y, z].join(','));
            }
            assert.ok(centre.z + 0.05 < bay.radiatorFront,
              'core at ' + centre.z.toFixed(3) + ' against radiator at ' + bay.radiatorFront.toFixed(3));
          }
          dispose(group); dispose(bayGroup);
        }
      }
    });
}
