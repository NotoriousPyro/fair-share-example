require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
let focused = true;
global.document = { hasFocus: () => focused, getElementById: () => null, querySelector: () => null };
require('../js/combat-input.js');
RC.player = { state: { mode: 'foot' } };
require('../js/projectile-collision.js');
require('../js/weapons.js');
require('../js/arrest.js');

/* what he holds once his pistol lies on the ground */
const weapons = RC.weapons;
weapons.state.equipped = true;
RC.app = { getState: () => 'play' };
RC.vehicleEntry = { active: false };
assert.equal(RC.combatInput.unarmed, false);
weapons.state.dropped = true;
assert.equal(RC.combatInput.unarmed, true, 'no pistol comes back by itself');
RC.player.state.mode = 'driving';
assert.equal(weapons.fire().reason, 'dropped', 'no shot from a car without it');
weapons.state.dropped = false;
assert.notEqual(weapons.fire().reason, 'dropped');
RC.player.state.mode = 'foot';
assert.equal(RC.combatInput.unarmed, false, 'armed again once picked up or respawned');

/* when an arrest brings the gun down */
let reloading = false;
weapons.ammoState = () => ({ reloading });
const fresh = () => ({ idle: 0, quiet: 0, clock: 20, fought: -9, foot: true, choice: 'comply' });
function wait(r, seconds, done, speed = 0) {
  for (let t = 0; t < seconds - 1e-9; t += 0.1) RC.arrest.waitOut(r, done, speed, 0.1);
  return RC.arrest.givingUp(r);
}
let r = fresh();
assert.equal(wait(r, 1), false, 'a short stop is no surrender');
assert.equal(wait(r, 1.5), true, 'standing still long enough is');
assert.equal(wait(r, 0.1, 'move'), false, 'and moving starts it again');
assert.equal(wait(r, 1), false);
reloading = true;
assert.equal(wait(fresh(), 6), false, 'never while reloading');
reloading = false;
focused = false;
assert.equal(wait(fresh(), 6), false, 'never while the window is not looked at');
focused = true;
assert.equal(wait(fresh(), 6, 'aim'), false, 'never while aiming');
assert.equal(wait(fresh(), 6, null, 3), false, 'never while running');
r = fresh();
r.choice = null;
assert.equal(wait(r, 6), false, 'only once he is giving up');
console.log('A dropped pistol stays dropped; only a lasting surrender drops it.');
