/* A cruiser that pulls up and sees nothing must not just sit there.
   Run: node tests/police-idle.cjs */
'use strict';
require('../test/helpers/script-limit.js');
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const game = {};
game.window = game;
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/police-dispatch.js', 'utf8'), game);
const dispatch = game.RC.policeDispatch;
const spot = { x: 0, z: 0 };
const car = (more) => Object.assign({ x: 10, z: 0, speed: 0 }, more);
function after(v, seconds) {
  let out = false;
  for (let t = 0; t < seconds; t += 0.1) out = dispatch.dismount(v, spot, 0.1);
  return out;
}

assert.strictEqual(after(car(), 1), false, 'a moment to pull up first');
assert.strictEqual(after(car(), 2), true, 'then the officer gets out beside the scene');
assert.strictEqual(after(car({ speed: 3 }), 5), false, 'not out of a moving car');
assert.strictEqual(after(car({ inbound: true }), 5), false, 'not on the way there');
assert.strictEqual(after(car({ x: 60 }), 5), false, 'not far from the scene');
assert.strictEqual(after(car({ officerDown: true }), 5), false);
assert.strictEqual(after(car({ officerOut: {} }), 5), false, 'only one officer a car');
const creeping = car();
after(creeping, 1); creeping.speed = 2; after(creeping, 0.2); creeping.speed = 0;
assert.strictEqual(after(creeping, 1), false, 'moving off starts the wait again');
console.log('police idle: ok');
