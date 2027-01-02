/* What contact does to a wheel. Run: node --test (from real-car/). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
global.window = global;
global.THREE = require('../js/vendor/three.min.js');
require('../js/models/wheel-damage.js');
const damage = RC.models.wheelDamage;

/* a sedan: half a metre of nose and tail beyond each axle and more */
function sedan() {
  return { car: new THREE.Group(), body: null,
    wheels: [0, 1, 2, 3].map((i) => ({ x: i % 2 ? 0.8 : -0.8, z: i < 2 ? -1.35 : 1.35, restY: 0.34 })) };
}
const wheel = { x: 0.95, z: -1.35 }, nose = { x: 0, z: -2.3 }, corner = { x: 0.95, z: -2.3 },
  door = { x: 0.95, z: 0 };
/* blows far enough apart to be crashes of their own */
function hits(rig, list) {
  let now = 0;
  const real = performance.now;
  performance.now = () => (now += 5000);
  try { list.forEach(([at, speed]) => damage.strike(rig, at, speed, false, 2)); } finally { performance.now = real; }
  return damage.effects(rig.car);
}

test('scrapes and ordinary bumper hits leave the wheels alone', () => {
  assert.strictEqual(hits(sedan(), [[wheel, 9], [wheel, 10], [nose, 22], [corner, 20], [door, 25]]), null);
});

test('moderate knocks at a wheel bend it once: a light pull, however often', () => {
  const fx = hits(sedan(), Array(8).fill([wheel, 13]));
  assert.ok(Math.abs(fx.pull) > 0 && Math.abs(fx.pull) < 0.01, 'pull ' + fx.pull);
  assert.ok(fx.brake > 0.95 && fx.steer === 1 && fx.drive === 1 && !fx.lost.length && !fx.flatFront);
});

test('one long contact is one crash', () => {
  const rig = sedan();
  damage.strike(rig, wheel, 18, false, 2);
  const bend = rig.car.userData.wheelDamage.wheels[1].bend;
  for (let i = 0; i < 20; i++) damage.strike(rig, wheel, 18, false, 2);
  assert.strictEqual(rig.car.userData.wheelDamage.wheels[1].bend, bend);
});

test('a hard hit flattens, a destructive one straight at the wheel takes it off', () => {
  assert.strictEqual(hits(sedan(), [[wheel, 18]]).flatFront, 1);
  assert.strictEqual(hits(sedan(), [[wheel, 25]]).lost.length, 1);
});

test('a wreck at speed breaks a wheel through the nose too', () => {
  assert.strictEqual(hits(sedan(), [[nose, 36]]).lost.length, 1);
});
