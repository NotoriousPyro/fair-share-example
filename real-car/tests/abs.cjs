/* ABS: braking hard while steering, across changing grip, down to rest. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('../test/helpers/load-script.js');

const game = { RC: {} };
game.window = game;
vm.createContext(game);
['data/tuning', 'data/physicsTuning', 'tyre-forces'].forEach(name => loadScript.run(
  fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
const grip = game.RC.data.physicsTuning.grip;

/* brakes from `speed`; each(t, wheels) gives that moment's input */
function stop(speed, each) {
  const car = game.RC.tyreForces.create();
  const now = { speed, lateral: 0, yawRate: 0 };
  const run = { far: 0, turned: 0, seconds: 0, wheels: [] };
  for (; now.speed !== 0 && run.seconds < 20; run.seconds += 1 / 60) {
    const out = car.step(1 / 60, Object.assign({ brake: 1, drive: 0 }, now, each(run.seconds)));
    run.far += out.speed / 60;
    run.turned += out.yaw;
    run.wheels.push({ t: run.seconds, speed: out.speed, abs: out.front.abs, slip: out.front.slip,
      rearSlip: out.rear.slip, omega: out.rear.omega });
    Object.assign(now, { speed: out.speed, lateral: out.lateral, yawRate: out.yawRate });
  }
  assert.equal(now.speed, 0, 'comes to rest');
  return run;
}

/* asphalt, then a second of grass verge, then asphalt again */
const verge = t => (t > 0.5 && t < 1.5 ? grip.grass : grip.asphaltDry);

for (const way of [1, -1]) {
  const run = stop(25 * way, t => ({ mu: verge(t), steer: 0.1 }));
  const rolling = run.wheels.filter(w => Math.abs(w.speed) > 3);
  assert.ok(rolling.every(w => Math.abs(w.slip) < 0.2 && Math.abs(w.rearSlip) < 0.2), 'no wheel locks');
  assert.ok(Math.abs(run.turned) > 0.5, 'steers while braking: ' + run.turned);
  const least = (from, to) => Math.min(...run.wheels.filter(w => w.t > from && w.t < to).map(w => w.abs));
  assert.ok(least(0.6, 1.4) < 0.6, 'pressure is released on the grass: ' + least(0.6, 1.4));
  assert.ok(least(1.8, 2) > least(0.6, 1.4) + 0.2, 'and comes back on the asphalt: ' + least(1.8, 2));
}

/* the handbrake still locks the rear wheels */
const hand = stop(20, () => ({ brake: 0, handbrake: 1, mu: grip.asphaltDry }));
assert.ok(hand.wheels.some(w => w.speed > 10 && w.omega === 0), 'rear locked');

/* the throttle alone brings no valve into it */
const car = game.RC.tyreForces.create();
const out = car.step(0.5, { speed: 10, drive: 4, mu: grip.grass, brake: 0 });
assert.deepEqual([out.front.abs, out.rear.abs], [1, 1]);
console.log('abs ok');
