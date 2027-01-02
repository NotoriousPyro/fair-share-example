/* node --test real-car/test/ — a driver parks where no car stands, no drive
 * opens and nobody else is heading, and says so with his lamps. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town() {
  const window = { RC: {} };
  const context = vm.createContext({ window, RC: window.RC });
  for (const name of ['data/map-graph', 'data/pois', 'traffic-parking', 'traffic-trips']) {
    loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  }
  const RC = window.RC, { nodes, edges } = RC.data.graph;
  const net = { nodes, edges, rand: () => 0.3, exits: () => [], blocked: () => false };
  const stop = Object.assign(RC.trafficTrips.stops(net).find(s => s.name === 'shop'), {});
  const lamps = [], solids = [];
  RC.models = { trafficIndicators: { intend: (v, side) => lamps.push(side) } };
  RC.car = { solidsNear: () => solids };
  const car = spot => ({ x: spot.x, z: spot.z, hx: 1, hz: 2.3 });
  return { RC, net, stop, lamps, solids, car, park: RC.trafficParking };
}
const me = () => ({ mesh: { userData: {} }, swerve: 0 });

test('the space by the place, or the nearest one that is free', () => {
  const t = town(), v = me();
  const first = t.park.space(t.net, t.stop, v, []);
  assert.strictEqual(first.at, t.stop.at);
  t.solids.push(t.car(first));
  const next = t.park.space(t.net, t.stop, v, []);
  assert.ok(Math.abs(next.at - first.at) === 7, 'one space along');
  const other = { trip: { goal: next } };
  const third = t.park.space(t.net, t.stop, v, [other]);
  assert.ok(third.at !== next.at && third.at !== first.at, 'kept for who chose it');
  other.dead = true;
  assert.strictEqual(t.park.space(t.net, t.stop, v, [other]).at, next.at, 'and given up with the car');
});

test('no car is left across a drive', () => {
  const t = town();
  const first = t.park.space(t.net, t.stop, me(), []);
  t.RC.data.serviceDrives = [{}];
  t.RC.models.serviceDrive = { plan: () => ({ x: first.x, z: first.z, width: 4 }) };
  assert.ok(Math.abs(t.park.space(t.net, t.stop, me(), []).at - first.at) >= 7);
});

test('a space taken on the way: he parks beside it, signalling in and out', () => {
  const t = town(), goal = t.park.space(t.net, t.stop, me(), []);
  const v = Object.assign(me(), { edge: goal.e, dir: goal.dir, progress: goal.at - 35, speed: 8,
    trip: { goal, path: [], phase: 'drive', stuck: 0 } });
  t.solids.push(t.car(goal));
  t.RC.trafficTrips.approach(v, t.net, 0.1, []);
  const chosen = v.trip.goal;
  assert.notStrictEqual(chosen.at, goal.at);
  v.progress = chosen.at - 20;
  t.RC.trafficTrips.approach(v, t.net, 0.1, []);
  v.progress = chosen.at;
  t.RC.trafficTrips.approach(v, t.net, 2, []);
  v.swerve = v.trip.swerve;
  t.RC.trafficTrips.parked(v, 60, () => true);
  v.swerve = 0;
  t.RC.trafficTrips.approach(v, t.net, 0.1, []);
  assert.deepStrictEqual(t.lamps.slice(0, 4), ['right', null, 'left', null]);
});
