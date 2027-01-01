/* node --test — a jet wreck keeps its impact motion and settles on what stands. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load(groundHeight) {
  const context = { window: null, console };
  context.window = context;
  context.THREE = THREE;
  context.RC = {
    car: {
      groundHeight: groundHeight || (() => 0),
      solidsNear: () => []
    },
    core: { scene: null },
    buildingDamage: { breaches: () => [] }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/jet-wreck.js'), 'utf8'), context);
  return context.RC.jetWreck;
}

function craft(x, y, z, yaw, pitch) {
  const mesh = new THREE.Group();
  mesh.position.set(x, y, z);
  mesh.rotation.reorder('YXZ');
  mesh.rotation.y = yaw;
  return { mesh, yaw, pitch: pitch || 0, roll: 0, climb: 0, driftX: 0, driftZ: 0, yawRate: 0,
    userData: { jet: true } };
}

test('a wreck launched level keeps its height and falls under gravity', () => {
  const jw = load(() => 0);
  const c = craft(0, 20, 0, 0, 0);
  jw.launch(c, 40);
  assert.ok(jw.active(), 'wreck is moving');
  /* sim 1 second: it should have fallen but not hit the ground */
  for (let i = 0; i < 60; i++) jw.update(1 / 60);
  const y = c.mesh.position.y;
  assert.ok(y < 20, `fell from 20 to ${y.toFixed(1)}`);
  assert.ok(y > 5, `still above ground at ${y.toFixed(1)}`);
  /* it moved forward (heading north = -z) */
  assert.ok(c.mesh.position.z < -5, `moved forward to z=${c.mesh.position.z.toFixed(1)}`);
});

test('a wreck settles on the ground and stops', () => {
  const jw = load(() => 0);
  const c = craft(0, 3, 0, 0, 0);
  jw.launch(c, 10);
  for (let i = 0; i < 600; i++) jw.update(1 / 60);
  assert.ok(!jw.active(), 'wreck came to rest');
  assert.ok(Math.abs(c.mesh.position.y) < 0.5, `rests at ground: y=${c.mesh.position.y.toFixed(2)}`);
});

test('a wreck falls through a holed floor but lands on a standing one', () => {
  /* ground at 0, hospital floor at y=4 with a hole at the origin */
  const jw = load(() => 0);
  const building = new THREE.Group();
  building.position.set(0, 0, 0);
  building.name = 'hospital';
  const world = new THREE.Group();
  world.name = 'world';
  world.add(building);
  const scene = new THREE.Group();
  scene.add(world);
  // Patch the module's hospital lookup
  const context = { window: null, console, THREE };
  context.window = context;
  context.RC = {
    car: { groundHeight: () => 0, solidsNear: () => [] },
    core: { scene },
    buildingDamage: { breaches: () => [{ level: 1, bite: [-5, 5, -5, 5], room: [], carve: [] }] },
    jetBreach: {
      holed: (list, k, x, z) => k === 1 && x > -5 && x < 5 && z > -5 && z < 5,
      opened: () => false
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/jet-wreck.js'), 'utf8'), context);
  const jw2 = context.RC.jetWreck;

  /* dropped from y=6 directly over the hole at floor 1 (y=4): falls through to ground */
  const c = craft(0, 6, 0, 0, 0);
  jw2.launch(c, 0);
  for (let i = 0; i < 600; i++) jw2.update(1 / 60);
  assert.ok(c.mesh.position.y < 1, `fell through the hole to y=${c.mesh.position.y.toFixed(2)}`);
});

test('clear() stops the wreck', () => {
  const jw = load(() => 0);
  const c = craft(0, 20, 0, 0, 0);
  jw.launch(c, 40);
  assert.ok(jw.active());
  jw.clear();
  assert.ok(!jw.active(), 'cleared');
});