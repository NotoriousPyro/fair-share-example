/* node --test real-car/test/*.test.js — Laptop and Ultra are one choice each,
 * and changes made in them leave the other modes' choices alone. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function load(store = {}) {
  const window = { localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } } };
  const context = { window };
  context.RC = window.RC = {};
  for (const name of ['graphics-profiles', 'graphics-quality']) {
    vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  }
  const q = window.RC.graphicsQuality;
  q.init(2);
  return { q, store };
}

test('Laptop spares the scenery, passes, shadows and smoke at full sharpness', () => {
  const { q } = load();
  q.set({ mode: 'laptop' });
  const now = q.effective;
  assert.deepStrictEqual([now.scale, now.scenery, now.reflections, now.shadows, now.particles],
    [1, 'low', 'off', 'low', 'low']);
  assert.strictEqual(now.longRange || now.fineShadows || now.nativeClarity, false);
});

test('Ultra is High with its extras, each gone with its feature', () => {
  const { q } = load();
  q.set({ mode: 'ultra' });
  assert.strictEqual(q.effective.shadows, 'high');
  assert.ok(q.effective.longRange && q.effective.fineShadows && q.effective.fineTextures);
  q.set({ shadows: 'low' });
  assert.strictEqual(q.effective.fineShadows, false);
  assert.strictEqual(q.effective.longRange, true);
});

test('a change in a profile is kept for it alone, also after a reload', () => {
  const first = load();
  first.q.set({ mode: 'manual', mirrors: 'off' });
  first.q.set({ mode: 'laptop' });
  first.q.set({ mirrors: 'high' });
  const { q } = load(first.store);
  assert.strictEqual(q.settings.mode, 'laptop');
  assert.strictEqual(q.effective.mirrors, 'high');
  q.set({ mode: 'manual' });
  assert.strictEqual(q.effective.mirrors, 'off');
  q.set({ mode: 'ultra' });
  assert.strictEqual(q.effective.mirrors, 'high');
  q.reset();
  q.set({ mode: 'laptop' });
  assert.strictEqual(q.effective.mirrors, 'low');
});
