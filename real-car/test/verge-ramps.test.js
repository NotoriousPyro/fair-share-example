/* node --test — nothing planted on a country verge hangs over a ramp. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const read = name => fs.readFileSync(path.join(__dirname, '../js', name), 'utf8');

test('grass stays clear of ramps that curve across the verge, and grows elsewhere', () => {
  let grass = [];
  const batch = () => ({ group: new THREE.Group() });
  const sign = () => new THREE.Group();
  /* tufts along a line across both sides of the map's origin */
  const tufts = Array.from({ length: 201 }, (_, i) => ({ x: i - 100, z: 5 }));
  const RC = {
    core: {}, data: { placements: [] }, roads: { widths: { ramp: 6 } },
    models: {
      vergeGrass: { along: () => tufts, batch: points => { grass = points; return batch(); } },
      countryBush: { REACH: 1, batch }, trees: { node: () => new THREE.Group() },
      countryPole: () => ({}), countryWires: () => new THREE.Group(), bendSign: sign
    },
    sceneryQuality: { add() {} }
  };
  const window = { RC };
  vm.runInNewContext(read('world/placement-work.js') + read('world/placement.js'),
    { window, RC, THREE, performance });
  const ramp = (ax, az, bx, bz) => ({ ax, az, bx, bz, cls: 'ramp' });
  const W = {
    root: new THREE.Group(), cullables: [], nearestRoad: () => null,
    graph: { nodes: { a: { x: -200, z: 0 }, b: { x: 200, z: 0 } }, edges: [{ a: 'a', b: 'b', class: 'country' }] },
    /* one crosses the tufts at x = -41, one runs along a square's edge */
    roadSegments: [ramp(-41, -30, -41, 30), ramp(40, 5, 60, 5),
      { ax: 0, az: -30, bx: 0, bz: 30, cls: 'country' }]
  };
  const work = RC.worldParts.placement(W).buildPlacements();
  while (!work.next().done) { /* all of it */ }
  const xs = new Set(grass.map(p => p.x));
  /* half the ramp and the tuft's own 0.6 m */
  [-44, -41, -38, 40, 50, 60].forEach(x => assert.ok(!xs.has(x), 'on the ramp: ' + x));
  [-46, -36, 0, 30, 70].forEach(x => assert.ok(xs.has(x), 'clear of it: ' + x));
});
