const assert = require('node:assert/strict');
global.window = global;
require('../js/combat-input.js');

/* what he holds once his pistol lies on the ground */
let near = false;
global.RC.player = { state: { mode: 'foot' } };
RC.weapons = { state: { dropped: false, equipped: true }, carried: () => 0 };
assert.equal(RC.combatInput.unarmed, false);
RC.weapons.state.dropped = true;
assert.equal(RC.combatInput.unarmed, true, 'no pistol comes back by itself');
RC.player.state.mode = 'driving';
assert.equal(RC.combatInput.unarmed, false);
RC.player.state.mode = 'foot';
RC.weapons.state.dropped = false;
assert.equal(RC.combatInput.unarmed, false, 'armed again once picked up or respawned');
console.log('A dropped pistol leaves empty hands until it is recovered.');
