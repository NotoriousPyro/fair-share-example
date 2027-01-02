require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
global.THREE = require('../js/vendor/three.min.js');
require('../js/rotor-strike.js');
require('../js/flight.js');

/* heading north, hovering; a blade struck a wall to the right */
function craft() {
  return { mesh: new THREE.Group(), yaw: 0, speed: 20, climb: 0, spin: 1, grounded: false,
    seen: null, lean: 0, nod: 0, yawRate: 0, driftX: 0, driftZ: 0 };
}
const hit = { point: new THREE.Vector3(5, 3, 0), normal: new THREE.Vector3(-1, 0, 0), energy: 90000 };
const c = craft(), damage = { lift: 0.6, yaw: 1, imbalance: 0.8, last: hit };
RC.flight.hurt(c, damage, 0.02);
assert.ok(c.driftX < -3, 'thrown off the wall');
assert.ok(c.lean < 0, 'the struck side drops');
const once = c.driftX;
RC.flight.hurt(c, damage, 0.02);
assert.ok(c.driftX > once, 'one strike jolts once');

const tail = craft();
for (let i = 0; i < 100; i++) RC.flight.hurt(tail, { lift: 1, yaw: 0, imbalance: 0.4, last: null }, 0.02);
assert.ok(tail.yaw > 2, 'spins without its tail rotor');

/* what another screen gets */
const blade = () => ({ full: 5, radius: 5, start: 0.5, end: 4.8, sign: 1, angle: 0,
  panel: new THREE.Group(), tip: new THREE.Group() });
const host = [blade(), blade()], guest = [blade(), blade()];
const a = RC.rotorStrike.create(new THREE.Group(), host), b = RC.rotorStrike.create(new THREE.Group(), guest);
host[1].radius = 2;
Object.assign(a.damage, { lift: 0.3, imbalance: 0.6, failed: true });
b.apply(JSON.parse(JSON.stringify(a.state())));
assert.equal(guest[1].radius, 2);
assert.equal(guest[1].tip.visible, false);
assert.equal(b.damage.failed, true);
console.log('Rotor damage: one jolt, spin without a tail, state carries to another screen.');
