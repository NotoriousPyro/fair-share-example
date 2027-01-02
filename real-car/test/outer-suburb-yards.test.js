/* Mill Lane's yards: off the houses, off the lane, and the same each time. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');

function load() {
  const RC = { data: { placements: [], parkedCars: [] }, cityLots: { suburb: {} } };
  RC.models = {};
  const ctx = vm.createContext({ window: { RC }, RC, THREE });
  for (const f of ['models/outbuilding-rooms.js', 'world/outer-suburb.js', 'world/outer-suburb-yards.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx);
  }
  return RC;
}

test('fences, sheds and cars leave the lane, the houses and the front paths free', () => {
  const RC = load();
  const built = RC.outerSuburbYards.build().userData, solids = built.solids;
  /* no closed shell: what stands like a building has its door and room */
  assert(built.sheds.length > 0);
  /* a shed stops a car itself, as the building it is */
  assert.strictEqual(solids.filter(s => s.hollow).length, 0);
  const cars = RC.data.parkedCars.map(c => ({ x: c.x, z: c.z, hx: 2.3, hz: 2.3 }));
  assert.strictEqual(cars.length, 5);
  assert(solids.length > 50);
  const hits = (a, x0, x1, z0, z1) => a.x + a.hx > x0 && a.x - a.hx < x1 && a.z + a.hz > z0 && a.z - a.hz < z1;
  for (const s of solids.concat(cars.map(c => Object.assign(c, { hx: 1, hz: 1 })))) {
    for (const l of RC.outerSuburb.lanes) assert(!hits(s, l.x0, l.x1, l.z0, l.z1), 'in the lane at ' + s.x + ',' + s.z);
    for (const h of RC.outerSuburb.homes) {
      assert(!hits(s, h.x - 4, h.x + 4, h.z - 4, h.z + 4), 'in a house at ' + s.x + ',' + s.z);
    }
  }
  const again = load().outerSuburbYards.build().userData.solids;
  assert.deepStrictEqual(JSON.stringify(again), JSON.stringify(solids));
});
