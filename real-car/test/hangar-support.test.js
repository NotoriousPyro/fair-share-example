/* A small burst at one end of the hangar leaves the rest of it standing. */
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
  'models/roof-debris', 'rotor-strike', 'world/building-registry', 'models/support-motion', 'building-damage'].forEach(name => {
  const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
    .replace('return { carve: carve,', 'return { frameOf: frameOf, carve: carve,');
  loadScript.run(source, game);
});
const { THREE, RC } = game;
RC.models.brokenPane = { create: () => {
  const pane = new THREE.Group();
  pane.userData = { hit: () => 0, dispose() {} };
  return pane;
} };
RC.car = { state: { pos: new THREE.Vector3(999, 0, 999) }, groundHeight: () => 0 };

test('the hangar is built to stand, and a burst at one end only costs that end', () => {
  const body = new THREE.Group();
  body.name = 'airportHangar';
  body.userData.size = { x: 40, z: 30, height: 12 };
  body.add(new THREE.Mesh(new THREE.BoxGeometry(40, 12, 30).translate(0, 6, 0),
    new THREE.MeshBasicMaterial()));
  const scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  const f = RC.buildingDamage.frameOf(body);
  assert.ok(f.walls.every(w => w.stress < 1), 'nothing is overloaded as built');
  RC.buildingDamage.blast(new THREE.Vector3(-21.5, 1.2, 0), 6, 600000);
  for (let i = 0; i < 240; i++) RC.buildingDamage.update(1 / 30);
  assert.ok(f.walls.some(w => w.broken), 'the end wall is holed');
  assert.ok(f.bays.filter(b => b.i > 0).every(b => b.top === f.storeys), 'all beyond the end still stands');
});
