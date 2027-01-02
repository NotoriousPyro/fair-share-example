/* node --test real-car/test/ — on reduced graphics a far block draws fewer
 * triangles: trim and undersides go, walls, roofs and windows stay. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = { console };
game.window = game;
vm.createContext(game);
for (const name of ['vendor/three.min', 'world/building-lod', 'world/block-batches']) {
  loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
}
const { THREE, RC } = game;
let harmed = false;
const world = new THREE.Group();
const camera = new THREE.PerspectiveCamera();

const buildings = [0, 20].map(x => {
  const lod = new THREE.LOD(), far = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 8), paint);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(8, 0.1, 0.1), paint);
  far.add(wall, trim);
  lod.addLevel(new THREE.Group(), 0);
  lod.addLevel(far, 150);
  lod.position.set(x, 0, 0);
  world.add(lod);
  RC.blockBatches.add(lod);
  return lod;
});
RC.buildingDamage = { harmed: b => harmed && b === buildings[0], fallen: () => false };

/* triangles submitted, and those of them with any size */
function frame(distance) {
  camera.position.set(0, 0, distance);
  world.updateMatrixWorld(true);
  RC.blockBatches.before(camera);
  const p = world.getObjectByName('block-batches').children[0].geometry.attributes.position.array;
  let solid = 0;
  for (let i = 0; i < p.length; i += 9) if (p.subarray(i, i + 9).some(v => v !== 0)) solid++;
  RC.blockBatches.after();
  return [p.length / 9, solid];
}

test('high detail keeps every triangle; reduced detail drops trim when far', () => {
  assert.deepStrictEqual(frame(400), [48, 48]);
  RC.buildingLod.set('off');
  assert.deepStrictEqual(frame(400), [20, 20], 'walls and roof of both: five faces each');
  assert.deepStrictEqual(frame(175), [20, 20], 'still within the margin');
  assert.deepStrictEqual(frame(152), [48, 48], 'full again close by');
  harmed = true;
  assert.deepStrictEqual(frame(400), [20, 10], 'a damaged one is cut out at once');
  harmed = false;
  assert.deepStrictEqual(frame(400), [20, 20], 'and back once repaired');
});
