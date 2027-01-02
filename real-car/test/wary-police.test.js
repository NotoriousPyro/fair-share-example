/* node --test real-car/test/ — after gunfire officers keep their distance
 * until he has put the gun down and holds his hands up. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function town() {
  const tried = [];
  const RC = {
    app: { getState: () => 'play' },
    player: { state: { mode: 'foot', speed: 0, pos: { x: 0, y: 0, z: 0 } }, handsUp: false },
    car: { state: { speed: 0, heading: 0, pos: { x: 0, z: 0 } } },
    weapons: { state: { aiming: false, dropped: false }, shotAgeMs: 1e9, ammoState: () => ({}) },
    combatInput: { heavy: null, attackAge: 1e9 },
    vehicleEntry: { active: false },
    policeSight: { detected: () => true },
    arrest: { start: () => { tried.push(1); return true; } },
    pedestrians: { balance: { stop() {} } },
    hud: { flash() {} }
  };
  const window = { RC };
  const THREE = { Vector3: function () {} };
  const source = fs.readFileSync(__dirname + '/../js/police.js', 'utf8').replace('get footOfficers()',
    'check: checkBusted, yields: yielding, tick: s => { time += s; }, cars: cruisers, get footOfficers()');
  vm.runInNewContext(source, { window, RC, THREE, document: { hasFocus: () => true } });
  const police = RC.police;
  police.state.wanted = 1;
  police.cars.push({ x: 3, z: 0, speed: 0, mesh: { rotation: { y: 0 }, userData: {} } });
  RC.traffic = { vehicles: [{ x: 0, z: 0, mesh: { rotation: { y: 0 }, userData: { size: { x: 50, z: 50 } } } }] };
  const wait = s => { for (let t = 0; t < s - 1e-9; t += 0.1) { police.tick(0.1); police.yields(0.1, { x: 0, z: 0 }); } };
  return { RC, police, tried, wait, check: () => police.check({ x: 0, z: 0 }) };
}

test('a pause in the shooting is not enough: his hands must be up', () => {
  const { RC, police, tried, check } = town();
  police.threaten();
  police.tick(60);
  check();
  assert.strictEqual(tried.length, 0);
  RC.player.handsUp = true;
  check();
  assert.strictEqual(tried.length, 1);
});

test('without gunfire a stop is enough, as before', () => {
  const { tried, check } = town();
  check();
  assert.strictEqual(tried.length, 1);
});

test('standing still with nothing heavy in hand is giving up; anything else starts again', () => {
  const { RC, police, wait } = town();
  police.threaten();
  wait(3);
  assert.ok(!police.surrendering, 'not while the shots are fresh');
  wait(4);
  assert.ok(police.surrendering);
  RC.combatInput.heavy = 'launcher';
  wait(0.1);
  assert.ok(!police.surrendering, 'armed again');
  RC.combatInput.heavy = null;
  wait(1);
  RC.weapons.state.aiming = true;
  wait(0.1);
  RC.weapons.state.aiming = false;
  wait(1.5);
  assert.ok(!police.surrendering, 'aiming starts the wait again');
  wait(1);
  assert.ok(police.surrendering);
});
