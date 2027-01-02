/* node --test real-car/test/ — where nothing is drawn (lan-host/dedicated) a
 * building is made in full only, and is the same one. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load(headless) {
  const game = { console };
  game.window = game;
  vm.createContext(game);
  for (const name of ['vendor/three.min', 'models/buildings', 'models/shop-upper-floors',
    'models/city-frontages']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
  }
  game.RC.headless = headless;
  game.RC.buildingStream = { add() {}, defer(lod, parts) { lod.parts = parts; } };
  return game.RC.models.buildings;
}

/* every corner of the full level, and what the game reads of the building */
function full(lod) {
  const corners = [];
  lod.updateMatrixWorld(true);
  lod.levels[0].object.traverse(o => {
    if (o.isMesh) corners.push(o.name + ':' + o.geometry.attributes.position.count);
  });
  return { corners, facts: Object.keys(lod.userData).sort() };
}

test('the server makes one level, the browser three, and the full one matches', () => {
  const browser = load(false), server = load(true);
  for (const make of [b => b.house(3), b => b.home('cottage'), b => b.shop(), b => b.hospital(),
    b => b.frontage(1, 0, 0)]) {
    const seen = make(browser), unseen = make(server);
    assert.strictEqual(seen.levels.length, 3);
    assert.strictEqual(unseen.levels.length, 1);
    assert.deepStrictEqual(JSON.stringify(full(unseen)), JSON.stringify(full(seen)));
  }
});

test('a shop front of the server still gets its full look when one goes in', () => {
  const shop = load(true).frontage(1, 0, 0);
  const job = shop.parts.build();
  let step;
  do step = job.next(); while (!step.done);
  assert.strictEqual(step.value.length, 1);
  shop.parts.attach(step.value);
  shop.parts.detach();
});
