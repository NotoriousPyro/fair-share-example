/* node --test real-car/test/ — lighter flywheels and stronger clutches. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = { console };
game.window = game;
vm.createContext(game);
['data/tuning', 'data/physicsTuning', 'data/transmissions', 'vehicle-handling', 'tuning-parts',
  'transmission']
  .forEach(name => loadScript(game, path.join(__dirname, '../js', name + '.js')));
const transmission = game.RC.transmission;
const RACE = { flywheel: 'flywheel-race', clutch: 'clutch-race' };

/* full throttle from rest for some seconds, with the speed made to follow the pull */
function drive(parts, dt, seconds) {
  const box = transmission.of(null, undefined, undefined, parts);
  const state = transmission.create();
  let speed = 0, shifts = 0, top = 0, last = 1;
  for (let t = 0; t < seconds; t += dt) {
    const pull = transmission.step(state, box, dt, { road: speed, wheel: speed, radius: 0.32, throttle: 1 });
    speed += 5 * pull * dt;
    top = Math.max(top, state.rpm);
    if (state.gear !== last) { shifts++; last = state.gear; }
  }
  return { box, state, speed, shifts, top };
}

test('no fitted parts leave the box exactly as it was', () => {
  assert.strictEqual(transmission.of(null, undefined, undefined, {}), transmission.of(null));
});

test('race parts rev and change faster, without bouncing between gears', () => {
  const stock = drive({}, 1 / 60, 20);
  for (const dt of [1 / 30, 1 / 60, 1 / 240]) {
    const race = drive(RACE, dt, 20);
    assert.ok(transmission.engine(race.box).spinUp > transmission.engine(stock.box).spinUp);
    assert.ok(race.box.shiftTime < stock.box.shiftTime);
    assert.strictEqual(race.shifts, race.box.ratios.length - 1, 'one way up');
    assert.ok(race.top <= transmission.REDLINE, 'rpm ' + race.top);
  }
  /* a quicker car, not a more powerful one: the same speed in the end */
  assert.ok(drive(RACE, 1 / 60, 3).speed > drive({}, 1 / 60, 3).speed);
  assert.ok(drive(RACE, 1 / 60, 3).speed < drive({}, 1 / 60, 3).speed * 1.2);
});

test('lifting and braking to rest brings the revs down to idle', () => {
  const run = drive(RACE, 1 / 60, 8);
  let speed = run.speed;
  for (let t = 0; t < 20; t += 1 / 60) {
    speed = Math.max(0, speed - 4 / 60);
    transmission.step(run.state, run.box, 1 / 60, { road: speed, wheel: speed, radius: 0.32, throttle: 0 });
    assert.ok(run.state.rpm >= transmission.IDLE && run.state.rpm <= transmission.REDLINE);
  }
  assert.strictEqual(run.state.gear, 1);
  assert.strictEqual(run.state.rpm, transmission.IDLE);
});

test('a CVT takes no clutch', () => {
  const parts = game.RC.tuningParts;
  const cvt = Object.keys(game.RC.data.gearboxes).find(id => game.RC.data.gearboxes[id].cvt);
  const fitted = { transmission: cvt, clutch: 'clutch-race', flywheel: 'flywheel-race' };
  parts.settle(fitted);
  assert.deepStrictEqual(Object.keys(fitted), ['transmission', 'flywheel']);
});
