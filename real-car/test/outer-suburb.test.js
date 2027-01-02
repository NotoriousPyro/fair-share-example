const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = vm.createContext({});
  context.window = context;
  const run = name => loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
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

test('Mill Lane is a road: joined to both country roads, as wide as its asphalt', () => {
  const RC = load();
  const { nodes, edges } = RC.data.graph, { lanes, centre, homes } = RC.outerSuburb;
  const lane = edges.filter(e => e.class === 'lane');
  /* every length of it lies on the drawn asphalt */
  lane.forEach(e => [nodes[e.a], nodes[e.b]].forEach(n =>
    assert.ok(lanes.some(l => n.x >= l.x0 - 4 && n.x <= l.x1 + 4 && n.z >= l.z0 - 4 && n.z <= l.z1 + 4),
      e.a + e.b + ' leaves the lane')));
  /* one can drive from the start's side of town to the estate and back */
  const seen = new Set(['C11']);
  for (let more = true; more;) {
    more = false;
    edges.forEach(e => [[e.a, e.b], [e.b, e.a]].forEach(([a, b]) => {
      if (seen.has(a) && !seen.has(b) && (!e.oneWay || a === e.a)) { seen.add(b); more = true; }
    }));
  }
  assert.ok(['M1', 'M2', 'M3', 'M4'].every(id => seen.has(id)));
  assert.ok(lane.every(e => e.oneWay === 0));
  assert.ok(Object.values(nodes).some(n => n.x === centre.x && n.z === centre.z), 'arrives on the lane');
  assert.ok(homes.length > 0);
});
