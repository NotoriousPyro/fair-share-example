/* node --test real-car/test/ — far buildings drawn a block at a time, and cut
 * out of the block when near, damaged or changed. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = { console };
game.window = game;
vm.createContext(game);
for (const name of ['vendor/three.min', 'world/block-batches']) {
  loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
}
const { THREE, RC } = game;
const harmed = new Set();
RC.buildingDamage = { harmed: b => harmed.has(b), fallen: () => false };

const world = new THREE.Group();
function building(x, colour) {
  const lod = new THREE.LOD(), near = new THREE.Group(), far = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4),
    new THREE.MeshLambertMaterial({ color: colour }));
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshLambertMaterial({ transparent: true }));
  far.add(wall, glass);
  lod.addLevel(near, 0);
  lod.addLevel(far, 150);
  lod.position.set(x, 0, 0);
  world.add(lod);
  RC.blockBatches.add(lod);
  return { lod, wall, glass };
}
const a = building(10, 0xff0000), b = building(40, 0x0000ff);

const camera = new THREE.PerspectiveCamera();
/* one frame: what is drawn while it renders */
function frame(x) {
  camera.position.set(x, 0, 0);
  world.updateMatrixWorld(true);
  RC.blockBatches.before(camera);
  const batch = world.getObjectByName('block-batches');
  const position = batch && batch.children[0].geometry.attributes.position.array;
  const half = position && position.length / 2;
  const seen = {
    own: [a.wall.visible, b.wall.visible, a.glass.visible],
    block: position ? [position.subarray(0, half), position.subarray(half)]
      .map(p => p.some(v => v !== 0)) : [],
    meshes: batch ? batch.children.length : 0
  };
  RC.blockBatches.after();
  return seen;
}

test('far buildings of a block share one mesh; glass stays their own', () => {
  const seen = frame(-300);
  assert.strictEqual(seen.meshes, 1);
  assert.deepStrictEqual(seen.block, [true, true]);
  assert.deepStrictEqual(seen.own, [false, false, true]);
  assert.ok(a.wall.visible && b.wall.visible, 'left as they were after the frame');
});

test('a near, damaged or changed building is cut out and drawn by itself', () => {
  let seen = frame(-130);     /* 140 m from the first, 170 m from the second */
  assert.deepStrictEqual(seen.block, [false, true]);
  assert.deepStrictEqual(seen.own.slice(0, 2), [true, false]);
  harmed.add(b.lod);
  seen = frame(-300);
  assert.deepStrictEqual(seen.block, [true, false], 'the same frame');
  assert.deepStrictEqual(seen.own.slice(0, 2), [false, true]);
  harmed.delete(b.lod);
  assert.deepStrictEqual(frame(-300).block, [true, true], 'back once repaired');
  a.wall.position.y = -1;
  assert.deepStrictEqual(frame(-300).block, [false, true], 'a part that moved');
});
