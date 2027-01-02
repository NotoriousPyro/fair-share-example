/* node --test real-car/test/*.test.js — the civic buildings register the
 * frame they are actually put together from: their real floor elevations,
 * footprint, column lines and core, on every built instance, and
 * js/building-damage.js cuts its bays and storeys by that record. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the factories headless, with the detail module for the shared floors */
function town() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance: { now: () => 0 } };
  context.document = { createElement: () => ({ getContext: () => ink }) };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/airport.js'].forEach(load);
  context.RC.models.armyBunker = { build: () => new context.THREE.Group() };
  ['js/models/civic-detail.js', 'js/models/civic-structure.js', 'js/models/airfield-structure.js'].forEach(load);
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
    'models/roof-debris', 'rotor-strike', 'world/building-registry', 'building-damage'].forEach(name => {
    const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
      .replace('return { carve: carve,', 'return { frameOf: frameOf, held: held, settleFrame: shed, carve: carve,');
    loadScript.run(source, game);
  });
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

test('the wrapped factories register the actual floors on every instance', () => {
  const t = town();
  const h = t.RC.models.buildings.hospital();
  assert.deepEqual(h.userData.structure.floors, [0, 4, 8, 12, 16, 20, 24]);
  assert.equal(h.userData.structure.top, 24);
  assert.deepEqual(t.RC.models.buildings.clinic().userData.structure.floors, [0, 3.5, 7]);
  assert.deepEqual(t.RC.models.buildings.station().userData.structure.floors, [0, 3, 6, 9]);
  assert.deepEqual(t.RC.models.civicStructure.wrapped.sort(),
    ['buildings.clinic', 'buildings.hospital', 'buildings.station']);
});

test('each instance owns its copy, and the record is plain data', () => {
  const t = town();
  const a = t.RC.models.buildings.hospital(), b = t.RC.models.buildings.hospital();
  a.userData.structure.floors.push(99);
  a.userData.structure.columns.x.push(99);
  assert.deepEqual(b.userData.structure.floors, [0, 4, 8, 12, 16, 20, 24]);
  assert.deepEqual(b.userData.structure.columns.x, [-30, -18, -6, 6, 18, 30]);
  assert.deepEqual(JSON.parse(JSON.stringify(b.userData.structure)), b.userData.structure);
});

test('the floors agree with the detail module’s shared slab list', () => {
  const t = town();
  [['hospital', t.RC.models.buildings.hospital()],
    ['clinic', t.RC.models.buildings.clinic()],
    ['station', t.RC.models.buildings.station()]].forEach(([name, body]) => {
    assert.deepEqual(body.userData.structure.floors, t.RC.models.civicDetail.floors(name), name);
  });
});

test('the damage frame cuts the hospital by its actual floors and column lines', () => {
  const g = damage(), RC = g.RC;
  const record = RC.models.civicStructure.frame('hospital');
  const f = RC.buildingDamage.frameOf(shell(g, 'hospital', { x: 60, z: 50, height: 24 }, record, 24));
  assert.equal(f.storeys, 6, 'six floors of 4 m, not a guess from the drawn height');
  assert.equal(f.storey, 4);
  assert.equal(f.rise, 4);
  assert.equal(f.bays.length, 25, 'the 6 by 6 column lines make 5 by 5 bays');
  assert.equal(f.bays.filter(b => b.coreBay).length, 9, 'the central 3 by 3 bays are the core');
  /* a body with no registered frame still cuts by the drawn height */
  const plain = RC.buildingDamage.frameOf(shell(g, 'clinic', { x: 18, z: 14, height: 7 }, null, 7));
  assert.ok(plain.storeys >= 1 && plain.storey > 0);
});

test('the core bay hangs on one standing neighbour, an ordinary inner bay needs a pair', () => {
  const g = damage(), RC = g.RC;
  /* the same grid, but the core is only the centre bay */
  const record = { floors: [0, 4], top: 4,
    outline: [[-30, 25], [30, 25], [30, -25], [-30, -25]],
    columns: { x: [-30, -18, -6, 6, 18, 30], z: [-25, -19.2, -6.4, 6.4, 19.2, 25] },
    core: { x0: -6, x1: 6, z0: -6.4, z1: 6.4 } };
  const f = RC.buildingDamage.frameOf(shell(g, 'hospital', { x: 60, z: 50, height: 4 }, record, 4));
  const centre = f.grid['2,2'];
  assert.ok(centre.coreBay);
  /* three of its neighbours come down, one still stands */
  f.grid['1,2'].top = 0;
  f.grid['3,2'].top = 0;
  f.grid['2,1'].top = 0;
  /* with one column left under the core bay: two would hold it by
     themselves */
  f.columns.forEach(c => { c.broken = !(c.x === 6 && c.z === 6.4); });
  assert.ok(RC.buildingDamage.held(f, centre, 0), 'the core spans to the one side left');
  /* the ordinary inner bay (1,1) has one standing neighbour on each axis,
     but never a standing opposite pair */
  assert.ok(!f.grid['1,1'].coreBay);
  assert.ok(!RC.buildingDamage.held(f, f.grid['1,1'], 0));
});

/* the hospital, with the entry points a blast and a floor's support go by */
function hospital() {
  const g = damage(), record = g.RC.models.civicStructure.frame('hospital');
  const f = g.RC.buildingDamage.frameOf(shell(g, 'hospital', { x: 60, z: 50, height: 24 }, record, 24));
  const held = (key, level = 0) => g.RC.buildingDamage.held(f, f.grid[key], level);
  const post = (x, z, level = 0) => f.columns.find(c => c.x === x && c.z === z && c.level === level);
  return { g, f, held, post };
}

test('inner columns stand on the column lines and carry the floors down', () => {
  const { f, post } = hospital();
  assert.equal(f.columns.length, 4 * 4 * 6);
  assert.ok(post(-6, -6.4).force > 4 * post(-6, -6.4, 5).force, 'each floor adds to the one below');
  assert.ok(f.columns.every(c => c.stress < 1), 'none is near giving way while all stands');
});

test('columns keep a roof up without cladding; each span falls when its own support goes', () => {
  const { f, held, post } = hospital();
  f.walls.forEach(w => { w.broken = true; });
  assert.ok(held('1,1') && held('3,3') && held('2,0'), 'the frame holds without its walls');
  assert.ok(!held('0,0'), 'a corner with one column does not');
  /* bay 1,1 lies between x -18..-6 and z -19.2..-6.4 */
  post(-18, -19.2).broken = post(-6, -19.2).broken = true;
  assert.ok(held('1,1'), 'two columns still bear it');
  post(-18, -6.4).broken = true;
  assert.ok(held('1,1'), 'in the stiff core, one with its neighbours does');
  post(-6, -6.4).broken = true;
  assert.ok(!held('1,1'), 'none does not');
  assert.ok(!held('1,1', 3), 'nor the floors stacked over it');
  assert.ok(held('3,3') && held('2,2'), 'spans away from it stay');
});

test('a lost column loads its neighbours more; a span with none left leans on nobody', () => {
  const { g, f, post } = hospital();
  const before = post(-6, -6.4).force;
  post(-18, -6.4).broken = true;
  g.RC.buildingDamage.settleFrame(f);
  assert.ok(post(-6, -6.4).force > before);
  [[-18, -19.2], [-6, -19.2], [-6, -6.4]].forEach(p => { post(...p).broken = true; });
  g.RC.buildingDamage.settleFrame(f);
  assert.ok(f.walls.every(w => !(w.stress >= 1)), 'the walls round it are not crushed');
});

test('a column holds against a bump and gives way to enough driven into it', () => {
  const { g } = hospital();
  const body = shell(g, 'hospital', { x: 60, z: 50, height: 24 }, g.RC.models.civicStructure.frame('hospital'), 24);
  const hit = joules => g.RC.buildingDamage.column(body, 0, joules);
  const standing = () => g.RC.buildingDamage.columns(body)[0].standing;
  assert.equal(hit(20000), 0);
  assert.equal(hit(200000), 0, 'worn, not broken');
  assert.ok(standing());
  const cost = hit(500000);
  assert.ok(cost > 30000 && cost < 500000, 'takes what was left of it: ' + cost);
  assert.ok(!standing());
  assert.equal(hit(500000), 0, 'once only');
});
