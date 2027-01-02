/* node --test real-car/test/ — the frame loop keeps running when one update throws */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const rafCalls = [];
  const context = vm.createContext({
    console: { warn() {}, log() {} },
    performance: { now: () => 1000 },
    requestAnimationFrame: fn => { rafCalls.push(fn); return rafCalls.length; },
    document: { hidden: false, createElement: () => ({ getContext: () => null, style: {} }) },
    window: null,
  });
  context.window = context;
  context.window.location = { search: '', hash: '' };
  context.window.innerWidth = 1280;
  context.window.innerHeight = 720;
  loadScript.run(fs.readFileSync(__dirname + '/../js/core.js', 'utf8'), context);
  const RC = vm.runInContext('RC', context);
  /* mock the modules frame() touches */
  RC.graphicsQuality = { sample() {}, effective: { shadows: 'off' } };
  RC.app = { getState: () => 'menu' };
  RC.camera = null;
  return { RC, context, rafCalls };
}

test('the frame loop re-registers before update, so one throw cannot stop it', () => {
  const { RC, rafCalls } = load();
  let updates = 0;
  RC.core.start(() => { updates++; throw new Error('smash!'); });
  /* start() schedules the first frame */
  assert.strictEqual(rafCalls.length, 1, 'first frame scheduled');
  /* run the first frame — updateFn throws */
  const first = rafCalls[0];
  assert.throws(() => first(1016), /smash!/);
  /* but the next frame was already scheduled before updateFn ran */
  assert.strictEqual(rafCalls.length, 2, 'next frame scheduled despite the throw');
  assert.strictEqual(updates, 1, 'update ran once');
  /* and the loop continues: run the second frame, it throws again but re-registers */
  const second = rafCalls[1];
  assert.throws(() => second(1032), /smash!/);
  assert.strictEqual(rafCalls.length, 3, 'third frame scheduled');
  assert.strictEqual(updates, 2, 'update ran twice');
});

test('a clean update runs and the loop continues normally', () => {
  const { RC, rafCalls } = load();
  let updates = 0;
  RC.core.start(() => { updates++; return true; });
  assert.strictEqual(rafCalls.length, 1);
  rafCalls[0](1016);
  assert.strictEqual(updates, 1);
  assert.strictEqual(rafCalls.length, 2, 'next frame scheduled');
  rafCalls[1](1032);
  assert.strictEqual(updates, 2);
  assert.strictEqual(rafCalls.length, 3);
});
test('a long frame moves little, and says how long it took, up to a quarter second', () => {
  const { RC, rafCalls } = load();
  const seen = [];
  RC.core.start(dt => { seen.push([dt, RC.core.elapsed]); return false; });
  rafCalls[0](1000);
  rafCalls[1](1200);
  rafCalls[2](3200);
  assert.deepStrictEqual(seen.slice(1), [[0.05, 0.2], [0.05, 0.25]]);
});
