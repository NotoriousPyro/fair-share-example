/* node --test real-car/test/ — the tyre squeal goes with the ground: none on
 * turf, all of it back on the road. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('a spinning wheel squeals on the road and not on grass', () => {
  const set = [];
  const car = { speed: 10, groundSpeed: 10, slip: 0.9, surface: 'asphalt' };
  const game = { console, Math, setInterval: () => 1 };
  game.window = game;
  game.RC = { car: { state: car }, app: { getState: () => 'play' },
    synth: { skid: () => ({ set: (...args) => set.push(args) }) } };
  vm.createContext(game);
  ['js/sounds/road-audio.js', 'js/audio.js'].forEach(f => loadScript.run(read(f), game));
  const squeal = () => { game.RC.audio.updateSkid(); return set[set.length - 1][3]; };
  assert.strictEqual(squeal(), 1);
  car.surface = 'grass';
  assert.strictEqual(squeal(), 0);
  car.grassFraction = 0.25;
  assert.strictEqual(squeal(), 0.75);
});
