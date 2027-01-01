// Rain and storms: how much falls, and that strikes are the same for everybody.
const assert = require('assert');
global.window = global;
window.RC = { data: {} };
require('../js/data/atmosphere.js');
require('../js/weather.js');
require('../js/precipitation.js');
require('../js/storm-effects.js');
const { amounts } = RC.precipitation, storm = RC.stormEffects;

const dry = { from: 'clear', to: 'clear', blend: 0, intensity: 0 };
assert.deepStrictEqual(amounts(dry, 5), { rain: 0, snow: 0, storm: 0 });
const clearing = amounts({ from: 'storm', to: 'clear', blend: 0.75, intensity: 0.2 }, 5);
assert(clearing.rain > 0 && clearing.rain < 0.1, 'rain thins out as it clears');
assert(amounts({ from: 'snow', to: 'snow', blend: 0, intensity: 1 }, 5).rain === 0);

let strikes = 0;
for (let n = 0; n < 2000; n++) {
  const s = storm.strikeAt(n);
  if (!s) continue;
  strikes++;
  assert.deepStrictEqual(storm.strikeAt(n), s);
  assert(amounts(RC.weather.stateAt(s.time), s.time).storm > 0, 'no lightning without a storm');
}
assert(strikes > 0, 'storms have lightning');
assert.strictEqual(Math.round(storm.thunderDelay(1029)), 3);
console.log('precipitation ok,', strikes, 'strikes');
