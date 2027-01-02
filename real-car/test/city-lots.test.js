const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

const FILES = ['data/map-graph', 'data/missions', 'data/parkedCars', 'data/placements', 'data/pois',
  'data/ambulance-calls', 'data/gang-territories', 'data/crew-encounters'];

function load(lots) {
  const context = vm.createContext({});
  context.window = context;
  const run = name => loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  FILES.forEach(run);
  const RC = vm.runInContext('RC', context);
  const before = JSON.stringify(RC.data.placements);
  if (lots) run('world/city-lots');
  return { RC, before };
}

const overlap = (a, b) => a.x0 < b.x1 - 0.05 && a.x1 > b.x0 + 0.05 && a.z0 < b.z1 - 0.05 && a.z1 > b.z0 + 0.05;

test('empty street frontage is filled the same way every time, off the roads and each other', () => {
  const { RC, before } = load(true);
  const parcels = RC.cityLots.parcels, built = parcels.filter(p => p.built);
  const old = JSON.parse(before);
  const corners = new Set(RC.data.placements.filter(p => p.corner).map(p => p.x + ',' + p.z));

  assert.ok(built.length > 60);
  assert.strictEqual(JSON.stringify(load(true).RC.cityLots.parcels), JSON.stringify(parcels));
  assert.strictEqual(JSON.stringify(RC.data.placements.slice(0, old.length)), before);
  assert.strictEqual(RC.data.placements.length, old.length + built.length);
  assert.strictEqual(new Set(parcels.map(p => p.id)).size, parcels.length);

  for (const p of built) {
    const b = p.bounds;
    for (const line of [-500, -400, -300, -200, -100]) {
      const clear = (line === -300 ? 8 : 6) + 3 - 0.06;
      assert.ok(b.x1 <= line - clear || b.x0 >= line + clear, `${p.id} reaches the street x=${line}`);
      assert.ok(b.z1 <= line - clear || b.z0 >= line + clear, `${p.id} reaches the street z=${line}`);
    }
    for (const q of parcels) {
      if (q === p) continue;
      /* a corner business may take a strip of a standing house's garden,
         never its walls or its path */
      if (corners.has(p.id) && !q.built) {
        for (const key of ['footprint', 'path']) {
          const a = q.toWorld(q[key].x0, q[key].z0), c = q.toWorld(q[key].x1, q[key].z1);
          const r = { x0: Math.min(a.x, c.x), x1: Math.max(a.x, c.x), z0: Math.min(a.z, c.z), z1: Math.max(a.z, c.z) };
          assert.ok(!overlap(b, r), `${p.id} stands on ${q.id}`);
        }
      } else assert.ok(!overlap(b, q.bounds), `${p.id} overlaps ${q.id}`);
    }
    for (const key of ['path', 'side', 'drive', 'yard', 'pool']) {
      if (p[key]) assert.ok(!overlap(p[key], p.footprint), `${p.id}: ${key} is under the building`);
    }
    if (p.pool && p.drive) assert.ok(!overlap(p.pool, p.drive));
    /* the front of the plot is its nearest point to the street */
    const front = p.toWorld(0, p.path.z1), f = p.frontage;
    assert.ok(Math.abs((f.z0 === f.z1 ? front.z - f.z0 : front.x - f.x0)) < 0.01);
  }
  for (const m of [...Object.values(RC.data.pois), ...Object.values(RC.data.ambulanceCalls)]) {
    for (const p of built) {
      const b = p.bounds;
      assert.ok(!(m.x > b.x0 && m.x < b.x1 && m.z > b.z0 && m.z < b.z1), `${p.id} covers a marked spot`);
    }
  }
  assert.ok(built.some(p => p.district === 'centre' && p.kind === 'frontage'));
  assert.ok(built.some(p => p.district === 'outer' && p.pool));
});

test('ground outside town is kept free for a run-down suburb', () => {
  const { RC } = load(true);
  const { rundown, suburb } = RC.cityLots;
  assert.strictEqual(rundown.length, 20);
  assert.strictEqual(new Set(rundown.map(p => p.id)).size, 20);
  for (const p of rundown) {
    const b = p.bounds;
    assert.strictEqual(p.district, 'rundown');
    assert.ok(b.x0 >= suburb.x0 - 0.01 && b.x1 <= suburb.x1 + 0.01 &&
      b.z0 >= suburb.z0 - 0.01 && b.z1 <= suburb.z1 + 0.01, p.id);
    for (const q of rundown) if (q !== p) assert.ok(!overlap(b, q.bounds), `${p.id} overlaps ${q.id}`);
  }
  for (const p of RC.data.placements) {
    assert.ok(!(p.x > suburb.x0 && p.x < suburb.x1 && p.z > suburb.z0 && p.z < suburb.z1),
      `${p.model} stands in the suburb`);
  }
});
