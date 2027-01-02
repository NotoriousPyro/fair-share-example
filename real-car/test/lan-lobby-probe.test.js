'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/lan/local-lobby.js'), 'utf8');
const settle = () => new Promise(done => setImmediate(done));

/* the list of the host program with a server that answers when the test says */
function page() {
  const requests = [], timers = [], ends = {};
  const window = {
    RC: { lan: { role: null, peers: [], on: (type, fn) => { ends[type] = fn; } } },
    addEventListener() {}
  };
  vm.runInNewContext(source, { window, RC: window.RC, location: { protocol: 'http:' },
    localStorage: { getItem: () => 'Ann', setItem() {} }, document: {},
    setTimeout: (fn, ms) => timers.push({ fn, ms }), clearTimeout() {},
    fetch: (url, options) => new Promise((answer, fail) => requests.push({
      action: url.slice(6), body: JSON.parse(options.body), fail,
      answer: (value, status = 200) => answer({ status, json: () => Promise.resolve(value) }) })) });
  const local = window.RC.lanLocal;
  local.start(() => {}, () => {});
  return { local, requests, last: () => requests[requests.length - 1] };
}

test('a slow or failed first look is not the same as no host program', async () => {
  const p = page();
  assert.strictEqual(p.local.state, 'loading');
  p.last().fail(new TypeError('Failed to fetch'));
  await settle();
  assert.strictEqual(p.local.state, 'unavailable');
  p.local.retry();
  assert.strictEqual(p.local.state, 'loading');
  p.last().answer({ games: [], others: [] });
  await settle();
  assert.strictEqual(p.local.state, 'empty');
  assert.ok(p.local.served);
});

test('a server without a lobby means there is no host program', async () => {
  const p = page();
  p.last().answer(null, 404);
  await settle();
  assert.strictEqual(p.local.state, 'absent');
});

test('a game listed after hosting was given up is taken off again', async () => {
  const p = page();
  p.last().answer({ games: [] });
  await settle();
  p.local.host();
  const open = p.last();
  p.local.stop();
  open.answer({ game: 'g', key: 'k' });
  await settle();
  assert.strictEqual(p.last().action, 'close');
  assert.deepStrictEqual(p.last().body, { game: 'g', key: 'k' });
});
