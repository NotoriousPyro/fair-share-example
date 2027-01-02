/* node --test real-car/test/ — a police car is refused while its officer has
 * it, and is nobody's once the officer has left it for good. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function scene() {
  const RC = {
    player: { state: { mode: 'foot', speed: 0, pos: { x: 0, y: 0, z: 0 } } },
    car: { state: { speed: 0, heading: 0, pos: { x: 500, z: 500 } } },
    pedestrians: { balance: { stop() {} } }
  };
  const window = { RC };
  const THREE = { Vector3: function () {} };
  /* whoever gets out is this figure, and nothing stands in his way */
  const source = fs.readFileSync(__dirname + '/../js/police.js', 'utf8')
    .replace('get footOfficers()', 'walk: updateFootOfficers, climbOut: leaveDisabledCruisers, ' +
      'shoot: dropFootOfficer, cars: cruisers, get footOfficers()')
    .replace('function addFootOfficer(at, yaw) {', 'function addFootOfficer(at, yaw) { return stepOut(at);')
    .replace('function footBlocked(', 'function footBlocked() { return false; } function unused(')
    .replace('function layDown(', 'function layDown() {} function unusedToo(');
  const stepOut = () => {
    const f = { x: 200, z: 0, officerDown: false, root: { rotation: { y: 0 },
      position: { x: 200, z: 0 }, traverse() {}, remove() {} },
      blob: { geometry: { dispose() {} }, material: { dispose() {} } } };
    police.footOfficers.push(f);
    return f;
  };
  RC.aiVehicleDamage = { mobile: () => false };
  vm.runInNewContext(source, { window, RC, THREE, stepOut, document: { hasFocus: () => true } });
  const police = RC.police;
  const car = { x: 0, z: 0, mesh: { rotation: { y: 0 }, userData: {} } };
  police.cars.push(car);
  return { police, car };
}

test('at the wheel: refused, and said why', () => {
  const { police, car } = scene();
  assert.ok(!police.free(car));
  assert.match(police.refusal(car), /in the car/);
});

function wrecked() {
  const made = scene();
  made.car.speed = 0;
  made.police.climbOut();
  assert.strictEqual(made.police.footOfficers.length, 1, 'the officer climbed out');
  return made;
}

test('left wrecked by an officer who is gone, it is empty', () => {
  const { police, car } = wrecked();
  police.walk(0.05, { x: 0, z: 0 });     /* far behind: out of the chase */
  assert.strictEqual(police.footOfficers.length, 0);
  assert.ok(!car.officerOut && police.free(car), 'nobody sits in it');
});

test('its officer shot, it is empty', () => {
  const { police, car } = wrecked();
  police.shoot(police.footOfficers[0], {});
  assert.ok(!car.officerOut && police.free(car), 'nobody sits in it');
});
