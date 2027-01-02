/* node --test real-car/test/gpu-time.test.js — the card's drawing time is
 * read when the answer comes, and never waited for. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function load() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(`${__dirname}/../js/gpu-time.js`, 'utf8'), { window, RC: window.RC = {} });
  return window.RC.gpuTime;
}

function card(extension) {
  const queries = [];
  const gl = {
    QUERY_RESULT: 'result', QUERY_RESULT_AVAILABLE: 'available',
    getExtension: () => extension ? { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 } : null,
    createQuery: () => { const q = { ready: false, ns: 0 }; queries.push(q); return q; },
    beginQuery() {}, endQuery() {}, deleteQuery() {},
    isQuery: q => !q.lost,
    getParameter: () => false,
    getQueryParameter: (q, what) => what === 'available' ? q.ready : q.ns
  };
  return { gl, queries };
}

test('the time is known once the card has answered', () => {
  const time = load(), { gl, queries } = card(true);
  let drawn = 0;
  const draw = () => drawn++;
  time.measure(gl, draw);
  assert.strictEqual(time.ms(), null);
  queries[0].ready = true;
  queries[0].ns = 8e6;
  time.measure(gl, draw);
  assert.strictEqual(time.ms(), 8);
  assert.strictEqual(drawn, 2);
});

test('answers that never come stop the asking, not the drawing', () => {
  const time = load(), { gl, queries } = card(true);
  let drawn = 0;
  for (let i = 0; i < 10; i++) time.measure(gl, () => drawn++);
  assert.strictEqual(drawn, 10);
  assert.strictEqual(queries.length, 4);
  queries.forEach(q => { q.lost = true; });
  time.measure(gl, () => drawn++);
  assert.strictEqual(queries.length, 5, 'queries of a lost context are dropped');
});

test('a browser that cannot tell just draws', () => {
  const time = load();
  let drawn = 0;
  time.measure(card(false).gl, () => drawn++);
  assert.strictEqual(drawn, 1);
  assert.strictEqual(time.ms(), null);
});
