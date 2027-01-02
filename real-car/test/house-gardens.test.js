/* node --test real-car/test/ — the town's gardens keep to their plots and
 * leave the ways clear. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = vm.createContext({});
  context.window = context;
  const run = name => loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  ['data/map-graph', 'data/missions', 'data/parkedCars', 'data/placements', 'data/pois',
    'data/ambulance-calls', 'data/gang-territories', 'data/crew-encounters',
    'world/city-lots', 'world/garden-boundaries', 'models/house-gardens'].forEach(run);
  return vm.runInContext('RC', context);
}

test('gardens differ, and leave paths, drives, pool ground and other plots\' houses clear', () => {
  const RC = load(), lots = RC.cityLots.parcels, keep = RC.cityLots.spots();
  const made = RC.models.houseGardens.plan(lots, keep);
  const box = (it) => {
    const across = Math.abs(Math.sin(it.turn)) > 0.5, w = across ? it.d : it.w, d = across ? it.w : it.d;
    return { x0: it.x - w / 2 + 0.01, x1: it.x + w / 2 - 0.01, z0: it.z - d / 2 + 0.01, z1: it.z + d / 2 - 0.01 };
  };
  const inWorld = (lot, r) => {
    const a = lot.toWorld(r.x0, r.z0), b = lot.toWorld(r.x1, r.z1);
    return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
  };
  const overlap = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
  const ways = [], houses = lots.map(l => inWorld(l, l.footprint));
  lots.forEach(l => [l.path, l.drive, l.pool].forEach(r => r && ways.push({ lot: l.id, box: inWorld(l, r) })));
  made.forEach((garden, i) => garden.items.forEach(it => {
    const b = box(it), at = it.kind + ' at ' + garden.id;
    assert.ok(overlap(b, lots[i].bounds), at + ' leaves its plot');
    assert.ok(!houses.some(h => overlap(b, h)), at + ' stands in a house');
    assert.ok(!keep.some(k => overlap(b, k)), at + ' stands on a place');
    assert.ok(!ways.some(w => w.lot === garden.id && overlap(b, w.box)), at + ' blocks a way');
  }));
  const kinds = new Set(made.flatMap(g => g.items.map(i => i.kind)));
  for (const kind of ['flowers', 'shrubs', 'hedge', 'tree', 'patio', 'table', 'beds', 'shed', 'line', 'bench']) {
    assert.ok(kinds.has(kind), 'no ' + kind + ' anywhere');
  }
  assert.ok(new Set(made.map(g => g.items.map(i => i.kind).join())).size > made.length / 2);
  assert.deepStrictEqual(RC.models.houseGardens.plan(lots, keep), made);
});

test('no hedge grows through a fence or wall that is already there', () => {
  const RC = load(), lots = RC.cityLots.parcels;
  const fences = RC.gardenBoundaries.layout.pieces.map(p => {
    const x = Math.abs(p.dx) * p.length / 2 + 0.2, z = Math.abs(p.dz) * p.length / 2 + 0.2;
    return { x0: p.x - x, x1: p.x + x, z0: p.z - z, z1: p.z + z };
  });
  const hedges = RC.models.houseGardens.plan(lots, RC.cityLots.spots(), fences)
    .flatMap(g => g.items).filter(i => i.kind === 'hedge');
  hedges.forEach(h => {
    const across = Math.abs(Math.sin(h.turn)) > 0.5, w = across ? h.d : h.w, d = across ? h.w : h.d;
    assert.ok(!fences.some(f => h.x - w / 2 < f.x1 && h.x + w / 2 > f.x0 && h.z - d / 2 < f.z1 && h.z + d / 2 > f.z0),
      'hedge in a fence at ' + h.x + ', ' + h.z);
  });
});
