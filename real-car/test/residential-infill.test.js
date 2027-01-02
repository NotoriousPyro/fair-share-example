/* node --test real-car/test/ — the residential infill adds walk-in homes
 * without displacing existing homes or shops, and without overlaps. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load(withInfill) {
  const context = vm.createContext({ console: { warn() {}, log() {} } });
  context.window = context;
  const run = name => loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), context);
  run('vendor/three.min');
  ['data/map-graph', 'data/missions', 'data/parkedCars', 'data/placements', 'data/pois',
    'data/ambulance-calls', 'data/gang-territories', 'data/crew-encounters'].forEach(run);
  run('world/city-lots');
  run('world/outer-suburb');
  if (withInfill) run('world/residential-infill');
  return vm.runInContext('RC', context);
}

function walkInCount(RC) {
  return RC.data.placements.filter(p =>
    p.model === 'buildings.home' ||
    (p.model === 'buildings.house' && !p.poi)
  ).length;
}

function shopCount(RC) {
  return RC.data.placements.filter(p =>
    p.model === 'buildings.frontage' || p.model === 'buildings.shop'
  ).length;
}

function bbox(p) {
  const w = p.variant === 9 ? 12 : 10, d = p.variant === 9 ? 10 : 8;
  const c = Math.abs(Math.cos(p.rotationY || 0)), s = Math.abs(Math.sin(p.rotationY || 0));
  const hw = (w * c + d * s) / 2, hd = (w * s + d * c) / 2;
  return { x0: p.x - hw, x1: p.x + hw, z0: p.z - hd, z1: p.z + hd };
}

/* the grounds() railings stand 7 m in front of the home, 3 m to each side */
function railingBoxes(p) {
  const c = Math.round(Math.cos(p.rotationY || 0)), s = Math.round(Math.sin(p.rotationY || 0));
  const boxes = [];
  [-1, 1].forEach(side => {
    const wx = p.x + side * 3 * c + 7 * s;
    const wz = p.z - side * 3 * s + 7 * c;
    const rc = Math.abs(c), rs = Math.abs(s);
    const hw = (4 * rc + 0.1 * rs) / 2, hd = (4 * rs + 0.1 * rc) / 2;
    boxes.push({ x0: wx - hw, x1: wx + hw, z0: wz - hd, z1: wz + hd });
  });
  return boxes;
}

function overlap(a, b) {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
}

test('the infill adds at least 34 net walk-in homes and keeps every shop', () => {
  const before = load(false), after = load(true);
  const homesBefore = walkInCount(before), homesAfter = walkInCount(after);
  const shopsBefore = shopCount(before), shopsAfter = shopCount(after);
  assert.ok(homesAfter - homesBefore >= 34,
    'net new walk-in homes: ' + (homesAfter - homesBefore) + ' (need 34)');
  assert.strictEqual(shopsAfter, shopsBefore, 'shops unchanged: ' + shopsBefore + ' -> ' + shopsAfter);
});

test('no new home or its railings overlap an existing building or a lane', () => {
  const RC = load(true);
  const infill = RC.residentialInfill;
  assert.ok(infill, 'residential-infill loaded');
  const homes = infill.homes;
  assert.ok(homes.length >= 34, 'at least 34 new homes: ' + homes.length);

  const all = RC.data.placements.filter(p =>
    p.model === 'buildings.house' || p.model === 'buildings.home');

  homes.forEach(nh => {
    const nb = bbox(nh);
    all.forEach(p => {
      if (p === nh) return;
      assert.ok(!overlap(nb, bbox(p)),
        'new home at ' + nh.x + ',' + nh.z + ' overlaps existing at ' + p.x + ',' + p.z);
    });
    /* the grounds() railings must also clear existing buildings */
    railingBoxes(nh).forEach(rb => {
      all.forEach(p => {
        if (p === nh) return;
        assert.ok(!overlap(rb, bbox(p)),
          'railing of new home at ' + nh.x + ',' + nh.z + ' overlaps existing at ' + p.x + ',' + p.z);
      });
    });
  });

  /* new homes and their railings must not sit on any lane (old or new) */
  const lanes = (RC.outerSuburb ? RC.outerSuburb.lanes : []).concat(infill.lanes);
  homes.forEach(nh => {
    const nb = bbox(nh);
    lanes.forEach(l => {
      assert.ok(!(nb.x0 < l.x1 && nb.x1 > l.x0 && nb.z0 < l.z1 && nb.z1 > l.z0),
        'new home at ' + nh.x + ',' + nh.z + ' sits on a lane');
    });
    railingBoxes(nh).forEach(rb => {
      lanes.forEach(l => {
        assert.ok(!(rb.x0 < l.x1 && rb.x1 > l.x0 && rb.z0 < l.z1 && rb.z1 > l.z0),
          'railing of new home at ' + nh.x + ',' + nh.z + ' sits on a lane');
      });
    });
  });

  /* every new home is registered with the suburb so grounds() lays its
     front path and railings — otherwise the door is unreachable on foot */
  homes.forEach(p => {
    assert.ok(RC.outerSuburb.homes.includes(p),
      'home at ' + p.x + ',' + p.z + ' not in outerSuburb.homes — no front path');
    assert.strictEqual(p.worn, 0, 'new homes are not run-down');
  });
});

test('every new home is inside the suburb and deterministically placed', () => {
  const RC = load(true);
  const sub = RC.cityLots.suburb;
  const homes = RC.residentialInfill.homes;
  homes.forEach(p => {
    assert.ok(p.x >= sub.x0 - 15 && p.x <= sub.x1 + 15,
      'home at x=' + p.x + ' outside suburb x range');
    assert.ok(p.z >= sub.z0 - 15 && p.z <= sub.z1 + 15,
      'home at z=' + p.z + ' outside suburb z range');
    assert.strictEqual(p.model, 'buildings.house', 'all infill homes are buildings.house');
    assert.ok(Number.isInteger(p.variant), 'variant is deterministic');
  });

  /* same data in, same homes out: load twice and compare */
  const RC2 = load(true);
  assert.strictEqual(
    JSON.stringify(RC2.residentialInfill.homes.map(p => [p.x, p.z, p.variant, p.rotationY])),
    JSON.stringify(homes.map(p => [p.x, p.z, p.variant, p.rotationY])),
    'deterministic across loads');
});

test('no house, old or new, stands in a street', () => {
  const RC = load(true);
  RC.data.placements.filter(p => p.model === 'buildings.house').forEach(p => {
    const b = bbox(p);
    RC.outerSuburb.lanes.forEach(l => {
      assert.ok(!(b.x0 < l.x1 && b.x1 > l.x0 && b.z0 < l.z1 && b.z1 > l.z0),
        'the house at ' + p.x + ',' + p.z + ' stands in the street at ' + l.x0 + ',' + l.z0);
    });
  });
});

test('no new house or street runs through anybody\'s back yard', () => {
  const RC = load(true);
  const context = { window: null, RC };
  context.window = context;
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/world/outer-suburb-yards.js', 'utf8'), context);
  const taken = RC.residentialInfill.homes.map(bbox).concat(RC.residentialInfill.lanes);
  context.RC.outerSuburbYards.yards.forEach(y => taken.forEach(t => {
    assert.ok(!overlap(t, y), 'in the yard at ' + y.x0 + ',' + y.z0);
  }));
});
