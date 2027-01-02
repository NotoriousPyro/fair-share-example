/* node --test real-car/test/window-batches.test.js — the stand-in panes of
 * the houses of a block are drawn as one mesh; a house that is damaged or has
 * its rooms is cut out of it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = { console };
game.window = game;
vm.createContext(game);
for (const name of ['vendor/three.min', 'world/window-batches']) {
  loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
}
const { THREE, RC } = game;

test('panes are drawn once a block, and a house leaves it for damage or its rooms', () => {
  const harmed = new Set();
  RC.buildingDamage = { harmed: house => harmed.has(house), fallen: () => false };
  const world = new THREE.Group(), material = new THREE.MeshBasicMaterial();
  const houses = [10, 40].map(x => {
    const building = new THREE.Group(), pane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    building.position.x = x;
    building.add(pane);
    world.add(building);
    RC.windowBatches.add(building, pane);
    return { building, pane };
  });
  /* the corners drawn by the block's mesh, and where they lie */
  const drawn = () => {
    const batch = world.getObjectByName('window-batches').children;
    assert.strictEqual(batch.length, 1);
    const p = batch[0].geometry.attributes.position, at = new Set();
    for (let i = 0; i < p.count; i++) if (p.getX(i)) at.add(Math.round(p.getX(i)));
    return batch[0].visible ? [...at].sort((a, b) => a - b).join() : '';
  };
  const frame = () => {
    RC.windowBatches.before();
    const own = houses.map(h => h.pane.visible);
    const batch = drawn();
    RC.windowBatches.after();
    return { own, batch };
  };

  assert.deepStrictEqual(frame(), { own: [false, false], batch: '10,11,40,41' });
  assert.ok(houses.every(h => h.pane.visible), 'their own again between frames');
  harmed.add(houses[0].building);
  assert.deepStrictEqual(frame(), { own: [true, false], batch: '40,41' });
  houses[1].pane.visible = false;                 /* its rooms are on */
  assert.deepStrictEqual(frame(), { own: [true, false], batch: '' });
  harmed.clear();                                 /* repaired */
  assert.deepStrictEqual(frame(), { own: [false, false], batch: '10,11' });
});
