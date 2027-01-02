/* A parked car's handles and lamps are merged into parts of their own. Its
   far twin may move all of it into another group: giving the car its own
   meshes back must still take the merged copy away, or it stays drawn. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('../test/helpers/load-script.js');

const game = {};
game.window = game.self = game;
vm.createContext(game);
loadScript.run(fs.readFileSync(path.join(__dirname, '../js/vendor/three.min.js'), 'utf8'), game);
loadScript.run(fs.readFileSync(path.join(__dirname, '../js/world/placement.js'), 'utf8')
  .replace('updateParkedBatchParts: updateParkedBatchParts,', '$& merge: mergeParkedCar,'), game);
const { THREE, RC } = game;

const W = { root: new THREE.Group(),
  mergeStaticGeos: items => items[0].geo.clone() };
const car = new THREE.Group(), body = new THREE.Group(), dark = new THREE.MeshStandardMaterial();
car.add(body);
for (const x of [-1, 1]) {
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.05), dark);
  handle.position.x = x;
  body.add(handle);
}
RC.worldParts.placement(W).merge(car, []);
assert.equal(body.children.length, 0);

const full = new THREE.Group();
car.children.slice().forEach(c => full.add(c));
car.add(full);
car.userData.unmerge();

let meshes = 0;
car.traverse(o => { if (o.isMesh) meshes++; });
assert.equal(meshes, 2, 'the two handles, and no merged copy of them');
console.log('A boarded parked car has one set of handles.');
