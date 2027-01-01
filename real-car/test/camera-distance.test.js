/* node --test real-car/test/ — the chase distance: V picks the near or far
 * end, the wheel and a pinch move between them, the choice is kept in the
 * save, and a wall pulls the view in without overwriting it. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

/* Boots camera.js with the least world it needs. Listeners are captured,
 * the clock is ours, and RC.save is a stub that counts its writes. */
function boot(opts = {}) {
  const listeners = {}, canvasListeners = {};
  const canvas = { style: {}, addEventListener: (t, f) => {
    (canvasListeners[t] = canvasListeners[t] || []).push(f); } };
  let now = 10000;
  const context = { RC: {}, innerWidth: 960, innerHeight: 540,
    addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
    matchMedia: () => ({ matches: false }),
    performance: { now: () => now },
    document: { addEventListener() {}, pointerLockElement: null,
      body: { matches: () => false } } };
  context.window = context.self = context;
  vm.createContext(context);
  const run = f => vm.runInContext(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), context);
  run('vendor/three.min.js');
  run('data/tuning.js');
  run('data/inputMap.js');
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { onResize() {}, scene, renderer: { domElement: canvas } };
  RC.player = { state: { mode: 'driving' } };
  RC.app = { getState: () => 'play' };
  const saved = { data: { cameraDistance: opts.distance !== undefined ? opts.distance : null },
    writes: 0, load() { return this.data; }, save() { this.writes++; } };
  RC.save = saved;
  run('car-orbit.js');
  run('camera.js');
  RC.camera.init();
  const wheel = dy => listeners.wheel[0]({ deltaY: dy, deltaMode: 0,
    target: canvas, preventDefault() {} });
  return { RC, THREE, scene, canvas, listeners, canvasListeners, saved, wheel,
    advance: ms => { now += ms; } };
}

const near = (a, b) => Math.abs(a - b) < 1e-6;

test('the ends stand further off for a longer car', () => {
  const { RC } = boot();
  const orbit = RC.carOrbit;
  const std = orbit.ends(null);
  assert.ok(near(std.near, 4.5) && near(std.far, 15));
  const big = orbit.ends({ z: 8.8 });          /* twice the reference length */
  assert.ok(near(big.near, 8.1) && near(big.far, 27));
  const small = orbit.ends({ z: 2 });          /* kept within 0.75..1.8 */
  assert.ok(near(small.near, 3.375) && near(small.far, 11.25));
  assert.strictEqual(orbit.clamp(99, std), 15);
  assert.strictEqual(orbit.clamp(1, std), 4.5);
  assert.strictEqual(orbit.clamp(9, std), 9);
});

test('V alternates the far and near end and saves at once', () => {
  const b = boot();
  assert.strictEqual(b.RC.camera.distance(), null);   /* tuning default so far */
  b.RC.camera.toggleDistance();
  assert.strictEqual(b.RC.camera.distance(), 15);     /* 8 is nearer the middle: far */
  assert.strictEqual(b.saved.data.cameraDistance, 15);
  assert.strictEqual(b.saved.writes, 1);
  b.RC.camera.toggleDistance();
  assert.strictEqual(b.RC.camera.distance(), 4.5);
  b.RC.camera.toggleDistance();
  assert.strictEqual(b.RC.camera.distance(), 15);
  assert.strictEqual(b.saved.writes, 3);
});

test('the V key does it, and only V, and not when held', () => {
  const b = boot();
  const key = b.listeners.keydown[0];
  key({ code: 'KeyV', repeat: false });
  assert.strictEqual(b.RC.camera.distance(), 15);
  key({ code: 'KeyZ', repeat: false });               /* Z is cockpit/chase, not ours */
  assert.strictEqual(b.RC.camera.distance(), 15);
  key({ code: 'KeyV', repeat: true });                /* held: no repeat */
  assert.strictEqual(b.RC.camera.distance(), 15);
});

test('the wheel moves between the ends and stops at them', () => {
  const b = boot();
  b.wheel(100);                                       /* a notch: about a metre */
  assert.ok(near(b.RC.camera.distance(), 9));
  for (let i = 0; i < 10; i++) b.wheel(10);           /* a trackpad: many small steps */
  assert.ok(near(b.RC.camera.distance(), 10));
  for (let i = 0; i < 100; i++) b.wheel(100);
  assert.strictEqual(b.RC.camera.distance(), 15);     /* the far end */
  for (let i = 0; i < 200; i++) b.wheel(-100);
  assert.strictEqual(b.RC.camera.distance(), 4.5);    /* the near end */
});

test('the wheel is ignored over the UI, in the cockpit, on foot, aiming, Q and menus', () => {
  const b = boot();
  const overUI = dy => b.listeners.wheel[0]({ deltaY: dy, deltaMode: 0,
    target: {}, preventDefault() {} });
  overUI(100);
  assert.strictEqual(b.RC.camera.distance(), null);
  b.RC.camera.setMode('cockpit');
  b.wheel(100);
  assert.strictEqual(b.RC.camera.distance(), null);
  b.RC.camera.setMode('chase');
  b.RC.player.state.mode = 'foot';
  b.wheel(100);
  assert.strictEqual(b.RC.camera.distance(), null);
  b.RC.player.state.mode = 'driving';
  b.RC.weaponWheel = { isOpen: true };                /* Q held */
  b.wheel(100);
  assert.strictEqual(b.RC.camera.distance(), null);
  b.RC.weaponWheel.isOpen = false;
  b.RC.app.getState = () => 'menu';
  b.wheel(100);
  assert.strictEqual(b.RC.camera.distance(), null);
  b.RC.app.getState = () => 'play';
  const pos = new b.THREE.Vector3();
  b.RC.camera.snap({ pos, heading: 0, speed: 0, aim: true });
  b.wheel(100);
  assert.strictEqual(b.RC.camera.distance(), null);
  b.RC.camera.snap({ pos, heading: 0, speed: 0 });
  b.wheel(100);                                       /* allowed again */
  assert.ok(near(b.RC.camera.distance(), 9));
});

test('a wheeled distance is written at most every quarter second', () => {
  const b = boot();
  b.wheel(100);                                       /* first change writes at once */
  assert.strictEqual(b.saved.writes, 1);
  assert.ok(near(b.saved.data.cameraDistance, 9));
  b.advance(100);
  b.wheel(100);                                       /* too soon: held back */
  assert.strictEqual(b.saved.writes, 1);
  assert.ok(near(b.saved.data.cameraDistance, 9));
  b.advance(300);
  b.wheel(100);                                       /* later: the newest value */
  assert.strictEqual(b.saved.writes, 2);
  assert.ok(near(b.saved.data.cameraDistance, 11));
});

test('the saved distance greets him on reload and survives the cockpit switch', () => {
  const b = boot({ distance: 12 });
  assert.strictEqual(b.RC.camera.distance(), 12);
  const pos = new b.THREE.Vector3();
  const drive = { pos, heading: 0, speed: 0 };
  const z = () => b.RC.camera.camera.position.z;
  b.RC.camera.snap(drive);
  assert.ok(near(z(), 12));
  b.RC.camera.setMode('cockpit');
  b.RC.camera.snap(drive);
  b.RC.camera.setMode('chase');
  b.RC.camera.snap(drive);
  assert.ok(near(z(), 12));
  assert.strictEqual(b.RC.camera.distance(), 12);
});

test('a wall pulls the view in and lets it back out, without overwriting the choice', () => {
  const b = boot({ distance: 12 });
  const pos = new b.THREE.Vector3();
  const drive = { pos, heading: 0, speed: 0 };
  const z = () => b.RC.camera.camera.position.z;
  const wall = new b.THREE.Mesh(new b.THREE.PlaneGeometry(20, 20),
    new b.THREE.MeshBasicMaterial({ side: b.THREE.DoubleSide }));
  wall.position.set(0, 1.5, 6);                       /* between car and camera */
  b.scene.add(wall);
  b.scene.updateMatrixWorld(true);
  b.RC.camera.snap(drive);
  assert.ok(z() < 6, 'in front of the wall, got ' + z());
  assert.strictEqual(b.RC.camera.distance(), 12);    /* the setting is untouched */
  b.scene.remove(wall);
  b.scene.updateMatrixWorld(true);
  b.RC.camera.snap(drive);
  assert.ok(near(z(), 12));
});

test('a new distance glides there over frames instead of cutting', () => {
  const b = boot({ distance: 12 });
  const pos = new b.THREE.Vector3();
  const drive = { pos, heading: 0, speed: 0 };
  const z = () => b.RC.camera.camera.position.z;
  b.RC.camera.snap(drive);
  assert.ok(near(z(), 12));
  b.RC.camera.zoom(3);                                /* out to the far end, 15 */
  b.RC.camera.update(0.05, drive);
  const one = z();
  assert.ok(one > 12 && one < 14.5, 'one frame moves it part way, got ' + one);
  for (let i = 0; i < 200; i++) b.RC.camera.update(0.05, drive);
  assert.ok(near(z(), 15));
});

test('a pinch moves the distance and neither finger orbits', () => {
  const b = boot();
  const down = b.canvasListeners.pointerdown[0];
  const move = b.listeners.pointermove[0];
  const up = b.listeners.pointerup[0];
  const finger = (id, x) => ({ pointerId: id, pointerType: 'touch',
    clientX: x, clientY: 100, preventDefault() {} });
  down(finger(1, 100));
  down(finger(2, 200));                               /* span 100 px */
  move(finger(2, 400));                               /* apart: 300 px, 4 m in */
  assert.ok(near(b.RC.camera.distance(), 4.5));       /* clamped at the near end */
  move(finger(2, 150));                               /* together: 50 px, 5 m out */
  assert.ok(near(b.RC.camera.distance(), 9.5));
  up(finger(2));                                      /* one finger left */
  move(finger(1, 500));                               /* does not orbit or zoom */
  assert.ok(near(b.RC.camera.distance(), 9.5));
  assert.strictEqual(b.RC.camera.look().yaw, 0);
});

test('a passenger gets the ends of the car he rides', () => {
  const b = boot();
  b.RC.player.state.mode = 'passenger';
  const mesh = { userData: { size: { x: 2.5, z: 8.8, height: 3 } } };
  b.RC.lanVehicles = { riding: 0, ridden: () => ({ mesh }) };
  b.RC.camera.toggleDistance();
  assert.strictEqual(b.RC.camera.distance(), 27);     /* far end for a long car */
  b.wheel(-100);
  assert.ok(near(b.RC.camera.distance(), 26));
});
