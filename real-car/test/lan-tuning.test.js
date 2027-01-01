// Fitted parts on a LAN: the numbers a driver sends and what a friend makes of them.
const assert = require('assert');
global.window = global;
window.RC = {
  car: { mesh: { userData: {} }, state: { rpm: 3200.4, gear: 2, throttle: true } },
  tuningParts: { current: () => 'own' },
  tuningChassis: { forCar: () => ({ front: -0.05, rear: -0.04 }) },
  tuningEngine: { state: { boost: 0.6, parts: {
    exhaust: 'exhaust-race', intake: 'intake-sports', turbo: 'turbo-conversion', stage: 'turbo-stage-2' } } }
};
require('../js/lan/tuning.js');
const tuning = RC.lanTuning;

const sent = tuning.fields(RC.car.mesh, true);
assert(tuning.valid(sent));
assert.deepStrictEqual(sent.slice(0, 2), [-50, -40]);
assert(!tuning.valid([-500].concat(sent.slice(1))), 'no car sits that low');
assert.deepStrictEqual(tuning.fields(RC.car.mesh, false), [-50, -40, 0, 0, 0, 0, 0], 'parked: looks only');

const car = { row: [5, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0].concat(sent), speed: 12 };
let heard = tuning.heard(car);
assert.deepStrictEqual(heard.engine.parts, {
  exhaust: 'exhaust-race', intake: 'intake-sports', turbo: 'turbo-conversion', stage: 'turbo-stage-2' });
assert.deepStrictEqual([heard.rpm, heard.gear, heard.throttle, heard.speed], [3200, 2, 1, 12]);
car.row[13 + 5] = 3 * 2;                           /* changes up and lifts off */
heard = tuning.heard(car);
assert.deepStrictEqual([heard.engine.shift, heard.engine.shifts, heard.engine.releases], ['up', 1, 1]);
assert.strictEqual(tuning.heard({ row: car.row.slice(0, 13) }), null);
console.log('lan tuning ok');
