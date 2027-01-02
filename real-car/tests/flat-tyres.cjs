require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
global.THREE = require('../js/vendor/three.min.js');
require('../js/data/tuning.js');
require('../js/data/physicsTuning.js');
require('../js/tyre-forces.js');
require('../js/models/wheel-damage.js');

const damage = RC.models.wheelDamage;
const curve = RC.data.tuning.car.accelCurve;
function engine(v) {
  const i = curve.findIndex(k => k[0] >= v);
  if (i <= 0) return curve[i ? curve.length - 1 : 0][1];
  const a = curve[i - 1], b = curve[i];
  return a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]);
}
/* flats by wheel index: 0, 1 front, 2, 3 rear */
function hurtBy(flats) {
  const rig = { car: new THREE.Group(), body: null,
    wheels: [0, 1, 2, 3].map(i => ({ x: i % 2 ? 0.8 : -0.8, z: i < 2 ? -1.35 : 1.35, restY: 0.34 })) };
  flats.forEach(i => damage.puncture(rig, i));
  return damage.effects(rig.car);
}
/* full throttle, straight ahead, as car.js drives it */
function drive(flats, speed, seconds) {
  const hurt = hurtBy(flats), tyres = RC.tyreForces.create();
  for (let t = 0; t < seconds * 60; t++) {
    const m = tyres.step(1 / 60, { speed, drive: engine(speed) * (hurt ? hurt.drive : 1), mu: 0.9 });
    speed = m.speed;
    if (hurt) speed = Math.max(0, speed - damage.resistance(hurt, speed, m.front.loadN, m.rear.loadN) / 60);
  }
  return speed * 3.6;
}

const all = [0, 1, 2, 3];
/* from rest */
const rest = [[], [0], all].map(f => drive(f, 0, 6));
assert.ok(rest[1] > 0.7 * rest[0] && rest[1] < 0.93 * rest[0], 'one flat is felt: ' + rest);
assert.ok(rest[2] < 0.45 * rest[0] && rest[2] > 10, 'four flats labour but move: ' + rest);
/* at 79 km/h: no sudden stop, then four flats cannot hold it */
assert.ok(drive(all, 22, 0.1) > 78, 'momentum is kept at the puncture');
assert.ok(drive(all, 22, 3) > 60);
assert.ok(drive(all, 22, 30) < 55);
assert.ok(drive([0], 22, 30) > 80);
console.log('Flat tyres: one is felt, four crawl, speed bleeds off.');
for (const f of [[], [0], [2], all]) console.log(f.join() || 'sound', 'rest 6s', drive(f, 0, 6).toFixed(0),
  '| from 79: 3s', drive(f, 22, 3).toFixed(0), '10s', drive(f, 22, 10).toFixed(0), '| top', drive(f, 0, 90).toFixed(0));

/* the squashed sidewall comes with the flat and goes with the repair */
const body = new THREE.Group(), node = new THREE.Group();
body.add(node);
node.position.y = 0.34;
const car = new THREE.Group();
damage.puncture({ car, body, wheels: [{ x: -0.8, z: -1.35, restY: 0.34, node }] }, 0);
damage.visual(car);
damage.visual(car);
assert.equal(body.children.filter(c => c.name === 'flatBulge').length, 1);
damage.repair(car);
assert.equal(body.children.length, 1);
