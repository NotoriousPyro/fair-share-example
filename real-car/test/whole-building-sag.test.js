/* node --test real-car/test/whole-building-sag.test.js — a building that has
 * lost nothing hangs straight, whatever a bumper touches it with. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  const context = { console: { log() {}, warn() {}, error: console.error }, performance: { now: () => Date.now() } };
  context.window = context.self = context;
  vm.createContext(context);
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  context.document = { createElement: () => ({ getContext: () => ink, style: {} }) };
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'models/buildings', 'models/house-structure',
    'models/structural-parts', 'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/building-parts',
    'models/business-parts', 'models/town-garage', 'models/exposed-room', 'models/interior-damage',
    'models/roof-debris', 'models/structural-deformation', 'rotor-strike', 'world/building-registry',
    'models/support-motion', 'structural-debris', 'building-damage'].forEach(name => {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), context);
  });
  return context;
}

test('a bumper against the back wall of the whole garage bends nothing of it', () => {
  const g = game(), { THREE, RC } = g;
  RC.models.brokenPane = { create: () => Object.assign(new THREE.Group(), { userData: { hit: () => 0, dispose() {} } }) };
  RC.car = { state: { pos: new THREE.Vector3(999, 0, 999) }, groundHeight: () => 0 };
  RC.buildingRestoration = { touch() {}, clear() {}, update() {} };
  RC.homes = { add() {}, list: [] };
  const body = RC.models.buildings.townGarage(), scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  body.updateMatrixWorld(true);
  const shapes = () => {
    const list = [];
    body.traverse(o => { if (o.isMesh) list.push(o.geometry.uuid); });
    return list.join();
  };
  /* the game has its frame before the car gets there: its columns are asked for */
  RC.buildingDamage.columns(body);
  const built = shapes(), back = body.getObjectByName('garage-walls').children[1];
  for (let i = 0; i < 5; i++) {
    RC.buildingDamage.hit(back, { x: -2.9, z: -4.8, nx: 0, nz: 1 }, 2.8, () => null, () => null, 1400);
    for (let n = 0; n < 60; n++) RC.buildingDamage.update(1 / 30);
  }
  assert.strictEqual(shapes(), built);
});

test('struck buildings take turns when the shared time covers only one', () => {
  const g = game(), { THREE, RC } = g;
  RC.models.brokenPane = { create: () => Object.assign(new THREE.Group(), { userData: { hit: () => 0, dispose() {} } }) };
  RC.car = { state: { pos: new THREE.Vector3(999, 0, 999) }, groundHeight: () => 0 };
  RC.buildingRestoration = { touch() {}, clear() {}, update() {} };
  RC.homes = { add() {}, list: [] };
  let tick = 0;                 /* a clock that counts how often it is asked */
  g.performance.now = () => tick++;
  RC.frameBudget = { run: (most, work) => work(tick + 100) };
  const scene = new THREE.Scene();
  RC.core = { scene };
  const bodies = [0, 60].map(x => {
    const body = RC.models.buildings.townGarage();
    body.position.x = x;
    scene.add(body);
    return body;
  });
  scene.updateMatrixWorld(true);
  const shape = body => {
    const list = [];
    scene.traverse(o => {
      if (o.isMesh && Math.abs(o.getWorldPosition(new THREE.Vector3()).x - body.position.x) < 20) list.push(o.geometry.uuid);
    });
    return list.join();
  };
  const at = [0, 0];
  bodies.forEach(body => RC.buildingDamage.blast(
    { x: body.position.x, y: 1, z: -6 }, 8, 4e6, null, [body]));
  const built = bodies.map(shape);      /* as the blow itself left them */
  for (let n = 1; n < 5000 && !(at[0] && at[1]); n++) {
    RC.buildingDamage.update(1 / 30);
    bodies.forEach((body, i) => { if (!at[i] && shape(body) !== built[i]) at[i] = n; });
  }
  assert.ok(at[0] && at[1], 'both are worked on: ' + at);
  assert.ok(Math.abs(at[0] - at[1]) < Math.min(...at) / 2, 'neither waits for the other: ' + at);
});
