/* node --test real-car/test/differential.test.js — the limited-slip units:
 * what is sold and set up, and what the tyre solver does with it. */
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
  ['data/tuning', 'data/physicsTuning', 'tuning-parts', 'parts/differential', 'tyre-forces']
    .forEach(f => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  const RC = context.RC, data = { carParts: {}, ownedCars: [] };
  RC.save = { load: () => data, save() {}, wallet: () => 10000, spendWallet: () => true };
  return RC;
}

const LOCKED = { preload: 100, power: 1, coast: 1 };

/* a rear-driven car held at full throttle for `seconds` */
function drive(RC, input, seconds, start) {
  const tyres = RC.tyreForces.create();
  const car = Object.assign({ speed: 0, lateral: 0, yawRate: 0 }, start);
  let far = 0, slip = 0, out;
  for (let t = 0; t < seconds; t += 1 / 60) {
    out = tyres.step(1 / 60, Object.assign({ driven: 'rear', drive: 5 }, input, car));
    car.speed = out.speed; car.lateral = out.lateral; car.yawRate = out.yawRate;
    far += out.speed / 60;
    slip = Math.max(slip, Math.abs(out.rear.slipAngle));
  }
  return { speed: car.speed, yawRate: car.yawRate, far, slip };
}

test('only the plate unit is set up, and each unit says how it locks', () => {
  const RC = game();
  assert.strictEqual(RC.differential.forCar('own'), null);
  RC.tuningParts.fit('own', 'differential-street');
  assert.strictEqual(RC.tuningParts.set('own', 'diffPower', 1), false, 'sealed');
  assert.ok(RC.differential.forCar('own').power > 0);
  RC.tuningParts.fit('own', 'differential-race');
  RC.tuningParts.set('own', 'diffPower', 1);
  assert.strictEqual(RC.differential.forCar('own').power, 1);
});

test('one driven wheel on grass: a locked unit gets away sooner, no faster than even grip', () => {
  const RC = game(), split = { sides: [0.3, 1.7], mu: 0.7 };
  const open = drive(RC, split, 3), locked = drive(RC, Object.assign({ diff: LOCKED }, split), 3);
  const even = drive(RC, { mu: 0.7 }, 3);
  assert.ok(locked.speed > open.speed * 1.3, `${open.speed} ${locked.speed}`);
  assert.ok(locked.speed <= even.speed + 0.01);
  assert.ok(Math.abs(drive(RC, { mu: 0.7, diff: LOCKED }, 3).speed - even.speed) < 0.01);
});

test('slow hairpin: the open unit spins its inner wheel, the locked one pulls out but pushes', () => {
  const RC = game(), start = { speed: 9 }, turn = { steer: 0.35, drive: 6 };
  const open = drive(RC, turn, 2.5, start);
  const locked = drive(RC, Object.assign({ diff: LOCKED }, turn), 2.5, start);
  assert.ok(locked.speed > open.speed, `speed ${open.speed} ${locked.speed}`);
  assert.ok(Math.abs(locked.yawRate) < Math.abs(open.yawRate),
    `yaw ${open.yawRate} ${locked.yawRate}`);
});

test('full throttle and full lock do not swing a rear-driven car round', () => {
  const RC = game();
  [null, LOCKED].forEach(diff => [5, 11, 20].forEach(speed => {
    const run = drive(RC, { diff, steer: 0.45, drive: 7 }, 4, { speed });
    assert.ok(run.slip < 0.35, `${diff ? 'locked' : 'open'} from ${speed}: ${run.slip}`);
  }));
});
