/* node --test real-car/test/*.test.js — progress kept in the browser. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the game's save as a freshly loaded page has it */
function page(store) {
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  };
  const window = vm.createContext({ localStorage });
  window.window = window;
  loadScript.run(fs.readFileSync(__dirname + '/../js/save.js', 'utf8'), window);
  return window.RC.save;
}

test('money and finished jobs are still there after a reload', () => {
  const store = new Map(), before = page(store);
  before.addWallet(75);
  assert.ok(before.spendWallet(50));
  before.markQuestCompleted('delivery');
  const after = page(store);
  assert.strictEqual(after.wallet(), before.defaults.wallet + 25 + before.missionReward);
  assert.ok(after.isQuestCompleted('delivery'));
});

test('more than he has cannot be spent', () => {
  const save = page(new Map());
  assert.ok(!save.spendWallet(save.wallet() + 1));
  assert.strictEqual(save.wallet(), save.defaults.wallet);
});

test('a damaged save starts a fresh game', () => {
  const probe = page(new Map());
  const save = page(new Map([[probe.key, '{not json']]));
  assert.strictEqual(save.wallet(), save.defaults.wallet);
});
