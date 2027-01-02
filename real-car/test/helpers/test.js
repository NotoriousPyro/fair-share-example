/* node:test with a time limit on every test, so that a new slow one fails at
 * once. Node's --test-timeout would not do: Node 22 applies it to whole files.
 * A test that has to take longer says so itself, as { timeout }. */
'use strict';
const assert = require('node:assert');
const test = require('node:test');

const LIMIT = 60000;          /* ms: never under a minute, GitHub varies */

module.exports = Object.assign((name, options, fn) => {
  if (typeof options === 'function') { fn = options; options = {}; }
  const { timeout = LIMIT } = options || {};
  return test(name, { ...options, timeout }, async t => {
    const start = Date.now();
    await fn(t);
    /* a test that never yields cannot be cut off, so it is timed too */
    const took = Date.now() - start;
    assert.ok(took <= timeout, 'took ' + took + ' ms, more than its ' + timeout);
  });
}, test);
