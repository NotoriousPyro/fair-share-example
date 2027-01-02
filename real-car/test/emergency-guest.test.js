'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* what a friend's game has: the host's ambulance as a copy on no road */
test('a friend who hurts somebody sends no unit, and the game goes on', () => {
  let guest = false;
  const game = vm.createContext({ console });
  game.window = game;
  game.RC = {
    lanPopulation: { guest: () => guest },
    police: { report() {} },
    data: { graph: { nodes: { a: { x: 0, z: 0 } }, edges: [] } },
    aiVehicleDamage: { mobile: () => true },
    traffic: { vehicles: [{ type: 'ambulance', x: 0, z: 0, mesh: { userData: {} } }] }
  };
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/emergency.js'), 'utf8'), game);
  game.RC.emergency.update(0.1);
  guest = true;
  game.RC.police.report('personHarm', { victim: 'pedestrian', x: 0, z: 0 });
  assert.doesNotThrow(() => game.RC.emergency.update(0.1));
  assert.strictEqual(game.RC.traffic.vehicles[0].mesh.userData.sirenActive, undefined);
});
