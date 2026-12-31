/* node --test real-car/test/ — a police car is refused while its officer has
 * it, and is nobody's once the officer has left it for good. */
'use strict';
const test = require('node:test');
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
  const source = fs.readFileSync(__dirname + '/../js/police.js', 'utf8').replace('get footOfficers()',
    'walk: updateFootOfficers, cars: cruisers, get footOfficers()');
  vm.runInNewContext(source, { window, RC, THREE, document: { hasFocus: () => true } });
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

test('left wrecked by an officer who is gone, it is empty', () => {
  const { police, car } = scene();
  const root = { rotation: { y: 0 }, position: { x: 200, z: 0 }, traverse() {} };
  const officer = { x: 200, z: 0, car, root };
  car.officerOut = officer;
  car.driverOut = true;                  /* he climbed out of the wreck */
  police.footOfficers.push(officer);
  police.walk(0.05, { x: 0, z: 0 });     /* far behind: out of the chase */
  assert.strictEqual(police.footOfficers.length, 0);
  assert.ok(police.free(car), 'nobody sits in it');
});
