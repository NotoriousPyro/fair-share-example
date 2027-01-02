/* node --test real-car/test/ — the gearbox sings with its shafts. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
require('../js/sounds/engine-gears.js');
const gears = globalThis.RC.engineGears;

const box = { ratio: 1.9, final: 5, radius: 0.33, cvt: false };
const at = (ratio, speed, cvt) => gears.mesh(Object.assign(gears.shafts(Object.assign({}, box, { ratio, cvt }), speed), { load: 1 }));

test('each gear has its own pitch, the final drive follows the road', () => {
  const third = at(1.9, 20), fourth = at(1.41, 20);
  assert.ok(third.gear > 300 && Math.abs(third.gear - fourth.gear) > 20);
  assert.strictEqual(third.final, fourth.final);
  assert.ok(Math.abs(at(1.9, 40).gear - 2 * third.gear) < 1e-6);
  assert.strictEqual(at(1.9, 0).gear, 0);
});

test('a continuous box glides where a geared one steps', () => {
  const near = cvt => Math.abs(at(1.5, 20, cvt).gear - at(1.501, 20, cvt).gear);
  assert.ok(near(true) < 1);
  assert.ok(at(1.5, 20, true).gear !== at(1.4, 20, true).gear);
});

test('it is heard under load and silent standing', () => {
  const peak = speed => {
    const g = gears.create(8000);
    g.tune(Object.assign(gears.shafts(box, speed), { load: 1 }));
    let most = 0;
    for (let i = 0; i < 4000; i++) most = Math.max(most, Math.abs(g.run()));
    return most;
  };
  assert.strictEqual(peak(0), 0);
  assert.ok(peak(20) > 0.01 && peak(20) < 0.05);
});

/* how loud the tone of one pitch is in a second of a steady box */
function heard(extra, load, times, speed = 25) {
  const rate = 16000, g = gears.create(rate);
  const c = Object.assign(gears.shafts(Object.assign({}, box, extra), speed), { load });
  g.tune(c);
  for (let i = 0; i < rate; i++) g.run();
  const hz = gears.mesh(c).gear * times;
  let re = 0, im = 0;
  for (let i = 0; i < rate; i++) {
    const v = g.run(), a = 2 * Math.PI * hz * i / rate;
    re += v * Math.cos(a);
    im += v * Math.sin(a);
  }
  return 2 * Math.hypot(re, im) / rate;
}

test('a race box sings louder than an ordinary one, and coasts on its octave', () => {
  const race = { race: true };
  assert.ok(heard(race, 1, 1) > 3 * heard({}, 1, 1));
  assert.ok(heard(race, 1, 2) > 0.005 && heard({}, 1, 2) < 1e-4, 'only its teeth have overtones');
  assert.ok(heard(race, 0, 1) < 0.4 * heard(race, 1, 1), 'softer off the throttle');
  assert.ok(heard(race, 0, 2) > 1.5 * heard(race, 0, 1), 'another note there');
  assert.ok(heard(race, 1, 2) < heard(race, 1, 1));
});

test('only a race box fades where it would whistle', () => {
  const top = { ratio: 0.8 };
  assert.ok(gears.mesh(gears.shafts(Object.assign({}, box, top), 70)).gear > 2200);
  assert.ok(Math.abs(heard(top, 1, 1, 70) - 0.016) < 0.001, 'an ordinary one is as loud as before');
  assert.ok(heard({ ratio: 0.8, race: true }, 1, 1, 70) < 0.07 * 0.8);
});
