const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

const FILES = ['data/map-graph', 'data/missions', 'data/parkedCars', 'data/placements', 'data/pois',
  'data/ambulance-calls', 'data/gang-territories', 'data/crew-encounters'];

function load() {
  const context = vm.createContext({ console });
  context.window = context;
  const run = name => loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  run('vendor/three.min');
  FILES.forEach(run);
  const RC = vm.runInContext('RC', context);
  const kerb = RC.data.parkedCars.slice();
  RC.models = {};
  RC.roads = { widths: { street: 12, arterial: 16, country: 8, highway: 24, ramp: 6 } };
  ['models/service-drive', 'world/city-lots', 'world/home-driveways', 'world/garden-boundaries'].forEach(run);
  return { RC, kerb };
}

test('plots with room get a drive to their own street, the same every time', () => {
  const { RC } = load();
  const drives = RC.homeDriveways.drives;
  assert.ok(drives.length > 15, drives.length + ' drives');
  assert.strictEqual(JSON.stringify(load().RC.homeDriveways.drives), JSON.stringify(drives));
  assert.ok(new Set(drives.map(d => d.row.surface)).size >= 3);
  for (const d of drives) {
    const lot = RC.cityLots.parcels.find(p => p.id === d.id);
    assert.ok(lot.built && lot.drive);
    const plan = RC.models.serviceDrive.plan(d.row);
    const out = lot.toWorld(0, 1);
    assert.ok(-(plan.inX * (out.x - lot.x) + plan.inZ * (out.z - lot.z)) > 0.99, d.id);
  }
});

test('cars stand on some drives, clear of the house, and none across a mouth', () => {
  const { RC, kerb } = load();
  const drives = RC.homeDriveways.drives, parked = drives.filter(d => d.car);
  assert.ok(parked.length > 4 && parked.length < drives.length, parked.length + ' cars');
  const list = RC.data.parkedCars;
  assert.ok(list.length - parked.length <= kerb.length);
  /* the cars that stay at the kerb are untouched */
  for (const e of list) if (e.edgeId !== 'drive') assert.ok(kerb.includes(e));
  for (const d of parked) {
    assert.ok(list.includes(d.car));
    const lot = RC.cityLots.parcels.find(p => p.id === d.id);
    const f = lot.footprint, a = lot.toWorld(f.x0, f.z0), b = lot.toWorld(f.x1, f.z1);
    const dx = Math.max(Math.min(a.x, b.x) - d.car.x, d.car.x - Math.max(a.x, b.x), 0);
    const dz = Math.max(Math.min(a.z, b.z) - d.car.z, d.car.z - Math.max(a.z, b.z), 0);
    assert.ok(Math.hypot(dx, dz) >= 1.7, d.id + ' has no room for its door');
  }
  for (const d of drives) {
    const p = RC.models.serviceDrive.plan(d.row);
    for (const e of list) {
      const x = e.x - p.x, z = e.z - p.z, inward = x * p.inX + z * p.inZ;
      assert.ok(!(inward > -3 && inward < 1 && Math.abs(x * p.inZ - z * p.inX) < p.width / 2 + 2), d.id);
    }
  }
});

test('no garden wall, fence or gate stands on a drive', () => {
  const { RC } = load();
  const layout = RC.gardenBoundaries.layout;
  const runs = layout.pieces.concat(layout.gates.map(g => ({ x: g.x + g.dx * g.length / 2,
    z: g.z + g.dz * g.length / 2, dx: Math.abs(g.dx), dz: Math.abs(g.dz), length: g.length })));
  assert.ok(runs.length > 100);
  for (const d of RC.homeDriveways.drives) {
    const p = RC.models.serviceDrive.plan(d.row);
    const end = (d.row.lot.x - p.x) * p.inX + (d.row.lot.z - p.z) * p.inZ;
    for (const q of runs) {
      for (const k of [-0.5, 0, 0.5]) {
        const x = q.x + q.dx * q.length * k - p.x, z = q.z + q.dz * q.length * k - p.z;
        const along = x * p.inX + z * p.inZ, side = Math.abs(x * p.inZ - z * p.inX);
        assert.ok(!(along > 0 && along < end - 0.1 && side < p.width / 2 - 0.05), d.id);
      }
    }
  }
});
