// Fitted parts on a LAN: the numbers a driver sends and what a friend makes of them.
require('./helpers/script-limit.js');
const assert = require('assert');
global.window = global;
window.RC = {
  car: { mesh: { userData: {} }, surfaceAt: p => p.x > 10 ? 'grass' : 'asphalt', state: { rpm: 3200.4, gear: 2, throttle: true } },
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
assert.deepStrictEqual(tuning.fields(RC.car.mesh, false), [-50, -40, 0, 0, 0, 0, 0, 0, 0, 0], 'parked: looks only');

const verge = { position: { x: 10, z: 0 }, rotation: { y: 0 }, userData: {
  wheels: [-1, 1].map(x => ({ position: { x, z: 1 } })) } };
const car = { row: [5, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0].concat(sent), speed: 12, mesh: verge };
let heard = tuning.heard(car);
assert.deepStrictEqual(heard.engine.parts, {
  exhaust: 'exhaust-race', intake: 'intake-sports', turbo: 'turbo-conversion', stage: 'turbo-stage-2' });
assert.deepStrictEqual([heard.rpm, heard.gear, heard.throttle, heard.speed], [3200, 2, 1, 12]);
assert.strictEqual(heard.engine.rotor, 0.9, 'the friend hears the same spin');
let passing = tuning.read(car);
assert.deepStrictEqual([passing.rpm, passing.gear, passing.throttle, passing.speed], [3200, 2, 1, 12]);
assert.deepStrictEqual(passing.engine.parts, heard.engine.parts, 'another listener gets the same fitted engine');
car.row[13 + 5] = 3 * 2;                           /* changes up and lifts off */
passing = tuning.read(car);
assert.deepStrictEqual([passing.gear, passing.throttle], [3, 0], 'the pool sees the current gear and pedal');
heard = tuning.heard(car);
assert.deepStrictEqual([heard.engine.shift, heard.engine.shifts, heard.engine.releases], ['up', 1, 1]);
assert.strictEqual(tuning.heard({ row: car.row.slice(0, 13) }), null);
assert.deepStrictEqual([heard.surface, heard.grassFraction], ['asphalt', 0.5], 'two wheels on the grass');

/* an older friend sends no rotor speed: heard all the same, and the next
   full row neither loses the car nor lets pressure go that was not there */
assert(tuning.valid(sent.slice(0, 7)) && !tuning.valid(sent.slice(0, 6)));
const older = { row: car.row.slice(0, 20), speed: 12, mesh: verge };
older.row[13 + 5] = 3 * 2 + 1;
heard = tuning.heard(older);
assert.strictEqual(heard.engine.rotor, 0.6, 'taken from the pressure');
older.row = older.row.concat(90);
heard = tuning.heard(older);
assert.deepStrictEqual([heard.engine.rotor, heard.engine.releases, heard.engine.shifts], [0.9, 0, 0]);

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
/* the box: its ratio, final drive and time a change takes; gear 0 is a cvt */
RC.transmission = { wheelRadius: () => 0.33 };
RC.car.state.driveline = { ratio: 2.31, final: 5.4, shiftTime: 0.11 };
const ride = () => tuning.heard({ row: car.row.slice(0, 13).concat(tuning.fields(RC.car.mesh, true)), speed: 12, mesh: verge });
RC.car.state.gear = 8;
heard = ride();
assert.deepStrictEqual([heard.gear, heard.driveline], [8, { ratio: 2.31, final: 5.4, shiftTime: 0.11, cvt: false, radius: 0.33 }]);
let pool = tuning.read({ row: car.row.slice(0, 13).concat(tuning.fields(RC.car.mesh, true)), speed: 12, mesh: verge });
assert.deepStrictEqual(pool.driveline, heard.driveline, 'the pool gets the same box without touching shift history');
Object.assign(RC.car.state, { cvt: true, gear: 1, driveline: { ratio: 4.5, final: 5, shiftTime: 0 } });
heard = ride();
assert.deepStrictEqual([heard.gear, heard.driveline.cvt, heard.driveline.ratio], [0, true, 4.5]);
pool = tuning.read({ row: car.row.slice(0, 13).concat(tuning.fields(RC.car.mesh, true)), speed: 12, mesh: verge });
assert.deepStrictEqual([pool.gear, pool.driveline.cvt, pool.driveline.ratio], [0, true, 4.5]);
assert(tuning.valid(tuning.fields(RC.car.mesh, true)));

/* the brake parts travel as their own number at the end of the row */
RC.tuningParts.fitted = () => ({ pads: 'pads-race', brakes: 'brakes-sports' });
const braked = tuning.fields(RC.car.mesh, true);
assert.strictEqual(braked.length, 10);
assert.strictEqual(braked[9], 2 + 3 * 1, 'pads level plus three times the kit level');
assert(tuning.valid(braked));
function brakedRow(f) { return new Array(13).fill(0).concat(f); }
assert.deepStrictEqual(tuning.brakeParts(brakedRow(braked)),
  { pads: 'pads-race', brakes: 'brakes-sports' });
assert.strictEqual(tuning.brakeParts(brakedRow(new Array(10).fill(0))), null, 'stock brakes say nothing');
assert(tuning.valid(braked.slice(0, 9)), 'an older friend without the brake number still reads');
console.log('lan tuning ok');
