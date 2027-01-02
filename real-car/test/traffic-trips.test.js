/* node --test real-car/test/ — civilian drivers: destinations they can
 * reach, legal ways there, and a stop at the kerb. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = { RC: {} };
const context = vm.createContext({ window, RC: window.RC });
for (const name of ['data/map-graph', 'data/pois', 'traffic-parking', 'traffic-trips']) {
  loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
}
const RC = window.RC, { nodes, edges } = RC.data.graph;

function exits(e, dir) {
  const end = dir > 0 ? e.b : e.a;
  const ways = edges.filter(o => o !== e && (o.a === end || (o.b === end && !o.oneWay)))
    .map(o => ({ e: o, dir: o.a === end ? 1 : -1 }));
  return ways.length ? ways : [{ e, dir: -dir }];
}
const length = e => Math.hypot(nodes[e.b].x - nodes[e.a].x, nodes[e.b].z - nodes[e.a].z);
const net = { nodes, edges, exits, length, speed: () => 12, blocked: () => false, rand: () => 0.3 };
const trips = RC.trafficTrips;
const homeward = () => trips.stops(net).find(s => s.name === 'shop');

test('a stop lies at the kerb by its place, clear of both junctions', () => {
  const g = homeward(), pois = RC.data.pois;
  assert.ok(Math.hypot(g.x - pois.shop.x, g.z - pois.shop.z) < 20);
  assert.ok(g.at >= 22 && g.at <= length(g.e) - 32);
});

test('the way there turns only into roads that lead on, and goes round a shut one', () => {
  const goal = homeward(), from = { e: edges.find(e => e.a === 'N4' || e.b === 'N4'), dir: 1, progress: 10 };
  const path = trips.plan(net, from, goal);
  let at = from;
  for (const step of path) {
    assert.ok(exits(at.e, at.dir).some(w => w.e === step.e && w.dir === step.dir));
    at = step;
  }
  assert.ok(at.e === goal.e && at.dir === goal.dir);
  const shut = path[0];
  const round = trips.plan(Object.assign({}, net, { blocked: (e, d) => e === shut.e && d === shut.dir }), from, goal);
  assert.ok(round.length && !(round[0].e === shut.e && round[0].dir === shut.dir));
});

test('a driver slows on the last road, parks, stays and leaves when it is clear', () => {
  const g = homeward();
  const v = { mesh: { userData: {} }, edge: g.e, dir: g.dir, progress: g.at - 20, speed: 8, swerve: 0,
    x: 0, z: 0, trip: { goal: g, path: [], phase: 'drive', stuck: 0 } };
  const slowing = trips.approach(v, net, 0.1, []);
  assert.ok(slowing.cap < 12 && slowing.cap > 1 && slowing.curb === g.curb);
  v.progress = g.at;
  v.swerve = g.curb;
  assert.strictEqual(trips.approach(v, net, 0.1, []).cap, 0);
  assert.ok(trips.parked(v, 1, () => true));
  assert.ok(trips.parked(v, 60, () => false), 'waits for a gap');
  assert.ok(!trips.parked(v, 0.1, () => true));
  assert.strictEqual(v.trip, null);
});
