/* node --test — falling sections strike moving vehicles and each other. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* one car driving along +x at `speed`, moved a frame at a time as the game does */
function world(speed) {
  const context = { console };
  context.window = context.self = context;
  vm.createContext(context);
  for (const file of ['js/vendor/three.min.js', 'js/models/structural-contact.js', 'js/structural-debris.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  const mesh = {}, car = { x: -6, speed, harm: [], pushes: [] };
  context.RC.car = {
    groundHeight: () => 0,
    contactVehicles: () => [{ mesh, x: car.x, y: 0, z: 0, heading: Math.PI / 2, vx: car.speed, vz: 0,
      hx: 1, hz: 2.2, height: 1.5, mass: 1400 }],
    contactPush: (v, dx) => { car.pushes.push(dx); car.speed += dx; },
    crash: (m, impact) => car.harm.push(impact)
  };
  return { THREE: context.THREE, debris: context.RC.structuralDebris, car };
}

function slab(THREE, w, h, d, x, y) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
  m.position.set(x, y, 0);
  new THREE.Group().add(m);          /* in the scene, as a broken piece is */
  return m;
}

function run(w, dt, seconds) {
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    w.car.x += w.car.speed * dt;
    w.debris.step(dt);
  }
}

test('a fast car under a falling slab is struck, slowed and harmed, also in slow frames', () => {
  for (const dt of [1 / 60, 0.2]) {
    const w = world(20), m = slab(w.THREE, 3, 0.2, 3, 0, 2.6);
    w.debris.body(m);
    run(w, dt, 1.2);
    assert.ok(w.car.harm.length === 1, dt + ' harmed once: ' + w.car.harm.length);
    assert.ok(w.car.speed < 19.5 && w.car.speed >= 15, dt + ' slowed, within bounds: ' + w.car.speed);
  }
});

test('a slab falling clear of the car leaves it alone', () => {
  const w = world(20), m = slab(w.THREE, 2, 0.2, 2, 0, 3);
  m.position.z = 5;
  w.debris.body(m);
  run(w, 0.2, 2);
  assert.strictEqual(w.car.harm.length + w.car.pushes.length, 0);
});

test('a falling section strikes one still in the air instead of passing through it', () => {
  const w = world(0);
  w.car.x = 100;
  const low = slab(w.THREE, 2, 0.4, 2, 0, 5), high = slab(w.THREE, 1.6, 0.4, 1.6, 0, 7);
  const under = w.debris.body(low), over = w.debris.body(high, { v: new w.THREE.Vector3(0, -8, 0) });
  let closest = Infinity;
  for (let i = 0; i < 60; i++) {
    w.debris.step(1 / 60);
    closest = Math.min(closest, over.at.y - under.at.y);
  }
  assert.ok(closest > 0.15, 'never through it: ' + closest);
  assert.ok(under.v.y < -6 || under.asleep || low.position.y < 2, 'the lower one was driven on');
});

test('a slab at rest on a parked car falls on when the car pulls away, harming it once', () => {
  const w = world(0);
  w.car.x = 0;
  const m = slab(w.THREE, 3, 0.2, 3, 0, 2.6), body = w.debris.body(m);
  run(w, 1 / 60, 8);
  w.debris.settle(body, 'home');
  assert.ok(body.asleep && m.position.y > 1.2, 'it lies on the roof: ' + m.position.y);
  const harmed = w.car.harm.length;
  run(w, 1 / 60, 3);
  assert.strictEqual(w.car.harm.length, harmed, 'lying there does no more harm');
  w.car.speed = 5;
  run(w, 1 / 60, 4);
  assert.ok(body.asleep && m.position.y < 0.4, 'down on the road: ' + m.position.y);
  assert.ok(w.car.harm.length <= 1, 'one blow in all');
});

test('a car driving into a piece at rest wakes it, and what lay on it comes along', () => {
  const w = world(0);
  w.car.x = -30;
  const low = slab(w.THREE, 2, 0.6, 2, 0, 0.5), high = slab(w.THREE, 1.5, 0.2, 1.5, 0, 2);
  const under = w.debris.body(low);
  run(w, 1 / 60, 4);
  w.debris.settle(under, 'home');
  const over = w.debris.body(high);
  run(w, 1 / 60, 4);
  w.debris.settle(over, 'home');
  assert.ok(under.asleep && over.asleep && high.position.y > 0.6, 'one on the other');
  w.car.speed = 12;
  run(w, 1 / 60, 7);
  assert.ok(Math.hypot(low.position.x, low.position.z) > 0.2, 'the lower one was shoved');
  assert.ok(high.position.y < 0.6 || Math.abs(high.position.x) > 0.2, 'and the upper one moved');
});

test('a sheet lies along a slope and a steep one lets it slide', () => {
  const w = world(0);
  w.car.x = 100;
  const gentle = slab(w.THREE, 2, 0.1, 2, 0, 1), steep = slab(w.THREE, 2, 0.1, 2, 0, 1);
  steep.position.z = 20;
  w.debris.body(gentle, { floor: x => -0.3 * x });
  w.debris.body(steep, { floor: x => -0.9 * x });
  run(w, 1 / 60, 3);
  const up = new w.THREE.Vector3(0, 1, 0).applyQuaternion(gentle.quaternion);
  assert.ok(up.x > 0.2, 'leans with the ground: ' + up.x);
  assert.ok(gentle.position.x < 0.8, 'and holds there: ' + gentle.position.x);
  assert.ok(steep.position.x > 1.5, 'slid downhill: ' + steep.position.x);
});

test('a fragment that rode on a parked car is part of the heap once the car has left', () => {
  const w = world(0);
  w.car.x = 0;
  const m = slab(w.THREE, 0.5, 0.2, 0.5, 0, 2.2), body = w.debris.body(m);
  run(w, 1 / 60, 8);
  let lain = 0;
  w.debris.settle(body, 'home', { after: () => lain++ });
  assert.ok(m.userData.held && !lain, 'waiting on the car');
  w.car.speed = 5;
  run(w, 1 / 60, 20);
  assert.ok(body.asleep && m.position.y < 0.4, 'down on the road: ' + m.position.y);
  assert.ok(!m.userData.held && lain === 1, 'and lies there: ' + lain);
});
