/* node --test real-car/test/ — the pipes delay a pulse by their length, faster
 * when the gas is hot, die away, and take a gear change without a click. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = { console, Math };
game.window = game;
vm.createContext(game);
['engine-geometry', 'engine-pipes', 'engine-resonance', 'engine-boost', 'engine-gears', 'engine-cycle', 'engine-families'].forEach(n =>
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/sounds', n + '.js'), 'utf8'), game));
const { RC } = game;
const RATE = 48000;

/* what comes out after one push into the first bank */
function struck(load, banks = 1, seconds = 1) {
  const pipes = RC.enginePipes.exhaust(RATE, [0.75, 0.98].slice(0, banks)), flows = new Float32Array(banks);
  pipes.tune(load, 1500, 0.08);
  return Array.from({ length: seconds * RATE }, (_, i) => {
    flows[0] = i ? 0 : 1;
    return pipes.run(flows);
  });
}
const arrives = out => out.findIndex(v => Math.abs(v) > 0.001);
const peak = out => Math.max(...out.map(Math.abs));

test('a pulse takes the length of the pipes to come out, and hot gas is quicker', () => {
  const cold = arrives(struck(0)), hot = arrives(struck(1));
  assert.ok(cold > 0.008 * RATE && cold < 0.02 * RATE, 'after ' + cold);
  assert.ok(hot < cold * 0.8, hot + ' hot, ' + cold + ' cold');
});

test('nothing rings on', () => {
  for (const banks of [1, 2]) {
    for (const load of [0, 1]) {
      const out = struck(load, banks);
      assert.ok(peak(out) > 0.01 && peak(out) < 1);
      assert.ok(peak(out.slice(RATE / 4)) < peak(out) / 100, 'quiet after a quarter second');
    }
  }
  const mouth = RC.enginePipes.intake(RATE);
  const out = Array.from({ length: RATE }, (_, i) => mouth.run(i ? 0 : 1));
  assert.ok(peak(out.slice(RATE / 10)) < 0.01);
});

test('a gear change makes no click: the sound moves no faster than it does pulling', () => {
  for (const name in RC.engineFamilies.FAMILIES) {
    const engine = RC.engineCycle.create(RATE);
    engine.receive({ spec: RC.engineFamilies.FAMILIES[name].motor });
    const play = (controls, seconds) => {
      engine.controls(controls);
      const buses = [0, 1, 2].map(() => new Float32Array(Math.round(seconds * RATE)));
      engine.render(...buses, buses[0].length);
      return buses;
    };
    const step = x => x.reduce((most, v, i) => Math.max(most, Math.abs(v - (x[i - 1] || x[0]))), 0);
    play({ rpm: 4200, load: 1 }, 1);
    const before = play({}, 0.5);
    play({ rpm: 2900 }, 0.5);
    const after = play({}, 0.5);
    play({ rpm: 4200 }, 1);
    const changing = [play({ rpm: 2900, load: 0, cut: 1 }, 0.12), play({ load: 1, cut: 0 }, 0.4)];
    for (const buses of changing) {
      buses.forEach((bus, i) => assert.ok(step(bus) < 1.5 * Math.max(step(before[i]), step(after[i])),
        name + ' bus ' + i));
    }
  }
});
