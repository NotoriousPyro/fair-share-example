/* node --test real-car/test/*.test.js — expensive graphics changes are
 * spread over quiet frames, one per frame, newest value per kind. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = { console };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'quality-schedule.js'), 'utf8'), context);
  return context.RC.qualitySchedule;
}

test('a change waits for a quiet frame', () => {
  const q = load();
  const applied = [];
  q.push('shadowSize', 8192);
  assert.strictEqual(q.step(400, (k, v) => applied.push([k, v])), false, 'a slow frame applies nothing');
  assert.strictEqual(q.step(16, (k, v) => applied.push([k, v])), true, 'a quiet frame applies');
  assert.deepStrictEqual(applied, [['shadowSize', 8192]]);
});

test('one change per frame, in push order', () => {
  const q = load();
  const applied = [];
  const apply = (k, v) => applied.push([k, v]);
  q.push('ratio', 2);
  q.push('shadowSize', 8192);
  q.push('ultraLighting', { mode: 'ultra' });
  q.step(16, apply);
  q.step(16, apply);
  assert.deepStrictEqual(applied.map(a => a[0]), ['ratio', 'shadowSize'], 'one per frame');
  q.step(16, apply);
  assert.deepStrictEqual(applied.map(a => a[0]), ['ratio', 'shadowSize', 'ultraLighting']);
  assert.strictEqual(q.step(16, apply), false, 'nothing left');
});

test('a newer choice replaces a pending one', () => {
  const q = load();
  const applied = [];
  q.push('shadowSize', 8192);
  q.push('shadowSize', 4096);
  q.step(16, (k, v) => applied.push([k, v]));
  assert.deepStrictEqual(applied, [['shadowSize', 4096]], 'the latest value wins');
});

test('a slow frame between quiet ones keeps the rest waiting', () => {
  const q = load();
  const applied = [];
  const apply = (k, v) => applied.push(k);
  q.push('ratio', 2);
  q.push('shadowSize', 8192);
  q.step(16, apply);          /* ratio goes */
  q.step(900, apply);         /* the resize frame itself was slow: wait */
  q.step(900, apply);
  assert.deepStrictEqual(applied, ['ratio'], 'the resize waits for quiet');
  q.step(16, apply);
  assert.deepStrictEqual(applied, ['ratio', 'shadowSize']);
});
test('where every frame is slow, what takes work away still goes', () => {
  const q = load();
  const applied = [];
  const apply = k => applied.push(k);
  q.push('shadowSize', 8192);
  q.push('ratio', 0.5, true);
  q.step(900, apply);
  q.step(900, apply);
  assert.deepStrictEqual(applied, [], 'not at the first slow frames');
  q.step(900, apply);
  assert.deepStrictEqual(applied, ['ratio']);
  assert.ok(!q.waiting('ratio') && q.waiting('shadowSize'));
  for (let i = 0; i < 9; i++) q.step(900, apply);
  assert.deepStrictEqual(applied, ['ratio'], 'the dear one waits for quiet');
});
