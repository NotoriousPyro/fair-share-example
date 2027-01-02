/* node --test real-car/test/*.test.js — Auto sheds scene work quickly, and
 * the detail distance is a saved choice that rebuilds nothing by itself. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function load(saved) {
  const store = { 'real-car-graphics-v1': saved };
  const reaches = [];
  let refreshed = 0;
  const RC = { streaming: { reach: (...a) => reaches.push(a), refresh: () => refreshed++ },
    distantScenery: { detailed() {} } };
  const context = { RC, window: { RC, localStorage: { getItem: k => store[k] || null,
    setItem: (k, v) => { store[k] = v; } } } };
  for (const name of ['graphics-quality', 'scenery-quality']) {
    vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
    Object.assign(RC, context.window.RC);
  }
  return { RC, q: RC.graphicsQuality, store, reaches, refreshed: () => refreshed };
}

/* frames of ms each, for so many seconds */
function drive(q, clock, ms, seconds) {
  for (let t = 0; t < seconds * 1000; t += ms) q.sample(clock.now += ms, true);
}

test('a heavy scene loses detail within seconds, and keeps its resolution', () => {
  const g = load();
  g.q.init(0);
  const clock = { now: 0 };
  drive(g.q, clock, 50, 5);
  assert.strictEqual(g.q.effective.particles, 'off', 'smoke work is shed first');
  assert.strictEqual(g.q.effective.scale, 1);
});

test('the distance is saved, is a ceiling in Auto, and builds nothing again by itself', () => {
  const g = load('{"mode":"manual","shadows":"low"}');
  g.q.init(0);
  assert.strictEqual(g.q.settings.distance, 'high', 'older choices are kept and gain Far');
  assert.strictEqual(g.q.settings.shadows, 'low');
  const built = g.refreshed();
  g.q.set({ distance: 'off' });
  assert.deepStrictEqual(g.reaches.pop(), [85, 125, 8, 1.5]);
  assert.strictEqual(g.RC.sceneryQuality.buildings, 300);
  assert.strictEqual(g.refreshed(), built);
  assert.strictEqual(JSON.parse(g.store['real-car-graphics-v1']).distance, 'off');
  g.q.set({ mode: 'auto' });
  assert.strictEqual(g.q.effective.distance, 'off');
});

test('Auto does not judge the first frames of a round', () => {
  const g = load();
  g.q.init(0);
  const clock = { now: 0 };
  g.q.hold(6000);
  drive(g.q, clock, 50, 5);
  assert.strictEqual(g.q.effective.particles, 'high', 'nothing shed yet');
  drive(g.q, clock, 50, 7);
  assert.strictEqual(g.q.effective.particles, 'off');
});
