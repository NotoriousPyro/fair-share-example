// Fitted parts on a LAN: the numbers a driver sends and what a friend makes of them.
const assert = require('assert');
global.window = global;
window.RC = {
  car: { mesh: { userData: {} }, state: { rpm: 3200.4, gear: 2, throttle: true } },
  tuningParts: { current: () => 'own' },
  tuningChassis: { forCar: () => ({ front: -0.05, rear: -0.04 }) },
  tuningEngine: { state: { boost: 0.6, rotor: 0.9, parts: {
    exhaust: 'exhaust-race', intake: 'intake-sports', turbo: 'turbo-conversion', stage: 'turbo-stage-2' } } }
};
require('../js/lan/tuning.js');
const tuning = RC.lanTuning;

const sent = tuning.fields(RC.car.mesh, true);
assert(tuning.valid(sent));
assert.deepStrictEqual(sent.slice(0, 2), [-50, -40]);
assert(!tuning.valid([-500].concat(sent.slice(1))), 'no car sits that low');
assert.deepStrictEqual(tuning.fields(RC.car.mesh, false), [-50, -40, 0, 0, 0, 0, 0, 0], 'parked: looks only');

const car = { row: [5, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0].concat(sent), speed: 12 };
let heard = tuning.heard(car);
assert.deepStrictEqual(heard.engine.parts, {
  exhaust: 'exhaust-race', intake: 'intake-sports', turbo: 'turbo-conversion', stage: 'turbo-stage-2' });
assert.deepStrictEqual([heard.rpm, heard.gear, heard.throttle, heard.speed], [3200, 2, 1, 12]);
assert.strictEqual(heard.engine.rotor, 0.9, 'the friend hears the same spin');
car.row[13 + 5] = 3 * 2;                           /* changes up and lifts off */
heard = tuning.heard(car);
assert.deepStrictEqual([heard.engine.shift, heard.engine.shifts, heard.engine.releases], ['up', 1, 1]);
assert.strictEqual(tuning.heard({ row: car.row.slice(0, 13) }), null);

/* the friend's copy: body lowered beside its wheels, a flame per new burst */
const node = (name) => ({ name, children: [], position: { x: 0, y: 0, z: 0 }, rotation: { x: 0 },
  userData: {}, add(c) { this.children = this.children.filter(o => o !== c); c.parent = this;
    this.children.push(c); if (c.parent.owner) c.parent.owner(c); } });
global.THREE = { Group: function () {
  const g = node('');
  g.add = function (c) { mesh.children = mesh.children.filter(o => o !== c); this.children.push(c); };
  return g;
} };
const mesh = node('car'), body = node('body'), wheels = [node('wheel'), node('wheel')];
wheels[0].position.z = -1.3; wheels[1].position.z = 1.3;
[body].concat(wheels).forEach(c => mesh.add(c));
mesh.userData.wheels = wheels;
let pops = 0;
RC.models = { exhaustFlames: { on: () => ({ pop: () => pops++, update() {}, clear() {} }) } };
const drawn = { mesh, row: car.row.slice() };
drawn.row[19] = 4;
tuning.update(drawn, 0.016);
const stance = mesh.children.find(c => c.name === 'stance');
assert(stance && stance.children.includes(body), 'the body moves, not the wheels');
assert.strictEqual(stance.position.y, -0.045);
assert(wheels.every(w => mesh.children.includes(w) && w.position.y === 0));
assert.strictEqual(pops, 0, 'bursts from before the friend saw the car do not show');
drawn.row = drawn.row.slice(); drawn.row[19] = 5;
tuning.update(drawn, 0.016);
assert.strictEqual(pops, 1);
console.log('lan tuning ok');
