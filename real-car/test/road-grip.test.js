'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = { RC: {} };
const context = vm.createContext({ window, RC: window.RC });
for (const name of ['data/tuning', 'data/physicsTuning', 'tyre-forces', 'tuning-chassis', 'road-grip']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
}
const RC = window.RC;
const DRY = { wet: 0, snow: 0 }, RAIN = { wet: 1, snow: 0 }, SNOW = { wet: 0, snow: 1 };

/* the same car on the same asphalt, from 20 m/s: braking, or turning */
function drive(on, tyres, input, seconds) {
  const tune = RC.tuningChassis.of(tyres && { tyres });
  const mu = 0.9 * tune.grip * RC.roadGrip.factor('asphalt', on, tune);
  const car = RC.tyreForces.create();
  const now = { speed: 20, lateral: 0, yawRate: 0 };
  let far = 0, turned = 0, slip = 0;
  for (let t = 0; t < seconds && now.speed > 0.1; t += 1 / 60) {
    const m = car.step(1 / 60, Object.assign({ mu, drive: 0 }, input, now));
    far += m.speed / 60;
    turned += m.yaw;
    slip = Math.max(slip, Math.abs(m.rear.slipAngle));
    Object.assign(now, { speed: m.speed, lateral: m.lateral, yawRate: m.yawRate });
  }
  return { far, turned: Math.abs(turned), slip };
}

test('stopping takes longer in the wet, and much longer on snow', () => {
  const [dry, wet, snow] = [DRY, RAIN, SNOW].map(on => drive(on, null, { brake: 1 }, 20).far);
  assert.ok(wet > dry * 1.3 && snow > wet * 1.6, [dry, wet, snow].join(' '));
});

test('on a slick road the car turns less, and does not spin', () => {
  const [dry, wet, snow] = [DRY, RAIN, SNOW].map(on => drive(on, null, { steer: 0.12 }, 1.5));
  assert.ok(wet.turned < dry.turned && snow.turned < wet.turned * 0.8);
  assert.ok(snow.turned > 0.1 && snow.slip < 0.2, 'still steers: ' + snow.turned + ' ' + snow.slip);
});

test('tyres matter, clear weather is as before, and it comes back as the road dries', () => {
  const stop = (on, tyres) => drive(on, tyres, { brake: 1 }, 20).far;
  assert.ok(stop(RAIN, 'tyres-race') > stop(RAIN, 'tyres-road'));
  assert.ok(stop(SNOW, 'tyres-road') < stop(SNOW));
  assert.equal(RC.roadGrip.factor('grass', DRY, RC.tuningChassis.of({ tyres: 'tyres-race' })), 1);

  RC.weather = { state: { wetness: 1, snow: 0 } };
  let covered = false;
  RC.precipitation = { sheltered: () => covered };
  assert.ok(RC.roadGrip.road() < 0.65 && RC.roadGrip.pace() < 0.85);
  assert.equal(RC.roadGrip.under(0.1, 0, 2, 0).wet, 1);
  covered = true;
  const first = RC.roadGrip.under(0.1, 0, 2, 0).wet;
  assert.ok(first < 1 && first > 0.5, 'eased');
  covered = false;
  RC.weather.state.wetness = 0;
  assert.equal(RC.roadGrip.road(), 1);
});
