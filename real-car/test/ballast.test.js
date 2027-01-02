/* node --test real-car/test/*.test.js — movable ballast: fitted and set up
 * through the parts catalogue, weighed on each axle, and felt in braking and
 * turn-in by the tyre solver driving uses. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  const context = {};
  context.window = context;
  vm.createContext(context);
  ['data/tuning', 'data/physicsTuning', 'tuning-parts', 'tuning-mass', 'parts/ballast', 'tyre-forces']
    .forEach(f => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  const RC = context.RC, data = { carParts: {}, ownedCars: [] };
  let wallet = 1000;
  RC.save = { load: () => data, save() {}, wallet: () => wallet,
    spendWallet: n => n <= wallet && (wallet -= n, true) };
  return RC;
}

test('stock weighs what it did, and fitted ballast loads the axle it sits on', () => {
  const RC = game(), weigh = () => RC.tuningMass.forCar('own', { kg: 1500 });
  assert.strictEqual(weigh().kg, 1500);
  assert.ok(Math.abs(weigh().front - 0.6) < 1e-9);
  assert.strictEqual(RC.tuningParts.set('own', 'ballastKg', 150), false, 'nothing to set yet');
  assert.strictEqual(RC.tuningParts.fit('own', 'ballast-kit').ok, true);
  assert.strictEqual(RC.save.wallet(), 550);
  assert.strictEqual(weigh().kg, 1575);
  RC.tuningParts.set('own', 'ballastKg', 150);
  RC.tuningParts.set('own', 'ballastPlace', 0.1);
  const rear = weigh();
  assert.ok(Math.abs(rear.frontKg - 915) < 1e-6 && Math.abs(rear.rearKg - 735) < 1e-6);
  RC.tuningParts.set('own', 'ballastPlace', 0.8);
  assert.ok(Math.abs(weigh().frontKg - 1020) < 1e-6);
  RC.tuningParts.remove('own', 'ballast');
  assert.strictEqual(weigh().kg, 1500);
});

/* a stop from 100 km/h, and the yaw a wheel turned at 60 km/h builds, with
 * the weight as js/car.js hands it to the solver */
function drive(RC, parts, settings) {
  const load = RC.tuningMass.of(parts, settings, { kg: 1500 }), wheelbase = 2.7;
  const input = { massKg: load.kg, frontShare: load.front, wheelbaseM: wheelbase, mu: 0.9,
    brakeScale: 1, yawInertia: (1500 * 0.23 + load.swing) * wheelbase * wheelbase * load.turnIn };
  let tyres = RC.tyreForces.create(), speed = 100 / 3.6, metres = 0;
  while (speed > 0.1) {
    speed = tyres.step(1 / 60, Object.assign({ speed, brake: 1 }, input)).speed;
    metres += speed / 60;
  }
  tyres = RC.tyreForces.create();
  let motion = { speed: 60 / 3.6, lateral: 0, yawRate: 0 };
  for (let i = 0; i < 12; i++) {
    motion = Object.assign({}, tyres.step(1 / 60, Object.assign({ speed: motion.speed,
      lateral: motion.lateral, yawRate: motion.yawRate, steer: 0.06 }, input)));
  }
  return { metres, yaw: Math.abs(motion.yawRate) };
}

test('added weight lengthens a stop, and where it sits changes turn-in', () => {
  const RC = game(), kit = { ballast: 'ballast-kit' };
  const stock = drive(RC, {}, {});
  const front = drive(RC, kit, { ballastKg: 150, ballastPlace: 0.8 });
  const rear = drive(RC, kit, { ballastKg: 150, ballastPlace: 0.1 });
  assert.ok(front.metres > stock.metres + 1 && rear.metres > stock.metres + 1,
    [stock.metres, front.metres, rear.metres].join(' '));
  assert.ok(rear.yaw > stock.yaw * 1.05 && front.yaw < stock.yaw && rear.yaw > front.yaw * 1.05,
    [stock.yaw, front.yaw, rear.yaw].join(' '));
});
