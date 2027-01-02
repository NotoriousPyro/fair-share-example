/* node --test real-car/test/*.test.js — a driver who slows is boxed in by
 * cars ahead, beside and behind, and is let go when he speeds up. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function chase(cars) {
  const tried = [];
  const RC = {
    app: { getState: () => 'play' },
    player: { state: { mode: 'car', speed: 0, pos: { x: 0, y: 0, z: 0 } }, handsUp: false },
    car: { state: { speed: 8, heading: 0, pos: { x: 0, z: 0 } } },
    weapons: { state: {}, ammoState: () => ({}) },
    armyBunker: { inside: () => false },
    vehicleEntry: { active: false },
    policeSight: { detected: () => true },
    arrest: { start: () => { tried.push(1); return true; } }
  };
  const window = { RC };
  const source = fs.readFileSync(__dirname + '/../js/police.js', 'utf8').replace('get footOfficers()',
    'contain: containDriver, place: containPlace, check: checkBusted, ' +
    'tick: s => { time += s; }, cars: cruisers, get footOfficers()');
  vm.runInNewContext(source, { window, RC, THREE: { Vector3: function () {} } });
  const police = RC.police, pp = { x: 0, z: 0 };
  police.state.wanted = 1;
  cars.forEach(c => police.cars.push({ x: c[0], z: c[1], speed: 0, mesh: { userData: {} } }));
  const step = s => { police.tick(s); police.contain(pp); };
  step(0.1);
  return { RC, police, pp, tried, step, roles: () => Array.from(police.cars, v => v.role) };
}

/* he drives towards -z */
const AHEAD = [0, -15], BESIDE = [-4, 0], BEHIND = [0, 14];

test('a slowing driver gets one car ahead, one alongside and one behind', () => {
  const { RC, police, pp, roles } = chase([BEHIND, AHEAD, BESIDE]);
  assert.deepStrictEqual(roles(), ['trail', 'lead', 'flank']);
  RC.car.state.speed = 0.6;     /* all but stopped: they aim at their places */
  const [trail, lead, flank] = police.cars.map(v => police.place(v, pp));
  assert.ok(lead.z < -5 && Math.abs(lead.x) < 0.1, 'in front of him');
  assert.ok(flank.x < -2.5, 'on the side it is on');
  assert.ok(trail.z > 5, 'behind, not into him');
  RC.car.state.speed = 8;
  assert.ok(police.place(police.cars[1], pp).speed < 8, 'the car ahead brakes for him to close up');
});

test('a car that comes from behind passes well to the side first', () => {
  const { police, pp } = chase([[0, 10], [0.2, 20]]);
  const lead = police.cars.find(v => v.role === 'lead');
  assert.ok(Math.abs(police.place(lead, pp).x) > 3);
});

test('when he speeds up again they let go', () => {
  const { RC, step, roles } = chase([BEHIND, AHEAD]);
  RC.car.state.speed = 20;
  step(0.1);
  assert.deepStrictEqual(roles(), [null, null]);
});

test('a single car behind does not arrest him the moment he stops', () => {
  const { RC, police, pp, tried, step } = chase([[0, 6]]);
  RC.car.state.speed = 0;
  step(0.1);
  police.check(pp);
  assert.strictEqual(tried.length, 0);
  step(2.1);
  police.check(pp);
  assert.strictEqual(tried.length, 1, 'he stayed stopped');
});

test('boxed in, he is arrested at once', () => {
  const { RC, police, pp, tried, step } = chase([[0, -6], [0, 6]]);
  RC.car.state.speed = 0;
  step(0.1);
  police.check(pp);
  assert.strictEqual(tried.length, 1);
});

test('a car of the roadblock that settles a little further off still arrests him', () => {
  const { RC, police, pp, tried, step } = chase([[0, 7.1]]);
  RC.car.state.speed = 0;
  step(0.1);
  step(2.1);
  police.check(pp);
  assert.strictEqual(tried.length, 1);
});
