'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const path = require('node:path');
const web = require('../lan-host/server.js');
const rules = require('../lan-host/dedicated/rules.js');

const read = web.fromFolder(path.join(__dirname, '..'));
const game = rules.load(read), registry = game.buildingRegistry;

test('every building in the layout has a number of its own', () => {
  const catalogue = registry.catalogue();
  const built = game.data.placements.filter(p => /^(buildings|bank|shops|townDealer)\.|^nature\.(barn|silo)$/
    .test(p.model));
  /* with the airfield's two */
  assert.strictEqual(catalogue.size, built.length + 2);
  built.forEach(p => assert.ok(catalogue.has(registry.id(p.x, p.z)), p.model + ' at ' + p.x + ',' + p.z));
  assert.ok(built.some(p => p.x === 77 && p.z === 150), 'those of the southern streets too');
});

/* the places the registry repeats, as the game builds them */
test('the airfield stands where the registry has it', () => {
  const built = String(read('js/world/placement.js'));
  for (const [model, factory] of [['airport-terminal', 'terminal'], ['control-tower', 'controlTower']]) {
    const [, x, z] = built.match(new RegExp("M\\.airport\\." + factory + "\\(\\), (-?\\d+), (-?\\d+)\\)"));
    assert.strictEqual((registry.catalogue().get(registry.id(Number(x), Number(z))) || {}).model, model);
  }
});
