/* node --test — a friend takes a town vehicle: one of them is told it is
 * theirs, and it stays where it is while they get in. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/lan/traffic-entry.js'), 'utf8');

/* the end where the town runs, friends 2 and 3 at the door of a fire engine */
function town() {
  const on = {}, specs = {}, said = [], pulls = [];
  let now = 0;
  const truck = { net: 7, type: 'firetruck', speed: 0, mesh: { position: { x: 10, z: 0 } } };
  const feet = { 2: { x: 7, z: 0, m: 1 }, 3: { x: 13, z: 0, m: 1 } };
  const RC = {
    lan: { role: 'host', id: 1, send: (type, data, to) => said.push([to, data[1]]),
      define: (type, spec) => { specs[type] = spec; }, on: (type, fn) => { on[type] = fn; } },
    lanMotion: { player: id => feet[id] || null },
    lanVehicleCrew: { pulled: (v, side) => pulls.push([v.net, side]) },
    traffic: { vehicles: [truck] },
    vehicleEntry: { vehicle: null },
    vehicleCabins: { board() {} },
    driverExtraction: { watch() {} },
    car: { health: { state: () => 'ok' } }
  };
  vm.runInNewContext(source, { window: { RC }, RC, performance: { now: () => now } });
  RC.lanTrafficEntry.init();
  return { RC, truck, feet, said, pulls, entry: RC.lanTrafficEntry,
    ask: from => on.hijack(specs.hijack.valid([7, 0]), from),
    grab: from => on.hijack(specs.hijack.valid([7, -1]), from),
    leave: from => on.leave(from),
    pass: ms => { now += ms; RC.lanTrafficEntry.update(); },
    answers: () => said.splice(0) };
}

test('of two friends at one fire engine exactly one takes the wheel', () => {
  const t = town();
  t.ask(2);
  t.ask(3);
  assert.deepStrictEqual(t.answers(), [[2, 1], [3, 0]]);
  assert.ok(t.truck.pulled && t.entry.held(t.truck), 'it waits for them');
  t.grab(3);
  assert.deepStrictEqual(t.pulls, [], 'only whoever it was given to pulls the driver out');
  t.grab(2);
  t.grab(2);
  assert.deepStrictEqual(t.pulls, [[7, -1]], 'once');
});

test('out of reach, on the move, in a car, a police car or the host’s: refused', () => {
  const t = town();
  const refused = (how, undo) => {
    how();
    t.ask(2);
    assert.deepStrictEqual(t.answers(), [[2, 0]]);
    undo();
  };
  refused(() => { t.feet[2].x = -10; }, () => { t.feet[2].x = 7; });
  refused(() => { t.truck.speed = 8; }, () => { t.truck.speed = 0; });
  refused(() => { t.feet[2].m = 0; }, () => { t.feet[2].m = 1; });
  refused(() => { t.truck.type = 'cruiser'; }, () => { t.truck.type = 'firetruck'; });
  refused(() => { t.RC.vehicleEntry.vehicle = t.truck; }, () => { t.RC.vehicleEntry.vehicle = null; });
  assert.ok(!t.truck.pulled, 'and it drives on');
});

test('given up before the driver was touched, it drives on', () => {
  const t = town();
  t.ask(2);
  t.pass(11000);
  assert.ok(!t.truck.pulled && !t.entry.held(t.truck));
  t.ask(2);
  t.leave(2);
  assert.ok(!t.truck.pulled);
  t.answers();
  t.ask(3);
  assert.deepStrictEqual(t.answers(), [[3, 1]]);
});

test('given up after the pull, it stays, and its theft is told only once', () => {
  const t = town();
  t.ask(2);
  t.grab(2);
  t.leave(2);
  t.answers();
  t.ask(3);
  assert.ok(t.truck.pulled);
  assert.deepStrictEqual(t.answers(), [[3, 2]]);
});
