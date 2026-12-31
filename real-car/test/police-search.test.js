/* node --test real-car/test/ — police recognise only what was described,
 * and stars go while the suspect stays unrecognised, however near they are. */
'use strict';
const test = require('node:test');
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
