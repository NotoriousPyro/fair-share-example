const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

const FILES = ['data/map-graph', 'data/missions', 'data/parkedCars', 'data/placements', 'data/pois',
  'data/ambulance-calls', 'data/gang-territories', 'data/crew-encounters'];

function load() {
  const context = vm.createContext({ console: { warn() {}, log: console.log } });
  context.window = context;
  const run = name => vm.runInContext(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  run('vendor/three.min');
  FILES.forEach(run);
  run('world/city-lots');
  const RC = vm.runInContext('RC', context);
  RC.three = vm.runInContext("THREE", context);
  RC.core = { weak: true, input: { keys: {} } };
  run('world/garden-boundaries');
  return { RC, context };
}

const rect = (lot, r) => {
  const a = lot.toWorld(r.x0, r.z0), b = lot.toWorld(r.x1, r.z1);
  return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
};
const ends = p => [p.x - p.dx * p.length / 2, p.x + p.dx * p.length / 2,
  p.z - p.dz * p.length / 2, p.z + p.dz * p.length / 2];
const crosses = (p, k) => {
  const [x0, x1, z0, z1] = ends(p);
  return x0 < k.x1 - 0.06 && x1 > k.x0 + 0.06 && z0 < k.z1 - 0.06 && z1 > k.z0 + 0.06;
};

test('boundaries leave houses, drives, paths and streets free, and never run twice', () => {
  const { RC } = load();
  const { pieces, gates } = RC.gardenBoundaries.layout;
  const lots = RC.cityLots.parcels.filter(p => p.built);
  assert.ok(pieces.length > 500 && gates.length > 30, `${pieces.length} pieces, ${gates.length} gates`);
  assert.ok(new Set(pieces.map(p => p.style)).size >= 6);
  for (const p of pieces) {
    assert.ok(p.length <= 2.41);
    for (const lot of lots) {
      assert.ok(!crosses(p, rect(lot, lot.footprint)), 'through a house');
      if (lot.drive) assert.ok(!crosses(p, rect(lot, lot.drive)), 'across a drive');
    }
    const [x0, x1, z0, z1] = ends(p);
    for (const line of [-500, -400, -300, -200, -100]) {
      const clear = (line === -300 ? 8 : 6) + 3 - 0.1;
      assert.ok(x1 <= line - clear || x0 >= line + clear, 'on a street');
      assert.ok(z1 <= line - clear || z0 >= line + clear, 'on a street');
    }
  }
  for (let i = 0; i < pieces.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = pieces[i], b = pieces[j];
      if (a.dx !== b.dx || Math.abs(a.dx ? a.z - b.z : a.x - b.x) > 0.7) continue;
      const apart = Math.abs(a.dx ? a.x - b.x : a.z - b.z) - (a.length + b.length) / 2;
      assert.ok(apart > -0.05, 'two runs on one line');
    }
  }
  for (const g of gates) {
    const mid = { x: g.x + g.dx * g.length / 2, z: g.z + g.dz * g.length / 2 };
    assert.ok(!pieces.some(p => crosses(p, { x0: mid.x - 0.4, x1: mid.x + 0.4, z0: mid.z - 0.4, z1: mid.z + 0.4 })),
      'fence in the gateway of ' + g.id);
  }
});

test('a gate opens and shuts, a piece breaks only when hit hard, and both come back', () => {
  const { RC } = load();
  const root = vm.runInContext('new THREE.Group()', load().context);
  const B = RC.gardenBoundaries;
  B.build(root);
  const solids = root.children[0].userData.solids, n = B.layout.pieces.length;
  const piece = solids[B.layout.pieces.findIndex(p => p.style === 'brick')];
  assert.strictEqual(piece.smash(3, 1, 0), false);
  assert.strictEqual(piece.gone(), false);
  assert.strictEqual(piece.smash(12, 1, 0), true);
  assert.strictEqual(piece.gone(), true);
  assert.strictEqual(solids.filter(s => s.gone()).length, 1, 'only that piece');

  const gate = B.layout.gates[0], door = solids[n];
  RC.player = { state: { mode: 'foot', pos: { x: gate.x + gate.dx * 0.8 + 0.8 * gate.inZ, z: gate.z + gate.dz * 0.8 - 0.8 * gate.inX } }, touch: () => true };
  RC.data.inputMap = { keys: { interact: ['KeyE'] } };
  assert.strictEqual(B.hint().label, 'Open');
  RC.core.input.keys.KeyE = true;
  for (let i = 0; i < 60; i++) B.update(1 / 60);
  assert.strictEqual(door.gone(), true);
  assert.strictEqual(B.hint().label, 'Close');
  B.clear();
  assert.strictEqual(solids.filter(s => s.gone()).length, 0);
});

test('a touch screen played with the keyboard is told the key, as it has no button', () => {
  const { RC, context } = load();
  const B = RC.gardenBoundaries, classes = new Set(), made = [];
  B.build(vm.runInContext('new THREE.Group()', context));
  context.document = {
    body: { appendChild: e => made.push(e), classList: { contains: c => classes.has(c) } },
    createElement: () => ({ style: {}, textContent: '' })
  };
  const gate = B.layout.gates[0];
  RC.player = { state: { mode: 'foot', pos: { x: gate.x + gate.dx * 0.8 + 0.8 * gate.inZ, z: gate.z + gate.dz * 0.8 - 0.8 * gate.inX } }, touch: () => true };
  RC.data.inputMap = { keys: { interact: ['KeyE'] } };
  B.update(0.02);
  assert.strictEqual(made.length, 0, 'fingers have the button');
  classes.add('keys-play');
  B.update(0.02);
  assert.strictEqual(made[0].textContent, 'E · Open gate');
});

test('a wall, a panel or a hedge hides what is below its top, until it is broken', () => {
  const { RC } = load();
  const pieces = RC.gardenBoundaries.layout.pieces;
  const look = (p, y) => RC.gardenBoundaries.hidden(
    { x: p.x - p.dz * 2, y, z: p.z + p.dx * 2 }, { x: p.x + p.dz * 2, y, z: p.z - p.dx * 2 });
  const brick = pieces.find(p => p.style === 'brick');
  assert.ok(Math.abs(look(brick, 0.8) - 2) < 0.01, 'crouched behind brick');
  /* an officer's eye (1.56 m) across the street; the middle of the player's
     head as measured in the game, standing and crouched */
  const STANDS = 1.71, CROUCHES = 1.09;
  const sees = (style, head) => {
    const p = pieces.find(q => q.style === style);
    return RC.gardenBoundaries.hidden({ x: p.x - p.dz * 12, y: 1.56, z: p.z + p.dx * 12 },
      { x: p.x + p.dz * 0.5, y: head, z: p.z - p.dx * 0.5 }) === null;
  };
  assert.ok(sees('lowBrick', STANDS), 'standing behind a low wall');
  assert.ok(!sees('lowBrick', CROUCHES), 'crouched behind a low wall');
  assert.ok(!sees('brick', STANDS) && !sees('panel', STANDS), 'standing behind a tall one');
  assert.ok(look(pieces.find(p => p.style === 'hedge'), 0.8) !== null);
  assert.strictEqual(look(pieces.find(p => p.style === 'picket'), 0.5), null, 'gaps to look through');
  /* built, and one run over */
  const root = new RC.three.Group();
  RC.gardenBoundaries.build(root);
  const i = pieces.indexOf(brick), solid = root.children[0].userData.solids[i];
  assert.ok(solid.smash(20, brick.dz, -brick.dx));
  assert.strictEqual(look(brick, 0.8), null, 'nothing left to hide behind');
});

test('timber and leaves let a bullet through, brick and iron stop it', () => {
  const { RC } = load();
  const { pieces, gates } = RC.gardenBoundaries.layout;
  /* the material rule js/weapons.js reads as userData.softCover on the meshes */
  const SURFACE = { picket: 'wood', rail: 'plain', metal: 'plain', panel: 'wood',
    lowBrick: 'brick', brick: 'brick', lowHedge: 'hedge', hedge: 'hedge' };
  const SOFT = { wood: true, hedge: true };
  const root = new RC.three.Group();
  RC.gardenBoundaries.build(root);
  const holder = root.children[0];
  const cell = p => Math.floor(p.x / 100) + ':' + Math.floor(p.z / 100);
  /* runs batch per cell and surface, so each batch carries one flag */
  const want = {};
  pieces.forEach(p => { want[cell(p) + '|' + SURFACE[p.style]] = !!SOFT[SURFACE[p.style]]; });
  const got = [];
  holder.traverse(o => { if (o.name === 'garden-run') got.push(!!o.userData.softCover); });
  assert.deepStrictEqual(got.sort(), Object.keys(want).map(k => want[k]).sort(),
    'every run batch answers with its material');
  /* gate leaves: pickets let a bullet through, metal bars stop it */
  const gGot = [];
  holder.traverse(o => { if (o.name === 'garden-gate') gGot.push(!!o.userData.softCover); });
  /* Array.from keeps the comparison in this realm: layout arrays come from the vm */
  assert.deepStrictEqual(gGot.sort(), Array.from(gates, g => !!SOFT[SURFACE[g.style]]).sort(),
    'every gate leaf answers with its material');
  /* a piece on the ground keeps its material answer */
  const before = holder.children.length;
  const brick = pieces.find(p => p.style === 'brick');
  const picket = pieces.find(p => p.style === 'picket');
  const solids = holder.userData.solids;
  assert.ok(solids[pieces.indexOf(brick)].smash(20, brick.dz, -brick.dx));
  assert.ok(solids[pieces.indexOf(picket)].smash(20, picket.dz, -picket.dx));
  const fallen = Array.from(holder.children.slice(before), o => !!o.userData.softCover).sort();
  assert.deepStrictEqual(fallen, [false, true], 'fallen brick is hard, fallen picket is soft');
});

/* one machine of a LAN game: the boundaries, and what it sends and hears */
function machine(role) {
  const { RC, context } = load(), on = {}, sent = [], rails = new Map();
  RC.models = { outerSuburb: {
    lay: (i, side) => rails.set(i, side), fallen: () => [...rails], reset: () => rails.clear() } };
  RC.lan = { id: role === 'host' ? 1 : 2, role, define: (type, spec) => { RC.lan.valid = spec.valid; },
    on: (type, fn) => { (on[type] = on[type] || []).push(fn); },
    send: (type, message, to) => sent.push([message, to]) };
  const B = RC.gardenBoundaries, root = vm.runInContext('new THREE.Group()', context);
  B.init();
  B.build(root);
  const emit = (type, ...args) => (on[type] || []).forEach(fn => fn(...args));
  const holder = root.children[0];
  return { B, RC, sent, rails, emit, solids: holder.userData.solids,
    fallen: () => holder.children.filter(c => c.type === 'Mesh' && c.name !== 'garden-run') };
}

test('friends find the same fences broken, falling the same way, and start clean', () => {
  const host = machine('host'), guest = machine('guest');
  const i = host.B.layout.pieces.findIndex(p => p.style === 'brick'), piece = host.B.layout.pieces[i];
  guest.emit('welcome');
  host.solids[i].smash(12, piece.dz, -piece.dx);
  host.B.railFell(3, -1);
  host.rails.set(3, -1);
  assert.deepStrictEqual(host.sent.length, 2);
  host.sent.forEach(([m]) => guest.emit('garden', JSON.parse(JSON.stringify(m))));
  assert.strictEqual(guest.solids[i].gone(), true);
  assert.strictEqual(guest.rails.get(3), -1);
  guest.B.update(1);
  host.B.update(1);
  assert.strictEqual(guest.fallen()[0].quaternion.toArray().join(), host.fallen()[0].quaternion.toArray().join());

  /* one who comes late hears it all, a little each frame */
  const late = machine('guest');
  late.solids[i + 1].smash(20, 1, 1);      /* broken in his own town before */
  late.emit('welcome');
  assert.strictEqual(late.solids[i + 1].gone(), false, 'no phantom gap');
  host.sent.length = 0;
  host.emit('join', 4);
  host.B.update(0.02);
  assert.ok(host.sent.length && host.sent.every(([, to]) => to === 4));
  host.sent.forEach(([m]) => late.emit('garden', JSON.parse(JSON.stringify(m))));
  assert.strictEqual(late.solids[i].gone(), true);
  assert.strictEqual(late.rails.get(3), -1);
  late.emit('end');
  assert.strictEqual(late.solids[i].gone(), false);
  assert.strictEqual(late.rails.size, 0);
});

test('a chunk whose geometry lost its index still breaks and mends without throwing', () => {
  const { RC, context } = load();
  const root = vm.runInContext('new THREE.Group()', context);
  const B = RC.gardenBoundaries;
  B.build(root);
  const holder = root.children[0];
  const solids = holder.userData.solids;
  /* the browser can hand back chunk meshes whose geometry.index is null;
     strip every chunk's index to simulate the worst case */
  let chunks = 0;
  holder.traverse(o => { if (o.name === 'garden-run') { o.geometry.index = null; chunks++; } });
  assert.ok(chunks > 0, 'garden-run chunks exist');
  /* smash several pieces — none may throw, all must still fall */
  let smashed = 0;
  for (let i = 0; i < B.layout.pieces.length && smashed < 5; i++) {
    const p = B.layout.pieces[i];
    if (solids[i].gone()) continue;
    solids[i].smash(20, p.dz, -p.dx);
    assert.strictEqual(solids[i].gone(), true, 'piece ' + i + ' is down');
    smashed++;
  }
  assert.ok(smashed >= 5, 'smashed ' + smashed + ' pieces without throwing');
  /* the smash must have restored geometry.index on the affected chunks
     so the gap is visible, not just logically gone */
  let restored = 0;
  holder.traverse(o => { if (o.name === 'garden-run' && o.geometry.index) restored++; });
  assert.ok(restored > 0, 'at least one chunk had its index restored');
  /* and clear() must mend them all without throwing either */
  B.clear();
  assert.strictEqual(solids.filter(s => s.gone()).length, 0, 'all mended');
});
