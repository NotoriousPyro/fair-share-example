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

test('Auto still acts when every frame takes over half a second, not on a hitch', () => {
  const g = load();
  g.q.init(0);
  const clock = { now: 0 };
  drive(g.q, clock, 16, 3);
  for (const ms of [1400, 900]) g.q.sample(clock.now += ms, true);
  drive(g.q, clock, 16, 3);
  assert.strictEqual(g.q.effective.particles, 'high', 'two long frames are a hitch');
  for (const ms of [900, 260, 1500, 600, 1200, 800, 1000, 700, 1300, 900, 1100, 1000]) g.q.sample(clock.now += ms, true);
  assert.strictEqual(g.q.effective.particles, 'off');
  assert.strictEqual(g.q.effective.scale, 1);
});

test('shadows that had to go again stay away longer before they return', () => {
  const g = load();
  g.q.init(0);
  const clock = { now: 0 };
  const until = shadows => {
    let seconds = 0;
    while (g.q.effective.shadows !== shadows && seconds < 300) { drive(g.q, clock, 16, 1); seconds++; }
    return seconds;
  };
  const shed = () => { while (g.q.effective.shadows !== 'off') drive(g.q, clock, 30, 1); };
  shed();
  const first = until('low');
  shed();
  const second = until('low');
  shed();
  const third = until('low');
  assert.ok(second > first && third > second + 10, [first, second, third].join());
});

test('a stall that keeps coming back counts against the frame rate', () => {
  const g = load();
  g.q.init(0);
  const clock = { now: 0 };
  for (let i = 0; i < 12; i++) {
    drive(g.q, clock, 16, 0.3);
    g.q.sample(clock.now += 400, true);
  }
  assert.strictEqual(g.q.effective.particles, 'off');
});

test('shadows wait longer even when more detail came back after them', () => {
  const g = load();
  g.q.init(0);
  const clock = { now: 0 };
  const shed = () => { while (g.q.effective.shadows !== 'off') drive(g.q, clock, 30, 1); };
  const until = done => {
    let seconds = 0;
    while (!done() && seconds < 300) { drive(g.q, clock, 16, 1); seconds++; }
    return seconds;
  };
  const back = () => g.q.effective.shadows !== 'off';
  const waits = [];
  for (let round = 0; round < 4; round++) {
    shed();
    waits.push(until(back));
    const level = JSON.stringify(g.q.effective);
    until(() => JSON.stringify(g.q.effective) !== level);
  }
  /* recovery alone never waits this long */
  assert.ok(waits[3] > 45, waits.join());
});

test('the resolution is given up only when the card is what is slow', () => {
  const scale = card => {
    const g = load();
    g.RC.gpuTime = { ms: () => card };
    g.q.init(0);
    const clock = { now: 0 };
    /* fewer pixels do help here, so that a trial of them is kept */
    for (let i = 0; i < 1000; i++) drive(g.q, clock, 50 * g.q.effective.scale, 0.03);
    assert.strictEqual(g.q.effective.shadows, 'off', 'the scene work is still shed');
    return g.q.effective.scale;
  };
  assert.strictEqual(scale(6), 1, 'a card with time to spare keeps the picture sharp');
  assert.ok(scale(40) < 1, 'a busy card gets fewer pixels');
  assert.ok(scale(null) < 1, 'as does one nobody can time');
});
