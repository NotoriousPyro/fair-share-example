/* node --test real-car/test/ — driven wheels share their grip between pulling
 * and steering, and a spin that goes on is reined in. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = { RC: {} };
const context = vm.createContext({ window, RC: window.RC });
for (const name of ['data/tuning', 'data/physicsTuning', 'data/transmissions', 'tyre-forces', 'transmission']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
}
const RC = window.RC;
const GRASS = 0.55, WET_GRASS = 0.36, R = 0.32;

/* a front-driven sedan with its gearbox, foot down while pedal(t) says so */
function drive(mu, steer, speed, seconds, pedal) {
  const box = RC.data.transmissions.sedan;
  const car = RC.tyreForces.create(), gears = RC.transmission.create();
  let now = { speed, lateral: 0, yawRate: 0 }, wheel = speed;
  const log = [];
  for (let i = 0; i < seconds * 60; i++) {
    const t = i / 60, on = pedal(t) ? 1 : 0;
    const pull = RC.transmission.step(gears, box, 1 / 60, { road: now.speed, wheel, radius: R, throttle: on });
    const m = car.step(1 / 60, Object.assign({ mu, grass: true, steer, drive: on * 3.5 * pull,
      rimMax: Math.max(Math.abs(now.speed), RC.transmission.reach(box, gears, 1 / 60, R)) }, now));
    now = { speed: m.speed, lateral: m.lateral, yawRate: m.yawRate };
    wheel = Math.abs(m.front.omega) * R;
    log.push({ t, speed: m.speed, wheel, spin: wheel - m.speed, side: Math.abs(m.front.fy),
      yawRate: Math.abs(m.yawRate), gear: gears.gear });
  }
  return log;
}
const at = (log, t) => log[Math.round(t * 60)];

test('under power on grass the front wheels still steer, and recover on the lift', () => {
  const log = drive(GRASS, 0.15, 8, 5, t => t < 3);
  assert.ok(at(log, 2).side > 2500, 'cornering force under power: ' + at(log, 2).side);
  assert.ok(at(log, 2).yawRate > 0.15, 'turning: ' + at(log, 2).yawRate);
  assert.ok(at(log, 3.6).spin < 0.5 && at(log, 3.6).side > 2500, 'recovered');
});

test('on wet grass a spin is brief, then the wheels settle without a loop', () => {
  const log = drive(WET_GRASS, 0, 0, 7, () => true);
  assert.ok(at(log, 0.5).spin > 3, 'a pull-away still spins them, as fast as the engine winds up');
  for (const s of log.filter(s => s.t > 2)) {
    assert.ok(s.spin < 2.6, 'still spinning ' + s.spin.toFixed(1) + ' m/s at ' + s.t.toFixed(1));
  }
  assert.ok(at(log, 6.9).speed > 7, 'and the car gets away as before');
});
