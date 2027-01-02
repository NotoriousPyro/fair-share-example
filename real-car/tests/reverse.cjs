/* Backing: how quickly the car gets out, how fast it goes, and how holding
   the brake turns into reverse. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('../test/helpers/load-script.js');

function town() {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  const file = process.env.CAR || path.join(__dirname, '../js/car.js');
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/inputMap', 'tyre-forces',
    'models/wheel-damage', 'vehicle-handling', 'data/transmissions', 'transmission', 'body-attitude', 'vehicle-impact', 'vehicle-roll', 'car'].forEach(name => loadScript.run(
    fs.readFileSync(name === 'car' ? file : path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  game.RC.core = { scene: new game.THREE.Scene(), input: { keys: {} } };
  game.RC.car.init(game.RC.core.scene);
  return game.RC.car;
}

const PEDAL = { steer: 0, throttle: 0, brake: 1 }, OFF = { steer: 0, throttle: 0, brake: 0 };
const GAS = { steer: 0, throttle: 1, brake: 0 };
function run(car, input, seconds, each) {
  for (let t = 1; t <= Math.round(seconds * 60); t++) {
    car.update(1 / 60, input);
    if (each && each(t / 60)) return t / 60;
  }
}

/* from rest: the time to back 6 m, and the speed held */
const car = town();
run(car, OFF, 0.5);
const from = car.state.pos.z;
const out = run(car, PEDAL, 20, () => Math.abs(car.state.pos.z - from) >= 6);
run(car, PEDAL, 8);
const top = -car.state.speed * 3.6;
if (process.env.CAR) {
  process.stdout.write(`back 6 m in ${out.toFixed(1)} s, ${top.toFixed(0)} km/h\n`);
  process.exit();
}
assert.ok(out > 1.8 && out < 2.8, 'backs out 6 m in ' + out);
assert.ok(top > 30 && top < 34, 'reverses at ' + top);
assert.equal(car.state.gear, 1, 'one reverse gear');
assert.ok(car.state.rpm < 6000, 'within the revs: ' + car.state.rpm);

/* braking to a stop and holding on: a short pause, then away backwards */
const stop = town();
run(stop, GAS, 3);
const stopped = run(stop, PEDAL, 10, () => stop.state.speed <= 0);
assert.ok(stopped > 0.5, 'the pedal brakes first');
run(stop, PEDAL, 0.25);
assert.equal(stop.state.speed, 0, 'still standing');
run(stop, PEDAL, 0.6);
assert.ok(stop.state.speed < -0.5, 'then backing: ' + stop.state.speed);
/* gas stops it and drives off again */
run(stop, GAS, 3);
assert.ok(stop.state.speed > 3, 'forward again');
/* full lock at speed backwards: it turns, it does not spin round */
const turn = town();
run(turn, PEDAL, 6);
let slide = 0;
run(turn, { steer: 1, throttle: 0, brake: 1 }, 3, () => {
  slide = Math.max(slide, Math.abs(turn.state.slip));
});
assert.ok(Math.abs(turn.state.heading) > 0.5 && turn.state.speed < -6, 'turns and keeps backing');
assert.ok(slide < 0.6, 'without spinning: ' + slide);

/* a knock while he brakes keeps the brakes on until he presses again */
const knock = town();
run(knock, GAS, 2);
run(knock, PEDAL, 0.2);
knock.state.contact = true;
run(knock, PEDAL, 5);
assert.equal(knock.state.speed, 0, 'stays stopped');
run(knock, OFF, 0.2);
run(knock, PEDAL, 1);
assert.ok(knock.state.speed < -1, 'a new press backs at once');
process.stdout.write('Reverse: quick out of a tight space, and follows the brake after a pause.\n');
