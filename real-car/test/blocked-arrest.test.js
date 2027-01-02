/* node --test real-car/test/ — an officer who cannot get into a wreck. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

/* The arrest check, with police cars round a driver who has stopped. */
function check(ways, mode) {
  const tried = [];
  const RC = {
    app: { getState: () => 'play' }, player: { state: { mode: mode || 'driving', speed: 0 } },
    car: { state: { speed: 0, heading: 0, pos: { x: 0, z: 0 } } },
    policeSight: { detected: () => true },
    arrest: { start: (mesh, v) => { tried.push(v.name); return ways.includes(v.name); } }
  };
  const window = { RC };
  const THREE = { Vector3: function () {} };
  const source = fs.readFileSync(__dirname + '/../js/police.js', 'utf8')
    .replace('get footOfficers()', 'check: checkBusted, cars: cruisers, get footOfficers()');
  vm.runInNewContext(source, { window, RC, THREE });
  RC.police.state.wanted = 1;
  ['near', 'far'].forEach((name, i) => RC.police.cars.push({ name, x: 3 + i, z: 0, speed: 0,
    mesh: { rotation: { y: 0 } } }));
  /* no room beside the cars, so nobody has to be built and put on foot */
  RC.traffic = { vehicles: [{ x: 0, z: 0,
    mesh: { rotation: { y: 0 }, userData: { size: { x: 50, z: 50 } } } }] };
  RC.police.check({ x: 0, z: 0 });
  return tried;
}

test('when the first officer has no way in, the next one tries', () => {
  assert.deepStrictEqual(check(['far']), ['near', 'far']);
});

test('the first officer with a way in is the only one who comes', () => {
  assert.deepStrictEqual(check(['near', 'far']), ['near']);
});

test('nobody arrests him in a tank standing still', () => {
  assert.deepStrictEqual(check(['near'], 'tank'), []);
});
