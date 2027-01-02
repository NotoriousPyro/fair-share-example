/* node --test real-car/test/ — police recognise only what was described,
 * and stars go while the suspect stays unrecognised, however near they are. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function load(file, context) {
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
}
function search() {
  const window = { RC: {} };
  load('police-search.js', { window, RC: window.RC });
  return window.RC.policeSearch;
}
const at = (x, time, car, more) => Object.assign({ time, car, at: { x, z: 0 } }, more);

test('a change out of sight stays unknown; a watched one does not', () => {
  const s = search(), red = {}, blue = {};
  s.report(red);
  assert.ok(s.observe(at(0, 1, red)));
  assert.ok(!s.observe(at(50, 20, null)), 'got out unseen');
  assert.ok(!s.observe(at(50, 21, blue)), 'another car, unseen');
  assert.ok(s.observe(at(80, 40, red)), 'the known car again');
  assert.ok(s.observe(at(82, 41, null)), 'seen getting out');
  assert.ok(s.observe(at(200, 90, null)), 'and known on foot after that');
});

test('an officer at a stopped car knows the driver again', () => {
  const s = search(), car = {};
  s.report(car);
  s.observe(at(0, 1, car, { faceSeen: true }));
  assert.ok(s.observe(at(90, 60, null)));
});

test('the search goes on to the ways out, further with more stars', () => {
  const s = search(), spot = { x: 0, z: 0 };
  const nodes = { near: { x: 80, z: 0 }, far: { x: 200, z: 0 } };
  const unit = { x: 0, z: 0 };
  assert.strictEqual(s.next(unit, { nodes, spot, stars: 1, index: 0 }), nodes.near);
  Object.assign(unit, nodes.near);
  assert.strictEqual(s.next(unit, { nodes, spot, stars: 1, index: 0 }), nodes.near, 'one star stays close');
  const other = { x: 0, z: 0 };
  assert.strictEqual(s.next(other, { nodes, spot, stars: 4, index: 1 }), nodes.far);
});

test('a patrol right beside a hidden suspect does not keep the stars', () => {
  const RC = {
    player: { state: { mode: 'foot', pos: { x: 0, z: 0 } } },
    policeDispatch: { pending: () => 0, trim() {}, order() {} },
    wantedLevels: { clamp: n => n },
    data: { police: { response: { escapeSeconds: [15] } } },
    policeSearch: { reset() {}, report() {}, described: () => true }
  };
  const window = { RC };
  const source = fs.readFileSync(__dirname + '/../js/police.js', 'utf8').replace('get footOfficers()',
    'escape: updateEscape, hide: v => { searching = v; }, cars: cruisers, get footOfficers()')
    .replace('function despawnExtras() {', 'function despawnExtras() { return;');
  vm.runInNewContext(source, { window, RC, THREE: { Vector3: function () {} } });
  const police = RC.police;
  RC.aiVehicleDamage = { mobile: () => true };
  police.cars.push({ x: 3, z: 0, mesh: { parent: {}, userData: {} } });
  police.state.wanted = 1;
  const wait = () => { for (let i = 0; i < 20; i++) police.escape(1, { x: 0, z: 0 }); };
  police.hide(false);
  wait();
  assert.strictEqual(police.state.wanted, 1, 'in sight');
  police.hide(true);
  wait();
  assert.strictEqual(police.state.wanted, 0);
});

/* the host and a friend far apart, both with stars, one patrol car on the friend */
function twoSuspects() {
  const THREE = require('../js/vendor/three.min.js');
  const here = new THREE.Vector3(0, 0, 0), there = new THREE.Vector3(500, 0, 0);
  const seen = new Set();
  const window = {};
  const RC = window.RC = {
    player: { state: { mode: 'foot', pos: here } },
    car: { mesh: {}, state: { pos: here } },
    arrest: { active: false },
    policeDispatch: { pending: () => 0, trim() {}, order() {} },
    wantedLevels: { clamp: n => n },
    data: { police: { response: { escapeSeconds: [5, 5] } } },
    lanPopulation: { suspect: () => ({ pos: there, speed: 0, heading: 0, foot: true }) },
    policeSight: { reset() {}, witness: (unit, point) => seen.has(point.x) },
    airPursuit: { units: () => [] }
  };
  load('police-search.js', { window, RC });
  const source = fs.readFileSync(__dirname + '/../js/police.js', 'utf8').replace('get footOfficers()',
    'others: watchOthers, turn: turnTo, cars: cruisers, get footOfficers()')
    .replace('function despawnExtras() {', 'function despawnExtras() { return;');
  vm.runInNewContext(source, { window, RC, THREE });
  const police = RC.police;
  RC.aiVehicleDamage = { mobile: () => true };
  police.cars.push({ x: 500, z: 0, mesh: { parent: {}, visible: true, userData: {} } });
  police.state.wanted = 1;
  RC.policeSearch.report(null);   /* the host is known by his face */
  police.turn(2);
  police.state.wanted = 2;
  return { police, RC, here, there, seen,
    wait: s => { for (let i = 0; i < s * 4; i++) police.others(0.25); } };
}

test('one suspect hides and loses his stars; the one in view keeps his own', () => {
  const t = twoSuspects();
  t.wait(8);
  assert.strictEqual(t.police.wantedOf(1), 0, 'the host was not seen');
  assert.strictEqual(t.police.wantedOf(2), 2, 'the friend keeps two, not one of the host');
});

test('a suspect in view keeps his stars while another is chased', () => {
  const t = twoSuspects();
  t.seen.add(t.here.x);
  t.wait(8);
  assert.strictEqual(t.police.wantedOf(1), 1);
  assert.strictEqual(t.police.mood(1), 'chase');
});

test('a friend gets the views the host cast, and whether he is the one in them', () => {
  const RC = {
    policeSight: { cones: [{ eye: { x: 1, z: 2 }, yaw: 0, visible: true }],
      outline: () => [{ x: 10, z: 20 }, { x: 11, z: 21 }] },
    police: { state: { wanted: 1 } }
  };
  const window = { RC };
  load('police-radar.js', { window, RC, performance: { now: () => 1000 } });
  const rows = RC.policeRadar.share({ x: 0, z: 0 }, 180, true);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(rows)), [[1, 10, 20, 100, 200, 110, 210]]);
  RC.lanPopulation = { guest: () => true };
  const drawn = [];
  const add = (x, y) => drawn.push([x, y]);
  RC.policeRadar.remote(rows, 'search');
  RC.policeRadar.draw({ save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {}, stroke() {},
    moveTo: add, lineTo: add }, p => ({ x: p.x, y: p.z }));
  assert.deepStrictEqual(drawn, [[1, 2], [10, 20], [11, 21]]);
  assert.strictEqual(RC.policeRadar.phase(), 'search');
});

test('the host being caught does not clear a friend\'s stars', () => {
  const t = twoSuspects(), RC = t.RC;
  Object.assign(RC, { app: { getState: () => 'busted', setState() {} }, crimeReports: { clear() {} } });
  Object.assign(RC.airPursuit, { reset() {} });
  Object.assign(RC, { policeCover: { reset() {} }, crewThreats: { latest: 0 } });
  RC.policeDispatch.reset = () => {};
  t.police.cars.length = 0;
  t.police.respawn();
  assert.strictEqual(t.police.wantedOf(1), 0);
  assert.strictEqual(t.police.wantedOf(2), 2);
});

/* a row of junctions along the way he went, and some behind */
const town = { a: { x: 80, z: 0 }, b: { x: 140, z: 0 }, c: { x: 200, z: 0 }, d: { x: -100, z: 0 },
  e: { x: 0, z: 180 }, far: { x: 420, z: 0 } };
const look = (more) => Object.assign({ nodes: town, spot: { x: 0, z: 0 }, stars: 5, index: 0, time: 0 }, more);

test('five stars: one car looks where he was, the others each take a street', () => {
  const s = search(), units = [0, 1, 2].map(() => ({ x: 300, z: 300 }));
  const goals = units.map((u, i) => s.next(u, look({ index: i })));
  assert.strictEqual(goals[0].x + goals[0].z, 0);
  assert.strictEqual(new Set(goals).size, 3);
});

test('five stars: a car that gets no nearer gives that street up', () => {
  const s = search(), unit = { x: 30, z: 0 };
  const first = s.next(unit, look());
  assert.strictEqual(s.next(unit, look({ time: 5 })), first);
  assert.notStrictEqual(s.next(unit, look({ time: 20 })), first);
});

test('five stars: the sweep widens with time, and goes on when a star has gone', () => {
  const s = search(), unit = { x: 0, z: 0 }, seen = new Set();
  for (let time = 0; time < 120; time += 2) {
    const goal = s.next(unit, look({ time, stars: time < 60 ? 5 : 4 }));
    seen.add(goal);
    Object.assign(unit, { x: goal.x, z: goal.z });
    if (time < 30) assert.notStrictEqual(goal, town.far);
  }
  assert.ok(seen.has(town.far));
});
