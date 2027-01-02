/* node --test real-car/test/*.test.js — which places of the bunker and the
 * hospital's reception can leave the town out (world/indoor-visibility.js). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function load(file, RC) {
  const context = { window: { RC }, RC, THREE };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), context);
  return context.window.RC;
}

test('reception looks out through its front only', () => {
  const world = new THREE.Group(), hospital = new THREE.Group(), scene = new THREE.Scene();
  hospital.name = 'hospital';
  hospital.userData.size = { x: 60, z: 50 };
  world.name = 'world';
  world.add(hospital);
  scene.add(world);
  const RC = load('hospital.js', {});
  RC.hospital.update(scene, { mode: 'foot', pos: new THREE.Vector3() }, 0);
  const spot = RC.hospital.shelter(new THREE.Vector3(0, 1.7, 22));
  assert.strictEqual(spot.building, hospital);
  assert.strictEqual(spot.openings.length, 1);
  assert.ok(spot.openings[0].containsPoint(new THREE.Vector3(5, 1.5, 24.5)));
  assert.ok(spot.openings[0].min.z > 23);
  assert.strictEqual(RC.hospital.shelter(new THREE.Vector3(0, 1.7, 27)), null, 'outdoors');
  assert.strictEqual(RC.hospital.shelter(new THREE.Vector3(0, 6, 22)), null, 'upstairs');
});

test('under the mound with its doors shut nothing of the town shows', () => {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const game = { console, document: { createElement: () => ({ getContext: () => ink }) }, THREE };
  game.window = game.self = game;
  game.RC = { textures: { grass: () => null }, save: { load: () => ({}) } };
  vm.createContext(game);
  ['models/army-bunker', 'models/bunker-structure', 'army-bunker'].forEach(name =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  const { armyBunker } = game.RC, { SITE } = game.RC.models.armyBunker;
  const scene = new THREE.Scene(), world = new THREE.Group();
  world.name = 'world';
  scene.add(world);
  game.RC.models.trees = { tree: () => new THREE.Group() };
  game.RC.player = { lightFigure() {} };
  game.RC.gangs = { makeMember: () => ({ root: new THREE.Group(), shadow: new THREE.Group(), rig: { spine: new THREE.Group() } }) };
  armyBunker.init(scene);
  const eye = (x, z) => new THREE.Vector3(SITE.x + x, 1.6, SITE.z + z);
  const hall = armyBunker.shelter(eye(0, 4));
  assert.strictEqual(hall.openings.length, 0, 'shut doors: nothing to see out of');
  assert.strictEqual(armyBunker.shelter(eye(0, 15)), null, 'the porch is open');
  assert.strictEqual(armyBunker.shelter(eye(0, 60)), null, 'outdoors');
});
