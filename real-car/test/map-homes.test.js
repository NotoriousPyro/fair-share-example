/* node --test real-car/test/ — the houses that fill the town are not places to
 * drive to: the map and the planner keep to the family homes. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

test('a house on a filled plot is not listed as a destination', () => {
  const THREE = require('../js/vendor/three.min.js'), shell = new THREE.Group();
  const home = (id, kind) => ({ id, kind, shell, front: { x: 0, z: 0 } });
  const window = {};
  window.window = window;
  const context = vm.createContext(window);
  context.THREE = THREE;
  context.RC = { data: { pois: {} }, models: {}, roads: { widths: {} },
    core: { scene: { getObjectByName: () => ({ traverse() {} }) } },
    armyBunker: { place: () => null }, weapons: null,
    homes: { list: [home('1,1', 'cottage'), home('2,2', 'cottage')] },
    cityLots: { parcels: [{ id: '1,1', built: false }, { id: '2,2', built: true }] },
    world: { roadSegments: [], graph: { nodes: {}, edges: [] } } };
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/minimap3d.js'), 'utf8'), context);
  assert.deepStrictEqual(Array.from(context.RC.minimap3d.destinations(), p => p.id), ['home:1,1']);
});
