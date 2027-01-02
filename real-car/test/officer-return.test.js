/* node --test real-car/test/ — an officer on foot who gives up walks back to
 * his car and gets in; he only goes at once where nobody is looking. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function scene() {
  const view = { x: 0, z: 20 };          /* looks toward -z */
  const RC = {
    player: { state: { mode: 'foot', speed: 0, pos: { x: 0, y: 0, z: 0 } } },
    car: { state: { speed: 0, heading: 0, pos: { x: 500, z: 500 } } },
    camera: { camera: { position: view, getWorldDirection: () => ({ x: 0, z: -1 }) } },
    aiVehicleDamage: { mobile: () => true },
    wantedLevels: { clamp: n => n },
    policeDispatch: { trim() {} },
    policeSearch: { reset() {} },
    policeSight: {}, airPursuit: { units: () => [] },
    pedestrians: { balance: { stop() {}, before: () => false, after() {}, brush() {}, clearStride() {} } }
  };
  const window = { RC };
  const THREE = { Vector3: function () { this.copy = () => this; } };
  const source = fs.readFileSync(__dirname + '/../js/police.js', 'utf8').replace('get footOfficers()',
    'walk: updateFootOfficers, retire: retireStoodDown, look: pursuitPoint, cars: cruisers, get footOfficers()');
  vm.runInNewContext(source, { window, RC, THREE, document: { hasFocus: () => true } });
  const police = RC.police;
  const car = { x: 0, z: -10, mesh: { parent: {}, rotation: { y: 0 }, userData: { size: { x: 2, z: 4.5 } } } };
  const root = { position: { set() {} }, rotation: { y: 0 }, traverse() {} };
  const officer = { x: 6, z: -10, v: 0, side: 1, car, root, blob: { position: {} } };
  car.officerOut = officer;
  police.footOfficers.push(officer);
  const run = s => { for (let t = 0; t < s; t += 0.05) police.walk(0.05, { x: 0, z: 0 }); };
  return { police, view, car, officer, run, sight: RC.policeSight };
}

test('watched, he walks to the car door before he is gone', () => {
  const { police, car, officer, run } = scene();
  run(1);
  assert.strictEqual(police.footOfficers.length, 1);
  assert.ok(officer.x < 6 && officer.x > 2, 'on his way: ' + officer.x);
  run(6);
  assert.strictEqual(police.footOfficers.length, 0);
  assert.ok(officer.x < 2.1, 'got in at the door: ' + officer.x);
  assert.ok(!car.officerOut, 'the car has its driver again');
});

test('unseen, he is gone at once', () => {
  const { police, view, run } = scene();
  view.z = -40;                          /* everything is behind the camera */
  run(0.05);
  assert.strictEqual(police.footOfficers.length, 0);
});

test('the stars gone, his car stays for him to get into', () => {
  const { police, car, run } = scene();
  police.cars.push(car);
  police.state.wanted = 1;
  police.setWanted(0);
  assert.strictEqual(police.cars.length, 1);
  run(7);
  assert.strictEqual(police.footOfficers.length, 0);
});

test('the stars gone, a watched car stays, called off, until nobody looks', () => {
  const { police, view, car, sight } = scene();
  police.footOfficers.length = 0;
  delete car.officerOut;
  car.mesh.parent = { remove() {} };
  car.mesh.traverse = () => {};
  police.cars.push(car);
  police.state.wanted = 1;
  police.setWanted(0);
  let looking;
  sight.due = () => true;
  sight.update = (time, units) => { looking = units; };
  assert.strictEqual(police.cars.length, 1, 'still there, in plain view');
  assert.ok(car.standDown);
  police.look({ x: 0, z: 0 });
  assert.deepStrictEqual([...looking], [], 'a called-off car no longer looks for him');
  police.retire();
  assert.strictEqual(police.cars.length, 1);
  view.z = -40;                          /* everything is behind the camera */
  police.retire();
  assert.strictEqual(police.cars.length, 0);
});
