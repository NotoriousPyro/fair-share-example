'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function boot(fleet) {
  const listeners = {};
  const canvas = { style: {}, addEventListener() {} };
  const context = { RC: {}, innerWidth: 960, innerHeight: 540,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    matchMedia: () => ({ matches: false }), performance: { now: () => 10000 },
    document: { addEventListener() {}, pointerLockElement: null, body: { matches: () => false } } };
  context.window = context.self = context;
  vm.createContext(context);
  const run = file => loadScript.run(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), context);
  run('vendor/three.min.js');
  run('data/tuning.js');
  run('data/inputMap.js');
  const { RC, THREE } = context;
  const scene = new THREE.Scene(), truck = new THREE.Group(), van = new THREE.Group();
  truck.name = 'fire-truck';
  van.name = 'van';
  scene.add(truck, van);
  RC.core = { onResize() {}, scene, renderer: { domElement: canvas } };
  RC.player = { state: { mode: 'driving', car: { mesh: truck } } };
  RC.app = { getState: () => 'play' };
  RC.save = { load: () => ({}), save() {} };
  const visibility = [], targets = [];
  RC.car = { mesh: new THREE.Group(), setCockpitView(on) { visibility.push(on); } };
  RC.models = { firetruckCabin: {
    of(mesh) { return mesh === truck ? { mesh } : null; },
    target(mesh, pos, look, yaw, pitch, up) {
      targets.push({ mesh, yaw, pitch });
      pos.set(3, 2.4, -8);
      look.set(3, 2.2, -18);
      up.set(0.1, 0.99, 0);
      return true;
    }
  }, fleetCabins: fleet ? {
    of(mesh) { return mesh === van ? { mesh } : null; },
    target(mesh, pos, look, yaw, pitch, up) {
      targets.push({ mesh, yaw, pitch });
      pos.set(4, 1.5, -6);
      look.set(4, 1.3, -16);
      up.set(0, 1, 0);
      return true;
    }
  } : null };
  run('car-orbit.js');
  run('camera.js');
  RC.camera.init();
  return { RC, THREE, truck, van, visibility, targets };
}

test('a fitted fire engine uses its world eye target instead of the low starter eye', () => {
  const b = boot(), state = { pos: new b.THREE.Vector3(10, 0, 20), heading: 0.4,
    bodyPitch: 0.1, bodyRoll: -0.05, speed: 0 };
  b.RC.camera.setMode('cockpit');
  b.RC.camera.snap(state);
  assert.strictEqual(b.targets.length, 1);
  assert.strictEqual(b.targets[0].mesh, b.truck);
  assert.deepStrictEqual([...b.RC.camera.camera.position.toArray()], [3, 2.4, -8]);
  assert.deepStrictEqual([...b.RC.camera.camera.up.toArray()], [0.1, 0.99, 0]);
});

test('the real cab does not switch on the starter interior; other taken vehicles keep it', () => {
  const b = boot();
  b.RC.camera.setMode('cockpit');
  assert.deepStrictEqual(b.visibility, [], 'no starter substitution for the fitted truck');
  b.RC.player.state.car.mesh = b.van;
  b.RC.camera.setMode('chase');
  b.RC.camera.setMode('cockpit');
  assert.deepStrictEqual(b.visibility, [false, true], 'the ordinary foreign-car path is unchanged');
});

test('a fleet-fitted van uses its own eye and never switches on the starter', () => {
  const b = boot(true);
  b.RC.player.state.car.mesh = b.van;
  const state = { pos: new b.THREE.Vector3(10, 0, 20), heading: 0.4, speed: 0 };
  b.RC.camera.setMode('cockpit');
  b.RC.camera.snap(state);
  assert.deepStrictEqual(b.visibility, []);
  assert.strictEqual(b.targets.length, 1);
  assert.strictEqual(b.targets[0].mesh, b.van);
  assert.deepStrictEqual([...b.RC.camera.camera.position.toArray()], [4, 1.5, -6]);
});

test('while the workshop holds the view, the driving camera leaves it alone', () => {
  const b = boot(), state = { pos: new b.THREE.Vector3(10, 0, 20), heading: 0.4, speed: 0 };
  let held = true;
  b.RC.workshopCamera = { outside: () => held };
  b.RC.camera.setMode('cockpit');
  const camera = b.RC.camera.camera;
  camera.position.set(1, 2, 3);                 /* where the workshop put it */
  b.RC.camera.update(1 / 60, state);
  assert.deepStrictEqual([...camera.position.toArray()], [1, 2, 3]);
  assert.strictEqual(b.targets.length, 0, 'nothing is worked out to be thrown away');
  held = false;
  b.RC.camera.update(1 / 60, state);
  assert.strictEqual(b.targets.length, 1, 'and the view is his again afterwards');
});
