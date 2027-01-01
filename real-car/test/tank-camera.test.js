/* node --test real-car/test/ — a tank takes the mouse like a car does:
 * the lock is offered, locked movement turns the view, and the view goes
 * all the way round without an edge stop. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

function boot(mode) {
  const listeners = {}, canvasListeners = {};
  const locks = [];
  const canvas = { style: {},
    addEventListener: (t, f) => { (canvasListeners[t] = canvasListeners[t] || []).push(f); },
    requestPointerLock: () => { locks.push(1); } };
  const context = { RC: {}, innerWidth: 960, innerHeight: 540,
    addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
    matchMedia: () => ({ matches: false }),
    performance: { now: () => 10000 },
    document: { addEventListener() {}, pointerLockElement: null,
      querySelectorAll: () => [],
      body: { matches: () => false, appendChild() {}, classList: { toggle() {} } } } };
  context.window = context.self = context;
  vm.createContext(context);
  const run = f => vm.runInContext(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), context);
  run('vendor/three.min.js');
  run('data/tuning.js');
  run('data/inputMap.js');
  const { RC } = context;
  RC.core = { onResize() {}, renderer: { domElement: canvas }, scene: new context.THREE.Scene() };
  RC.player = { state: { mode } };
  RC.app = { getState: () => 'play' };
  run('car-orbit.js');
  run('camera.js');
  RC.camera.init();
  const fire = (type, e) => (listeners[type] || []).forEach(f => f(e));
  /* a press on the canvas reaches the window's capture listener first,
     then the canvas's own */
  const down = e => { fire('pointerdown', e); (canvasListeners.pointerdown || []).forEach(f => f(e)); };
  return { RC, context, canvas, locks, fire, down,
    move: e => fire('pointermove', e) };
}

const mouse = (x, extra) => Object.assign({ pointerId: 1, pointerType: 'mouse',
  clientX: x, clientY: 100, button: 0, target: null, preventDefault() {} }, extra);

test('a tank offers the pointer lock like a car does', () => {
  for (const mode of ['foot', 'driving', 'tank']) {
    const b = boot(mode);
    b.down(mouse(100, { target: b.canvas }));
    assert.strictEqual(b.locks.length, 1, mode + ' takes the mouse');
  }
  const menu = boot('tank');
  menu.RC.app.getState = () => 'menu';
  menu.down(mouse(100, { target: menu.canvas }));
  assert.strictEqual(menu.locks.length, 0, 'not while a menu is up');
});

test('locked movement turns the tank view instead of being dropped', () => {
  const b = boot('tank');
  b.context.document.pointerLockElement = b.canvas;
  const yaw0 = b.RC.camera.look().yaw;
  b.move({ pointerId: 1, movementX: 50, movementY: 0, clientX: 0, clientY: 0 });
  assert.ok(Math.abs(b.RC.camera.look().yaw - yaw0) > 0.1, 'the view turned');
});

test('the tank view goes all the way round with no edge stop', () => {
  const b = boot('tank');
  b.context.document.pointerLockElement = b.canvas;
  /* 20 events of 0.6 rad: 12 rad in all, past three half turns */
  for (let i = 0; i < 20; i++) {
    b.move({ pointerId: 1, movementX: 100, movementY: 0, clientX: 0, clientY: 0 });
    assert.ok(Math.abs(b.RC.camera.look().yaw) <= Math.PI + 1e-9, 'kept within half a turn');
  }
  const yaw = b.RC.camera.look().yaw;
  assert.ok(Math.abs(yaw - (12 - 4 * Math.PI)) < 1e-6,
    'wrapped round continuously, got ' + yaw);
});

test('an unlocked drag still aims the tank and also wraps', () => {
  const b = boot('tank');
  b.down(mouse(100, { target: b.canvas }));
  for (let i = 0; i < 20; i++) {
    b.move({ pointerId: 1, clientX: 100 + (i + 1) * 100, clientY: 100 });
  }
  const yaw = b.RC.camera.look().yaw;
  assert.ok(Math.abs(yaw - (12 - 4 * Math.PI)) < 1e-6, 'drag wraps too, got ' + yaw);
});
