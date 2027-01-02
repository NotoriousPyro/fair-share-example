/* node --test real-car/test/*.test.js — some large gardens get a pool that
 * fits behind the house, and a swimmer leaves it by the steps or ladder. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function town() {
  const context = { THREE };
  context.window = context;
  vm.createContext(context);
  ['data/pois.js', 'data/placements.js', 'world/city-lots.js', 'models/garden-pools.js']
    .forEach(f => loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
  const RC = context.RC, lots = RC.cityLots.parcels;
  RC.gardenPools.build(lots, []);
  return { RC, lots, pools: RC.gardenPools };
}

/* a spot in the pool's own frame */
function spot(s, u, v) {
  const c = Math.cos(s.turn), n = Math.sin(s.turn);
  return { x: s.x + u * c + v * n, z: s.z - u * n + v * c };
}

test('a few large gardens have one, well behind the house; the rest stay dry', () => {
  const { lots, pools } = town();
  assert.ok(pools.sites.length >= 5 && pools.sites.length <= 12, String(pools.sites.length));
  const wet = lots.filter(l => l.pool && l.pool.x1 - l.pool.x0 > 7);
  assert.strictEqual(wet.length, pools.sites.length);
  assert.ok(wet.length * 4 < lots.length);
  for (const l of wet) {
    assert.ok(l.pool.x0 >= l.yard.x0 + 0.7 && l.pool.x1 <= l.yard.x1 - 0.7);
    assert.ok(l.pool.z0 >= l.yard.z0 + 0.7 && l.pool.z1 <= l.footprint.z0 - 0.7);
  }
});

test('down by the steps into deep water, and dry ground around it', () => {
  const { pools } = town(), s = pools.sites[0];
  const floor = u => { const p = spot(s, u, 0); return pools.floorAt(p.x, p.z); };
  assert.strictEqual(floor(s.a + 0.2), null);
  assert.strictEqual(floor(-s.a + 0.2), -0.34);
  assert.strictEqual(floor(-s.a + 0.6), -0.68);
  assert.strictEqual(floor(0), -1.35);
});

test('the side holds a swimmer; the top step and the ladder let him out', () => {
  const { pools } = town(), s = pools.sites[0];
  const step = (u0, v0, u1, v1) => {
    const pos = spot(s, u1, v1);
    pools.hold(spot(s, u0, v0), pos);
    return pools.floorAt(pos.x, pos.z) === null;
  };
  assert.strictEqual(step(0, s.b - 0.1, 0, s.b + 0.2), false);
  assert.strictEqual(step(-s.a + 0.2, 0, -s.a - 0.2, 0), true);
  assert.strictEqual(step(s.a - 0.2, 0, s.a + 0.2, 0), true);
  assert.strictEqual(step(0, s.b + 0.5, 0, s.b - 0.2), false, 'getting in is free');
});

test('deep in the water he stays a foot off the wall, or he stands on the rim', () => {
  const { pools } = town(), s = pools.sites[0];
  const pos = spot(s, 0, s.b + 0.2);
  pools.hold(spot(s, 0, s.b - 0.6), pos);
  const inner = spot(s, 0, s.b - 0.4);
  assert.ok(Math.hypot(pos.x - inner.x, pos.z - inner.z) < 0.05, JSON.stringify(pos));
});

test('walking from the deep end up the steps brings him out, in every pool', () => {
  const { pools } = town();
  for (const s of pools.sites) {
    let pos = spot(s, 0.5, 0);
    for (let u = 0.5; u > -s.a - 0.3; u -= 0.05) {
      const next = { x: pos.x - 0.05 * Math.cos(s.turn), z: pos.z + 0.05 * Math.sin(s.turn) };
      pools.hold(pos, next);
      pos = next;
    }
    assert.strictEqual(pools.floorAt(pos.x, pos.z), null);
  }
});
