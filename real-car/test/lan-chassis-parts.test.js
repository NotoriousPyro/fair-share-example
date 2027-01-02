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
