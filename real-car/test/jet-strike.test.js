/* An aeroplane flying into a building breaks it where it hit, and no more. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const game = { console: { log() {}, warn() {}, error() {} }, performance };
game.window = game.self = game;
vm.createContext(game);
['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
  'models/structural-parts', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
  'models/roof-debris', 'rotor-strike', 'building-damage', 'impact-distribution'].forEach(name => {
  const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
    .replace('return { carve: carve,', 'return { frameOf: frameOf, give: give, carve: carve,');
  vm.runInContext(source, game);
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
