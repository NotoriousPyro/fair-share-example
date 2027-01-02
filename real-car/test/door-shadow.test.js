/* node --test real-car/test/ — a shut front door is left out of the shadow
 * map, and casts again while it stands open. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

test('a front door casts a shadow only while it is open', () => {
  const game = { console };
  game.window = game;
  vm.createContext(game);
  for (const name of ['vendor/three.min', 'models/buildings']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
  }
  const house = game.RC.models.buildings.home('cottage');
  const casting = () => {
    let n = 0;
    house.traverse(o => {
      if (o.name === 'front-door') o.traverse(m => { if (m.isMesh && m.castShadow) n++; });
    });
    return n;
  };
  assert.strictEqual(casting(), 0);
  house.userData.frontDoor.angle = 1;
  assert.ok(casting() > 0);
  house.userData.frontDoor.angle = 0;
  assert.strictEqual(casting(), 0);
});
