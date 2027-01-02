/* node --test real-car/test/ — the chase distance: V picks the near or far
 * end, the wheel and a pinch move between them, the choice is kept in the
 * save, and a wall pulls the view in without overwriting it. Also the
 * drive-by wall share (RC.camera.freeShare) that keeps the aiming eye out
 * of a wall. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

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
  const run = f => loadScript.run(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), context);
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
  assert.ok(near(std.near, 4.2) && near(std.usual, 5.2) && near(std.far, 10));
  const big = orbit.ends({ z: 8.8 });          /* twice the reference length */
  assert.ok(near(big.near, 7.56) && near(big.far, 18));
  const small = orbit.ends({ z: 2 });          /* kept within 0.75..1.8 */
  assert.ok(near(small.near, 3.15) && near(small.far, 7.5));
  assert.strictEqual(orbit.clamp(99, std), 10);
  assert.strictEqual(orbit.clamp(1, std), 4.2);
  assert.strictEqual(orbit.clamp(9, std), 9);
  /* the eye: just over the roof, lower close in, never steep from far out */
  assert.ok(near(orbit.height(5.2, null), 2.1));
  assert.ok(orbit.height(4.2, null) < 2 && orbit.height(10, null) < 3.1);
  assert.ok(orbit.height(2, null) > orbit.height(4.2, null), 'up over the car against a wall');
  assert.ok(orbit.height(8.3, { z: 7, height: 3.1 }) > 3.6, 'over a tall roof');
});

test('V alternates the far and near end and saves at once', () => {
  const b = boot();
  assert.strictEqual(b.RC.camera.distance(), null);   /* tuning default so far */
  b.RC.camera.toggleDistance();
  assert.strictEqual(b.RC.camera.distance(), 10);     /* the usual 5.2 is nearer the near end: far */
  assert.strictEqual(b.saved.data.cameraDistance, 10);
  assert.strictEqual(b.saved.writes, 1);
  b.RC.camera.toggleDistance();
  assert.strictEqual(b.RC.camera.distance(), 4.2);
  b.RC.camera.toggleDistance();
  assert.strictEqual(b.RC.camera.distance(), 10);
  assert.strictEqual(b.saved.writes, 3);
});

test('the V key does it, and only V, and not when held', () => {
  const b = boot();
  const key = b.listeners.keydown[0];
  key({ code: 'KeyV', repeat: false });
  assert.strictEqual(b.RC.camera.distance(), 10);
  key({ code: 'KeyZ', repeat: false });               /* Z is cockpit/chase, not ours */
  assert.strictEqual(b.RC.camera.distance(), 10);
  key({ code: 'KeyV', repeat: true });                /* held: no repeat */
  assert.strictEqual(b.RC.camera.distance(), 10);
});

test('the wheel moves between the ends and stops at them', () => {
  const b = boot();
  b.wheel(100);                                       /* a notch: about a metre */
  assert.ok(near(b.RC.camera.distance(), 6.2));
  for (let i = 0; i < 10; i++) b.wheel(10);           /* a trackpad: many small steps */
  assert.ok(near(b.RC.camera.distance(), 7.2));
  for (let i = 0; i < 100; i++) b.wheel(100);
  assert.strictEqual(b.RC.camera.distance(), 10);     /* the far end */
  for (let i = 0; i < 200; i++) b.wheel(-100);
  assert.strictEqual(b.RC.camera.distance(), 4.2);    /* the near end */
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
  assert.ok(near(b.RC.camera.distance(), 6.2));
});

test('a wheeled distance is written at most every quarter second', () => {
  const b = boot();
  b.wheel(100);                                       /* first change writes at once */
  assert.strictEqual(b.saved.writes, 1);
  assert.ok(near(b.saved.data.cameraDistance, 6.2));
  b.advance(100);
  b.wheel(100);                                       /* too soon: held back */
  assert.strictEqual(b.saved.writes, 1);
  assert.ok(near(b.saved.data.cameraDistance, 6.2));
  b.advance(300);
  b.wheel(100);                                       /* later: the newest value */
  assert.strictEqual(b.saved.writes, 2);
  assert.ok(near(b.saved.data.cameraDistance, 8.2));
});

test('the saved distance greets him on reload and survives the cockpit switch', () => {
  const b = boot({ distance: 9 });
  assert.strictEqual(b.RC.camera.distance(), 9);
  const pos = new b.THREE.Vector3();
  const drive = { pos, heading: 0, speed: 0 };
  const z = () => b.RC.camera.camera.position.z;
  b.RC.camera.snap(drive);
  assert.ok(near(z(), 9));
  b.RC.camera.setMode('cockpit');
  b.RC.camera.snap(drive);
  b.RC.camera.setMode('chase');
  b.RC.camera.snap(drive);
  assert.ok(near(z(), 9));
  assert.strictEqual(b.RC.camera.distance(), 9);
});

test('a wall pulls the view in and lets it back out, without overwriting the choice', () => {
  const b = boot({ distance: 9 });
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
  assert.strictEqual(b.RC.camera.distance(), 9);    /* the setting is untouched */
  b.scene.remove(wall);
  b.scene.updateMatrixWorld(true);
  b.RC.camera.snap(drive);
  assert.ok(near(z(), 9));
});

test('a new distance glides there over frames instead of cutting', () => {
  const b = boot({ distance: 8 });
  const pos = new b.THREE.Vector3();
  const drive = { pos, heading: 0, speed: 0 };
  const z = () => b.RC.camera.camera.position.z;
  b.RC.camera.snap(drive);
  assert.ok(near(z(), 8));
  b.RC.camera.zoom(2);                                /* out to the far end, 10 */
  b.RC.camera.update(0.05, drive);
  const one = z();
  assert.ok(one > 8 && one < 9.5, 'one frame moves it part way, got ' + one);
  for (let i = 0; i < 200; i++) b.RC.camera.update(0.05, drive);
  assert.ok(near(z(), 10));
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
  assert.ok(near(b.RC.camera.distance(), 4.2));       /* clamped at the near end */
  move(finger(2, 150));                               /* together: 50 px, 5 m out */
  assert.ok(near(b.RC.camera.distance(), 9.2));
  up(finger(2));                                      /* one finger left */
  move(finger(1, 500));                               /* does not orbit or zoom */
  assert.ok(near(b.RC.camera.distance(), 9.2));
  assert.strictEqual(b.RC.camera.look().yaw, 0);
});

test('a passenger gets the ends of the car he rides', () => {
  const b = boot();
  b.RC.player.state.mode = 'passenger';
  const mesh = { userData: { size: { x: 2.5, z: 8.8, height: 3 } } };
  b.RC.lanVehicles = { riding: 0, ridden: () => ({ mesh }) };
  b.RC.camera.toggleDistance();
  assert.ok(near(b.RC.camera.distance(), 20.17));     /* far end for a long car */
  b.wheel(-100);
  assert.ok(near(b.RC.camera.distance(), 19.17));
});

test('looking round a car does not turn the view of the aircraft boarded next', () => {
  const b = boot();
  const pos = new b.THREE.Vector3(), drive = { pos, heading: 0, speed: 0 };
  b.RC.camera.snap(drive);
  b.canvasListeners.pointerdown[0]({ pointerId: 1, clientX: 0, clientY: 0, preventDefault() {} });
  b.listeners.pointermove[0]({ pointerId: 1, clientX: 300, clientY: 0, preventDefault() {} });
  b.RC.camera.update(0.05, drive);
  assert.ok(Math.abs(b.RC.camera.look().yaw) > 1);
  b.RC.player.state.mode = 'foot';
  b.RC.flight = { active: () => true };
  assert.strictEqual(b.RC.camera.flightLook(0.05).yaw, 0);
});

test('the drive-by wall share: a wall between cuts it, the car looked past does not', () => {
  const b = boot();
  const { THREE, scene, RC } = b;
  const from = new THREE.Vector3(0, 1.5, 0), to = new THREE.Vector3(0, 1.5, -3);
  /* dt past the candidate interval rebuilds the pre-filtered list each call */
  const share = past => RC.camera.freeShare(from, to, past || null, 1);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.2), new THREE.MeshBasicMaterial());
  wall.position.set(0, 1.5, -1.5);                  /* front face at z -1.4, half way */
  scene.add(wall);
  scene.updateMatrixWorld(true);
  const blocked = share();
  assert.ok(blocked > 0.4 && blocked < 0.6, 'a wall half way cuts the share, got ' + blocked);
  scene.remove(wall);
  scene.updateMatrixWorld(true);
  assert.strictEqual(share(), 1, 'with no wall the whole way is free');
  const car = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2, 1.5, 2), new THREE.MeshBasicMaterial());
  body.position.set(0, 1.5, -2.5);                  /* between: front face at z -1.5 */
  car.add(body);
  scene.add(car);
  scene.updateMatrixWorld(true);
  const hitsBody = share();
  assert.ok(hitsBody > 0.4 && hitsBody < 0.6, 'the body between blocks like a wall, got ' + hitsBody);
  assert.strictEqual(share(car), 1, 'the car he looks past is not a wall');
});

test('the wall share sees a house wall facing away and puts its material back', () => {
  const b = boot();
  const { THREE, scene, RC } = b;
  const from = new THREE.Vector3(0, 1.5, 0), to = new THREE.Vector3(0, 1.5, -3);
  const house = new THREE.Group();
  house.userData.size = { x: 8, z: 8, height: 4 };
  const mat = new THREE.MeshBasicMaterial();        /* FrontSide */
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), mat);
  pane.position.set(0, 1.5, -1.5);
  pane.rotation.y = Math.PI;                        /* its face looks away from the ray */
  house.add(pane);
  scene.add(house);
  scene.updateMatrixWorld(true);
  const share = RC.camera.freeShare(from, to, null, 1);
  assert.ok(share > 0.4 && share < 0.6, 'a wall facing away still cuts the way, got ' + share);
  assert.strictEqual(mat.side, THREE.FrontSide, 'the material side is put back');
});
