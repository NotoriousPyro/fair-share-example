/* node --test real-car/test/ — the engine's sound follows load and revs:
 * pull and overrun differ at the same revs, a change unloads and catches. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = {};
game.window = game;
vm.createContext(game);
loadScript.run(fs.readFileSync(__dirname + '/../js/sounds/engine-state.js', 'utf8'), game);
const state = game.RC.engineState;

/* a second at 20 frames a second, from t */
function run(t, more) {
  let now;
  for (let i = 1; i <= 20; i++) now = state.read(Object.assign({ t: t + i / 20, rpm: 3000, gear: 3, speed: 20 }, more));
  return now;
}

test('the same revs pull or overrun, and a lift is not a switch', () => {
  state.reset();
  const pull = run(0, { pedal: 1 });
  assert.ok(pull.load > 0.99 && pull.overrun < 0.01);
  const just = state.read({ t: 1.05, rpm: 3000, gear: 3, speed: 20, pedal: 0 });
  assert.ok(just.load > 0.4 && just.load < 0.9, 'fading: ' + just.load);
  const lift = run(1.05, { pedal: 0 });
  assert.ok(lift.load < 0.01 && lift.overrun > 0.99);
});

test('a gear change unloads for a moment and reconnects', () => {
  state.reset();
  run(0, { pedal: 1 });
  const at = t => state.read({ t, rpm: 2500, gear: 4, speed: 20, pedal: 1 });
  const first = at(1.05);
  assert.deepStrictEqual([first.shifted, first.load], ['up', 0]);
  assert.ok(at(1.24).load > 0.2 && at(1.24).load < 0.8);
  assert.ok(at(1.4).load > 0.99);
});

test('a clutch taken in one step is not a jump in the sound', () => {
  state.reset();
  run(0, { rpm: 800, gear: 1, speed: 0, pedal: 0 });
  const at = (t, rpm) => state.read({ t, rpm, gear: 1, speed: 1, pedal: 1 }).rpm;
  const up = at(1.05, 2100);
  assert.ok(up > 900 && up < 1200, 'on the way up: ' + up);
  run(1.05, { rpm: 2100, gear: 1, pedal: 1 });
  const down = at(2.1, 800);
  assert.ok(down > 1800 && down < 2000, 'on the way down: ' + down);
});

test('a gear change drops the pitch at once', () => {
  state.reset();
  run(0, { rpm: 5000, gear: 3, pedal: 1 });
  const at = (t, rpm) => state.read({ t, rpm, gear: 4, speed: 20, pedal: 1 }).rpm;
  assert.strictEqual(at(1.05, 2500), 2500);
  assert.strictEqual(at(1.1, 2520), 2520);
});

test('standing still the revs are the real ones', () => {
  state.reset();
  assert.strictEqual(run(0, { rpm: 2400, speed: 0, pedal: 1 }).rpm, 2400);
  const idle = run(1, { rpm: 800, speed: 0, pedal: 0 });
  assert.ok(Math.abs(idle.rpm - 800) <= 15 && idle.overrun === 0);
});

test('a slower box unloads longer, and the note reaches the top of the tacho', () => {
  const half = shiftTime => {
    state.reset();
    run(0, { pedal: 1, shiftTime });
    state.read({ t: 1.05, rpm: 2500, gear: 4, speed: 20, pedal: 1, shiftTime });
    return state.read({ t: 1.2, rpm: 2500, gear: 4, speed: 20, pedal: 1, shiftTime }).load;
  };
  assert.ok(half(0.06) > 0.99 && half(0.5) === 0);
  state.reset();
  assert.strictEqual(run(0, { rpm: 6400, speed: 0 }).rpm, 6400);
});
