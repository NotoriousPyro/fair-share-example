/* node --test real-car/test/*.test.js — the airfield fittings: the terminal's
 * and the control tower's panes as parts at their actual levels and supports,
 * a struck pane cut out of the visible glass (the rest still transparent),
 * and the tower's flights and landings dropping through the shared stairs
 * path when their wall gives way, so walking cannot use a fallen flight. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

/* the factories headless, with the rooms turn and the fittings wrap */
function town() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance: { now: () => 0 } };
  context.document = { createElement: () => ({ getContext: () => ink }) };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/airport.js',
    'js/models/civic-structure.js', 'js/models/civic-detail.js', 'js/models/airfield-structure.js',
    'js/models/residential-spans.js', 'js/models/residential-stairs.js',
    'js/models/landmark-damage.js', 'js/models/airport-rooms.js',
    'js/models/pane-fittings.js', 'js/models/airfield-fittings.js'].forEach(load);
  return context;
}

/* the damage stack, with frameOf exported for the tests */
function damage() {
  const game = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
    'models/civic-structure', 'models/airfield-structure', 'models/structural-parts',
    'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
    'models/roof-debris', 'models/house-structure', 'models/residential-spans',
    'models/residential-stairs', 'models/pane-fittings', 'models/airfield-fittings', 'rotor-strike',
    'world/building-registry', 'models/support-motion', 'building-damage'].forEach(name => {
    const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
      .replace('return { carve: carve,', 'return { frameOf: frameOf, carve: carve,');
    loadScript.run(source, game);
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

/* a plain body like the world places one, with the tower's premises plan */
function towerBody(game) {
  const { THREE, RC } = game;
  const body = new THREE.Group();
  body.name = 'control-tower';
  body.userData.size = { x: 6, z: 6, height: 12 };
  body.userData.structure = JSON.parse(JSON.stringify(RC.models.airfieldStructure.frame('control-tower')));
  body.userData.floorY = 0.08;
  const RISE = (9.25 - 0.08) / 3;
  const flights = [], openings = [];
  [1, 2, 3].forEach(k => {
    flights.push({ x0: -1.9, x1: -0.95, zBottom: 1.1, zTop: -1.1,
      from: (k - 1) * RISE, to: k * RISE, steps: 16 });
    openings.push({ level: k, x0: -1.9, z0: -1.1, x1: -0.95, z1: 1.1 });
  });
  body.userData.plan = { commercial: true, floorY: 0.08, front: { x: 0, z: 2.94 },
    outline: [[-2, 2.94], [2, 2.94], [2, -2], [-2, -2]],
    stairs: { side: -1, levels: [0, RISE, RISE * 2, RISE * 3], flights: flights,
      openings: openings, landings: [] } };
  body.add(new THREE.Mesh(new THREE.BoxGeometry(6, 12, 6).translate(0, 6, 0),
    new THREE.MeshBasicMaterial()));
  return body;
}

test('every terminal and tower built carries its panes at their actual levels and supports', () => {
  const t = town(), RC = t.RC, fittings = RC.models.airfieldFittings;
  const terminal = RC.models.airport.terminal();
  const panes = fittings.panes(terminal);
  assert.ok(panes.length >= 2, 'the west windows are panes: ' + panes.length);
  assert.strictEqual(terminal.userData.airfieldPanes.length, panes.length, 'plain data on the shell');
  JSON.parse(JSON.stringify(terminal.userData.airfieldPanes));   /* JSON-safe */
  panes.forEach(p => {
    assert.ok(p.id && p.supports.length > 0, 'a stable id and supports: ' + p.id);
    assert.strictEqual(p.shape.length, 6);
    assert.ok(p.level >= 0 && typeof p.floor === 'number');
  });
  /* the west windows stand at the ground floor between the piers */
  const west = panes.filter(p => p.nz > 0.5);
  assert.ok(west.length >= 2, 'west panes face +z in the shell: ' + west.length);
  west.forEach(p => {
    assert.strictEqual(p.floor, 0);
    assert.ok(p.supports.some(s => /^x=/.test(s)), 'between the piers: ' + p.supports);
  });
  /* the frame record turns with the model inside the shell */
  const outline = terminal.userData.structure.outline;
  const xs = outline.map(p => p[0]), zs = outline.map(p => p[1]);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - terminal.userData.size.x) < 0.01,
    'the outline is the shell\'s footprint');
  assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - terminal.userData.size.z) < 0.01);

  const tower = RC.models.airport.controlTower();
  const cab = fittings.panes(tower);
  assert.strictEqual(cab.length, 8, 'the cab is eight sections between its mullions');
  cab.forEach(p => {
    assert.ok(p.curved);
    assert.strictEqual(p.floor, 9.25, 'the cab floor is its actual level');
    assert.strictEqual(p.supports.slice(2).join(','), 'cab-floor');
    assert.ok(/^mullion\d$/.test(p.supports[0]));
  });
  /* building-damage reads the cab sections as the tower's windows */
  const wins = RC.models.landmarkDamage.windows('control-tower');
  assert.strictEqual(wins.length, 8);
  assert.ok(wins.every(w => w.clear === true), 'the cab glass breaks clear');
});

test('a struck pane comes out of the visible glass, and clear puts it back', () => {
  const t = town(), RC = t.RC, fittings = RC.models.airfieldFittings, THREE = t.THREE;
  const tower = RC.models.airport.controlTower();
  const cab = fittings.panes(tower);
  const mesh = cab[0].mesh;
  const material = mesh.material;
  const triangles = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const before = triangles(mesh.geometry);
  const win = { x: cab[0].x, y: cab[0].y, z: cab[0].z, nx: cab[0].nx, nz: cab[0].nz,
    w: cab[0].w, h: cab[0].h };
  assert.strictEqual(fittings.struck(tower, win, 1), true, 'the blow lands on the section');
  RC.models.paneFittings.flush();   /* the cut is batched per glass mesh */
  assert.ok(triangles(mesh.geometry) < before, 'its triangles are cut out: ' +
    triangles(mesh.geometry) + ' of ' + before);
  assert.ok(triangles(mesh.geometry) > 0, 'the rest of the cab still stands');
  assert.strictEqual(mesh.material, material, 'the material is untouched');
  assert.ok(material.transparent, 'the surviving glazing stays transparent');
  assert.strictEqual(fittings.struck(tower, win, 1), false, 'the same pane does not break twice');
  fittings.clear(tower);
  assert.strictEqual(triangles(mesh.geometry), before, 'clear puts the glass back');
  assert.strictEqual(cab[0].gone, false);

  /* a new game puts everything back, and the same tower stands on */
  fittings.clear(null);
  fittings.struck(tower, win, 1);
  fittings.clear(tower);
  assert.strictEqual(triangles(mesh.geometry), before, 'still restored after a reset of all');

  /* a flat pane: the terminal's west glass loses its quad */
  const terminal = RC.models.airport.terminal();
  const west = fittings.panes(terminal).filter(p => p.nz > 0.5)[0];
  const glass = west.mesh;
  const verts = g => g.attributes.position.count;
  const v0 = verts(glass.geometry);
  assert.strictEqual(fittings.struck(terminal,
    { x: west.x, y: west.y, z: west.z, nx: west.nx, nz: west.nz, w: west.w, h: west.h }, 1), true);
  RC.models.paneFittings.flush();
  assert.strictEqual(verts(glass.geometry), v0 - 6, 'one quad of six corners comes out');
  fittings.clear(terminal);
  assert.strictEqual(verts(glass.geometry), v0);
});

test('the tower flights fall when their wall gives way, and walking cannot use them', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  const body = towerBody(g);
  const scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  const f = RC.buildingDamage.frameOf(body);
  assert.ok(f.walls.length > 0);
  assert.strictEqual(RC.buildingDamage.flightGone(body, 0), false, 'nothing has fallen yet');
  /* a blast against the shaft wall the flights hang on, at the first landing */
  const at = new THREE.Vector3(-3, 3.2, 0);
  RC.buildingDamage.blast(at, 5, 900000);
  for (let i = 0; i < 240; i++) RC.buildingDamage.update(1 / 30);
  const broken = f.walls.filter(w => w.broken);
  assert.ok(broken.length > 0, 'the shaft wall is holed');
  const fallen = [0, 1, 2].filter(k => RC.buildingDamage.flightGone(body, k));
  assert.ok(fallen.length > 0, 'a flight whose support went comes down: ' + fallen);
  /* the landing under it goes with it, so the floor is gone to walk on;
     probed beside the stair well, where a landing section really lies */
  const landings = [1, 2, 3].filter(k =>
    RC.buildingDamage.floorGone(body, k, -1.4, 1.5));
  assert.ok(landings.length > 0, 'a landing is gone: ' + landings);
  assert.strictEqual(RC.buildingDamage.floorGone(body, 3, -1.4, 1.5), false,
    'the top landing, whose wall still stands, stays');
});

test('a light scrape cracks terminal glass in its frame; a hard hit opens it', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  g.document = { createElement: () => ({ getContext: () => ink }) };
  const load = file => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), g);
  ['models/broken-pane.js', 'models/airport.js', 'models/airport-rooms.js',
    'models/pane-fittings.js', 'models/airfield-fittings.js'].forEach(load);
  RC.glassCrack = { texture: () => new THREE.Texture() };
  RC.homes = { list: [] };         /* the hard hit holes the wall as well */
  const scene = new THREE.Scene();
  RC.core = { scene };
  const terminal = RC.models.airport.terminal();
  scene.add(terminal);
  const west = RC.models.airfieldFittings.panes(terminal).filter(p => p.nz > 0.5)[0];
  const shell = () => west.mesh.geometry.attributes.position.count;
  const whole = shell();
  terminal.updateMatrixWorld(true);
  const at = terminal.localToWorld(new THREE.Vector3(west.x, 0, west.z + 0.1));
  const out = new THREE.Vector3(0, 0, 1).transformDirection(terminal.matrixWorld);
  const drive = speed => RC.buildingDamage.hit(terminal,
    { x: at.x, z: at.z, nx: out.x, nz: out.z }, speed);

  drive(2);
  const broken = scene.getObjectByName('broken-pane');
  assert.ok(broken, 'the scrape cracks the pane');
  assert.strictEqual(shell(), whole, 'the glass stays in its frame');

  drive(12);
  assert.strictEqual(shell(), whole - 6, 'the struck section comes out of the shell');
  const standing = broken.children.find(m => m.material.opacity === 0.22);
  assert.ok(standing && standing.visible, 'the rest of the pane still hangs in the frame');
  drive(2);
  assert.strictEqual(shell(), whole - 6, 'another scrape takes no second section');
});
