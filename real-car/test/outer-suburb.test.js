const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

function load() {
  const context = vm.createContext({});
  context.window = context;
  const run = name => vm.runInContext(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  ['data/map-graph', 'data/missions', 'data/parkedCars', 'data/placements', 'data/pois',
    'data/ambulance-calls', 'data/gang-territories', 'data/crew-encounters',
    'world/city-lots', 'world/outer-suburb'].forEach(run);
  return vm.runInContext('RC', context);
}

test('the estate stands on its own ground, clear of roads, lanes and each other', () => {
  const RC = load();
  const { homes, lanes, name } = RC.outerSuburb, area = RC.cityLots.suburb;
  assert.strictEqual(name, 'Mill Lane');
  assert.ok(homes.length >= 12);
  assert.strictEqual(new Set(homes.map(p => p.x + ',' + p.z)).size, homes.length);
  /* the footprint buildings.house() gives these variants, turned */
  const rects = homes.map(p => {
    const turned = Math.abs(Math.sin(p.rotationY)) > 0.5, w = turned ? 8 : 10, d = turned ? 10 : 8;
    return { x0: p.x - w / 2, x1: p.x + w / 2, z0: p.z - d / 2, z1: p.z + d / 2 };
  });
  const overlap = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
  rects.forEach((a, i) => {
    assert.ok(RC.data.placements.includes(homes[i]));
    assert.ok(a.x0 >= area.x0 && a.x1 <= area.x1 && a.z0 >= area.z0 && a.z1 <= area.z1, `home ${i} leaves the ground`);
    assert.ok(!lanes.some(l => overlap(a, l)), `home ${i} stands on a lane`);
    assert.ok(!rects.some((b, j) => j !== i && overlap(a, b)), `home ${i} stands in another`);
  });
  assert.ok(homes.some(p => p.height > 7) && homes.some(p => p.worn < 0.3) && homes.some(p => p.worn > 0.7));
});
