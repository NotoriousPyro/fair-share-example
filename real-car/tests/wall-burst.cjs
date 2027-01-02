/* A wall that fails under its load stops being in the way of car and walker,
   so it is seen to go: nothing of it is left drawn across the ground floor. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('../test/helpers/load-script.js');

const game = { console: { log: console.log, warn() {}, error() {} }, performance: { now: () => 0 } };
game.window = game.self = game;
vm.createContext(game);
['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
  'models/structural-parts', 'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage', 'models/roof-debris',
  'rotor-strike', 'world/building-registry', 'models/support-motion', 'building-damage'].forEach(name => {
  const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
    .replace('return { carve: carve,', 'return { frameOf: frameOf, give: give, carve: carve,');
  loadScript.run(source, game);
});
const { THREE, RC } = game;
RC.models.brokenPane = { create: () => { const g = new THREE.Group(); g.userData.hit = () => {}; g.userData.dispose = () => {}; return g; } };

const scene = new THREE.Scene(), house = RC.models.buildings.home('farmhouse');
scene.add(house);
RC.core = { scene };
RC.car = { groundHeight: () => 0, state: { pos: new THREE.Vector3(500, 0, 500) } };

const frame = RC.buildingDamage.frameOf(house);
const wall = frame.walls.filter(w => !w.level && w.nz < 0)[0];
/* how much of it a level look from outside runs into */
function drawn() {
  house.updateMatrixWorld(true);
  let hits = 0;
  for (let t = 0.2; t < 0.85; t += 0.1) {
    for (let y = 0.6; y < 2.2; y += 0.3) {
      const from = new THREE.Vector3(wall.ax + (wall.bx - wall.ax) * t, y, wall.az + wall.nz * 2);
      const ray = new THREE.Raycaster(house.localToWorld(from), new THREE.Vector3(0, 0, -wall.nz), 1.7, 2.3);
      const body = house.levels ? house.levels[0].object : house;
      if (ray.intersectObject(body, true).length) hits++;
    }
  }
  return hits;
}
const whole = drawn();
assert.ok(whole > 20, 'the wall is there to begin with: ' + whole);
wall.stress = 1;
RC.buildingDamage.give(frame);
for (let i = 0; i < 600; i++) RC.buildingDamage.update(1 / 60);
assert.ok(wall.broken, 'it gave way');
assert.ok(drawn() < whole * 0.15, 'and is gone from sight: ' + drawn() + ' of ' + whole);

console.log('Failed walls are seen to go.');
