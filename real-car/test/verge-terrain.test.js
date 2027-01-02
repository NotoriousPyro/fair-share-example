/* node --test — roadside grass and bushes are anchored to the visible
 * ground before batching, so refills on camera movement keep the height. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const read = name => fs.readFileSync(path.join(__dirname, '../js', name), 'utf8');

function town(groundAt, profileReady) {
  const batched = { grass: null, bushes: null };
  const batch = which => points => { batched[which] = points; return { group: new THREE.Group() }; };
  const RC = {
    core: {}, data: { placements: [] }, roads: { widths: {} },
    roadProfile: profileReady === false ? undefined : { ready: true, groundAt },
    models: {
      vergeGrass: {
        along: () => [{ x: 10, z: 5 }, { x: 20, z: 5, y: 3 }, { x: 30, z: 5 }],
        batch: batch('grass')
      },
      countryBush: {
        REACH: 1,
        batch: batch('bushes')
      },
      trees: { node: () => new THREE.Group() },
      countryPole: () => ({ geometry: new THREE.BufferGeometry(), material: {} }),
      countryWires: () => new THREE.Group(),
      bendSign: () => new THREE.Group()
    },
    sceneryQuality: { add() {} }
  };
  const window = { RC };
  vm.runInNewContext(read('world/placement-work.js') + read('world/placement.js'),
    { window, RC, THREE, performance });
  const W = {
    root: new THREE.Group(), cullables: [], nearestRoad: () => null,
    graph: { nodes: { a: { x: -200, z: 0 }, b: { x: 200, z: 0 } }, edges: [{ a: 'a', b: 'b', class: 'country' }] },
    roadSegments: []
  };
  const work = RC.worldParts.placement(W).buildPlacements();
  while (!work.next().done) { /* all of it */ }
  return batched;
}

test('grass and bush spots take the ground height before batching', () => {
  /* a slope: the ground rises with x */
  const batched = town((x, z) => x * 0.1);
  assert.ok(batched.grass, 'grass was batched');
  const flat = batched.grass.find(p => p.x === 10);
  assert.ok(flat && Math.abs(flat.y - 1) < 1e-9, 'spot at x=10 takes ground height 1: ' + (flat && flat.y));
  const raised = batched.grass.find(p => p.x === 30);
  assert.ok(raised && Math.abs(raised.y - 3) < 1e-9, 'spot at x=30 takes ground height 3: ' + (raised && raised.y));
});

test('a spot that carries its own offset stands that far above the ground', () => {
  const batched = town((x, z) => x * 0.1);
  const own = batched.grass.find(p => p.x === 20);
  assert.ok(own && Math.abs(own.y - 5) < 1e-9, '3 above ground at 2: ' + (own && own.y));
});

test('bushes take the ground height too', () => {
  const batched = town((x, z) => 2);
  assert.ok(batched.bushes && batched.bushes.length > 0, 'bushes were batched');
  batched.bushes.forEach(p => {
    assert.ok(Math.abs(p.y - 2) < 1e-9, 'bush at ' + p.x + ',' + p.z + ' takes height 2: ' + p.y);
  });
});

test('without a ready road profile the spots keep their default', () => {
  const batched = town(() => 5, false);
  const spot = batched.grass && batched.grass.find(p => p.x === 10);
  assert.ok(spot && !spot.y, 'no profile: y stays unset: ' + (spot && spot.y));
});
