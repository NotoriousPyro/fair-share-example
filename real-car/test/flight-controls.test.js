/* node --test real-car/test/ — what aircraft do with their controls: a tapped
 * key is a nudge, a held one turns fully without delay, a stick is as far as
 * it is pushed. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = { RC: {} };
const context = vm.createContext({ window, RC: window.RC });
['flight-approach', 'flight-dynamics', 'helicopter-controls'].forEach(name =>
  loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), context));
const RC = window.RC;

const aircraft = () => ({ yaw: 0, speed: 45, power: 0.7, climb: 0, pitch: 0, roll: 0, spin: 1,
  grounded: false, lean: 0, nod: 0, mesh: { userData: {}, position: { x: 0, y: 60, z: 0 } } });
const hands = o => Object.assign({ keys: 0, stick: 0, yaw: 0, more: false, less: false, up: false, down: false }, o);
function run(c, k, seconds, step) {
  for (let i = 0; i < Math.round(seconds * 60); i++) step(c, hands(k), 1 / 60);
  return c;
}
const plane = (c, k, dt) => RC.flightDynamics.fly(c, k, dt, 0);
const heli = (c, k, dt) => RC.helicopterControls.fly(c, k, dt, () => {});

test('a tap banks a plane gently and it levels itself; held, it rolls right round', () => {
  const tap = run(aircraft(), { keys: 1 }, 0.1, plane);
  assert.ok(tap.roll < 0 && tap.roll > -0.15, 'a nudge: ' + tap.roll);
  run(tap, {}, 1, plane);
  assert.strictEqual(Math.abs(tap.roll), 0);
  const c = aircraft();
  let far = 0, turned = 0, last = 0;
  for (let i = 0; i < 300 && turned < 2 * Math.PI; i++) {
    plane(c, hands({ keys: 1 }), 1 / 60);
    const step = Math.atan2(Math.sin(c.roll - last), Math.cos(c.roll - last));
    assert.ok(Math.abs(step) < 0.07, 'no snapping: ' + step);
    turned += Math.abs(step);
    last = c.roll;
    far = Math.max(far, Math.abs(c.yaw));
  }
  assert.ok(turned >= 2 * Math.PI, 'a full roll: ' + turned);
  assert.ok(far < 1, 'and no runaway turn: ' + far);
});

test('on its back it stays until rolled out, and pulling into a bank tightens the turn', () => {
  const over = aircraft();
  over.roll = 3;
  run(over, {}, 1, plane);
  assert.strictEqual(over.roll, 3);
  const banked = up => {
    const c = aircraft();
    c.roll = -1.2;
    return -run(c, { up }, 1, plane).yaw;
  };
  assert.ok(banked(true) > banked(false) * 1.5, banked(true) + ' against ' + banked(false));
});

test('a half-pushed stick rolls half as fast', () => {
  const half = run(aircraft(), { stick: -0.5 }, 0.4, plane), full = run(aircraft(), { stick: -1 }, 0.4, plane);
  assert.ok(Math.abs(half.roll * 2 - full.roll) < 1e-9, half.roll + ' ' + full.roll);
});

test('a helicopter pivots on its pedals without banking', () => {
  const c = run(aircraft(), { yaw: 1 }, 1, heli);
  assert.ok(c.yaw < -1, 'the pedals swing the nose: ' + c.yaw);
  assert.strictEqual(c.roll, 0, 'and never banks: ' + c.roll);
  const back = run(c, { yaw: -1 }, 2, heli);
  assert.ok(back.yaw > 0.5, 'and back the other way: ' + back.yaw);
});

test('the cyclic banks progressively and levels when let go', () => {
  const tap = run(aircraft(), { keys: 1 }, 0.15, heli);
  assert.ok(tap.roll < 0 && tap.roll > -0.85, 'a nudge banks part way: ' + tap.roll);
  const hold = run(aircraft(), { keys: 1 }, 1, heli);
  assert.ok(Math.abs(hold.roll + 0.85) < 1e-9, 'full bank: ' + hold.roll);
  run(hold, {}, 1, heli);
  assert.strictEqual(hold.roll, 0, 'levels again: ' + hold.roll);
});

test('a bank turns it with way on, and at a hover eases it sideways', () => {
  const fast = run(aircraft(), { keys: 1 }, 1, heli);
  assert.ok(fast.yaw < -0.1, 'the bank turns the course: ' + fast.yaw);
  const hover = aircraft();
  hover.speed = 0;
  run(hover, { keys: 1 }, 1.5, heli);
  assert.strictEqual(hover.speed, 0, 'no forward surge: ' + hover.speed);
  assert.ok(Math.hypot(hover.slideX, hover.slideZ) > 0.5, 'eases sideways: ' + hover.slideX + ',' + hover.slideZ);
  run(hover, {}, 2, heli);
  assert.strictEqual(Math.hypot(hover.slideX, hover.slideZ), 0, 'and settles');
});

test('a steep bank costs lift, and levelling recovers it', () => {
  const c = aircraft();
  c.speed = 0;
  run(c, { keys: 1 }, 2, heli);
  assert.ok(c.climb < -0.5, 'sinks in the bank: ' + c.climb);
  const sinking = c.climb;
  run(c, {}, 2.5, heli);
  assert.ok(c.climb > sinking && Math.abs(c.climb) < 0.5, 'recovers to a hover: ' + c.climb);
});

test('the collective climbs, sinks and holds the height', () => {
  assert.ok(run(aircraft(), { up: true }, 2, heli).climb > 2, 'up climbs');
  assert.ok(run(aircraft(), { down: true }, 2, heli).climb < -1, 'down sinks');
  assert.ok(Math.abs(run(aircraft(), {}, 2, heli).climb) < 0.2, 'hands off holds');
});

test('it brakes to a hover and only then eases back', () => {
  const c = aircraft();
  c.speed = 20;
  run(c, { less: true }, 2, heli);
  assert.ok(c.speed < 5, 'brakes: ' + c.speed);
  run(c, { less: true }, 3, heli);
  assert.ok(c.speed < 0 && c.speed >= -8, 'eases back: ' + c.speed);
  run(c, {}, 3, heli);
  assert.strictEqual(c.speed, 0, 'and stops: ' + c.speed);
});

test('on the ground it stands until the collective lifts it', () => {
  const c = aircraft();
  c.grounded = true;
  c.speed = 0;
  run(c, { keys: 1, more: true }, 1, heli);
  assert.strictEqual(c.speed, 0);
  assert.strictEqual(c.roll, 0);
  assert.strictEqual(c.grounded, true);
  run(c, { up: true }, 1, heli);
  assert.strictEqual(c.grounded, false);
  assert.ok(c.climb > 0.5, 'lifts: ' + c.climb);
});

test('a failed rotor still rolls it over and drops it', () => {
  const c = aircraft();
  c.mesh.userData.rotorDamage = { failed: true, lift: 0.4, yaw: 0.5, imbalance: 0.3 };
  for (let i = 0; i < 120; i++) heli(c, hands(), 1 / 60);
  assert.ok(c.climb < -5, 'falls: ' + c.climb);
  assert.ok(Math.abs(c.roll) > 0.5, 'rolls over: ' + c.roll);
});

test('under its stalling speed a wing drops, nose first', () => {
  const c = aircraft();
  c.speed = 15;
  assert.ok(plane(c, hands(), 1 / 60) < -5);
  assert.ok(c.pitch < 0);
});

test('in the air a plane rolls about its body, which stays where it is', () => {
  const page = vm.createContext({ window: { RC: {} } });
  page.self = page.window;
  loadScript.run(fs.readFileSync(__dirname + '/../js/vendor/three.min.js', 'utf8'), page);
  page.RC = page.window.RC;
  loadScript.run(fs.readFileSync(__dirname + '/../js/flight.js', 'utf8'), page);
  const THREE = page.THREE || page.window.THREE;
  const mesh = new THREE.Object3D();
  mesh.rotation.order = 'YXZ';
  mesh.position.set(0, 60, 0);
  const middle = () => new THREE.Vector3(0, 1.4, 0).applyQuaternion(mesh.quaternion).add(mesh.position);
  const c = { kind: 'plane', grounded: false, yaw: 0.5, pitch: 0, roll: 0, mesh };
  page.RC.flight.lie(c, 0);
  const was = middle();
  c.roll = Math.PI;
  page.RC.flight.lie(c, 0);
  assert.ok(middle().distanceTo(was) < 1e-6, 'moved ' + middle().distanceTo(was));
});

test('a bank at a hover eases it sideways without turning it, and forward flight holds its height', () => {
  const context = { window: { RC: {} } };
  context.RC = context.window.RC;
  require('vm').runInNewContext(require('fs').readFileSync(__dirname + '/../js/helicopter-controls.js', 'utf8'), context);
  const fly = (k, secs) => {
    const c = { mesh: { position: { x: 0, y: 30, z: 0 }, userData: {} }, spin: 1, climb: 0, speed: 0,
      yaw: 0, pitch: 0, roll: 0, lean: 0, nod: 0 };
    const p = c.mesh.position;
    for (let i = 0; i < secs * 60; i++) {
      context.RC.helicopterControls.fly(c, k, 1 / 60, () => {});
      p.x += c.slideX / 60;
      p.y += c.climb / 60;
    }
    return c;
  };
  const banked = fly({ keys: 1 }, 3);
  require('assert').ok(Math.abs(banked.yaw) < 0.01, 'turned ' + banked.yaw);
  require('assert').ok(banked.mesh.position.x > 4, 'went right ' + banked.mesh.position.x);
  const ahead = fly({ more: true }, 8);
  require('assert').ok(Math.abs(ahead.mesh.position.y - 30) < 0.5, 'height ' + ahead.mesh.position.y);
});

const air = RC.flightApproach, prop = () => RC.flightDynamics.wing(aircraft());

test('with flaps the aeroplane holds a final under 80 km/h that stalls it clean', () => {
  for (const [flaps, stalls] of [[2, false], [0, true]]) {
    const c = aircraft();
    Object.assign(c, { speed: 21.9, power: 0.25, flaps });
    run(c, {}, 2, plane);
    assert.strictEqual(!!c.stalled, stalls, 'flaps ' + flaps);
  }
  assert.ok(air.stallSpeed(prop(), 2) * 3.6 < 75 && Math.abs(air.stallSpeed(prop(), 0) - 24.7) < 1e-9);
});

test('a slow pulled flight warns first, then stalls; unloading and power recover it', () => {
  const c = aircraft();
  Object.assign(c, { speed: 22, power: 0.3 });
  run(c, { up: true }, 0.5, plane);
  assert.ok(c.warned && !c.stalled, 'time to react');
  run(c, { up: true }, 1.0, plane);
  assert.ok(c.stalled && c.pitch < 0, 'then the nose drops');
  run(c, { down: true, more: true }, 2, plane);
  assert.ok(!c.stalled && !c.warned, 'flying again');
});

test('a tap on the throttle is a fine step', () => {
  const c = run(aircraft(), { more: true }, 0.1, plane);
  assert.ok(c.power > 0.71 && c.power < 0.73, String(c.power));
});
