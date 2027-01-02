/* node --test real-car/test/ — turning and pace on foot. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
global.window = global;
require('../js/locomotion.js');
const L = global.RC.locomotion;

/* seconds of holding one direction, as the controller steps it */
function hold(m, want, gait, seconds, tight) {
  let x = 0, z = 0;
  for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
    const turned = L.turn(m.heading, want, Math.abs(m.speed), tight, 1 / 60);
    m.heading = turned.heading;
    m.speed = L.pace(m.speed, gait * turned.share, 1 / 60);
    x -= Math.sin(m.heading) * m.speed / 60;
    z -= Math.cos(m.heading) * m.speed / 60;
  }
  return { x, z };
}

test('he is off promptly, and a run swings round in a short arc', () => {
  const m = { heading: 0, speed: 0 };
  hold(m, 0, 6.5, 0.5);
  assert.strictEqual(m.speed, 6.5);
  const path = hold(m, -Math.PI / 2, 6.5, 0.6);
  assert.ok(Math.abs(m.heading + Math.PI / 2) < 0.01);
  assert.ok(m.speed > 6, 'a corner costs little pace');
  assert.ok(path.z < -0.5 && path.z > -2, 'an arc about a metre deep: ' + path.z);
});

test('asked back from a run he brakes on the spot, then goes back', () => {
  const m = { heading: 0, speed: 6.5 };
  const path = hold(m, Math.PI, 6.5, 0.15);
  assert.strictEqual(m.heading, 0, 'no turn before the foot is planted');
  assert.ok(path.z < 0 && path.z > -1);
  hold(m, Math.PI, 6.5, 1);
  assert.ok(Math.abs(Math.cos(m.heading) + 1) < 0.01 && m.speed === 6.5);
});

test('in a room he pivots without carrying on the wrong way', () => {
  const m = { heading: 0, speed: 0 };
  const path = hold(m, Math.PI, 2, 0.2, true);
  assert.ok(Math.hypot(path.x, path.z) < 0.05, 'turns where he stands');
});
