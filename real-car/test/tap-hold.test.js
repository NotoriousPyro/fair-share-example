/* node --test real-car/test/ — at the wheel a tap on F jumps out, a hold
 * stops the car first and then gets out. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function wheel(speed) {
  const source = fs.readFileSync(__dirname + '/../js/player.js', 'utf8');
  const part = source.slice(source.indexOf('var pressed = 0;'), source.indexOf('function carMesh()'));
  const g = { time: 1000, done: [], RC: { car: { state: { speed } }, app: { getState: () => 'play' },
    vehicleEntry: { active: false }, flight: null } };
  vm.runInNewContext(part + ';this.api = { press, release, watchHold, pilot };', Object.assign(g, {
    state: { mode: 'driving' }, HOLD: 250, STOPPED: 0.2, EXIT_MAX_SPEED: 1.2,
    performance: { now: () => g.time }, act: () => g.done.push('out'), jump: () => g.done.push('jump') }));
  return g;
}
const gas = { steer: 0.5, throttle: 1, brake: 0 };

test('a tap jumps from a moving car and steps out of a standing one', () => {
  for (const [speed, what] of [[20, 'jump'], [0, 'out']]) {
    const g = wheel(speed);
    g.api.press(); g.time += 100; g.api.release();
    assert.deepStrictEqual(g.done, [what]);
  }
});

test('a hold brakes, still steers, never ejects when let go, and gets out once stopped', () => {
  const g = wheel(20);
  g.api.press(); g.time += 300; g.api.watchHold(); g.api.release();
  assert.deepStrictEqual(g.done, []);
  assert.deepStrictEqual({ ...g.api.pilot(gas) }, { steer: 0.5, throttle: 0, brake: 1 });
  g.api.press(); g.api.release();          /* pressed again while braking */
  assert.deepStrictEqual(g.done, []);
  g.RC.car.state.speed = 0.1;
  g.api.watchHold(); g.api.watchHold();
  assert.deepStrictEqual(g.done, ['out']);
  assert.strictEqual(g.api.pilot(gas), gas);
});

test('rolling backwards it brakes with the other pedal', () => {
  const g = wheel(-5);
  g.api.press(); g.time += 400; g.api.release();
  assert.deepStrictEqual({ ...g.api.pilot(gas) }, { steer: 0.5, throttle: 1, brake: 0 });
});
