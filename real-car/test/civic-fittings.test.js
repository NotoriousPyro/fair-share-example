/* node --test real-car/test/*.test.js — the civic fittings: the hospital's,
 * clinic's and station's panes as parts at their actual levels and supports,
 * a struck pane cut out of the visible glass, the clinic's flights falling
 * through the shared stairs path when their wall gives way, and the
 * hospital's own flights and landings dropping and refusing the surface. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* the factories headless, with the rooms turns and the fittings wrap */
function town() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance: { now: () => 0 } };
  context.document = { createElement: () => ({ getContext: () => ink }) };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/civic-detail.js',
    'js/models/civic-structure.js', 'js/models/house-stairs.js',
    'js/models/residential-spans.js', 'js/models/residential-stairs.js',
    'js/models/clinic-rooms.js', 'js/models/station-rooms.js',
    'js/models/civic-fittings.js'].forEach(load);
  return context;
}

/* the damage stack, with frameOf exported for the tests */
function damage() {
  const game = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
    'models/civic-structure', 'models/civic-fittings', 'models/structural-parts',
    'models/rubble-support', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
    'models/roof-debris', 'models/house-structure', 'models/residential-spans',
    'models/residential-stairs', 'rotor-strike', 'world/building-registry',
    'models/support-motion', 'building-damage'].forEach(name => {
    const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
      .replace('return { carve: carve,', 'return { frameOf: frameOf, carve: carve,');
    vm.runInContext(source, game);
  });
  const { THREE, RC } = game;
  RC.models.brokenPane = { create: () => {
    const pane = new THREE.Group();
    pane.userData = { hit: () => 0, dispose() {} };
    return pane;
  } };
  RC.car = { state: { pos: new THREE.Vector3(999, 0, 999) }, groundHeight: () => 0 };
  return game;
}

function triangles(g) { return (g.index ? g.index.count : g.attributes.position.count) / 3; }

test('every civic building built carries its panes at their actual levels and supports', () => {
  const t = town(), RC = t.RC, fittings = RC.models.civicFittings;
  [['clinic', [0, 3.5, 7]], ['station', [0, 3, 6, 9]], ['hospital', [0, 4, 8, 12, 16, 20, 24]]]
    .forEach(([name, floors]) => {
      const shell = RC.models.buildings[name]();
      const panes = fittings.panes(shell);
      assert.ok(panes.length > 0, name + ' has panes: ' + panes.length);
      assert.strictEqual(shell.userData.civicPanes.length, panes.length, name + ': plain data');
      JSON.parse(JSON.stringify(shell.userData.civicPanes));   /* JSON-safe */
      panes.forEach(p => {
        assert.ok(p.id && p.supports.length > 0, name + ' ' + p.id + ' has supports');
        assert.strictEqual(p.shape.length, 6);
        assert.ok(floors.indexOf(p.floor) >= 0, name + ' ' + p.id + ' at a real floor: ' + p.floor);
      });
      /* the frame record agrees with the shell it was built for */
      const rec = shell.userData.structure, size = shell.userData.size;
      const xs = rec.outline.map(p => p[0]), zs = rec.outline.map(p => p[1]);
      assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - size.x) < 0.01, name + ': outline x');
      assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - size.z) < 0.01, name + ': outline z');
    });
});

test('a struck pane comes out of the visible glass, and clear puts it back', () => {
  const t = town(), RC = t.RC, fittings = RC.models.civicFittings;
  const clinic = RC.models.buildings.clinic();
  const panes = fittings.panes(clinic);
  const pane = panes[0];
  const mesh = pane.mesh, material = mesh.material;
  const before = triangles(mesh.geometry);
  const win = { x: pane.x, y: pane.y, z: pane.z, nx: pane.nx, nz: pane.nz, w: pane.w, h: pane.h };
  assert.strictEqual(fittings.struck(clinic, win, 0), false, 'a blow that only cracks leaves the pane');
  assert.strictEqual(triangles(mesh.geometry), before, 'cracked glass is not cut out');
  assert.strictEqual(fittings.struck(clinic, win, 1), true, 'the blow lands on the pane');
  assert.ok(triangles(mesh.geometry) < before, 'its triangles are cut out');
  assert.strictEqual(mesh.material, material, 'the material is untouched');
  assert.strictEqual(fittings.struck(clinic, win, 1), false, 'the same pane does not break twice');
  fittings.clear(clinic);
  assert.strictEqual(triangles(mesh.geometry), before, 'clear puts the glass back');
  assert.strictEqual(pane.gone, false);
});

test('the clinic flights fall through the shared path when their wall gives way', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  const body = new THREE.Group();
  body.name = 'clinic';
  body.userData.size = { x: 14, z: 18, height: 7 };
  body.userData.structure = JSON.parse(JSON.stringify(RC.models.civicStructure.frame('clinic')));
  body.userData.floorY = 0.08;
  /* the plan js/models/clinic-rooms.js lays out for the clinic */
  body.userData.plan = { commercial: true, floorY: 0.08, front: { x: 0, z: 9 },
    outline: [[-7, 9], [7, 9], [7, -9], [-7, -9]],
    stairs: { side: -1, levels: [0, 3.42], landings: [],
      flights: [{ x0: -6.75, x1: -5.65, zBottom: -2.925, zTop: -7.65, from: 0, to: 3.42, steps: 18 }],
      openings: [{ level: 1, x0: -6.75, z0: -7.65, x1: -5.65, z1: -2.925 }] } };
  body.add(new THREE.Mesh(new THREE.BoxGeometry(14, 7, 18).translate(0, 3.5, 0),
    new THREE.MeshBasicMaterial()));
  const scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  const f = RC.buildingDamage.frameOf(body);
  assert.strictEqual(RC.buildingDamage.flightGone(body, 0), false, 'nothing has fallen yet');
  /* a blast against the wall the flight hangs on */
  RC.buildingDamage.blast(new THREE.Vector3(-7, 2, -5), 4.5, 700000);
  for (let i = 0; i < 240; i++) RC.buildingDamage.update(1 / 30);
  assert.ok(f.walls.some(w => w.broken), 'the wall is holed');
  assert.strictEqual(RC.buildingDamage.flightGone(body, 0), true, 'the flight came down');
  assert.strictEqual(RC.buildingDamage.floorGone(body, 1, -6.2, -8), true, 'the landing went');
});

test('the hospital flights and landings fall and the surface refuses them', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  const fittings = RC.models.civicFittings;
  const body = new THREE.Group();
  body.name = 'hospital';
  body.userData.size = { x: 60, z: 50, height: 24 };
  body.userData.structure = JSON.parse(JSON.stringify(RC.models.civicStructure.frame('hospital')));
  body.add(new THREE.Mesh(new THREE.BoxGeometry(60, 24, 50).translate(0, 12, 0),
    new THREE.MeshBasicMaterial()));
  const scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  const f = RC.buildingDamage.frameOf(body);
  fittings.giveWay(f);
  assert.strictEqual(f.flights.length, 10, 'two flights a storey, five storeys');
  assert.strictEqual(RC.buildingDamage.flightGone(body, 0), false);
  assert.strictEqual(RC.buildingDamage.floorGone(body, 1, 0, 18), false);
  assert.strictEqual(fittings.surfaceGone(body, -1.5, 14, 1.37), false, 'the flight stands');
  /* take out the half landing the first flights count on */
  f.notches = f.notches || [];
  f.notches.push([-3, 3, 1.6, 2.4, 11, 12.9]);
  fittings.giveWay(f);
  assert.strictEqual(RC.buildingDamage.floorGone(body, 0, 0, 12), true, 'the half landing went');
  assert.strictEqual(RC.buildingDamage.flightGone(body, 0), true, 'the left flight stranded');
  assert.strictEqual(RC.buildingDamage.flightGone(body, 1), true, 'the right flight stranded');
  assert.strictEqual(fittings.surfaceGone(body, -1.5, 14, 1.37), true, 'the surface refuses');
  assert.strictEqual(fittings.surfaceGone(body, 0, 18, 4), false, 'the upper landing stands');
});
