'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const web = require('../lan-host/server.js');
const rules = require('../lan-host/dedicated/rules.js');

const read = web.fromFolder(path.join(__dirname, '..'));
const game = rules.load(read), registry = game.buildingRegistry;

test('every building in the layout has a number of its own', () => {
  const catalogue = registry.catalogue();
  const built = game.data.placements.filter(p => /^(buildings|bank|shops|townDealer)\.|^nature\.(barn|silo)$/
    .test(p.model) && p.model !== 'buildings.townGarage');   /* its walls count */
  /* with the airfield's two and the garage's seven walls */
  assert.strictEqual(catalogue.size, built.length + 9);
  built.forEach(p => assert.ok(catalogue.has(registry.id(p.x, p.z)), p.model + ' at ' + p.x + ',' + p.z));
  assert.ok(built.some(p => p.x === 77 && p.z === 150), 'those of the southern streets too');
  const garage = [...catalogue.values()].filter(b => b.model === 'garage-wall');
  assert.strictEqual(new Set(garage.map(b => b.building)).size, 1);
});

/* the models and places the registry repeats, as the game builds them */
test('the garage walls and the airfield stand where the registry has them', () => {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient') ? () => grad : () => ({}),
    set: () => true
  });
  const window = { RC: { models: {} }, document: { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) } };
  const context = vm.createContext({ window, RC: window.RC, THREE, document: window.document });
  for (const file of ['models/buildings.js', 'models/town-garage.js']) {
    vm.runInContext(String(read('js/' + file)), context);
  }
  const at = game.data.placements.find(p => p.model === 'buildings.townGarage');
  const garage = window.RC.models.buildings.townGarage();
  garage.position.set(at.x, 0, at.z);
  garage.rotation.y = at.rotationY;
  garage.updateMatrixWorld(true);
  const has = (x, z, model) => assert.strictEqual(
    (registry.catalogue().get(registry.id(x, z)) || {}).model, model, model + ' at ' + x + ',' + z);
  let walls = 0;
  garage.traverse(o => {
    const size = o.userData.size;
    /* as building-damage.js covers() */
    if (o.name !== 'garage-wall' || !(Math.min(size.x, size.z) <= 0.26 || size.z > 8)) return;
    const p = o.getWorldPosition(new THREE.Vector3());
    has(p.x, p.z, 'garage-wall');
    walls++;
  });
  assert.strictEqual(walls, 7);

  const built = String(read('js/world/placement.js'));
  for (const [model, factory] of [['airport-terminal', 'terminal'], ['control-tower', 'controlTower']]) {
    const [, x, z] = built.match(new RegExp("M\\.airport\\." + factory + "\\(\\), (-?\\d+), (-?\\d+)\\)"));
    has(Number(x), Number(z), model);
  }
});
