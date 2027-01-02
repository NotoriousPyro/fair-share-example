/* node --test real-car/test/ — ordinary drivers steer their cars along the
 * way they mean to go. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const window = { RC: {} };
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/traffic-steering.js', 'utf8'), { window, RC: window.RC });
const steering = window.RC.trafficSteering;

/* north (towards -z) along x = 0, then a bend of radius r, right or left,
   of `angle`, then straight on */
function way(r, angle, side) {
  return (d) => {
    const into = 20;
    if (d <= into) return { x: 0, z: -d, h: 0 };
    const a = Math.min(angle, (d - into) / r), rest = Math.max(0, d - into - r * angle);
    return {
      x: side * (r - r * Math.cos(a) + rest * Math.sin(a)),
      z: -into - r * Math.sin(a) - rest * Math.cos(a),
      h: -side * a
    };
  };
}

/* drive it as traffic.js does; how far off it got and how hard it jumped */
function run(path, { length, speed, knock = 0, knockAt = 5 }) {
  const v = { mesh: { userData: { size: { z: length } } }, speed, type: 'sedan' };
  let s = 0, worst = 0, wheel = 0, knocked = !knock, b;
  const dt = 1 / 30;
  while (s < 60) {
    const before = b && { x: b.x, z: b.z, h: b.h };
    if (b) v.speed = Math.min(speed, b.cap);
    steering.drive(v, dt, (ahead) => path(s + ahead));
    b = v.body;
    if (before) {
      assert.ok(Math.hypot(b.x - before.x, b.z - before.z) <= v.speed * dt + 1e-6, 'moved only as far as it drove');
      assert.ok(Math.abs(b.h - before.h) < 0.12, 'no jump of the nose');
    }
    wheel = Math.max(wheel, Math.abs(b.wheel));
    if (!knocked && s > knockAt) { steering.shift(v, knock, 0, 0.25); knocked = true; s += 0; }
    s += v.speed * dt;
    const at = path(s), behind = (at.x - b.x) * -Math.sin(at.h) + (at.z - b.z) * -Math.cos(at.h);
    s -= behind * Math.min(1, dt * 5);
    const now = path(s), off = Math.hypot(b.x - now.x, b.z - now.z);
    if (!knock) worst = Math.max(worst, off);
    else worst = off;                                /* where it ends up */
  }
  return { worst, wheel, end: b };
}

test('a car and a long van keep their lane through a sharp corner, either way', () => {
  for (const length of [4.4, 6.5]) {
    for (const side of [1, -1]) {
      const r = run(way(6, Math.PI / 2, side), { length, speed: 9 });
      assert.ok(r.worst < 0.6, `${length} m, side ${side}: ${r.worst.toFixed(2)} m off`);
      assert.ok(r.wheel > 0.25, 'the front wheels turn');
      assert.ok(Math.abs(r.end.wheel) < 0.03, 'and straighten again');
    }
  }
});

test('knocked on a ramp, it steers back without jumping', () => {
  for (const length of [4.4, 6.5]) {
    const r = run(way(23, Math.PI, 1), { length, speed: 11, knock: 1.5, knockAt: 25 });
    assert.ok(r.worst < 0.2, r.worst.toFixed(2) + ' m off at the end');
  }
});

test('it brakes before the bend', () => {
  const v = { mesh: { userData: {} }, speed: 12, type: 'sedan' };
  const path = way(6, Math.PI / 2, 1);
  steering.drive(v, 1 / 30, (a) => path(11 + a));
  steering.drive(v, 1 / 30, (a) => path(11 + a));
  assert.ok(v.body.cap < 11, String(v.body.cap));
});

test('police, sirens and crashing cars are not steered', () => {
  const car = (more) => Object.assign({ mesh: { userData: {} }, type: 'sedan' }, more);
  assert.ok(steering.drives(car()));
  for (const v of [car({ type: 'cruiser' }), car({ skid: {} }), car({ mesh: { userData: { sirenActive: true } } })]) {
    assert.ok(!steering.drives(v));
  }
});

test('on a slick road it slows further before the same bend', () => {
  const cap = (grip) => {
    window.RC.roadGrip = { road: () => grip };
    const v = { mesh: { userData: {} }, speed: 12, type: 'sedan' };
    const path = way(6, Math.PI / 2, 1);
    steering.drive(v, 1 / 30, (a) => path(11 + a));
    steering.drive(v, 1 / 30, (a) => path(11 + a));
    delete window.RC.roadGrip;
    return v.body.cap;
  };
  assert.ok(cap(0.28) < cap(1) * 0.8, `${cap(0.28)} on snow, ${cap(1)} dry`);
});
