require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
global.THREE = require('../js/vendor/three.min.js');
require('../js/models/wheel-damage.js');
require('../js/ai-vehicle-damage.js');

let health = 100;
RC.car = { health: { max: 100, of: () => health, state: () => 'ok' } };
const car = new THREE.Group();
const body = new THREE.Group();
car.add(body);
const wheels = [-1, 1, -1, 1].map((x, i) => {
  const node = new THREE.Group();
  body.add(node);
  return { x, z: i < 2 ? -1 : 1, restY: 0.4, node };
});
const rig = { car, body, wheels };
const damping = RC.aiVehicleDamage;
function tick(current, target) {
  return damping.speed(car, current, target, 5, 8, 0.1, RC.models.wheelDamage.effects(car));
}
assert.equal(tick(10, 20), 10.5);
health = 50;
assert.ok(tick(10, 20) < 10.5);
health = 100;
assert.ok(RC.models.wheelDamage.puncture(rig, 0));
assert.ok(tick(22, 30) < 22);
assert.ok(tick(10, 0) > 9.2);
assert.equal(damping.mobile(car), true);
assert.equal(RC.models.wheelDamage.strike(rig, { x: -1, z: -1 }, 35, false, 1).lost, true);
assert.equal(damping.mobile(car), false);
assert.equal(tick(0, 30), 0);
assert.ok(tick(8, 30) < 8);
RC.models.wheelDamage.repair(car);
assert.equal(damping.mobile(car), true);
console.log('Shared AI condition preserves braking momentum, tyre drag, immobilisation and repair.');
