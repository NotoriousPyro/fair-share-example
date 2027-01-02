/* node --test real-car/test/ — background work shares one allowance a frame,
 * and the frames of play are remembered. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function load() {
  const game = { time: 0, RC: {} };
  game.window = game;
  game.performance = { now: () => game.time };
  vm.createContext(game);
  for (const name of ['frame-budget', 'world/streaming']) {
    vm.runInContext(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
  }
  return { game, budget: game.RC.frameBudget, streaming: game.RC.streaming };
}

test('the queues of a frame share one allowance, charged once', () => {
  const { game, budget } = load();
  const given = until => until - game.time;
  budget.begin(0, true);
  budget.run(5, until => {
    assert.strictEqual(given(until), 5);
    budget.run(5, () => { game.time += 3; });
    game.time += 2;
  });
  assert.strictEqual(budget.run(8, given), 3, 'what the first left of 8');
  budget.run(8, () => { game.time += 20; });
  assert.strictEqual(budget.run(8, given), 0, 'nothing left');
  budget.end();
  assert.strictEqual(budget.run(40, given), 40, 'outside a frame nothing is shared');
});

test('a frame that is dear by itself leaves the queues little', () => {
  const { game, budget } = load();
  for (let i = 0; i < 60; i++) {
    budget.begin(i * 100, true);
    game.time += 100;
    budget.end();
  }
  budget.begin(6000, true);
  assert.strictEqual(budget.run(8, until => until - game.time), 2);
});

test('stalls of play are kept through a pause, other waits are not counted', () => {
  const { budget } = load();
  const frame = (now, playing) => { budget.begin(now, playing); budget.end(); };
  frame(0, true);
  frame(20, true);
  frame(720, true);
  frame(740, false);
  frame(9000, false);
  frame(9020, true);
  frame(9040, true);
  budget.forget();
  frame(20000, true);
  frame(20020, true);
  frame(900000, true);
  const stats = budget.stats();
  assert.strictEqual(stats.frames, 4);
  assert.strictEqual(stats.worst[0].gap, 700);
  assert.strictEqual(stats.under30, 0.7);
});

test('after a jump in play the town is built over frames, not in one', () => {
  const { game, budget, streaming } = load();
  let built = 0;
  for (let i = 0; i < 40; i++) {
    streaming.add({ x: i, z: 0, build: () => { game.time += 2; built++; return {}; },
      attach() {}, detach() {}, dispose() {}, far() {} });
  }
  budget.begin(0, true);
  streaming.update({ position: { x: 0, y: 0, z: 0 } }, 0);
  budget.end();
  assert.strictEqual(built, 4, '8 ms for what is near');
});

test('a very slow machine still gets through its queues: a small share of each frame', () => {
  const { game, budget } = load();
  for (let i = 0; i < 60; i++) {
    budget.begin(i * 300, true);
    game.time += 300;
    budget.end();
  }
  /* the measured cost stops at two frames of the aim, the frame does not */
  budget.begin(18000, true);
  assert.strictEqual(budget.run(8, until => until - game.time), 6);
});
