// Chassis work on a LAN: the number a driver's car sends and what a friend's copy gets.
const assert = require('assert');
const test = require('./helpers/test.js');
global.window = global;
const owned = { own: { cage: 'cage-competition', lightening: 'lightening-shell' }, bare: {} };
const levels = { 'cage-competition': 4, 'lightening-shell': 3 };
let camber = [-4, -1.5];
const calls = [];
window.RC = {
  tuningParts: { register() {}, fitted: id => owned[id], part: id => ({ level: levels[id] }) },
  tuningChassis: { forCar: id => ({ setup: { camber: id === 'own' ? camber : [0, 0] } }) },
  models: {
    chassisBracing: { apply: (mesh, level) => calls.push(['cage', level]) },
    lightweightBody: { fit: (mesh, level, host) => calls.push(['light', level, host && host.name]) }
  }
};
require('../js/parts/alignment.js');
require('../js/lan/chassis-parts.js');
const chassis = RC.lanChassis;

test('a friend draws the cage, lightening and camber the owner fitted', () => {
  const wheel = (x, z) => ({ position: { x, z }, rotation: { z: 0 } });
  const mesh = { userData: { wheels: [wheel(-1, -1), wheel(1, 1)] }, children: [{ name: 'stance' }] };

  assert.strictEqual(chassis.code('bare'), 0, 'stock');
  chassis.dress(mesh, 0);
  assert.deepStrictEqual(calls, [], 'a stock car is left alone');

  const sent = chassis.code('own');
  assert(sent > 0 && sent <= 1619);
  chassis.dress(mesh, sent);
  chassis.dress(mesh, sent);
  assert.deepStrictEqual(calls.splice(0), [['cage', 4], ['light', 3, 'stance']], 'built once');
  const leans = mesh.userData.wheels.map(w => Math.round(w.rotation.z * 180 / Math.PI * 10) / 10);
  assert.deepStrictEqual(leans, [-4, 1.5]);

  chassis.dress(mesh, 0);
  assert.deepStrictEqual(calls.splice(0), [['cage', 0], ['light', 0, 'stance']], 'stock takes it off');
  assert(mesh.userData.wheels.every(w => Math.abs(w.rotation.z) === 0));

  camber = [-4, -4];
  owned.own = { cage: 'cage-competition', lightening: 'lightening-shell' };
  assert.strictEqual(chassis.code('own'), 1619, 'the highest number tuning.js lets through');
});

test('a cambered wheel with no spin part of its own rolls without wobbling', () => {
  const THREE = require('../js/vendor/three.min.js');
  window.THREE = THREE;
  const pivot = new THREE.Group();
  pivot.position.set(-1, 0.3, -1);
  pivot.add(new THREE.Mesh());
  const car = new THREE.Group();
  car.add(pivot);
  car.userData.wheels = [pivot];
  /* as js/lan/vehicle-visuals.js rolls a friend's wheels, each frame */
  const roll = () => {
    const spin = pivot.userData.spin || pivot;
    if (spin === pivot && pivot.rotation.order !== 'YXZ') pivot.rotation.reorder('YXZ');
    spin.rotation.x -= 1;
    car.updateMatrixWorld(true);
    const rim = pivot.userData.spin || pivot;
    return new THREE.Vector3(1, 0, 0).applyQuaternion(rim.getWorldQuaternion(new THREE.Quaternion()));
  };
  roll();
  RC.alignment.lean(car, [-4, -4]);
  const first = roll();
  assert(Math.abs(first.y) > 0.05, 'the axle leans');
  for (let i = 0; i < 4; i++) assert(roll().distanceTo(first) < 1e-6, 'the lean holds while rolling');
});
