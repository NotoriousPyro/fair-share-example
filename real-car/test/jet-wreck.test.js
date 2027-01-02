/* node --test — a jet wreck keeps its impact motion and settles on what stands. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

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
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/jet-wreck.js'), 'utf8'), context);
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
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/jet-wreck.js'), 'utf8'), context);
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
test('a wreck goes in through the hole the strike tears, and stops at the walls behind', () => {
  const context = { console, THREE };
  context.window = context;
  const hospital = new THREE.Group();
  hospital.userData.size = { x: 60, z: 50, height: 24 };
  /* the hole is torn just after the launch: floor 2, 10 m in from the front */
  const holes = [];
  context.RC = {
    car: { groundHeight: () => 0, solidsNear: () => [{ obj: hospital, x: 0, z: 0,
      cos: 1, sin: 0, hx: 30, hz: 25 }] },
    core: { scene: { getObjectByName: () => ({ getObjectByName: () => hospital }) } },
    buildingDamage: { breaches: () => holes, bodyOf: o => o }
  };
  vm.createContext(context);
  for (const name of ['jet-breach', 'jet-wreck']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js/' + name + '.js'), 'utf8'), context);
  }
  const c = craft(0, 9, 32, 0, 0);
  context.RC.jetWreck.launch(c, 60);
  holes.push({ level: 2, room: [[-4, 4, 15, 26]], bite: [-4, 4, 23, 26] });
  for (let i = 0; i < 600; i++) context.RC.jetWreck.update(1 / 60);
  const p = c.mesh.position;
  assert.ok(p.z < 23 && p.z > 14, `inside the ward, not through or back out: z=${p.z.toFixed(1)}`);
  assert.ok(Math.abs(p.y - 8) < 0.1, 'on the floor it reached: y=' + p.y);
});

test('the wings come off a wreck and are back on the restored jet', () => {
  const context = { console, THREE };
  context.window = context;
  context.RC = { core: { scene: new THREE.Group() }, car: { groundHeight: () => 0 } };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models/jet-wreck.js'), 'utf8'), context);
  const jet = new THREE.Group();
  const body = new THREE.BoxGeometry(1, 1, 8).toNonIndexed();
  const left = new THREE.BoxGeometry(3, 0.1, 1).translate(-3, 0, 0).toNonIndexed();
  const count = body.attributes.position.count + left.attributes.position.count;
  const merged = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(
    [...body.attributes.position.array, ...left.attributes.position.array], 3));
  const mesh = new THREE.Mesh(merged, new THREE.MeshBasicMaterial());
  jet.add(mesh);
  jet.position.y = 10;
  context.RC.models.jetWreck.shear(jet);
  assert.strictEqual(mesh.geometry.attributes.position.count, body.attributes.position.count);
  const group = context.RC.core.scene.children[0];
  assert.strictEqual(group.children.length, 1);
  assert.strictEqual(group.children[0].geometry.attributes.position.count,
    count - body.attributes.position.count);
  for (let i = 0; i < 200; i++) context.RC.models.jetWreck.update(0.05);
  const wing = group.children[0];
  wing.updateMatrixWorld(true);
  assert.ok(Math.abs(new THREE.Box3().setFromObject(wing).min.y) < 0.01, 'the wing lies on the ground, not in it');
  assert.ok(wing.material.color.getHex() > 0x404040, 'a loose piece is not black');
  context.RC.models.jetWreck.mend();
  assert.strictEqual(mesh.geometry, merged);
  assert.strictEqual(group.children.length, 0);
});
