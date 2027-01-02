/* node --test real-car/test/*.test.js — the airfield buildings register
 * the frame they are actually put together from: the hangar's clear span
 * between its side walls, the terminal's piers, the tower's round shaft,
 * on every built instance, and js/building-damage.js cuts its bays and
 * storeys by that record. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the factories headless */
function town() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance: { now: () => 0 } };
  context.document = { createElement: () => ({ getContext: () => ink }) };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/airport.js'].forEach(load);
  ['js/models/civic-structure.js', 'js/models/airfield-structure.js'].forEach(load);
  return context;
}

/* the damage stack, with frameOf and held exported for the tests */
function damage() {
  const game = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
    'models/civic-structure', 'models/airfield-structure', 'models/structural-parts',
    'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
    'models/roof-debris', 'rotor-strike', 'world/building-registry', 'models/support-motion', 'building-damage'].forEach(name => {
    const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
      .replace('return { carve: carve,', 'return { frameOf: frameOf, held: held, carve: carve,');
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

/* a plain building body like the world places one: name, size, a shell */
function shell(game, name, size, structure, height) {
  const body = new game.THREE.Group();
  body.name = name;
  body.userData.size = size;
  if (structure) body.userData.structure = structure;
  body.add(new game.THREE.Mesh(
    new game.THREE.BoxGeometry(size.x, height, size.z).translate(0, height / 2, 0),
    new game.THREE.MeshBasicMaterial()));
  return body;
}

test('the wrapped factories register the airfield frames on every instance', () => {
  const t = town();
  const hangar = t.RC.models.buildings.airportHangar();
  assert.deepEqual(hangar.userData.structure.floors, [0, 7]);
  assert.equal(hangar.userData.structure.top, 7);
  const terminal = t.RC.models.airport.terminal();
  assert.equal(terminal.name, 'airport-terminal');
  assert.deepEqual(terminal.userData.structure.floors, [0, 6]);
  const tower = t.RC.models.airport.controlTower();
  assert.deepEqual(tower.userData.structure.floors, [0, 9.25]);
  assert.deepEqual(t.RC.models.airfieldStructure.wrapped.sort(),
    ['airport.controlTower', 'airport.terminal', 'buildings.airportHangar']);
});

test('the tower’s footprint is its round shaft, as a polygon', () => {
  const t = town();
  const outline = t.RC.models.airport.controlTower().userData.structure.outline;
  assert.equal(outline.length, 16);
  outline.forEach(p => {
    assert.ok(Math.abs(Math.hypot(p[0], p[1]) - 3) < 1e-9, 'r = 3: ' + p);
  });
});

test('the hangar’s column lines are its two side walls: one clear span', () => {
  const t = town();
  const record = t.RC.models.buildings.airportHangar().userData.structure;
  assert.deepEqual(record.columns.x, [-12.5, 12.5]);
  assert.deepEqual(record.columns.z, [-9, -4.5, 0, 4.5, 9]);
});

test('the damage frame cuts the registered hangar into panels along and bands up', () => {
  const g = damage(), RC = g.RC;
  const record = RC.models.airfieldStructure.frame('airportHangar');
  const f = RC.buildingDamage.frameOf(shell(g, 'airportHangar', { x: 25, z: 18, height: 7 }, record, 7));
  assert.ok(f.storeys > 1, 'bands up, not one storey to the 7 m eaves: ' + f.storeys);
  assert.ok(f.storey < 7, 'no band is the whole height');
  assert.equal(f.bays.length, 20, 'five panels across, four bays along');
  f.bays.forEach(b => {
    assert.ok(b.x1 - b.x0 <= 5 + 1e-9, 'no panel wider than about 5 m: ' + (b.x1 - b.x0));
  });
});

test('a record of just ground and top gives bands, not one storey', () => {
  const g = damage(), RC = g.RC;
  [['airport-terminal', { x: 20, z: 15, height: 8 }],
    ['control-tower', { x: 6, z: 6, height: 12 }]].forEach(([name, size]) => {
    const record = RC.models.airfieldStructure.frame(name);
    const f = RC.buildingDamage.frameOf(shell(g, name, size, record, size.height));
    assert.ok(f.storeys > 1, name + ' gives in bands, got ' + f.storeys);
    assert.ok(f.storey < size.height, name + ': no band is the whole height');
  });
});

test('one blast at the hangar front costs only the panels near it', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  const record = RC.models.airfieldStructure.frame('airportHangar');
  const body = shell(g, 'airportHangar', { x: 25, z: 18, height: 7 }, record, 7);
  const scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  const f = RC.buildingDamage.frameOf(body);
  const at = new THREE.Vector3(8, 1.5, 10.5);
  RC.buildingDamage.blast(at, 6, 600000);
  for (let i = 0; i < 240; i++) RC.buildingDamage.update(1 / 30);
  const broken = f.walls.filter(w => w.broken);
  assert.ok(broken.length > 0, 'the front is holed');
  assert.ok(broken.length <= 4, 'a few panels, not the whole 25 m side: ' + broken.length);
  broken.forEach(w => {
    const dx = Math.max(Math.min(w.ax, w.bx) - at.x, 0, at.x - Math.max(w.ax, w.bx));
    const dz = Math.max(Math.min(w.az, w.bz) - at.z, 0, at.z - Math.max(w.az, w.bz));
    assert.ok(Math.hypot(dx, dz) <= 6, 'only panels within the blast reach break');
  });
  const far = f.walls.find(w => w.side === 'z1' && !w.level && Math.max(w.ax, w.bx) < -7);
  assert.ok(far && !far.broken, 'the far end of the front still stands');
  const down = f.bays.filter(b => b.top < f.storeys);
  assert.strictEqual(down.length, 0, 'a front panel is cladding: the span behind it stands');
});

test('a bay whose supports are all gone is held by nothing', () => {
  const g = damage(), RC = g.RC;
  const record = RC.models.airfieldStructure.frame('airportHangar');
  const f = RC.buildingDamage.frameOf(shell(g, 'airportHangar', { x: 25, z: 18, height: 7 }, record, 7));
  const end = f.grid['0,3'];           /* the +Z end corner bay */
  const walls = Object.keys(end.walls).map(k => end.walls[k]);
  assert.equal(walls.length, 2, 'the side wall and the end wall');
  assert.ok(RC.buildingDamage.held(f, end, 0), 'as built it stands');
  walls.forEach(w => { w.broken = true; });
  assert.ok(!RC.buildingDamage.held(f, end, 0), 'with its supports gone it falls');
  /* its neighbour, still walled, stands */
  assert.ok(RC.buildingDamage.held(f, f.grid['0,2'], 0));
});

test('the hangar’s roof comes down only with what carries it, span by span', () => {
  const g = damage(), RC = g.RC;
  const record = RC.models.airfieldStructure.frame('airportHangar');
  const f = RC.buildingDamage.frameOf(shell(g, 'airportHangar', { x: 25, z: 18, height: 7 }, record, 7));
  const lost = () => f.bays.filter(b => !RC.buildingDamage.held(f, b, 0)).map(b => b.j);
  f.walls.filter(w => w.side.charAt(0) === 'z').forEach(w => { w.broken = true; });
  assert.strictEqual(lost().length, 0, 'both gable ends gone: nothing stood on them');
  f.grid['0,2'].walls.x0.broken = true;
  assert.strictEqual(lost().length, 0, 'one side panel gone: its neighbours span it');
  f.grid['0,3'].walls.x0.broken = true;
  assert.strictEqual([...new Set(lost())].sort().join(), '2,3', 'the two spans that rested there');
  assert.strictEqual(lost().length, 10, 'the whole width of each, and no more');
});
