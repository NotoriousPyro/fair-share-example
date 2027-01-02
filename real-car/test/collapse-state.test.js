/* node --test — a friend who comes while something is falling runs the fall on
 * to where the others have it, a few ms a frame. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* each step of the fall costs `cost` ms of the frame */
function browser(cost) {
  const context = { RC: {}, now: 100000 };
  context.window = context.self = context;
  context.performance = { now: () => context.now };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/lan/collapse-state.js'), 'utf8'), context);
  const done = [];
  let fallen = 0;
  context.RC.buildingDamage = { update: dt => { fallen += dt; context.now += cost; } };
  const frames = n => {
    for (let i = 0; i < n; i++) { context.now += 100; context.RC.lanCatchUp.update(); }
  };
  const take = (age, name) => context.RC.lanCatchUp.take(age, () => done.push([name, Math.round(fallen)]));
  return { context, done, frames, take, fallen: () => fallen, catchUp: context.RC.lanCatchUp };
}

test('a blow that is news is done at once', () => {
  const b = browser(1);
  b.take(0.2, 'now');
  b.take(undefined, 'no age');
  assert.strictEqual(b.done.length, 2);
  b.frames(10);
  assert.strictEqual(b.fallen(), 0);
});

test('old blows are done in turn, the fall run on from each to the next and up to now', () => {
  const b = browser(1);
  b.take(12, 'first');
  b.take(8, 'second');
  b.take(0.1, 'news behind them');
  assert.strictEqual(b.done.length, 0, 'in their turn');
  b.frames(100);
  assert.deepStrictEqual(b.done.map(d => d[0]), ['first', 'second', 'news behind them']);
  /* 12 s old and 8 s old: 4 s of fall lie between them */
  assert.ok(b.done[1][1] >= 3 && b.done[1][1] <= 5, 'run on between them: ' + b.done[1][1]);
  assert.ok(b.fallen() > 9 && b.fallen() < 14, 'and on to now: ' + b.fallen());
  const then = b.fallen();
  b.frames(10);
  assert.strictEqual(b.fallen(), then, 'caught up, it runs no further');
  b.take(0, 'later');
  assert.strictEqual(b.done.length, 4);
});

test('a frame gives it only a few ms, and a long quiet is not run through', () => {
  const b = browser(4);
  b.take(3000, 'long ago');
  b.frames(1);
  assert.ok(b.fallen() <= 0.4, 'a few steps a frame: ' + b.fallen());
  b.frames(1000);
  assert.ok(b.fallen() < 140, 'half a minute and the time the catching up takes: ' + b.fallen());
});

test('a new town forgets what was waiting', () => {
  const b = browser(1);
  b.take(9, 'old town');
  b.catchUp.clear();
  b.frames(100);
  assert.strictEqual(b.done.length, 0);
});
