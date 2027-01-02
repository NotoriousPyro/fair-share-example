/* node --test real-car/test/ — the tank's mouse: a left click on the view
 * shoots, but not the press that takes the pointer lock and not a click on
 * a button; a held right button is the closer, steadier sight, released
 * when the button or the tank is let go. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function boot() {
  const listeners = {}, docListeners = {}, shots = [], steady = [], views = [];
  let takingPress = false;
  const canvas = { style: {} };
  const el = () => ({ style: {}, classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, appendChild() {}, setAttribute() {}, disabled: false });
  const state = { pos: { x: 0, y: 0, z: 0 }, heading: 0, speed: 0 };
  const tank = { state, group: { position: state.pos, userData: {} },
    bounds: { halfWidth: 1.8, halfLength: 3.5 },
    muzzle: { getWorldPosition: v => v.set(0, 1, 0), getWorldQuaternion: q => q },
    hatch: { x: 0.5, y: 1, z: 0.3 },
    turret: { getWorldPosition: v => v.set(0, 1.5, 0), localToWorld: v => { v.y += 1.5; return v; } },
    update() {}, aim: () => 0, drive() {}, corners: () => [] };
  const RC = {
    car: { solidsNear: () => [], groundHeight: () => -100,
      health: { state: () => 'ok' }, shoveVehicle: () => true, shoveStanding: () => false },
    knockdown: { hit() {}, update() {}, reset() {}, inHull: () => false },
    traffic: { vehicles: [], wrecks: [] }, police: { roadblocks: [], report() {} },
    blast: { clear: () => true },
    player: { state: { mode: 'foot', pos: { copy() {} } }, touch: () => false,
      board() { RC.player.state.mode = 'tank'; }, alight() { RC.player.state.mode = 'foot'; } },
    core: { input: { state: () => ({}) }, renderer: { domElement: canvas },
      scene: { add() {}, remove() {} } },
    camera: { setMode: (...m) => views.push(m), snap() {}, update(dt, v) { RC.followed = v; },
      camera: null, takingPress: () => takingPress, steady: on => steady.push(on) },
    hud: { flash() {} }, app: { getState: () => 'play' },
    tankShells: { fire: () => { shots.push(1); return { fly: () => true, remove() {} }; },
      path: () => null },
    data: { inputMap: { keys: { fire: ['Space'] } } },
    audio: { explosion() {} }
  };
  const context = { RC, innerWidth: 960, innerHeight: 540,
    addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
    performance: { now: () => 10000 },
    document: { createElement: el, body: { appendChild() {}, classList: { toggle() {} } },
      addEventListener: (ty, f) => { (docListeners[ty] = docListeners[ty] || []).push(f); },
      pointerLockElement: null } };
  context.window = context.self = context;
  vm.createContext(context);
  const run = f => loadScript.run(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), context);
  run('vendor/three.min.js');
  RC.camera.camera = new context.THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1600);
  run('tank-drive.js');
  const drive = context.RC.tankDrive;
  const fire = (type, e) => (listeners[type] || []).forEach(f => f(e));
  const lock = () => {
    context.document.pointerLockElement = canvas;
    (docListeners.pointerlockchange || []).forEach(f => f());
  };
  const press = extra => fire((extra && extra.type) || 'pointerdown', Object.assign(
    { type: 'pointerdown', button: 0, pointerType: 'mouse', target: canvas, preventDefault() {} }, extra));
  /* aboard, with the one-second settle after taking it run off */
  assert.ok(drive.take(tank));
  for (let i = 0; i < 25; i++) drive.update(0.05);
  return { RC, drive, fire, press, lock, shots, steady, views,
    setTaking: v => { takingPress = v; }, canvas };
}

test('a left click on the view shoots', () => {
  const b = boot();
  b.press();
  assert.strictEqual(b.shots.length, 1, 'one shell per click');
});

test('the press that asks for the lock is not a shot, and the next one is',
  () => {
    const b = boot();
    b.setTaking(true);           /* a browser that never grants the lock */
    b.press();
    assert.strictEqual(b.shots.length, 0, 'the asking press is not a shot');
    b.press();
    assert.strictEqual(b.shots.length, 1, 'the next press shoots all the same');
  });

test('a click on a button or panel is not a shot', () => {
  const b = boot();
  b.press({ target: { id: 'tank-fire' } });
  assert.strictEqual(b.shots.length, 0);
});

test('a held right button is the steadier sight, let go on release or leave', () => {
  const b = boot();
  b.press({ button: 2 });
  assert.deepStrictEqual(b.steady, [true]);
  b.fire('pointerup', { button: 2 });
  assert.deepStrictEqual(b.steady, [true, false]);
  b.press({ button: 2 });
  b.drive.leave();
  assert.deepStrictEqual(b.steady, [true, false, true, false], 'leaving lets it go too');
});

test('a press that does not ask for the lock rearms the capture guard', () => {
  const b = boot();
  b.setTaking(true);
  b.press();                                   /* the asking press: no shot */
  b.setTaking(false);
  for (let i = 0; i < 70; i++) b.drive.update(0.05);   /* the reload runs off */
  b.press();                                   /* shoots, and rearms the guard */
  assert.strictEqual(b.shots.length, 1);
  b.setTaking(true);
  for (let i = 0; i < 70; i++) b.drive.update(0.05);
  b.press();
  assert.strictEqual(b.shots.length, 1, 'a new asking press is not a shot');
});

test('with the right button held a left click still shoots', () => {
  const b = boot();
  b.press({ button: 2, buttons: 2 });
  /* the browser reports the second button as a move */
  b.press({ type: 'pointermove', button: 0, buttons: 3 });
  assert.strictEqual(b.shots.length, 1);
  b.press({ type: 'pointermove', button: 0, buttons: 2 });
  b.press({ type: 'pointermove', button: -1, buttons: 2 });
  assert.strictEqual(b.shots.length, 1, 'letting go or just moving is no shot');
  b.press({ type: 'pointermove', button: 2, buttons: 1 });
  assert.deepStrictEqual(b.steady, [true, false], 'right let go while left is held');
});

test('after Escape the press that takes the mouse back is not a shot', () => {
  const b = boot();
  b.setTaking(true);
  b.press();
  b.lock();
  b.press();                     /* asking again, after Escape */
  assert.strictEqual(b.shots.length, 0);
});

test('the camera key looks out of the hatch and back, without touching his own car', () => {
  const b = boot();
  assert.strictEqual(b.RC.followed.eye, undefined);
  b.drive.toggleView();
  b.drive.update(0.05);
  const { eye } = b.RC.followed;
  assert.ok(Math.abs(eye.x - 0.5) < 1e-6 && Math.abs(eye.z - 0.3) < 1e-6);
  assert.ok(eye.y > 2.8 && eye.y < 3.2, 'head out of a hatch 2.5 m up, got ' + eye.y);
  b.drive.toggleView();
  b.drive.update(0.05);
  assert.strictEqual(b.RC.followed.eye, undefined);
  assert.deepStrictEqual(b.views.slice(-2), [['cockpit', true], ['chase', true]]);
  b.drive.toggleView();
  b.drive.leave();
  assert.deepStrictEqual(b.views.at(-1), ['chase', true], 'on foot he is seen from behind again');
});
