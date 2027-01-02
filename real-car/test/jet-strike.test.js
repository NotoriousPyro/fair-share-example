/* An aeroplane flying into a building breaks it where it hit, and no more. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
game.window = game.self = game;
vm.createContext(game);
['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
  'models/structural-parts', 'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
  'models/roof-debris', 'rotor-strike', 'world/building-registry', 'models/support-motion', 'building-damage', 'impact-distribution'].forEach(name => {
  const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
    .replace('return { carve: carve,', 'return { frameOf: frameOf, give: give, carve: carve,');
  loadScript.run(source, game);
});
const { THREE, RC } = game;
RC.models.brokenPane = { create: () => new THREE.Group() };

test('a jet square into a wall hits harder than one glancing off or a wing tip', () => {
  /* a wall facing west at x = -30; flying east is yaw -π/2 */
  const wall = { x: 0, z: 0, hx: 30, hz: 25, cos: 1, sin: 0 };
  const at = new THREE.Vector3(-28, 10, 3);
  const square = RC.impactDistribution.aircraft(wall, at, -Math.PI / 2, 65, false);
  const glancing = RC.impactDistribution.aircraft(wall, at, -0.4, 65, false);
  const wing = RC.impactDistribution.aircraft(wall, at, -Math.PI / 2, 65, true);
  assert.ok(Math.abs(square[0].point.x - -30.3) < 1e-6 && Math.abs(square[0].point.z - 3) < 1e-6);
  assert.strictEqual(square[0].normal.x, -1);
  assert.ok(square[0].torn > 3 && square.length === 3);
  assert.ok(glancing[0].energy < square[0].energy * 0.8 && glancing.length === 1);
  assert.ok(wing[0].energy < square[0].energy / 2 && !wing[0].torn);
});

test('a large building stands under a hard strike, and its far side is untouched', () => {
  const body = new THREE.Group();
  body.name = 'hospital';
  body.userData.size = { x: 60, z: 50, height: 24 };
  body.add(new THREE.Mesh(new THREE.BoxGeometry(60, 24, 50).translate(0, 12, 0),
    new THREE.MeshBasicMaterial()));
  const scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  const f = RC.buildingDamage.frameOf(body);
  const whole = () => f.walls.filter(w => w.broken);
  RC.buildingDamage.give(f);
  assert.strictEqual(whole().length, 0, 'nothing of it is overloaded as built');
  RC.buildingDamage.rotor(body, new THREE.Vector3(-30.3, 10, 0), new THREE.Vector3(-1, 0, 0), 700000, 4.3);
  RC.buildingDamage.give(f);
  assert.ok(whole().length > 0 && whole().length <= 6);
  assert.ok(whole().every(w => w.side === 'x0' && Math.abs(w.az + w.bz) < 20));
  assert.ok(f.bays.every(b => b.top === f.storeys), 'every floor still stands');
  assert.strictEqual(f.wave, undefined);
});

test('the gutted room behind a hole stays inside the building, also at an edge of a small one', () => {
  function body(name, x, z, height) {
    const b = new THREE.Group();
    b.name = name;
    b.userData.size = { x, z, height };
    b.add(new THREE.Mesh(new THREE.BoxGeometry(x, height, z).translate(0, height / 2, 0),
      new THREE.MeshBasicMaterial()));
    const scene = new THREE.Scene();
    scene.add(b);
    RC.core = { scene };
    return b;
  }
  for (const [name, x, z, height, at] of [['airport-terminal', 20, 15, 6, [-10.3, 3.5, 7]],
    ['control-tower', 6, 6, 12, [-3.3, 11.5, 0]], ['hospital', 60, 50, 24, [-30.3, 23, 24.5]]]) {
    const b = body(name, x, z, height);
    RC.buildingDamage.rotor(b, new THREE.Vector3(...at), new THREE.Vector3(-1, 0, 0), 700000, 4.4);
    const room = RC.buildingDamage.frameOf(b).gutted[0];
    b.updateMatrixWorld(true);
    const box = new THREE.Box3();
    room.children.filter(m => m.geometry.type === 'PlaneGeometry')
      .forEach(m => box.expandByObject(m));
    assert.ok(box.min.x >= -x / 2 - 0.05 && box.max.x <= x / 2 && box.min.z >= -z / 2 && box.max.z <= z / 2 &&
      box.min.y >= 0 && box.max.y <= height, name + ' ' + JSON.stringify(box));
  }
});
