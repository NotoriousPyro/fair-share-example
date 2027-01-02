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

test('the town is walked once, not again for a hit on what is no building', () => {
  const THREE = require('../js/vendor/three.min.js');
  const source = require('node:fs').readFileSync(path.join(__dirname, '../js/world/building-registry.js'), 'utf8');
  const scene = new THREE.Scene();
  let walks = 0;
  const traverse = scene.traverse;
  scene.traverse = function (visit) { walks++; traverse.call(this, visit); };
  const window = { THREE, RC: { core: { scene },
    buildingDamage: { covers: o => o.name === 'shop', bodyOf: o => o } } };
  window.window = window;
  require('node:vm').runInNewContext(source, window);
  const { buildingRegistry } = window.RC;
  const shop = x => {
    const body = new THREE.Group();
    body.name = 'shop';
    body.userData.size = { x: 8, z: 8, height: 4 };
    body.position.x = x;
    scene.add(body);
    return body;
  };
  const first = shop(0), tree = new THREE.Group();
  assert.strictEqual(buildingRegistry.of(first).solids[0], first);
  assert.strictEqual(buildingRegistry.idOf(tree), -1);
  assert.strictEqual(buildingRegistry.find(12345), null);
  assert.strictEqual(walks, 1);
  const second = shop(20);                    /* built later, and said so */
  buildingRegistry.clear();
  assert.strictEqual(buildingRegistry.of(second).solids[0], second);
});
