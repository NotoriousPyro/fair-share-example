/* node --test real-car/test/alignment.test.js — camber, toe and the two
 * anti-roll bars: saved, and felt by the tyre solver. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game(data = { carParts: {}, ownedCars: [] }) {
  const context = {};
  context.window = context;
  vm.createContext(context);
  ['data/tuning', 'data/physicsTuning', 'tuning-parts', 'parts/alignment', 'tuning-chassis', 'tyre-forces']
    .forEach(f => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  context.RC.save = { load: () => data, save() {}, wallet: () => 10000, spendWallet: () => true };
  return context.RC;
}

const KIT = { suspension: 'suspension-sports', alignment: 'alignment-kit' };

/* the same bend: held lock and a light foot from 70 km/h */
function bend(RC, settings) {
  const setup = RC.tuningChassis.of(KIT, settings).setup;
  const tyres = RC.tyreForces.create();
  const car = { speed: 20, lateral: 0, yawRate: 0 };
  let turned = 0;
  for (let i = 0; i < 180; i++) {
    const out = tyres.step(1 / 60, Object.assign({ setup, steer: 0.12, drive: 1 }, car));
    car.speed = out.speed; car.lateral = out.lateral; car.yawRate = out.yawRate;
    turned += out.yaw;
  }
  return Math.abs(turned);
}

test('a saved single bar setting starts both bars', () => {
  const RC = game({ ownedCars: [], carParts: { own: { owned: ['suspension-sports'],
    fitted: { suspension: 'suspension-sports' }, settings: { antiRoll: 1.4 } } } });
  const values = {};
  RC.tuningParts.settings('own').forEach(s => { values[s.key] = s.value; });
  assert.deepStrictEqual([values.antiRollFront, values.antiRollRear, values.antiRoll], [1.4, 1.4, undefined]);
  assert.strictEqual(RC.tuningChassis.forCar('own').setup.barShare, 0.5);
});

test('angles count only with the kit on', () => {
  const RC = game(), chosen = { camberFront: -2, toeRear: 0.2 };
  assert.strictEqual(RC.tuningChassis.of({}, chosen).setup.camber[0], 0);
  assert.strictEqual(RC.tuningChassis.of(KIT, chosen).setup.camber[0], -2);
});

test('one axle changed alters how the same bend goes', () => {
  const RC = game(), even = bend(RC, {});
  assert.ok(bend(RC, { antiRollFront: 1.8 }) < even, 'a stiff front bar pushes');
  assert.ok(bend(RC, { antiRollRear: 1.8 }) > even, 'a stiff rear bar turns more');
  assert.ok(bend(RC, { camberFront: -2 }) > even, 'front camber bites');
  assert.ok(bend(RC, { toeRear: 0.4 }) < even, 'rear toe-in steadies');
  assert.ok(bend(RC, { toeFront: -0.4 }) > even, 'front toe-out turns in');
});
