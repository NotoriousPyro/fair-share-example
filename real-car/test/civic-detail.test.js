/* node --test real-car/test/*.test.js — the civic exteriors gain real
 * geometry through js/models/civic-detail.js, integrated with the live
 * constructors: names, sizes and door sides stay, glazing joins the
 * breakable 'window-glass' contract, and the hospital's windows sit on
 * its 4 m storey grid. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town(withDocument) {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance: { now: () => 0 } };
  if (withDocument) {
    context.document = { createElement: () => ({ getContext: () => ink }) };
  }
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/airport.js'].forEach(load);
  /* the bunker model is heavy; a stub stands in for its build() */
  context.RC.models.armyBunker = { build: () => new context.THREE.Group() };
  load('js/models/civic-detail.js');
  return context;
}

function findGlass(root) {
  const found = [];
  root.traverse(o => { if (o.name === 'window-glass') found.push(o); });
  return found;
}

function civicMeshes(root, kind) {
  const found = [];
  root.traverse(o => {
    if (o.userData && o.userData.civicDetail && (!kind || o.userData.civicDetail.kind === kind)) found.push(o);
  });
  return found;
}

test('the inventory covers the civic, transport and military variants', () => {
  const t = town(true);
  const names = t.RC.models.civicDetail.inventory.map(e => e.name).sort();
  assert.deepEqual(names, ['airport-terminal', 'airportHangar', 'army-bunker', 'clinic',
    'control-tower', 'hospital', 'station']);
  assert.equal(t.RC.models.civicDetail.wrapped.length, 7);
});

test('the hospital keeps its contract and gains aligned real windows', () => {
  const t = town(true);
  const h = t.RC.models.buildings.hospital();
  assert.equal(h.name, 'hospital');
  assert.deepEqual(h.userData.size, { x: 60, z: 50, height: 24 });
  assert.equal(h.userData.doorSide, '+z');
  assert.deepEqual(h.userData.canopy, { side: '+z', depth: 9 });
  assert.deepEqual(h.userData.recess, { halfWidth: 3.31, depth: 0.97, plinth: 0.08 });
  assert.deepEqual(t.RC.models.civicDetail.floors('hospital'), [0, 4, 8, 12, 16, 20, 24]);

  /* the sliding entrance leaves survive the wrap */
  let slides = 0;
  h.levels[0].object.traverse(o => { if (o.userData && o.userData.slide) slides++; });
  assert.ok(slides >= 2, 'sliding door leaves still present');

  /* glazing: full band only, six vertices and uvs per pane */
  const full = findGlass(h.levels[0].object);
  assert.equal(full.length, 1);
  const geo = full[0].geometry;
  assert.ok(geo.attributes.uv, 'panes carry uvs for building-damage');
  assert.equal(geo.attributes.position.count % 6, 0);
  assert.equal(findGlass(h.levels[1].object).length, 0, 'no real glazing in the mid band');
  assert.equal(findGlass(h.levels[2].object).length, 0, 'no real glazing in the far band');

  /* every pane sits on the 4 m storey grid of the painted shell */
  const panes = t.RC.models.civicDetail.windows('hospital');
  assert.ok(panes.length > 200, 'a real window grid was built, got ' + panes.length);
  for (const p of panes) {
    const row = p.y / 4 - 0.53125;
    assert.ok(Math.abs(row - Math.round(row)) < 1e-6, 'pane y ' + p.y + ' on the storey grid');
    assert.ok(Math.round(row) >= 0 && Math.round(row) <= 5);
  }
  /* the +Z face keeps the entrance clear: no ground-floor panes, and
   * row 1 only outside the 26 m canopy */
  for (const p of panes.filter(p => p.nz === 1)) {
    assert.ok(p.y > 4, 'no +Z pane in the entrance storey');
    if (p.y < 7.3) assert.ok(Math.abs(p.x) > 13.5, 'row 1 clears the canopy');
  }
});

test('roof detail rides the full and mid bands, never the far band', () => {
  const t = town(true);
  for (const make of [() => t.RC.models.buildings.hospital(),
    () => t.RC.models.buildings.clinic(),
    () => t.RC.models.buildings.station(),
    () => t.RC.models.buildings.airportHangar()]) {
    const lod = make();
    assert.ok(civicMeshes(lod.levels[0].object, 'roof').length >= 1, lod.name + ' full roof');
    assert.ok(civicMeshes(lod.levels[1].object, 'roof').length >= 1, lod.name + ' mid roof');
    assert.equal(civicMeshes(lod.levels[2].object).length, 0, lod.name + ' far band untouched');
  }
});

test('clinic, station and hangar keep their names, sizes and doors', () => {
  const t = town(true);
  const cases = [
    ['clinic', () => t.RC.models.buildings.clinic(), { x: 18, z: 14, height: 7 }, '+x'],
    ['station', () => t.RC.models.buildings.station(), { x: 28, z: 22, height: 9 }, '+x'],
    ['airportHangar', () => t.RC.models.buildings.airportHangar(), { x: 25, z: 18, height: 7 }, '+z']
  ];
  for (const [name, make, size, door] of cases) {
    const b = make();
    assert.equal(b.name, name);
    assert.deepEqual(b.userData.size, size);
    assert.equal(b.userData.doorSide, door);
    assert.equal(findGlass(b.levels[0].object).length, 1, name + ' glazing');
    assert.ok(t.RC.models.civicDetail.windows(name).length > 0, name + ' panes registered');
  }
});

test('the terminal and the tower keep their frames and gain detail', () => {
  const t = town(true);
  const terminal = t.RC.models.airport.terminal();
  assert.equal(terminal.name, 'airport-terminal');
  assert.deepEqual(terminal.userData.size, { x: 20, z: 15, height: 6 });
  assert.equal(terminal.userData.doorSide, '-x');
  /* two glazing meshes now: civic-detail's own, plus the terminal's
     entrance panes from airport.js (the west face was opened there) */
  assert.equal(findGlass(terminal).length, 2);
  /* the entrance face keeps its own features: no civic panes on -X */
  assert.ok(t.RC.models.civicDetail.windows('airport-terminal')
    .every(p => p.nx !== -1), 'no panes over the terminal entrance');

  const tower = t.RC.models.airport.controlTower();
  assert.equal(tower.name, 'control-tower');
  assert.deepEqual(tower.userData.size, { x: 6, z: 6, height: 12 });
  assert.equal(tower.userData.doorSide, '-x');
  let cabGlass = 0;
  tower.traverse(o => {
    if (o.isMesh && o.material && o.material.transparent) cabGlass++;
  });
  assert.ok(cabGlass >= 1, 'the cab glazing is still there');
  assert.ok(civicMeshes(tower).length >= 1, 'tower detail added');
});

test('the bunker build is wrapped additively', () => {
  const t = town(true);
  let called = 0;
  const orig = t.RC.models.armyBunker.build;
  t.RC.models.armyBunker.build = function () { called++; return orig.apply(this, arguments); };
  /* re-wrap through a fresh module load is not possible; instead check
   * the wrap already in place calls through: build once via the wrapped
   * factory captured at load time */
  const site = t.RC.models.armyBunker.build();
  assert.ok(site, 'build still returns a site');
  assert.ok(civicMeshes(site).length >= 1, 'portal detail added');
  const parts = t.RC.models.civicDetail.parts('army-bunker');
  assert.ok(parts.some(p => p.kind === 'entrance'), 'portal registered');
});

test('the night weight reaches this module through setNight', () => {
  const t = town(true);
  const h = t.RC.models.buildings.hospital();
  let mat = null;
  h.levels[0].object.traverse(o => {
    if (!mat && o.userData && o.userData.civicDetail) mat = o.material;
  });
  assert.ok(mat && typeof mat.onBeforeCompile === 'function');
  const shader = { uniforms: {}, fragmentShader: '#include <color_fragment>' };
  t.RC.models.buildings.setNight(0.5);
  mat.onBeforeCompile(shader);
  assert.equal(shader.uniforms.civicNight.value, 0.5);
  assert.ok(shader.fragmentShader.indexOf('civicNight') >= 0);
  t.RC.models.buildings.setNight(0);
});

test('wraps are per call and leave other factories alone', () => {
  const t = town(true);
  const a = t.RC.models.buildings.hospital();
  const b = t.RC.models.buildings.hospital();
  assert.notEqual(a, b);
  let matA = null, matB = null;
  a.levels[0].object.traverse(o => { if (!matA && o.userData.civicDetail) matA = o.material; });
  b.levels[0].object.traverse(o => { if (!matB && o.userData.civicDetail) matB = o.material; });
  assert.notEqual(matA, matB, 'materials are created per call');
  const shop = t.RC.models.buildings.shop();
  assert.equal(shop.name, 'shop');
  assert.ok(!shop.userData.civicDetail, 'commercial factories untouched');
});

test('everything builds with no document at all', () => {
  const t = town(false);
  const h = t.RC.models.buildings.hospital();
  assert.equal(h.name, 'hospital');
  assert.equal(findGlass(h.levels[0].object).length, 1);
  const terminal = t.RC.models.airport.terminal();
  assert.equal(terminal.name, 'airport-terminal');
  /* civic-detail's glazing plus the terminal's own entrance panes */
  assert.equal(findGlass(terminal).length, 2);
});

test('detail geometry stays inside the building envelope', () => {
  /* a swapped face dimension in the box builder once threw 50 m fins
   * off the cornices and blades through the panes; the merged meshes
   * must stay within the shell plus its small protrusions */
  const t = town(true);
  const THREE = t.THREE;
  const cases = [
    ['hospital', () => t.RC.models.buildings.hospital(), 60, 50, 24, 30.6, 25.6, 28.5],
    ['clinic', () => t.RC.models.buildings.clinic(), 18, 14, 7, 11.6, 7.6, 9.5],
    ['station', () => t.RC.models.buildings.station(), 28, 22, 9, 19.6, 11.6, 13.5],
    ['airportHangar', () => t.RC.models.buildings.airportHangar(), 25, 18, 7, 13.4, 9.6, 21.5]
  ];
  for (const [name, make, w, d, h, ex, ez, ey] of cases) {
    const lod = make();
    for (const band of [0, 1]) {
      lod.levels[band].object.updateMatrixWorld(true);
      lod.levels[band].object.traverse(o => {
        if (!o.isMesh || !o.userData.civicDetail) return;
        const box = new THREE.Box3().setFromObject(o);
        assert.ok(box.min.x > -ex && box.max.x < ex, name + ' x envelope ' + box.min.x + '..' + box.max.x);
        assert.ok(box.min.z > -ez && box.max.z < ez, name + ' z envelope ' + box.min.z + '..' + box.max.z);
        assert.ok(box.min.y > -0.5 && box.max.y < ey, name + ' y envelope ' + box.min.y + '..' + box.max.y);
      });
    }
  }
});

test('white trim is not lit grass green and the panes are not one dark colour', () => {
  const t = town(true);
  const hospital = t.RC.models.buildings.hospital();
  civicMeshes(hospital, 'facade').forEach(m => assert.ok(m.userData.undersideTint));
  const colour = findGlass(hospital)[0].geometry.attributes.color;
  const blues = new Set();
  for (let i = 0; i < 6; i++) blues.add(colour.getZ(i).toFixed(3));
  assert.equal(blues.size, 2);
});
