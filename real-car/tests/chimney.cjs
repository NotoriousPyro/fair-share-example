/* A real farmhouse loses the front corner beside its chimney: the chimney
   comes down with it. While the house is whole beside it, it stands. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('../test/helpers/load-script.js');

const game = { console: { log: console.log, warn() {}, error() {} }, performance: { now: () => 0 } };
game.window = game.self = game;
vm.createContext(game);
['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
  'models/structural-parts', 'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage', 'models/roof-debris',
  'rotor-strike', 'world/building-registry', 'models/support-motion', 'building-damage']
  .forEach(name => loadScript(game, path.join(__dirname, '../js', name + '.js')));
const { THREE, RC } = game;
/* panes need a canvas to draw their cracks on */
RC.models.brokenPane = { create: () => { const g = new THREE.Group(); g.userData.hit = () => {}; g.userData.dispose = () => {}; return g; } };

const house = RC.models.buildings.home('farmhouse'), scene = new THREE.Scene();
scene.add(house);
RC.core = { scene };
RC.homes = { list: [] };
RC.car = { groundHeight: () => 0, state: { pos: new THREE.Vector3(500, 0, 500) } };

/* how high the house itself still reaches where its chimney stands */
function stack() {
  const c = house.userData.chimneys[0];
  house.updateWorldMatrix(true, true);
  const ray = new THREE.Raycaster(new THREE.Vector3(c[0] + 0.2, 30, c[1] - 0.4), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(house.levels[0].object, true)[0];
  return hit ? 30 - hit.distance : 0;
}
assert.ok(stack() > 5, 'it starts as a tall stack: ' + stack());
for (let hit = 0; hit < 2; hit++) {
  RC.buildingDamage.blast(new THREE.Vector3(6.1, 1.5, 4.4), 6, 320000, () => true);
  for (let frame = 0; frame < 150; frame++) RC.buildingDamage.update(1 / 60);
}
assert.ok(RC.buildingDamage.fallen(house), 'the corner came down');
assert.ok(stack() < 1, 'the chimney went with it: ' + stack().toFixed(1));
RC.buildingDamage.clear();
assert.ok(stack() > 5, 'and is back in a new round');

console.log('Chimney: comes down with the bay beside it.');
